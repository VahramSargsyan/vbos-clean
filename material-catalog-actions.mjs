// MAT-01 owner catalog mutations. One transaction/lock/request ledger shared with purchases.
import {createHash,randomUUID} from 'node:crypto';
import {normalizeMaterialLookup} from './material-catalog-contract.mjs';
import {applyMaterialRecipeProposal} from './material-catalog-recipe.mjs';
import {packageDigest,packageKey,selection,near} from './bulk-import-contract.mjs';
import {classifyMaterials,readMaterialImportSnapshot,normalizeImportRow} from './material-bulk-import.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const mid=/^MAT-[0-9]{4}-[0-9]{4,12}$/;
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const digest=v=>createHash('sha256').update(stable(v)).digest('hex');
const txt=(v,max=120)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail(400,'INVALID_TEXT');return v.trim().normalize('NFC');};
const opt=(v,max=120)=>v==null||v===''?null:txt(v,max);
const revision=v=>{if(!Number.isInteger(v)||v<0||v>=2147483647)fail(400,'INVALID_REVISION');return v;};
const id=v=>{if(typeof v!=='string'||!mid.test(v))fail(400,'INVALID_MATERIAL_ID');return v;};
const evidence=v=>txt(v,500);
const own=(o,k)=>Object.hasOwn(o,k);
const object=v=>{if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'INVALID_PAYLOAD');return v;};
const fields=['systemCode','categoryCode','productType','manufacturingMaterial'];
function classification(p){
 return Object.fromEntries(fields.map(k=>[k,opt(p[k])]));
}
function decimal(v,positive=false){
 if(typeof v!=='string'||!/^[-]?\d{1,18}(?:\.\d{1,12})?$/.test(v)||positive&&(v.startsWith('-')||!/[1-9]/.test(v)))fail(400,'INVALID_DECIMAL');
 return v;
}
function date(v){
 v=txt(v,10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)fail(400,'INVALID_DATE');
 return v;
}
function attributes(input){
 if(!Array.isArray(input)||input.length<1||input.length>100)fail(400,'INVALID_ATTRIBUTES');
 const seen=new Set();
 return input.map(raw=>{
  const a=object(raw),key=txt(a.key,80),type=a.type,unit=a.unit==null?'':typeof a.unit==='string'?a.unit.trim():fail(400,'INVALID_ATTRIBUTE_UNIT'),ordinal=a.ordinal??1,confidence=a.confidence;
  if(!/^[A-Z][A-Z0-9_]{0,79}$/.test(key)||!['number','text','boolean'].includes(type)||unit.length>30||!Number.isInteger(ordinal)||ordinal<1||ordinal>100||!['confirmed','proposed','unknown'].includes(confidence)||seen.has(key+'|'+ordinal))fail(400,'INVALID_ATTRIBUTE');
  seen.add(key+'|'+ordinal);
  let value=null;
  if(confidence==='unknown'){if(a.value!=null)fail(400,'UNKNOWN_ATTRIBUTE_HAS_VALUE');}
  else if(type==='number')value=decimal(a.value);
  else if(type==='text')value=txt(a.value,500);
  else {if(typeof a.value!=='boolean')fail(400,'INVALID_BOOLEAN_ATTRIBUTE');value=a.value;}
  return {key,type,unit,ordinal,confidence,value,evidenceRef:confidence==='unknown'?null:evidence(a.evidenceRef)};
 });
}
const normalize=(type,p)=>{
 p=object(p);
 const e=evidence(p.evidenceRef);
 if(type==='material_create')return {name:txt(p.name,500),baseUnit:txt(p.baseUnit,30),...classification(p),distinctReason:opt(p.distinctReason,500),evidenceRef:e};
 if(type==='material_update'){
  if(own(p,'baseUnit')||own(p,'redirectTo')||own(p,'status'))fail(400,'IDENTITY_FIELDS_IMMUTABLE');
  const patch={};if(own(p,'name'))patch.name=txt(p.name,500);
  for(const k of fields)if(own(p,k))patch[k]=opt(p[k]);
  if(!Object.keys(patch).length)fail(400,'EMPTY_PATCH');
  return {materialId:id(p.materialId),revision:revision(p.revision),patch,distinctReason:opt(p.distinctReason,500),evidenceRef:e};
 }
 if(type==='alias_add')return {materialId:id(p.materialId),revision:revision(p.revision),name:txt(p.name,500),languageCode:opt(p.languageCode,16),evidenceRef:e};
 if(type==='spec_add')return {materialId:id(p.materialId),revision:revision(p.revision),attributes:attributes(p.attributes),evidenceRef:e};
 if(type==='supplier_create'||type==='manufacturer_create')return {name:txt(p.name,500),externalIdentity:type==='supplier_create'?opt(p.externalIdentity):null,distinctReason:opt(p.distinctReason,500),evidenceRef:e};
 if(type==='variant_create')return {...(p.inventoryRevision===undefined?{}:{inventoryRevision:revision(p.inventoryRevision)}),materialId:id(p.materialId),name:txt(p.name,500),manufacturerId:opt(p.manufacturerId),manufacturerCode:opt(p.manufacturerCode),barcode:opt(p.barcode),evidenceRef:e};
 if(type==='offer_create')return {variantId:txt(p.variantId),supplierId:txt(p.supplierId),sku:opt(p.sku),originalName:txt(p.originalName,500),barcode:opt(p.barcode),evidenceRef:e};
 if(type==='pack_add')return {offerId:txt(p.offerId),expectedRevision:revision(p.expectedRevision),purchaseUnit:txt(p.purchaseUnit,30),factor:decimal(p.factor,true),effectiveFrom:date(p.effectiveFrom),evidenceRef:e};
 if(type==='proposal_draft'){
  const proposalType=p.proposalType;
  if(!['MATERIAL','ALIAS','SPEC','RECIPE_LINK','RECIPE_COMPONENT','RECIPE_NORM','DUPLICATE'].includes(proposalType))fail(400,'INVALID_PROPOSAL_TYPE');
  const raw=object(p.payload);
  const op={MATERIAL:'material_create',ALIAS:'alias_add',SPEC:'spec_add'}[proposalType];
  let payload,materialId=null,cardKey=null,baseRevision=null;
  if(op){
   payload=normalize(op,{...raw,evidenceRef:e});
   materialId=payload.materialId??null;baseRevision=payload.revision??null;
  }else if(proposalType.startsWith('RECIPE_')){
   cardKey=txt(p.cardKey,64);baseRevision=revision(p.baseRevision);
   if(!/^(?:WC|WASH|SH|SH\+|BATH|JAC|KIT|WM|WMETER|I-HG|INSTALL|BAXI|USR:[0-9a-f-]{36})$/.test(cardKey))fail(400,'INVALID_CARD_KEY');
   materialId=id(p.materialId);
   // Draft only. Purchase evidence alone is not consumption evidence.
   payload={description:txt(raw.description,2000),workEvidenceRef:opt(raw.workEvidenceRef,500),proposedQuantity:raw.proposedQuantity==null?null:decimal(raw.proposedQuantity,true),sourceLineId:opt(raw.sourceLineId,500),section:opt(raw.section,80)};
  }else{
   materialId=id(p.materialId);baseRevision=revision(p.baseRevision);payload={otherMaterialId:id(raw.otherMaterialId),targetRevision:revision(raw.targetRevision),reason:txt(raw.reason,500)};
   if(materialId===payload.otherMaterialId)fail(400,'SAME_ID');
  }
  return {proposalType,payload,materialId,cardKey,baseRevision,evidenceRef:e};
 }
 if(type==='proposal_reject'||type==='proposal_apply'){
  if(typeof p.proposalId!=='string'||!uuid.test(p.proposalId)||typeof p.proposalDigest!=='string'||!/^[a-f0-9]{64}$/.test(p.proposalDigest)||p.confirmed!==true)fail(400,'EXPLICIT_PROPOSAL_CONFIRMATION_REQUIRED');
  return {proposalId:p.proposalId,proposalDigest:p.proposalDigest,evidenceRef:e};
 }
 fail(400,'UNKNOWN_CATALOG_ACTION');
};
async function material(c,materialId,rev=null){
 const x=(await c.query('SELECT * FROM public.mvp_material_identities WHERE material_id=$1 FOR UPDATE',[materialId])).rows[0];
 if(!x||x.status!=='active'||!x.is_canonical)fail(409,'ACTIVE_CANONICAL_MATERIAL_REQUIRED');
 if(rev!==null&&x.revision!==rev)fail(409,'STALE_MATERIAL_REVISION');
 return x;
}
async function duplicateName(c,name,unit,except,reason){
 const rows=(await c.query("SELECT material_id,name FROM public.mvp_material_identities WHERE base_unit=$1 AND status<>'redirect' AND material_id<>$2",[unit,except??''])).rows;
 const k=normalizeMaterialLookup(name);
 if(rows.some(x=>normalizeMaterialLookup(x.name)===k)&&!reason)fail(409,'POTENTIAL_DUPLICATE_REVIEW_REQUIRED');
}
async function insertAlias(c,materialId,name,languageCode,e){
 const k=normalizeMaterialLookup(name);
 const existing=(await c.query("SELECT alias_id FROM public.mvp_material_aliases WHERE material_id=$1 AND lookup_key=$2 AND status='active' ORDER BY alias_id LIMIT 1",[materialId,k])).rows[0];
 if(existing)return existing.alias_id;
 const aliasId='MAL-NATIVE-'+randomUUID();
 await c.query("INSERT INTO public.mvp_material_aliases(alias_id,material_id,original_name,lookup_key,language_code,origin,evidence_ref) VALUES($1,$2,$3,$4,$5,'OWNER',$6)",[aliasId,materialId,name,k,languageCode,e]);
 return aliasId;
}
async function bump(c,m){
 return (await c.query('UPDATE public.mvp_material_identities SET revision=revision+1,updated_at=now() WHERE material_id=$1 RETURNING *',[m.material_id])).rows[0];
}
async function apply(c,type,p,actor){
 if(type==='material_create'){
  await duplicateName(c,p.name,p.baseUnit,null,p.distinctReason);
  const year=Number((await c.query("SELECT extract(year FROM now() AT TIME ZONE 'Asia/Yerevan')::int AS y")).rows[0].y);
  const current=(await c.query('SELECT last_value::text FROM public.mvp_material_sequences WHERE year=$1 FOR UPDATE',[year])).rows[0];
  const max=(await c.query("SELECT coalesce(max(split_part(material_id,'-',3)::bigint),0)::text AS n FROM public.mvp_material_identities WHERE split_part(material_id,'-',2)=$1",[String(year)])).rows[0].n;
  if((!current&&BigInt(max)>0n)||(current&&BigInt(current.last_value)<BigInt(max)))fail(409,'MATERIAL_COUNTER_DRIFT');
  const n=BigInt(current?.last_value??'0')+1n;
  if(n>999999999999n)fail(409,'MATERIAL_COUNTER_EXHAUSTED');
  await c.query('INSERT INTO public.mvp_material_sequences(year,last_value) VALUES($1,$2) ON CONFLICT(year) DO UPDATE SET last_value=EXCLUDED.last_value',[year,String(n)]);
  const materialId='MAT-'+year+'-'+String(n).padStart(4,'0');
  const row=(await c.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,system_code,category_code,product_type,manufacturing_material,status,origin) VALUES($1,$2,$3,$4,$5,$6,$7,'active','OWNER') RETURNING *",[materialId,p.name,p.baseUnit,...fields.map(k=>p[k])])).rows[0];
  const aliasId=await insertAlias(c,materialId,p.name,null,p.evidenceRef);
  return {entityId:materialId,materialId,revision:row.revision,before:null,after:{material:row,aliasId,distinctReason:p.distinctReason}};
 }
 if(['material_update','alias_add','spec_add'].includes(type)){
  const old=await material(c,p.materialId,p.revision);let row,detail={};
  if(type==='material_update'){
   const patch=p.patch,name=patch.name??old.name;
   await duplicateName(c,name,old.base_unit,old.material_id,p.distinctReason);
   const columns=['system_code','category_code','product_type','manufacturing_material'];
   const vals=fields.map((k,i)=>own(patch,k)?patch[k]:old[columns[i]]);
   // Retain previous display name and new name; never rewrite legacy_record or unit.
   const oldAlias=await insertAlias(c,old.material_id,old.name,null,p.evidenceRef);
   const newAlias=await insertAlias(c,old.material_id,name,null,p.evidenceRef);
   row=(await c.query('UPDATE public.mvp_material_identities SET name=$2,system_code=$3,category_code=$4,product_type=$5,manufacturing_material=$6,revision=revision+1,updated_at=now() WHERE material_id=$1 RETURNING *',[old.material_id,name,...vals])).rows[0];
   detail={oldAlias,newAlias,distinctReason:p.distinctReason};
  }else if(type==='alias_add'){
   const aliasId=await insertAlias(c,old.material_id,p.name,p.languageCode,p.evidenceRef);
   row=await bump(c,old);detail={aliasId,name:p.name,languageCode:p.languageCode};
  }else{
   const specId='MSP-NATIVE-'+randomUUID();
   const next=(await c.query('SELECT coalesce(max(revision),0)+1 AS n FROM public.mvp_material_specs WHERE material_id=$1',[old.material_id])).rows[0].n;
   await c.query("INSERT INTO public.mvp_material_specs(spec_id,material_id,revision,origin) VALUES($1,$2,$3,'OWNER')",[specId,old.material_id,next]);
   for(const a of p.attributes){
    const types=(await c.query('SELECT value_type,unit FROM public.mvp_material_attribute_types WHERE attribute_key=$1',[a.key])).rows;
    if(types.length&&types.some(t=>t.value_type!==a.type||t.unit!==a.unit))fail(409,'ATTRIBUTE_CONTRACT_CONFLICT');
    await c.query('INSERT INTO public.mvp_material_attribute_types VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[a.key,a.type,a.unit]);
    await c.query('INSERT INTO public.mvp_material_attributes(spec_id,attribute_key,value_type,unit,ordinal,confidence,number_value,text_value,boolean_value,evidence_ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[specId,a.key,a.type,a.unit,a.ordinal,a.confidence,a.type==='number'?a.value:null,a.type==='text'?a.value:null,a.type==='boolean'?a.value:null,a.evidenceRef]);
   }
   row=await bump(c,old);detail={specId,specRevision:next,attributes:p.attributes};
  }
  return {entityId:old.material_id,materialId:old.material_id,revision:row.revision,before:old,after:{material:row,...detail}};
 }
 if(type==='supplier_create'||type==='manufacturer_create'){
  const supplier=type==='supplier_create',table=supplier?'suppliers':'manufacturers',col=supplier?'supplier_id':'manufacturer_id';
  const existing=(await c.query('SELECT name FROM public.mvp_material_'+table)).rows;
  if(existing.some(x=>normalizeMaterialLookup(x.name)===normalizeMaterialLookup(p.name))&&!p.distinctReason)fail(409,'POTENTIAL_DUPLICATE_REVIEW_REQUIRED');
  const entityId=(supplier?'SUP-':'MFR-')+randomUUID();
  const row=supplier?(await c.query("INSERT INTO public.mvp_material_suppliers(supplier_id,name,origin,external_identity) VALUES($1,$2,'OWNER',$3) RETURNING *",[entityId,p.name,p.externalIdentity])).rows[0]:(await c.query("INSERT INTO public.mvp_material_manufacturers(manufacturer_id,name,origin) VALUES($1,$2,'OWNER') RETURNING *",[entityId,p.name])).rows[0];
  return {entityId,before:null,after:{record:row,distinctReason:p.distinctReason},[supplier?'supplierId':'manufacturerId']:row[col]};
 }
 if(type==='variant_create'){
  const m=await material(c,p.materialId,p.inventoryRevision??null),variantId='VAR-'+randomUUID();
  if(p.inventoryRevision!==undefined){
   // Serialized with all native catalog actions. Never guess which existing SKU was meant.
   const variants=await c.query('SELECT name FROM public.mvp_material_variants WHERE material_id=$1 AND manufacturer_id IS NOT DISTINCT FROM $2',[m.material_id,p.manufacturerId]);
   if(variants.rows.some(v=>normalizeMaterialLookup(v.name)===normalizeMaterialLookup(p.name)))fail(409,'VARIANT_ALREADY_EXISTS');
  }
  const row=(await c.query("INSERT INTO public.mvp_material_variants(variant_id,material_id,base_unit,manufacturer_id,name,manufacturer_code,barcode,origin) VALUES($1,$2,$3,$4,$5,$6,$7,'OWNER') RETURNING *",[variantId,m.material_id,m.base_unit,p.manufacturerId,p.name,p.manufacturerCode,p.barcode])).rows[0];
  return {entityId:variantId,variantId,materialId:m.material_id,before:null,after:row};
 }
 if(type==='offer_create'){
  const v=(await c.query('SELECT * FROM public.mvp_material_variants WHERE variant_id=$1 FOR SHARE',[p.variantId])).rows[0];
  if(!v)fail(404,'VARIANT_NOT_FOUND');await material(c,v.material_id);
  const offerId='OFF-'+randomUUID();
  const row=(await c.query('INSERT INTO public.mvp_material_offers(offer_id,supplier_id,variant_id,material_id,base_unit,supplier_sku,original_name,barcode) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[offerId,p.supplierId,p.variantId,v.material_id,v.base_unit,p.sku,p.originalName,p.barcode])).rows[0];
  return {entityId:offerId,offerId,materialId:v.material_id,before:null,after:row};
 }
 if(type==='pack_add'){
  const offer=(await c.query('SELECT * FROM public.mvp_material_offers WHERE offer_id=$1 FOR UPDATE',[p.offerId])).rows[0];
  if(!offer)fail(404,'OFFER_NOT_FOUND');await material(c,offer.material_id);
  const current=(await c.query('SELECT revision,effective_from::text FROM public.mvp_material_pack_versions WHERE offer_id=$1 ORDER BY revision DESC LIMIT 1',[p.offerId])).rows[0];
  if((current?.revision??0)!==p.expectedRevision)fail(409,'STALE_PACK_REVISION');
  if(current&&p.effectiveFrom<current.effective_from)fail(409,'PACK_EFFECTIVE_DATE_REVIEW_REQUIRED');
  const row=(await c.query('INSERT INTO public.mvp_material_pack_versions(offer_id,revision,purchase_unit,factor,evidence_ref,effective_from) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[p.offerId,p.expectedRevision+1,p.purchaseUnit,p.factor,p.evidenceRef,p.effectiveFrom])).rows[0];
  return {entityId:p.offerId,offerId:p.offerId,packRevision:row.revision,materialId:offer.material_id,before:current??null,after:row};
 }
 if(type==='proposal_draft'){
  if(p.materialId)await material(c,p.materialId,p.proposalType.startsWith('RECIPE_')?null:p.baseRevision);
  if(p.proposalType==='DUPLICATE')await material(c,p.payload.otherMaterialId,p.payload.targetRevision);
  const proposalId=randomUUID();
  const row=(await c.query('INSERT INTO public.mvp_material_proposals(proposal_id,proposal_type,material_id,card_key,base_revision,payload,evidence_ref,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[proposalId,p.proposalType,p.materialId,p.cardKey,p.baseRevision,JSON.stringify(p.payload),p.evidenceRef,actor])).rows[0];
  return {entityId:proposalId,proposalId,proposalDigest:proposalDigest(row),materialId:p.materialId,before:null,after:row};
 }
 if(type==='proposal_reject'||type==='proposal_apply'){
  const old=(await c.query('SELECT * FROM public.mvp_material_proposals WHERE proposal_id=$1 FOR UPDATE',[p.proposalId])).rows[0];
  if(!old||old.status!=='DRAFT'||proposalDigest(old)!==p.proposalDigest)fail(409,'STALE_PROPOSAL');
  let applied=null;
  if(type==='proposal_apply'){
   const op={MATERIAL:'material_create',ALIAS:'alias_add',SPEC:'spec_add'}[old.proposal_type];
   if(op)applied=await apply(c,op,old.payload,actor);
   else if(old.proposal_type.startsWith('RECIPE_'))applied=await applyMaterialRecipeProposal(c,old);
   else if(old.proposal_type==='DUPLICATE'){
    const from=await material(c,old.material_id,old.base_revision),to=await material(c,old.payload.otherMaterialId,old.payload.targetRevision);
    if(from.base_unit!==to.base_unit)fail(409,'DUPLICATE_UNIT_CONFLICT');
    // Never reparent existing variants/offers or inbound historical redirects implicitly.
    const dependent=(await c.query("SELECT EXISTS(SELECT 1 FROM public.mvp_material_identities WHERE redirect_to=$1) OR EXISTS(SELECT 1 FROM public.mvp_material_variants WHERE material_id=$1) AS blocked",[from.material_id])).rows[0];
    if(dependent.blocked)fail(409,'DUPLICATE_DEPENDENCIES_REQUIRE_REVIEW');
    const updated=(await c.query("UPDATE public.mvp_material_identities SET status='redirect',redirect_to=$2,revision=revision+1,updated_at=now() WHERE material_id=$1 RETURNING *",[from.material_id,to.material_id])).rows[0];
    applied={materialId:from.material_id,canonicalMaterialId:to.material_id,before:from,after:updated,targetRevision:to.revision};
   }else fail(409,'UNKNOWN_PROPOSAL_TYPE');
  }
  const row=(await c.query('UPDATE public.mvp_material_proposals SET status=$2,reviewed_by=$3,reviewed_at=now() WHERE proposal_id=$1 RETURNING *',[p.proposalId,applied?'APPLIED':'REJECTED',actor])).rows[0];
  return {entityId:p.proposalId,proposalId:p.proposalId,materialId:applied?.materialId??old.material_id,proposalStatus:row.status,before:old,after:{proposal:row,applied}};
 }
 fail(400,'UNKNOWN_CATALOG_ACTION');
}
export function proposalDigest(row){
 return digest({proposalId:row.proposal_id,proposalType:row.proposal_type,materialId:row.material_id,cardKey:row.card_key,baseRevision:row.base_revision,payload:row.payload,evidenceRef:row.evidence_ref,createdBy:row.created_by,status:row.status});
}
class ImportError extends Error{constructor(status,message){super(message);this.status=status;}}
async function catalogTransaction(pool,work){
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query("SET LOCAL lock_timeout='5s'");
  const a=(await c.query('SELECT phase FROM public.mvp_material_authority WHERE id=1 FOR SHARE')).rows[0];
  if(a?.phase!=='CLEAN')fail(409,'MATERIAL_WRITER_BLOCKED');
  await c.query('SELECT pg_advisory_xact_lock(20261202,4801)');
  const result=await work(c);await c.query('COMMIT');return result;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});if(e.code==='23505'||e.code==='23503'||e.code==='23514')fail(409,'MATERIAL_CONSTRAINT_CONFLICT');throw e;}finally{c.release();}
}
export async function materialCatalogAction({pool,authorizeOwner,actorId,requestKey,type,payload}){
 if(typeof authorizeOwner!=='function'||await authorizeOwner()!==true)fail(403,'OWNER_REQUIRED');
 if(typeof requestKey!=='string'||!uuid.test(requestKey))fail(400,'INVALID_REQUEST_KEY');
 const actor=txt(actorId),p=normalize(type,payload);
 return catalogTransaction(pool,c=>actionInTransaction(c,actor,requestKey,type,p));
}
// Single canonical action executor; both individual actions and confirmed bulk use it.
async function actionInTransaction(c,actor,requestKey,type,p){
 const checksum=digest({type,p});
  const old=(await c.query('SELECT actor_id,operation,payload_sha256,response FROM public.mvp_material_requests WHERE request_key=$1',[requestKey])).rows[0];
  if(old){
   if(old.actor_id!==actor||old.operation!=='catalog_action'||old.payload_sha256!==checksum)fail(409,'REQUEST_KEY_CONFLICT');
   return {...old.response,deduplicated:true};
  }
  const result=await apply(c,type,p,actor),{before,after,...summary}=result;
  const response={saved:true,...summary,deduplicated:false};
  await c.query("INSERT INTO public.mvp_material_requests(request_key,actor_id,operation,payload_sha256,response) VALUES($1,$2,'catalog_action',$3,$4)",[requestKey,actor,checksum,JSON.stringify(response)]);
  await c.query('INSERT INTO public.mvp_material_catalog_events(request_key,action,entity_id,material_id,actor_id,evidence_ref,before_state,after_state) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[requestKey,type,result.entityId,result.materialId??null,actor,p.evidenceRef,before===null?null:JSON.stringify(before),JSON.stringify(after)]);
 return response;
}
// Voice reads expose only bounded identities, never offers, prices, receipts or stock.
async function voiceSnapshot(c){
 const take=async(sql,n)=>{const r=(await c.query(sql+' LIMIT '+(n+1))).rows;if(r.length>n)fail(409,'CATALOG_LIMIT_REQUIRES_REVIEW');return r;};
 return {
  materials:await take('SELECT material_id,name,base_unit,status,redirect_to,revision FROM public.mvp_material_identities ORDER BY material_id',5000),
  aliases:await take('SELECT material_id,original_name FROM public.mvp_material_aliases ORDER BY alias_id',20000),
  makers:await take('SELECT manufacturer_id,name FROM public.mvp_material_manufacturers ORDER BY manufacturer_id',5000),
  variants:await take('SELECT variant_id,material_id,base_unit,manufacturer_id,name,manufacturer_code,barcode FROM public.mvp_material_variants ORDER BY variant_id',10000)
 };
}
const voiceNorm=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const voiceNear=(a,b)=>near(voiceNorm(a),voiceNorm(b));
const capped=x=>({items:x.slice(0,20),truncated:x.length>20});
function voicePreview(s,p){
 const blocks=[],matches=[];
 const block=x=>{if(!blocks.includes(x))blocks.push(x);};
 if(p.action==='material_create'){
  // Reuse existing units; whitelist common exact units for empty/novel catalog.
  if(!s.materials.some(x=>x.base_unit===p.baseUnit)&&!['шт','м','кг','л','м²','м³','компл','упак','рулон'].includes(p.baseUnit))block('UNKNOWN_BASE_UNIT');
  const byId=new Map(s.materials.map(x=>[x.material_id,x]));
  for(const a of [...s.materials.map(m=>({material_id:m.material_id,original_name:m.name})),...s.aliases])if(voiceNear(a.original_name,p.name)){
   const m=byId.get(a.material_id),r=byId.get(m?.redirect_to??m?.material_id);
   if(r&&!matches.some(x=>x.material_id===r.material_id))matches.push(r);
  }
  if(matches.length)block('POTENTIAL_MATERIAL_DUPLICATE');
  const words=' '+voiceNorm(p.name)+' ';
  if(s.makers.some(m=>words.includes(' '+voiceNorm(m.name)+' ')))block('BRAND_IN_CANONICAL_NAME');
 }else if(p.action==='manufacturer_create'){
  matches.push(...s.makers.filter(x=>voiceNear(x.name,p.name)));
  if(matches.length)block('POTENTIAL_MANUFACTURER_DUPLICATE');
 }else{
  const m=s.materials.find(x=>x.material_id===p.materialId);
  if(!m||m.status!=='active'||m.redirect_to)block('ACTIVE_CANONICAL_MATERIAL_REQUIRED');
  if(m&&(m.revision!==p.revision||m.base_unit!==p.baseUnit))block('STALE_MATERIAL_OR_UNIT');
  if(p.manufacturerId!==null&&!s.makers.some(x=>x.manufacturer_id===p.manufacturerId))block('MANUFACTURER_NOT_FOUND');
  matches.push(...s.variants.filter(v=>v.material_id===p.materialId&&v.manufacturer_id===p.manufacturerId&&voiceNear(v.name,p.name)||p.barcode&&v.barcode===p.barcode||p.manufacturerCode&&p.manufacturerId!==null&&v.manufacturer_id===p.manufacturerId&&v.manufacturer_code===p.manufacturerCode));
  if(matches.length)block('POTENTIAL_VARIANT_DUPLICATE');
 }
 return {operation:'preview',candidate:p,ready:blocks.length===0,blockers:blocks,matches:matches.slice(0,20),truncated:matches.length>20,previewDigest:digest({snapshot:s,candidate:p})};
}
export async function catalogVoiceRead(pool,p){
 const c=await pool.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  if((await c.query('SELECT phase FROM public.mvp_material_authority WHERE id=1')).rows[0]?.phase!=='CLEAN')fail(409,'MATERIAL_WRITER_BLOCKED');
  const s=await voiceSnapshot(c);let result;
  if(p.operation==='preview')result=voicePreview(s,p.candidate);
  else{
   const q=voiceNorm(p.query),has=x=>x&&q&&voiceNorm(x).includes(q),matches=(a,b)=>has(a)||has(b)||voiceNear(a,p.query);
   if(p.kind==='materials'){
    const ids=new Set(s.aliases.filter(a=>matches(a.original_name,a.material_id)).map(a=>a.material_id));
    const known=s.materials.filter(m=>matches(m.name,m.material_id)||ids.has(m.material_id)),canonical=new Set(known.map(m=>m.redirect_to??m.material_id));
    result=capped(s.materials.filter(m=>canonical.has(m.material_id)));
   }else if(p.kind==='manufacturers')result=capped(s.makers.filter(m=>matches(m.name,m.manufacturer_id)));
   else result=capped(s.variants.filter(m=>(!p.materialId||m.material_id===p.materialId)&&(matches(m.name,m.variant_id)||has(m.material_id)||has(m.barcode)||has(m.manufacturer_code))));
   result={operation:'search',kind:p.kind,...result};
  }
  await c.query('COMMIT');return result;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
export async function catalogVoiceCreate({pool,requestKey,candidate:p,previewDigest}){
 // Recheck full preview under the SAME native catalog lock before any mutation.
 return catalogTransaction(pool,async c=>{
  const v=voicePreview(await voiceSnapshot(c),p);
  if(!v.ready||v.previewDigest!==previewDigest)fail(409,'CATALOG_PREVIEW_CHANGED_OR_BLOCKED');
  const actor=(await c.query("SELECT setting_value FROM public.mvp_settings WHERE setting_key='owner_login'")).rows[0]?.setting_value;
  if(!actor)fail(403,'OWNER_REQUIRED');
  const payload=p.action==='variant_create'?{...p,inventoryRevision:p.revision}:p;
  return actionInTransaction(c,actor,requestKey,p.action,normalize(p.action,payload));
 });
}
export async function materialCatalogBulkImport({pool,authorizeOwner,actorId,mode,body}){
 if(typeof authorizeOwner!=='function'||await authorizeOwner()!==true)fail(403,'OWNER_REQUIRED');
 const actor=txt(actorId);
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['packet','previewDigest','selected'].includes(k)))fail(400,'INVALID_IMPORT_REQUEST');
 const packet=body.packet,checksum=packageDigest(packet,ImportError,'materials.create'),key=packageKey('packet:'+checksum,'MATERIALS');
 if(!['preview','confirm'].includes(mode))fail(400,'INVALID_IMPORT_MODE');
 const selected=mode==='confirm'?selection(body.selected,packet.rows.length,ImportError):null;
 if(selected&&(typeof body.previewDigest!=='string'||!/^[a-f0-9]{64}$/.test(body.previewDigest)))fail(400,'PREVIEW_REQUIRED');
 return catalogTransaction(pool,async c=>{
  const old=(await c.query('SELECT actor_id,operation,payload_sha256,response FROM public.mvp_material_requests WHERE request_key=$1',[key])).rows[0];
  if(old){
   if(old.actor_id!==actor||old.operation!=='catalog_action'||old.payload_sha256!==checksum||old.response?.kind!=='materials_bulk_v1'||old.response.packageDigest!==checksum)fail(409,'REQUEST_KEY_CONFLICT');
   if(selected&&JSON.stringify(selected)!==JSON.stringify(old.response.selected))fail(409,'PACKAGE_ALREADY_IMPORTED');
   return {state:'imported',receipt:old.response};
  }
  const snapshot=await readMaterialImportSnapshot(c,ImportError);
  const normalizeBulk=(type,p)=>type==='bulk_attributes'?attributes(p):normalize(type,p);
  const preview=classifyMaterials(packet,snapshot,normalizeBulk,ImportError);
  if(mode==='preview')return {state:'preview',...preview};
  if(preview.previewDigest!==body.previewDigest)fail(409,'PREVIEW_CHANGED');
  if(selected.some(i=>preview.rows[i]?.status!=='new'))fail(409,'SELECTION_NOT_ALLOWED');
  const inserted=[];
  async function applyStep(i,step,type,p){
   const rowKey=packageKey('row:'+checksum+':'+i+':'+step,'MATERIALS');
   if((await c.query('SELECT 1 FROM public.mvp_material_requests WHERE request_key=$1',[rowKey])).rows.length)fail(409,'ORPHAN_ROW_RECEIPT');
   return actionInTransaction(c,actor,rowKey,type,normalize(type,p));
  }
  for(const i of selected){
   const {material:payload,aliases,attributes}=normalizeImportRow(packet.rows[i],normalizeBulk,ImportError);
   const made=await applyStep(i,'create','material_create',payload);
   let revision=made.revision;
   for(let j=0;j<aliases.length;j++){
    const a=await applyStep(i,'alias:'+j,'alias_add',{...aliases[j],materialId:made.materialId,revision,evidenceRef:payload.evidenceRef});
    revision=a.revision;
   }
   if(attributes.length){
    const a=await applyStep(i,'spec','spec_add',{materialId:made.materialId,revision,attributes,evidenceRef:payload.evidenceRef});revision=a.revision;
   }
   inserted.push({index:i,entityId:made.materialId,materialId:made.materialId,revision,data:{name:payload.name,baseUnit:payload.baseUnit,aliases:aliases.length,attributes:attributes.length}});
  }
  const receipt={kind:'materials_bulk_v1',packageDigest:checksum,previewDigest:preview.previewDigest,selected,inserted,count:inserted.length};
  // Existing append-only catalog_action ledger; package row is a receipt, not a second business writer.
  await c.query("INSERT INTO public.mvp_material_requests(request_key,actor_id,operation,payload_sha256,response) VALUES($1,$2,'catalog_action',$3,$4)",[key,actor,checksum,JSON.stringify(receipt)]);
  return {state:'imported',receipt};
 });
}
