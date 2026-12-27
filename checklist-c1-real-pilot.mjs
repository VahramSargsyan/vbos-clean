// Single-owner, explicitly allowlisted real-order pilot. No startup DDL or business writer.
// The TEST-only C1-C fixture adapter remains isolated and unchanged.
import {createHash} from 'node:crypto';
import {C1E_TEMPLATE} from './checklist-c1-model.mjs';
import {buildOrderWorkProjection,normalizeOrderWorkSelection} from './checklist-c1-order-source.mjs';
import {mastersServicesAuthority} from './masters-authority.mjs';
import {createDailyRun,evolveDaily,dayDate} from './public/checklist-c1-daily-model.mjs';
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const digest=x=>createHash('sha256').update(stable(x),'utf8').digest('hex');
const hashText=x=>createHash('sha256').update(x,'utf8').digest('hex');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const exact=(x,required,optional=[])=>x&&typeof x==='object'&&!Array.isArray(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
const bounded=x=>typeof x==='string'&&x.length>0&&x.length<=240;
const format=3;
const schemaRead="SELECT to_regclass('public.mvp_checklist_c1_runs') r,to_regclass('public.mvp_checklist_c1_revisions') v, EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.mvp_checklist_c1_runs') AND conname='mvp_checklist_c1_runs_real_format_check' AND convalidated) real";
export function realPilotLead(env){
 if(env.C1_REAL_PILOT_LEAD_ID===undefined)return null;
 if(!uuid(env.C1_REAL_PILOT_LEAD_ID))throw Error('C1_REAL_PILOT_LEAD_INVALID');
 return env.C1_REAL_PILOT_LEAD_ID;
}
// Owner authorizes a single lead in existing private settings only after the
// migration and exact release. This does not create any business record.
export async function configuredRealPilotLead(pool){
 const value=(await pool.query("SELECT setting_value FROM public.mvp_settings WHERE setting_key='checklist_real_pilot_v1:lead_id'")).rows[0]?.setting_value;
 return uuid(value)?value:null;
}
const manualSchemaRead="SELECT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.mvp_checklist_c1_runs') AND conname='mvp_checklist_c1_runs_source_pair_check' AND convalidated) ready, to_regclass('public.mvp_checklist_c1_one_order_work_run') idx";
export async function configuredManualPilotOrder(pool){
 const value=(await pool.query("SELECT setting_value FROM public.mvp_settings WHERE setting_key='checklist_order_work_pilot_v1:order_id'")).rows[0]?.setting_value;
 return uuid(value)?value:null;
}
export async function manualPilotOrders(pool,orderId){
 if(!orderId)return [];
 const s=(await pool.query(manualSchemaRead)).rows[0];
 if(!s?.ready||!s.idx)return [];
 const q=(await pool.query(`SELECT o.id FROM public.mvp_orders o
 WHERE o.id=$1 AND o.lead_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.mvp_settings s WHERE s.setting_key='legacy_order_archive_v1:'||o.id::text AND s.setting_value='archived')
 AND (EXISTS(SELECT 1 FROM public.mvp_checklist_c1_runs r WHERE r.order_id=o.id AND r.estimate_id IS NULL)
 OR (o.status IN ('open','active') AND NOT EXISTS(SELECT 1 FROM public.mvp_estimates e WHERE e.work_order_id=o.id AND e.status='accepted')
 AND NOT EXISTS(SELECT 1 FROM public.mvp_checklist_c1_runs r WHERE r.order_id=o.id)))`,[orderId])).rows;
 return q.map(r=>r.id);
}
const catalogRow=r=>({serviceId:r.service_id,status:r.status,category:r.category,serviceName:r.service_name,defaultUnit:r.default_unit,revision:r.revision});
async function manualCatalog(db,E,ids=null){
 if(!(await mastersServicesAuthority(db,{lock:true})).writeEnabled)throw new E(409,'Действующий каталог услуг не подтверждён.');
 const q=await db.query("SELECT service_id,status,category,service_name,default_unit,revision FROM public.mvp_services_catalog WHERE status='active'"+(ids?' AND service_id=ANY($1::text[])':'')+' ORDER BY category,service_name,service_id'+(ids?' FOR SHARE':' LIMIT 501'),ids?[ids]:[]);
 if(q.rows.length>500)throw new E(409,'Слишком большой каталог для пилота.');
 return q.rows.map(catalogRow);
}
export async function realPilotOrders(pool,leadId){
 if(!leadId)return [];
 const s=await pool.query(schemaRead);
 if(!s.rows[0]?.r||!s.rows[0]?.v||!s.rows[0]?.real)return [];
 const rows=(await pool.query(`SELECT o.id FROM public.mvp_orders o JOIN public.mvp_estimates e ON e.work_order_id=o.id
 JOIN public.mvp_estimate_versions v ON v.estimate_id=e.id AND v.revision=e.accepted_revision
 WHERE o.lead_id=$1 AND e.source_lead_id=$1 AND e.status='accepted' AND e.accepted_revision=e.revision
 AND NOT EXISTS(SELECT 1 FROM public.mvp_settings s WHERE s.setting_key='legacy_order_archive_v1:'||o.id::text AND s.setting_value='archived')
 AND NOT EXISTS(SELECT 1 FROM public.mvp_checklist_c1_runs c WHERE c.order_id=o.id AND c.estimate_id IS NULL)`,[leadId])).rows;
 return rows.map(r=>r.id);
}
// The exact text is read only inside the authorized transaction; never installed, copied or returned.
async function verifySop(db,E){
 const t=C1E_TEMPLATE.sop;
 const a=(await db.query('SELECT phase,source_snapshot_hash FROM public.mvp_knowledge_authority WHERE id=1 FOR SHARE')).rows[0];
 const k=(await db.query('SELECT knowledge_id,code,status,type,version,source_version,full_text FROM public.mvp_knowledge_items WHERE knowledge_id=$1 FOR SHARE',[t.knowledgeId])).rows[0];
 if(!(a?.phase==='CLEAN'&&/^[a-f0-9]{64}$/.test(a.source_snapshot_hash)&&k?.code==='2.4'&&k.status==='active'&&k.type==='SOP'&&k.version===t.version&&k.source_version===t.sourceVersion&&typeof k.full_text==='string'&&hashText(k.full_text)===t.digest))
  throw new E(409,'Не подтверждён действующий SOP 2.4.');
}
function unwrap(snapshot,E){
 if(!snapshot||!Array.isArray(snapshot.lines)||!Array.isArray(snapshot.calculationBatches))throw new E(409,'Нет неизменяемого расчёта согласованной сметы.');
 return snapshot;
}
const validateEvent=(e,E)=>{
 const bad=()=>{throw new E(400,'Некорректная команда чек-листа.');};
 if(!exact(e,['type','expectedRevision'],['ids','date','key','value','confirm','pointId','agreement','taskId','evidenceRef'])||!Number.isSafeInteger(e.expectedRevision)||e.expectedRevision<0||e.expectedRevision>=2147483647)bad();
 const keys={plan:['ids'],newDay:['date'],prepare:['key','value'],bulkAgreement:['confirm'],revisePoint:['pointId','agreement'],complete:['taskId']};
 if(!Object.hasOwn(keys,e.type)||!exact(e,['type','expectedRevision',...keys[e.type]],e.type==='complete'?['evidenceRef']:[]))bad();
 if(e.type==='plan'&&(!Array.isArray(e.ids)||e.ids.length>500||e.ids.some(x=>!bounded(x))))bad();
 if(e.type==='newDay'){
  if(typeof e.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(e.date))bad();
  const d=new Date(e.date+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==e.date)bad();
 }
 if(e.type==='prepare'&&(!['front','materials','tools','arrival'].includes(e.key)||typeof e.value!=='boolean'))bad();
 if(e.type==='bulkAgreement'&&e.confirm!==true)bad();
 if(e.type==='revisePoint'&&!bounded(e.pointId))bad();
 if(e.type==='complete'&&(!bounded(e.taskId)||(e.evidenceRef!==undefined&&(typeof e.evidenceRef!=='string'||e.evidenceRef.length>500))))bad();
};
export function buildRealPilotProjection(source){
 const run=createDailyRun(source,{manualPilot:true,date:dayDate()});
 // The live pilot does not assert fixture-specific SOP mapping. The owner
 // confirms actual dimensions and scope; no invented service link is written.
 for(const a of Object.values(run.approvals))a.manualBinding=true;
 run.template={...run.template,id:'C1-ESTIMATE-REAL-PILOT'};delete run.source;return run;
}
function checked(row,E){
 if(!row?.snapshot||row.format_version!==format||digest(row.snapshot)!==row.snapshot_sha256)
  throw new E(409,'История чек-листа не прошла контроль целостности.');
 return row.snapshot;
}
async function readRevision(db,id,rev,E){
 const r=(await db.query('SELECT revision,snapshot,snapshot_sha256,format_version FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND revision=$2',[id,rev])).rows[0];
 const run=checked(r,E);return {runId:id,revision:r.revision,run};
}
export async function realPilotHttp({pool,leadId,manualOrderId=null,req,pathname,ownerLogin,readBody,AppError:E,originAllowed}){
 const manual=pathname.startsWith('/api/checklist-c1/order-works/');
 if(manual?!uuid(manualOrderId):!uuid(leadId))throw new E(404,'Чек-лист недоступен.');
 if(!['GET','POST'].includes(req.method))throw new E(405,'Недопустимый метод.');
 if(req.method==='POST'&&!originAllowed(req))throw new E(403,'Запрос отклонён.');
 // The caller is the existing signed owner session gate; no client actor accepted.
 const actor=await ownerLogin();if(!actor)throw new E(403,'Войди в приложение.');
 const m=/^\/api\/checklist-c1\/(?:estimate-orders|order-works)\/([0-9a-f-]{36})(?:\/(generate|command))?$/.exec(pathname);
 if(!m||!uuid(m[1]))throw new E(404,'Чек-лист не найден.');
 const [,orderId,action]=m;
 if(manual&&orderId!==manualOrderId)throw new E(404,'Чек-лист недоступен.');
 if(new URL(req.url,'http://localhost').search||((req.method==='GET')===Boolean(action)))throw new E(404,'Чек-лист не найден.');
 const body=req.method==='POST'?await readBody(req):null;
 if(req.method==='POST'&&(!body||!uuid(body.key)||!(action==='generate'?exact(body,manual?['key','selection']:['key']):exact(body,['key','runId','event'])&&uuid(body.runId))))throw new E(400,'Некорректный запрос.');
 if(action==='command')validateEvent(body.event,E);
 if(manual&&action==='generate')try{normalizeOrderWorkSelection(body.selection);}catch(e){throw new E(400,e.message);}
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const s=(await db.query(schemaRead)).rows[0];
  if(!s?.r||!s?.v||!s?.real)throw new E(503,'Хранилище чек-листов ещё не подготовлено.');
  let row,source,sourceDigest,header;
  if(manual){
   const ms=(await db.query(manualSchemaRead)).rows[0];
   if(!ms?.ready||!ms.idx)throw new E(503,'Хранилище чек-листов без сметы ещё не подготовлено.');
   row=(await db.query(`SELECT o.id,o.status order_status FROM public.mvp_orders o
    WHERE o.id=$1 AND o.lead_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.mvp_settings s WHERE s.setting_key='legacy_order_archive_v1:'||o.id::text AND s.setting_value='archived') FOR UPDATE OF o`,[orderId])).rows[0];
   if(!row)throw new E(404,'Заказ не найден.');
   header=(await db.query('SELECT * FROM public.mvp_checklist_c1_runs WHERE order_id=$1 AND estimate_id IS NULL FOR UPDATE',[orderId])).rows[0];
   if(!header){
    if(!['open','active'].includes(row.order_status))throw new E(409,'Заказ закрыт.');
    if((await db.query("SELECT 1 FROM public.mvp_estimates WHERE work_order_id=$1 AND status='accepted' UNION ALL SELECT 1 FROM public.mvp_checklist_c1_runs WHERE order_id=$1 LIMIT 1",[orderId])).rows.length)throw new E(409,'Для заказа уже существует смета или чек-лист.');
   }
   if(header&&header.format_version!==format)throw new E(409,'Несовместимая версия чек-листа.');
  }else{
  const q=(await db.query(`SELECT e.id,e.source_lead_id,e.revision,e.accepted_revision,e.accepted_at,o.status order_status,v.snapshot
   FROM public.mvp_estimates e JOIN public.mvp_orders o ON o.id=e.work_order_id
   JOIN public.mvp_estimate_versions v ON v.estimate_id=e.id AND v.revision=e.accepted_revision
   WHERE o.id=$1 AND o.lead_id=$2 AND e.source_lead_id=$2 AND e.status='accepted' AND e.accepted_revision=e.revision
   AND NOT EXISTS(SELECT 1 FROM public.mvp_settings s WHERE s.setting_key='legacy_order_archive_v1:'||o.id::text AND s.setting_value='archived')
   FOR UPDATE OF e,o`,[orderId,leadId])).rows;
  if(q.length!==1||!q[0].accepted_at)throw new E(409,'Нужна согласованная смета этого заказа.');
  row=q[0];if(action&&!['open','active'].includes(row.order_status))throw new E(409,'Заказ закрыт, история доступна только для просмотра.');
  const v=unwrap(row.snapshot,E);source={estimate:{id:row.id,sourceLeadId:leadId,status:'accepted',revision:row.revision,acceptedRevision:row.accepted_revision,workOrderId:orderId},lines:v.lines,calculationBatches:v.calculationBatches};
  if(v.sourceLeadId!==leadId||source.lines.some(x=>x.unitPriceAMD==null||x.priceSource==='UNPRICED'))throw new E(409,'Смета не подтверждена или без цен.');
  sourceDigest=digest(v);
  if((await db.query('SELECT 1 FROM public.mvp_checklist_c1_runs WHERE order_id=$1 AND estimate_id IS NULL',[orderId])).rows.length)throw new E(409,'Для заказа уже создан чек-лист из работ.');
  header=(await db.query('SELECT * FROM public.mvp_checklist_c1_runs WHERE order_id=$1 AND estimate_id=$2 AND accepted_revision=$3 FOR UPDATE',[orderId,row.id,row.accepted_revision])).rows[0];
  if(header&&(header.format_version!==format||header.accepted_snapshot_sha256!==sourceDigest))throw new E(409,'Привязка чек-листа изменилась.');

  }
  if(action&&!['open','active'].includes(row.order_status))throw new E(409,'Заказ закрыт, история доступна только для просмотра.');
  if(!action){
   let result=null;if(header){const last=(await db.query('SELECT max(revision) revision FROM public.mvp_checklist_c1_revisions WHERE run_id=$1',[header.id])).rows[0];result=await readRevision(db,header.id,last.revision,E);}
   const catalog=manual&&!header?await manualCatalog(db,E):undefined;
   await db.query('COMMIT');return {result,...(catalog?{catalog}:{})};
  }
  // Request replay is allowed only for this exact run and exact semantic payload.
  const requestHash=digest({orderId,action,body});
  const old=(await db.query('SELECT run_id,revision,parent_revision,request_sha256 FROM public.mvp_checklist_c1_revisions WHERE request_key=$1',[body.key])).rows[0];
  if(old){
   if(!header||old.run_id!==header.id||old.request_sha256!==requestHash)throw new E(409,'Конфликт повторного запроса.');
   const result=await readRevision(db,header.id,old.revision??old.parent_revision,E);await db.query('COMMIT');return {result};
  }
  await verifySop(db,E);
  if(action==='generate'){
   if(!header){
    const run=manual?buildOrderWorkProjection({orderId,selection:body.selection,catalog:await manualCatalog(db,E,normalizeOrderWorkSelection(body.selection).map(r=>r.serviceId))}):buildRealPilotProjection(source);
    if(manual)sourceDigest=digest(run.scope);
    if(run.omitted.length)throw new E(409,'В смете остались работы без определённого назначения.');
    const projection=digest(run),template=digest(run.template);
    header=(await db.query('INSERT INTO public.mvp_checklist_c1_runs(order_id,estimate_id,accepted_revision,format_version,accepted_snapshot_sha256,projection_sha256,template_sha256,generation_sha256) VALUES($1,$2,$3,3,$4,$5,$6,$7) RETURNING *',[orderId,manual?null:row.id,manual?null:row.accepted_revision,sourceDigest,projection,template,digest({sourceDigest,template})])).rows[0];
    delete run.history;
    await db.query('INSERT INTO public.mvp_checklist_c1_revisions(request_key,run_id,revision,parent_revision,request_sha256,snapshot,snapshot_sha256,format_version) VALUES($1,$2,0,NULL,$3,$4::jsonb,$5,3)',[body.key,header.id,requestHash,JSON.stringify(run),digest(run)]);
   }else {
    if(manual){
     const genesis=(await readRevision(db,header.id,0,E)).run;
     const existing=genesis.scope.map(({serviceId,area,quantity})=>({serviceId,area,quantity}));
     if(digest(existing)!==digest(normalizeOrderWorkSelection(body.selection)))throw new E(409,'Чек-лист уже создан; объём нельзя незаметно заменить.');
    }
    await db.query('INSERT INTO public.mvp_checklist_c1_revisions(request_key,run_id,revision,parent_revision,request_sha256,format_version) VALUES($1,$2,NULL,0,$3,3)',[body.key,header.id,requestHash]);
   }
   const result=await readRevision(db,header.id,0,E);await db.query('COMMIT');return {result};
  }
  if(!header||body.runId!==header.id)throw new E(409,'Сначала создай чек-лист.');
  const last=(await db.query('SELECT max(revision) revision FROM public.mvp_checklist_c1_revisions WHERE run_id=$1',[header.id])).rows[0].revision;
  const prior=(await readRevision(db,header.id,last,E)).run;
  if(body.event.expectedRevision!==last)throw new E(409,'Чек-лист изменился. Обнови экран.');
  if((body.event.type==='prepare'&&body.event.key==='arrival'&&body.event.value||body.event.type==='complete')&&prior.day.date!==dayDate())throw new E(409,'Выбери текущий рабочий день.');
  const next=evolveDaily({...prior,history:[]},{...body.event,actor,at:new Date().toISOString()});
  const event=next.history[0];delete next.history;
  const eventRow={...event,diff:{command:event.event}};
  await db.query('INSERT INTO public.mvp_checklist_c1_revisions(request_key,run_id,revision,parent_revision,request_sha256,snapshot,snapshot_sha256,format_version,event,event_sha256) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,3,$8::jsonb,$9)',[body.key,header.id,next.revision,last,requestHash,JSON.stringify(next),digest(next),JSON.stringify(eventRow),digest(eventRow)]);
  await db.query('COMMIT');return {result:{runId:header.id,revision:next.revision,run:next}};
 }catch(err){await db.query('ROLLBACK').catch(()=>{});if(err instanceof E)throw err;throw new E(err.status===400?400:409,'Чек-лист: '+String(err.code||err.message).slice(0,160));}
 finally{db.release();}
}
