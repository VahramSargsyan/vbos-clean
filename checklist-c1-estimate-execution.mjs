// C1 actual-estimate extension, TEST-only until canonical SOP/card bindings are released.
// Reuses the qualified C1 front sequence, task dependencies and immutable events.
import {projectEstimatePlan} from './public/checklist-estimate-plan.mjs';
import {C1E_TEMPLATE,C1E_CONDITIONS,evolvePilot,taskState,frontStatus} from './checklist-c1-model.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
export const ESTIMATE_EXECUTION_TEMPLATE=freeze({id:'C1-ESTIMATE-PLAN-TEST',version:1,sop:C1E_TEMPLATE.sop,checks:C1E_TEMPLATE.checks});
const isFixture=x=>x.source&&!x.source.startsWith('SPECIAL:')&&!x.source.startsWith('USR:')&&!x.sourceAction?.startsWith('HEATING_');
const stageOf=x=>x.source?.startsWith('USR:')&&x.sourceAction==='FIXTURE_INSTALL'?'other':({'Вода':'water','Канализация':'sewer','Отопление':'heating','Установка приборов':'finish','Подготовка':'prep'})[x.system]??'other';
const phaseOf=x=>stageOf(x)==='finish'?'finish':'rough';
const names={prep:'Подготовка',sewer:'Канализация',water:'Вода',heating:'Отопление',other:'Прочие работы',evidence:'Контроль до скрытия',rough:'Черновая сдача',finish:'Установка приборов',final:'Окончательная сдача'};
const emptyParameter={value:null,unit:null,basis:null};
const unknownConditions=()=>Object.fromEntries(Object.keys(C1E_CONDITIONS).map(k=>[k,{state:'UNKNOWN',reason:'Не подтверждено',confirmation:null}]));
function cardCount(source,item,area){
 const original=source.lines.find(x=>x.lineKey===item.lineKey),batch=source.calculationBatches?.find(x=>x.id===original?.calculation?.batchId);
 const input=batch?.inputSnapshot;
 const cards=batch?.mode==='COMBINED_V1'?input?.roomGrouping?.rooms?.find(r=>r.id===area.id&&r.name===area.name)?.input?.cards:input?.cards;
 const row=Object.entries(cards??{}).find(([key])=>key.toUpperCase()===String(item.source).toUpperCase())?.[1];
 const n=Number(row?.quantity);
 return Number.isInteger(n)&&n>=1&&n<=50?n:null;
}
function makeFront(id,point,phase){
 return {id,pointId:point.id,phase,pointRevision:point.revision,sop:C1E_TEMPLATE.sop,conditions:unknownConditions()};
}
export function projectEstimateExecution(source,{manualPilot=false}={}){
 const input=copy(source),estimate=input.estimate;
 const plan=projectEstimatePlan(input,{orderId:estimate?.workOrderId});
 need(plan.status==='accepted'&&plan.orderId&&estimate.acceptedRevision===estimate.revision,'ACCEPTED_REVISION_AND_ORDER_REQUIRED');
 const points={},approvals={},fronts={},tasks=[],areaRefs=[],omitted=copy(plan.warnings);
 for(const [i,area] of plan.areas.entries()){
  if(!area.work.length)continue;
  const areaId='area-'+i;
  const p={id:areaId,room:area.name,fixture:area.name,revision:1,parameter:copy(emptyParameter)};
  points[areaId]=p;
  const pendingMains=manualPilot&&area.id==='unassigned'&&area.work.every(w=>w.source==='SPECIAL:MAGISTRAL'&&['Вода','Канализация','Отопление'].includes(w.system));
  if(pendingMains){p.room='Общие магистрали';p.fixture=p.room;}
  const areaState={id:areaId,roomId:area.id,name:pendingMains?p.room:area.name,materials:area.materials,approvalIds:[]};
  areaRefs.push(areaState);
  const seen=new Map();
  for(const work of area.work){
   const original=input.lines.find(l=>l.lineKey===work.lineKey);
   if((area.id==='unassigned'&&!pendingMains)||work.system==='Уточнить назначение'){omitted.push({lineKey:work.lineKey,reason:'Не определён фронт работы'});continue;}
   // Different saved batches deliberately remain distinguishable. Repeated
   // point count is read from room inputs, never inferred from water quantity.
   const fixture=isFixture(work);
   const key=fixture?JSON.stringify([original?.calculation?.batchId,work.source]):JSON.stringify([work.lineKey]);
   if(!seen.has(key)){
    const count=fixture?cardCount(input,work,area):1;
    if(!count){omitted.push({lineKey:work.lineKey,reason:'Нет точного количества приборов'});continue;}
    const requiredFields={water:false,sewer:false};
    const ids=[];
    for(let n=1;n<=count;n++){
     const aid=areaId+'-agreement-'+(areaState.approvalIds.length+1);
     approvals[aid]={id:aid,areaId,kind:fixture?'FIXTURE':'SCOPE',title:(fixture?work.name.split(' · ')[0]:manualPilot?work.name:work.name.split(' · ')[0])+(count>1?' №'+n:''),ordinal:n,count,requiredFields:{...requiredFields},decision:null,...(manualPilot?{manualBinding:!work.verifiedService,scopeRequiresNote:!fixture}: {})};
     areaState.approvalIds.push(aid);ids.push(aid);
    }
    seen.set(key,ids);
   }
   const ids=seen.get(key);if(!ids)continue;
   for(const aid of ids){
    if(manualPilot&&!work.verifiedService)approvals[aid].manualBinding=true;
    if(work.sourceAction==='WATER')approvals[aid].requiredFields.water=true;
    if(work.sourceAction==='SEWER')approvals[aid].requiredFields.sewer=true;
   }
   const phase=phaseOf(work),fid=areaId+'/'+phase;
   fronts[fid]??=makeFront(fid,p,phase);
   tasks.push({id:'work/'+work.id,pointId:areaId,frontId:fid,phase,stage:stageOf(work),kind:'WORK',status:'PENDING',fact:null,
    title:work.name,quantity:work.quantity,unit:work.unit,lineKey:work.lineKey,serviceId:work.serviceId,approvalIds:[...ids],dependencies:[]});
  }
  const rough=tasks.filter(t=>t.pointId===areaId&&t.phase==='rough'&&t.kind==='WORK');
  const finish=tasks.filter(t=>t.pointId===areaId&&t.phase==='finish'&&t.kind==='WORK');
  const control=(code,stage,title,deps,phase='rough',front=true)=>{
   const id='check/'+areaId+'/'+code;
   tasks.push({id,pointId:areaId,frontId:front?areaId+'/'+phase:null,phase,stage,kind:'CHECK',code,status:'PENDING',fact:null,title,dependencies:deps});return id;
  };
  const controls=[];
  for(const stage of ['sewer','water']){
   const group=rough.filter(t=>t.stage===stage);
   if(group.length){
    const qc=control(stage+'QC',stage,C1E_TEMPLATE.checks[stage+'QC'],group.map(t=>t.id));
    controls.push(control(stage+'Test',stage,C1E_TEMPLATE.checks[stage+'Test'],[qc]));
   }
  }
  if(rough.length){
   const evidence=control('evidence','evidence',C1E_TEMPLATE.checks.evidence,[...rough.map(t=>t.id),...controls]);
   const handoff=control('roughHandover','rough',C1E_TEMPLATE.checks.roughHandover,[evidence],'rough',false);
   for(const t of finish)t.dependencies.push(handoff);
  }
  if(finish.length)control('finalHandover','final',C1E_TEMPLATE.checks.finalHandover,finish.map(t=>t.id),'finish',false);
 }
 need(tasks.some(t=>t.kind==='WORK'),'NO_MAPPED_WORK');
 const stages=Object.keys(names).filter(stage=>tasks.some(t=>t.stage===stage)).map(id=>({id,title:names[id],stageOnly:false}));
 return freeze({source:input,template:ESTIMATE_EXECUTION_TEMPLATE,orderId:plan.orderId,estimateId:plan.estimateId,estimateRevision:plan.revision,revision:0,points,approvals,fronts,tasks,stages,areas:areaRefs,omitted,history:[],
 metrics:{plan:null,actual:null,progress:null,source:'Отметки C1, не рабочее время и не финансовые факты.'}});
}
const cleanText=(s,len)=>typeof s==='string'&&s.trim()&&s.length<=len&&!/[\u0000-\u001f\u007f]/.test(s);
const num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=10000;
export function validatePlanAgreement(a,point){
 need(a&&typeof a==='object'&&!Array.isArray(a),'INVALID_PLAN_AGREEMENT');
 const keys=Object.keys(a);
 if(point.kind==='SCOPE'){
  need(keys.length===2&&a.mode==='SCOPE'&&cleanText(a.note,240),'INVALID_PLAN_AGREEMENT');
  return {mode:'SCOPE',note:a.note.trim()};
 }
 if(a.mode==='SOP'){
  // A test confirmation is explicit, never labelled a verified fixture SOP.
  // Production still needs a canonical fixture-to-SOP binding.
  need(keys.length===1&&!point.manualBinding,'INVALID_PLAN_AGREEMENT');
  return {mode:'SOP'};
 }
 need(a.mode==='CUSTOM'&&keys.every(k=>['mode','side','offsetCm','waterHeightCm','sewerHeightCm'].includes(k))&&
 ['left','right'].includes(a.side)&&num(a.offsetCm)&&(!point.requiredFields.water||num(a.waterHeightCm))&&
 (!point.requiredFields.sewer||num(a.sewerHeightCm))&&
 (a.waterHeightCm===undefined||num(a.waterHeightCm))&&(a.sewerHeightCm===undefined||num(a.sewerHeightCm)),'INVALID_PLAN_AGREEMENT');
 return {mode:'CUSTOM',side:a.side,offsetCm:a.offsetCm,...(a.waterHeightCm===undefined?{}:{waterHeightCm:a.waterHeightCm}),...(a.sewerHeightCm===undefined?{}:{sewerHeightCm:a.sewerHeightCm})};
}
export const planTaskState=(run,id)=>{
 const s=taskState({...run,template:C1E_TEMPLATE},id),t=run.tasks.find(t=>t.id===id);
 return run.omitted.length&&['roughHandover','finalHandover'].includes(t.code)&&!['DONE','CANCELLED'].includes(s.state)?{state:'BLOCKED',blockers:[...s.blockers,'Есть работы без подтверждённого назначения']}:s;
};
export const planFrontStatus=(run,id)=>frontStatus({...run,template:C1E_TEMPLATE},id);
export function evolveEstimateExecution(run,event){
 need(event.expectedRevision===run.revision,'STALE_RUN_REVISION');
 if(event.type==='revisePoint'){
  const next=copy(run),approval=next.approvals[event.pointId];
  need(approval&&cleanText(event.actor,80)&&cleanText(event.reason,300)&&Number.isFinite(Date.parse(event.at)),'INVALID_POINT_COMMAND');
  const decision=validatePlanAgreement(event.agreement,approval),before=copy(approval),changed=approval.decision!==null;
  need(stable(approval.decision?.value)!==stable(decision),'INVALID_POINT_REVISION');
  approval.decision={value:decision,actor:event.actor,at:event.at,reason:event.reason};
  const point=next.points[approval.areaId],area=next.areas.find(a=>a.id===approval.areaId);
  point.revision++;
  const count=area.approvalIds.filter(id=>next.approvals[id].decision!==null).length;
  point.parameter=count===area.approvalIds.length?{value:count,unit:'согласований',basis:'Явно подтверждены карточки',actor:event.actor,at:event.at}:copy(emptyParameter);
  const invalidated=[];
  for(const f of Object.values(next.fronts).filter(f=>f.pointId===area.id)){
   invalidated.push({frontId:f.id,before:copy(f)});f.pointRevision=point.revision;f.conditions=unknownConditions();
  }
  if(changed)for(const t of next.tasks.filter(t=>t.pointId===area.id&&t.status==='DONE')){
   invalidated.push({taskId:t.id,before:copy(t)});t.status='RECHECK_REQUIRED';
  }
  next.revision++;next.history.push({revision:next.revision,type:'revisePoint',actor:event.actor,at:event.at,reason:event.reason,diff:{pointId:approval.id,before,after:copy(approval),invalidated}});
  return freeze(next);
 }
 if(event.type==='complete'){
  const t=run.tasks.find(x=>x.id===event.taskId);
  need(t,'UNKNOWN_TASK');
  // Unresolved lines prohibit any handover: no hidden work disappears.
  if(['roughHandover','finalHandover'].includes(t.code))need(!run.omitted.length,'TASK_NOT_READY');
 }
 const next=evolvePilot({...run,template:C1E_TEMPLATE},event);
 return freeze({...next,template:ESTIMATE_EXECUTION_TEMPLATE});
}
