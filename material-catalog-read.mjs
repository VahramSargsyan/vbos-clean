// MAT-01 read contract. No writes or legacy raw record exposure.
import {normalizeMaterialLookup} from './material-catalog-contract.mjs';
import {proposalDigest} from './material-catalog-actions.mjs';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const idPattern=/^MAT-[0-9]{4}-[0-9]{4,12}$/;
async function owner(authorizeOwner){
 if(typeof authorizeOwner!=='function'||await authorizeOwner()!==true)fail(403,'OWNER_REQUIRED');
}
function param(params,name,max=120){
 const v=params.get(name)??'';
 if(v.length>max)fail(400,'INVALID_FILTER');
 return v.trim().normalize('NFC');
}
function size(params){
 const n=params.get('limit')??'30';
 if(!/^\d{1,3}$/.test(n)||Number(n)<1||Number(n)>100)fail(400,'INVALID_PAGE_SIZE');
 return Number(n);
}
async function phase(db){
 const a=(await db.query('SELECT phase FROM public.mvp_material_authority WHERE id=1')).rows[0];
 if(!a)fail(503,'MATERIAL_CATALOG_NOT_READY');
 return a.phase;
}
export async function materialCatalogPage({pool,params,authorizeOwner}){
 await owner(authorizeOwner);
 const raw=param(params,'q',500),q=raw?normalizeMaterialLookup(raw):'';
 const status=param(params,'status')||'active';
 if(!['active','archived','all'].includes(status))fail(400,'INVALID_STATUS_FILTER');
 const cursor=param(params,'cursor',40),limit=size(params);
 if(cursor&&!idPattern.test(cursor))fail(400,'INVALID_CURSOR');
 const args=[q,param(params,'system'),param(params,'category'),param(params,'manufacturing'),param(params,'type'),status,cursor,limit+1];
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const authority=await phase(client);
  const result=await client.query("SELECT m.material_id,m.name,m.base_unit,m.system_code,m.category_code,m.manufacturing_material,m.product_type,m.status,m.revision,EXISTS(SELECT 1 FROM public.mvp_material_specs sp JOIN public.mvp_material_attributes at USING(spec_id) WHERE sp.material_id=m.material_id AND at.attribute_key='MANUFACTURING_MATERIAL' AND at.text_value='PPR' AND at.confidence='confirmed') AS confirmed_ppr,EXISTS(SELECT 1 FROM public.mvp_material_source_refs f WHERE f.material_id=m.material_id AND f.base_unit='м' AND f.original_name=m.name AND f.section LIKE 'Вода%') AS water_pipe_reference FROM public.mvp_material_identities m WHERE m.is_canonical AND ($6='all' OR m.status=$6) AND ($2='' OR m.system_code=$2) AND ($3='' OR m.category_code=$3) AND ($4='' OR m.manufacturing_material=$4) AND ($5='' OR m.product_type=$5) AND m.material_id>$7 AND ($1='' OR EXISTS(SELECT 1 FROM public.mvp_material_identities h WHERE coalesce(h.redirect_to,h.material_id)=m.material_id AND (position($1 in lower(h.name))>0 OR position($1 in lower(h.material_id))>0 OR EXISTS(SELECT 1 FROM public.mvp_material_aliases a WHERE a.material_id=h.material_id AND a.status='active' AND position($1 in a.lookup_key)>0))) OR EXISTS(SELECT 1 FROM public.mvp_material_offers o WHERE o.material_id=m.material_id AND (position($1 in lower(coalesce(o.supplier_sku,'')))>0 OR position($1 in lower(o.original_name))>0))) ORDER BY m.material_id LIMIT $8",args);
  const items=result.rows.slice(0,limit);
  await client.query('COMMIT');
  return {ready:true,authority,items,nextCursor:result.rows.length>limit?items.at(-1).material_id:null};
 }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}
