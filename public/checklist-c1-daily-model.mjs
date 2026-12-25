// Shared deterministic daily execution model. No persistence, ambient authority or I/O.
import {projectEstimateExecution,validatePlanAgreement} from '../checklist-c1-estimate-execution.mjs';
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const fail=code=>{throw Object.assign(Error(code),{status:409});};
const copy=x=>JSON.parse(JSON.stringify(x));
export const dayDate=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Yerevan',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const emptyDay=date=>({date,taskIds:[],checks:{front:false,materials:false,tools:false,arrival:false}});
const workReady=(run,t)=>run.day.taskIds.includes(t.id)&&Object.values(run.day.checks).every(Boolean)&&t.approvalIds.every(i=>run.approvals[i].decision)&&t.dependencies.every(i=>run.tasks.find(x=>x.id===i)?.status==='DONE');
export function dailyTaskState(run,t){
 if(t.status==='DONE'||t.status==='CANCELLED')return {state:t.status,blockers:[]};
 const blockers=[];
 if(t.kind==='WORK'){
  if(!run.day.taskIds.includes(t.id))blockers.push('Добавь работу в план дня');
  else if(!Object.values(run.day.checks).every(Boolean))blockers.push('Подтверди подготовку дня');
  if(!t.approvalIds.every(i=>run.approvals[i].decision))blockers.push('Согласуй только эту работу');
 }
 for(const i of t.dependencies)if(run.tasks.find(x=>x.id===i)?.status!=='DONE')blockers.push('Сначала: '+run.tasks.find(x=>x.id===i)?.title);
 if(run.omitted.length&&['roughHandover','finalHandover'].includes(t.code))blockers.push('Уточни нераспределённые позиции');
 return {state:blockers.length?'BLOCKED':t.status==='RECHECK_REQUIRED'?'RECHECK_READY':'READY',blockers};
}
const stageSystem={water:'Вода',sewer:'Канализация',heating:'Отопление',finish:'Установка приборов',prep:'Подготовка',other:'Прочие работы'};
// Estimate source preserves the room/system allocation; a partial system selection
// displays its full known material list and labels the limit rather than guessing a per-fixture split.
export function dailyMaterials(run){
 const selected=run.tasks.filter(t=>t.kind==='WORK'&&run.day.taskIds.includes(t.id)),totals=new Map(),partial=[];
 for(const a of run.areas){
  if(run.manualPilot&&selected.some(t=>t.pointId===a.id)){
   const unknown=a.materials.filter(m=>m.system==='Уточнить назначение');
   if(unknown.length)partial.push(a.name+' · материалы без точной системной привязки');
   for(const m of unknown){
    const key=JSON.stringify([m.materialId??m.id,m.unit]);
    const v=totals.get(key)??{name:m.name,unit:m.unit,quantity:0};v.quantity+=Math.round(Number(m.quantity)*1000);totals.set(key,v);
   }
  }
  for(const sys of new Set(selected.filter(t=>t.pointId===a.id).map(t=>stageSystem[t.stage]))){
   const whole=run.tasks.filter(t=>t.kind==='WORK'&&t.pointId===a.id&&stageSystem[t.stage]===sys);
   if(whole.some(t=>!run.day.taskIds.includes(t.id)))partial.push(a.name+' · '+sys);
   for(const m of a.materials.filter(m=>m.system===sys)){
    const key=JSON.stringify([m.materialId??m.id,m.unit]);
    const v=totals.get(key)??{name:m.name,unit:m.unit,quantity:0};v.quantity+=Math.round(Number(m.quantity)*1000);totals.set(key,v);
   }
  }
 }
 return {rows:[...totals.values()].map(x=>({...x,quantity:x.quantity/1000})),partial};
}
export function createDailyRun(source,{manualPilot=false,date=dayDate()}={}){return {...copy(projectEstimateExecution(source,{manualPilot})),day:emptyDay(date),history:[],...(manualPilot?{manualPilot:true}:{})};}
export function evolveDaily(run,event){
 if(event.expectedRevision!==run.revision)fail('STALE_RUN_REVISION');
 if(run.manualPilot&&(!event.actor||typeof event.actor!=='string'||event.actor.length>80||!Number.isFinite(Date.parse(event.at))))fail('INVALID_ACTOR');
 const next=copy(run),day=next.day,work=next.tasks.filter(t=>t.kind==='WORK');
 const meta={actor:event.actor,at:event.at,reason:run.manualPilot?'Явное подтверждение владельца':'Явное подтверждение в TEST'};
 const approve=(a,value)=>{
  const decision=validatePlanAgreement(value,a),before=a.decision?.value;
  if(stable(before)===stable(decision))return;
  a.decision={value:decision,...meta};
  if(before){
   // Only this fixture/scope and dependent controls need review, not the rest of the object.
   const affected=new Set(next.tasks.filter(t=>t.kind==='WORK'&&t.approvalIds.includes(a.id)).map(t=>t.id));
   for(const t of next.tasks)if(t.status==='DONE'&&(affected.has(t.id)||t.dependencies.some(id=>affected.has(id)))){t.status='RECHECK_REQUIRED';affected.add(t.id);}
   if(day.taskIds.some(id=>affected.has(id)))day.checks.arrival=false;
  }
 };
 if(event.type==='plan'){
  if(!Array.isArray(event.ids)||event.ids.some(i=>!work.some(t=>t.id===i)))fail('INVALID_DAY_PLAN');
  const ids=[...new Set(event.ids)],expanded=ids.some(i=>!day.taskIds.includes(i));
  if(expanded){day.checks={front:false,materials:false,tools:false,arrival:false};}
  day.taskIds=ids;
 }else if(event.type==='newDay'){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(event.date)||!Number.isFinite(Date.parse(event.date)))fail('INVALID_DAY_DATE');
  next.day=emptyDay(event.date);
 }else if(event.type==='prepare'){
  if(!Object.hasOwn(day.checks,event.key)||typeof event.value!=='boolean'||!day.taskIds.length)fail('INVALID_PREPARATION');
  if(event.key==='arrival'&&event.value&&(!day.checks.front||!day.checks.materials||!day.checks.tools))fail('PREPARATION_REQUIRED');
  day.checks[event.key]=event.value;
  if(event.key!=='arrival'&&!event.value)day.checks.arrival=false;
 }else if(event.type==='bulkAgreement'){
  if(event.confirm!==true)fail('EXPLICIT_AGREEMENT_REQUIRED');
  for(const a of Object.values(next.approvals))if(!a.decision&&(!run.manualPilot||a.kind==='FIXTURE'&&!a.manualBinding))approve(a,a.kind==='FIXTURE'?{mode:'SOP'}:{mode:'SCOPE',note:'Объём подтверждён по согласованной тестовой смете'});
 }else if(event.type==='revisePoint'){
  const a=next.approvals[event.pointId];if(!a)fail('INVALID_POINT');approve(a,event.agreement);
 }else if(event.type==='complete'){
  const t=next.tasks.find(t=>t.id===event.taskId);
  if(!t||!['READY','RECHECK_READY'].includes(dailyTaskState(next,t).state))fail('TASK_NOT_READY');
  if(t.code==='evidence'&&!(typeof event.evidenceRef==='string'&&event.evidenceRef.length>10&&event.evidenceRef.length<=500&&(run.manualPilot?!event.evidenceRef.startsWith('synthetic:'):event.evidenceRef.startsWith('synthetic:'))))fail('EVIDENCE_REQUIRED');
  t.status='DONE';t.fact={...meta,...(t.code==='evidence'?{evidenceRef:event.evidenceRef}:{})};
 }else fail('INVALID_DAY_EVENT');
 next.revision++;next.history.push({revision:next.revision,type:event.type,event:copy(event),...meta});return next;
}
