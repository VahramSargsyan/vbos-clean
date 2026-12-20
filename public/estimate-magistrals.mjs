// Additive quote inputs, no separate catalogue or tariff rules.
export const MAGISTRAL_SYSTEMS=Object.freeze({SEWER:'Канализация',COLD_WATER:'Холодная вода',HOT_WATER:'Горячая вода'});
const id=/^MAT-\d{4}-\d{4,12}$/;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const code=x=>String(x??'').trim().toUpperCase();
export function magistralSystems(item){
 if(item?.status!=='active'||item.base_unit!=='м'||!id.test(item.material_id??''))return [];
 const name=String(item.name??'');
 if(code(item.product_type)!=='PIPE'&&code(item.category_code)!=='PIPE'&&!/^Труба\s/i.test(name))return [];
 const system=code(item.system_code);
 if(['SEWER','SEWERAGE','DRAINAGE'].includes(system))return ['SEWER'];
 if(['COLD_WATER','HOT_WATER'].includes(system))return [system];
 if(['WATER','WATER_SUPPLY','PLUMBING_WATER'].includes(system))return ['COLD_WATER','HOT_WATER'];
 // Existing legacy PPR pipes have sparse classification. Only explicit PPR evidence
 // (catalogue attribute/classification or canonical name) permits water selection.
 if(!system&&/канализац/i.test(name))return ['SEWER'];
 if(!system&&(item.water_pipe_reference===true||item.confirmed_ppr===true||code(item.manufacturing_material)==='PPR'||/\bPPR\b|ППР/i.test(name)))return ['COLD_WATER','HOT_WATER'];
 return [];
}
export function normalizeMagistrals(raw,{template=false}={}){
 if(raw===undefined)return [];
 if(!Array.isArray(raw)||raw.length>100)throw Error('Магистрали: максимум 100 позиций.');
 return raw.map(r=>{
  if(!r||!Object.hasOwn(MAGISTRAL_SYSTEMS,r.system)||!id.test(r.materialId??''))throw Error('Магистраль: выбери систему и трубу.');
  const length=String(r.length??'').trim().replace(',','.');
  if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(length)||Number(length)<=0||Number(length)>10000)throw Error('Длина: от 0,001 до 10 000 м.');
  const installPrice=String(r.installPrice??'0').trim();
  if(!template&&(!/^(0|[1-9]\d{0,9})$/.test(installPrice)||Number(installPrice)>1000000000))throw Error('Цена монтажа: целое число AMD от 0 до 1 000 000 000.');
  return {system:r.system,materialId:r.materialId,length:String(Number(length)),...(template?{}:{installPrice})};
 });
}
export const magistralOptions=(items,system)=>(items??[]).filter(x=>magistralSystems(x).includes(system));
// Display only: keep canonical IDs/names untouched for pricing and persisted estimates.
function magistralDiameter(name){
 const text=String(name??''),match=text.match(/[Øø⌀]\s*(\d+(?:[.,]\d+)?)/u)??text.match(/^Труба\s+(\d+(?:[.,]\d+)?)(?=\s|$)/iu);
 return match?Number(match[1].replace(',','.')):null;
}
export function magistralDisplayOptions(items,system){
 const list=magistralOptions(items,system).map(item=>({item,diameter:magistralDiameter(item.name)}));
 const counts=new Map();
 for(const {diameter} of list)if(diameter!==null)counts.set(diameter,(counts.get(diameter)??0)+1);
 return list.sort((a,b)=>(a.diameter??Infinity)-(b.diameter??Infinity)||a.item.name.localeCompare(b.item.name,'ru',{numeric:true}))
  .map(({item,diameter})=>({...item,label:diameter!==null&&counts.get(diameter)===1?
   'Труба '+(system==='SEWER'?'канализационная':'водопроводная')+' Ø'+diameter:item.name}));
}
export const unavailableMagistrals=(rows,items)=>normalizeMagistrals(rows,{template:true}).filter(r=>!magistralOptions(items,r.system).some(x=>x.material_id===r.materialId));
export const magistralWorkDescription=(system,name)=>'Монтаж магистрали · '+MAGISTRAL_SYSTEMS[system]+' · '+name;
export function magistralGroups(rows,snapshot,includeMaterials){
 const normalized=normalizeMagistrals(rows);
 if(!normalized.length)return [];
 if(snapshot?.authority!=='CLEAN'||!Array.isArray(snapshot.items))throw Error('Каталог труб не подтверждён.');
 return normalized.map((r,index)=>{
  const item=magistralOptions(snapshot.items,r.system).find(x=>x.material_id===r.materialId);
  if(!item)throw Error('Труба недоступна: '+r.materialId+'. Исключи или замени позицию.');
  const quantity=Number(r.length).toFixed(3),cardKey='SPECIAL:MAGISTRAL',name=magistralWorkDescription(r.system,item.name);
  const lines=[{kind:'WORK',description:name,quantity,unit:'м',cardKey,sourceAction:'MAGISTRAL_INSTALL',magistralIndex:index,unitPriceAMD:r.installPrice,suggestedUnitPriceAMD:r.installPrice,priceMode:'OWNER_ENTERED'}];
  if(includeMaterials){
   const p=snapshot.prices?.[r.materialId],raw=p?.unit==='м'?String(p.priceAMD??''):'';
   const price=/^(0|[1-9]\d{0,9})$/.test(raw)&&Number(raw)<=1000000000?raw:null;
   lines.push({kind:'MATERIAL',description:item.name,quantity,unit:'м',cardKey,materialId:r.materialId,sourceAction:'MAGISTRAL_MATERIAL',unitPriceAMD:price,suggestedUnitPriceAMD:price,priceMode:price===null?'MATERIAL_PRICE_NOT_VERIFIED':'MATERIAL_REFERENCE_PRICE'});
  }
  return {cardKey,displayName:name,quantity:1,materialsStatus:includeMaterials?'READY':'NOT_REQUESTED',lines};
 });
}
export function magistralsMarkup(w){
 const snapshot=w.magistralCatalog, rows=w.magistrals??[],edit=w.magistralEdit??null,r=edit===null?{system:'SEWER',materialId:'',length:'',installPrice:'0'}:rows[edit];
 const bySystem=Object.fromEntries(Object.keys(MAGISTRAL_SYSTEMS).map(system=>[system,magistralDisplayOptions(snapshot?.items,system)]));
 const options=bySystem[r.system]??[];
 const opts=options.map(x=>'<option value="'+esc(x.material_id)+'"'+(r.materialId===x.material_id?' selected':'')+'>'+esc(x.label)+'</option>').join('');
 return '<details class="plumbing-special-fields" data-magistrals'+(snapshot||rows.length?' open':'')+'><summary><strong>Магистрали</strong>'+(rows.length?' · '+rows.length+' поз.':'')+'</summary>'+
 (snapshot?'<div class="plumbing-pick-grid"><label>Система<select data-mag-system>'+Object.entries(MAGISTRAL_SYSTEMS).map(([k,label])=>'<option value="'+k+'"'+(r.system===k?' selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Диаметр / труба<select data-mag-material><option value="">Выбрать</option>'+opts+'</select></label><label>Длина, м<input data-mag-length type="text" inputmode="decimal" value="'+esc(r.length)+'"></label><label>Монтаж, AMD/м<input data-mag-price type="text" inputmode="numeric" value="'+esc(r.installPrice)+'"></label></div><div class="actions"><button type="button" data-mag-add>'+ (edit===null?'Добавить':'Сохранить позицию')+'</button>'+(edit!==null?'<button type="button" data-mag-cancel>Отмена</button>':'')+'<button type="button" data-mag-load>Обновить каталог</button></div><p class="muted small" data-mag-empty'+(options.length?' hidden':'')+'>Нет доступных труб этой системы в каталоге.</p>':'<button type="button" data-mag-load>Загрузить трубы из каталога</button>')+
 rows.map((x,i)=>'<article class="plumbing-pick"><strong>'+esc(MAGISTRAL_SYSTEMS[x.system])+' · '+esc(bySystem[x.system]?.find(y=>y.material_id===x.materialId)?.label??snapshot?.items?.find(y=>y.material_id===x.materialId)?.name??x.materialId)+'</strong><p>'+esc(x.length)+' м · '+esc(x.installPrice)+' AMD/м</p><div class="actions"><button type="button" data-mag-edit="'+i+'">Редактировать</button><button type="button" data-mag-remove="'+i+'">Удалить</button></div></article>').join('')+'<p class="error" data-mag-error role="alert" hidden></p></details>';
}
export function refreshMagistralOptions(root,snapshot){
 const system=root.querySelector('[data-mag-system]').value,select=root.querySelector('[data-mag-material]'),items=magistralDisplayOptions(snapshot?.items,system);
 select.innerHTML='<option value="">Выбрать</option>'+items.map(x=>'<option value="'+esc(x.material_id)+'">'+esc(x.label)+'</option>').join('');
 root.querySelector('[data-mag-empty]').hidden=items.length>0;
}
