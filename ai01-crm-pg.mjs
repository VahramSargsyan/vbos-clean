import {timingSafeEqual} from 'node:crypto';
import {Ai01Error,cardDigest} from './ai01-crm.mjs';
import {guardedClientActionInTransaction} from './crm-client-duplicates.mjs';
const fail=(status,code)=>{throw new Ai01Error(status,code)};
const db='vbos_ai01_crm_test',lane='AI01_CRM_TEST';
const uuidRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hexRe=/^[a-f0-9]{64}$/;
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&hexRe.test(a)&&hexRe.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
export function assertAi01Config(env){
 if(env.AI01_ENABLED!=='true')return null;
 const u=new URL(env.DATABASE_URL),o=new URL(env.ALLOWED_ORIGIN);
 const local=env.NODE_ENV==='test'&&env.MVP_DATABASE_SSL==='disable'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&['localhost','127.0.0.1','[::1]'].includes(o.hostname);
 if(!['postgresql:','postgres:'].includes(u.protocol)||u.hash||[...u.searchParams.keys()].some(k=>k!=='sslmode')||u.searchParams.getAll('sslmode').length>1||(!local&&u.searchParams.has('sslmode')&&u.searchParams.get('sslmode')!=='verify-full')||(!local&&env.MVP_DATABASE_SSL==='disable')||u.pathname!=='/'+db||u.hostname!==env.AI01_DB_HOST||decodeURIComponent(u.username)!==env.AI01_DB_ROLE||
    !env.AI01_DB_ROLE||!uuidRe.test(env.AI01_INSTALLATION_ID??'')||!uuidRe.test(env.AI01_GRANT_ID??'')||
    !hexRe.test(env.AI01_SIGNING_KEY??'')||!/^[a-z0-9_.-]{3,48}$/.test(env.AI01_OWNER??'')||
    o.origin!==env.ALLOWED_ORIGIN||(!local&&(o.protocol!=='https:'||o.hostname!=='vbos-ai01-crm-test.onrender.com'||!u.hostname.endsWith('.neon.tech'))))
  fail(503,'AI01_CONFIG_FENCE');
 return Object.freeze({environment:lane,database:db,owner:env.AI01_OWNER,grantId:env.AI01_GRANT_ID,
  signingKey:env.AI01_SIGNING_KEY,installation:env.AI01_INSTALLATION_ID,role:env.AI01_DB_ROLE,origin:o.origin});
}
export function createAi01PgStore({pool,config,writerContext}){
 async function identity(c){
  const r=(await c.query("SELECT current_database() AS db,current_user AS role,lane,installation_id::text AS installation FROM ai01_crm.identity WHERE singleton=true")).rows[0];
  if(!r||r.db!==db||r.role!==config.role||r.lane!==lane||r.installation!==config.installation)fail(503,'AI01_DB_IDENTITY');
 }
 async function transaction(fn){
  const c=await pool.connect();
  try{await c.query('BEGIN');await identity(c);const result=await fn(c);await c.query('COMMIT');return result}
  catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}
  finally{c.release()}
 }
 function scope(a){if(!a||a.id!==config.grantId||a.owner!==config.owner||a.lane!==lane||a.database!==db)fail(403,'AI01_SCOPE_DENIED')}
 async function lockGrant(c,a,machine){
  scope(a);
  const row=(await c.query("SELECT token_hash,revoked_at,expires_at>clock_timestamp() AS active FROM ai01_crm.grants WHERE id=$1 AND owner_login=$2 FOR SHARE",[a.id,a.owner])).rows[0];
  if(!row||row.revoked_at||!row.active)fail(403,'GRANT_DENIED');
  if(machine&&!equal(row.token_hash,a.tokenHash))fail(401,'INVALID_GRANT');
 }
 const receipt=(c,key,id)=>c.query("SELECT r.client_id::text AS id,r.request_key::text AS \"requestKey\",r.payload_digest AS \"payloadDigest\" FROM ai01_crm.receipts r JOIN public.mvp_clients c ON c.id=r.client_id AND c.request_key=r.request_key WHERE r.request_key=$1 AND r.grant_id=$2",[key,id]).then(r=>r.rows[0]??null);
 const api=(c,a)=>({
  searchClients:async(q,limit)=>(await c.query("SELECT id,name,phone,status FROM public.mvp_clients WHERE id::text=$1 OR strpos(lower(name),lower($1))>0 OR strpos(phone,$1)>0 OR (public.mvp_crm_phone_canonical($1)<>'' AND public.mvp_crm_phone_canonical(phone)=public.mvp_crm_phone_canonical($1)) ORDER BY created_at DESC,id DESC LIMIT $2",[q,Math.min(limit,20)])).rows,
  findPhoneDuplicates:async(phone)=>(await c.query("SELECT id,name,phone,status FROM public.mvp_clients WHERE status<>'archived' AND phone<>'' AND public.mvp_crm_phone_canonical($1)<>'' AND public.mvp_crm_phone_canonical(phone)=public.mvp_crm_phone_canonical($1) ORDER BY id LIMIT 20",[phone])).rows,
  readReceipt:(key,id)=>receipt(c,key,id),
  async commitCanonicalClient(b){
   if(b.grantId!==a.id||b.owner!==a.owner||b.lane!==lane||b.database!==db||!equal(cardDigest(b.card),b.payloadDigest))fail(403,'AI01_BINDING');
   await c.query('SELECT pg_advisory_xact_lock(151107,hashtext($1::text))',[b.requestKey]);
   const old=(await c.query("SELECT grant_id::text,owner_login,payload_digest,client_id::text FROM ai01_crm.receipts WHERE request_key=$1",[b.requestKey])).rows[0];
   if(old){
    if(old.grant_id!==a.id||old.owner_login!==a.owner||!equal(old.payload_digest,b.payloadDigest))fail(409,'KEY_CONFLICT');
    const r=await receipt(c,b.requestKey,a.id);if(!r)fail(409,'RECEIPT_ORPHAN');return {...r,replayed:true};
   }
   const result=await guardedClientActionInTransaction({...writerContext,client:c,type:'client_create',p:b.card,key:b.requestKey,strictNew:true});
   if(!result.saved||result.deduplicatedRequest||!uuidRe.test(result.item?.id??'')||result.item.request_key!==b.requestKey)fail(502,'CANONICAL_UNCONFIRMED');
   await c.query('INSERT INTO ai01_crm.receipts(request_key,grant_id,owner_login,payload_digest,client_id) VALUES($1,$2,$3,$4,$5)',[b.requestKey,a.id,a.owner,b.payloadDigest,result.item.id]);
   return {id:result.item.id,requestKey:b.requestKey,payloadDigest:b.payloadDigest,replayed:false};
  }
 });
 const withGrant=(a,fn,machine=true)=>transaction(async c=>{await lockGrant(c,a,machine);return fn(api(c,a))});
 return Object.freeze({
  verifyTarget:()=>transaction(async()=>true),
  withGrant:(a,fn)=>withGrant(a,fn),
  withOwnerGrant:(a,fn)=>withGrant(a,fn,false),
  async saveApproval(a,approval){
   return transaction(async c=>{
    await lockGrant(c,a,false);
    const r=await c.query('INSERT INTO ai01_crm.approvals(request_key,grant_id,payload_digest,approval_token) VALUES($1,$2,$3,$4) ON CONFLICT(request_key) DO UPDATE SET approval_token=EXCLUDED.approval_token WHERE ai01_crm.approvals.grant_id=EXCLUDED.grant_id AND ai01_crm.approvals.payload_digest=EXCLUDED.payload_digest RETURNING request_key',[approval.requestKey,a.id,approval.payloadDigest,approval.approvalToken]);
    if(r.rows.length!==1)fail(409,'APPROVAL_KEY_CONFLICT');
    return {requestKey:approval.requestKey,payloadDigest:approval.payloadDigest,approved:true};
   });
  },
  async getApproval(a,key,digest){
   return transaction(async c=>{await lockGrant(c,a,true);const r=(await c.query('SELECT approval_token FROM ai01_crm.approvals WHERE request_key=$1 AND grant_id=$2 AND payload_digest=$3',[key,a.id,digest])).rows[0];if(!r)fail(403,'APPROVAL_REQUIRED');return r.approval_token});
  },
  async revokeGrant(a){
   scope(a);return transaction(async c=>{
    const r=await c.query('UPDATE ai01_crm.grants SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE id=$1 AND owner_login=$2 RETURNING revoked_at',[a.id,a.owner]);
    if(r.rows.length!==1)fail(403,'GRANT_DENIED');return {revoked:true};
   });
  }
 });
}
