import {parseCatalogMaterials,preflightCatalogMaterials,runCatalogMaterials} from './assistant-catalog-materials.mjs';
import {parseFeedbackCommand,preflightFeedback,runFeedbackCommand} from './assistant-feedback-contract.mjs';
import {parseWorkerTaskCommand,preflightWorkerTask,runWorkerTaskCommand} from './assistant-worker-task-contract.mjs';
import {parseWorkerShiftCommand,runWorkerShiftCommand,preflightWorkerShift} from './assistant-worker-shift-contract.mjs';
import {parseWorkLogDiagnostic,diagnoseWorkLog} from './assistant-worklog-diagnose.mjs';
import {parseWorkerCreateCommand,runWorkerCreateCommand} from './assistant-worker-create-contract.mjs';
import {parseMasterCreateCommand,runMasterCreateCommand} from './assistant-master-create-contract.mjs';
// Reusable bounded owner grant. No route to generic actions, finance, DB credentials or deletion.
import {createHash,createPrivateKey,createPublicKey,timingSafeEqual} from 'node:crypto';
import {parsePilotClient,runPilotClient} from './assistant-client-create-pilot.mjs';
import {parseWorkLogPilot,runWorkLogPilot} from './assistant-worklog-pilot.mjs';
import {parseCrmCreate,runCrmCreate} from './assistant-crm-create-pilot.mjs';
import {parseScheduleCommand,runScheduleCommand} from './assistant-schedule-contract.mjs';
import {parseOwnerActivityCommand,runOwnerActivityCommand} from './assistant-owner-activity-contract.mjs';
import {parseA1Command,runA1Command} from './assistant-a1-contract.mjs';
import {validA1Date} from './a1-command-contract.mjs';
import {parseWorkdayCommand,runWorkdayCommand,preflightWorkdayCommand} from './assistant-workday-contract.mjs';
import {parseWorkerAssignmentCommand,runWorkerAssignmentCommand} from './assistant-worker-assignment-contract.mjs';
const scopes=['client','lead','object','order','worklog','schedule','owner_activity','a1','workday','worker_assignment','worker_create','master_create','worker_shift','worker_task','feedback','catalog_materials'];
export const runtimePaths=Object.freeze(Object.fromEntries(scopes.map(s=>['/api/assistant/runtime/'+(s==='owner_activity'?'owner-activity-update':s==='worker_assignment'?'worker-assignment-update':s==='catalog_materials'?'catalog-materials-update':s==='feedback'?'feedback-update':s==='worker_task'?'worker-task-update':s==='worker_shift'?'worker-shift-update':s==='worker_create'?'worker-create':s==='master_create'?'master-create':s+(['schedule','a1','workday'].includes(s)?'-update':'-create')),s])));
const hash=s=>createHash('sha256').update(s).digest('hex'), H=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const lock='SELECT pg_advisory_xact_lock(151106,20261228)';
export function runtimeConfig(env){
 const val=k=>env['AI_RUNTIME_'+k];if(val('ENABLED')!=='true')return null;
 let db;try{db=new URL(env.DATABASE_URL);}catch{return null;}
 const local=env.NODE_ENV==='test'&&env.MVP_DATABASE_SSL==='disable'&&db.hostname==='127.0.0.1'&&db.pathname==='/vbos_ai_runtime_ci';
 const prod=env.NODE_ENV!=='test'&&env.MVP_DATABASE_SSL!=='disable'&&env.RENDER_EXTERNAL_URL==='https://vbos-clean-mvp-2026.onrender.com'&&db.hostname.endsWith('.neon.tech')&&db.pathname==='/vbos_mvp_clean';
 if(!['postgres:','postgresql:'].includes(db.protocol)||(!local&&!prod)||!/^([a-f0-9]{40})$/.test(env.RENDER_GIT_COMMIT??'')||!equal(hash(db.hostname),val('DB_HOST_SHA256'))||!['TOKEN_SHA256','DB_ROLE_SHA256','OWNER_SHA256'].every(k=>H.test(val(k)??'')))return null;
 let privateKey,keyId;try{privateKey=createPrivateKey({key:Buffer.from(val('SIGNING_PKCS8_B64')||'','base64'),format:'der',type:'pkcs8'});if(privateKey.asymmetricKeyType!=='ed25519')return null;keyId=hash(createPublicKey(privateKey).export({type:'spki',format:'der'}));}catch{return null;}
 return {local,database:db.pathname.slice(1),release:env.RENDER_GIT_COMMIT,roleDigest:val('DB_ROLE_SHA256'),ownerDigest:val('OWNER_SHA256'),tokenDigest:val('TOKEN_SHA256'),privateKey,keyId};
}
function serverAuth(req,config,E){if(!config)throw new E(404,'AI_RUNTIME_DISABLED');if(req.method!=='POST')throw new E(405,'AI_RUNTIME_POST_ONLY');if(req.headers.origin!==undefined||req.headers.cookie!==undefined)throw new E(403,'AI_RUNTIME_SERVER_ONLY');const a=req.headers.authorization;if(typeof a!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(a)||!equal(hash(a.slice(7)),config.tokenDigest))throw new E(401,'AI_RUNTIME_UNAUTHORIZED');}
async function identity(c,config,E){const r=(await c.query("SELECT current_database() db,current_user actor,session_user login,(SELECT setting_value FROM public.mvp_settings WHERE setting_key='owner_login') owner,clock_timestamp() now")).rows[0];if(!r||r.db!==config.database||r.actor!==r.login||!r.owner||!equal(hash(r.actor),config.roleDigest)||!equal(hash(r.owner),config.ownerDigest))throw new E(403,'AI_RUNTIME_TARGET');return +new Date(r.now);}
const grantView=r=>r?{id:r.id,scopes:r.scopes,createdAt:r.created_at,expiresAt:r.expires_at,active:!r.revoked_at&&+new Date(r.expires_at)>Date.now()}:null;
export async function runtimePolicy({pool,config,body,E}){
 if(!config)return {configured:false,grant:null};await identity(pool,config,E);
 if(!body){const row=(await pool.query('SELECT * FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL ORDER BY created_at DESC LIMIT 1')).rows[0];return {configured:true,grant:grantView(row)};}
 if(body.action==='enable'){
  if(!Array.isArray(body.scopes)||body.scopes.length<1||body.scopes.length>scopes.length||new Set(body.scopes).size!==body.scopes.length||body.scopes.some(s=>!scopes.includes(s))||![1,7,30].includes(body.days))throw new E(400,'AI_RUNTIME_INVALID_GRANT');
 }else if(body.action!=='revoke')throw new E(400,'AI_RUNTIME_INVALID_GRANT');
 const c=await pool.connect();try{await c.query('BEGIN');await c.query(lock);await identity(c,config,E);await c.query('UPDATE public.mvp_ai_runtime_grants SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL');let row=null;
 if(body.action==='enable')row=(await c.query("INSERT INTO public.mvp_ai_runtime_grants(scopes,expires_at) VALUES($1,now()+($2::int*interval '1 day')) RETURNING *",[body.scopes,body.days])).rows[0];await c.query('COMMIT');return {configured:true,grant:grantView(row)};
 }catch(err){await c.query('ROLLBACK');throw err;}finally{c.release();}
}
const parse=(scope,body,E)=>scope==='catalog_materials'?parseCatalogMaterials(body,E):scope==='feedback'?parseFeedbackCommand(body,E):scope==='worker_task'?parseWorkerTaskCommand(body,E):scope==='worker_shift'?parseWorkerShiftCommand(body,E):scope==='worker_create'?parseWorkerCreateCommand(body,E):scope==='master_create'?parseMasterCreateCommand(body,E):scope==='workday'?parseWorkdayCommand(body,E):scope==='worker_assignment'?parseWorkerAssignmentCommand(body,E):scope==='a1'?parseA1Command(body,E):scope==='owner_activity'?parseOwnerActivityCommand(body,E):scope==='schedule'?parseScheduleCommand(body,E):scope==='client'?parsePilotClient(body,E):scope==='worklog'?parseWorkLogPilot(body,E):parseCrmCreate(scope,body,E);
// Claim under a durable grant lock, then execute existing native transaction. A crashed/unknown claim is never retried automatically.
export async function runtimeCommand({req,scope,body,config,E,pool,write,workdayWrite,readWorkday,workerShiftWrite,readWorkerShift,workerTaskWrite,feedbackWrite,dayYerevan}){
 serverAuth(req,config,E);if(!scopes.includes(scope))throw new E(404,'AI_RUNTIME_SCOPE');const parsed=parse(scope,body,E);let grant,now;
 const c=await pool.connect();try{await c.query('BEGIN');await c.query(lock);now=await identity(c,config,E);grant=(await c.query('SELECT * FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE')).rows[0];
 if(!grant||!grant.scopes.includes(scope))throw new E(403,'AI_RUNTIME_GRANT_REQUIRED');
 const existing=(await c.query('SELECT grant_id,scope,payload_sha256,status,result FROM public.mvp_ai_runtime_commands WHERE request_id=$1',[parsed.requestId])).rows[0];
 if(existing){if(existing.grant_id!==grant.id||existing.scope!==scope||existing.payload_sha256!==parsed.payloadDigest)throw new E(409,'AI_RUNTIME_REQUEST_CONFLICT');if(existing.status!=='committed')throw new E(409,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');await c.query('COMMIT');return existing.result;}
 if(scope==='catalog_materials')await preflightCatalogMaterials({parsed,E,pool});
 if(scope==='feedback')await preflightFeedback({parsed,E,pool,dayYerevan});
 if(scope==='worker_task')await preflightWorkerTask({parsed,E,pool,dayYerevan,now:()=>new Date(now)});
 if(scope==='worker_shift')await preflightWorkerShift({parsed,E,read:readWorkerShift,dayYerevan});
 if(scope==='workday')await preflightWorkdayCommand({parsed,E,read:readWorkday,dayYerevan});
 const duplicate=(await c.query("SELECT 1 FROM public.mvp_ai_runtime_commands WHERE scope=$1 AND payload_sha256=$2 AND created_at>clock_timestamp()-interval '24 hours'",[scope,parsed.payloadDigest])).rows[0];if(duplicate)throw new E(409,'AI_RUNTIME_DUPLICATE_PAYLOAD');
 if(scope==='worklog'){const diagnostic=await diagnoseWorkLog({pool,parsed,grantId:grant.id,now:new Date(now),localFixture:config.local,E});if(!diagnostic.ready)throw new E(409,diagnostic.blockers[0].code);}
 const used=Number((await c.query("SELECT count(*) n FROM public.mvp_ai_runtime_commands WHERE created_at>clock_timestamp()-interval '24 hours'",[])).rows[0].n);if(used>=100)throw new E(429,'AI_RUNTIME_DAILY_LIMIT');
 await c.query('INSERT INTO public.mvp_ai_runtime_commands(request_id,grant_id,scope,payload_sha256,request_key) VALUES($1,$2,$3,$4,$5)',[parsed.requestId,grant.id,scope,parsed.payloadDigest,parsed.requestKey]);await c.query('COMMIT');
 }catch(err){await c.query('ROLLBACK');throw err;}finally{c.release();}
 const permit={...config,scope,requestId:parsed.requestId,payloadDigest:parsed.payloadDigest,start:now-1000,end:+new Date(grant.expires_at)};
 try{let result;const w=p=>write(scope,p);
  if(scope==='workday')result=await runWorkdayCommand({parsed,config,E,read:readWorkday,write:workdayWrite,dayYerevan});
  else if(scope==='catalog_materials')result=await runCatalogMaterials({parsed,config,E,pool});
  else if(scope==='feedback')result=await runFeedbackCommand({parsed,config,E,pool,dayYerevan,write:feedbackWrite});
  else if(scope==='worker_task')result=await runWorkerTaskCommand({parsed,config,E,pool,dayYerevan,write:workerTaskWrite});
  else if(scope==='worker_shift')result=await runWorkerShiftCommand({parsed,config,E,read:readWorkerShift,write:workerShiftWrite,dayYerevan});
  else if(scope==='worker_create')result=await runWorkerCreateCommand({parsed,config,E,write:w});
  else if(scope==='master_create')result=await runMasterCreateCommand({parsed,config,E,write:w});
  else if(scope==='worker_assignment')result=await runWorkerAssignmentCommand({parsed,config,E,write:w});
  else if(scope==='a1')result=await runA1Command({parsed,config,E,write:w});
  else if(scope==='owner_activity')result=await runOwnerActivityCommand({parsed,config,E,write:w});
  else if(scope==='schedule')result=await runScheduleCommand({parsed,config,E,write:w});
  else if(scope==='client')result=await runPilotClient({body,permit,AppError:E,pool,createClient:w});
  else if(scope==='worklog')result=await runWorkLogPilot({body,permit,AppError:E,pool,createWorkLog:w});
  else result=await runCrmCreate({scope,body,permit,AppError:E,pool,create:w});
  const updated=await pool.query("UPDATE public.mvp_ai_runtime_commands SET status='committed',result=$2::jsonb,finished_at=clock_timestamp() WHERE request_id=$1 AND status='claimed' RETURNING request_id",[parsed.requestId,JSON.stringify(result)]).catch(err=>{throw err;});
  if(updated.rowCount!==1)throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');return result;
 }catch(err){await pool.query("UPDATE public.mvp_ai_runtime_commands SET status='failed_unknown',finished_at=clock_timestamp() WHERE request_id=$1 AND status='claimed'",[parsed.requestId]).catch(()=>{});throw err;}
}
export async function runtimeReceipt({req,body,config,E,pool}){
 serverAuth(req,config,E);if(Object.keys(body).length!==1||typeof body.requestId!=='string'||!uuid.test(body.requestId))throw new E(400,'AI_RUNTIME_INVALID_REQUEST_ID');await identity(pool,config,E);
 const record=(await pool.query("SELECT c.status,c.result FROM public.mvp_ai_runtime_commands c JOIN public.mvp_ai_runtime_grants g ON g.id=c.grant_id WHERE c.request_id=$1 AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND c.scope=ANY(g.scopes)",[body.requestId.toLowerCase()])).rows[0];if(!record)throw new E(404,'AI_RUNTIME_RECEIPT_UNAVAILABLE');if(record.status!=='committed')throw new E(409,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');return record.result;
}
// Narrow owner-granted lookup. Fixed query shapes, at most ten minimal CRM rows; no finance/notes/full database export.
const lookupSql=Object.freeze({
 client:"SELECT id,name,phone,status FROM public.mvp_clients WHERE id::text=$1 OR strpos(lower(name),lower($1))>0 OR strpos(regexp_replace(phone,'[^0-9]','','g'),$2)>0 AND length($2)>=5 ORDER BY name,id LIMIT 10",
 lead:"SELECT l.id,l.title,l.status,coalesce(k.client_id,i.client_id) client_id FROM public.mvp_leads l LEFT JOIN public.mvp_crm_lead_intakes i ON i.lead_id=l.id LEFT JOIN public.mvp_crm_lead_client_links k ON k.lead_id=l.id WHERE l.id::text=$1 OR strpos(lower(l.title),lower($1))>0 OR coalesce(k.client_id,i.client_id)::text=$1 ORDER BY l.created_at DESC,l.id LIMIT 10",
 object:"SELECT id,client_id,name,address,object_type FROM public.mvp_objects WHERE id::text=$1 OR client_id::text=$1 OR strpos(lower(name),lower($1))>0 OR strpos(lower(address),lower($1))>0 ORDER BY name,id LIMIT 10",
 order:"SELECT id,object_id,lead_id,title,status,planned_on::text FROM public.mvp_orders WHERE id::text=$1 OR object_id::text=$1 OR lead_id::text=$1 OR strpos(lower(title),lower($1))>0 ORDER BY created_at DESC,id LIMIT 10"
});
export async function runtimeLookup({req,body,config,E,pool}){
 serverAuth(req,config,E);if(Object.keys(body).length!==2||!Object.hasOwn(lookupSql,body.entity)||typeof body.query!=='string'||/\p{Cc}/u.test(body.query))throw new E(400,'AI_RUNTIME_INVALID_LOOKUP');const query=body.query.trim();if(query.length<3||query.length>160)throw new E(400,'AI_RUNTIME_INVALID_LOOKUP');await identity(pool,config,E);
 const g=(await pool.query('SELECT scopes FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp()')).rows[0];if(!g||!g.scopes.includes(body.entity)&&!(body.entity==='order'&&(g.scopes.includes('worklog')||g.scopes.includes('schedule'))))throw new E(403,'AI_RUNTIME_GRANT_REQUIRED');
 const rows=(await pool.query(lookupSql[body.entity],body.entity==='client'?[query,query.replace(/[^0-9]/g,'')]:[query])).rows;return {entity:body.entity,items:rows};
}

// Calendar read methods are deliberately separate from generic CRM lookup or native session routes.
export async function runtimeScheduleRead({req,body,config,E,pool,read}){
 serverAuth(req,config,E);
 if(!body||typeof body!=='object'||Array.isArray(body))throw new E(400,'AI_RUNTIME_INVALID_SCHEDULE_READ');
 const methods={order:['operation','orderId'],calendar:['operation','viewMode','anchorDate','cursor'],capacity:['operation','startDate','durationWorkingDays']};const fields=Object.hasOwn(methods,body.operation)?methods[body.operation]:null;
 if(!fields||Object.keys(body).some(k=>!fields.includes(k)))throw new E(400,'AI_RUNTIME_INVALID_SCHEDULE_READ');
 await identity(pool,config,E);const g=(await pool.query('SELECT scopes FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp()')).rows[0];
 if(!g?.scopes.includes('schedule'))throw new E(403,'AI_RUNTIME_GRANT_REQUIRED');
 return read(body);
}

// OwnerActivity read is limited to a selected date and current timer, and the same scoped owner grant.
export async function runtimeOwnerActivityRead({req,body,config,E,pool,read}){
 serverAuth(req,config,E);
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['date','cursor','leadId'].includes(k))||body.date!==undefined&&typeof body.date!=='string'||body.cursor!==undefined&&typeof body.cursor!=='string'||body.leadId!==undefined&&typeof body.leadId!=='string')throw new E(400,'OWNER_ACTIVITY_INVALID_READ');
 await identity(pool,config,E);const g=(await pool.query('SELECT scopes FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp()')).rows[0];
 if(!g?.scopes.includes('owner_activity'))throw new E(403,'AI_RUNTIME_GRANT_REQUIRED');
 return read(body);
}

// A1 reads return one dated item, through the same scoped owner grant.
export async function runtimeA1Read({req,body,config,E,pool,read}){
 serverAuth(req,config,E);
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!validA1Date(body.date))throw new E(400,'A1_INVALID_READ');
 await identity(pool,config,E);const g=(await pool.query('SELECT scopes FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp()')).rows[0];
 if(!g?.scopes.includes('a1'))throw new E(403,'AI_RUNTIME_GRANT_REQUIRED');
 return read(body);
}

