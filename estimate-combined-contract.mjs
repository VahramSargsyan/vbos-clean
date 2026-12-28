// Candidate contract for the existing estimate writer. No I/O or mutation authority.
// A quote is owner-entered, not a procurement fact or a server attestation of historical prices.
import {createHash} from 'node:crypto';
import {calculateCombinedHeating,isPendingBaxiMaterial,emptyHeatingProjection} from './public/estimate-heating-view.mjs';
import {normalizeMagistrals,magistralMaterialLength,magistralSystems,magistralWorkDescription,permittedMagistralDiameter,magistralAccessories,insulationRate,insulationWorkDescription,MAGISTRAL_WORK_ACTIONS} from './public/estimate-magistrals.mjs';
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
 const mains=normalizeMagistrals(plumbingInput?.magistrals);
 const heat=calculateCombinedHeating(heatingSelection,heatingConfig,tariff,includeMaterials,pricebook,heatingRecipes)??(mains.length?emptyHeatingProjection(tariff,pricebook):null);
 if(!heat)fail('HEATING_REQUIRED');
 const plumbing=plumbingInput===null?null:calculatePlumbingEstimateBatch({...plumbingInput,pricebook,...(mains.length?{materialSnapshot,materialQuotePrices:materialSnapshot?.prices}: {})});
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
 const mains=normalizeMagistrals(snapshot.plumbingInputs?.magistrals);
 const mainRows=new Set(),insulationRows=new Set();
 for(const row of snapshot.rows){
  if(!addition&&row.catalogQuantity!==undefined)fail('CATALOG_ADDITION');
  if(row.kind==='WORK'&&row.domain==='heating'){
   const rule=heatingServices[row.cardKey];
   if(!rule||row.sourceAction!==heatingAction(row.cardKey)||row.unit!==rule.quoteUnit||!row.quoteKey.startsWith('H:'))fail('HEATING_ORIGIN');
   if(rule.id!==null&&row.serviceId!==rule.id)fail('HEATING_LINK');
   if(!id.test(row.serviceId??'')||row.cardKey==='UNDERFLOOR'&&row.serviceId==='SRV-2026-0083')fail('HEATING_LINK');
   if(row.linkStatus!=='CANDIDATE_MATCH'||row.serviceSnapshot?.serviceId!==row.serviceId||row.serviceSnapshot?.serviceName!==rule.name||row.serviceSnapshot?.actionCode!==rule.action||row.serviceSnapshot?.defaultUnit!==rule.unit)fail('HEATING_LINK');
  }else if(row.kind==='WORK'&&row.domain==='plumbing'){
   if(!['FIXTURE_INSTALL','WATER','SEWER','CHASING',...MAGISTRAL_WORK_ACTIONS].includes(row.sourceAction)||typeof row.cardKey!=='string'||!/^P:\d+$/.test(row.quoteKey))fail('PLUMBING_ORIGIN');
   if(row.sourceAction==='CHASING'&&row.cardKey!=='SPECIAL:CHASING')fail('PLUMBING_ORIGIN');
   if(MAGISTRAL_WORK_ACTIONS.includes(row.sourceAction)){
    const i=row.magistralIndex,m=mains[i],insulation=row.sourceAction==='MAGISTRAL_INSULATION',seen=insulation?insulationRows:mainRows;
    if(!Number.isInteger(i)||!m||seen.has(i)||row.cardKey!=='SPECIAL:MAGISTRAL'||row.unit!=='м'||insulation&&!m.insulationMode||milli(row.quantity)!==milli(insulation?m.insulationLength:m.length)||(!row.ownerOverride&&row.unitPriceAMD!==(insulation?insulationRate(m,snapshot.tariff):m.installPrice)))fail('MAGISTRAL_ORIGIN');
    seen.add(i);
   }else if(row.magistralIndex!==undefined)fail('MAGISTRAL_ORIGIN');
   if(row.serviceId!==null||row.serviceSnapshot!==null)fail('PLUMBING_LINK');
  }else if(row.kind==='MATERIAL'&&row.domain==='material'){
   if(row.sourceAction!=='COMBINED_MATERIAL'||!row.quoteKey.startsWith('M:')||typeof row.manual!=='boolean'||row.priceConflict===true)fail('MATERIAL_ORIGIN');
   if(row.manual){if(row.materialId!==null||milli(row.heatingQuantity)!==0n)fail('MATERIAL_MANUAL');}
   else if(isPendingBaxiMaterial(row)){if(row.unitPriceAMD!==null||row.totalAMD!==null||row.catalogQuantity!==undefined)fail('PENDING_BAXI_UNPRICED');}
   else if(!mat.test(row.materialId??'')||row.quoteKey!=='M:ID:'+row.materialId)fail('MATERIAL_ID_REQUIRED');
  }else fail('ROW_ORIGIN');
 }
 if(snapshot.roomGrouping!==undefined){
  const group=snapshot.roomGrouping,ids=new Set(),seen=new Set(),sums=new Map();
  if(!object(group)||group.version!==1||typeof group.id!=='string'||!Array.isArray(group.rooms)||!group.rooms.length||group.rooms.length>21||!Array.isArray(group.details)||group.details.length>21)fail('ROOM_GROUPING');
  for(const room of group.rooms){if(!object(room)||typeof room.id!=='string'||typeof room.name!=='string'||!room.name.trim()||room.name.length>60||ids.has(room.id)||!object(room.input))fail('ROOM_GROUPING');ids.add(room.id);}
  ids.add('shared');
  const byKey=new Map(snapshot.rows.map(r=>[r.quoteKey,r]));
  for(const area of group.details){
   if(!object(area)||!ids.has(area.id)||seen.has(area.id)||!Array.isArray(area.entries)||area.entries.length>500)fail('ROOM_GROUPING');
   seen.add(area.id);
   for(const entry of area.entries){
    const row=byKey.get(entry.quoteKey);
    if(!row||entry.kind!==row.kind||entry.unit!==row.unit||entry.materialId!==(row.materialId??null)||entry.price!==row.unitPriceAMD||milli(entry.quantity)<=0n)fail('ROOM_ORIGIN');
    sums.set(entry.quoteKey,(sums.get(entry.quoteKey)??0n)+milli(entry.quantity));
   }
  }
  if(snapshot.rows.some(r=>sums.get(r.quoteKey)!==milli(r.quantity)))fail('ROOM_QUANTITY');
 }
 if(mainRows.size!==mains.length||insulationRows.size!==mains.filter(m=>m.insulationMode).length)fail('MAGISTRAL_ORIGIN');
 if(snapshot.includeMaterials)for(const materialId of new Set(mains.map(x=>x.materialId))){
  const quantity=mains.filter(x=>x.materialId===materialId).reduce((n,x)=>n+milli(magistralMaterialLength(x)),0n);
  const row=snapshot.rows.find(x=>x.kind==='MATERIAL'&&x.materialId===materialId);
  if(!row||milli(row.plumbingQuantity)<quantity||row.unit!=='м')fail('MAGISTRAL_MATERIAL');
 }
 return snapshot;
}
export function combinedRowCardKey(row){return row.kind==='MATERIAL'?'SPECIAL:COMBINED_MATERIAL':row.cardKey;}
export function combinedRowOriginal(row){
 return {description:row.description,quantity:String(row.quantity),unit:row.unit,unitPriceAMD:row.unitPriceAMD,priceMode:row.priceMode??''};
}
export function isCombinedHeatingAction(action){return typeof action==='string'&&action.startsWith('HEATING_')&&Object.hasOwn(heatingServices,action.slice(8));}
// Shared write-time guard for new mains, including the template writer.
export async function verifyMagistralIdentityTx(db,m,E){
 const bad=(msg,status=409)=>{throw new E(status,msg);};
  const a=(await db.query('SELECT phase,snapshot_sha256,fence_receipt_sha256 FROM public.mvp_material_authority WHERE id=1 FOR SHARE')).rows[0];
  if(a?.phase!=='CLEAN'||!(/^[a-f0-9]{64}$/.test(a.snapshot_sha256??''))||!(/^[a-f0-9]{64}$/.test(a.fence_receipt_sha256??'')))bad('Каталог материалов не подтверждён.',503);
  const item=(await db.query("SELECT material_id,name,base_unit,system_code,category_code,product_type,manufacturing_material,status,is_canonical,EXISTS(SELECT 1 FROM public.mvp_material_specs sp JOIN public.mvp_material_attributes at USING(spec_id) WHERE sp.material_id=m.material_id AND at.attribute_key='MANUFACTURING_MATERIAL' AND at.text_value='PPR' AND at.confidence='confirmed') AS confirmed_ppr,EXISTS(SELECT 1 FROM public.mvp_material_source_refs f WHERE f.material_id=m.material_id AND f.base_unit='м' AND f.original_name=m.name AND f.section LIKE 'Вода%') AS water_pipe_reference FROM public.mvp_material_identities m WHERE material_id=$1 FOR SHARE",[m.materialId])).rows[0];
 if(!item?.is_canonical||(!magistralSystems(item).includes(m.system)||m.mount&&!permittedMagistralDiameter(item,m.system)))bad('Труба магистрали изменилась или недоступна.');
 return item;
}
// In a NEW write, independently verify required fitting/fixing identities and
// minimal quantities against the current canonical catalogue. Historical
// snapshots never pass through this mutable-catalog gate.
export async function verifyMagistralAccessoriesTx(db,mains,E,snapshot=null){
 const extended=normalizeMagistrals(mains,{template:true}).filter(m=>m.mount||m.insulationMaterialId);
 if(!extended.length||snapshot?.includeMaterials===false)return;
 const bad=msg=>{throw new E(409,msg);};
 // The existing material catalogue remains the only authority; do not invent
 // fits based on name fragments or allow an archived dependent material.
 const items=(await db.query("SELECT material_id,name,base_unit,status,system_code,category_code,product_type,manufacturing_material,EXISTS(SELECT 1 FROM public.mvp_material_specs sp JOIN public.mvp_material_attributes at USING(spec_id) WHERE sp.material_id=m.material_id AND at.attribute_key='MANUFACTURING_MATERIAL' AND at.text_value='PPR' AND at.confidence='confirmed') AS confirmed_ppr,EXISTS(SELECT 1 FROM public.mvp_material_source_refs f WHERE f.material_id=m.material_id AND f.base_unit='м' AND f.original_name=m.name AND f.section LIKE 'Вода%') AS water_pipe_reference FROM public.mvp_material_identities m WHERE is_canonical AND status='active' ORDER BY material_id LIMIT 5001 FOR SHARE")).rows;
 if(items.length>5000)bad('Каталог слишком велик для подтверждения магистралей.');
 let required;
 try{required=magistralAccessories(extended,items);}catch(e){bad(e.message);}
 if(!snapshot)return;
 const totals=new Map();
 for(const {item,quantity} of required)totals.set(item.material_id,(totals.get(item.material_id)??0n)+milli(String(quantity)));
 for(const [materialId,quantity] of totals){
  const row=snapshot.rows.find(r=>r.kind==='MATERIAL'&&r.materialId===materialId);
  if(!row||milli(row.plumbingQuantity)<quantity)bad('В исходной смете отсутствуют необходимые количества фитингов или креплений.');
 }
}
export async function verifyCombinedNewLineTx(db,row,line,E,verifiedServiceSourceTx,snapshot){
 const bad=(msg,status=409)=>{throw new E(status,msg);};
 if(MAGISTRAL_WORK_ACTIONS.includes(row.sourceAction)){
  const m=snapshot?.plumbingInputs?.magistrals?.[row.magistralIndex];
  if(!m)bad('Нет исходной магистрали.');
  const item=await verifyMagistralIdentityTx(db,m,E);
  if(row.description!==(row.sourceAction==='MAGISTRAL_INSULATION'?insulationWorkDescription(m,item.name):magistralWorkDescription(m.system,item.name,m.mount))||line.unit!=='м'||line.serviceId||line.relink)bad('Труба магистрали изменилась или недоступна.');
  return {actionCode:null,serviceId:null,serviceSnapshot:null};
 }
 if(row.kind==='WORK'&&row.domain==='heating'){
  const rule=heatingServices[row.cardKey];
  if(line.unit!==rule.quoteUnit||line.relink||line.serviceId&&line.serviceId!==row.serviceId)bad('Связь отопления не совпадает с исходной позицией.');
  const source=await verifiedServiceSourceTx(db,E);
  if(source!=='CLEAN')bad('Текущий каталог отопления не подтверждён.');
  const service=(await db.query("SELECT service_id,service_name,category,action_code,default_unit,status FROM public.mvp_services_catalog WHERE service_id=$1 FOR SHARE",[row.serviceId])).rows[0];
  if(!service||service.status!=='active'||service.service_name!==rule.name||service.action_code!==rule.action||service.default_unit!==rule.unit)bad('Услуга отопления изменилась или архивирована.');
  if(rule.id===null){
   const matches=(await db.query("SELECT service_id FROM public.mvp_services_catalog WHERE status='active' AND category=ANY($1::text[]) AND service_name=$2 FOR SHARE",[['Сантехника','Отопление'],rule.name])).rows;
   if(matches.length!==1||matches[0].service_id!==service.service_id||!['Сантехника','Отопление'].includes(service.category))bad('Новая услуга отопления не подтверждена однозначно.');
  }
  return {actionCode:rule.action,serviceId:service.service_id,serviceSnapshot:{serviceId:service.service_id,serviceName:service.service_name,category:service.category,actionCode:service.action_code,defaultUnit:service.default_unit,source}};
 }
 if(row.kind==='MATERIAL'){
  if(line.serviceId||line.relink||line.unit!==row.unit||!row.manual&&line.description!==row.description)bad('Название, единица или связь материала изменена.');
  if(isPendingBaxiMaterial(row)){
   if(line.unitPriceAMD!==null)bad('Позиция BAXI сохраняется без цены.');
   return {actionCode:null,serviceId:null,serviceSnapshot:null};
  }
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

