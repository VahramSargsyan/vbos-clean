import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {Ai01Error,normalizeCard,cardDigest} from './ai01-crm.mjs';
import {guardedClientActionInTransaction} from './crm-client-duplicates.mjs';
const deny=(status,code)=>{throw new Ai01Error(status,code)};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const exact=(p,keys)=>{if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)))deny(400,'INVALID_FIELDS')};
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&hex.test(a)&&hex.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
export const syntheticCard=Object.freeze({name:'AI01A SYNTHETIC CLIENT',phone:'094111222',email:'',address:'',notes:'AI01A synthetic acceptance only'});
const allowed=normalizeCard(syntheticCard),allowedDigest=cardDigest(allowed);
const editable=({name,phone,email,address,notes})=>({name,phone,email,address,notes});
const pairing=id=>id.replaceAll('-','').slice(0,12).toUpperCase();
const ms=x=>new Date(x).getTime();
export function createAi01a({pool,config,release,sessionInfo,readBody,json,writerContext,afterCreate}){
 if(!config||!/^[a-f0-9]{40}$/.test(release??''))deny(503,'AI01A_CONFIG');
 const mac=(kind,p)=>createHmac('sha256',Buffer.from(config.signingKey,'hex')).update(JSON.stringify(['AI01A_V1',kind,p])).digest('hex');
 const env=(id,digest,expires)=>[config.environment,config.database,config.installation,release,config.owner,'client_create',id,digest,ms(expires)];
 const signEnvelope=(id,digest,expires)=>mac('intent',env(id,digest,expires));
 const token=(r,s,epoch)=>mac('csrf',[...env(r.request_key,r.payload_digest,r.expires_at),s.binding,epoch]);
 async function tx(fn){
  const c=await pool.connect();
  try{
   await c.query('BEGIN');
   const ident=(await c.query('SELECT current_database() AS db,current_user AS role,lane,installation_id::text AS installation FROM ai01_crm.identity WHERE singleton')).rows[0];
   if(!ident||ident.db!==config.database||ident.role!==config.role||ident.lane!==config.environment||ident.installation!==config.installation)deny(503,'AI01A_IDENTITY');
   // Lock one isolated control row before inspecting owner/intent state. No alternate writer.
   await c.query("SET LOCAL lock_timeout='3s'");
   const pilot=(await c.query('SELECT * FROM ai01_crm.owner_pilot WHERE singleton FOR UPDATE')).rows[0];
   if(!pilot)deny(503,'AI01A_PILOT_MISSING');
   pilot.now=(await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
   const out=await fn(c,pilot);await c.query('COMMIT');return out;
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
 }
 const freshTime=(s,now)=>s&&Number.isSafeInteger(s.issued)&&s.issued<=ms(now)+1000&&ms(now)-s.issued<=30*60*1000;
 async function owner(c,p,s){
  const a=(await c.query("SELECT setting_key,setting_value,changed_at FROM public.mvp_settings WHERE setting_key IN ('owner_login','password_hash') ORDER BY setting_key FOR SHARE")).rows;
  const login=a.find(x=>x.setting_key==='owner_login'),pw=a.find(x=>x.setting_key==='password_hash');
  if(!login||login.setting_value!==config.owner||!pw?.setting_value||!freshTime(s,p.now)||s.issued<ms(pw.changed_at)||s.issued<ms(login.changed_at)||(p.invalidated_at&&s.issued<=ms(p.invalidated_at)))deny(403,'OWNER_SESSION_STALE');
  return mac('account_epoch',[login.setting_value,pw.setting_value,ms(login.changed_at),ms(pw.changed_at),p.invalidated_at?ms(p.invalidated_at):null]);
 }
 const admission=p=>{if(!p.armed_at||!p.admission_until||p.closed_at||ms(p.now)<ms(p.armed_at)||ms(p.now)>=ms(p.admission_until))deny(403,'PILOT_CLOSED')};
 async function get(c,id){
  if(typeof id!=='string'||!uuid.test(id))deny(400,'INVALID_INTENT');
  const r=(await c.query('SELECT *,request_key::text,installation_id::text,client_id::text FROM ai01_crm.owner_intents WHERE request_key=$1 FOR UPDATE',[id])).rows[0];
  if(!r)deny(404,'INTENT_NOT_FOUND');
  const card=normalizeCard(editable(r.payload));
  if(r.owner_login!==config.owner||r.installation_id!==config.installation||r.release_sha!==release||!eq(cardDigest(card),r.payload_digest)||!eq(r.payload_digest,allowedDigest)||!eq(signEnvelope(r.request_key,r.payload_digest,r.expires_at),r.envelope_mac)||Object.keys(r.payload).length!==Object.keys(card).length||Object.keys(card).some(k=>r.payload[k]!==card[k]))deny(403,'INTENT_BINDING');
  return {r,card};
 }
 const result=r=>({intentId:r.request_key,requestKey:r.request_key,payloadDigest:r.payload_digest,clientId:r.client_id,saved:true});
 async function receipt(c,r){
  const x=(await c.query('SELECT id::text FROM public.mvp_clients WHERE id=$1 AND request_key=$2',[r.client_id,r.request_key])).rows[0];
  if(!x||x.id!==r.client_id)deny(409,'RECEIPT_ORPHAN');
  return result(r);
 }
 // Called only for logout/password change on this enabled isolated lane.
 async function invalidateSessions(){return tx(async c=>{
  await c.query('UPDATE ai01_crm.owner_pilot SET invalidated_at=clock_timestamp(),closed_at=COALESCE(closed_at,clock_timestamp()) WHERE singleton');
  await c.query("UPDATE ai01_crm.owner_intents SET state='revoked' WHERE state='pending'");
 })}
 // Correlation only; not authentication. No raw headers, payload or exception text.
 const traceUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
 const traceWindows={health:{start:0,count:0},closed:{start:0,count:0}};
 function observe(req,res,kind){
  const id=req.headers['x-ai01a-trace'];
  if(typeof id!=='string'||!traceUuid.test(id))return;
  const w=traceWindows[kind],now=Date.now();
  if(now-w.start>=60000){w.start=now;w.count=0}
  if(w.count>=16)return;
  w.count++;
  const health=kind==='health';
  // Echo only when an allowlisted observation was emitted. Never change the business response.
  try{
   console.info('AI01A_TRACE '+JSON.stringify({traceId:id,route:health?'GET /health':'POST /api/ai01a/intent',status:health?200:403,code:health?'HEALTH_OK':'PILOT_CLOSED',release,installation:config.installation}));
   res.setHeader('X-AI01A-Trace',id);
  }catch{}
 }
 let intakeWindow=0,intakeCount=0,intakeInFlight=0;
 async function handle(req,res,path){
  const op=path.slice('/api/ai01a/'.length);
  if(req.method!=='POST'||!['intent','inspect','confirm','revoke'].includes(op))deny(404,'AI01A_ROUTE_NOT_FOUND');
  if(op==='intent'){
   // Public intake is deliberately untrusted; no owner claim, credential, CRM query or result.
   if(req.headers.cookie||req.headers.authorization)deny(400,'UNTRUSTED_INTAKE_ONLY');
   const now=Date.now();if(now-intakeWindow>=60000){intakeWindow=now;intakeCount=0}
   if(++intakeCount>16||intakeInFlight>=2)deny(429,'INTAKE_RATE_LIMIT');
   intakeInFlight++;
   try{
   const b=await readBody(req,1024);exact(b,['card','installation','release']);
   exact(b.card,Object.keys(syntheticCard));
   const card=normalizeCard(b.card);
   if(b.installation!==config.installation||b.release!==release||!eq(cardDigest(card),allowedDigest))deny(400,'SYNTHETIC_SCOPE_ONLY');
   const out=await tx(async(c,p)=>{
    admission(p);
    const counts=(await c.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE state='pending' AND expires_at>clock_timestamp())::int AS active,count(*) FILTER(WHERE state='committed')::int AS done FROM ai01_crm.owner_intents")).rows[0];
    if(counts.done||counts.total>=8||counts.active>=1)deny(429,'PILOT_LIMIT');
    const id=randomUUID(),expires=new Date(Math.min(ms(p.now)+300000,ms(p.admission_until)));
    await c.query('INSERT INTO ai01_crm.owner_intents(request_key,owner_login,installation_id,release_sha,payload,payload_digest,envelope_mac,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,config.owner,config.installation,release,JSON.stringify(card),allowedDigest,signEnvelope(id,allowedDigest,expires),p.now,expires]);
    return {intentId:id,pairing:pairing(id),payloadDigest:allowedDigest,approvalUrl:config.origin+'/ai01a/approval?intent='+id,expiresAt:expires.toISOString(),saved:false};
   });
   return json(res,201,out);
   }catch(e){
    if(e instanceof Ai01Error&&e.status===403&&e.message==='PILOT_CLOSED')observe(req,res,'closed');
    throw e;
   }finally{intakeInFlight--}
  }
  // Never trust identity fields from the tool; browser owner session and strict origin precede DB.
  const s=sessionInfo(req);
  if(!s)deny(401,'OWNER_REQUIRED');
  if(req.headers.origin!==config.origin||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')deny(403,'ORIGIN_REQUIRED');
  const b=await readBody(req,1024);
  exact(b,op==='inspect'?['intentId']:['intentId','payloadDigest','pairing','csrf']);
  const out=await tx(async(c,p)=>{
   const epoch=await owner(c,p,s);
   const {r,card}=await get(c,b.intentId);
   const expired=ms(p.now)>=ms(r.expires_at);
   if(op==='inspect'){
    if(r.state==='committed')return {...await receipt(c,r),card,action:'client_create',environment:config.environment,pairing:pairing(r.request_key),expiresAt:new Date(r.expires_at).toISOString(),csrf:token(r,s,epoch)};
    admission(p);if(expired||r.state!=='pending')deny(403,'INTENT_INACTIVE');
    return {intentId:r.request_key,card,action:'client_create',environment:config.environment,release,installation:config.installation,payloadDigest:r.payload_digest,pairing:pairing(r.request_key),expiresAt:new Date(r.expires_at).toISOString(),csrf:token(r,s,epoch),saved:false};
   }
   if(b.pairing!==pairing(r.request_key)||!eq(b.payloadDigest,r.payload_digest)||!eq(b.csrf,token(r,s,epoch)))deny(403,'CONFIRMATION_BINDING');
   if(op==='revoke'){
    await c.query('UPDATE ai01_crm.owner_pilot SET closed_at=COALESCE(closed_at,clock_timestamp()) WHERE singleton');
    await c.query("UPDATE ai01_crm.owner_intents SET state='revoked' WHERE state='pending'");
    return {revoked:true};
   }
   admission(p);if(expired||r.state==='revoked')deny(403,'INTENT_INACTIVE');
   if(r.state==='committed')return {...await receipt(c,r),replayed:true};
   if((await c.query("SELECT 1 FROM ai01_crm.owner_intents WHERE state='committed' LIMIT 1")).rows.length)deny(409,'PILOT_CONSUMED');
   // Check again after any preceding lock waits. The canonical writer and receipt remain atomic.
   p.now=(await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
   admission(p);if(ms(p.now)>=ms(r.expires_at))deny(403,'INTENT_INACTIVE');
   const saved=await guardedClientActionInTransaction({...writerContext,client:c,type:'client_create',p:card,key:r.request_key,strictNew:true});
   if(!saved.saved||saved.deduplicatedRequest||!uuid.test(saved.item?.id??'')||saved.item.request_key!==r.request_key)deny(502,'CANONICAL_UNCONFIRMED');
   const changed=(await c.query("UPDATE ai01_crm.owner_intents SET state='committed',client_id=$2,committed_at=clock_timestamp() WHERE request_key=$1 AND state='pending' AND expires_at>clock_timestamp() RETURNING client_id::text",[r.request_key,saved.item.id])).rows[0];
   if(!changed||changed.client_id!==saved.item.id)deny(502,'RECEIPT_UNCONFIRMED');
   return {...result({...r,client_id:changed.client_id}),replayed:false};
  });
  if(op==='confirm'&&out.saved&&!out.replayed)await afterCreate({requestKey:out.requestKey});
  return json(res,200,out);
 }
 return Object.freeze({handle,invalidateSessions,observeHealth:(req,res)=>observe(req,res,'health')});
}
