// Unified additive quote inputs. Canonical catalogue, pricebook, recipes and writer are unchanged.
import {heatingRouteGroups} from './estimate-heating-draft.mjs';
import {resolveRouteHeatingMaterial} from './estimate-heating-view.mjs';
export const MAGISTRAL_SYSTEMS=Object.freeze({SEWER:'Канализация',COLD_WATER:'Холодная вода',HOT_WATER:'Горячая вода',HEATING:'Отопление'});
export const MAGISTRAL_MOUNTS=Object.freeze({external:'Открытый',hidden:'Скрытый',suspended:'Подвесной'});
const id=/^MAT-\d{4}-\d{4,12}$/;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const code=x=>String(x??'').trim().toUpperCase();
const dimensions={SEWER:[32,40,50,110],COLD_WATER:[20,25,32,40,50],HOT_WATER:[20,25,32,40,50],HEATING:[20,25,32,40,50]};
const legacyHeatPipe={20:['MAT-2026-0005','Труба Ø20'],25:['MAT-2026-0052','Труба 25 ППР Henco с фольгой']};
const legacyHeatingIdentity=item=>Object.values(legacyHeatPipe).some(([key,name])=>item.material_id===key&&item.name===name)||item.name==='Труба 32';
export function magistralSystems(item){
 if(item?.status!=='active'||item.base_unit!=='м'||!id.test(item.material_id??''))return [];
 const name=String(item.name??'');
 if(code(item.product_type)!=='PIPE'&&code(item.category_code)!=='PIPE'&&!/^Труба\s/i.test(name))return [];
 const system=code(item.system_code);
 if(['SEWER','SEWERAGE','DRAINAGE'].includes(system))return ['SEWER'];
 if(['COLD_WATER','HOT_WATER'].includes(system))return [system];
 if(['WATER','WATER_SUPPLY','PLUMBING_WATER'].includes(system))return ['COLD_WATER','HOT_WATER'];
 if(system==='HEATING')return ['HEATING'];
 if(system)return [];
 if(/канализац/i.test(name))return ['SEWER'];
 const systems=[];
 if(item.water_pipe_reference===true||item.confirmed_ppr===true||code(item.manufacturing_material)==='PPR'||/\bPPR\b|ППР/i.test(name))systems.push('COLD_WATER','HOT_WATER');
 // Same approved legacy heating mappings as the heating recipe resolver.
 // Do not map generic water pipes to heating by diameter or name similarity.
 if(legacyHeatingIdentity(item))systems.push('HEATING');
 return systems;
}
const count=v=>{
 const s=String(v??'0').trim();
 if(!/^\d{1,5}$/.test(s)||Number(s)>10000)throw Error('Повороты и обходы: целое число от 0 до 10000.');
 return String(Number(s));
};
export const MAGISTRAL_WORK_ACTIONS=Object.freeze(['MAGISTRAL_INSTALL','MAGISTRAL_INSULATION']);
const insulationModes=['during','after'];
export function insulationRate(r,tariff='ECONOM'){
 if(!r.insulationMode)return null;
 if(r.insulationPrice!==undefined&&r.insulationPrice!=='')return r.insulationPrice;
 if(r.system==='SEWER')return '1000';
 const rates=r.insulationMode==='during'?[500,625,750]:[1000,1250,1500];
 return String(rates[['ECONOM','STANDARD_PLUS','VIP'].indexOf(tariff)]??rates[0]);
}
// Explicit owner selection of a canonical metre insulation product; no guessed dimensions.
export function insulationOptions(items){
 return (items??[]).filter(x=>x.status==='active'&&x.base_unit==='м'&&id.test(x.material_id??'')&&(/^(?:Теплоизоляция|Изоляция|Шумоизоляция)(?:\s|$)/iu.test(x.name??'')||['INSULATION','THERMAL_INSULATION','SOUND_INSULATION'].includes(code(x.product_type))));
}
// Owner-approved purchase rule: each physical sewer section is rounded independently.
const sewerStockMM=[300,500,1000,2000];
export function sewerPurchase(sections){
 if(!Array.isArray(sections)||!sections.length||sections.length>100)throw Error('Канализация: от 1 до 100 участков.');
 const counts=[0,0,0,0];let actualMM=0;
 for(const section of sections){
  const mm=routeMM(section);if(mm<=0)throw Error('Длина участка канализации должна быть больше нуля.');
  actualMM+=mm;if(actualMM>10000000)throw Error('Общая длина системы превышает 10 000 м.');
  counts[3]+=Math.floor(mm/2000);
  const rest=mm%2000;
  if(rest)counts[sewerStockMM.findIndex(n=>n>=rest)]++;
 }
 const purchaseMM=counts.reduce((sum,n,i)=>sum+n*sewerStockMM[i],0);
 return {actualMeters:String(actualMM/1000),purchaseMeters:String(purchaseMM/1000),pieces:sewerStockMM.map((mm,i)=>({meters:mm/1000,count:counts[i]})).filter(x=>x.count)};
}
export const magistralMaterialLength=r=>r.sewerSections?sewerPurchase(r.sewerSections).purchaseMeters:r.length;
const sewerPurchaseMarkup=sections=>{const p=sewerPurchase(sections);return 'Закупка: '+esc(p.purchaseMeters)+' м ('+p.pieces.map(x=>esc(x.count)+' шт. × '+esc(x.meters)+' м').join('; ')+')';};
export function sewerPurchaseSummaryMarkup(rows,snapshot){
 const selected=(rows??[]).filter(r=>r.sewerSections);
 if(!selected.length)return '';
 const groups=new Map();
 for(const r of selected){
  const p=sewerPurchase(r.sewerSections),g=groups.get(r.materialId)??{actualMM:0,purchaseMM:0,counts:[0,0,0,0]};
  g.actualMM+=routeMM(p.actualMeters);g.purchaseMM+=Math.round(Number(p.purchaseMeters)*1000);
  for(const x of p.pieces)g.counts[sewerStockMM.indexOf(x.meters*1000)]+=x.count;
  groups.set(r.materialId,g);
 }
 return '<details class="plumbing-special-fields" data-sewer-purchase open><summary><strong>Закупка канализационных магистралей</strong></summary>'+[...groups].map(([id,g])=>'<p><strong>'+esc(snapshot?.items?.find(x=>x.material_id===id)?.name??id)+'</strong> · монтаж '+esc(g.actualMM/1000)+' м; закупка '+esc(g.purchaseMM/1000)+' м ('+g.counts.map((count,i)=>count?esc(count)+' шт. × '+esc(sewerStockMM[i]/1000)+' м':'').filter(Boolean).join('; ')+')</p>').join('')+'<p class="muted small">Только участки из схемы; обрезки не перераспределяются. В смете стоимость материала по существующей цене за метр.</p></details>';
}

