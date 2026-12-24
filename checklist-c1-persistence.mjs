// CHECKLIST-C1-B/D: isolated TEST-only adapter. Imported only behind C1-C guard.
// Only exact disposable C1-B database names and synthetic trusted test actors.
import {createHash} from 'node:crypto';
import {projectPilot,evolvePilot,PILOT_TEMPLATE,C1E_TEMPLATE,C1E_CONDITIONS,conditionsFor,FRONT_CONDITIONS} from './checklist-c1-model.mjs';
import {readC1ESource} from './checklist-c1e-source.mjs';
import {projectEstimateExecution,evolveEstimateExecution,ESTIMATE_EXECUTION_TEMPLATE} from './checklist-c1-estimate-execution.mjs';
export const C1B_DATABASES=Object.freeze(['vbos_checklist_c1b_ci','vbos_checklist_c1b_baseline_restore','vbos_checklist_c1b_populated_restore']);
const marker='CHECKLIST_C1B_SYNTHETIC_ONLY';
const error=code=>Object.assign(new Error(code),{code});
const require=(ok,code)=>{if(!ok)throw error(code);};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n&&!/[\u0000-\u001f\u007f]/.test(x);
const keys=(x,required,optional=[])=>isObject(x)&&required.every(k=>Object.hasOwn(x,k))&&
 Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
