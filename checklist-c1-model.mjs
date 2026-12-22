// CHECKLIST-C1-A: bounded, pure projection of a synthetic accepted estimate snapshot.
// No IO, writer, persistence, catalog or live application import. IDs are pilot-only.
const required = (ok, message) => { if (!ok) throw Error(message); };
const freeze = value => {
 if (value && typeof value === 'object' && !Object.isFrozen(value)) {
  for (const item of Object.values(value)) freeze(item);
  Object.freeze(value);
 }
 return value;
};
const copy = value => JSON.parse(JSON.stringify(value));
const stable = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
 ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);
const nonempty = x => typeof x === 'string' && !!x.trim();
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const identity = (...parts) => parts.map(encodeURIComponent).join('/');
export const FRONT_CONDITIONS = freeze({
 agreement:'Согласование', access:'Доступ', place:'Готовность места',
 materials:'Материалы', tools:'Инструмент', conflicts:'Другие исполнители'
});
export const PILOT_TEMPLATE = freeze({
 id:'C1-A-SYNTHETIC', version:1,
 sop:{code:'SOP 2.4',version:'C1-A synthetic fixture v1',synthetic:true,authority:'Owner-approved Issue #60; not the Knowledge record'},
 checks:{
  agreement:'Согласование точки', bindings:'Привязки и разметка', route:'Допустимость трассы',
  sewerQC:'Контроль канализации', sewerTest:'Испытание канализации',
  waterQC:'Контроль воды', waterTest:'Испытание воды', evidence:'Доказательства до скрытия',
  roughHandover:'Черновая сдача', finalHandover:'Чистовая сдача'
 }
});
// C1-E references a verified Knowledge card, not a second SOP library.
export const C1E_TEMPLATE=freeze({
 id:'C1-E-CANONICAL',version:1,
 sop:{code:'SOP 2.4',knowledgeId:'KNW-2026-0009',version:'v1.0',sourceVersion:'v0.2.62',authority:'CLEAN',
  digest:'19370f96389fc71ac804cfa8b187f904d02c239742235d79774b962a8bee031e'},
 checks:PILOT_TEMPLATE.checks
});
export const C1E_CONDITIONS=freeze({...FRONT_CONDITIONS,
 scope:'Конкретный участок и ожидаемая длительность; достаточно непрерывного фронта',
 utilities:'Электричество, свет, вода при необходимости, безопасное отключение и место',
 responsible:'Уполномоченное ответственное лицо',
 evidence:'Письменное подтверждение и актуальные фото/видео именно участка',
 schedule:'Старт назначен после подтверждения; выход в течение трёх дней',
 departure:'Повторное подтверждение непосредственно перед выездом',
 onsite:'Фактическая проверка на месте и итоговое решение о старте'
});
export const conditionsFor=t=>t.id===C1E_TEMPLATE.id?C1E_CONDITIONS:FRONT_CONDITIONS;
const canonicalTemplate=t=>t.id===C1E_TEMPLATE.id;
const prestart=['scope','agreement','access','place','materials','tools','conflicts','utilities','responsible'];
const stageNames = {prep:'Разметка и штробление',sewer:'Канализация',water:'Водоснабжение',
 heating:'Отопление',ufh:'Тёплый пол',evidence:'Доказательства до скрытия',
 rough:'Промежуточная сдача',finish:'Установка приборов',final:'Окончательная сдача'};
const stageOrder = Object.keys(stageNames);
const serviceStages = {SEWER:['sewer','CONNECT','point'],WATER:['water','CONNECT','point'],
 FIXTURE_INSTALL:['finish','INSTALL','item']};
const frontKey = (pointId,phase) => identity(pointId,phase);
const checkKey = (pointId,code) => identity('check',pointId,code);
function metadata(event) {
 required(nonempty(event.actor) && nonempty(event.reason) && typeof event.at==='string' &&
  /^\d{4}-\d{2}-\d{2}T/.test(event.at) && Number.isFinite(Date.parse(event.at)), 'CONFIRMATION_METADATA_REQUIRED');
 return {actor:event.actor,at:event.at,reason:event.reason};
}
const validParameter = p => p && ((p.value===null&&!p.unit&&!p.basis) ||
 (Number.isFinite(p.value)&&nonempty(p.unit)&&nonempty(p.basis)&&nonempty(p.actor)&&nonempty(p.at)&&Number.isFinite(Date.parse(p.at))));
