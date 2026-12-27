// Manual work-order source for the existing daily C1 workflow.
// No estimate, prices, fictional measurements, material recipes or financial facts.
import {C1E_TEMPLATE,C1E_CONDITIONS} from './checklist-c1-model.mjs';
import {dayDate} from './public/checklist-c1-daily-model.mjs';
import {SERVICE_UNITS} from './services-catalog.mjs';

const units={job:'работа',item:'шт.',point:'точка',meter:'м',square_meter:'м²',hour:'ч',day:'дн.',visit:'выезд',other:'ед.'};
const clean=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(s);
const need=(ok,msg)=>{if(!ok)throw Object.assign(Error(msg),{status:400});};
const idPattern=/^SRV-[0-9]{4}-[0-9]{4,}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Validate the owner's chosen scope; only authoritative service IDs are accepted.
// Names, units and revisions are read from the server catalog, not the browser.
export function normalizeOrderWorkSelection(rows){
 need(Array.isArray(rows)&&rows.length>=1&&rows.length<=50,'Выбери от 1 до 50 работ.');
 const seen=new Set();
 return rows.map(row=>{
  need(row&&Object.keys(row).length===3&&idPattern.test(row.serviceId)&&clean(row.area,120)&&
    typeof row.quantity==='number'&&Number.isFinite(row.quantity)&&row.quantity>0&&row.quantity<=100000&&
    Math.abs(row.quantity*1000-Math.round(row.quantity*1000))<0.000001,'Укажи услугу, участок и положительный объём.');
  const area=row.area.trim(),key=JSON.stringify([area.toLocaleLowerCase('ru'),row.serviceId]);
  need(!seen.has(key),'Повтор услуги на одном участке: объедини объём или уточни участок.');seen.add(key);
  return {serviceId:row.serviceId,area,quantity:row.quantity};
 });
}
export function buildOrderWorkProjection({orderId,selection,catalog,date=dayDate()}){
 need(uuid.test(orderId),'Заказ не определён.');
 const rows=normalizeOrderWorkSelection(selection),byId=new Map(catalog.map(s=>[s.serviceId,s]));
 const sourceRows=rows.map(r=>{
  const s=byId.get(r.serviceId);
  need(s?.status==='active'&&Number.isSafeInteger(s.revision)&&s.revision>0&&clean(s.serviceName,300)&&clean(s.category,200)&&SERVICE_UNITS.includes(s.defaultUnit),'Услуга недоступна в действующем каталоге.');
  return {...r,serviceName:s.serviceName,category:s.category,serviceRevision:s.revision,unit:s.defaultUnit};
 });
 const run={sourceKind:'ORDER_WORKS',orderId,estimateId:null,estimateRevision:null,scope:sourceRows,
  template:{id:'C1-ORDER-WORKS-REAL-PILOT',version:1,sop:C1E_TEMPLATE.sop,checks:{quality:'Проверка результата по согласованному объёму',evidence:'Подтверждение результата',finalHandover:'Сдача участка'}},
  revision:0,manualPilot:true,points:{},approvals:{},fronts:{},tasks:[],stages:[{id:'other',title:'Работы',stageOnly:false},{id:'final',title:'Сдача',stageOnly:false}],
  areas:[],omitted:[],history:[],day:{date,taskIds:[],checks:{front:false,materials:false,tools:false,arrival:false}},
  metrics:{plan:null,actual:null,progress:null,source:'Чек-лист — подтверждение этапов. Фактический объём и время отдельно в WorkLog.'}};
 for(const row of sourceRows){
  let area=run.areas.find(a=>a.name===row.area);
  if(!area){
   const id='area-'+run.areas.length;
   area={id,roomId:id,name:row.area,materials:[],approvalIds:[]};run.areas.push(area);
   run.points[id]={id,room:row.area,fixture:row.area,revision:1,parameter:{value:null,unit:null,basis:null}};
   run.fronts[id+'/rough']={id:id+'/rough',pointId:id,phase:'rough',pointRevision:1,sop:C1E_TEMPLATE.sop,
    conditions:Object.fromEntries(Object.keys(C1E_CONDITIONS).map(k=>[k,{state:'UNKNOWN',reason:'Не подтверждено',confirmation:null}]))};
  }
  const aid=area.id+'-agreement-'+(area.approvalIds.length+1);area.approvalIds.push(aid);
  run.approvals[aid]={id:aid,areaId:area.id,kind:'SCOPE',title:row.serviceName+' · '+row.quantity+' '+units[row.unit],ordinal:1,count:1,
   requiredFields:{water:false,sewer:false},decision:null,manualBinding:true,scopeRequiresNote:true};
  run.tasks.push({id:'work/'+aid,pointId:area.id,frontId:area.id+'/rough',phase:'rough',stage:'other',kind:'WORK',status:'PENDING',fact:null,
   title:row.serviceName,quantity:row.quantity,unit:units[row.unit],serviceId:row.serviceId,serviceRevision:row.serviceRevision,approvalIds:[aid],dependencies:[]});
 }
 for(const area of run.areas){
  const make=(code,title,dependencies)=>{const id='check/'+area.id+'/'+code;run.tasks.push({id,pointId:area.id,frontId:null,phase:'rough',stage:'final',kind:'CHECK',code,status:'PENDING',fact:null,title,dependencies});return id;};
  const qc=make('quality',run.template.checks.quality,run.tasks.filter(t=>t.kind==='WORK'&&t.pointId===area.id).map(t=>t.id));
  const evidence=make('evidence',run.template.checks.evidence,[qc]);
  make('finalHandover',run.template.checks.finalHandover,[evidence]);
 }
 return run;
}
