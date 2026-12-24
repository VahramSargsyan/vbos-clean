// Standalone owner-only phone preview: estimate-backed fictional data; daily workflow prototype.
// Fictional inputs only; never call the server API or use persistent browser storage.
import {projectEstimateExecution,validatePlanAgreement} from '../checklist-c1-estimate-execution.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const previewOrderId=id(9502);
export const previewPath='/api/checklist-c1/estimate-orders/'+previewOrderId;
const runId=id(9599),actor='TEST-PREVIEW',B=id(9504);
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const fail=code=>{throw Object.assign(Error(code),{status:409});};
const uuid=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/i.test(x);
export function previewInput(){
 const rooms=[],details=[],rows=[],lines=[];
 const addRoom=(roomId,name,fixtures,heating=[])=>{
  const entries=[],cards={};
  rooms.push({id:roomId,name,input:{cards}});
  details.push({id:roomId,name,entries});
  const work=(card,description,sourceAction,system,quantity,unit)=>{
   const quoteKey='P:'+rows.length,q=quantity+'.000';
   rows.push({quoteKey,kind:'WORK',description,quantity:q,unit,cardKey:card,sourceAction});
   entries.push({quoteKey,kind:'WORK',name:description,quantity:q,unit,source:card,sourceAction,system,materialId:null});
  };
  for(const [card,fixture,count,water,sewer] of fixtures){
   cards[card]={quantity:String(count)};
   for(const [sourceAction,system,title,quantity,unit] of [
    ['WATER','Вода','Монтаж воды',count*water,'точка'],
    ['SEWER','Канализация','Монтаж канализации',count*sewer,'точка'],
    ['FIXTURE_INSTALL','Установка приборов','Установка',count,'шт']])if(quantity)work(card,fixture+' · '+title,sourceAction,system,quantity,unit);
  }
  for(const [label,key,quantity,unit] of heating)work('SPECIAL:'+key,label,'HEATING_'+key,'Отопление',quantity,unit);
  const total=fixtures.reduce((n,f)=>n+f[2],0),suffix=roomId==='kitchen'?'1':'2';
  for(const [system,description,quantity,unit,materialId] of [
   ['Вода','Труба Ø20',total*4,'м','MAT-2099-9991'],
   ['Канализация','Угольник Ø50 45°',total*2,'шт','MAT-2099-9993'],...(heating.length?[['Отопление','Труба отопления Ø25',5,'м','MAT-2099-9995'],['Отопление','Изоляция Ø25',5,'м','MAT-2099-9996']]:[])]){
   const quoteKey='M:ID:'+materialId+':'+roomId,q=quantity+'.000',cardKey='SPECIAL:COMBINED_MATERIAL',sourceAction='COMBINED_MATERIAL';
   rows.push({quoteKey,kind:'MATERIAL',description,quantity:q,unit,materialId,cardKey,sourceAction});
   entries.push({quoteKey,kind:'MATERIAL',name:description,quantity:q,unit,source:cardKey,sourceAction,system,materialId});
  }
 };
 addRoom('kitchen','Кухня',[['KIT','Мойка',1,2,1],['BAXI','BAXI',1,2,0],['DISH','Посудомойка',1,1,1],['WASHER','Стиральная машина',1,1,1]],[['Трассировка','ROUTE',5,'м'],['BAXI','BOILER',1,'шт'],['Радиатор','RADIATOR',1,'шт'],['Изоляция','INSULATION',5,'м']]);
 addRoom('bath','Ванная',[['WASH','Раковина',2,2,1]]);
 for(const [i,r] of rows.entries())lines.push({lineKey:id(9510+i),position:i+1,kind:r.kind,description:r.description,unit:r.unit,quantity:r.quantity,unitPriceAMD:'1000',priceSource:'OWNER_ENTERED',calculation:{batchId:B,quoteKey:r.quoteKey,cardKey:r.cardKey,sourceAction:r.sourceAction,original:{description:r.description,unit:r.unit,quantity:r.quantity,unitPriceAMD:'1000',priceMode:'OWNER_ENTERED'}},serviceId:null,actionCode:null,serviceSnapshot:null});
 return {estimate:{id:id(9501),sourceLeadId:id(9503),status:'accepted',revision:2,acceptedRevision:2,workOrderId:previewOrderId},lines,calculationBatches:[{id:B,mode:'COMBINED_V1',inputSnapshot:{rows,roomGrouping:{version:1,rooms,details}}}]};
}
// The daily workflow is explicitly PREVIEW ONLY. No claims about completion of the
// canonical production SOP or any operational fact; no writes or network calls.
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
function newRun(){return {...copy(projectEstimateExecution(previewInput())),day:emptyDay(dayDate()),history:[]};}
function evolve(run,event){
 if(event.expectedRevision!==run.revision)fail('STALE_RUN_REVISION');
 const next=copy(run),day=next.day,work=next.tasks.filter(t=>t.kind==='WORK');
 const meta={actor:event.actor,at:event.at,reason:'Явное подтверждение в TEST'};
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
  for(const a of Object.values(next.approvals))if(!a.decision)approve(a,a.kind==='FIXTURE'?{mode:'SOP'}:{mode:'SCOPE',note:'Объём подтверждён по согласованной тестовой смете'});
 }else if(event.type==='revisePoint'){
  const a=next.approvals[event.pointId];if(!a)fail('INVALID_POINT');approve(a,event.agreement);
 }else if(event.type==='complete'){
  const t=next.tasks.find(t=>t.id===event.taskId);
  if(!t||!['READY','RECHECK_READY'].includes(dailyTaskState(next,t).state))fail('TASK_NOT_READY');
  if(t.code==='evidence'&&!(typeof event.evidenceRef==='string'&&event.evidenceRef.startsWith('synthetic:')&&event.evidenceRef.length>10))fail('EVIDENCE_REQUIRED');
  t.status='DONE';t.fact={...meta,...(t.code==='evidence'?{evidenceRef:event.evidenceRef}:{})};
 }else fail('INVALID_DAY_EVENT');
 next.revision++;next.history.push({revision:next.revision,type:event.type,event:copy(event),...meta});return next;
}
export function createEstimatePreviewApi(){
 let state=null;const receipts=new Map();
 const envelope=()=>state?{runId,revision:state.revision,run:copy(state)}:null;
 return async function api(path,body){
  if(![previewPath,previewPath+'/generate',previewPath+'/command'].includes(path))fail('CHECKLIST_PREVIEW_SCOPE');
  if(body===undefined){if(path!==previewPath)fail('CHECKLIST_PREVIEW_SCOPE');return {result:envelope()};}
  if(!uuid(body?.key))fail('CHECKLIST_PREVIEW_SCOPE');
  const fingerprint=stable({path,body}),prior=receipts.get(body.key);
  if(prior){if(prior.fingerprint!==fingerprint)fail('C1B_REQUEST_KEY_CONFLICT');return {result:copy(prior.result)};}
  if(path===previewPath+'/generate'&&Object.keys(body).length===1)state??=newRun();
  else if(path===previewPath+'/command'&&state&&body.runId===runId&&body.event&&Object.keys(body).length===3){
   state=evolve(state,{...body.event,actor,at:new Date().toISOString()});
  }else fail('CHECKLIST_PREVIEW_SCOPE');
  const result=envelope();receipts.set(body.key,{fingerprint,result:copy(result)});return {result};
 };
}
if(typeof document!=='undefined'){
 const root=document.querySelector('[data-estimate-checklist-preview]');
 if(root){
  const {mountEstimateChecklist}=await import('./checklist-estimate-execution-view.mjs');
  const api=createEstimatePreviewApi();
  root.dataset.c1EstimateOrder=previewOrderId;
  await api(previewPath+'/generate',{key:crypto.randomUUID()});
  mountEstimateChecklist(root,api,{dailyTaskState,dailyMaterials});
 }
}
