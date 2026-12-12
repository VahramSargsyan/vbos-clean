// TEST-only two-database command engine. No arbitrary dispatch or direct business DML.
import {createHash,createHmac,createPrivateKey,createPublicKey,sign,verify,timingSafeEqual} from 'node:crypto';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA=/^[0-9a-f]{40}$/;
const Q='ice.commands', B='ai01_crm.isolated_command_receipts';
export const CARD=Object.freeze({name:'ISOLATED COMMAND SYNTHETIC CLIENT',phone:'',email:'',address:'',notes:'ICE_V1_TEST_ONLY'});
export const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
export const digest=v=>createHash('sha256').update(canonical(v)).digest('hex');
const assert=(ok,code)=>{if(!ok)throw Error(code)};
// Variable-card TEST contract v3: queue carries only a bounded authorization; approved cards remain encrypted on the business side.
export const TEST_COMMAND_TTL_MS=600000;
const exactKeys=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const ownerContextValid=(config,release,queueInstallation)=>config?.environment==='AI01_CRM_TEST'&&config.database==='vbos_ai01_crm_test'&&config.role==='vbos_ai01_runtime'&&UUID.test(config.installation??'')&&UUID.test(queueInstallation??'')&&queueInstallation!==config.installation&&SHA.test(release??'')&&typeof config.owner==='string'&&/^[a-z0-9_.-]{3,48}$/.test(config.owner)&&UUID.test(config.grantId??'')&&/^[0-9a-f]{64}$/.test(config.signingKey??'');
const authMac=(config,release,queueInstallation,key,issuedAt,expiresAt,card)=>createHmac('sha256',Buffer.from(config.signingKey,'hex')).update(canonical(['VBOS/ICE/V3/TEST/owner-command',config.owner,config.grantId,config.environment,config.database,config.installation,queueInstallation,release,key,3,'client_create',digest(card),issuedAt,expiresAt])).digest('hex');
// Server-side issuer primitive only. Never expose as an unauthenticated endpoint or trust an owner field from the queue.
// A future caller must establish owner identity using the existing authenticated owner path first.
export function issueTestCommandAuthorization({config,release,queueInstallation,key,issuedAt,expiresAt,card}){
 assert(card&&typeof card==='object'&&ownerContextValid(config,release,queueInstallation)&&UUID.test(key??'')&&Number.isSafeInteger(issuedAt)&&Number.isSafeInteger(expiresAt)&&expiresAt>issuedAt&&expiresAt-issuedAt<=TEST_COMMAND_TTL_MS,'OWNER_COMMAND_CONFIG');
 return Object.freeze({issuedAt,expiresAt,mac:authMac(config,release,queueInstallation,key,issuedAt,expiresAt,card)});
}
export function verifyTestCommandAuthorization({config,release,queueInstallation,row,now,card}){
 if(!card||!ownerContextValid(config,release,queueInstallation)||row?.contract_version!==3||row.operation!=='client_create'||!UUID.test(row.request_key??'')||!exactKeys(row.payload,['issuedAt','expiresAt','mac']))return false;
 const {issuedAt,expiresAt,mac}=row.payload,createdAt=+new Date(row.created_at);
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(issuedAt)||!Number.isSafeInteger(expiresAt)||!Number.isFinite(createdAt)||expiresAt<=issuedAt||expiresAt-issuedAt>TEST_COMMAND_TTL_MS||createdAt<issuedAt-5000||createdAt>=expiresAt||now<issuedAt-5000||now>=expiresAt||!/^[0-9a-f]{64}$/.test(mac??''))return false;
 return timingSafeEqual(Buffer.from(mac,'hex'),Buffer.from(authMac(config,release,queueInstallation,row.request_key,issuedAt,expiresAt,card),'hex'));
}

