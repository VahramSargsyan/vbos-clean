// Room allocation is a projection over the existing Estimator, not a second
// calculation engine. Each fixture/route keeps a room identity before quoting.
import {calculatePlumbingEstimateBatch,plumbingQuoteRows,plumbingApplyQuotePrices} from './estimate-material-pricing.mjs';
import {calculateCombinedHeating,emptyHeatingProjection,hasCombinedHeating,combinedQuoteRows,applyCombinedQuotePrices} from './estimate-heating-view.mjs';
import {magistralGroups,normalizeMagistrals,MAGISTRAL_SYSTEMS} from './estimate-magistrals.mjs';
import {LEGACY_PLUMBING_REFERENCE} from './estimate-plumbing.mjs';

export const SHARED_ROOM='shared';
export const ROOM_INPUT_KEYS=['cards','config','chasing','chasingMeters','chasingPrice','extraMaterials','extraMaterialsAmount','extraMaterialsNote','magistrals','heatSelection','heatConfig'];
const copy=x=>JSON.parse(JSON.stringify(x));
const error=message=>{throw Error(message);};
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function roomInput(w){
 return Object.fromEntries(ROOM_INPUT_KEYS.filter(k=>w[k]!==undefined).map(k=>[k,copy(w[k])]));
}
export function roomName(raw){
 const name=String(raw??'').trim();
 if(!name||name.length>60||/[\u0000-\u001f]/.test(name))error('Укажи название помещения (до 60 символов).');
 return name;
}
export function roomHasWork(w){
 return Boolean(Object.keys(w.cards??{}).length||w.chasing||w.extraMaterials||w.magistrals?.length||hasCombinedHeating(w.heatSelection));
}
export function validateRooms(raw){
 if(!Array.isArray(raw)||!raw.length||raw.length>21)error('Допустимо до 20 помещений и общие магистрали.');
 const ids=new Set(),names=new Set();
 return raw.map(r=>{
  const id=String(r.id??''),name=roomName(r.name),key=name.toLocaleLowerCase('ru');
  if(!/^(shared|[a-zA-Z0-9_-]{1,80})$/.test(id)||ids.has(id)||names.has(key))error('Повторяющееся помещение.');
  if(id===SHARED_ROOM&&name!=='Общие магистрали'||id!==SHARED_ROOM&&key==='общие магистрали')error('Общие магистрали — отдельная зона.');
  ids.add(id);names.add(key);
  const input=roomInput(r.input??{});
  return {id,name,input};
 });
}

