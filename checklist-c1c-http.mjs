// C1-C strictly isolated HTTP boundary. Loaded only by explicitly guarded TEST activation.
import {assertC1BUrl,assertC1BTarget,createC1BStore,c1Digest,C1D_MAX_REVISION} from './checklist-c1-persistence.mjs';
import {pilots,pilotIds,identity,spec,testLogin} from './tests/fixtures/c1c-fixture.mjs';

import {canonicalPilot,canonicalSpec} from './tests/fixtures/c1e-fixture.mjs';

export function activationTarget(env){
 if(env.CHECKLIST_C1C_TEST===undefined)return null;
 if(env.CHECKLIST_C1C_TEST!=='1'||env.NODE_ENV!=='test'||env.MVP_DATABASE_SSL!=='disable'||
    !/^\d{16,22}$/.test(env.C1C_PG_SYSTEM_ID||'')||!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(env.ALLOWED_ORIGIN||''))
  throw Error('C1C_ISOLATED_ACTIVATION_REQUIRED');
 return assertC1BUrl(env.DATABASE_URL);
}
export async function verifyActivation(pool,target,system){
 const result=await assertC1BTarget(pool,target);
 const actual=(await pool.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0]?.id;
 if(actual!==system)throw Error('C1C_DISPOSABLE_SYSTEM_MISMATCH');
 // Existing schema is required, never install from a server process.
 const s=(await pool.query("SELECT to_regclass('public.mvp_checklist_c1_runs') r,to_regclass('public.mvp_checklist_c1_revisions') v")).rows[0];
 if(!s.r||!s.v)throw Error('C1C_QUALIFIED_SCHEMA_REQUIRED');
 const f=(await pool.query(`SELECT count(*)::int n FROM pg_constraint WHERE conrelid='public.mvp_checklist_c1_revisions'::regclass
  AND conname IN ('mvp_checklist_c1_revision_format_fk','mvp_checklist_c1_revisions_check') AND convalidated`)).rows[0];
 if(f.n!==2)throw Error('C1D_QUALIFIED_SCHEMA_REQUIRED');
 console.log('C1C_SERVER_GUARD_PASS',result.db,result.version);
}
export const allPilotIds=[...pilotIds,canonicalPilot.order.id];
export {allPilotIds as pilotIds};
// Caller invokes only after the existing signed session gate; POST additionally same-origin.
export async function checklistHttp({pool,req,pathname,ownerLogin,readBody,AppError,originAllowed}){
 const fail=(status,message)=>{throw new AppError(status,message);};
 if(!['GET','POST'].includes(req.method))fail(405,'CHECKLIST_METHOD_NOT_ALLOWED');
 if(req.method==='POST'&&!originAllowed(req))fail(403,'CHECKLIST_ORIGIN_REJECTED');
 const account=await ownerLogin();
 if(account!==testLogin)fail(403,'CHECKLIST_SYNTHETIC_OWNER_REQUIRED');
 const target=assertC1BUrl(pool.options.connectionString);
 await assertC1BTarget(pool,target);
 const actor='TEST-'+account,store=createC1BStore({pool,actor,format:2});
 if(pathname.startsWith('/api/checklist-c1/estimate-orders/')){
  const m=/^\/api\/checklist-c1\/estimate-orders\/([0-9a-f-]{36})(?:\/(generate|command))?$/.exec(pathname);
  if(!m)fail(404,'CHECKLIST_NOT_FOUND');
  const [,orderId,action]=m;
  const source=(await pool.query(`SELECT e.id,e.accepted_revision,e.revision,e.status
   FROM public.mvp_estimates e JOIN public.mvp_orders o ON o.id=e.work_order_id
   JOIN public.mvp_estimate_versions v ON v.estimate_id=e.id AND v.revision=e.accepted_revision
   WHERE o.id=$1 AND o.status IN ('open','active') AND e.status='accepted'`,[orderId])).rows;
  if(source.length!==1||source[0].accepted_revision!==source[0].revision)fail(409,'C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED');
  const i={orderId,estimateId:source[0].id,acceptedRevision:source[0].accepted_revision};
  const h=async()=>(await pool.query('SELECT id FROM public.mvp_checklist_c1_runs WHERE order_id=$1 AND estimate_id=$2 AND accepted_revision=$3',[i.orderId,i.estimateId,i.acceptedRevision])).rows[0];
  const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
  const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s);
  const search=new URL(req.url,'http://127.0.0.1').search;if(search)fail(400,'CHECKLIST_QUERY_INVALID');
  const checked=async id=>{const r=await store.read(id);if(r.run.template.id!=='C1-ESTIMATE-PLAN-TEST')fail(409,'CHECKLIST_RUN_ORDER_CONFLICT');return r;};
  try{
   if(req.method==='GET'&&!action){const row=await h();return {result:row?await checked(row.id):null};}
   if(req.method!=='POST')fail(404,'CHECKLIST_NOT_FOUND');
   const body=await readBody(req);
   if(action==='generate'&&exact(body,['key'])&&uuid(body.key))return {result:await store.generateEstimatePlan({key:body.key,identity:i})};
   if(action==='command'&&exact(body,['key','runId','event'])&&uuid(body.key)&&uuid(body.runId)){
    const row=await h();if(!row||row.id!==body.runId)fail(409,'CHECKLIST_RUN_ORDER_CONFLICT');
    await checked(row.id);
    return {result:await store.command(body)};
   }
   fail(400,'CHECKLIST_REQUEST_FIELDS_INVALID');
  }catch(e){
   if(e instanceof AppError)throw e;
   const code=e.code||e.message;
   if(/^(?:INVALID_|UNKNOWN_|C1E_|C1B_|C1D_|TASK_|POINT_|STALE_|NO_MAPPED_|ACCEPTED_)/.test(code))fail(409,code);
   throw e;
  }
 }
 const m=/^\/api\/checklist-c1\/orders\/([0-9a-f-]{36})(?:\/(generate|command))?$/.exec(pathname);
 if(!m)fail(404,'CHECKLIST_NOT_FOUND');
 const [,orderId,action]=m,x=[...pilots,canonicalPilot].find(p=>p.order.id===orderId);
 if(!x)fail(404,'CHECKLIST_ORDER_NOT_IN_PILOT');
 const url=new URL(req.url,'http://127.0.0.1');
 const query=[...url.searchParams.keys()];
 const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
 const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s);
 // Server selects the accepted revision/order; immutable source/mapping is validated again by C1-B during generate.
 const r=(await pool.query(`SELECT e.id,e.accepted_revision,e.revision,e.status,e.accepted_at,o.id order_id
 FROM public.mvp_orders o JOIN public.mvp_estimates e ON e.work_order_id=o.id
 JOIN public.mvp_estimate_versions v ON v.estimate_id=e.id AND v.revision=e.accepted_revision
 WHERE o.id=$1 AND e.status='accepted'`,[orderId])).rows;
 const i=identity(x);
 if(r.length!==1||r[0].id!==i.estimateId||r[0].accepted_revision!==i.acceptedRevision||
    r[0].revision!==i.acceptedRevision||!r[0].accepted_at)fail(409,'C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED');
 const header=async()=>(await pool.query(`SELECT id FROM public.mvp_checklist_c1_runs
 WHERE order_id=$1 AND estimate_id=$2 AND accepted_revision=$3`,[orderId,i.estimateId,i.acceptedRevision])).rows[0];
 const envelope=result=>({result,digest:result?c1Digest(result.run):null});
 try{
  if(req.method==='GET'&&!action){
   const number=k=>{const v=url.searchParams.get(k);return v!==null&&/^(0|[1-9][0-9]{0,9})$/.test(v)?Number(v):NaN;};
   const revision=query.includes('revision')?number('revision'):null,before=query.includes('before')?number('before'):null;
   if(query.length>2||new Set(query).size!==query.length||query.some(k=>!['revision','before'].includes(k))||
      (revision!==null&&(!Number.isInteger(revision)||revision>C1D_MAX_REVISION))||
      (before!==null&&(revision===null||!Number.isInteger(before)||before<1||before>revision+1)))fail(400,'CHECKLIST_QUERY_INVALID');
   const h=await header();
   if(!h&&query.length)fail(404,'C1B_RUN_NOT_FOUND');
   return {orderId,estimateRevision:i.acceptedRevision,...envelope(h?await store.read(h.id,revision,before):null)};
  }
  if(req.method!=='POST'||query.length)fail(404,'CHECKLIST_NOT_FOUND');
  const body=await readBody(req);
  if(action==='generate'){
   if(!exact(body,['key'])||!uuid(body.key))fail(400,'CHECKLIST_REQUEST_FIELDS_INVALID');
   return envelope(await store.generate({key:body.key,identity:i,spec:x===canonicalPilot?canonicalSpec():spec(x)}));
  }
  if(action==='command'){
   if(!exact(body,['key','runId','event'])||!uuid(body.key)||!uuid(body.runId))fail(400,'CHECKLIST_REQUEST_FIELDS_INVALID');
   const h=await header();
   if(!h||body.runId!==h.id)fail(409,'CHECKLIST_RUN_ORDER_CONFLICT');
   return envelope(await store.command(body));
  }
  fail(404,'CHECKLIST_NOT_FOUND');
 }catch(e){
  if(e instanceof AppError)throw e;
  // The PG JSONB representation can hit its check before the store's UTF-8
  // byte check. Never call that a successful save, nor hide other SQL errors.
  // This constraint includes other snapshot invariants too: name it honestly.
  if(e.code==='23514'&&e.schema==='public'&&e.table==='mvp_checklist_c1_revisions'&&
     e.constraint==='mvp_checklist_c1_revisions_check')fail(409,'C1B_SNAPSHOT_CONSTRAINT');
  const code=e.code||e.message;
  if(/^C1E_/.test(code)||code==='STALE_RUN_REVISION'||code==='C1B_PILOT_BOUND'||code==='C1D_RESOURCE_BOUND'||code==='C1B_REQUEST_KEY_CONFLICT'||
     code==='C1B_GENERATION_CONTEXT_CONFLICT'||code==='TASK_NOT_READY'||code==='TASK_CANNOT_CANCEL'||
     code==='C1B_CANONICAL_LINES_MISMATCH'||code==='C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED')fail(409,code);
  if(code==='C1B_RUN_NOT_FOUND'||code==='C1B_REVISION_NOT_FOUND')fail(404,code);
  if(/^(INVALID_|UNKNOWN_|C1B_(EXPLICIT_|REQUEST_|IDENTITY_|POINT_|HVAC_|READ_ID_|AMBIGUOUS_|LINE_DESCRIPTION_)|POINT_|SYNTHETIC_|EXPLICIT_|MATERIAL_|NO_MAPPED_|HVAC_)/.test(code))fail(400,code);
  // Corrupt snapshot/DB errors stay fail-closed; never expose SQL or data.
  throw e;
 }
}
