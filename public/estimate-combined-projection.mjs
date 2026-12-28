// Shared, non-mutating COMBINED_V1 quote projection.
import {combinedQuoteRows,applyCombinedQuotePrices,isPendingBaxiMaterial} from './estimate-heating-view.mjs';
export const COMBINED_ESTIMATE_VERSION='COMBINED_V1';
const id=/^SRV-\d{4}-\d{4,}$/;
const mat=/^MAT-\d{4}-\d{4,12}$/;
const heatingServices=Object.freeze({
 BAXI:{id:'SRV-2026-0009',name:'Установка газового котла',action:'INSTALL',unit:'item',quoteUnit:'шт'},
 SEC:{id:'SRV-2026-0063',name:'Монтаж радиатора отопления',action:'MOUNT',unit:'item',quoteUnit:'шт'},
 SECL:{id:'SRV-2026-0063',name:'Монтаж радиатора отопления',action:'MOUNT',unit:'item',quoteUnit:'шт'},
 PS:{id:'SRV-2026-0081',name:'Установка полотенцесушителя',action:'INSTALL',unit:'item',quoteUnit:'шт'},
 COLLECTOR:{id:'SRV-2026-0084',name:'Монтаж коллектора отопления',action:'MOUNT',unit:'item',quoteUnit:'узел'},
 UNDERFLOOR:{id:null,name:'Монтаж тёплого пола (пог. м)',action:'MOUNT',unit:'meter',quoteUnit:'м'},
 RISER:{id:null,name:'Монтаж стояка отопления (пара труб на этаж)',action:'MOUNT',unit:'item',quoteUnit:'пара труб на этаж'}
});
const fail=code=>{throw Error('COMBINED_ESTIMATE_'+code);};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function stable(value,depth=0){
 if(depth>12)fail('DEPTH');
 if(value===null||typeof value==='boolean'||typeof value==='string')return value;
 if(typeof value==='number'&&Number.isFinite(value))return value;
 if(Array.isArray(value)){if(value.length>1000)fail('ARRAY_LIMIT');return value.map(x=>stable(x,depth+1));}
 if(!object(value))fail('JSON_VALUE');
 const out=Object.create(null);
 for(const k of Object.keys(value).sort()){
  if(['__proto__','constructor','prototype'].includes(k))fail('KEY');
  out[k]=stable(value[k],depth+1);
 }
 return out;
}
function milli(value){
 const s=String(value);if(!/^\d{1,6}(?:\.\d{1,3})?$/.test(s))fail('QUANTITY');
 const [w,f='']=s.split('.');return BigInt(w)*1000n+BigInt(f.padEnd(3,'0'));
}
const decimal=n=>String(n/1000n)+'.'+String(n%1000n).padStart(3,'0');
function quotePrice(raw){
 if(raw===null)return null;
 if(typeof raw!=='string'||!/^(0|[1-9]\d{0,9})$/.test(raw)||BigInt(raw)>1000000000n)fail('PRICE');
 return raw;
}
function validateLine(r){
 if(typeof r.description!=='string'||!r.description.trim()||r.description.length>240||typeof r.unit!=='string'||!r.unit.trim()||r.unit.length>24)fail('LINE_TEXT');
 const qty=milli(r.quantity);if(qty<=0n||qty>100000000n)fail('QUANTITY_LIMIT');
 const price=quotePrice(r.unitPriceAMD);
 if(r.totalAMD!==(price===null?null:decimal(qty*BigInt(price))))fail('TOTAL_MISMATCH');
 if(r.kind==='MATERIAL'){
  if(r.materialId!==null&&!mat.test(r.materialId))fail('MATERIAL_ID');
  if(milli(r.plumbingQuantity)+milli(r.heatingQuantity)+milli(r.catalogQuantity??'0')!==qty)fail('MATERIAL_CONTRIBUTION');
 }
}
function heatingLink(key,unit,services,bindings){
 const rule=heatingServices[key];
 if(!rule||rule.quoteUnit!==unit)fail('HEATING_WORK_UNIT');
 const candidate=rule.id??bindings?.[key]??null;
 if(candidate===null)return {serviceId:null,serviceSnapshot:null,linkStatus:'SERVICE_REQUIRED'};
 if(!id.test(candidate)||key==='UNDERFLOOR'&&candidate==='SRV-2026-0083')fail('SERVICE_ID');
 const matches=services.filter(x=>x.service_id===candidate);
 const x=matches.length===1?matches[0]:null;
 // New metre/riser identities require explicit bindings and exact agreed semantic label.
 if(!x||x.status!=='active'||x.service_name!==rule.name||x.action_code!==rule.action||x.default_unit!==rule.unit)
  return {serviceId:null,serviceSnapshot:null,linkStatus:'SERVICE_MISMATCH'};
 return {serviceId:candidate,serviceSnapshot:{serviceId:candidate,serviceName:x.service_name,actionCode:x.action_code,defaultUnit:x.default_unit},linkStatus:'CANDIDATE_MATCH'};
}