function front(point,phase,template) {
 return {id:frontKey(point.id,phase),pointId:point.id,phase,pointRevision:point.revision,sop:template.sop,
  conditions:Object.fromEntries(Object.keys(conditionsFor(template)).map(key=>[key,{state:'UNKNOWN',reason:'Не подтверждено',confirmation:null}]))};
}
export function projectPilot(input, template=PILOT_TEMPLATE) {
 // Input envelope: existing estimate fields + version row and explicit synthetic point mapping.
 const source=copy(input), t=freeze(copy(template));
 const {estimate,version,order,points,mapping}=source;
 required(estimate?.status==='accepted' && uuid(estimate.id) && uuid(estimate.workOrderId) &&
  uuid(order?.id) && order.id===estimate.workOrderId && Number.isInteger(estimate.acceptedRevision) &&
  estimate.acceptedRevision>0 && estimate.revision===estimate.acceptedRevision &&
  version?.estimateId===estimate.id && version.revision===estimate.acceptedRevision &&
  version.snapshot?.sourceLeadId===estimate.sourceLeadId && Array.isArray(version.snapshot.lines),
  'ACCEPTED_REVISION_AND_ORDER_REQUIRED');
 required(canonicalTemplate(t)?stable(t)===stable(C1E_TEMPLATE):t.id===PILOT_TEMPLATE.id && Number.isInteger(t.version) && t.version>0 &&
  Object.keys(PILOT_TEMPLATE.checks).every(k=>nonempty(t.checks[k])) && t.sop?.synthetic===true &&
  nonempty(t.sop.version),'SYNTHETIC_TEMPLATE_REQUIRED');
 required(Array.isArray(points)&&points.length===2&&new Set(points.map(p=>p.id)).size===2 &&
  points.every(p=>['WASH-01','WASH-02'].includes(p.id)&&nonempty(p.room)&&nonempty(p.fixture)&&
  p.revision===1&&validParameter(p.parameter)),'EXPLICIT_TWO_POINTS_REQUIRED');
 required(Array.isArray(mapping)&&new Set(mapping.map(m=>m.lineKey)).size===mapping.length,'AMBIGUOUS_MAPPING');
 const lines=version.snapshot.lines;
 required(new Set(lines.map(l=>l.lineKey)).size===lines.length&&lines.every(l=>uuid(l.lineKey)&&
  ['WORK','MATERIAL'].includes(l.kind)),'INVALID_SNAPSHOT_LINES');
 const pointMap=Object.fromEntries(points.map(p=>[p.id,p]));
 const work=[], omitted=[], variants=new Set();
 for (const line of lines) {
  const m=mapping.find(x=>x.lineKey===line.lineKey);
  if (line.kind==='MATERIAL') {required(!m,'MATERIAL_MAPPING_FORBIDDEN');continue;}
  if (!m) {omitted.push({lineKey:line.lineKey,reason:'Нет явной связи услуги/точки'});continue;}
  if (['heating','ufh'].includes(m.stageOnly)) {
   required(m.syntheticVariant===true&&!m.pointIds&&line.syntheticVariant===m.stageOnly,'HVAC_STAGE_ONLY_FIXTURE');
   variants.add(m.stageOnly);continue;
  }
  const rule=serviceStages[line.calculation?.sourceAction];
  required(rule&&m.serviceId===line.serviceId&&m.actionCode===line.actionCode &&
   /^SRV-\d{4}-\d{4,}$/.test(line.serviceId)&&line.actionCode===rule[1] &&
   line.serviceSnapshot?.serviceId===line.serviceId&&line.serviceSnapshot.actionCode===rule[1] &&
   line.serviceSnapshot.defaultUnit===rule[2]&&({point:'point',item:'item','точка':'point','шт':'item'})[line.unit]===rule[2],
   'EXPLICIT_SERVICE_MAPPING_REQUIRED');
  required(Array.isArray(m.pointIds)&&m.pointIds.length>0&&new Set(m.pointIds).size===m.pointIds.length &&
   m.pointIds.every(id=>pointMap[id])&&/^\d+(?:\.0{1,3})?$/.test(String(line.quantity)) &&
   Number(line.quantity)===m.pointIds.length*(canonicalTemplate(t)?line.calculation.quantityPerPoint:1),'POINT_QUANTITY_MAPPING_REQUIRED');
  for(const pointId of m.pointIds) work.push({
   id:identity('work',order.id,pointId,line.lineKey,line.serviceId,line.actionCode),
   orderId:order.id,pointId,lineKey:line.lineKey,estimateId:estimate.id,estimateRevision:estimate.acceptedRevision,
   serviceId:line.serviceId,actionCode:line.actionCode,stage:rule[0],phase:rule[0]==='finish'?'finish':'rough',
   title:line.description,...(canonicalTemplate(t)?{quantity:line.calculation.quantityPerPoint,unit:rule[2]}:{}),kind:'WORK',status:'PENDING',fact:null,dependencies:[]
  });
 }
 required(mapping.every(m=>lines.some(l=>l.lineKey===m.lineKey)),'UNKNOWN_LINE_MAPPING');
 required(work.length>0,'NO_MAPPED_WORK');
 const tasks=[], fronts={};
 const addCheck=(pointId,code,stage,phase,dependencies=[],needsFront=true)=>{
  const id=checkKey(pointId,code);
  tasks.push({id,pointId,code,title:t.checks[code],stage,phase,kind:'CHECK',status:'PENDING',fact:null,dependencies,
   frontId:needsFront?frontKey(pointId,phase):null});
  return id;
 };
 const pointEvidence=[];
 for(const point of points){
  const jobs=work.filter(w=>w.pointId===point.id);
  const roughJobs=jobs.filter(w=>w.phase==='rough'), finishJobs=jobs.filter(w=>w.phase==='finish');
  if(roughJobs.length){
   const fid=frontKey(point.id,'rough');fronts[fid]=front(point,'rough',t);
   const agreed=addCheck(point.id,'agreement','prep','rough',[],false);
   const bindings=addCheck(point.id,'bindings','prep','rough',[agreed]);
   const route=addCheck(point.id,'route','prep','rough',[bindings]);
   let tests=[];
   for (const stage of ['sewer','water']){
    const group=roughJobs.filter(w=>w.stage===stage);
    if(!group.length)continue;
    for(const w of group){w.frontId=fid;w.dependencies=[route,...tests];tasks.push(w);}
    const qc=addCheck(point.id,stage+'QC',stage,'rough',group.map(w=>w.id));
    tests.push(addCheck(point.id,stage+'Test',stage,'rough',[qc]));
   }
   pointEvidence.push(addCheck(point.id,'evidence','evidence','rough',tests));
  }
  if(finishJobs.length){
   const fid=frontKey(point.id,'finish');fronts[fid]=front(point,'finish',t);
   for(const w of finishJobs){w.frontId=fid;w.dependencies=[];tasks.push(w);}
  }
 }
 const rough=pointEvidence.length?addCheck('ORDER','roughHandover','rough','rough',pointEvidence,false):null;
 const finals=tasks.filter(w=>w.kind==='WORK'&&w.phase==='finish');
 for(const w of finals)if(rough){if(canonicalTemplate(t)){const local=tasks.find(x=>x.pointId===w.pointId&&x.code==='evidence');if(local)w.dependencies.push(local.id);}else w.dependencies.push(rough);}
 if(finals.length)addCheck('ORDER','finalHandover','final','finish',[...finals.map(w=>w.id),...(canonicalTemplate(t)&&rough?[rough]:[])],false);
 const stages=stageOrder.filter(id=>tasks.some(x=>x.stage===id)||variants.has(id))
  .map(id=>({id,title:stageNames[id],stageOnly:variants.has(id)}));
 // Accepted snapshot and published template remain immutable. Mutable state is a new snapshot per event.
 return freeze({source,template:t,orderId:order.id,estimateId:estimate.id,estimateRevision:estimate.acceptedRevision,
  revision:0,points:pointMap,fronts,tasks,stages,omitted,history:[],
  metrics:{plan:null,actual:null,progress:null,source:'Нет подтверждённых весов, плановых часов или связи с WorkLog/WorkerTask'}});
}
export function frontStatus(run,id) {
 const f=run.fronts[id];
 required(f,'UNKNOWN_FRONT');
 const blockers=Object.entries(f.conditions).filter(([,c])=>c.state!=='READY')
  .map(([key,c])=>({key,label:conditionsFor(run.template)[key],state:c.state,reason:c.reason}));
 if(f.pointRevision!==run.points[f.pointId].revision)blockers.push({key:'revision',label:'Ревизия',state:'UNKNOWN',reason:'Требуется повторная проверка'});
 return {state:blockers.some(x=>x.state==='NOT_READY')?'NOT_READY':blockers.length?'UNKNOWN':'READY',blockers};
}
export function taskState(run,id) {
 const task=run.tasks.find(x=>x.id===id);required(task,'UNKNOWN_TASK');
 if(task.status==='DONE'||task.status==='CANCELLED')return {state:task.status,blockers:[]};
 const blockers=[];
 if(task.pointId!=='ORDER'&&task.code==='agreement'&&run.points[task.pointId].parameter.value===null)
  blockers.push('Неизвестный согласуемый параметр');
 if(task.frontId) blockers.push(...frontStatus(run,task.frontId).blockers.map(b=>b.label+': '+b.reason));
 for(const dep of task.dependencies){
  const d=run.tasks.find(x=>x.id===dep);
  if(d.status!=='DONE')blockers.push('Сначала: '+d.title);
 }
 if(task.pointId==='ORDER'&&run.omitted.length)blockers.push('Есть работы без явного маппинга');
 return {state:blockers.length?'BLOCKED':task.status==='RECHECK_REQUIRED'?'RECHECK_READY':'READY',blockers};
}
export function nextAction(run) {
 const ready=run.tasks.filter(x=>['READY','RECHECK_READY'].includes(taskState(run,x.id).state));
 return ready.find(x=>x.kind==='WORK')||ready[0]||null;
}
function markRecheck(task){if(task.status==='DONE')task.status='RECHECK_REQUIRED';}
export function evolvePilot(run,event) {
 required(event.expectedRevision===run.revision,'STALE_RUN_REVISION');
 const meta=metadata(event), next=copy(run);
 // History retains the prior condition, parameter or fact; previously returned snapshots are frozen.
 let diff;
 if(event.type==='front'){
  const f=next.fronts[event.frontId],key=event.condition;
  required(f&&Object.hasOwn(conditionsFor(run.template),key)&&['READY','UNKNOWN','NOT_READY'].includes(event.state),'INVALID_FRONT_CONDITION');
  if(key==='agreement'&&event.state==='READY')required(next.points[f.pointId].parameter.value!==null,'POINT_PARAMETER_UNKNOWN');
  // All six are mandatory for this specific pilot. N/A is not justified by its scope.
  const before=copy(f.conditions[key]);
  const invalidated=[];
  if(canonicalTemplate(run.template)){
   const sequence=[...prestart,'evidence','schedule','departure','onsite'];
   if(event.state==='READY'){
    const deps=key==='evidence'?prestart:key==='schedule'?['evidence']:key==='departure'?['schedule']:key==='onsite'?['departure']:[];
    required(deps.every(k=>f.conditions[k].state==='READY'),'C1E_FRONT_SEQUENCE_REQUIRED');
    if(key==='scope'){
     const a=event.scope;
     required(a&&['SMALL','MEDIUM','LARGE'].includes(a.scale)&&nonempty(a.section)&&nonempty(a.expectedDuration)&&
      (a.exception===true?nonempty(a.consequences):a.scale==='SMALL'?a.sufficient===true:
      a.scale==='MEDIUM'?a.fullDays>=2&&a.sufficient===true:
      (a.workWeek===true||a.floors>=2)&&a.sufficient===true),'C1E_SCOPE_EVIDENCE_REQUIRED');
    }
    if(key==='evidence')required(nonempty(event.evidenceRef)&&event.evidenceRef.startsWith('synthetic:')&&
     event.written===true&&event.currentArea===true,'C1E_WRITTEN_EVIDENCE_REQUIRED');
    if(key==='schedule')required(nonempty(event.startDate)&&/^\d{4}-\d{2}-\d{2}$/.test(event.startDate)&&
     Number.isFinite(Date.parse(event.startDate))&&Date.parse(event.startDate)>=Date.parse(meta.at.slice(0,10))&&
     Date.parse(event.startDate)<=Date.parse(f.conditions.evidence.confirmation.at.slice(0,10))+3*86400000,'C1E_START_WINDOW_REQUIRED');
   }
   const downstream=prestart.includes(key)?['evidence','schedule','departure','onsite']:sequence.slice(sequence.indexOf(key)+1);
   for(const k of downstream)if(f.conditions[k].state!=='UNKNOWN'){
    invalidated.push({condition:k,before:copy(f.conditions[k])});
    f.conditions[k]={state:'UNKNOWN',reason:'Требуется повторная проверка',confirmation:null};
   }
  }
  f.conditions[key]={state:event.state,reason:meta.reason,confirmation:meta,
   ...(canonicalTemplate(run.template)&&event.state==='READY'?(key==='scope'?{scope:copy(event.scope)}:
    key==='evidence'?{evidenceRef:event.evidenceRef,written:true,currentArea:true}:key==='schedule'?{startDate:event.startDate}:{}):{})};
  diff={frontId:f.id,condition:key,before,after:copy(f.conditions[key]),...(canonicalTemplate(run.template)?{invalidated}:{})};
 }else if(event.type==='complete'||event.type==='cancel'){
  const task=next.tasks.find(x=>x.id===event.taskId);required(task,'UNKNOWN_TASK');
  const status=taskState(run,task.id).state;
  if(event.type==='complete'){
   required(['READY','RECHECK_READY'].includes(status),'TASK_NOT_READY');
   if(task.code==='evidence')required(nonempty(event.evidenceRef)&&event.evidenceRef.startsWith('synthetic:'),'SYNTHETIC_EVIDENCE_REQUIRED');
  }else required(task.status==='PENDING'||task.status==='RECHECK_REQUIRED','TASK_CANNOT_CANCEL');
  const before={status:task.status,fact:task.fact};
  task.status=event.type==='complete'?'DONE':'CANCELLED';
  task.fact={...meta,...(task.code==='evidence'&&event.type==='complete'?{evidenceRef:event.evidenceRef}:{}),
   ...(event.type==='complete'&&task.pointId!=='ORDER'?{pointRevision:next.points[task.pointId].revision}:{})};
  diff={taskId:task.id,before,after:{status:task.status,fact:task.fact}};
 }else if(event.type==='revisePoint'){
  const p=next.points[event.pointId];required(p&&validParameter(event.parameter)&&
   stable(p.parameter)!==stable(event.parameter),'INVALID_POINT_REVISION');
  const before=copy(p);p.revision++;p.parameter=copy(event.parameter);
  const invalidated=[];
  for(const f of Object.values(next.fronts).filter(x=>x.pointId===p.id)){
   invalidated.push({frontId:f.id,before:copy(f)});
   // New parameter/point revision invalidates applicable confirmation; require explicit recheck.
   f.pointRevision=p.revision;
   for(const key of Object.keys(conditionsFor(run.template)))f.conditions[key]={state:'UNKNOWN',reason:'Устарело: изменена ревизия точки',confirmation:null};
  }
  const changedTasks=next.tasks.filter(x=>x.pointId===p.id);
  for(const task of changedTasks){
   if(task.status==='DONE')invalidated.push({taskId:task.id,before:copy(task)});
   markRecheck(task);
  }
  for(const task of next.tasks.filter(x=>x.pointId==='ORDER')){
   if(task.status==='DONE')invalidated.push({taskId:task.id,before:copy(task)});
   markRecheck(task);
  }
  diff={pointId:p.id,before,after:copy(p),invalidated};
 }else throw Error('UNKNOWN_EVENT');
 next.revision++;
 next.history.push({revision:next.revision,type:event.type,...meta,diff});
 return freeze(next);
}
// Test/demo in-memory request-key receipt. This is NOT DB or cross-process concurrency proof.
export function pilotSession(initial) {
 let current=initial;const receipts=new Map();
 return {
  get run(){return current;},
  submit(key,event){
   required(nonempty(key),'REQUEST_KEY_REQUIRED');
   const payload=stable(event), prior=receipts.get(key);
   if(prior){required(prior.payload===payload,'REQUEST_KEY_CONFLICT');return prior.result;}
   const result=evolvePilot(current,event);
   current=result;receipts.set(key,{payload,result});return result;
  }
 };
}
export function laborUnits(run){
 return {planned:run.tasks.filter(t=>t.kind==='WORK').length,
  recorded:run.tasks.filter(t=>t.kind==='WORK'&&t.fact&&t.status!=='CANCELLED').length};
}
