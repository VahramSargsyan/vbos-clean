// TEST only. One authenticated native owner consent, two fixed synthetic permits.
// Queue tickets are short-lived bearer capabilities for one exact request; not identity credentials.
import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {canonical,issueTestCommandAuthorization,TEST_COMMAND_TTL_MS} from './isolated-command-engine.mjs';
const fail=(status,code)=>{const e=Error(code);e.status=status;throw e};
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&/^[0-9a-f]{64}$/.test(a)&&/^[0-9a-f]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
export function createIceOwnerBatch({businessPool,queuePool,config,queueInstallation,release,permit}){
 if(!permit?.enabled||config?.environment!=='AI01_CRM_TEST'||config.database!=='vbos_ai01_crm_test'||config.role!=='vbos_ai01_runtime'||release!==permit.approvedRelease)throw Error('ICE_OWNER_BATCH_CONFIG');
 const inside=now=>now>=permit.startMs&&now<permit.endMs;
 async function transaction(pool,fn){
  const c=await pool.connect();
  try{await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='10s'");const r=await fn(c);await c.query('COMMIT');return r;}
  catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 }
 async function businessIdentity(c){
  const i=(await c.query('SELECT current_database() db,current_user actor,session_user login,lane,installation_id::text installation,clock_timestamp() now FROM ai01_crm.identity WHERE singleton')).rows[0];
  if(!i||i.db!==config.database||i.actor!==config.role||i.login!==config.role||i.lane!==config.environment||i.installation!==config.installation)fail(503,'ICE_OWNER_TARGET');
  return +new Date(i.now);
 }
 async function control(c,write){
  const row=(await c.query('SELECT invalidated_ms FROM ai01_crm.ice_owner_control WHERE singleton '+(write?'FOR UPDATE':'FOR SHARE'))).rows[0];
  if(!row)fail(503,'ICE_OWNER_CONTROL');
  const p=(await c.query("SELECT (armed_at IS NOT NULL AND admission_until>clock_timestamp() AND closed_at IS NULL) AS open,invalidated_at FROM ai01_crm.owner_pilot WHERE singleton FOR SHARE")).rows[0];
  if(!p||p.open)fail(403,'ICE_LEGACY_PILOT_CONFLICT');
  return Math.max(Number(row.invalidated_ms),p.invalidated_at?+new Date(p.invalidated_at):0);
 }
 async function account(c){
  const rows=(await c.query("SELECT setting_key,setting_value,changed_at FROM public.mvp_settings WHERE setting_key IN ('owner_login','password_hash') ORDER BY setting_key FOR SHARE")).rows;
  const login=rows.find(x=>x.setting_key==='owner_login'),pw=rows.find(x=>x.setting_key==='password_hash');
  if(!login||login.setting_value!==config.owner||!pw?.setting_value)fail(403,'ICE_OWNER_ACCOUNT');
  return {changed:Math.max(+new Date(login.changed_at),+new Date(pw.changed_at)),epoch:createHmac('sha256',Buffer.from(config.signingKey,'hex')).update(canonical(['VBOS/ICE/V2/owner-epoch',config.owner,pw.setting_value,+new Date(login.changed_at),+new Date(pw.changed_at)])).digest('hex')};
 }
 async function publish(batch){
  return transaction(queuePool,async c=>{
   const q=(await c.query('SELECT current_database() db,current_user actor,session_user login,installation_id::text installation,clock_timestamp() now FROM ice.identity WHERE singleton')).rows[0];
   if(!q||q.db!=='vbos_ice_test'||q.actor!=='vbos_ice_worker'||q.login!==q.actor||q.installation!==queueInstallation||!inside(+new Date(q.now))||+new Date(q.now)>=Number(batch.expires_ms))fail(503,'ICE_TICKET_TARGET');
   await c.query('DELETE FROM ice.authorization_tickets WHERE expires_ms<=extract(epoch FROM clock_timestamp())*1000');
   for(const key of [batch.key_a,batch.key_b]){
    const payload=issueTestCommandAuthorization({config,release,queueInstallation,key,issuedAt:Number(batch.issued_ms),expiresAt:Number(batch.expires_ms)});
    await c.query('INSERT INTO ice.authorization_tickets(request_key,payload,expires_ms) SELECT $1::uuid,$2::jsonb,$3::bigint WHERE NOT EXISTS(SELECT 1 FROM ice.commands WHERE request_key=$1) ON CONFLICT(request_key) DO NOTHING',[key,payload,batch.expires_ms]);
    const saved=(await c.query('SELECT payload,expires_ms FROM ice.authorization_tickets WHERE request_key=$1',[key])).rows[0];
    if(saved&&(canonical(saved.payload)!==canonical(payload)||Number(saved.expires_ms)!==Number(batch.expires_ms)))fail(409,'ICE_TICKET_CONFLICT');
   }
  });
 }
 async function issue(sessionIssued){
  if(permit.cleanupOnly)fail(403,'ICE_CLEANUP_ONLY');
  const batch=await transaction(businessPool,async c=>{
   const now=await businessIdentity(c),invalidated=await control(c,true),a=await account(c);
   if(!inside(now)||!Number.isSafeInteger(sessionIssued)||sessionIssued>now+1000||now-sessionIssued>1800000||sessionIssued<a.changed||sessionIssued<=invalidated)fail(403,'ICE_OWNER_SESSION_STALE');
   const previous=(await c.query('SELECT * FROM ai01_crm.ice_owner_batches WHERE release_sha=$1 AND window_start_ms=$2 FOR UPDATE',[release,permit.startMs])).rows[0];
   if(previous){
    if(previous.revoked_at||Number(previous.expires_ms)<=now||!equal(previous.owner_epoch,a.epoch))fail(403,'ICE_BATCH_CLOSED');
    return previous;
   }
   const expires=Math.min(now+TEST_COMMAND_TTL_MS,permit.endMs);
   if(expires<=now)fail(403,'ICE_BATCH_CLOSED');
   return (await c.query('INSERT INTO ai01_crm.ice_owner_batches(release_sha,window_start_ms,issued_ms,expires_ms,owner_epoch,key_a,key_b) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[release,permit.startMs,now,expires,a.epoch,randomUUID(),randomUUID()])).rows[0];
  });
  await publish(batch);
  return {authorized:true,operation:'client_create',syntheticOnly:true,maximumCommands:2,expiresAt:Number(batch.expires_ms)};
 }
 // Invoked by canonical worker inside its existing business transaction, before any writer call.
 async function authorize(c,row){
  try{
   const invalidated=await control(c,false),a=await account(c);
   const now=await businessIdentity(c);
   const b=(await c.query('SELECT * FROM ai01_crm.ice_owner_batches WHERE release_sha=$1 AND window_start_ms=$2 AND (key_a=$3 OR key_b=$3) FOR SHARE',[release,permit.startMs,row.request_key])).rows[0];
   return !!b&&!b.revoked_at&&inside(now)&&now<Number(b.expires_ms)&&Number(b.issued_ms)>invalidated&&equal(b.owner_epoch,a.epoch)&&Number(b.issued_ms)===row.payload.issuedAt&&Number(b.expires_ms)===row.payload.expiresAt;
  }catch(e){if(e.status===403)return false;throw e;}
 }
 async function revoke(){
  return transaction(businessPool,async c=>{
   const now=await businessIdentity(c);await control(c,true);
   await c.query('UPDATE ai01_crm.ice_owner_control SET invalidated_ms=GREATEST(invalidated_ms,$1) WHERE singleton',[now]);
   await c.query('UPDATE ai01_crm.ice_owner_batches SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL');
   return {revoked:true};
  });
 }
 return Object.freeze({issue,authorize,revoke});
}
