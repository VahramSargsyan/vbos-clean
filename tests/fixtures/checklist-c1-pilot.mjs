import {projectPilot,pilotSession,FRONT_CONDITIONS,taskState} from '../../checklist-c1-model.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const stamp='2026-12-22T10:00:00+04:00';
export const parameter=(value,basis='Синтетическое согласование')=>value===null?
 {value:null,unit:null,basis:null}:{value,unit:'мм',basis,actor:'TEST-мастер',at:stamp};
const point=(id,room,value)=>({id,room,fixture:'Мойка',revision:1,parameter:parameter(value)});
const line=(n,sourceAction,actionCode,unit,description)=>({
 lineKey:id(n),position:n,kind:'WORK',description,quantity:'2.000',unit,
 unitPriceAMD:'100',priceSource:'OWNER_ENTERED',
 calculation:{sourceAction,batchId:id(20),cardKey:'WASH'},
 serviceId:'SRV-9999-'+String(n).padStart(4,'0'),actionCode,
 serviceSnapshot:{serviceId:'SRV-9999-'+String(n).padStart(4,'0'),actionCode,defaultUnit:unit,source:'SYNTHETIC'}
});
export function pilotInput({heating=false,ufh=false}={}){
 const lines=[line(11,'SEWER','CONNECT','point','Монтаж канализации'),
  line(12,'WATER','CONNECT','point','Монтаж воды'),line(13,'FIXTURE_INSTALL','INSTALL','item','Установка мойки'),
  {lineKey:id(14),position:14,kind:'MATERIAL',description:'Труба — TEST',quantity:'12.000',unit:'м',unitPriceAMD:'1',priceSource:'OWNER_ENTERED'}];
 const mapping=lines.filter(l=>l.kind==='WORK').map(l=>({lineKey:l.lineKey,serviceId:l.serviceId,
  actionCode:l.actionCode,pointIds:['WASH-01','WASH-02']}));
 for(const [enabled,stage,n] of [[heating,'heating',15],[ufh,'ufh',16]])if(enabled){
  // Future COMBINED_V1 condition only; no represented live HVAC catalog ID or procedure.
  lines.push({lineKey:id(n),kind:'WORK',description:stage,quantity:'1.000',unit:'TEST',syntheticVariant:stage});
  mapping.push({lineKey:id(n),stageOnly:stage,syntheticVariant:true});
 }
 return {estimate:{id:id(1),sourceLeadId:id(2),status:'accepted',revision:3,acceptedRevision:3,workOrderId:id(3)},
  order:{id:id(3),title:'TEST — квартира, две мойки',object_id:id(4),status:'open'},
  version:{estimateId:id(1),revision:3,snapshot:{sourceLeadId:id(2),title:'Синтетическая смета',currency:'AMD',lines}},
  points:[point('WASH-01','Кухня',570),point('WASH-02','Ванная',570)],mapping};
}
export const taskFor=(run,p,code)=>run.tasks.find(t=>t.pointId===p&&(t.code===code||t.stage===code&&t.kind==='WORK'));
export function submit(session,event,reason='Синтетическое подтверждение'){
 return session.submit('test-'+session.run.revision,{expectedRevision:session.run.revision,actor:'TEST-мастер',at:stamp,reason,...event});
}
export function confirmFront(session,point,phase,blocked=null){
 const f=Object.values(session.run.fronts).find(f=>f.pointId===point&&f.phase===phase);
 for(const condition of Object.keys(FRONT_CONDITIONS))submit(session,
  {type:'front',frontId:f.id,condition,state:condition===blocked?'NOT_READY':'READY'},
  condition===blocked?'Нет на тестовом фронте':'Проверено в фикстуре');
}
export function complete(session,point,code){
 const task=taskFor(session.run,point,code);
 return submit(session,{type:'complete',taskId:task.id,...(code==='evidence'?{evidenceRef:'synthetic:before-cover-'+point}:{})});
}
export function prepare(session,point){
 for(const code of ['agreement','bindings','route'])complete(session,point,code);
}
export function finishRough(session){
 for(const point of Object.keys(session.run.points)){
  confirmFront(session,point,'rough');
  for(const code of ['agreement','bindings','route','sewer','sewerQC','sewerTest','water','waterQC','waterTest','evidence'])
   if(taskState(session.run,taskFor(session.run,point,code).id).state!=='DONE')complete(session,point,code);
 }
 complete(session,'ORDER','roughHandover');
}
export function demoSession(){
 const session=pilotSession(projectPilot(pilotInput()));
 confirmFront(session,'WASH-01','rough','materials');
 confirmFront(session,'WASH-02','rough');prepare(session,'WASH-02');
 return session;
}
