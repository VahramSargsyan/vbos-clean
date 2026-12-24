// Read-only planning bridge. The existing estimate remains the sole authority;
// no new checklist run, status changes, WorkLog or purchasing fact is created.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mm=x=>{const m=String(x).match(/^(\d{1,9})(?:\.(\d{1,3}))?$/);if(!m)throw Error('Неверное количество строки сметы.');return BigInt(m[1])*1000n+BigInt((m[2]??'').padEnd(3,'0'));};
const decimal=x=>String(x/1000n)+'.'+String(x%1000n).padStart(3,'0');
const sameQuantity=(a,b)=>mm(a)===mm(b);
const unassigned={id:'unassigned',name:'Не распределено'};
const recognized=new Map([['Вода','Вода'],['Холодная вода','Вода'],['Горячая вода','Вода'],['Канализация','Канализация'],['Отопление','Отопление'],['Установка приборов','Установка приборов'],['Штробление','Подготовка'],['Общие крепления','Общие крепления'],['Доп. материалы','Доп. материалы']]);
const systemFor=e=>recognized.get(e?.system)??'Уточнить назначение';
const safeMaterialId=x=>typeof x==='string'&&/^MAT-\d{4}-\d{4,12}$/.test(x)?x:null;
const workLabel=l=>String(l.description??'');
function unchanged(l){
 const o=l.calculation?.original;
 return o&&l.description===o.description&&String(l.unit)===String(o.unit)&&sameQuantity(l.quantity,o.quantity);
}
function detailsForBatch(batch){
 const input=batch.inputSnapshot??{};
 if(batch.mode==='COMBINED_V1'&&input.roomGrouping?.version===1)
  return (input.roomGrouping.details??[]).flatMap(room=>(room.entries??[]).map(entry=>({room:{id:room.id,name:room.name},entry})));
 if(batch.mode==='BATCH'&&input.roomAllocation?.version===1){
  const a=input.roomAllocation;
  return (a.entries??[]).map(entry=>({room:{id:a.roomId,name:a.name},entry}));
 }
 return [];
}
function matchingEntries(line,batch){
 const pieces=detailsForBatch(batch);
 const c=line.calculation;
 if(batch.mode==='COMBINED_V1'&&typeof c.quoteKey==='string'){
  const row=batch.inputSnapshot.rows?.find(r=>r.quoteKey===c.quoteKey);
  if(!row||row.kind!==line.kind||row.unit!==line.unit||!sameQuantity(row.quantity,line.quantity)||row.description!==line.description)return [];
  const found=pieces.filter(({entry})=>entry.quoteKey===c.quoteKey&&entry.kind===line.kind&&entry.unit===line.unit);
  if(found.reduce((n,p)=>n+mm(p.entry.quantity),0n)!==mm(line.quantity))return [];
  return found;
 }
 if(batch.mode==='BATCH'){
  const name=line.description,materialName=name.includes(' · ')?name.slice(name.indexOf(' · ')+3):name;
  const found=pieces.filter(({entry:e})=>e.kind===line.kind&&String(e.source).toUpperCase()===String(c.cardKey).toUpperCase()&&e.sourceAction===c.sourceAction&&e.unit===line.unit&&sameQuantity(e.quantity,line.quantity)&&e.name===(line.kind==='WORK'?name:materialName));
  return found.length===1?found:[];
 }
 return [];
}
export function projectEstimatePlan(result,{orderId=null}={}){
 const estimate=result?.estimate,lines=result?.lines;
 if(!estimate||!Array.isArray(lines)||!Number.isInteger(estimate.revision)||estimate.revision<1)throw Error('Смета ещё не сохранена.');
 if(orderId&&(estimate.status!=='accepted'||estimate.workOrderId!==orderId||estimate.acceptedRevision!==estimate.revision))
  throw Error('У заказа нет подтверждённой согласованной сметы.');
 const batches=new Map((result.calculationBatches??[]).map(b=>[b.id,b]));
 const areas=new Map(),warnings=[],lineIds=new Set();
 const add=(room,line,entry=null,index=0)=>{
  const roomId=String(room.id??'unassigned'),roomName=String(room.name??unassigned.name);
  const key=JSON.stringify([roomId,roomName]);
  let area=areas.get(key);
  if(!area){area={id:roomId,name:roomName,work:[],materials:[]};areas.set(key,area);}
  const materialId=line.kind==='MATERIAL'?safeMaterialId(entry?.materialId):null;
  const item={id:line.lineKey+':'+index,lineKey:line.lineKey,sourceAction:line.calculation?.sourceAction??null,source:entry?.source??line.calculation?.cardKey??null,
   system:systemFor(entry),name:line.kind==='WORK'?workLabel(line):entry?.name??line.description,
   quantity:decimal(mm(entry?.quantity??line.quantity)),unit:line.unit,materialId,
   serviceId:line.serviceId??null,verifiedService:line.kind==='WORK'&&line.serviceSnapshot?.source==='CLEAN'&&line.serviceSnapshot.serviceId===line.serviceId&&!!line.serviceId};
  if(line.kind==='WORK')area.work.push(item);else area.materials.push(item);
 };
 for(const line of lines){
  if(!line?.lineKey||lineIds.has(line.lineKey)||!['WORK','MATERIAL'].includes(line.kind)||mm(line.quantity)<=0n)throw Error('Некорректная строка сохранённой сметы.');
  lineIds.add(line.lineKey);
  const c=line.calculation,b=c&&batches.get(c.batchId);
  const pieces=b&&unchanged(line)?matchingEntries(line,b):[];
  if(!pieces.length){
   warnings.push({lineKey:line.lineKey,description:line.description,reason:b?'Объём, название или распределение требуют уточнения.':'Нет исходной карточки и помещения.'});
   add(unassigned,line);
  }else pieces.forEach(({room,entry},i)=>add(room,line,entry,i));
 }
 return {estimateId:estimate.id,revision:estimate.revision,orderId:orderId??estimate.workOrderId??null,
  status:estimate.status,areas:[...areas.values()],warnings,executionEnabled:false};
}
function quantities(items){
 const groups=new Map();
 for(const x of items){
  const key=JSON.stringify(x.materialId?[x.materialId,x.unit]:[x.lineKey,x.id,x.unit]);
  const row=groups.get(key)??{name:x.name,unit:x.unit,quantity:0n,materialId:x.materialId};
  row.quantity+=mm(x.quantity);groups.set(key,row);
 }
 return [...groups.values()].map(x=>({...x,quantity:decimal(x.quantity)}));
}
export function estimatePlanMarkup(plan){
 const systems=items=>[...new Set(items.map(x=>x.system))];
 const row=x=>'<div class="record"><strong>'+esc(x.name)+'</strong><span class="muted small">'+esc(x.quantity)+' '+esc(x.unit)+'</span></div>';
 return '<section class="card" data-estimate-work-plan><h3>План работ по помещениям</h3><p class="muted small">'+
 (plan.status==='accepted'?'Из согласованной сметы':'Предварительно из сохранённого черновика')+
 ' · версия '+esc(plan.revision)+'. Выполнение работ и списание материалов пока не включены.</p>'+
 plan.areas.map(a=>'<details class="card" data-plan-room="'+esc(a.id)+'"><summary><strong>'+esc(a.name)+'</strong> · '+a.work.length+' работ</summary>'+
 systems(a.work).map(system=>'<h4>'+esc(system)+'</h4>'+a.work.filter(x=>x.system===system).map(row).join('')).join('')+
 '<details><summary>Материалы · '+quantities(a.materials).length+' поз.</summary>'+quantities(a.materials).map(x=>row(x)+(x.materialId?'':'<small class="muted">ID или назначение требует проверки</small>')).join('')+'</details></details>').join('')+
 (plan.warnings.length?'<p class="error">Нужно уточнить распределение '+plan.warnings.length+' позиций; они не потеряны и показаны в «Не распределено».</p>':'')+'</section>';
}
