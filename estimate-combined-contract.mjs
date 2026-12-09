// Candidate contract for the existing estimate writer. No I/O or mutation authority.
// A quote is owner-entered, not a procurement fact or a server attestation of historical prices.
import {createHash} from 'node:crypto';
import {calculateCombinedHeating,combinedQuoteRows,applyCombinedQuotePrices} from './public/estimate-heating-view.mjs';
import {calculatePlumbingEstimateBatch} from './public/estimate-material-pricing.mjs';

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
const digest=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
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
  if(milli(r.plumbingQuantity)+milli(r.heatingQuantity)!==qty)fail('MATERIAL_CONTRIBUTION');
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
// Builds a detached candidate only. The real transaction must independently verify
// catalog authority, current bindings and the revision. Never accept this object
// as a direct estimate_save request. No generated/guessed canonical identities.
export function prepareCombinedEstimateCandidate({tariff,heatingSelection,heatingConfig,plumbingInput=null,includeMaterials=true,pricebook=null,materialSnapshot=null,quotePrices={},services=[],newServiceBindings={},existingLineCount=0}={}){
 if(!['ECONOM','STANDARD_PLUS','VIP'].includes(tariff)||typeof includeMaterials!=='boolean'||!Array.isArray(services)||!object(newServiceBindings)||Object.keys(newServiceBindings).some(k=>!['UNDERFLOOR','RISER'].includes(k))||!Number.isInteger(existingLineCount)||existingLineCount<0||existingLineCount>50)fail('INPUT');
 if(plumbingInput!==null&&(!object(plumbingInput)||plumbingInput.tariff!==tariff||plumbingInput.includeMaterials!==includeMaterials))fail('SHARED_INPUT');
 const heat=calculateCombinedHeating(heatingSelection,heatingConfig,tariff,includeMaterials,pricebook);
 if(!heat)fail('HEATING_REQUIRED');
 const plumbing=plumbingInput===null?null:calculatePlumbingEstimateBatch({...plumbingInput,pricebook});
 const quote=applyCombinedQuotePrices(combinedQuoteRows(heat,plumbing?.lines??[],materialSnapshot),quotePrices);
 const rows=quote.works.map(r=>{
  const base={kind:'WORK',description:r.name,unit:r.unit,quantity:r.quantity,unitPriceAMD:r.unitPriceAMD,totalAMD:r.totalAMD,priceMode:r.priceMode,ownerOverride:r.ownerOverride,quoteKey:r.key,domain:r.domain};
  if(r.domain==='heating'){
   const [key]=JSON.parse(r.key.slice(2));
   return {...base,cardKey:key,sourceAction:'HEATING_'+key,...heatingLink(key,r.unit,services,newServiceBindings)};
  }
  const line=plumbing.lines[Number(r.key.slice(2))];
  if(!line||line.kind!=='WORK')fail('PLUMBING_ORIGIN');
  return {...base,cardKey:line.cardKey??null,sourceAction:line.sourceAction,serviceId:null,serviceSnapshot:null,linkStatus:'EXISTING_WRITER_RESOLUTION_REQUIRED'};
 });
 for(const r of quote.materials)rows.push({kind:'MATERIAL',description:r.name,unit:r.unit,quantity:r.quantity,unitPriceAMD:r.unitPriceAMD,totalAMD:r.totalAMD,quoteKey:r.key,domain:'material',sourceAction:'COMBINED_MATERIAL',materialId:r.materialId,plumbingQuantity:r.plumbingQuantity,heatingQuantity:r.heatingQuantity,manual:r.manual,ownerOverride:r.ownerOverride,priceConflict:r.priceConflict===true});
 for(const r of rows)validateLine(r);
 const blockers=[];
 if(existingLineCount+rows.length>50)blockers.push('ESTIMATE_LINE_LIMIT');
 if(rows.some(r=>r.domain==='heating'&&r.linkStatus!=='CANDIDATE_MATCH'))blockers.push('HEATING_SERVICE_REQUIRED');
 if(rows.some(r=>r.kind==='MATERIAL'&&!r.materialId&&!r.manual))blockers.push('MATERIAL_ID_REQUIRED');
 if(rows.some(r=>r.unitPriceAMD===null))blockers.push('UNPRICED_LINES');
 if(rows.some(r=>r.priceConflict))blockers.push('PRICE_CONFLICT');
 // Persist only selected source inputs/line origins, not the entire catalog.
 const snapshot=stable({version:COMBINED_ESTIMATE_VERSION,tariff,heatingSelection,heatingConfig,includeMaterials,tariffProfile:heat.tariffProfile,
  plumbingInputs:plumbingInput===null?null:{cards:plumbingInput.cards??[],chasing:plumbingInput.chasing??false,chasingMeters:plumbingInput.chasingMeters??null,chasingPrice:plumbingInput.chasingPrice??null,extraMaterials:plumbingInput.extraMaterials??false,extraMaterialsAmount:plumbingInput.extraMaterialsAmount??null,extraMaterialsNote:plumbingInput.extraMaterialsNote??null,applyFixedReferencePrices:plumbingInput.applyFixedReferencePrices??false,sourcePackageSha256:plumbing.sourcePackageSha256},
  quotePrices,rows,totals:{laborAMD:quote.knownLaborAMD,materialsAMD:quote.knownMaterialsAMD,totalAMD:quote.knownTotalAMD,unpriced:quote.unpriced},blockers});
 const serialized=JSON.stringify(snapshot);
 if(serialized.length>120000)fail('SNAPSHOT_LIMIT');
 return {status:'CANDIDATE_ONLY',transferAllowed:false,committed:false,snapshot,digest:digest(snapshot),blockers};
}
export function inspectCombinedEstimateCandidate(candidate){
 if(candidate?.status!=='CANDIDATE_ONLY'||candidate.transferAllowed!==false||candidate.committed!==false||candidate.snapshot?.version!==COMBINED_ESTIMATE_VERSION||digest(candidate.snapshot)!==candidate.digest)fail('SNAPSHOT_DIGEST');
 const s=candidate.snapshot;let work=0n,material=0n,unpriced=0;
 if(!Array.isArray(s.rows)||!s.rows.length)fail('ROWS');
 const keys=new Set();
 for(const r of s.rows){
  if(!['WORK','MATERIAL'].includes(r.kind)||typeof r.quoteKey!=='string'||keys.has(r.quoteKey))fail('ROW_ORIGIN');
  keys.add(r.quoteKey);validateLine(r);
  if(r.unitPriceAMD===null){unpriced++;continue;}
  const n=milli(r.quantity)*BigInt(r.unitPriceAMD);if(r.kind==='WORK')work+=n;else material+=n;
 }
 if(s.totals.laborAMD!==decimal(work)||s.totals.materialsAMD!==decimal(material)||s.totals.totalAMD!==decimal(work+material)||s.totals.unpriced!==unpriced)fail('SNAPSHOT_TOTALS');
 return {status:'SNAPSHOT_CHECKED',digest:candidate.digest,lineCount:s.rows.length,totals:s.totals,transferAllowed:false};
}