const canonical=x=>JSON.stringify(x,(_,v)=>isObject(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export const c1Digest=x=>createHash('sha256').update(canonical(x)).digest('hex');
const equal=(a,b)=>canonical(a)===canonical(b);
const FORMAT=1, MAX_REVISION=160, MAX_SNAPSHOT_BYTES=524288;
export const C1D_MAX_REVISION=2147483647, C1D_HISTORY_PAGE=25;
export function assertC1BUrl(value){
 const u=new URL(value);
 require(u.protocol==='postgresql:'&&u.hostname==='127.0.0.1'&&u.port==='5432'&&
  u.username==='postgres'&&C1B_DATABASES.includes(u.pathname.slice(1))&&!u.search&&!u.hash,'C1B_DISPOSABLE_URL_REQUIRED');
 return u.pathname.slice(1);
}
export async function assertC1BTarget(db,expected,{seeded=true,empty=false}={}){
 require(C1B_DATABASES.includes(expected),'C1B_DISPOSABLE_NAME_REQUIRED');
 const r=(await db.query(`SELECT current_database() db,current_user usr,current_setting('server_version_num') version,
 (SELECT count(*)::int FROM pg_tables WHERE schemaname='public') tables`)).rows[0];
 require(r.db===expected&&r.usr==='postgres'&&Number(r.version)>=170000&&Number(r.version)<180000&&
  (!empty||r.tables===0),'C1B_WRONG_OR_OCCUPIED_TARGET');
 if(seeded){
  const m=(await db.query("SELECT setting_value FROM public.mvp_settings WHERE setting_key='C1B_DISPOSABLE_MARKER'")).rows[0];
  require(m?.setting_value===marker,'C1B_DISPOSABLE_MARKER_REQUIRED');
 }
 return r;
}
function normalizedParameter(p){
 require(keys(p,['value','unit','basis'])&&((p.value===null&&p.unit===null&&p.basis===null)||
  (Number.isFinite(p.value)&&text(p.unit,32)&&text(p.basis,300))),'INVALID_PARAMETER');
 return {value:p.value,unit:p.unit,basis:p.basis};
}
function confirmedParameter(p,actor,at){
 return p.value===null?p:{...p,actor,at};
}
function normalizeTemplate(t){
 if(equal(t,C1E_TEMPLATE))return JSON.parse(canonical(t));
 require(keys(t,['id','version','sop','checks'])&&t.id===PILOT_TEMPLATE.id&&
  Number.isInteger(t.version)&&t.version>0&&t.version<=100&&keys(t.sop,['code','version','synthetic','authority'])&&
  t.sop.code==='SOP 2.4'&&t.sop.synthetic===true&&text(t.sop.version,100)&&
  t.sop.authority===PILOT_TEMPLATE.sop.authority&&keys(t.checks,Object.keys(PILOT_TEMPLATE.checks))&&
  Object.values(t.checks).every(x=>text(x,160)),'SYNTHETIC_TEMPLATE_REQUIRED');
 return JSON.parse(canonical(t));
}
function normalizeSpec(spec){
 require(keys(spec,['points','mapping','template'])&&Array.isArray(spec.points)&&spec.points.length===2&&
  Array.isArray(spec.mapping)&&spec.mapping.length<=50,'C1B_EXPLICIT_SPEC_REQUIRED');
 const points=spec.points.map(p=>{
  require(keys(p,['id','room','fixture','parameter'])&&['WASH-01','WASH-02'].includes(p.id)&&
   text(p.room,80)&&text(p.fixture,80),'C1B_POINT_REQUIRED');
  return {id:p.id,room:p.room,fixture:p.fixture,parameter:normalizedParameter(p.parameter)};
 });
 require(new Set(points.map(p=>p.id)).size===2,'C1B_DUPLICATE_POINT');
 const mapping=spec.mapping.map(m=>{
  if(keys(m,['lineKey','stageOnly','syntheticVariant'])){
   require(uuid(m.lineKey)&&['heating','ufh'].includes(m.stageOnly)&&m.syntheticVariant===true,'C1B_HVAC_STAGE_ONLY');
   return {...m};
  }
  require(keys(m,['lineKey','serviceId','actionCode','pointIds'])&&uuid(m.lineKey)&&
   typeof m.serviceId==='string'&&/^SRV-\d{4}-\d{4,}$/.test(m.serviceId)&&['INSTALL','CONNECT'].includes(m.actionCode)&&
   Array.isArray(m.pointIds)&&m.pointIds.length>=1&&m.pointIds.length<=2&&
   m.pointIds.every(id=>points.some(p=>p.id===id))&&new Set(m.pointIds).size===m.pointIds.length,'C1B_EXPLICIT_MAPPING_REQUIRED');
  return {lineKey:m.lineKey,serviceId:m.serviceId,actionCode:m.actionCode,pointIds:[...m.pointIds]};
 });
 require(new Set(mapping.map(m=>m.lineKey)).size===mapping.length,'C1B_AMBIGUOUS_MAPPING');
 return {points,mapping,template:normalizeTemplate(spec.template)};
}
function normalizedCommand(event){
 require(isObject(event)&&Number.isInteger(event.expectedRevision)&&event.expectedRevision>=0&&
  event.expectedRevision<=C1D_MAX_REVISION&&text(event.reason,300),'INVALID_COMMAND');
 const base={type:event.type,expectedRevision:event.expectedRevision,reason:event.reason};
 const common=['type','expectedRevision','reason'];
 if(event.type==='front'){
  require(keys(event,[...common,'frontId','condition','state'],['scope','evidenceRef','written','currentArea','startDate'])&&text(event.frontId,80)&&
   Object.hasOwn(C1E_CONDITIONS,event.condition)&&['READY','UNKNOWN','NOT_READY'].includes(event.state),'INVALID_FRONT_COMMAND');
  const extra={};
  if(event.scope!==undefined){
   const a=event.scope;
   require(event.condition==='scope'&&keys(a,['scale','section','expectedDuration','sufficient'],['exception','consequences','fullDays','workWeek','floors'])&&
    ['SMALL','MEDIUM','LARGE'].includes(a.scale)&&text(a.section,120)&&text(a.expectedDuration,100)&&typeof a.sufficient==='boolean'&&
    (a.exception===undefined||typeof a.exception==='boolean')&&(a.consequences===undefined||text(a.consequences,300))&&
    (a.fullDays===undefined||Number.isInteger(a.fullDays)&&a.fullDays>=0&&a.fullDays<=365)&&
    (a.workWeek===undefined||typeof a.workWeek==='boolean')&&(a.floors===undefined||Number.isInteger(a.floors)&&a.floors>=0&&a.floors<=100),'INVALID_FRONT_COMMAND');
   extra.scope=a;
  }
  if(event.evidenceRef!==undefined||event.written!==undefined||event.currentArea!==undefined){
   require(event.condition==='evidence'&&text(event.evidenceRef,180)&&event.evidenceRef.startsWith('synthetic:')&&event.written===true&&event.currentArea===true,'INVALID_FRONT_COMMAND');
   Object.assign(extra,{evidenceRef:event.evidenceRef,written:true,currentArea:true});
  }
  if(event.startDate!==undefined){require(event.condition==='schedule'&&/^\d{4}-\d{2}-\d{2}$/.test(event.startDate),'INVALID_FRONT_COMMAND');extra.startDate=event.startDate;}
  return {...base,frontId:event.frontId,condition:event.condition,state:event.state,...extra};
 }
 if(event.type==='complete'||event.type==='cancel'){
  require(keys(event,[...common,'taskId'],event.type==='complete'?['evidenceRef']:[])&&text(event.taskId,300)&&
   (event.evidenceRef===undefined||(text(event.evidenceRef,180)&&event.evidenceRef.startsWith('synthetic:'))),'INVALID_TASK_COMMAND');
  return {...base,taskId:event.taskId,...(event.evidenceRef!==undefined?{evidenceRef:event.evidenceRef}:{})};
 }
 if(event.type==='revisePoint'&&Object.hasOwn(event,'agreement')){
  require(keys(event,[...common,'pointId','agreement'])&&text(event.pointId,80)&&isObject(event.agreement)&&
   Object.keys(event.agreement).length<=5&&Buffer.byteLength(canonical(event.agreement))<=1024,'INVALID_POINT_COMMAND');
  return {...base,pointId:event.pointId,agreement:JSON.parse(canonical(event.agreement))};
 }
 if(event.type==='revisePoint'){
  require(keys(event,[...common,'pointId','parameter'])&&['WASH-01','WASH-02'].includes(event.pointId),'INVALID_POINT_COMMAND');
  return {...base,pointId:event.pointId,parameter:normalizedParameter(event.parameter)};
 }
 throw error('UNKNOWN_COMMAND');
}
const now=async db=>(await db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString();
const qty=x=>{
 const s=String(x);
 require(/^\d{1,6}(?:\.\d{1,3})?$/.test(s),'INVALID_CANONICAL_QUANTITY');
 const [w,f='']=s.split('.');return BigInt(w).toString()+'.'+f.padEnd(3,'0');
};
function comparableLine(l){
 return {lineKey:l.lineKey,position:Number(l.position),kind:l.kind,description:l.description,
  quantity:qty(l.quantity),unit:l.unit,calculation:l.calculation??null,serviceId:l.serviceId??null,
  actionCode:l.actionCode??null,serviceSnapshot:l.serviceSnapshot??null};
}
async function readAccepted(db,{orderId,estimateId,acceptedRevision},spec,actor){
 const r=(await db.query(`SELECT e.id estimate_id,e.source_lead_id,e.status,e.revision,e.accepted_at,e.accepted_revision,e.work_order_id,
 o.id order_id,o.lead_id,v.estimate_id version_estimate_id,v.revision version_revision,v.snapshot
 FROM public.mvp_estimates e JOIN public.mvp_orders o ON o.id=e.work_order_id
 JOIN public.mvp_estimate_versions v ON v.estimate_id=e.id AND v.revision=e.accepted_revision
 WHERE e.id=$1 AND o.id=$2 AND v.revision=$3
 FOR SHARE OF e,o,v`,[estimateId,orderId,acceptedRevision])).rows[0];
 require(r&&r.status==='accepted'&&r.accepted_at&&r.revision===acceptedRevision&&
  r.accepted_revision===acceptedRevision&&r.work_order_id===orderId&&r.lead_id===r.source_lead_id&&
  r.version_estimate_id===estimateId&&r.version_revision===acceptedRevision&&
  r.snapshot?.sourceLeadId===r.source_lead_id&&Array.isArray(r.snapshot.lines)&&
  r.snapshot.lines.length>0&&r.snapshot.lines.length<=50,'C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED');
 const current=(await db.query(`SELECT line_key,position,kind,description,quantity,unit,calculation_context,service_id,action_code,service_snapshot,estimate_revision
 FROM public.mvp_estimate_lines WHERE estimate_id=$1 AND archived_at IS NULL ORDER BY position FOR SHARE`,[estimateId])).rows;
 require(current.length===r.snapshot.lines.length&&current.every(l=>l.estimate_revision===acceptedRevision)&&
  new Set(r.snapshot.lines.map(l=>l.lineKey)).size===r.snapshot.lines.length,'C1B_CANONICAL_LINES_MISMATCH');
 const byKey=new Map(current.map(l=>[l.line_key,comparableLine({lineKey:l.line_key,position:l.position,
  kind:l.kind,description:l.description,quantity:l.quantity,unit:l.unit,calculation:l.calculation_context,
  serviceId:l.service_id,actionCode:l.action_code,serviceSnapshot:l.service_snapshot})]));
 for(const l of r.snapshot.lines)require(byKey.has(l.lineKey)&&equal(comparableLine(l),byKey.get(l.lineKey)),'C1B_CANONICAL_LINES_MISMATCH');
 const canonicalRefs=spec.template.id===C1E_TEMPLATE.id?await readC1ESource(db,r.snapshot.lines,spec):null;
 const lines=r.snapshot.lines.map(l=>{
  const mapping=spec.mapping.find(m=>m.lineKey===l.lineKey);
  if(!mapping||l.kind==='MATERIAL')return {lineKey:l.lineKey,kind:l.kind};
  if(mapping.stageOnly){
   require(l.kind==='WORK'&&l.syntheticVariant===mapping.stageOnly&&l.calculation?.sourceAction==='C1B_SYNTHETIC_HVAC_STAGE_ONLY'&&
    l.calculation.syntheticVariant===mapping.stageOnly&&!l.serviceId&&!l.actionCode,'C1B_HVAC_STAGE_ONLY');
   return {lineKey:l.lineKey,kind:l.kind,syntheticVariant:l.syntheticVariant};
  }
  // The accepted historical service snapshot is authoritative, not a live price/catalog rewrite.
  require(text(l.description,240),'C1B_LINE_DESCRIPTION_REQUIRED');
  return {lineKey:l.lineKey,kind:l.kind,description:l.description,quantity:qty(l.quantity),unit:l.unit,
   calculation:canonicalRefs?canonicalRefs[l.lineKey]:{sourceAction:l.calculation?.sourceAction??null},
   serviceId:l.serviceId??null,actionCode:l.actionCode??null,
   serviceSnapshot:l.serviceSnapshot?{serviceId:l.serviceSnapshot.serviceId,actionCode:l.serviceSnapshot.actionCode,
    defaultUnit:l.serviceSnapshot.defaultUnit,source:l.serviceSnapshot.source??null}:null};
 });
 const at=await now(db);
 return {rawDigest:c1Digest(r.snapshot),input:{estimate:{id:estimateId,sourceLeadId:r.source_lead_id,status:r.status,
  revision:r.revision,acceptedRevision,workOrderId:orderId},order:{id:orderId},
  version:{estimateId,revision:acceptedRevision,snapshot:{sourceLeadId:r.source_lead_id,lines}},
  points:spec.points.map(p=>({...p,revision:1,parameter:confirmedParameter(p.parameter,actor,at)})),mapping:spec.mapping}};
}
async function readAcceptedEstimatePlan(db,{orderId,estimateId,acceptedRevision}){
 const r=(await db.query(`SELECT e.id,e.source_lead_id,e.status,e.revision,e.accepted_at,e.accepted_revision,e.work_order_id,
  to_jsonb(e)->'calculation_batches' calculation_batches,o.lead_id,o.status order_status,v.snapshot
  FROM public.mvp_estimates e JOIN public.mvp_orders o ON o.id=e.work_order_id
  JOIN public.mvp_estimate_versions v ON v.estimate_id=e.id AND v.revision=e.accepted_revision
  WHERE e.id=$1 AND o.id=$2 AND v.revision=$3 FOR SHARE OF e,o,v`,[estimateId,orderId,acceptedRevision])).rows[0];
 require(r&&r.status==='accepted'&&r.accepted_at&&r.revision===acceptedRevision&&r.accepted_revision===acceptedRevision&&r.work_order_id===orderId&&
  r.lead_id===r.source_lead_id&&['open','active'].includes(r.order_status)&&r.snapshot?.sourceLeadId===r.source_lead_id&&
  Array.isArray(r.snapshot.lines)&&r.snapshot.lines.length>0&&r.snapshot.lines.length<=500&&
  equal(r.snapshot.calculationBatches??[],r.calculation_batches??[]),'C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED');
 const current=(await db.query(`SELECT line_key,position,kind,description,quantity,unit,unit_price_amd,price_source,calculation_context,service_id,action_code,service_snapshot,estimate_revision
 FROM public.mvp_estimate_lines WHERE estimate_id=$1 AND archived_at IS NULL ORDER BY position FOR SHARE`,[estimateId])).rows;
 require(current.length===r.snapshot.lines.length&&current.every(l=>l.estimate_revision===acceptedRevision)&&
  new Set(r.snapshot.lines.map(l=>l.lineKey)).size===r.snapshot.lines.length,'C1B_CANONICAL_LINES_MISMATCH');
 const byKey=new Map(current.map(l=>[l.line_key,{...comparableLine({lineKey:l.line_key,position:l.position,kind:l.kind,description:l.description,quantity:l.quantity,unit:l.unit,calculation:l.calculation_context,
 serviceId:l.service_id,actionCode:l.action_code,serviceSnapshot:l.service_snapshot}),unitPriceAMD:l.unit_price_amd===null?null:String(l.unit_price_amd),priceSource:l.price_source}]));
 for(const l of r.snapshot.lines)require(byKey.has(l.lineKey)&&equal({...comparableLine(l),unitPriceAMD:l.unitPriceAMD===null?null:String(l.unitPriceAMD),priceSource:l.priceSource},byKey.get(l.lineKey)),'C1B_CANONICAL_LINES_MISMATCH');
 return {rawDigest:c1Digest(r.snapshot),source:{estimate:{id:estimateId,sourceLeadId:r.source_lead_id,status:r.status,revision:acceptedRevision,acceptedRevision,workOrderId:orderId},
  lines:r.snapshot.lines,calculationBatches:r.snapshot.calculationBatches??[]}};
}
function normalizedIdentity(i){
 require(keys(i,['orderId','estimateId','acceptedRevision'])&&uuid(i.orderId)&&uuid(i.estimateId)&&
  Number.isInteger(i.acceptedRevision)&&i.acceptedRevision>0,'C1B_IDENTITY_REQUIRED');
 return {orderId:i.orderId.toLowerCase(),estimateId:i.estimateId.toLowerCase(),acceptedRevision:i.acceptedRevision};
}
const taskShape=t=>{const {status,fact,...shape}=t;return shape;};
function validateState(header,row){
 const s=row?.snapshot;
 require([1,2].includes(header.format_version)&&row?.revision!==null&&Number.isInteger(row.revision)&&isObject(s)&&
  s.revision===row.revision&&s.orderId===header.order_id&&s.estimateId===header.estimate_id&&
  s.estimateRevision===header.accepted_revision&&isObject(s.source)&&isObject(s.template)&&row.snapshot_sha256===c1Digest(s)&&
  c1Digest(s.source)===header.projection_sha256&&c1Digest(s.template)===header.template_sha256&&
  (header.format_version===1?Array.isArray(s.history)&&s.history.length===row.revision&&s.history.every((h,i)=>h.revision===i+1&&text(h.actor,80)&&
   text(h.reason,300)&&Number.isFinite(Date.parse(h.at))):!Object.hasOwn(s,'history')&&row.format_version===2)&&Array.isArray(s.tasks)&&isObject(s.points)&&isObject(s.fronts),
  'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 try{
  const plan=s.template.id===ESTIMATE_EXECUTION_TEMPLATE.id;
  const base=plan?projectEstimateExecution(s.source):projectPilot(s.source,s.template);
  if(plan)require(equal(s.template,base.template)&&equal(s.areas,base.areas)&&equal(Object.keys(s.approvals).sort(),Object.keys(base.approvals).sort())&&Object.values(s.approvals).every(a=>equal({...a,decision:null},base.approvals[a.id])),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
  require(equal(s.tasks.map(taskShape),base.tasks.map(taskShape))&&equal(s.stages,base.stages)&&
   equal(s.omitted,base.omitted)&&equal(s.metrics,base.metrics)&&
   equal(Object.keys(s.points).sort(),Object.keys(base.points).sort())&&
   equal(Object.keys(s.fronts).sort(),Object.keys(base.fronts).sort())&&
   s.tasks.every(t=>['PENDING','DONE','RECHECK_REQUIRED','CANCELLED'].includes(t.status))&&
   Object.values(s.fronts).every(f=>keys(f.conditions,Object.keys(plan?C1E_CONDITIONS:conditionsFor(s.template)))&&
    Object.values(f.conditions).every(c=>['READY','UNKNOWN','NOT_READY'].includes(c.state))),
   'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 }catch{throw error('C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');}
 return {runId:header.id,revision:row.revision,run:s};
}
async function headerFor(db,id,lock=false){
 const h=(await db.query('SELECT * FROM public.mvp_checklist_c1_runs WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];
 require(h,'C1B_RUN_NOT_FOUND');return h;
}
function verifyEvent(r){
 const e=r.event;
 require(r.format_version===2&&keys(e,['revision','type','actor','at','reason','diff'])&&
  e.revision===r.revision&&['front','complete','cancel','revisePoint'].includes(e.type)&&
  /^TEST[- ].{1,70}$/.test(e.actor)&&text(e.actor,80)&&text(e.reason,300)&&Number.isFinite(Date.parse(e.at))&&
  isObject(e.diff)&&r.event_sha256===c1Digest(e),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 return e;
}
async function readRevision(db,h,revision=null,before=null){
 require([1,2].includes(h.format_version),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 const row=(await db.query('SELECT revision,snapshot,snapshot_sha256'+(h.format_version===2?',format_version,event,event_sha256':'')+
  ' FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND revision IS NOT NULL'+
  (revision===null?' ORDER BY revision DESC LIMIT 1':' AND revision=$2'),revision===null?[h.id]:[h.id,revision])).rows[0];
 require(row,'C1B_REVISION_NOT_FOUND');
 const result=validateState(h,row);
 if(h.format_version===1){require(before===null,'C1B_READ_ID_REQUIRED');return result;}
 if(row.revision===0)require(row.event===null&&row.event_sha256===null,'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 else verifyEvent(row);
 // Inclusive upper anchor is immutable: same receipt always returns same page.
 require(before===null||(Number.isInteger(before)&&before>=1&&before<=row.revision+1),'C1B_READ_ID_REQUIRED');
 const upper=before===null?row.revision:before-1;
 const low=Math.max(1,upper-C1D_HISTORY_PAGE+1);
 const page=upper===0?[]:(await db.query(`SELECT revision,format_version,event,event_sha256 FROM public.mvp_checklist_c1_revisions
  WHERE run_id=$1 AND revision BETWEEN $2 AND $3 ORDER BY revision`,[h.id,low,upper])).rows;
 require(page.length===Math.max(0,upper-low+1)&&page.every((e,i)=>e.revision===low+i),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 return {...result,formatVersion:2,historyTotal:row.revision,historyBefore:low>1?low:null,
  run:{...result.run,history:page.map(verifyEvent)}};
}
async function receipt(db,key,digest){
 const r=(await db.query('SELECT run_id,revision,parent_revision,request_sha256 FROM public.mvp_checklist_c1_revisions WHERE request_key=$1',[key])).rows[0];
 if(!r)return null;
 require(r.request_sha256===digest,'C1B_REQUEST_KEY_CONFLICT');
 return readRevision(db,await headerFor(db,r.run_id),r.revision??r.parent_revision);
}
async function append(db,{key,header,revision,parent,digest,run}){
 if(header.format_version===2){
  const history=run?.history;
  require(revision===null||(revision<=C1D_MAX_REVISION&&Array.isArray(history)&&history.length===(revision===0?0:1)),'C1D_RESOURCE_BOUND');
  const state=run===null?null:Object.fromEntries(Object.entries(run).filter(([k])=>k!=='history'));
  const event=revision>0?history[0]:null;
  require(state===null||Buffer.byteLength(canonical(state))<=MAX_SNAPSHOT_BYTES&&
   (event===null||Buffer.byteLength(canonical(event))<=MAX_SNAPSHOT_BYTES),'C1D_RESOURCE_BOUND');
  await db.query(`INSERT INTO public.mvp_checklist_c1_revisions(request_key,run_id,revision,parent_revision,request_sha256,snapshot,snapshot_sha256,format_version,event,event_sha256)
   VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,2,$8::jsonb,$9)`,[key,header.id,revision,parent,digest,state===null?null:JSON.stringify(state),
   state===null?null:c1Digest(state),event===null?null:JSON.stringify(event),event===null?null:c1Digest(event)]);
  return;
 }
 require(header.format_version===1,'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 require(revision===null||(revision<=MAX_REVISION&&Buffer.byteLength(canonical(run))<=MAX_SNAPSHOT_BYTES),'C1B_PILOT_BOUND');
 await db.query(`INSERT INTO public.mvp_checklist_c1_revisions(request_key,run_id,revision,parent_revision,request_sha256,snapshot,snapshot_sha256)
 VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)`,[key,header.id,revision,parent,digest,run===null?null:JSON.stringify(run),run===null?null:c1Digest(run)]);
}
export function createC1BStore({pool,actor,fault=async()=>{},format=FORMAT}){
 // No caller actor field in commands. Test actor is fixed at the privileged harness boundary;
 // a future live handler must derive it from the actual authenticated session.
 require(/^TEST[- ].{1,70}$/.test(actor||'')&&text(actor,80),'C1B_TRUSTED_SYNTHETIC_ACTOR_REQUIRED');
 require([1,2].includes(format),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 const target=assertC1BUrl(pool.options.connectionString);
 const transact=async fn=>{
  const db=await pool.connect();
  try{
   await db.query('BEGIN');await db.query("SET LOCAL lock_timeout='8s'; SET LOCAL statement_timeout='15s'");
   await assertC1BTarget(db,target);
   const result=await fn(db);
   await db.query('COMMIT');return result;
  }catch(e){
   await db.query('ROLLBACK').catch(()=>{});
   if(e.code==='23505')throw error('C1B_REQUEST_KEY_CONFLICT');
   throw e;
  }finally{db.release();}
 };
 return {
  async generate({key,identity,spec}){
   require(uuid(key),'C1B_REQUEST_KEY_REQUIRED');const i=normalizedIdentity(identity),sp=normalizeSpec(spec);
   const digest=c1Digest({action:'generate',identity:i,spec:sp,actor});
   return transact(async db=>{
    const replay=await receipt(db,key,digest);if(replay)return replay;
    const source=await readAccepted(db,i,sp,actor);
    require(sp.template.id!==C1E_TEMPLATE.id||format===2,'C1E_FORMAT_REQUIRED');
    const initial=projectPilot(source.input,sp.template); // all mappings/IDs from validated accepted source
    const inserted=(await db.query(`INSERT INTO public.mvp_checklist_c1_runs(order_id,estimate_id,accepted_revision,format_version,
     accepted_snapshot_sha256,projection_sha256,template_sha256,generation_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT(order_id,estimate_id,accepted_revision) DO NOTHING RETURNING *`,
     [i.orderId,i.estimateId,i.acceptedRevision,format,source.rawDigest,c1Digest(initial.source),c1Digest(initial.template),digest])).rows[0];
    const h=inserted??(await db.query(`SELECT * FROM public.mvp_checklist_c1_runs WHERE order_id=$1 AND estimate_id=$2
     AND accepted_revision=$3 FOR UPDATE`,[i.orderId,i.estimateId,i.acceptedRevision])).rows[0];
    require(h,'C1B_RUN_NOT_FOUND');
    const afterLock=await receipt(db,key,digest);if(afterLock)return afterLock;
    require(h.generation_sha256===digest&&h.accepted_snapshot_sha256===source.rawDigest&&h.template_sha256===c1Digest(initial.template),'C1B_GENERATION_CONTEXT_CONFLICT');
    if(inserted){
     await fault('after-header',db);await append(db,{key,header:h,revision:0,parent:null,digest,run:initial});
    }else{
     // Same context, new request key: an immutable alias to genesis, not another revision/run.
     await append(db,{key,header:h,revision:null,parent:0,digest,run:null});
    }
    await fault('after-receipt',db);return readRevision(db,h,0);
   });
  },
  async generateEstimatePlan({key,identity}){
   require(uuid(key)&&format===2,'C1E_FORMAT_REQUIRED');
   const i=normalizedIdentity(identity),digest=c1Digest({action:'generateEstimatePlan',identity:i,template:ESTIMATE_EXECUTION_TEMPLATE,actor});
   return transact(async db=>{
    const replay=await receipt(db,key,digest);if(replay)return replay;
    const {rawDigest,source}=await readAcceptedEstimatePlan(db,i);
    const initial=projectEstimateExecution(source);
    const inserted=(await db.query(`INSERT INTO public.mvp_checklist_c1_runs(order_id,estimate_id,accepted_revision,format_version,
     accepted_snapshot_sha256,projection_sha256,template_sha256,generation_sha256) VALUES($1,$2,$3,2,$4,$5,$6,$7)
     ON CONFLICT(order_id,estimate_id,accepted_revision) DO NOTHING RETURNING *`,
     [i.orderId,i.estimateId,i.acceptedRevision,rawDigest,c1Digest(initial.source),c1Digest(initial.template),digest])).rows[0];
    const h=inserted??(await db.query(`SELECT * FROM public.mvp_checklist_c1_runs WHERE order_id=$1 AND estimate_id=$2 AND accepted_revision=$3 FOR UPDATE`,
     [i.orderId,i.estimateId,i.acceptedRevision])).rows[0];
    require(h,'C1B_RUN_NOT_FOUND');
    const prior=await receipt(db,key,digest);if(prior)return prior;
    require(h.generation_sha256===digest&&h.accepted_snapshot_sha256===rawDigest&&h.template_sha256===c1Digest(initial.template),'C1B_GENERATION_CONTEXT_CONFLICT');
    if(inserted){await fault('after-header',db);await append(db,{key,header:h,revision:0,parent:null,digest,run:initial});}
    else await append(db,{key,header:h,revision:null,parent:0,digest,run:null});
    await fault('after-receipt',db);return readRevision(db,h,0);
   });
  },
  async command({key,runId,event}){
   require(uuid(key)&&uuid(runId),'C1B_REQUEST_AND_RUN_REQUIRED');
   runId=runId.toLowerCase();
   const cmd=normalizedCommand(event),digest=c1Digest({action:'command',runId,event:cmd,actor});
   return transact(async db=>{
    const h=await headerFor(db,runId,true);
    if(h.format_version===1)require(cmd.expectedRevision<=MAX_REVISION,'INVALID_COMMAND');
    const replay=await receipt(db,key,digest);if(replay)return replay;
    const current=await readRevision(db,h);
    require(cmd.expectedRevision===current.revision,'STALE_RUN_REVISION');
    if(h.format_version===1){
     require(current.revision<MAX_REVISION,'C1B_PILOT_BOUND');
    }else require(current.revision<C1D_MAX_REVISION,'C1D_RESOURCE_BOUND');
    const at=await now(db),modelEvent={...cmd,actor,at,
     ...(cmd.type==='revisePoint'&&cmd.parameter!==undefined?{parameter:confirmedParameter(cmd.parameter,actor,at)}:{})};
    // Unchanged C1-A model produces exactly one event if given empty history.
    const currentRun=h.format_version===2?{...current.run,history:[]}:current.run;
    const next=currentRun.template.id===ESTIMATE_EXECUTION_TEMPLATE.id?evolveEstimateExecution(currentRun,modelEvent):evolvePilot(currentRun,modelEvent);
    await append(db,{key,header:h,revision:next.revision,parent:current.revision,digest,run:next});
    await fault('after-receipt',db);
    return readRevision(db,h,next.revision);
   });
  },
  async read(runId,revision=null,before=null){
   require(uuid(runId)&&(revision===null||(Number.isInteger(revision)&&revision>=0&&revision<=C1D_MAX_REVISION)),'C1B_READ_ID_REQUIRED');
   return transact(async db=>readRevision(db,await headerFor(db,runId),revision,before));
  }
 };
}
