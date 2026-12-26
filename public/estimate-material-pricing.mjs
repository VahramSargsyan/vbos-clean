import {plumbingGroupedQuoteEditorMarkup,plumbingGroupedClientEstimateCsv} from './estimate-heating-view.mjs';
import {magistralGroups,normalizeMagistrals} from './estimate-magistrals.mjs';
import {LEGACY_PLUMBING_REFERENCE} from './estimate-plumbing.mjs';
export * from './estimate-magistrals.mjs';
// Non-mutating pricing projection over frozen Estimator norms. Reference prices are not procurement facts.
import {calculatePlumbingEstimateBatch as baseBatch,summarizePlumbingEstimateBatch as baseSummary,plumbingQuoteRows as baseRows,plumbingApplyQuotePrices as baseApply} from './estimate-plumbing.mjs';
export * from './estimate-plumbing.mjs';
export {emptyHeatingProjection,combinedHeatingSelectionMarkup,readCombinedHeatingSelection,hasCombinedHeating,combinedSelectionCount,combinedHeatingConfigMarkup,readCombinedHeatingConfig,calculateCombinedHeating,combinedHeatingResultMarkup,loadCombinedMaterialSnapshot,consolidateCombinedMaterials,combinedQuoteRows,applyCombinedQuotePrices,readCombinedQuotePrices,combinedQuoteEditorMarkup,combinedClientEstimateCsv} from './estimate-heating-view.mjs';
const fail=code=>{throw Error('ESTIMATOR_CRM17_'+code);};
// The frozen legacy adapter is also a byte-pinned recipe source. Reuse it in
// bounded chunks rather than editing that source or reimplementing its norms.
const LEGACY_BATCH_CARDS=12;
export const MAX_PLUMBING_BATCH_CARDS=100; // existing BATCH cardRevisions array bound
function expandedPlumbingBatch(input){
 const cards=Array.isArray(input.cards)?input.cards:[];
 if(cards.length>MAX_PLUMBING_BATCH_CARDS)fail('BATCH_TOO_MANY_CARDS');
 if(cards.length<=LEGACY_BATCH_CARDS)return baseBatch(input);
 const keys=new Set(),chunks=[];
 for(const row of cards){
  const key=String(row?.cardKey||'').trim().toUpperCase();
  if(keys.has(key))fail('BATCH_DUPLICATE_CARD');keys.add(key);
 }
 for(let start=0;start<cards.length;start+=LEGACY_BATCH_CARDS){
  const last=start+LEGACY_BATCH_CARDS>=cards.length;
  chunks.push(baseBatch({...input,cards:cards.slice(start,start+LEGACY_BATCH_CARDS),chasing:last&&input.chasing,extraMaterials:last&&input.extraMaterials}));
 }
 return {...chunks[0],cards:cards.length,groups:chunks.flatMap(x=>x.groups),lines:chunks.flatMap(x=>x.lines),warnings:[...new Set(chunks.flatMap(x=>x.warnings))]};
}
export function calculatePlumbingEstimateBatch(input={}){
 const mains=normalizeMagistrals(input.magistrals);
 const only=mains.length&&!input.cards?.length&&!input.chasing&&!input.extraMaterials;
 const source=only?{tariff:input.tariff,groups:[],lines:[],warnings:[],sourcePackageSha256:LEGACY_PLUMBING_REFERENCE.packageSha256}:expandedPlumbingBatch(input);
 const previewLineLimitExceeded=source.lines.length>500;
 const result={...source,previewLineLimitExceeded,estimateMaxLines:500,warnings:[
  ...source.warnings.filter(x=>x!=='Предпросмотр рассчитан, но для переноса в черновик нужно сократить количество строк до 50.'),
  ...(previewLineLimitExceeded?['Предпросмотр рассчитан, но для переноса в черновик нужно сократить количество строк до 500.']:[])
 ]};
 if(!input.materialQuotePrices||typeof input.materialQuotePrices!=='object'){if(mains.length)fail('MAGISTRAL_CATALOG_REQUIRED');return result;}
 const owners=new Map((input.cardCatalog||[]).filter(x=>x.status==='active').map(x=>[String(x.cardKey).toUpperCase(),x]));
 const groups=result.groups.map(group=>({...group,lines:group.lines.map(line=>{
  if(line.kind!=='MATERIAL'||line.sourceAction!=='NODE_CARD_MATERIAL')return line;
  const candidates=(owners.get(group.cardKey)?.materials||[]).filter(m=>m.name===quoteMaterialName(line)&&m.unit===line.unit&&Math.round(Number(m.quantity)*group.quantity*1000)===Math.round(Number(line.quantity)*1000));
  if(candidates.length!==1||!candidates[0].canonicalMaterialId)return line;
  const materialId=candidates[0].canonicalMaterialId;
  const p=Object.hasOwn(input.materialQuotePrices,materialId)?input.materialQuotePrices[materialId]:null;
  if(!p||p.unit!==line.unit||quoteMoney(p.priceAMD)===null)return {...line,materialId};
  const unitPriceAMD=quoteMoney(p.priceAMD);
  return {...line,materialId,unitPriceAMD,suggestedUnitPriceAMD:unitPriceAMD,priceMode:'MATERIAL_REFERENCE_PRICE',note:'Справочная цена материала для этого расчёта.'};
 })}));
 groups.push(...magistralGroups(mains,input.materialSnapshot,input.includeMaterials!==false,{tariff:input.tariff}));
 return {...result,groups,lines:groups.flatMap(g=>g.lines),materialReferencePricing:true,warnings:result.warnings.map(x=>x==='Объёмы трасс между приборами и текущие цены материалов не определяются автоматически.'?'Объёмы трасс между приборами не рассчитаны; отсутствующие или дробные справочные цены нужно проверить вручную.':x)};
}
export function summarizePlumbingEstimateBatch(result){
 if(!result?.materialReferencePricing)return baseSummary(result);
 if(!result||!Array.isArray(result.groups)||!Array.isArray(result.lines))
  fail('SUMMARY_RESULT_INVALID');
 const byMaterial=new Map();
 const groups=[];
 let laborReferenceAMD=0,extraMaterialsAMD=0,workWithoutReference=0,fromWorkCount=0,materialKnown=0n,materialMissing=0;
 for(const group of result.groups){
  let cardReferenceAMD=0,cardMaterialsAMD=0,cardMissing=0,cardFrom=0,cardWork=0,cardMaterialKnown=0n;
  for(const line of group.lines||[]){
   const quantity=Number(line.quantity);
   if(!Number.isFinite(quantity)||quantity<=0)fail('SUMMARY_QUANTITY_INVALID');
   if(line.kind==='WORK'){
    cardWork++;
    const price=line.suggestedUnitPriceAMD;
    if(price===null||price===undefined||String(price).trim()===''){
     workWithoutReference++;
     cardMissing++;
    }else{
     const amount=Number(price);
     if(!Number.isSafeInteger(amount)||amount<0)fail('SUMMARY_PRICE_INVALID');
     const subtotal=Math.round(amount*quantity);
     if(!Number.isSafeInteger(subtotal))fail('SUMMARY_TOTAL_INVALID');
     cardReferenceAMD+=subtotal;
     laborReferenceAMD+=subtotal;
     if(line.priceMode==='FROM'){fromWorkCount++;cardFrom++;}
    }
   }else if(line.kind==='MATERIAL'){
    const current=quoteMoney(line.unitPriceAMD);if(current===null)materialMissing++;else{const subtotal=quoteQuantityMilli(line.quantity)*BigInt(current);materialKnown+=subtotal;cardMaterialKnown+=subtotal;}
    if(line.sourceAction==='EXTRA_MATERIALS'){
     const amount=quoteMoney(line.unitPriceAMD);
     if(amount===null)fail('EXTRA_MATERIAL_PRICE_REQUIRED');
     cardMaterialsAMD+=Number(amount)*quantity;
     extraMaterialsAMD+=Number(amount)*quantity;
    }else{
     const plainName=String(line.description||'').replace(/^.*? · /,'');
     const key=quoteMaterialKey(line);
     const existing=byMaterial.get(key);
     if(existing)existing.quantity=Math.round((existing.quantity+quantity)*1000)/1000;
     else byMaterial.set(key,{name:plainName,unit:line.unit,quantity:Math.round(quantity*1000)/1000,...(result.materialReferencePricing?{unitPriceAMD:line.unitPriceAMD||null}:{})});
    }
   }
  }
  groups.push({cardKey:group.cardKey,name:group.displayName,quantity:group.quantity,
   workLines:cardWork,referenceWorkAMD:cardReferenceAMD,referenceMaterialsAMD:cardMaterialsAMD,
   unpricedWorkLines:cardMissing,fromWorkLines:cardFrom,referenceCombinedAMD:quoteScaled(BigInt(cardReferenceAMD)*1000n+cardMaterialKnown),
   materialsStatus:group.materialsStatus});
 }
 return {
  currency:'AMD',
  laborReferenceAMD,
  extraMaterialsAMD,
  referenceTotalAMD:laborReferenceAMD+extraMaterialsAMD,materialsKnownAMD:quoteScaled(materialKnown),materialMissing,referenceTotalWithMaterialsAMD:quoteScaled(BigInt(laborReferenceAMD)*1000n+materialKnown),
  unpricedWorkLines:workWithoutReference,
  fromWorkLines:fromWorkCount,
  hasCurrentVerifiedPricing:false,
  materialPositions:byMaterial.size,
  materials:[...byMaterial.values()],
  groups
 };
}


