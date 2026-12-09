// Bounded TEST-only adapter derived from PR40 #7562443184 draft; no parallel writer.
export const VALID_KEY='ad13a501-0565-4bf0-8be3-265e1a020001';
export const INVALID_KEY='ad13a501-0565-4bf0-8be3-265e1a020002';
export const CARD=Object.freeze({name:'NEON DIRECT SYNTHETIC CLIENT',phone:'',email:'',address:'',notes:'NEON_DIRECT_TEST_ONLY'});
const DB='vbos_ai01_crm_test',LANE='AI01_CRM_TEST',RUNTIME='vbos_ai01_runtime',ASSISTANT='vbos_ai_assistant_test';
const SHA=/^[a-f0-9]{40}$/,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/,HEX=/^[a-f0-9]{64}$/;
const TABLE='ai01_crm.neon_direct_client_commands';
const stop=code=>{throw Error(code)};
export function createDraftProcessor({pool,config,release,permit,normalizeCard,cardDigest,guardedClientActionInTransaction,writerContext,afterCreate}){
 if(!permit||permit.enabled!==true)return Object.freeze({processOne:async()=>({status:'DISABLED'})});
 const {startMs,endMs,approvedRelease}=permit;
 if(!config||config.environment!==LANE||config.database!==DB||config.role!==RUNTIME||!UUID.test(config.installation??'')||!SHA.test(release??'')||release!==approvedRelease||!Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||endMs<=startMs||endMs-startMs>30*60*1000)stop('CONFIG_FENCE');
 const allowedDigest=cardDigest(normalizeCard(CARD));
 if(!HEX.test(allowedDigest))stop('DIGEST_FENCE');
 const inWindow=now=>Number.isFinite(now)&&now>=startMs&&now<endMs;
 async function processOne(){
  const c=await pool.connect();let committed;
  try{
   await c.query('BEGIN');
   const ident=(await c.query('SELECT current_database() AS db,current_user AS role,session_user AS login,lane,installation_id::text AS installation,clock_timestamp() AS now FROM ai01_crm.identity WHERE singleton')).rows[0];
   if(!ident||ident.db!==DB||ident.role!==RUNTIME||ident.login!==RUNTIME||ident.lane!==LANE||ident.installation!==config.installation)stop('TARGET_FENCE');
   if(!inWindow(new Date(ident.now).getTime()))stop('WINDOW_CLOSED');
   // Preserve independent owner pilot. No legacy grant or owner-intent activation.
   const pilot=(await c.query('SELECT (armed_at IS NOT NULL AND admission_until>clock_timestamp() AND closed_at IS NULL) AS open FROM ai01_crm.owner_pilot WHERE singleton FOR SHARE')).rows[0];
   if(!pilot||pilot.open)stop('OWNER_PILOT_CONFLICT');
   const row=(await c.query(`SELECT request_key::text,submitted_by::text,payload,created_at FROM ${TABLE} WHERE state='pending' ORDER BY created_at,request_key LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
   if(!row){await c.query('COMMIT');return {status:'IDLE'};}
   if(row.submitted_by!==ASSISTANT||![VALID_KEY,INVALID_KEY].includes(row.request_key)||!inWindow(new Date(row.created_at).getTime()))stop('COMMAND_FENCE');
   let card,digest=null,error=null,clientId=null,snapshot=null;
   try{card=normalizeCard(row.payload);digest=cardDigest(card);}
   catch(e){if(e?.status===400)error='INVALID_CARD';else throw e;}
   if(!error&&(row.request_key!==VALID_KEY||digest!==allowedDigest))error='SYNTHETIC_SCOPE_ONLY';
   if(!error){
    await c.query('SAVEPOINT neon_direct_writer');
    try{
     const result=await guardedClientActionInTransaction({...writerContext,client:c,type:'client_create',p:card,key:row.request_key,strictNew:true});
     if(!result?.saved||result.deduplicatedRequest||!UUID.test(result.item?.id??'')||result.item.request_key!==row.request_key)stop('CANONICAL_UNCONFIRMED');
     clientId=result.item.id;
     const persisted=(await c.query('SELECT id::text,request_key::text,name,status FROM public.mvp_clients WHERE id=$1 AND request_key=$2',[clientId,row.request_key])).rows[0];
     if(!persisted||persisted.id!==clientId||persisted.request_key!==row.request_key||persisted.name!==CARD.name||persisted.status!=='active')stop('CLIENT_READBACK_MISMATCH');
     snapshot=persisted;
    }catch(e){
     if(!(e instanceof writerContext.AppError)||![400,409].includes(e.status))throw e;
     await c.query('ROLLBACK TO SAVEPOINT neon_direct_writer');
     error='CANONICAL_REJECTED';clientId=null;snapshot=null;
    }
    await c.query('RELEASE SAVEPOINT neon_direct_writer');
   }
   const status=error?'rejected':'committed';
   const result=(await c.query(`UPDATE ${TABLE} SET state=$2,payload_digest=$3,client_id=$4,client_snapshot=$5,error_code=$6,finished_at=clock_timestamp() WHERE request_key=$1 AND state='pending' AND clock_timestamp()<$7 RETURNING request_key::text,state,payload_digest,client_id::text,client_snapshot,error_code`,[row.request_key,status,digest,clientId,snapshot,error,new Date(endMs)])).rows;
   if(result.length!==1||result[0].request_key!==row.request_key||result[0].state!==status||result[0].payload_digest!==digest||result[0].client_id!==clientId||result[0].error_code!==error||(snapshot&&result[0].client_snapshot?.id!==clientId))stop('RECEIPT_UNCONFIRMED');
   await c.query('COMMIT');committed=result[0];
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
  finally{c.release();}
  if(committed.state==='committed'&&afterCreate){try{await afterCreate({requestKey:committed.request_key});}catch{return {...committed,postCreate:'RECONCILE'};}}
  return committed;
 }
 return Object.freeze({processOne});
}
// A single local bounded worker in the existing process. No external keepalive, default disabled.
export function startBoundedProcessor({processor,permit,now=Date.now,log=console.info}){
 if(!permit?.enabled)return;
 let timer,stopped=false;
 const halt=()=>{stopped=true;clearTimeout(timer)};
 const tick=async()=>{
  if(stopped)return;
  const t=now();
  if(t>=permit.endMs){halt();return;}
  if(t<permit.startMs){timer=setTimeout(tick,Math.min(2000,permit.startMs-t));timer.unref?.();return;}
  try{const r=await processor.processOne();if(r.status!=='IDLE')log('NEON_DIRECT_TEST_RECEIPT '+JSON.stringify({key:r.request_key,state:r.state,postCreate:r.postCreate??null}));if(r.postCreate==='RECONCILE'){halt();return;}}
  catch{log('NEON_DIRECT_TEST_STOP_RECONCILE');halt();return;}
  timer=setTimeout(tick,2000);timer.unref?.();
 };
 void tick();
 return halt;
}