export function receiptSigner(secret){
 assert(typeof secret==='string'&&/^[0-9a-f]{64}$/.test(secret),'SIGNING_CONFIG');
 const seed=createHmac('sha256',Buffer.from(secret,'hex')).update('VBOS/ICE/V1/TEST/receipt').digest();
 const key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]),format:'der',type:'pkcs8'});
 const pub=createPublicKey(key);
 const publicKey=pub.export({format:'der',type:'spki'}).toString('base64');
 const keyId=createHash('sha256').update(Buffer.from(publicKey,'base64')).digest('hex');
 return Object.freeze({publicKey,keyId,sign:body=>sign(null,Buffer.from(canonical(body)),key).toString('base64')});
}
export function verifyReceipt(body,signature,pinnedPublicKey){
 try{return verify(null,Buffer.from(canonical(body)),createPublicKey({key:Buffer.from(pinnedPublicKey,'base64'),format:'der',type:'spki'}),Buffer.from(signature,'base64'));}catch{return false;}
}
export function verifyBoundReceipt(body,signature,pinnedPublicKey,expected){
 if(!expected||!body||body.version!==1||!UUID.test(expected.requestKey??'')||!UUID.test(expected.businessInstallation??'')||!UUID.test(expected.queueInstallation??'')||!/^([a-f0-9]{64})$/.test(expected.payloadDigest??''))return false;
 const keyId=createHash('sha256').update(Buffer.from(pinnedPublicKey,'base64')).digest('hex');
 return body.keyId===keyId&&body.requestKey===expected.requestKey&&body.payloadDigest===expected.payloadDigest&&body.businessInstallation===expected.businessInstallation&&body.queueInstallation===expected.queueInstallation&&body.contractVersion===expected.contractVersion&&body.operation===expected.operation&&verifyReceipt(body,signature,pinnedPublicKey);
}
export function queueConnection(env){
 const q=new URL(env.ICE_TEST_QUEUE_URL),b=new URL(env.DATABASE_URL);
 const local=env.NODE_ENV==='test'&&env.MVP_DATABASE_SSL==='disable'&&q.hostname==='127.0.0.1'&&b.hostname==='127.0.0.1';
 assert(['postgresql:','postgres:'].includes(q.protocol)&&!q.hash&&!q.search&&q.pathname==='/vbos_ice_test'&&decodeURIComponent(q.username)==='vbos_ice_worker'&&q.password,'QUEUE_CONFIG');
 assert(local?q.port!==b.port:q.hostname.endsWith('.neon.tech')&&q.hostname!==b.hostname&&q.hostname===env.ICE_TEST_QUEUE_HOST,'QUEUE_ENDPOINT_FENCE');
 return {connectionString:q.toString(),ssl:local?false:{rejectUnauthorized:true},max:2,connectionTimeoutMillis:5000,idleTimeoutMillis:10000};
}
export function createIsolatedProcessor({queuePool,businessPool,config,queueInstallation,release,permit,normalizeCard,guardedClientActionInTransaction,writerContext,afterCreate,signer,authorizeOwnerCommand,consumeOwnerCard,purgeOwnerCards}){
 if(!permit?.enabled)return Object.freeze({processOne:async()=>({status:'DISABLED'})});
 assert(queuePool&&businessPool&&queuePool!==businessPool&&config?.environment==='AI01_CRM_TEST'&&config.database==='vbos_ai01_crm_test'&&config.role==='vbos_ai01_runtime'&&UUID.test(config.installation)&&UUID.test(queueInstallation)&&queueInstallation!==config.installation&&SHA.test(release)&&release===permit.approvedRelease&&Number.isSafeInteger(permit.startMs)&&Number.isSafeInteger(permit.endMs)&&permit.endMs>permit.startMs&&permit.endMs-permit.startMs<=1800000&&signer?.keyId,'CONFIG_FENCE');
 const inWindow=t=>t>=permit.startMs&&t<permit.endMs;
 assert(ownerContextValid(config,release,queueInstallation)&&typeof authorizeOwnerCommand==='function'&&typeof consumeOwnerCard==='function'&&typeof purgeOwnerCards==='function','OWNER_COMMAND_CONFIG');
 const cleanupOnly=permit.cleanupOnly===true;
 async function checkBusiness(c){
  const i=(await c.query('SELECT current_database() db,current_user actor,session_user login,lane,installation_id::text installation,clock_timestamp() now FROM ai01_crm.identity WHERE singleton')).rows[0];
  assert(i&&i.db===config.database&&i.actor===config.role&&i.login===config.role&&i.lane===config.environment&&i.installation===config.installation&&inWindow(+new Date(i.now)),'BUSINESS_TARGET_FENCE');
  const p=(await c.query('SELECT (armed_at IS NOT NULL AND admission_until>clock_timestamp() AND closed_at IS NULL) AS open FROM ai01_crm.owner_pilot WHERE singleton')).rows[0];
  assert(p&&!p.open,'OWNER_PILOT_CONFLICT');
  return +new Date(i.now);
 }
 async function business(row,hash){
  const c=await businessPool.connect();let broken=false;const onError=()=>{broken=true};c.on('error',onError);
  try{
   await c.query('BEGIN');
   await c.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='10s'");
   const now=await checkBusiness(c);
   // Serialize request keys independently of queue locks, including restored queues.
   await c.query('SELECT pg_advisory_xact_lock(151108,hashtext($1))',[row.request_key]);
   const old=(await c.query('SELECT contract_version,operation,payload_digest,state,client_id::text,error_code,finished_at FROM '+B+' WHERE request_key=$1',[row.request_key])).rows[0];
   let result;
   if(old){
    if(old.payload_digest!==hash||old.operation!==row.operation||old.contract_version!==row.contract_version){
     result={state:'rejected',client_id:null,error_code:'KEY_CONFLICT',finished_at:new Date()};
    }else{
     if(old.state==='committed'){
      const saved=(await c.query('SELECT id::text FROM public.mvp_clients WHERE id=$1 AND request_key=$2',[old.client_id,row.request_key])).rows[0];
      assert(saved?.id===old.client_id,'RECEIPT_ORPHAN');
     }
     result=old;
    }
   }else{
    let error=null,clientId=null,card=null;
    if(cleanupOnly)error='EXPIRED_CLEANUP';
    else if(row.contract_version!==3||row.operation!=='client_create')error='OPERATION_DENIED';
    else if(!inWindow(+new Date(row.created_at))||!Number.isSafeInteger(row.payload?.expiresAt)||now>=row.payload.expiresAt)error='EXPIRED';
    else {card=await authorizeOwnerCommand(c,row);if(!verifyTestCommandAuthorization({config,release,queueInstallation,row,now,card}))error='OWNER_COMMAND_DENIED';}
    if(!error){
     // Cap the synthetic lane independent of the command database.
     await c.query('SELECT pg_advisory_xact_lock(151108,0)');
     const n=(await c.query('SELECT count(*)::int n FROM '+B+" WHERE state='committed'")).rows[0].n;
     if(n>=20)error='TEST_LIMIT';
    }
    if(!error){
     await c.query('SAVEPOINT ice_writer');
     try{
      const saved=await guardedClientActionInTransaction({...writerContext,client:c,type:'client_create',p:card,key:row.request_key,strictNew:true});
      assert(saved?.saved&&!saved.deduplicatedRequest&&UUID.test(saved.item?.id)&&saved.item.request_key===row.request_key,'CANONICAL_UNCONFIRMED');
      const persisted=(await c.query('SELECT id::text FROM public.mvp_clients WHERE id=$1 AND request_key=$2',[saved.item.id,row.request_key])).rows[0];
      assert(persisted?.id===saved.item.id,'CLIENT_READBACK');
      clientId=saved.item.id;
     }catch(e){
      if(![400,409].includes(e?.status))throw e;
      await c.query('ROLLBACK TO SAVEPOINT ice_writer');error='CANONICAL_REJECTED';clientId=null;
     }
     await c.query('RELEASE SAVEPOINT ice_writer');
    }
    result=(await c.query('INSERT INTO '+B+' (request_key,contract_version,operation,payload_digest,state,client_id,error_code) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING state,client_id::text,error_code,finished_at',[row.request_key,row.contract_version,row.operation,hash,error?'rejected':'committed',clientId,error])).rows[0];
    assert(result,'DURABLE_RECEIPT_MISSING');
    await consumeOwnerCard(c,row);
   }
   await c.query('COMMIT');
   return result;
  }catch(e){await c.query('ROLLBACK').catch(()=>{broken=true});throw e;}finally{c.removeListener('error',onError);c.release(broken);}
 }
 async function processOne(){
  await purgeOwnerCards();
  const q=await queuePool.connect();let broken=false;const onError=()=>{broken=true};q.on('error',onError);
  try{
   await q.query('BEGIN');
   await q.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='15s'");
   const i=(await q.query('SELECT current_database() db,current_user actor,session_user login,installation_id::text installation,clock_timestamp() now FROM ice.identity WHERE singleton')).rows[0];
   assert(i&&i.db==='vbos_ice_test'&&i.actor==='vbos_ice_worker'&&i.login===i.actor&&i.installation===queueInstallation&&inWindow(+new Date(i.now)),'QUEUE_TARGET_FENCE');
   const gate=(await q.query("SELECT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='ice.commands'::regclass AND conname='ice_v3_pending_envelope' AND convalidated) AS ready")).rows[0];
   assert(gate?.ready,'OPERATIONAL_QUEUE_SCHEMA_REQUIRED');
   await q.query("DELETE FROM ice.authorization_tickets t WHERE t.expires_ms<=extract(epoch FROM clock_timestamp())*1000 OR EXISTS(SELECT 1 FROM ice.commands c WHERE c.request_key=t.request_key AND c.state<>'pending')");
   const expired=" AND (created_at<=clock_timestamp()-interval '10 minutes' OR CASE WHEN jsonb_typeof(payload->'expiresAt')='number' THEN (payload->>'expiresAt')::numeric <= extract(epoch FROM clock_timestamp())*1000 ELSE false END)";
   const row=(await q.query("SELECT request_key::text,contract_version,operation,payload,submitted_by::text,created_at FROM "+Q+" WHERE state='pending'"+(cleanupOnly?expired:"")+" ORDER BY created_at,request_key LIMIT 1 FOR UPDATE SKIP LOCKED")).rows[0];
   if(!row){await q.query('COMMIT');return {status:'IDLE'};}
   assert(UUID.test(row.request_key)&&row.submitted_by==='vbos_ice_submitter'&&row.payload&&typeof row.payload==='object'&&!Array.isArray(row.payload)&&Object.keys(row.payload).length<=16,'COMMAND_FENCE');
   const hash=digest({contractVersion:row.contract_version,operation:row.operation,payload:row.payload});
   const r=await business(row,hash);
   if(r.state==='committed'&&!cleanupOnly&&afterCreate)await afterCreate({requestKey:row.request_key});
   // Business commit precedes publication. Any failure leaves queue pending.
   const body={version:1,requestKey:row.request_key,contractVersion:row.contract_version,operation:row.operation,payloadDigest:hash,state:r.state,result:r.client_id?{clientId:r.client_id}:null,errorCode:r.error_code,finishedAt:new Date(r.finished_at).toISOString(),businessInstallation:config.installation,queueInstallation,keyId:signer.keyId};
   const signature=signer.sign(body);
   const out=await q.query("UPDATE "+Q+" SET state=$2,payload=NULL,payload_digest=$3,result=$4,receipt=$5,signature=$6,error_code=$7,finished_at=clock_timestamp() WHERE request_key=$1 AND state='pending' RETURNING request_key",[row.request_key,r.state,hash,body.result,body,signature,r.error_code]);
   assert(out.rowCount===1,'PUBLICATION_UNCONFIRMED');
   await q.query('DELETE FROM ice.authorization_tickets WHERE request_key=$1',[row.request_key]);
   await q.query('COMMIT');
   return {status:r.state,requestKey:row.request_key};
  }catch(e){await q.query('ROLLBACK').catch(()=>{broken=true});throw e;}finally{q.removeListener('error',onError);q.release(broken);}
 }
 return Object.freeze({processOne});
}
export function startIsolatedProcessor({processor,permit,log=console.info,now=Date.now}){
 if(!permit?.enabled)return ()=>{};
 let timer,stopped=false,failures=0;
 const halt=()=>{stopped=true;clearTimeout(timer);};
 const tick=async()=>{
  if(stopped)return;
  if(now()>=permit.endMs){halt();return;}
  if(now()<permit.startMs){timer=setTimeout(tick,Math.min(2000,permit.startMs-now()));timer.unref?.();return;}
  try{const r=await processor.processOne();failures=0;if(r.status!=='IDLE')log('ICE_TEST_RECEIPT '+r.status);}
  catch{if(++failures>=3){log('ICE_TEST_STOP_RECONCILE');halt();return;}log('ICE_TEST_RECONCILE_RETRY');}
  if(!stopped){timer=setTimeout(tick,2000);timer.unref?.();}
 };
 void tick();return halt;
}