function inputFor(w,options){
 return {...options,cards:Object.entries(w.cards??{}).map(([cardKey,row])=>({cardKey,quantity:row.quantity,...w.config?.[cardKey]})),
  chasing:Boolean(w.chasing),chasingMeters:w.chasingMeters,chasingPrice:w.chasingPrice,extraMaterials:Boolean(w.extraMaterials),
  extraMaterialsAmount:w.extraMaterialsAmount,extraMaterialsNote:w.extraMaterialsNote,magistrals:[]};
}
function addHeatMaterials(groups){
 const rows=new Map();
 for(const group of groups)for(const material of group.materials??[]){
  const key=JSON.stringify([material.name,material.unit,material.materialId??null]);
  const previous=rows.get(key);
  rows.set(key,{...material,quantity:Math.round(((previous?.quantity??0)+material.quantity)*1000)/1000});
 }
 return [...rows.values()];
}
const systemLabels={WATER:'Вода',SEWER:'Канализация',FIXTURE_INSTALL:'Установка приборов',CHASING:'Штробление',EXTRA_MATERIALS:'Доп. материалы'};
function systemFromCode(code){
 if(/^(Вода(?: Ø\d+)?|WATER|WATER_SUPPLY|COLD_WATER|HOT_WATER|PLUMBING|SANITARY)$/i.test(code??''))return 'Вода';
 if(/^(Канализация(?: Ø\d+)?|SEWER|SEWERAGE|DRAINAGE)$/i.test(code??''))return 'Канализация';
 if(/^(Отопление|HEATING)$/i.test(code??''))return 'Отопление';
 return 'Узел целиком / уточнить';
}
function lineMaterialName(l){const s=String(l.description??'');const pos=s.indexOf(' · ');return pos<0?s:s.slice(pos+3);}
function fixtureMaterialSystem(l,g,catalog,materialIndex){
 const cards=catalog.find(x=>x.cardKey===g.cardKey)?.materials??[];
 const name=lineMaterialName(l);
 const matched=cards.filter(m=>m.name===name&&m.unit===l.unit&&(m.canonicalMaterialId??null)===(l.materialId??null)&&Math.round(Number(m.quantity)*g.quantity*1000)===Math.round(Number(l.quantity)*1000));
 const fromRecipe=matched.length===1?systemFromCode(matched[0].section):'Узел целиком / уточнить';
 return fromRecipe!=='Узел целиком / уточнить'?fromRecipe:systemFromCode(materialIndex.get(l.materialId)?.system_code);
}
export function calculateRoomPlan(rawRooms,options){
 const rooms=validateRooms(rawRooms);
 const {tariff,includeMaterials=true,pricebook,cardCatalog=[],materialSnapshot,heatingRecipes=[]}=options;
 const settings={tariff,includeMaterials,pricebook,cardCatalog,materialSnapshot,materialQuotePrices:options.materialQuotePrices,applyFixedReferencePrices:options.applyFixedReferencePrices===true};
 const areas=new Map(rooms.map(r=>[r.id,{id:r.id,name:r.name,groups:[],heatGroups:[]}]));
 if(!areas.has(SHARED_ROOM))areas.set(SHARED_ROOM,{id:SHARED_ROOM,name:'Общие магистрали',groups:[],heatGroups:[]});
 const groupList=[],heatGroups=[],flatMains=[],mainOrigins=[],warnings=new Set(),revisions=new Map();
 let heatProfile=null,plumbingExists=false;
 const addGroup=(g,roomId,system)=>{const room=areas.get(roomId);const group={...g,roomId,roomName:room.name,...(system?{roomSystem:system}:{})};room.groups.push(group);groupList.push(group);};
 for(const r of rooms){
  if(!roomHasWork(r.input))continue;
  const w=r.input,inp=inputFor(w,settings);
  if(inp.extraMaterials)inp.extraMaterialsNote=(r.name+(inp.extraMaterialsNote?' · '+inp.extraMaterialsNote:''));
  // Shared routes are not a duplicate room quote, including fittings.
  for(const row of normalizeMagistrals(w.magistrals)){flatMains.push(row);mainOrigins.push(r.id);}
  if(Object.keys(w.cards??{}).length||w.chasing||w.extraMaterials){
   const result=calculatePlumbingEstimateBatch(inp);plumbingExists=true;
   for(const g of result.groups)addGroup(g,r.id);
   for(const warning of result.warnings)warnings.add(warning);
  }
  const heat=calculateCombinedHeating(w.heatSelection,w.heatConfig,tariff,includeMaterials,pricebook,heatingRecipes);
  if(heat){
   if(w.heatSelection?.routes)error('Сначала перенеси старые трассы отопления в единые магистрали.');
   heatProfile=heat;for(const g of heat.groups){const group={...g,roomId:r.id};areas.get(r.id).heatGroups.push(group);heatGroups.push(group);}
   for(const revision of heat.recipeRevisions??[])revisions.set(revision.cardKey,revision);
  }
 }
 if(flatMains.length){
  plumbingExists=true;
  // Existing global pooling and rounding run exactly once. Only provenance is
  // added. Pooled fixings are shown once under the shared area.
  for(const g of magistralGroups(flatMains,materialSnapshot,includeMaterials,{provenance:true})){
   if(g.magistralIndex!==undefined){addGroup(g,mainOrigins[g.magistralIndex],MAGISTRAL_SYSTEMS[flatMains[g.magistralIndex].system]);continue;}
   for(const line of g.lines){
    const ix=line.magistralIndex,roomId=ix===null?SHARED_ROOM:mainOrigins[ix];
    if(!roomId)error('Нет исходной зоны магистрали.');
    addGroup({...g,lines:[line]},roomId,ix===null?'Общие крепления':MAGISTRAL_SYSTEMS[flatMains[ix].system]);
   }
  }
 }
 if(!plumbingExists&&!heatProfile)error('Выбери работы хотя бы в одном помещении.');
 let next=0;
 const materialIndex=new Map((materialSnapshot?.items??[]).map(x=>[x.material_id,x]));
 for(const g of groupList){
  g.lines=g.lines.map(l=>{
   const system=g.roomSystem??(l.kind==='WORK'?systemLabels[l.sourceAction]:l.sourceAction==='NODE_CARD_MATERIAL'?fixtureMaterialSystem(l,g,cardCatalog,materialIndex):systemLabels[l.sourceAction])??'Узел целиком / уточнить';
   return {...l,roomId:g.roomId,roomName:g.roomName,roomSystem:system,roomLineIndex:next++};
  });
 }
 const plumbing=plumbingExists?{tariff,groups:groupList,lines:groupList.flatMap(g=>g.lines),warnings:[...warnings],sourcePackageSha256:LEGACY_PLUMBING_REFERENCE.packageSha256,materialReferencePricing:Boolean(options.materialQuotePrices),estimateMaxLines:500,previewLineLimitExceeded:next>500}:null;
 const heat=heatProfile?{...heatProfile,groups:heatGroups,materials:includeMaterials?addHeatMaterials(heatGroups):[],recipeRevisions:[...revisions.values()],laborAMD:heatGroups.flatMap(g=>g.works).reduce((n,w)=>n+w.totalAMD,0)}:flatMains.length?emptyHeatingProjection(tariff,pricebook):null;
 return {rooms,areas:[...areas.values()].filter(a=>a.groups.length||a.heatGroups.length),plumbing,heat,magistrals:flatMains,materialSnapshot};
}
const milli=x=>BigInt(Math.round(Number(x)*1000));
const decimal=x=>String(x/1000n)+'.'+String(x%1000n).padStart(3,'0');
function money(q,price){return price===null||price===undefined||price===''?null:milli(q)*BigInt(price);}
// Existing quote prices and quote keys are authoritative. Room totals are a
// partition of the object quote, not recalculated price or purchasing facts.
export function roomQuoteDetails(plan,prices={}){
 const {plumbing,heat,materialSnapshot}=plan;
 const combined=Boolean(heat),quote=combined?applyCombinedQuotePrices(combinedQuoteRows(heat,plumbing?.lines??[],materialSnapshot??null),prices):plumbingApplyQuotePrices(plumbing,prices);
 const priceByKey=new Map(combined?[...quote.works,...quote.materials].map(x=>[x.key,x.unitPriceAMD]):[]);
 const pricedPlumbing=combined?null:quote.lines;
 const rows=[];
 let all=0n;
 for(const area of plan.areas){
  const entries=[];let labor=0n,materials=0n,missing=0;
  const record=(source,system,kind,name,unit,quantity,price,materialId=null,sourceAction=null,quoteKey=null)=>{
   const amount=money(quantity,price);if(amount===null)missing++;else if(kind==='WORK')labor+=amount;else materials+=amount;
   entries.push({source,system,kind,name,unit,quantity:String(quantity),materialId,sourceAction,quoteKey,price:price??null,totalAMD:amount===null?null:decimal(amount)});
  };
  const pl=area.groups.flatMap(g=>g.lines);
  for(const l of pl){
   let key=l.kind==='WORK'?'P:'+l.roomLineIndex:null,identity=l.materialId??null;
   if(combined&&l.kind==='MATERIAL'){
    const isolated=combinedQuoteRows(emptyHeatingProjection(plumbing?.tariff??heat.sharedTariff,null),[l],materialSnapshot??null).materials;
    if(isolated.length!==1)error('Не удалось определить материал помещения.');
    key=isolated[0].key;identity=isolated[0].materialId;
   }
   const price=combined?priceByKey.get(key):pricedPlumbing[l.roomLineIndex]?.unitPriceAMD;
   record(l.cardKey,l.roomSystem,l.kind,l.kind==='MATERIAL'?lineMaterialName(l):l.description,l.unit,l.quantity,price,identity,l.sourceAction,combined?key:null);
  }
  for(const group of area.heatGroups){
   for(const w of group.works)record(group.key,'Отопление','WORK',w.key,w.unit,w.quantity,priceByKey.get('H:'+JSON.stringify([w.key,w.unit,w.rateAMD])),null,'HEATING_'+w.key,'H:'+JSON.stringify([w.key,w.unit,w.rateAMD]));
   if(heat.materialsRequested)for(const m of group.materials){
    const isolated=combinedQuoteRows({...heat,groups:[],materials:[m]},[],materialSnapshot??null).materials;
    if(isolated.length!==1)error('Не удалось определить материал отопления.');
    record(group.key,'Отопление','MATERIAL',isolated[0].name,m.unit,m.quantity,priceByKey.get(isolated[0].key),isolated[0].materialId,'HEATING_NODE_MATERIAL',isolated[0].key);
   }
  }
  all+=labor+materials;
  rows.push({id:area.id,name:area.name,entries,laborAMD:decimal(labor),materialsAMD:decimal(materials),totalAMD:decimal(labor+materials),unpriced:missing});
 }
 const objectTotal=combined?quote.knownTotalAMD:quote.totals.knownTotalAMD;
 if(decimal(all)!==objectTotal)error('Итог помещений не совпадает с общей сметой.');
 return rows;
}
export function roomMaterialList(area){
 const items=new Map();
 for(const line of area.entries){
  if(line.kind!=='MATERIAL')continue;
  const key=JSON.stringify(line.materialId?[line.materialId,line.unit]:[line.system,line.source,line.name,line.unit]);
  const found=items.get(key)??{name:line.name,unit:line.unit,materialId:line.materialId,quantity:0n};
  found.quantity+=milli(line.quantity);items.set(key,found);
 }
 return [...items.values()].map(x=>({...x,quantity:decimal(x.quantity)}));
}
export function roomDetailsMarkup(plan,prices={}){
 if(!plan)return '';
 try{return '<section class="card" data-room-details><h3>Работы и материалы по помещениям</h3><p class="muted small">Общие крепления рассчитаны один раз на весь объект. Неопределённое назначение не угадывается.</p>'+roomQuoteDetails(plan,prices).map(a=>'<details data-room-result="'+e(a.id)+'"><summary><strong>'+e(a.name)+'</strong> · '+e(a.totalAMD)+' AMD'+(a.unpriced?' · без цены: '+a.unpriced:'')+'</summary><details><summary>Список материалов · '+roomMaterialList(a).length+' поз.</summary>'+roomMaterialList(a).map(x=>'<div class="plumbing-material-row"><span>'+e(x.name)+(x.materialId?'':' <small>· ID не подтверждён</small>')+'</span><strong>'+e(x.quantity)+' '+e(x.unit)+'</strong></div>').join('')+'</details>'+[...new Set(a.entries.map(x=>x.system))].map(system=>'<h4>'+e(system)+'</h4>'+a.entries.filter(x=>x.system===system).map(x=>'<div class="plumbing-material-row"><span>'+e(x.name)+' <small>· '+e(x.source)+'</small></span><strong>'+e(x.quantity)+' '+e(x.unit)+'</strong></div>').join('')).join('')+'</details>').join('')+'</section>';}
 catch(err){return '<p class="error" role="alert">'+e(err.message)+'</p>';}
}