// Shared browser/server projection of the actual edited quote, not a new pricing engine.
export {id,mat,heatingServices,fail,object,stable,milli,decimal,validateLine};
export function buildCombinedSnapshot({heat,plumbing=null,tariff,heatingSelection,heatingConfig,plumbingInput=null,includeMaterials=true,materialSnapshot=null,quotePrices={},services=[],newServiceBindings={},existingLineCount=0,roomGrouping=null}){
 if(!heat||heat.status!=='DRAFT_ONLY'||heat.transferAllowed!==false||!['ECONOM','STANDARD_PLUS','VIP'].includes(tariff)||typeof includeMaterials!=='boolean'||!Array.isArray(services)||!object(newServiceBindings)||Object.keys(newServiceBindings).some(k=>!['UNDERFLOOR','RISER'].includes(k))||!Number.isInteger(existingLineCount)||existingLineCount<0||existingLineCount>500)fail('INPUT');
 if(plumbingInput!==null&&(!plumbing||plumbingInput.tariff!==tariff||plumbingInput.includeMaterials!==includeMaterials))fail('SHARED_INPUT');
 const quote=applyCombinedQuotePrices(combinedQuoteRows(heat,plumbing?.lines??[],materialSnapshot),quotePrices);
 const rows=quote.works.map(r=>{
  const base={kind:'WORK',description:r.name,unit:r.unit,quantity:r.quantity,unitPriceAMD:r.unitPriceAMD,totalAMD:r.totalAMD,priceMode:r.priceMode,ownerOverride:r.ownerOverride,quoteKey:r.key,domain:r.domain};
  if(r.domain==='heating'){
   const [key]=JSON.parse(r.key.slice(2));
   return {...base,cardKey:key,sourceAction:'HEATING_'+key,...heatingLink(key,r.unit,services,newServiceBindings)};
  }
  const line=plumbing.lines[Number(r.key.slice(2))];
  if(!line||line.kind!=='WORK')fail('PLUMBING_ORIGIN');
  return {...base,cardKey:line.cardKey??null,sourceAction:line.sourceAction,serviceId:null,serviceSnapshot:null,linkStatus:'EXISTING_WRITER_RESOLUTION_REQUIRED',...(['MAGISTRAL_INSTALL','MAGISTRAL_INSULATION'].includes(line.sourceAction)?{magistralIndex:line.magistralIndex}:{})};
 });
 for(const r of quote.materials)rows.push({kind:'MATERIAL',description:r.name,unit:r.unit,quantity:r.quantity,unitPriceAMD:r.unitPriceAMD,totalAMD:r.totalAMD,quoteKey:r.key,domain:'material',sourceAction:'COMBINED_MATERIAL',materialId:r.materialId,plumbingQuantity:r.plumbingQuantity,heatingQuantity:r.heatingQuantity,manual:r.manual,ownerOverride:r.ownerOverride,priceConflict:r.priceConflict===true});
 for(const r of rows)validateLine(r);
 const blockers=[];
 if(existingLineCount+rows.length>500)blockers.push('ESTIMATE_LINE_LIMIT');
 if(rows.some(r=>r.domain==='heating'&&r.linkStatus!=='CANDIDATE_MATCH'))blockers.push('HEATING_SERVICE_REQUIRED');
 if(rows.some(r=>r.kind==='MATERIAL'&&!r.materialId&&!r.manual&&!isPendingBaxiMaterial(r)))blockers.push('MATERIAL_ID_REQUIRED');
 if(rows.some(r=>r.unitPriceAMD===null))blockers.push('UNPRICED_LINES');
 if(rows.some(r=>r.priceConflict))blockers.push('PRICE_CONFLICT');
 // Persist only selected source inputs/line origins, not the entire catalog.
 const snapshot=stable({version:COMBINED_ESTIMATE_VERSION,tariff,heatingSelection,heatingConfig,includeMaterials,tariffProfile:heat.tariffProfile,
  plumbingInputs:plumbingInput===null?null:{...(plumbingInput.magistrals?.length?{magistrals:plumbingInput.magistrals}:{}),cards:plumbingInput.cards??[],chasing:plumbingInput.chasing??false,chasingMeters:plumbingInput.chasingMeters??null,chasingPrice:plumbingInput.chasingPrice??null,extraMaterials:plumbingInput.extraMaterials??false,extraMaterialsAmount:plumbingInput.extraMaterialsAmount??null,extraMaterialsNote:plumbingInput.extraMaterialsNote??null,applyFixedReferencePrices:plumbingInput.applyFixedReferencePrices??false,sourcePackageSha256:plumbing.sourcePackageSha256},
  recipeRevisions:heat.recipeRevisions??[],...(roomGrouping?{roomGrouping}:{}),quotePrices,rows,totals:{laborAMD:quote.knownLaborAMD,materialsAMD:quote.knownMaterialsAMD,totalAMD:quote.knownTotalAMD,unpriced:quote.unpriced},blockers});
 const serialized=JSON.stringify(snapshot);
 if(serialized.length>1000000)fail('SNAPSHOT_LIMIT');
 return {snapshot,blockers};
}
export async function readCombinedServices(read){
 const rows=[],seen=new Set(),cursors=new Set();
 let cursor='';
 for(let i=0;i<100;i++){
  const page=await read('/api/masters/services?status=active&limit=50'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
  if(page?.authority!=='CLEAN'||page.writeEnabled!==true||!Array.isArray(page.items)||typeof page.hasMore!=='boolean')fail('SERVICE_AUTHORITY');
  for(const x of page.items){
   if(!id.test(x.serviceId??'')||seen.has(x.serviceId)||x.status!=='active'||typeof x.serviceName!=='string'||typeof x.defaultUnit!=='string')fail('SERVICE_PAGE');
   seen.add(x.serviceId);
   rows.push({service_id:x.serviceId,service_name:x.serviceName,action_code:x.actionCode,default_unit:x.defaultUnit,status:x.status,category:x.category??null});
  }
  if(!page.hasMore){if(page.nextCursor!==null)fail('SERVICE_CURSOR');return rows;}
  if(typeof page.nextCursor!=='string'||!page.nextCursor||cursors.has(page.nextCursor)||!page.items.length)fail('SERVICE_CURSOR');
  cursor=page.nextCursor;cursors.add(cursor);
 }
 fail('SERVICE_PAGE_LIMIT');
}
// A newly created service can be bound only to the exact proposed contract,
// after the existing catalog writer has allocated its real ID.
export function resolveNewHeatingServiceBindings(services){
 if(!Array.isArray(services))fail('SERVICE_PAGE');
 const out={};
 for(const key of ['UNDERFLOOR','RISER']){
  const rule=heatingServices[key];
  const hits=services.filter(x=>x.status==='active'&&['Сантехника','Отопление'].includes(x.category)&&x.service_name===rule.name);
  if(hits.length===1&&hits[0].action_code===rule.action&&hits[0].default_unit===rule.unit&&id.test(hits[0].service_id)&&hits[0].service_id!=='SRV-2026-0083')out[key]=hits[0].service_id;
 }
 return out;
}
export async function prepareCombinedDraftAppend(input,usedBatches=[],cryptoProvider=globalThis.crypto){
 const {snapshot,blockers}=buildCombinedSnapshot(input);
 const hard=blockers.filter(x=>x!=='UNPRICED_LINES');
 if(hard.length)fail(hard.join(', '));
 return appendSnapshot(snapshot,usedBatches,cryptoProvider);
}
async function appendSnapshot(snapshot,usedBatches,cryptoProvider){
 if(!Array.isArray(usedBatches)||usedBatches.length>=500||!cryptoProvider?.subtle||typeof cryptoProvider.randomUUID!=='function')fail('TRANSFER_CONTEXT');
 const hash=await cryptoProvider.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(snapshot))));
 const snapshotSha256=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 const batch={id:cryptoProvider.randomUUID(),mode:'COMBINED_V1',snapshotSha256,inputSnapshot:snapshot};
 if(JSON.stringify([...usedBatches,batch]).length>1500000)fail('SNAPSHOT_LIMIT');
 const lines=snapshot.rows.map(row=>({lineKey:cryptoProvider.randomUUID(),kind:row.kind,description:row.description,quantity:row.quantity,unit:row.unit,unitPriceAMD:row.unitPriceAMD,
  ...(row.domain==='heating'?{serviceId:row.serviceId,serviceSnapshot:row.serviceSnapshot,actionCode:row.serviceSnapshot.actionCode}:{}),
  calculation:{batchId:batch.id,cardKey:row.kind==='MATERIAL'?'SPECIAL:COMBINED_MATERIAL':row.cardKey,sourceAction:row.sourceAction,quoteKey:row.quoteKey,original:{description:row.description,quantity:String(row.quantity),unit:row.unit,unitPriceAMD:row.unitPriceAMD,priceMode:row.priceMode??''}}}));
 return {batch,lines};
}

