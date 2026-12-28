// First narrow, isolated command. No PROD authority, no generic SQL or action dispatcher.
import {createHash,timingSafeEqual} from 'node:crypto';
import {digest,receiptSigner} from './isolated-command-engine.mjs';
export const assistantClientPath='/api/assistant/client-create';
const fields={name:160,phone:60,email:200,address:500,notes:5000};
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=value=>createHash('sha256').update(value).digest();
// The previously qualified isolated AI01 installation is the ONLY hosted lane.
const hostedInstallation='96fe48b3-1310-41bc-9e84-ebdec2858126';
export function testPermit(env,config,now=Date.now()){
 if(env.AI_CLIENT_CREATE_TEST_ENABLED!=='true'||env.ICE_TEST_ENABLED==='true'||env.NEON_DIRECT_TEST_ENABLED==='true')return null;
 if(config?.environment!=='AI01_CRM_TEST'||config.database!=='vbos_ai01_crm_test'||config.role!=='vbos_ai01_runtime')return null;
 const local=env.NODE_ENV==='test'&&env.MVP_DATABASE_SSL==='disable'&&config.origin.startsWith('http://127.0.0.1:');
 if(!local&&(config.origin!=='https://vbos-ai01-crm-test.onrender.com'||config.installation!==hostedInstallation))return null;
 const release=env.RENDER_GIT_COMMIT,requestId=env.AI_CLIENT_CREATE_TEST_REQUEST_ID;
 if(!/^[0-9a-f]{40}$/.test(release??'')||release!==env.AI_CLIENT_CREATE_TEST_RELEASE||!uuid4.test(requestId??''))return null;
 const tokenDigest=env.AI_CLIENT_CREATE_TEST_TOKEN_SHA256||'',start=Number(env.AI_CLIENT_CREATE_TEST_START_MS),end=Number(env.AI_CLIENT_CREATE_TEST_END_MS);
 if(!/^[0-9a-f]{64}$/.test(tokenDigest)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||end-start>1800000||now<start||now>=end)return null;
 return {digest:Buffer.from(tokenDigest,'hex'),start,end,requestId:requestId.toLowerCase(),release};
}
export function authorizeTestClient(req,permit,AppError,now=Date.now()){
 if(!permit||now<permit.start||now>=permit.end)throw new AppError(404,'AI_CLIENT_CREATE_DISABLED');
 if(req.method!=='POST')throw new AppError(405,'AI_CLIENT_CREATE_POST_ONLY');
 // This is deliberately server-to-server, not a credential usable by a web page.
 if(req.headers.origin!==undefined||req.headers.cookie!==undefined)throw new AppError(403,'AI_CLIENT_CREATE_SERVER_ONLY');
 const a=req.headers.authorization;
 if(typeof a!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(a)||!timingSafeEqual(hash(a.slice(7)),permit.digest))
  throw new AppError(401,'AI_CLIENT_CREATE_UNAUTHORIZED');
}
export function parseTestClient(body,AppError){
 const bad=()=>new AppError(400,'AI_CLIENT_CREATE_INVALID_INPUT');
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['requestId','client'].includes(k))||typeof body.requestId!=='string'||!uuid4.test(body.requestId))throw bad();
 const c=body.client;
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!Object.hasOwn(fields,k)))throw bad();
 const p={};
 for(const [k,max] of Object.entries(fields)){
  if(c[k]!==undefined&&typeof c[k]!=='string')throw bad();
  p[k]=(c[k]??'').trim();
  if(p[k].length>max||/\p{Cc}/u.test(p[k]))throw bad();
 }
 if(!p.name.startsWith('AI TEST ')||p.name.length<9||
    (p.phone&&!/^55501[0-9]{2}$/.test(p.phone))||
    (p.email&&!/^[a-z0-9._+-]+@example\.invalid$/i.test(p.email))||
    (p.address&&!p.address.startsWith('TEST '))||
    (p.notes&&!p.notes.startsWith('Synthetic')))throw bad();
 // Domain-separated deterministic UUID, not the native owner request ID.
 const b=hash('VBOS/AI/client_create/v1:'+body.requestId.toLowerCase()).subarray(0,16);b[6]=(b[6]&15)|0x40;b[8]=(b[8]&63)|0x80;
 const hex=b.toString('hex'),key=hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
 return {requestId:body.requestId.toLowerCase(),p:{...p,requestKey:key}};
}
// Reuse the already qualified transaction-bound CRM writer, not a second writer.
export async function runTestClient({body,AppError,permit,config,pool,writer,writerContext}){
 const {requestId,p}=parseTestClient(body,AppError);
 if(requestId!==permit.requestId)throw new AppError(403,'AI_CLIENT_CREATE_REQUEST_NOT_AUTHORIZED');
 const c=await pool.connect();let item;
 try{
  await c.query('BEGIN');
  await c.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='10s'");
  const target=(await c.query('SELECT current_database() db,current_user actor,session_user login,lane,installation_id::text installation,clock_timestamp() now FROM ai01_crm.identity WHERE singleton')).rows[0];
  const now=+new Date(target?.now);
  if(!target||target.db!==config.database||target.actor!==config.role||target.login!==config.role||target.lane!==config.environment||target.installation!==config.installation||now<permit.start||now>=permit.end)throw new AppError(403,'AI_CLIENT_CREATE_TARGET');
  const owner=(await c.query("SELECT setting_value FROM public.mvp_settings WHERE setting_key='owner_login'")).rows[0]?.setting_value;
  const legacy=(await c.query("SELECT (armed_at IS NOT NULL AND admission_until>clock_timestamp() AND closed_at IS NULL) AS open FROM ai01_crm.owner_pilot WHERE singleton")).rows[0];
  const active=(await c.query("SELECT count(*)::int n FROM ai01_crm.ice_owner_batches WHERE revoked_at IS NULL AND expires_ms>extract(epoch FROM clock_timestamp())*1000")).rows[0]?.n;
  if(owner!==config.owner||!legacy||legacy.open||active!==0)throw new AppError(403,'AI_CLIENT_CREATE_CONFLICTING_AUTHORITY');
  await c.query('SELECT pg_advisory_xact_lock(151108,hashtext($1::text))',[p.requestKey]);
  item=(await c.query('SELECT * FROM public.mvp_clients WHERE request_key=$1 FOR UPDATE',[p.requestKey])).rows[0];
  if(!item){
    const r=await writer({...writerContext,client:c,type:'client_create',p,key:p.requestKey,strictNew:true});
    if(!r?.saved||r.deduplicatedRequest||r.item?.request_key!==p.requestKey)throw new AppError(503,'AI_CLIENT_CREATE_NOT_CONFIRMED');
    item=(await c.query('SELECT * FROM public.mvp_clients WHERE id=$1 AND request_key=$2',[r.item.id,p.requestKey])).rows[0];
  }
  if(!item?.id||!item.created_at||item.request_key!==p.requestKey)throw new AppError(503,'AI_CLIENT_CREATE_NOT_CONFIRMED');
  if(Object.keys(fields).some(k=>(item[k]??'')!==p[k]))throw new AppError(409,'AI_CLIENT_CREATE_REQUEST_CONFLICT');
  await c.query('COMMIT');
 }catch(e){
  await c.query('ROLLBACK').catch(()=>{});
  if(e instanceof AppError&&e.status===409)throw new AppError(409,'AI_CLIENT_CREATE_CONFLICT');
  throw e;
 }finally{c.release();}
 const signer=receiptSigner(config.signingKey);
 const receipt={version:1,contract:'AI_DIRECT_TEST_V1',committed:true,operation:'client_create',requestId,requestKey:p.requestKey,clientId:item.id,createdAt:new Date(item.created_at).toISOString(),installation:config.installation,release:permit.release,payloadDigest:digest(Object.fromEntries(Object.keys(fields).map(k=>[k,p[k]]))),keyId:signer.keyId};
 return {receipt,signature:signer.sign(receipt)};
}