// Fixed SQL-only section selectors. The cursor is an opaque key, never SQL.
const sections={
 identities:"SELECT h.material_id AS row_key,h.material_id,h.name,h.status,h.redirect_to FROM public.mvp_material_identities h WHERE coalesce(h.redirect_to,h.material_id)=$1",
 aliases:"SELECT a.alias_id AS row_key,a.alias_id,a.material_id,a.original_name,a.language_code,a.status,a.origin FROM public.mvp_material_aliases a JOIN public.mvp_material_identities h USING(material_id) WHERE coalesce(h.redirect_to,h.material_id)=$1",
 specs:"SELECT jsonb_build_array(s.spec_id,coalesce(a.attribute_key,''),coalesce(a.ordinal,0))::text AS row_key,s.spec_id,s.material_id,s.revision,a.attribute_key,a.value_type,a.unit,a.ordinal,a.confidence,a.number_value::text AS number_value,a.text_value,a.boolean_value FROM public.mvp_material_specs s JOIN public.mvp_material_identities h USING(material_id) LEFT JOIN public.mvp_material_attributes a USING(spec_id) WHERE coalesce(h.redirect_to,h.material_id)=$1",
 references:"SELECT f.ref_id AS row_key,f.ref_id,f.material_id,f.original_card_key,f.card_key,f.source_line_id,f.original_name,f.section,f.quantity::text AS quantity,f.base_unit,f.recipe_blob FROM public.mvp_material_source_refs f JOIN public.mvp_material_identities h USING(material_id) WHERE coalesce(h.redirect_to,h.material_id)=$1",
 offers:"SELECT jsonb_build_array(o.offer_id,coalesce(p.revision,0))::text AS row_key,o.offer_id,o.supplier_id,s.name AS supplier_name,o.variant_id,v.name AS variant_name,o.supplier_sku,o.original_name,o.barcode,p.revision AS pack_revision,p.purchase_unit,p.factor::text AS factor,p.effective_from::text AS effective_from FROM public.mvp_material_offers o JOIN public.mvp_material_suppliers s USING(supplier_id) JOIN public.mvp_material_variants v USING(variant_id) LEFT JOIN public.mvp_material_pack_versions p USING(offer_id) WHERE o.material_id=$1",
 prices:"SELECT p.document_date::text||'|'||p.purchase_id::text||'|'||lpad(p.position::text,10,'0') AS row_key,p.purchase_id,p.document_date::text AS document_date,p.supplier_id,s.name AS supplier_name,p.currency,p.matched_material_id,p.canonical_material_id,p.base_unit,p.price_numerator::text AS price_numerator,p.price_denominator::text AS price_denominator FROM public.mvp_material_price_history p JOIN public.mvp_material_suppliers s USING(supplier_id) JOIN public.mvp_material_identities h ON h.material_id=p.canonical_material_id WHERE coalesce(h.redirect_to,h.material_id)=$1",
 proposals:"SELECT p.proposal_id::text AS row_key,p.proposal_id,p.proposal_type,p.material_id,p.card_key,p.base_revision,p.status,p.payload,p.evidence_ref,p.created_by FROM public.mvp_material_proposals p JOIN public.mvp_material_identities h USING(material_id) WHERE coalesce(h.redirect_to,h.material_id)=$1"
};
export async function materialCatalogDetail({pool,params,authorizeOwner}){
 await owner(authorizeOwner);
 const requested=param(params,'materialId',40),section=param(params,'section')||'identities',limit=size(params);
 if(!idPattern.test(requested)||!Object.hasOwn(sections,section))fail(400,'INVALID_MATERIAL_DETAIL');
 const cursor=param(params,'cursor',1000);
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const authority=await phase(client);
  const material=(await client.query("SELECT m.material_id,m.name,m.base_unit,m.system_code,m.category_code,m.manufacturing_material,m.product_type,m.status,m.revision FROM public.mvp_material_identities h JOIN public.mvp_material_identities m ON m.material_id=coalesce(h.redirect_to,h.material_id) WHERE h.material_id=$1",[requested])).rows[0];
  if(!material)fail(404,'MATERIAL_NOT_FOUND');
  const desc=section==='prices';
  let source=sections[section];
  if(section==='references'&&(await client.query("SELECT to_regclass('public.mvp_estimator_cards') AS ref")).rows[0]?.ref){
   source="SELECT 'SOURCE|'||f.ref_id AS row_key,f.ref_id,f.material_id,f.original_card_key,f.card_key,f.source_line_id,f.original_name,f.section,f.quantity::text AS quantity,f.base_unit,f.recipe_blob,CASE WHEN EXISTS(SELECT 1 FROM public.mvp_estimator_cards c WHERE c.card_key=f.card_key AND c.status='active' AND c.recipe_mode='OWNER_OVERRIDE') THEN 'HISTORICAL_SOURCE' ELSE 'SOURCE' END AS link_kind FROM public.mvp_material_source_refs f JOIN public.mvp_material_identities h USING(material_id) WHERE coalesce(h.redirect_to,h.material_id)=$1 UNION ALL SELECT 'OWNER|'||c.card_key||'|'||(x.ordinality::text),NULL::text,h.material_id,c.card_key,c.card_key,x.line->>'sourceLineId',x.line->>'name',coalesce(x.line->>'section',''),x.line->>'quantity',x.line->>'unit',NULL::text,'OWNER_OVERRIDE' FROM public.mvp_estimator_cards c CROSS JOIN LATERAL jsonb_array_elements(c.materials) WITH ORDINALITY AS x(line,ordinality) JOIN public.mvp_material_identities h ON h.material_id=x.line->>'materialId' WHERE c.status='active' AND c.recipe_mode='OWNER_OVERRIDE' AND coalesce(h.redirect_to,h.material_id)=$1";
  }
  const query='SELECT * FROM ('+source+') AS q WHERE ($2=\'\' OR row_key '+(desc?'<':'>')+' $2) ORDER BY row_key '+(desc?'DESC':'ASC')+' LIMIT $3';
  const rows=(await client.query(query,[material.material_id,cursor,limit+1])).rows;
  const page=rows.slice(0,limit),nextCursor=rows.length>limit?page.at(-1).row_key:null;
  await client.query('COMMIT');
  return {ready:true,authority,requestedId:requested,material,section,items:page.map(({row_key,...item})=>section==='proposals'?{...item,proposal_digest:proposalDigest(item)}:item),nextCursor};
 }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}