function quoteMaterialName(line){
 const raw=String(line.description||'');
 const marker=raw.indexOf(' · ');
 return marker<0?raw:raw.slice(marker+3);
}
function quoteMaterialKey(line){return 'M:'+(line.materialId?'ID:'+line.materialId:quoteMaterialName(line))+'|'+line.unit;}
const quoteQuantityMilli=value=>{
 const s=String(value??'').trim();
 if(!/^\d{1,6}(?:\.\d{1,3})?$/.test(s))fail('QUOTE_QUANTITY_INVALID');
 const [whole,frac='']=s.split('.');
 const n=BigInt(whole)*1000n+BigInt(frac.padEnd(3,'0')||'0');
 if(n<=0n||n>100000000n)fail('QUOTE_QUANTITY_INVALID');
 return n;
};
function quoteMoney(value){
 if(value===null||value===undefined)return null;
 const s=String(value).trim();
 if(s==='')return null;
 if(!/^(0|[1-9]\d{0,9})$/.test(s)||BigInt(s)>1000000000n)
  fail('QUOTE_OWNER_PRICE_INVALID');
 return s;
}
function quoteScaled(n){
 const whole=n/1000n,frac=(n%1000n).toString().padStart(3,'0');
 return whole.toString()+'.'+frac;
}
export function plumbingQuoteRows(result){
 if(!result?.materialReferencePricing)return baseRows(result);
 if(!result||!Array.isArray(result.lines))fail('QUOTE_RESULT_INVALID');
 const work=[],materials=new Map();
 result.lines.forEach((line,index)=>{
  const qty=quoteQuantityMilli(line.quantity);
  if(line.kind==='WORK'){
   work.push({key:'W:'+index,index,name:String(line.description||''),...(line.roomName?{roomName:line.roomName}:{}),
    unit:String(line.unit||''),quantity:quoteScaled(qty),
    referenceUnitPriceAMD:line.suggestedUnitPriceAMD??null,
    currentUnitPriceAMD:line.unitPriceAMD??'',priceMode:line.priceMode});
  }else if(line.kind==='MATERIAL'){
   const name=quoteMaterialName(line),unit=String(line.unit||'');
   const key=quoteMaterialKey(line);
   const prev=materials.get(key);
   if(prev)prev.quantityMilli+=qty;
   else materials.set(key,{key,name,unit,quantityMilli:qty,
    currentUnitPriceAMD:line.unitPriceAMD??''});
  }else fail('QUOTE_LINE_KIND_INVALID');
 });
 return {works:work,materials:[...materials.values()].map(x=>({
  key:x.key,name:x.name,unit:x.unit,quantity:quoteScaled(x.quantityMilli),
  currentUnitPriceAMD:x.currentUnitPriceAMD
 }))};
}
// Presentation adapter only. Keep actual plumbingQuoteRows key selection, price
// capture and write path; legacy name/unit rows are not converted to combined rows.
export function plumbingResultEditorMarkup(result,prices={},options={}){
 const materialKey=result.materialReferencePricing?quoteMaterialKey:l=>'M:'+quoteMaterialName(l)+'|'+l.unit;
 return plumbingGroupedQuoteEditorMarkup(result,plumbingQuoteRows(result),prices,materialKey,options);
}
export function plumbingClientEstimateCsv(result,prices,options={}){
 const materialKey=result.materialReferencePricing?quoteMaterialKey:l=>'M:'+quoteMaterialName(l)+'|'+l.unit;
 return plumbingGroupedClientEstimateCsv(result,plumbingQuoteRows(result),plumbingApplyQuotePrices(result,prices),materialKey,options);
}
export function plumbingApplyQuotePrices(result,rawPrices={}){
 if(!result?.materialReferencePricing)return baseApply(result,rawPrices);
 if(!rawPrices||typeof rawPrices!=='object'||Array.isArray(rawPrices))fail('QUOTE_PRICES_INVALID');
 const rows=plumbingQuoteRows(result);
 const validKeys=new Set([...rows.works,...rows.materials].map(x=>x.key));
 for(const key of Object.keys(rawPrices)){
  if(!validKeys.has(key))fail('QUOTE_UNEXPECTED_PRICE_KEY');
 }
 let labor=0n,material=0n,missing=0,pricedCount=0;
 const groupWorks=Array.from(result.groups||[],()=>0n);
 const groupMaterials=Array.from(result.groups||[],()=>0n);
 const groupMissing=Array.from(result.groups||[],()=>0);
 let index=0;
 const pricedGroups=(result.groups||[]).map((group,g)=>{
  const lines=(group.lines||[]).map(line=>{
   const key=line.kind==='WORK'?'W:'+index:quoteMaterialKey(line);
   const given=Object.hasOwn(rawPrices,key)?quoteMoney(rawPrices[key]):
    quoteMoney(line.unitPriceAMD);
   const priced={...line,unitPriceAMD:given===null?'':given,...(line.priceMode==='MATERIAL_REFERENCE_PRICE'&&given!==line.unitPriceAMD?{priceMode:'OWNER_ENTERED'}:{})};
   const milli=quoteQuantityMilli(line.quantity);
   if(given===null){missing++;groupMissing[g]++;}
   else{
    const subtotal=milli*BigInt(given);
    if(line.kind==='WORK'){labor+=subtotal;groupWorks[g]+=subtotal;}
    else {material+=subtotal;groupMaterials[g]+=subtotal;}
    pricedCount++;
   }
   index++;
   return priced;
  });
  return {...group,lines};
 });
 if(index!==result.lines.length)fail('QUOTE_GROUP_LINE_MISMATCH');
 if(pricedCount===0&&missing===0)fail('QUOTE_EMPTY_RESULT');
 return {
  lines:pricedGroups.flatMap(x=>x.lines),
  groups:pricedGroups,
  totals:{
   laborKnownAMD:quoteScaled(labor),
   materialsKnownAMD:quoteScaled(material),
   knownTotalAMD:quoteScaled(labor+material),
   pricedCount,unpricedCount:missing,lineCount:index,
   pricingComplete:index>0&&missing===0
  },
  groupWorkKnownAMD:groupWorks.map(quoteScaled),
  groupMaterialKnownAMD:groupMaterials.map(quoteScaled),
  groupUnpricedCount:groupMissing,
  ownerQuoteOnly:true,
  catalogPriceFactsAvailable:false
 };
}
