// MAT-01 internal purchase service candidate. Not registered in server.mjs.
import {createHash,randomUUID} from 'node:crypto';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
function str(v,max=500){
 if(typeof v!=='string'||!v.trim()||v.length>max)fail(400,'INVALID_TEXT');
 return v;
}
function key(v,max=120){return str(v,max).trim().normalize('NFC');}
function decimal(v,positive=false){
 if(typeof v!=='string'||!/^\d{1,18}(?:\.\d{1,12})?$/.test(v))fail(400,'INVALID_DECIMAL');
 const [whole,fraction='']=v.split('.');
 const n=BigInt(whole)*1000000000000n+BigInt(fraction.padEnd(12,'0'));
 if(positive&&n===0n)fail(400,'INVALID_QUANTITY');
 const f=fraction.replace(/0+$/,'');
 return {n,s:String(BigInt(whole))+(f?'.'+f:'')};
}
const optional=v=>v==null?null:decimal(v);
export function normalizePurchase(raw){
 if(!raw||typeof raw!=='object')fail(400,'INVALID_PURCHASE');
 const supplierId=key(raw.supplierId),date=key(raw.date,10),currency=key(raw.currency,3);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)fail(400,'INVALID_DATE');
 if(!/^[A-Z]{3}$/.test(currency)||!sha(raw.evidenceSha256))fail(400,'INVALID_CURRENCY_OR_EVIDENCE');
 const number=raw.number==null?null:key(raw.number),total=decimal(raw.total);
 if(!Array.isArray(raw.lines)||!raw.lines.length||raw.lines.length>1000)fail(400,'INVALID_LINES');
 const positions=new Set();let sum=0n;
 const lines=raw.lines.map(l=>{
  if(!Number.isSafeInteger(l.position)||l.position<1||l.position>2147483647||positions.has(l.position))fail(400,'INVALID_POSITION');
  positions.add(l.position);
  const originalName=str(l.originalName),purchaseUnit=key(l.purchaseUnit,30);
  const qty=decimal(l.quantity,true),lineTotal=decimal(l.lineTotal),unitPrice=optional(l.unitPrice),discount=optional(l.discount),tax=optional(l.tax);
  const taxTreatment=l.taxTreatment??'UNKNOWN';
  if(!['UNKNOWN','INCLUDED','ADDED','NONE'].includes(taxTreatment))fail(400,'INVALID_TAX_TREATMENT');
  if(taxTreatment==='NONE'&&tax&&tax.n!==0n)fail(400,'INCONSISTENT_TAX');
  if(taxTreatment==='INCLUDED'&&tax&&tax.n>lineTotal.n)fail(400,'INCONSISTENT_TAX');
  if(unitPrice&&discount&&taxTreatment!=='UNKNOWN'&&(taxTreatment!=='ADDED'||tax)){
   const expected=qty.n*unitPrice.n-(discount.n-(taxTreatment==='ADDED'?tax.n:0n))*1000000000000n;
   if(expected!==lineTotal.n*1000000000000n)fail(400,'LINE_TOTAL_REVIEW_REQUIRED');
  }
  const materialId=key(l.materialId);
  if(!/^MAT-[0-9]{4}-[0-9]{4,12}$/.test(materialId))fail(400,'INVALID_MATERIAL_ID');
  const offerId=l.offerId==null?null:key(l.offerId);
  const packRevision=l.packRevision??null;
  if(offerId===null?packRevision!==null:(!Number.isInteger(packRevision)||packRevision<=0||packRevision>2147483647))fail(400,'INVALID_PACK_VERSION');
  sum+=lineTotal.n;
  return {position:l.position,originalName,purchaseUnit,quantity:qty.s,unitPrice:unitPrice?.s??null,discount:discount?.s??null,tax:tax?.s??null,taxTreatment,lineTotal:lineTotal.s,materialId,offerId,packRevision};
 }).sort((a,b)=>a.position-b.position);
 if(sum!==total.n)fail(400,'DOCUMENT_TOTAL_REVIEW_REQUIRED');
 const document={supplierId,date,number,currency,total:total.s,evidenceSha256:raw.evidenceSha256,lines};
 // Mapping is deliberately excluded from document identity; correction of a mapping is not a new purchase.
 const content=hash([supplierId,date,number,currency,total.s,lines.map(l=>[l.position,l.originalName.normalize('NFC').trim(),l.purchaseUnit,l.quantity,l.unitPrice,l.discount,l.tax,l.taxTreatment,l.lineTotal])]);
 return {document,content,payload:hash(document)};
}
export async function commitMaterialPurchase({pool,authorizeOwner,actorId,requestKey,raw,receiptImport=null}){
 if(typeof authorizeOwner!=='function'||await authorizeOwner()!==true)fail(403,'OWNER_REQUIRED');
 const actor=key(actorId);
 if(!uuid(requestKey))fail(400,'INVALID_REQUEST_KEY');
 const {document:d,content,payload:rawPayload}=normalizePurchase(raw);
 const payload=receiptImport?hash([rawPayload,receiptImport.context]):rawPayload;
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const authority=(await c.query("SELECT phase FROM public.mvp_material_authority WHERE id=1 FOR SHARE")).rows[0];
  if(authority?.phase!=='CLEAN')fail(409,'MATERIAL_WRITER_BLOCKED');
  // Serialize only this bounded mutation hot path; no network or other business operations inside.
  await c.query('SELECT pg_advisory_xact_lock(20261202,4801)');
  const prior=(await c.query('SELECT actor_id,operation,payload_sha256,response FROM public.mvp_material_requests WHERE request_key=$1',[requestKey])).rows[0];
  if(prior){
   if(prior.actor_id!==actor||prior.operation!=='purchase_commit'||prior.payload_sha256!==payload)fail(409,'REQUEST_KEY_CONFLICT');
   await c.query('COMMIT');return receiptImport?prior.response:{...prior.response,deduplicated:true};
  }
  if(receiptImport)await receiptImport.validate(c);
  const duplicates=(await c.query(
   'SELECT purchase_id,content_sha256,evidence_sha256,document_number,supplier_id,document_date::text AS document_date FROM public.mvp_material_purchases WHERE evidence_sha256=$1 OR (supplier_id=$2 AND document_date=$3 AND document_number=$4) OR content_sha256=$5',
   [d.evidenceSha256,d.supplierId,d.date,d.number,content])).rows;
  if(duplicates.length){
   if(receiptImport)fail(409,'PURCHASE_ALREADY_REGISTERED_REVIEW');
   const authoritative=duplicates.filter(x=>x.evidence_sha256===d.evidenceSha256||(d.number!==null&&x.supplier_id===d.supplierId&&x.document_date===d.date&&x.document_number===d.number));
   if(authoritative.length!==1||duplicates.length!==1||authoritative[0].content_sha256!==content)fail(409,'DUPLICATE_REVIEW_REQUIRED');
   const existingLines=(await c.query('SELECT position,matched_material_id,offer_id,pack_revision FROM public.mvp_material_purchase_lines WHERE purchase_id=$1 ORDER BY position',[authoritative[0].purchase_id])).rows;
   if(existingLines.length!==d.lines.length||d.lines.some((line,i)=>existingLines[i].position!==line.position||existingLines[i].matched_material_id!==line.materialId||existingLines[i].offer_id!==line.offerId||existingLines[i].pack_revision!==line.packRevision))fail(409,'DUPLICATE_MAPPING_REVIEW_REQUIRED');
   const response={saved:true,purchaseId:authoritative[0].purchase_id,deduplicated:true};
   await c.query("INSERT INTO public.mvp_material_requests(request_key,actor_id,operation,payload_sha256,response) VALUES($1,$2,'purchase_commit',$3,$4)",[requestKey,actor,payload,JSON.stringify(response)]);
   await c.query('COMMIT');return response;
  }
  if(!(await c.query('SELECT 1 FROM public.mvp_material_suppliers WHERE supplier_id=$1',[d.supplierId])).rowCount)fail(400,'UNKNOWN_SUPPLIER');
  const purchaseId=randomUUID();
  await c.query('INSERT INTO public.mvp_material_purchases(purchase_id,supplier_id,document_number,document_date,currency,total,line_count,evidence_sha256,content_sha256,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[purchaseId,d.supplierId,d.number,d.date,d.currency,d.total,d.lines.length,d.evidenceSha256,content,actor]);
  for(const l of d.lines){
   const m=(await c.query('SELECT m.material_id,x.material_id AS canonical_id,x.base_unit,x.status FROM public.mvp_material_identities m JOIN public.mvp_material_identities x ON x.material_id=coalesce(m.redirect_to,m.material_id) WHERE m.material_id=$1 FOR SHARE OF m,x',[l.materialId])).rows[0];
   if(!m||m.status!=='active')fail(409,'MATERIAL_MAPPING_REVIEW_REQUIRED');
   let factor='1';
   if(l.offerId!==null){
    const pack=(await c.query('SELECT v.factor::text FROM public.mvp_material_offers o JOIN public.mvp_material_pack_versions v USING(offer_id) WHERE o.offer_id=$1 AND o.supplier_id=$2 AND o.material_id=$3 AND o.base_unit=$4 AND v.revision=$5 AND v.purchase_unit=$6 AND v.effective_from<=$7 FOR SHARE OF o,v',[l.offerId,d.supplierId,m.canonical_id,m.base_unit,l.packRevision,l.purchaseUnit,d.date])).rows[0];
    if(!pack)fail(409,'PACK_MAPPING_REVIEW_REQUIRED');factor=pack.factor;
   }else if(l.purchaseUnit!==m.base_unit)fail(409,'PACK_MAPPING_REVIEW_REQUIRED');
   await c.query('INSERT INTO public.mvp_material_purchase_lines(purchase_id,supplier_id,position,original_name,matched_material_id,canonical_material_id,base_unit,purchase_unit,quantity,factor,unit_price,discount,tax,tax_treatment,line_total,offer_id,pack_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',[purchaseId,d.supplierId,l.position,l.originalName,m.material_id,m.canonical_id,m.base_unit,l.purchaseUnit,l.quantity,factor,l.unitPrice,l.discount,l.tax,l.taxTreatment,l.lineTotal,l.offerId,l.packRevision]);
  }
  const response={saved:true,purchaseId,deduplicated:false,...(receiptImport?{receiptImport:receiptImport.context}:{})};
  await c.query("INSERT INTO public.mvp_material_requests(request_key,actor_id,operation,payload_sha256,response) VALUES($1,$2,'purchase_commit',$3,$4)",[requestKey,actor,payload,JSON.stringify(response)]);
  await c.query('COMMIT');return response;
 }catch(e){try{await c.query('ROLLBACK');}catch{} throw e;}finally{c.release();}
}