export function estimateCatalogMaterialId(line,batches=[]){
 const c=line?.calculation;
 if(line?.kind!=='MATERIAL'||c?.sourceAction!=='COMBINED_MATERIAL')return null;
 const b=batches.find(x=>x.id===c.batchId&&x.mode==='COMBINED_V1');
 const row=b?.inputSnapshot?.rows?.find(x=>x.quoteKey===c.quoteKey);
 return row&&!row.manual&&mat.test(row.materialId??'')?row.materialId:null;
}
// Explicit individual addition; no artificial tariff or heating/plumbing volumes.
export async function prepareCatalogMaterialAppend({materialId,quantity='1',snapshot,existingLines=[],usedBatches=[]},cryptoProvider=globalThis.crypto){
 if(snapshot?.authority!=='CLEAN'||!Array.isArray(snapshot.items)||!Array.isArray(existingLines)||!Array.isArray(usedBatches)||!mat.test(materialId??''))fail('CATALOG_AUTHORITY');
 const found=snapshot.items.filter(x=>x.material_id===materialId);
 if(found.length!==1||found[0].status!=='active')fail('MATERIAL_ID_REQUIRED');
 if(existingLines.some(l=>estimateCatalogMaterialId(l,usedBatches)===materialId))fail('MATERIAL_ALREADY_PRESENT');
 if(existingLines.length>=500)fail('ESTIMATE_LINE_LIMIT');
 const item=found[0],q=decimal(milli(String(quantity).replace(',','.')));
 const row={kind:'MATERIAL',domain:'material',sourceAction:'COMBINED_MATERIAL',quoteKey:'M:ID:'+materialId,materialId,description:item.name,unit:item.base_unit,quantity:q,plumbingQuantity:'0.000',heatingQuantity:'0.000',catalogQuantity:q,unitPriceAMD:null,totalAMD:null,manual:false,ownerOverride:true,priceConflict:false};
 validateLine(row);
 const addition=stable({version:COMBINED_ESTIMATE_VERSION,origin:'CATALOG_ADDITION',tariff:null,heatingSelection:{},heatingConfig:{},includeMaterials:true,rows:[row],totals:{laborAMD:'0.000',materialsAMD:'0.000',totalAMD:'0.000',unpriced:1},blockers:['UNPRICED_LINES']});
 return appendSnapshot(addition,usedBatches,cryptoProvider);
}
