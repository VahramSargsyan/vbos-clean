// Candidate contract for the existing estimate writer. No I/O or mutation authority.
// A quote is owner-entered, not a procurement fact or a server attestation of historical prices.
import {createHash} from 'node:crypto';
import {calculateCombinedHeating,isPendingBaxiMaterial} from './public/estimate-heating-view.mjs';
import {calculatePlumbingEstimateBatch} from './public/estimate-material-pricing.mjs';

import {COMBINED_ESTIMATE_VERSION,id,mat,heatingServices,fail,object,stable,milli,decimal,validateLine,buildCombinedSnapshot} from './public/estimate-combined-projection.mjs';
export {COMBINED_ESTIMATE_VERSION};
const digest=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
// Builds a detached candidate only. The real transaction must independently verify
// catalog authority, current bindings and the revision. Never accept this object
// as a direct estimate_save request. No generated/guessed canonical identities.
export function prepareCombinedEstimateCandidate({tariff,heatingSelection,heatingConfig,plumbingInput=null,includeMaterials=true,pricebook=null,materialSnapshot=null,quotePrices={},services=[],newServiceBindings={},existingLineCount=0,heatingRecipes=[]}={}){
 if(!['ECONOM','STANDARD_PLUS','VIP'].includes(tariff)||typeof includeMaterials!=='boolean'||!Array.isArray(services)||!object(newServiceBindings)||Object.keys(newServiceBindings).some(k=>!['UNDERFLOOR','RISER'].includes(k))||!Number.isInteger(existingLineCount)||existingLineCount<0||existingLineCount>500)fail('INPUT');
 if(plumbingInput!==null&&(!object(plumbingInput)||plumbingInput.tariff!==tariff||plumbingInput.includeMaterials!==includeMaterials))fail('SHARED_INPUT');
 const heat=calculateCombinedHeating(heatingSelection,heatingConfig,tariff,includeMaterials,pricebook,heatingRecipes);
 if(!heat)fail('HEATING_REQUIRED');
 const plumbing=plumbingInput===null?null:calculatePlumbingEstimateBatch({...plumbingInput,pricebook});
 const {snapshot,blockers}=buildCombinedSnapshot({heat,plumbing,tariff,heatingSelection,heatingConfig,plumbingInput,includeMaterials,materialSnapshot,quotePrices,services,newServiceBindings,existingLineCount});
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
 const addition=snapshot.origin==='CATALOG_ADDITION';
 if(addition){
  if(snapshot.tariff!==null||snapshot.includeMaterials!==true||snapshot.rows.length!==1||!object(snapshot.heatingSelection)||Object.keys(snapshot.heatingSelection).length||!object(snapshot.heatingConfig)||Object.keys(snapshot.heatingConfig).length)fail('CATALOG_ADDITION');
  const row=snapshot.rows[0];
  if(row.kind!=='MATERIAL'||row.domain!=='material'||row.manual!==false||row.catalogQuantity!==row.quantity||row.plumbingQuantity!=='0.000'||row.heatingQuantity!=='0.000'||row.unitPriceAMD!==null||row.totalAMD!==null)fail('CATALOG_ADDITION');
 }else if(snapshot.origin!==undefined||!['ECONOM','STANDARD_PLUS','VIP'].includes(snapshot.tariff)||!object(snapshot.heatingSelection)||!object(snapshot.heatingConfig)||typeof snapshot.includeMaterials!=='boolean'||snapshot.rows.length>500)fail('SNAPSHOT_SHAPE');
 for(const row of snapshot.rows){
  if(!addition&&row.catalogQuantity!==undefined)fail('CATALOG_ADDITION');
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
   else if(isPendingBaxiMaterial(row)){if(row.unitPriceAMD!==null||row.totalAMD!==null||row.catalogQuantity!==undefined)fail('PENDING_BAXI_UNPRICED');}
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
  if(rule.id===null){
   const matches=(await db.query("SELECT service_id FROM public.mvp_services_catalog WHERE status='active' AND category=$1 AND service_name=$2 FOR SHARE",['Сантехника',rule.name])).rows;
   if(matches.length!==1||matches[0].service_id!==service.service_id||service.category!=='Сантехника')bad('Новая услуга отопления не подтверждена однозначно.');
  }
  return {actionCode:rule.action,serviceId:service.service_id,serviceSnapshot:{serviceId:service.service_id,serviceName:service.service_name,category:service.category,actionCode:service.action_code,defaultUnit:service.default_unit,source}};
 }
 if(row.kind==='MATERIAL'){
  if(line.serviceId||line.relink||line.unit!==row.unit||!row.manual&&line.description!==row.description)bad('Название, единица или связь материала изменена.');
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

 // Preserve immutable original quote and line key. A mapping is an explicit owner choice,
 // checked against current CLEAN authority, never guessed from a name or price.
 export async function resolvePendingBaxiLineTx(db,row,line,prior,E){
  const bad=(msg,status=409)=>{throw new E(status,msg);};
  if(!isPendingBaxiMaterial(row)||line.kind!=='MATERIAL'||line.unit!==row.unit||line.serviceId||line.relink)
   bad('Неверная исходная позиция ожидающего материала BAXI.');
  const {pendingMaterialId,...rest}=line;
  const oldMapping=prior?.calculation_context?.materialMapping;
  let mapping=oldMapping;
  if(oldMapping){
   if(pendingMaterialId&&pendingMaterialId!==oldMapping.materialId||line.description!==oldMapping.name)
    bad('Подтверждённая связь материала неизменяема.');
  }else{
   if(line.description!==row.description)bad('Исходное название ожидающего материала неизменяемо.');
   if(!prior||pendingMaterialId){
    const a=(await db.query('SELECT phase,snapshot_sha256,fence_receipt_sha256 FROM public.mvp_material_authority WHERE id=1 FOR SHARE')).rows[0];
    if(a?.phase!=='CLEAN'||!(/^[a-f0-9]{64}$/.test(a.snapshot_sha256??''))||!(/^[a-f0-9]{64}$/.test(a.fence_receipt_sha256??'')))bad('Каталог материалов не подтверждён.',503);
   }
   if(pendingMaterialId){
    const m=(await db.query("SELECT material_id,name,base_unit,status,is_canonical FROM public.mvp_material_identities WHERE material_id=$1 FOR SHARE",[pendingMaterialId])).rows[0];
    if(!m||m.status!=='active'||!m.is_canonical||m.base_unit!==row.unit||!m.name?.trim()||m.name.length>240)bad('Нужен активный канонический материал с той же единицей.');
    mapping={materialId:m.material_id,name:m.name,unit:m.base_unit,source:'CLEAN'};
   }
  }
  if(!mapping&&line.unitPriceAMD!==null)bad('Укажи подтверждённый ID материала BAXI до ввода цены.');
  return {...rest,description:mapping?.name??row.description,
   calculation:{...rest.calculation,...(mapping?{materialMapping:mapping}:{})},actionCode:null,serviceId:null,serviceSnapshot:null};
 }