export function normalizeMagistrals(raw,{template=false}={}){
 if(raw===undefined)return [];
 if(!Array.isArray(raw)||raw.length>100)throw Error('Магистрали: максимум 100 позиций.');
 return raw.map(r=>{
  if(!r||!Object.hasOwn(MAGISTRAL_SYSTEMS,r.system)||!id.test(r.materialId??''))throw Error('Магистраль: выбери систему и трубу.');
  const length=String(r.length??'').trim().replace(',','.');
  if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(length)||Number(length)<=0||Number(length)>10000)throw Error('Длина: от 0,001 до 10 000 м.');
  let sewerSections;
  if(Object.hasOwn(r,'sewerSections')){
   if(r.system!=='SEWER')throw Error('Отрезки закупки допустимы только для канализации.');
   const purchase=sewerPurchase(r.sewerSections);
   if(Number(purchase.actualMeters)!==Number(length))throw Error('Сумма участков канализации не совпадает с длиной монтажа.');
   sewerSections=r.sewerSections.map(x=>String(routeMM(x)/1000));
  }
  const installPrice=String(r.installPrice??'0').trim();
  if(!template&&(!/^(0|[1-9]\d{0,9})$/.test(installPrice)||Number(installPrice)>1000000000))throw Error('Цена монтажа: целое число AMD от 0 до 1 000 000 000.');
  const extended=r.system==='HEATING'||['mount','corners90','corners45','beams'].some(k=>Object.hasOwn(r,k));
  if(extended&&!Object.hasOwn(MAGISTRAL_MOUNTS,r.mount))throw Error('Выбери открытый, скрытый или подвесной монтаж.');
  const insulation={};
  if(r.insulationMode!==undefined&&r.insulationMode!==''){
   if(!insulationModes.includes(r.insulationMode))throw Error('Выбери способ изоляции.');
   const meters=String(r.insulationLength??length).trim().replace(',','.');
   if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(meters)||Number(meters)<=0||Number(meters)>Number(length))throw Error('Длина изоляции должна быть больше нуля и не превышать длину магистрали.');
   const rate=String(r.insulationPrice??'').trim();
   if(!template&&rate!==''&&(!/^(0|[1-9]\d{0,9})$/.test(rate)||Number(rate)>1000000000||r.system==='SEWER'&&Number(rate)<1000))throw Error('Цена изоляции: целое число AMD/м; канализация от 1000.');
   const insulationMaterialId=String(r.insulationMaterialId??'');
   if(insulationMaterialId&&!id.test(insulationMaterialId))throw Error('Выбери материал изоляции.');
   Object.assign(insulation,{insulationMode:r.insulationMode,insulationLength:String(Number(meters)),...(insulationMaterialId?{insulationMaterialId}:{}),...(template?{}:{insulationPrice:rate})});
  }
  // V1 pipe-only rows retain exactly their former shape and semantics.
  return {system:r.system,materialId:r.materialId,length:String(Number(length)),...(sewerSections?{sewerSections}:{}),...(extended?{mount:r.mount,corners90:count(r.corners90),corners45:count(r.corners45),beams:count(r.beams)}:{}),...(template?{}:{installPrice}),...insulation};
 });
}
export const magistralOptions=(items,system)=>(items??[]).filter(x=>magistralSystems(x).includes(system)&&
 !(system==='HEATING'&&!code(x.system_code)&&x.name==='Труба 32'&&(items??[]).filter(y=>y.status==='active'&&y.name===x.name&&y.base_unit===x.base_unit).length!==1));