// Independent workday and worker assignment reads, each guarded by its own owner scope.
export async function runtimeScopedRead({req,scope,body,config,E,pool,read}){
 serverAuth(req,config,E);
 if(!['workday','worker_assignment','worker_create','master_create','worker_shift','worker_task','feedback','catalog_materials'].includes(scope)||!body||typeof body!=='object'||Array.isArray(body))throw new E(400,'AI_RUNTIME_INVALID_READ');
 await identity(pool,config,E);const g=(await pool.query('SELECT scopes FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp()')).rows[0];
 if(!g?.scopes.includes(scope))throw new E(403,'AI_RUNTIME_GRANT_REQUIRED');
 return read(body);
}

// Fixed, bounded diagnostic with the existing WorkLog scope; no new owner grant or mutation.
export async function runtimeWorkLogDiagnose({req,body,config,E,pool}){
 serverAuth(req,config,E);const input=parseWorkLogDiagnostic(body,E);const now=await identity(pool,config,E);
 const grant=(await pool.query('SELECT id,scopes FROM public.mvp_ai_runtime_grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp()')).rows[0];
 if(!grant?.scopes.includes('worklog'))throw new E(403,'AI_RUNTIME_GRANT_REQUIRED');
 return diagnoseWorkLog({pool,...input,grantId:grant.id,now:new Date(now),localFixture:config.local,E});
}