// Flatten the *source* inputs for the old snapshot reader; exact per-room
// inputs remain separately available in the same immutable JSON snapshot.
export function flattenRoomHeating(rooms){
 const counts={BAXI:0,SEC:0,SECL:0,PS:0},devices={},collectors=[],routes={};
 for(const d of [20,25,32])for(const m of ['external','hidden'])routes[d+'_'+m]={meters:'0',corners90:'0',corners45:'0',beams:'0'};
 let floor=0,risers=0;
 for(const {input:w} of rooms){
  const s=w.heatSelection??{},c=w.heatConfig??{};
  for(const k of Object.keys(counts)){
   const n=Number(s.counts?.[k]??0);
   for(let i=0;i<n;i++)devices[k+'_'+(counts[k]+i)]=copy(c.devices[k+'_'+i]);
   counts[k]+=n;
  }
  floor+=Math.round(Number(s.floorMeters??0)*1000);risers+=Number(s.risers??0);
  collectors.push(...(c.collectors??[]));
 }
 return {heatingSelection:{counts,floorMeters:String(floor/1000),risers,collectors:collectors.length,routes:false},heatingConfig:{devices,routes,collectors}};
}
export function combinedRoomInputs(plan,{tariff,includeMaterials,useFixedPrices}){
 const {heatingSelection,heatingConfig}=flattenRoomHeating(plan.rooms);
 const cards=plan.rooms.flatMap(({input:w})=>Object.entries(w.cards??{}).map(([cardKey,r])=>({cardKey,quantity:r.quantity,...w.config?.[cardKey]})));
 return {heatingSelection,heatingConfig,plumbingInput:plan.plumbing?{tariff,includeMaterials,applyFixedReferencePrices:useFixedPrices===true,cards,magistrals:plan.magistrals}:null};
}
export function roomSnapshot(plan,id,prices={}){
 return {version:1,id,rooms:copy(plan.rooms),details:roomQuoteDetails(plan,prices)};
}
