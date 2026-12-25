// Standalone owner-only phone preview: estimate-backed fictional data; daily workflow prototype.
// Fictional inputs only; never call the server API or use persistent browser storage.
import {createDailyRun,evolveDaily,dailyMaterials,dailyTaskState} from './checklist-c1-daily-model.mjs';
export {dailyMaterials,dailyTaskState} from './checklist-c1-daily-model.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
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
export function createEstimatePreviewApi(){
 let state=null;const receipts=new Map();
 const envelope=()=>state?{runId,revision:state.revision,run:copy(state)}:null;
 return async function api(path,body){
  if(![previewPath,previewPath+'/generate',previewPath+'/command'].includes(path))fail('CHECKLIST_PREVIEW_SCOPE');
  if(body===undefined){if(path!==previewPath)fail('CHECKLIST_PREVIEW_SCOPE');return {result:envelope()};}
  if(!uuid(body?.key))fail('CHECKLIST_PREVIEW_SCOPE');
  const fingerprint=stable({path,body}),prior=receipts.get(body.key);
  if(prior){if(prior.fingerprint!==fingerprint)fail('C1B_REQUEST_KEY_CONFLICT');return {result:copy(prior.result)};}
  if(path===previewPath+'/generate'&&Object.keys(body).length===1)state??=createDailyRun(previewInput());
  else if(path===previewPath+'/command'&&state&&body.runId===runId&&body.event&&Object.keys(body).length===3){
   state=evolveDaily(state,{...body.event,actor,at:new Date().toISOString()});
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