// Bounded owner lookup for pickers and review queue; no raw legacy export.
export async function materialCatalogLookup({pool,params,authorizeOwner}){
 await owner(authorizeOwner);
 const kind=param(params,'kind'),q=param(params,'q',500),limit=size(params),cursor=param(params,'cursor',120);
 const sql={
  suppliers:"SELECT supplier_id AS row_key,supplier_id AS id,name AS label FROM public.mvp_material_suppliers",
  manufacturers:"SELECT manufacturer_id AS row_key,manufacturer_id AS id,name AS label FROM public.mvp_material_manufacturers",
  variants:"SELECT variant_id AS row_key,variant_id AS id,name||' · '||material_id AS label,material_id FROM public.mvp_material_variants",
  offers:"SELECT offer_id AS row_key,offer_id AS id,original_name||' · '||coalesce(supplier_sku,'') AS label,material_id,supplier_id FROM public.mvp_material_offers",
  proposals:"SELECT proposal_id::text AS row_key,proposal_id::text AS id,proposal_type||' · '||coalesce(material_id,card_key,'новый материал') AS label,proposal_id,proposal_type,material_id,card_key,base_revision,payload,evidence_ref,created_by,status FROM public.mvp_material_proposals WHERE status='DRAFT'"
 };
 if(!Object.hasOwn(sql,kind))fail(400,'INVALID_LOOKUP');
 const c=await pool.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const authority=await phase(c);
  const rows=(await c.query("SELECT * FROM ("+sql[kind]+") x WHERE row_key>$1 AND ($2='' OR position(lower($2) in lower(label))>0 OR position(lower($2) in lower(id))>0) ORDER BY row_key LIMIT $3",[cursor,q,limit+1])).rows;
  const page=rows.slice(0,limit);
  await c.query('COMMIT');
  return {ready:true,authority,items:page.map(({row_key,...x})=>kind==='proposals'?{...x,proposal_digest:proposalDigest(x)}:x),nextCursor:rows.length>limit?page.at(-1).row_key:null};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