export function magistralDiameter(name){
 const text=String(name??''),match=text.match(/[Øø⌀]\s*(\d+(?:[.,]\d+)?)/u)??text.match(/^Труба\s+(\d+(?:[.,]\d+)?)(?=\s|$)/iu);
 return match?Number(match[1].replace(',','.')):null;
}
export const permittedMagistralDiameter=(item,system)=>dimensions[system]?.includes(magistralDiameter(item?.name))===true;
export function magistralDisplayOptions(items,system,{unified=false,materialId=''}={}){
 const list=magistralOptions(items,system).filter(x=>!unified||permittedMagistralDiameter(x,system)||x.material_id===materialId).map(item=>({item,diameter:magistralDiameter(item.name)}));
 const counts=new Map();
 for(const {diameter} of list)if(diameter!==null)counts.set(diameter,(counts.get(diameter)??0)+1);
 return list.sort((a,b)=>(a.diameter??Infinity)-(b.diameter??Infinity)||a.item.name.localeCompare(b.item.name,'ru',{numeric:true}))
  .map(({item,diameter})=>({...item,label:diameter!==null&&counts.get(diameter)===1?
   'Труба '+(system==='SEWER'?'канализационная':system==='HEATING'?'отопления':'водопроводная')+' Ø'+diameter:item.name}));
}
const pipeFor=(r,items)=>magistralOptions(items,r.system).find(x=>x.material_id===r.materialId&&(!r.mount||permittedMagistralDiameter(x,r.system)));
const sewerPinned={
 '50:90':['MAT-2026-0012','Угольник Ø50 90°'],
 '50:45':['MAT-2026-0013','Угольник Ø50 45°'],
 '110:90':['MAT-2026-0062','Угольник 110 110 90°'],
 '110:45':['MAT-2026-0028','Угольник Ø110 45°']
};
function sewerElbow(items,d,a){
 const known=sewerPinned[d+':'+a],name=known?.[1]??'Угольник канализационный Ø'+d+' '+a+'°';
 const hits=items.filter(x=>x.status==='active'&&id.test(x.material_id)&&x.name===name&&x.base_unit==='шт');
 if(hits.length!==1)return null;
 const x=hits[0],system=code(x.system_code);
 if(known)return x.material_id===known[0]&&(!system||['SEWER','SEWERAGE','DRAINAGE'].includes(system))?x:null;
 return system==='SEWER'&&code(x.product_type)==='ELBOW'?x:null;
}
const unavailable=name=>{throw Error('Материал магистрали недоступен: '+name+'. Исключи или замени позицию.');};
export function magistralAccessories(rows,items,{provenance=false}={}){
 const out=[],ppr=[],pprOrigins=[];
 for(const [sourceIndex,r] of rows.entries()){
  const pipe=pipeFor(r,items);if(!pipe)unavailable(r.materialId);
  if(r.insulationMaterialId){
   const item=insulationOptions(items).find(x=>x.material_id===r.insulationMaterialId);
   if(!item)unavailable('изоляция '+r.insulationMaterialId);
   out.push({item,quantity:Number(r.insulationLength),...(provenance?{sourceIndex}:{})});
  }
  if(!r.mount)continue; // historical V1 row, no new norm applied
  const d=magistralDiameter(pipe.name);
  if(r.system==='SEWER'){
   // Owner confirmed 8 × 45° per beam; explicit bends are additional.
   for(const [a,n] of [[90,Number(r.corners90)],[45,Number(r.corners45)+8*Number(r.beams)]]){
    if(!n)continue;
    const item=sewerElbow(items,d,a);if(!item)unavailable('канализация Ø'+d+' '+a+'°');
    out.push({item,quantity:n,...(provenance?{sourceIndex}:{})});
   }
  }else {ppr.push({diameter:d,mount:r.mount,meters:r.length,corners90:Number(r.corners90),corners45:Number(r.corners45),beams:Number(r.beams)});pprOrigins.push(sourceIndex);}
 }
 // One shared norm, including pooled open and hidden fixings. No second pipe
 // row here: the explicit canonical pipe is already in the magistral group.
 let routeIndex=0;
 for(const g of heatingRouteGroups(ppr,{extended:true})){
  const sourceIndex=g.key.startsWith('ROUTE:')?pprOrigins[routeIndex++]:null;
  for(const m of g.materials){
  if(m.unit==='м')continue;
  const item=resolveRouteHeatingMaterial(m,items);
  if(!item||['SEWER','SEWERAGE','DRAINAGE'].includes(code(item.system_code)))unavailable(m.name);
  out.push({item,quantity:m.quantity,...(provenance?{sourceIndex}:{})});
  }
 }
 return out;
}
export function unavailableMagistrals(rows,items){
 return normalizeMagistrals(rows,{template:true}).filter(r=>{
  try{magistralAccessories([r],items??[]);return false;}catch{return true;}
 });
}
// Legacy heating routes are adapted only when applying an existing template.
// Keep every old route, including unavailable IDs, for the existing explicit
// exclusion confirmation; the persisted source template is never changed.
export function adaptLegacyHeatingRoutes(configuration,items){
 const routes=configuration.heatConfig?.routes??{},converted=[],missing=[];
 for(const [key,r] of Object.entries(routes)){
  if(!Object.values(r).some(v=>Number(v)>0))continue;
  const [d,mount]=key.split('_'),binding=resolveRouteHeatingMaterial({name:'Труба '+d,unit:'м'},items);
  const row={system:'HEATING',materialId:binding?.material_id??legacyHeatPipe[d]?.[0]??'MAT-2026-0084',length:r.meters,mount,corners90:r.corners90,corners45:r.corners45,beams:r.beams};
  if(!binding||!magistralSystems(binding).includes('HEATING')||Number(r.meters)<=0)missing.push(row);
  else converted.push(row);
 }
 const cleanRoutes=Object.fromEntries(Object.keys(routes).map(k=>[k,{meters:'0',corners90:'0',corners45:'0',beams:'0'}]));
 return {configuration:{...configuration,magistrals:[...(configuration.magistrals??[]),...converted],heatSelection:{...configuration.heatSelection,routes:false},heatConfig:{...configuration.heatConfig,routes:cleanRoutes}},missing};
}
export const magistralWorkDescription=(system,name,mount)=>'Монтаж магистрали · '+MAGISTRAL_SYSTEMS[system]+' · '+name+(mount==='suspended'?' · подвесной':'');
export const insulationWorkDescription=(r,name)=>'Изоляция магистрали · '+MAGISTRAL_SYSTEMS[r.system]+' · '+name+(r.system==='SEWER'?'':r.insulationMode==='during'?' · при монтаже':' · после монтажа');
function materialLine(item,quantity,snapshot){
 const p=snapshot.prices?.[item.material_id],raw=p?.unit===item.base_unit?String(p.priceAMD??''):'';
 const price=/^(0|[1-9]\d{0,9})$/.test(raw)&&Number(raw)<=1000000000?raw:null;
 return {kind:'MATERIAL',description:item.name,quantity:Number(quantity).toFixed(3),unit:item.base_unit,cardKey:'SPECIAL:MAGISTRAL',materialId:item.material_id,sourceAction:'MAGISTRAL_MATERIAL',unitPriceAMD:price,suggestedUnitPriceAMD:price,priceMode:price===null?'MATERIAL_PRICE_NOT_VERIFIED':'MATERIAL_REFERENCE_PRICE'};
}
export function magistralGroups(rows,snapshot,includeMaterials,{provenance=false,tariff='ECONOM'}={}){
 const normalized=normalizeMagistrals(rows);
 if(!normalized.length)return [];
 if(snapshot?.authority!=='CLEAN'||!Array.isArray(snapshot.items))throw Error('Каталог труб не подтверждён.');
 const groups=normalized.map((r,index)=>{
  const item=pipeFor(r,snapshot.items);
  if(!item)unavailable(r.materialId);
  const quantity=Number(r.length).toFixed(3),cardKey='SPECIAL:MAGISTRAL',name=magistralWorkDescription(r.system,item.name,r.mount);
  const lines=[{kind:'WORK',description:name,quantity,unit:'м',cardKey,sourceAction:'MAGISTRAL_INSTALL',magistralIndex:index,unitPriceAMD:r.installPrice,suggestedUnitPriceAMD:r.installPrice,priceMode:'OWNER_ENTERED'}];
  if(r.insulationMode){
   const rate=insulationRate(r,tariff);
   lines.push({kind:'WORK',description:insulationWorkDescription(r,item.name),quantity:Number(r.insulationLength).toFixed(3),unit:'м',cardKey,sourceAction:'MAGISTRAL_INSULATION',magistralIndex:index,unitPriceAMD:rate,suggestedUnitPriceAMD:rate,priceMode:'OWNER_ENTERED'});
  }
  if(includeMaterials)lines.push(materialLine(item,magistralMaterialLength(r),snapshot));
  return {cardKey,displayName:name,quantity:1,...(provenance?{magistralIndex:index}:{}),materialsStatus:includeMaterials?'READY':'NOT_REQUESTED',lines};
 });
 if(includeMaterials){
  const extra=magistralAccessories(normalized,snapshot.items,{provenance}).map(x=>({...materialLine(x.item,x.quantity,snapshot),...(provenance?{magistralIndex:x.sourceIndex}: {})}));
  if(extra.length)groups.push({cardKey:'SPECIAL:MAGISTRAL',displayName:'Магистрали · фитинги и крепления',quantity:1,materialsStatus:'READY',lines:extra});
 }
 return groups;
}
export function magistralsMarkup(w,{roomAssignment=null}={}){
 const snapshot=w.magistralCatalog, rows=w.magistrals??[],edit=w.magistralEdit??null,base=edit===null?{system:'SEWER',materialId:'',mount:'external',length:'',corners90:'0',corners45:'0',beams:'0',installPrice:'0'}:rows[edit],r=w.routeTransferPending?{...base,system:w.routeTransferPending.system,length:w.routeTransferPending.length,sewerSections:w.routeTransferPending.sewerSections}:base;
 const bySystem=Object.fromEntries(Object.keys(MAGISTRAL_SYSTEMS).map(system=>[system,magistralDisplayOptions(snapshot?.items,system,{unified:true,materialId:r.materialId})]));
 const options=bySystem[r.system]??[];
 const opts=options.map(x=>'<option value="'+esc(x.material_id)+'"'+(r.materialId===x.material_id?' selected':'')+'>'+esc(x.label)+'</option>').join('');
 const insOptions=insulationOptions(snapshot?.items).map(x=>'<option value="'+esc(x.material_id)+'"'+(r.insulationMaterialId===x.material_id?' selected':'')+'>'+esc(x.name)+'</option>').join('');
 const field=(attr,label,value,mode='numeric')=>'<label>'+label+'<input data-mag-'+attr+' type="text" inputmode="'+mode+'" value="'+esc(value)+'"'+(attr==='length'&&r.sewerSections?' readonly':'')+'></label>';
 return '<details class="plumbing-special-fields" data-magistrals'+(snapshot||rows.length?' open':'')+'><summary><strong>Магистрали</strong>'+(rows.length?' · '+rows.length+' поз.':'')+'</summary>'+
 (snapshot?'<div class="plumbing-pick-grid"><label>Система<select data-mag-system'+(w.routeTransferPending||r.sewerSections?' disabled':'')+'>'+Object.entries(MAGISTRAL_SYSTEMS).map(([k,label])=>'<option value="'+k+'"'+(r.system===k?' selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Диаметр / труба<select data-mag-material><option value="">Выбрать</option>'+opts+'</select></label><label>Тип монтажа<select data-mag-mount>'+Object.entries(MAGISTRAL_MOUNTS).map(([key,label])=>'<option value="'+key+'"'+((r.mount??'external')===key?' selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
 field('length','Фактическая длина, м',r.length,'decimal')+(r.sewerSections?'<p class="muted small">'+sewerPurchaseMarkup(r.sewerSections)+'. Длины меняются в схеме расстояний.</p>':'')+field('90','Повороты 90°',r.corners90??'0')+field('45','Повороты 45°',r.corners45??'0')+field('beams','Обходы балок',r.beams??'0')+field('price','Монтаж, AMD/м',r.installPrice??'0')+'</div><label class="plumbing-choice"><input type="checkbox" data-mag-insulate'+(r.insulationMode?' checked':'')+'> Изоляция</label><div data-mag-insulation-fields'+(r.insulationMode?'':' hidden')+'><div class="plumbing-pick-grid"><label>Способ изоляции<select data-mag-ins-mode><option value="during"'+(r.insulationMode==='during'?' selected':'')+'>При монтаже</option><option value="after"'+(r.insulationMode!=='during'?' selected':'')+'>После монтажа</option></select></label>'+field('ins-length','Длина изоляции, м (пусто — вся магистраль)',r.insulationLength??'','decimal')+field('ins-price','Изоляция, AMD/м (пусто — по тарифу)',r.insulationPrice??'')+'<label>Материал изоляции<select data-mag-ins-material><option value="">Добавить отдельно / материал не выбран</option>'+insOptions+'</select></label></div><p class="muted small">Вода и отопление: при монтаже 500/625/750, после 1000/1250/1500 AMD/м по тарифу. Канализация — от 1000 AMD/м. Материал учитывается отдельно, проверь размер.</p></div><p class="muted small">Указывай только дополнительную длину труб без рецептов приборов и коллекторов. Повороты обхода повторно не вводи. Крепления канализации и подвесного монтажа автоматически не рассчитываются: добавь их отдельно.</p><div class="actions"><button type="button" data-mag-add>'+ (edit===null?'Добавить':'Сохранить позицию')+'</button>'+(edit!==null||w.routeTransferPending?'<button type="button" data-mag-cancel>Отмена</button>':'')+'<button type="button" data-mag-load>Обновить каталог</button></div><p class="muted small" data-mag-empty'+(options.length?' hidden':'')+'>Нет доступных труб этой системы в каталоге.</p>':'<button type="button" data-mag-load>Загрузить трубы из каталога</button>')+
 rows.map((x,i)=>'<article class="plumbing-pick"><strong>'+esc(MAGISTRAL_SYSTEMS[x.system])+' · '+esc(bySystem[x.system]?.find(y=>y.material_id===x.materialId)?.label??snapshot?.items?.find(y=>y.material_id===x.materialId)?.name??x.materialId)+'</strong><p>'+esc(x.length)+' м · '+esc(x.installPrice??'0')+' AMD/м'+(x.mount?' · '+esc(MAGISTRAL_MOUNTS[x.mount].toLowerCase())+' · 90°: '+esc(x.corners90)+' · 45°: '+esc(x.corners45)+' · балки: '+esc(x.beams):' · прежняя комплектация')+(x.insulationMode?' · изоляция '+esc(x.insulationLength)+' м × '+esc(insulationRate(x,w.tariff))+' AMD/м'+(!x.insulationMaterialId?' (материал отдельно)':''):'')+'</p>'+(x.sewerSections?'<p class="muted small">'+sewerPurchaseMarkup(x.sewerSections)+'</p>':'')+(roomAssignment?roomAssignment(i):'')+'<div class="actions"><button type="button" data-mag-edit="'+i+'">Редактировать</button><button type="button" data-mag-remove="'+i+'">Удалить</button></div></article>').join('')+'<p class="error" data-mag-error role="alert" hidden></p></details>';
}
export function refreshMagistralOptions(root,snapshot){
 const system=root.querySelector('[data-mag-system]').value,select=root.querySelector('[data-mag-material]'),items=magistralDisplayOptions(snapshot?.items,system,{unified:true});
 select.innerHTML='<option value="">Выбрать</option>'+items.map(x=>'<option value="'+esc(x.material_id)+'">'+esc(x.label)+'</option>').join('');
 root.querySelector('[data-mag-empty]').hidden=items.length>0;
}

// A route sketch is an optional input helper, not a second estimator. Only
// confirmed canonical magistral rows reach the existing calculation/writer.
export const PLUMBING_ROUTE_SYSTEMS=Object.freeze(['COLD_WATER','HOT_WATER','SEWER']);
const ROUTE_START='@start';
const routeKey=(from,to)=>JSON.stringify([from,to]);
export function routeFixtures(cards,catalog){
 const fixtures=[];
 for(const [cardKey,row] of Object.entries(cards??{})){
  const item=catalog.find(x=>x.cardKey===cardKey),n=Number(row.quantity);
  if(!item||!Number.isInteger(n)||n<1||n>100||fixtures.length+n>100)return [];
  for(let i=0;i<n;i++)fixtures.push({id:JSON.stringify([cardKey,i]),name:item.displayName+(n>1?' №'+(i+1):'')});
 }
 return fixtures;
}
export function reconcileRoute(fixtures,previous={}){
 const ids=new Set(fixtures.map(f=>f.id));
 const retained=[...(previous.order??[])].filter((id,i,a)=>ids.has(id)&&a.indexOf(id)===i);
 const order=[...retained,...fixtures.map(f=>f.id).filter(id=>!retained.includes(id))];
 const edges=order.map((to,i)=>{const from=order[i-1]??ROUTE_START,key=routeKey(from,to),old=previous.edges?.find(x=>x.key===key);return {key,from,to,length:old?.length??'',systems:Object.fromEntries(PLUMBING_ROUTE_SYSTEMS.map(s=>[s,{on:old?.systems?.[s]?.on===true,length:old?.systems?.[s]?.length??''}]))};});
 return {order,edges};
}
export function moveRoute(fixtures,route,id,delta){
 if(![-1,1].includes(delta))throw Error('Недопустимая перестановка.');
 const order=[...route.order],i=order.indexOf(id),j=i+delta;
 if(i<0||j<0||j>=order.length)return reconcileRoute(fixtures,route);
 [order[i],order[j]]=[order[j],order[i]];
 return reconcileRoute(fixtures,{...route,order});
}
const routeMM=value=>{
 const s=String(value??'').trim().replace(',','.');
 if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(s)||Number(s)<0||Number(s)>10000)throw Error('Введи длину от 0 до 10 000 м (до трёх знаков после запятой).');
 return Math.round(Number(s)*1000);
};
export function routeLengths(route){
 const totals=Object.fromEntries(PLUMBING_ROUTE_SYSTEMS.map(s=>[s,0]));
 for(const edge of route.edges){
  // Empty and unselected sections are not an accidental estimate.
  const active=PLUMBING_ROUTE_SYSTEMS.filter(s=>edge.systems[s].on);
  if(!active.length){if(String(edge.length).trim()!==''&&routeMM(edge.length)>0)throw Error('Выбери хотя бы одну систему для участка с длиной.');continue;}
  for(const system of active){const v=String(edge.systems[system].length??'').trim();totals[system]+=routeMM(v===''?edge.length:v);if(totals[system]>10000000)throw Error('Общая длина системы превышает 10 000 м.');}
 }
 return Object.fromEntries(PLUMBING_ROUTE_SYSTEMS.map(s=>[s,String(totals[s]/1000)]));
}
export function routeSewerSections(route){
 routeLengths(route);
 return route.edges.filter(e=>e.systems.SEWER.on).map(e=>String(routeMM(String(e.systems.SEWER.length??'').trim()||e.length)/1000)).filter(x=>Number(x)>0);
}
export function routeTransferTarget(rows,system,length,route=null){
 if(!PLUMBING_ROUTE_SYSTEMS.includes(system)||routeMM(length)<=0)throw Error('Нет положительной длины этой системы.');
 const matches=rows.map((r,i)=>r.system===system?i:-1).filter(i=>i>=0);
 if(matches.length>1)throw Error('Есть несколько магистралей этой системы. Раздели длину между ними вручную: '+length+' м.');
 const sections=system==='SEWER'&&route?routeSewerSections(route):null;
 if(sections&&sewerPurchase(sections).actualMeters!==String(routeMM(length)/1000))throw Error('Длины участков изменились.');
 return {edit:matches[0]??null,system,length:String(routeMM(length)/1000),...(sections?{sewerSections:sections}:{})};
}
export function captureRoute(root,route){
 const edges=route.edges.map((edge,i)=>{const node=root.querySelector('[data-route-edge="'+i+'"]');if(!node)throw Error('Схема изменилась.');return {...edge,length:node.querySelector('[data-route-length]').value,systems:Object.fromEntries(PLUMBING_ROUTE_SYSTEMS.map(s=>[s,{on:node.querySelector('[data-route-system="'+s+'"]').checked,length:node.querySelector('[data-route-override="'+s+'"]').value}]))};});
 return {...route,edges};
}
export function routeTotalsMarkup(route){
 try {const totals=routeLengths(route);return '<div class="actions">'+PLUMBING_ROUTE_SYSTEMS.map(s=>'<div><strong>'+esc(MAGISTRAL_SYSTEMS[s])+': '+esc(totals[s])+' м</strong> '+(s==='SEWER'&&Number(totals[s])>0?'<p class="muted small">'+sewerPurchaseMarkup(routeSewerSections(route))+'</p>':'')+(Number(totals[s])>0?'<button type="button" data-route-transfer="'+s+'">В магистрали</button>':'')+'</div>').join('')+'</div>';}
 catch(error){return '<p class="error" role="alert">'+esc(error.message)+'</p>';}
}
export function plumbingRouteMarkup(w,catalog,{open=false}={}){
 const fixtures=routeFixtures(w.cards,catalog);
 if(!fixtures.length)return '';
 const route=reconcileRoute(fixtures,w.routeSketch);w.routeSketch=route;
 const names=new Map(fixtures.map(f=>[f.id,f.name]));names.set(ROUTE_START,'Стояк / начало');
 return '<details class="plumbing-special-fields" data-plumbing-route'+(open?' open':'')+'><summary><strong>Магистрали по расстояниям между приборами</strong></summary><p class="muted small">Расстояние от стояка до первого прибора и между приборами. Включи только реально проходящие системы. Поправка — фактическая длина отдельной трубы вместо общей. Укажи только дополнительную магистраль, без труб из рецептов приборов. После переноса выбери трубу и сохрани позицию. При перестановке заполни изменившиеся участки заново.</p>'+route.edges.map((edge,i)=>'<article class="plumbing-pick route-segment" data-route-edge="'+i+'"><div class="route-fixture-head"><strong>'+esc(names.get(edge.to))+'</strong><button type="button" data-route-move="'+i+'" data-route-delta="-1"'+(i===0?' disabled':'')+' aria-label="Выше">↑</button><button type="button" data-route-move="'+i+'" data-route-delta="1"'+(i===route.order.length-1?' disabled':'')+' aria-label="Ниже">↓</button></div><p class="muted small">От: '+esc(names.get(edge.from))+'</p><label>Общая длина, м<input data-route-length type="text" inputmode="decimal" value="'+esc(edge.length)+'" placeholder="0,0"></label><div class="route-system-choices">'+PLUMBING_ROUTE_SYSTEMS.map(s=>'<label class="plumbing-choice"><input type="checkbox" data-route-system="'+s+'"'+(edge.systems[s].on?' checked':'')+'> '+esc(({COLD_WATER:'ХВС',HOT_WATER:'ГВС',SEWER:'Канализация'})[s])+'</label>').join('')+'</div><details'+(PLUMBING_ROUTE_SYSTEMS.some(s=>String(edge.systems[s].length).trim()!=='')?' open':'')+'><summary>Поправки по системам</summary>'+PLUMBING_ROUTE_SYSTEMS.map(s=>'<label>'+esc(MAGISTRAL_SYSTEMS[s])+' · длина трубы, м<input data-route-override="'+s+'" type="text" inputmode="decimal" value="'+esc(edge.systems[s].length)+'" placeholder="Как общая длина"></label>').join('')+'</details></article>').join('')+'<button type="button" data-route-total>Посчитать длины</button><div data-route-result>'+routeTotalsMarkup(route)+'</div><p class="error" data-route-error role="alert" hidden></p><p class="muted small">В сохранённую смету входят подтверждённые магистрали. Схема — черновик ввода, не чертёж.</p></details>';
}
