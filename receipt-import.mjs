// RECEIPT V1: bounded source document adapter; canonical purchase writer only.
import {createHash} from 'node:crypto';
import {packageDigest,packageKey,stable,near} from './bulk-import-contract.mjs';
import {buildMaterialIndex,exactAliasCandidates,normalizeMaterialLookup,resolveMaterialId} from './material-catalog-contract.mjs';
import {readMaterialImportSnapshot} from './material-bulk-import.mjs';
import {normalizePurchase,commitMaterialPurchase} from './material-catalog-purchase.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new E(status,message)};
const hash=x=>createHash('sha256').update(stable(x,E)).digest('hex');
const obj=(x,keys)=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k)))fail(400,'RECEIPT_FIELDS');return x;};
const txt=(v,n=500)=>{if(v==null)return null;if(typeof v!=='string'||!v.trim()||v.length>n||/[\u0000-\u001f\u007f]/u.test(v))fail(400,'RECEIPT_TEXT');return v;};
const dec=(v)=>{if(v==null)return null;if(typeof v!=='string'||!/^\d{1,18}(?:\.\d{1,12})?$/.test(v))fail(400,'RECEIPT_DECIMAL');return v;};
const scale=1000000000000n;
const num=v=>{const [w,f='']=v.split('.');return BigInt(w)*scale+BigInt(f.padEnd(12,'0'));};
const same=(a,b)=>a!=null&&b!=null&&num(a)===num(b);
const uid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const mid=v=>typeof v==='string'&&/^MAT-[0-9]{4}-[0-9]{4,12}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const classes=['systemCode','categoryCode','productType','manufacturingMaterial'];
const cols=['system_code','category_code','product_type','manufacturing_material'];
export function normalizeReceiptPacket(packet){
 const digest=packageDigest(packet,E,'receipts.import');
 if(packet.rows.length!==1)fail(400,'ONE_RECEIPT_PER_FILE');
 const d=obj(packet.rows[0],['date','supplierName','supplierId','number','currency','total','discountTotal','taxTotal','paymentMethod','objectId','evidenceRef','evidenceSha256','financeState','financeTransactionId','lines']);
 const date=txt(d.date,10),currency=txt(d.currency,3),objectId=txt(d.objectId,36),financeTransactionId=txt(d.financeTransactionId,36);
 if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date))fail(400,'RECEIPT_DATE');
 if(currency&&!/^[A-Z]{3}$/.test(currency)||objectId&&!uid(objectId)||financeTransactionId&&!uid(financeTransactionId)||d.evidenceSha256!=null&&!sha(d.evidenceSha256))fail(400,'RECEIPT_REFERENCE');
 const financeState=d.financeState??'unknown';
 if(!['unknown','already_recorded','not_recorded'].includes(financeState)||financeTransactionId&&financeState!=='already_recorded')fail(400,'RECEIPT_FINANCE_STATE');
 if(!Array.isArray(d.lines)||!d.lines.length||d.lines.length>100)fail(400,'RECEIPT_LINES');
 const seen=new Set();
 const lines=d.lines.map(l=>{
  obj(l,['position','originalName','purchaseUnit','quantity','unitPrice','lineTotal','discount','tax','taxTreatment','materialId','supplierSku','barcode',...classes,'attributes']);
  if(!Number.isSafeInteger(l.position)||l.position<1||l.position>2147483647||seen.has(l.position))fail(400,'RECEIPT_POSITION');seen.add(l.position);
  if(l.materialId!=null&&!mid(l.materialId))fail(400,'RECEIPT_MATERIAL_ID');
  const taxTreatment=l.taxTreatment??'UNKNOWN';if(!['UNKNOWN','NONE','INCLUDED','ADDED'].includes(taxTreatment))fail(400,'RECEIPT_TAX');
  const attributes=l.attributes??[];if(!Array.isArray(attributes)||attributes.length>20)fail(400,'RECEIPT_ATTRIBUTES');
  const keys=new Set();
  const attrs=attributes.map(a=>{
   obj(a,['key','type','unit','ordinal','value','evidenceRef']);
   if(typeof a.key!=='string'||!/^[A-Z][A-Z0-9_]{0,79}$/.test(a.key)||!['number','text','boolean'].includes(a.type)||!Number.isInteger(a.ordinal)||a.ordinal<1||a.ordinal>100||typeof a.unit!=='string'||a.unit.length>30||keys.has(a.key+'|'+a.ordinal))fail(400,'RECEIPT_ATTRIBUTE');
   keys.add(a.key+'|'+a.ordinal);
   const value=a.type==='number'?dec(a.value):a.type==='text'?txt(a.value):a.value;
   if(value==null||a.type==='boolean'&&typeof value!=='boolean'||!txt(a.evidenceRef))fail(400,'RECEIPT_ATTRIBUTE_EVIDENCE');
   return {key:a.key,type:a.type,unit:a.unit,ordinal:a.ordinal,value,evidenceRef:a.evidenceRef};
  });
  return {position:l.position,originalName:txt(l.originalName),purchaseUnit:txt(l.purchaseUnit,30),quantity:dec(l.quantity),unitPrice:dec(l.unitPrice),lineTotal:dec(l.lineTotal),discount:dec(l.discount),tax:dec(l.tax),taxTreatment,materialId:l.materialId??null,supplierSku:txt(l.supplierSku,120),barcode:txt(l.barcode,120),...Object.fromEntries(classes.map(k=>[k,txt(l[k],120)])),attributes:attrs};
 }).sort((a,b)=>a.position-b.position);
 return {digest,document:{date,supplierName:txt(d.supplierName),supplierId:txt(d.supplierId,120),number:txt(d.number,120),currency,total:dec(d.total),discountTotal:dec(d.discountTotal),taxTotal:dec(d.taxTotal),paymentMethod:txt(d.paymentMethod,120),objectId,evidenceRef:txt(d.evidenceRef),evidenceSha256:d.evidenceSha256??null,financeState,financeTransactionId,lines}};
}
function choices(raw={}){
 obj(raw,['supplierId','mappings']);const supplierId=txt(raw.supplierId,120),mappings=raw.mappings??[];
 if(!Array.isArray(mappings)||mappings.length>100)fail(400,'RECEIPT_CHOICES');
 const seen=new Set();return {supplierId,mappings:mappings.map(m=>{
  obj(m,['position','materialId','offerId','packRevision']);
  if(!Number.isSafeInteger(m.position)||m.position<1||seen.has(m.position)||!mid(m.materialId))fail(400,'RECEIPT_MAPPING');seen.add(m.position);
  const offerId=txt(m.offerId,120),packRevision=m.packRevision??null;
  if(offerId===null?packRevision!==null:!Number.isInteger(packRevision)||packRevision<1)fail(400,'RECEIPT_PACK');
  return {position:m.position,materialId:m.materialId,offerId,packRevision};
 }).sort((a,b)=>a.position-b.position)};
}
const norm=v=>normalizeMaterialLookup(v);
const eq=(a,b)=>a!=null&&b!=null&&norm(a)===norm(b);
function arithmetic(d){
 const issues=[];let sum=0n,discount=0n,tax=0n,allTotals=true,allDiscount=true,allTax=true;
 for(const l of d.lines){
  const at='LINE_'+l.position+'_';
  if(l.lineTotal===null){allTotals=false;issues.push(at+'TOTAL_MISSING');}else sum+=num(l.lineTotal);
  if(l.discount===null)allDiscount=false;else discount+=num(l.discount);
  if(l.tax===null&&l.taxTreatment!=='NONE')allTax=false;else if(l.tax!==null)tax+=num(l.tax);
  if(l.quantity===null||num(l.quantity)===0n)issues.push(at+'QUANTITY_MISSING_OR_ZERO');
  if(l.unitPrice===null||l.discount===null||l.taxTreatment==='UNKNOWN'||l.taxTreatment==='ADDED'&&l.tax===null)issues.push(at+'ARITHMETIC_INCOMPLETE');
  else if(l.quantity!==null&&l.lineTotal!==null){
   const t=l.tax===null?0n:num(l.tax);
   if(l.taxTreatment==='NONE'&&t!==0n||l.taxTreatment==='INCLUDED'&&t>num(l.lineTotal))issues.push(at+'TAX_CONFLICT');
   if(num(l.quantity)*num(l.unitPrice)-num(l.discount)*scale+(l.taxTreatment==='ADDED'?t*scale:0n)!==num(l.lineTotal)*scale)issues.push(at+'TOTAL_MISMATCH');
  }
 }
 if(d.total===null||!allTotals||sum!==num(d.total))issues.push('DOCUMENT_TOTAL_REVIEW_REQUIRED');
 if(d.discountTotal!==null&&(!allDiscount||discount!==num(d.discountTotal)))issues.push('DOCUMENT_DISCOUNT_REVIEW_REQUIRED');
 if(d.taxTotal!==null&&(!allTax||tax!==num(d.taxTotal)))issues.push('DOCUMENT_TAX_REVIEW_REQUIRED');
 return issues;
}
function specState(l,m,s){
 if(classes.some((k,i)=>l[k]!==null&&m[cols[i]]!==null&&l[k]!==m[cols[i]]))return 'conflict';
 if(classes.some((k,i)=>l[k]!==null&&m[cols[i]]==null))return 'insufficient';
 const attrs=s.attributes.filter(a=>a.material_id===m.material_id),latest=Math.max(0,...attrs.map(a=>a.spec_revision));
 for(const a of l.attributes){
  const b=attrs.find(b=>b.spec_revision===latest&&b.attribute_key===a.key&&b.ordinal===a.ordinal);
  if(!b||b.confidence!=='confirmed')return 'insufficient';
  if(a.type!==b.value_type||a.unit!==b.unit||(a.type==='number'?!same(a.value,b.number_value):a.type==='text'?a.value!==b.text_value:a.value!==b.boolean_value))return 'conflict';
 }
 return 'ok';
}
export function classifyReceipt(packet,s,rawChoices={},context={}){
 const {digest,document:d}=normalizeReceiptPacket(packet),chosen=choices(rawChoices);
 const issues=arithmetic(d);
 for(const k of ['date','supplierName','currency','total','evidenceRef','evidenceSha256'])if(d[k]===null)issues.push('MISSING_'+k);
 if(context.phase!=='CLEAN')issues.push('MATERIAL_WRITER_BLOCKED');
 if(d.objectId&&!context.objectFound)issues.push('OBJECT_NOT_VERIFIED');
 if(d.financeTransactionId&&!context.financeVerified)issues.push('FINANCE_REFERENCE_NOT_VERIFIED');
 const supplierCandidates=s.suppliers.filter(x=>eq(x.name,d.supplierName)).map(x=>({id:x.supplier_id,label:x.name}));
 const selectedSupplier=chosen.supplierId??d.supplierId??(supplierCandidates.length===1?supplierCandidates[0].id:null);
 const supplierId=supplierCandidates.some(x=>x.id===selectedSupplier)?selectedSupplier:null;
 if(!supplierId)issues.push('SUPPLIER_REVIEW_REQUIRED');
 const index=buildMaterialIndex(s.materials.map(m=>({id:m.material_id,unit:m.base_unit,name:m.name,redirectTo:m.redirect_to})));
 const aliases=s.aliases.filter(a=>a.status==='active').map(a=>({materialId:a.material_id,name:a.original_name}));
 const historical=s.aliases.map(a=>({materialId:a.material_id,name:a.original_name}));
 const rows=d.lines.map(l=>{
  const display={position:l.position,index:l.position,name:l.originalName,unit:l.purchaseUnit,quantity:l.quantity,unitPrice:l.unitPrice,lineTotal:l.lineTotal,discount:l.discount,tax:l.tax,taxTreatment:l.taxTreatment,attributes:l.attributes};
  const out=(status,message,options=[],mapping=null)=>({...display,status,message,options,mapping});
  if(!l.originalName||!l.purchaseUnit||l.quantity===null||l.lineTotal===null)return out('insufficient','Недостающие данные позиции');
  const offers=s.offers.filter(o=>o.supplier_id===supplierId);
  const sku=offers.filter(o=>(l.supplierSku||l.barcode)&&(!l.supplierSku||o.supplier_sku===l.supplierSku)&&(!l.barcode||o.barcode===l.barcode));
  if((l.supplierSku||l.barcode)&&!sku.length)return out('insufficient','Артикул или штрихкод не подтверждён каталогом поставщика');
  const exact=[...new Set([...exactAliasCandidates(index,aliases,l.originalName,null),...offers.filter(o=>eq(o.original_name,l.originalName)).map(o=>o.material_id),...sku.map(o=>o.material_id)])].sort();
  const old=exactAliasCandidates(index,historical,l.originalName,null);
  let hinted=null;if(l.materialId){try{hinted=resolveMaterialId(index,l.materialId);}catch{return out('conflict','Неизвестный ID материала');}}
  if(hinted&&!exact.includes(hinted))return out('conflict','ID не подтверждён названием или артикулом');
  if(sku.length&&exact.some(id=>!sku.some(o=>o.material_id===id)))return out('conflict','Артикул и название указывают на разные изделия');
  const similar=[...new Set(s.materials.filter(m=>near(m.name,l.originalName)).map(m=>resolveMaterialId(index,m.material_id)).concat(historical.filter(a=>near(a.name,l.originalName)).map(a=>resolveMaterialId(index,a.materialId))))].sort();
  const ids=exact.length?exact:[...new Set([...old,...similar])].sort();
  if(!ids.length)return out('new','Сначала проверь и создай материал штатным каталогом');
  const options=[];let unknown=false;
  for(const id of ids){
   const m=s.materials.find(x=>x.material_id===id);
   if(!m||m.status!=='active'||m.redirect_to||hinted&&hinted!==id)continue;
   const state=specState(l,m,s);if(state==='insufficient')unknown=true;if(state!=='ok')continue;
   if(m.base_unit===l.purchaseUnit&&!sku.length)options.push({materialId:id,offerId:null,packRevision:null,label:m.name+' · '+m.base_unit});
   for(const o of offers.filter(o=>o.material_id===id&&(!sku.length||sku.some(x=>x.offer_id===o.offer_id)))){
    const packs=s.packs.filter(p=>p.offer_id===o.offer_id&&p.purchase_unit===l.purchaseUnit&&d.date&&p.effective_from<=d.date);
    const latest=packs.sort((a,b)=>b.effective_from.localeCompare(a.effective_from)||b.revision-a.revision)[0];
    if(latest)options.push({materialId:id,offerId:o.offer_id,packRevision:latest.revision,label:m.name+' · '+o.original_name+' · '+latest.factor+' '+m.base_unit+'/'+l.purchaseUnit});
   }
  }
  if(!options.length)return out(unknown?'insufficient':'conflict','Единица, статус или характеристики требуют уточнения');
  const selected=chosen.mappings.find(x=>x.position===l.position);
  const match=selected&&options.find(o=>o.materialId===selected.materialId&&o.offerId===selected.offerId&&o.packRevision===selected.packRevision);
  if(selected&&!match)return out('conflict','Выбранное сопоставление больше не допустимо',options);
  const automatic=exact.length===1&&options.length===1&&!selected&&old.every(x=>x===exact[0]);
  const mapping=match??(automatic?options[0]:null);
  return out(mapping?'existing':'possible_match',mapping?'Проверь сопоставление':'Выбери подтверждённое совпадение',options,mapping);
 });
 if(chosen.mappings.some(x=>!d.lines.some(l=>l.position===x.position)))fail(400,'UNKNOWN_MAPPING_POSITION');
 const ready=issues.length===0&&rows.every(x=>x.status==='existing'&&x.mapping);
 const raw=ready?{supplierId,date:d.date,number:d.number,currency:d.currency,total:d.total,evidenceSha256:d.evidenceSha256,lines:d.lines.map((l,i)=>({position:l.position,originalName:l.originalName,purchaseUnit:l.purchaseUnit,quantity:l.quantity,unitPrice:l.unitPrice,lineTotal:l.lineTotal,discount:l.discount,tax:l.tax,taxTreatment:l.taxTreatment,materialId:rows[i].mapping.materialId,offerId:rows[i].mapping.offerId,packRevision:rows[i].mapping.packRevision}))}:null;
 if(raw)normalizePurchase(raw);
 return {state:'preview',packageDigest:digest,previewDigest:hash({digest,chosen,s,context}),ready,issues,rows,supplierCandidates,supplierId,summary:{date:d.date,supplierName:d.supplierName,number:d.number,currency:d.currency,total:d.total,discountTotal:d.discountTotal,taxTotal:d.taxTotal,paymentMethod:d.paymentMethod,objectId:d.objectId,evidenceRef:d.evidenceRef,financeState:d.financeState,financeReview:context.financeReview??'NOT_VERIFIED',financeWrite:'DISABLED'},raw,chosen};
}
async function bounded(c,sql,limit){const q=(await c.query(sql+' LIMIT '+(limit+1))).rows;if(q.length>limit)fail(409,'RECEIPT_LOOKUP_LIMIT');return q;}
async function review(c,packet,rawChoices){
 const {document:d}=normalizeReceiptPacket(packet);
 const phase=(await c.query('SELECT phase FROM public.mvp_material_authority WHERE id=1')).rows[0]?.phase;
 const s=await readMaterialImportSnapshot(c,E);
 s.suppliers=await bounded(c,'SELECT supplier_id,name FROM public.mvp_material_suppliers ORDER BY supplier_id',5000);
 s.offers=await bounded(c,'SELECT offer_id,supplier_id,material_id,supplier_sku,barcode,original_name FROM public.mvp_material_offers ORDER BY offer_id',20000);
 s.packs=await bounded(c,'SELECT offer_id,revision,purchase_unit,factor::text,effective_from::text FROM public.mvp_material_pack_versions ORDER BY offer_id,revision',30000);
 let objectFound=false,financeVerified=false,financeReview='NOT_VERIFIED';
 if(d.objectId)objectFound=(await c.query('SELECT 1 FROM public.mvp_objects WHERE id=$1',[d.objectId])).rowCount===1;
 const financeExists=(await c.query("SELECT to_regclass('mvp_finance_native.transactions') IS NOT NULL AS present")).rows[0].present;
 if(financeExists&&d.date&&d.currency&&d.total!==null){
  const matches=(await c.query("SELECT finance_transaction_id::text AS id,object_id::text AS object_id,normalized->>'amountOriginal' AS amount,normalized->>'currencyOriginal' AS currency,normalized->>'category' AS category FROM mvp_finance_native.transactions WHERE transaction_date_key=$1 AND status='active' AND operation_type='EXPENSE' AND normalized->>'currencyOriginal'=$2 AND normalized->>'category' IN ('materials','client_material_purchase') ORDER BY finance_transaction_id LIMIT 501",[d.date,d.currency])).rows;
  const exact=matches.filter(x=>typeof x.amount==='string'&&/^\d{1,18}(?:\.\d{1,12})?$/.test(x.amount)&&same(x.amount,d.total)&&(!d.objectId||x.object_id===d.objectId));
  financeVerified=!!d.financeTransactionId&&matches.length<=500&&exact.some(x=>x.id===d.financeTransactionId);
  financeReview=financeVerified?'REFERENCE_MATCHED_NOT_LINKED':exact.length||matches.length>500?'POSSIBLE_EXISTING_EXPENSE':'NO_MATCH_NOT_PROOF';
 }
 const v=classifyReceipt(packet,s,rawChoices,{phase,objectFound,financeVerified,financeReview});
 // Existing purchase identity check is advisory here; canonical writer repeats it under its lock.
 if(v.raw){
  const {document,content}=normalizePurchase(v.raw);
  const duplicates=(await c.query('SELECT purchase_id::text AS purchase_id FROM public.mvp_material_purchases WHERE evidence_sha256=$1 OR (supplier_id=$2 AND document_date=$3 AND document_number=$4) OR content_sha256=$5 ORDER BY purchase_id LIMIT 2',[document.evidenceSha256,document.supplierId,document.date,document.number,content])).rows;
  if(duplicates.length){v.ready=false;v.issues.push('PURCHASE_ALREADY_REGISTERED_REVIEW');v.existingPurchaseIds=duplicates.map(x=>x.purchase_id);}
  v.previewDigest=hash({preview:v.previewDigest,duplicates});
 }
 return v;
}
export async function receiptImport({pool,authorizeOwner,actorId,mode,body}){
 if(typeof authorizeOwner!=='function'||await authorizeOwner()!==true||typeof actorId!=='string'||!actorId)fail(403,'OWNER_REQUIRED');
 obj(body,['packet','choices','previewDigest']);
 if(!['preview','confirm'].includes(mode))fail(400,'RECEIPT_MODE');
 const {digest}=normalizeReceiptPacket(body.packet),key=packageKey('receipt:'+digest,'RECEIPTS'),selection=choices(body.choices);
 const c=await pool.connect();let v;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  if((await c.query('SELECT phase FROM public.mvp_material_authority WHERE id=1')).rows[0]?.phase!=='CLEAN')fail(409,'MATERIAL_WRITER_BLOCKED');
  const old=(await c.query('SELECT actor_id,operation,response FROM public.mvp_material_requests WHERE request_key=$1',[key])).rows[0];
  if(old){
   const x=old.response?.receiptImport;
   if(old.actor_id!==actorId||old.operation!=='purchase_commit'||x?.packageDigest!==digest)fail(409,'RECEIPT_KEY_CONFLICT');
   if(mode==='confirm'&&hash(selection)!==hash(x.choices))fail(409,'RECEIPT_MAPPING_ALREADY_SAVED');
   await c.query('COMMIT');return {state:'imported',receipt:old.response};
  }
  v=await review(c,body.packet,selection);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 if(mode==='preview'){const {raw,chosen,...result}=v;return result;}
 if(!v.ready||!sha(body.previewDigest)||v.previewDigest!==body.previewDigest)fail(409,'RECEIPT_PREVIEW_REVIEW_REQUIRED');
 const context={kind:'receipt_import_v1',packageDigest:digest,previewDigest:v.previewDigest,packet:body.packet,choices:selection,financeReview:v.summary.financeReview,financeWrite:'DISABLED'};
 const result=await commitMaterialPurchase({pool,authorizeOwner,actorId,requestKey:key,raw:v.raw,receiptImport:{context,validate:async db=>{
  const fresh=await review(db,body.packet,selection);
  if(!fresh.ready||fresh.previewDigest!==v.previewDigest)fail(409,'RECEIPT_PREVIEW_CHANGED');
 }}});
 return {state:'imported',receipt:result};
}