// COMBINED_V1 persisted owner quote: source inputs are historical owner statements,
// not authenticated supplier pricing or a server proof of engineering quantities.
const heatingAction=key=>Object.hasOwn(heatingServices,key)?'HEATING_'+key:null;
export function combinedSnapshotDigest(snapshot){return digest(snapshot);}
export function validateCombinedSnapshot(snapshot,hash){
 inspectCombinedEstimateCandidate({status:'CANDIDATE_ONLY',transferAllowed:false,committed:false,snapshot,digest:hash});
 if(!['ECONOM','STANDARD_PLUS','VIP'].includes(snapshot.tariff)||!object(snapshot.heatingSelection)||!object(snapshot.heatingConfig)||typeof snapshot.includeMaterials!=='boolean'||snapshot.rows.length>50)fail('SNAPSHOT_SHAPE');
 for(const row of snapshot.rows){
  if(row.kind==='WORK'&&row.domain==='heating'){
   const rule=heatingServices[row.cardKey];
   if(!rule||row.sourceAction!==heatingAction(row.cardKey)||row.unit!==rule.quoteUnit||!row.quoteKey.startsWith('H:'))fail('HEATING_ORIGIN');
   if(rule.id!==null&&row.serviceId!==rule.id)fail('HEATING_LINK');
   if(!id.test(row.serviceId??'')||row.cardKey==='UNDERFLOOR'&&row.serviceId==='SRV-2026-0083')fail('HEATING_LINK');
   if(row.linkStatus!=='CANDIDATE_MATCH'||row.serviceSnapshot?.serviceId!==row.serviceId||row.serviceSnapshot?.serviceName!==rule.name||row.serviceSnapshot?.actionCode!==rule.action||row.serviceSnapshot?.defaultUnit!==rule.unit)fail('HEATING_LINK');
  }else if(row.kind==='WORK'&&row.domain==='plumbing'){
   if(!['FIXTURE_INSTALL','WATER','SEWER','CHASING'].includes(row.sourceAction)||typeof row.cardKey!=='string'||!/^P:\d+$/.test(row.quoteKey))fail('PLUMBING_ORIGIN');
   if(row.sourceAction==='CHASING'&&row.cardKey!=='SPECIAL:CHASING')fail('PLUMBING_ORIGIN');
   if(row.serviceId!==null||row.serviceSnapshot!==null)fail('PLUMBING_LINK');
  }else if(row.kind==='MATERIAL'&&row.domain==='material'){
   if(row.sourceAction!=='COMBINED_MATERIAL'||!row.quoteKey.startsWith('M:')||typeof row.manual!=='boolean'||row.priceConflict===true)fail('MATERIAL_ORIGIN');
   if(row.manual){if(row.materialId!==null||milli(row.heatingQuantity)!==0n)fail('MATERIAL_MANUAL');}
   else if(!mat.test(row.materialId??'')||row.quoteKey!=='M:ID:'+row.materialId)fail('MATERIAL_ID_REQUIRED');
  }else fail('ROW_ORIGIN');
 }
 return snapshot;
}
export function combinedRowCardKey(row){return row.kind==='MATERIAL'?'SPECIAL:COMBINED_MATERIAL':row.cardKey;}
export function combinedRowOriginal(row){
 return {description:row.description,quantity:String(row.quantity),unit:row.unit,unitPriceAMD:row.unitPriceAMD,priceMode:row.priceMode??''};
}
export function isCombinedHeatingAction(action){return typeof action==='string'&&action.startsWith('HEATING_')&&Object.hasOwn(heatingServices,action.slice(8));}
export async function verifyCombinedNewLineTx(db,row,line,E,verifiedServiceSourceTx){
 const bad=(msg,status=409)=>{throw new E(status,msg);};
 if(row.kind==='WORK'&&row.domain==='heating'){
  const rule=heatingServices[row.cardKey];
  if(line.unit!==rule.quoteUnit||line.relink||line.serviceId&&line.serviceId!==row.serviceId)bad('Связь отопления не совпадает с исходной позицией.');
  const source=await verifiedServiceSourceTx(db,E);
  if(source!=='CLEAN')bad('Текущий каталог отопления не подтверждён.');
  const service=(await db.query("SELECT service_id,service_name,category,action_code,default_unit,status FROM public.mvp_services_catalog WHERE service_id=$1 FOR SHARE",[row.serviceId])).rows[0];
  if(!service||service.status!=='active'||service.service_name!==rule.name||service.action_code!==rule.action||service.default_unit!==rule.unit)bad('Услуга отопления изменилась или архивирована.');
  return {actionCode:rule.action,serviceId:service.service_id,serviceSnapshot:{serviceId:service.service_id,serviceName:service.service_name,category:service.category,actionCode:service.action_code,defaultUnit:service.default_unit,source}};
 }
 if(row.kind==='MATERIAL'){
  if(line.serviceId||line.relink||line.unit!==row.unit)bad('Единица или связь материала изменена.');
  if(!row.manual){
   const a=(await db.query('SELECT phase,snapshot_sha256,fence_receipt_sha256 FROM public.mvp_material_authority WHERE id=1 FOR SHARE')).rows[0];
   if(a?.phase!=='CLEAN'||!(/^[a-f0-9]{64}$/.test(a.snapshot_sha256??''))||!(/^[a-f0-9]{64}$/.test(a.fence_receipt_sha256??'')))bad('Каталог материалов не подтверждён.',503);
   const m=(await db.query("SELECT material_id,name,base_unit,status,is_canonical FROM public.mvp_material_identities WHERE material_id=$1 FOR SHARE",[row.materialId])).rows[0];
   if(!m||m.status!=='active'||!m.is_canonical||m.name!==row.description||m.base_unit!==row.unit)bad('Материал изменён, архивирован или не канонический.');
  }
  return {actionCode:null,serviceId:null,serviceSnapshot:null};
 }
 return null; // existing plumbing bridge contract handles this row.
}
