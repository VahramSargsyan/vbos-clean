// MAT-01 private snapshot importer. Public rehearsal synthetic-only; private release disabled.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {buildMaterialIndex,normalizeMaterialLookup} from './material-catalog-contract.mjs';
import {requirePrivateRelease,exactPrivateSource,syntheticTarget,verifyPrivatePermit,privatePacketDigest,openPrivatePool,privateMigrationBody,materialLaneCount,materialSchemaDigest,protectedState,requireCleanMarkers} from './material-catalog-private-guard.mjs';
import {requireNativePolicy,openNativePool,nativeBoundary} from './material-catalog-native-policy.mjs';
const fail=code=>{throw Error('MAT01_IMPORT_'+code);};
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const digest=v=>hash(stable(v));
const blob='aaf74d00f5beff8861aeef668aab96d494b3b5a2';
const schema={
 EstimatorMaterials:['materialId','createdAt','updatedAt','status','materialKey','materialName','category','unit','notes','clientRequestId'],
 EstimatorMaterialAliases:['aliasId','materialId','createdAt','updatedAt','status','aliasKey','aliasName','unit','sourceType','sourceRef','notes','clientRequestId'],
 EstimatorMaterialSpecs:['materialSpecId','materialId','createdAt','updatedAt','status','systemCode','classCode','subtypeCode','diameter','materialTypeCode','structureKey','sourceType','notes','clientRequestId','angleDeg'],
 EstimatorCardMaterialRefs:['cardMaterialRefId','createdAt','updatedAt','status','refKey','cardKey','materialLineId','sourceMaterialKey','materialId','sourceType','sourceRef','clientRequestId']
};
const emptyTables=['EstimatorSuppliers','EstimatorMaterialVariants','EstimatorMaterialPriceFacts','EstimatorCardMaterials','EstimatorBrands'];
const absentTable='EstimatorMaterialPriceHistory';
const ids=['materialId','aliasId','materialSpecId','cardMaterialRefId'];
const keys=Object.keys(schema);
const need=(v,max=500)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail('TEXT');return v;};
const legacyKey=(n,u)=>[n,u].map(x=>x.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()).join('|');
const time=v=>{if(typeof v!=='string'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)fail('TIMESTAMP');return v;};
export function sourceRecipeRows(){
 const data=readFileSync(new URL('./public/estimate-plumbing.mjs',import.meta.url));
 const actual=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
 if(actual!==blob)fail('RECIPE_BLOB_DRIFT');
 const source=data.toString('utf8');
 const start=source.indexOf('const VBOS_ESTIMATOR_NODE_MATERIALS_V156 = Object.freeze({');
 const end=source.indexOf('\n});',start);
 if(start<0||end<0)fail('RECIPE_PARSE');
 const result=[];
 let card='';
 for(const line of source.slice(start,end).split('\n')){
  const h=line.match(/^\s*(?:'([^']+)'|([A-Z]+)):estimatorMaterialRecipeV156_\('READY',\[/);
  if(h){card=h[1]||h[2];continue;}
  const row=line.match(/^\s*estimatorMaterialItemV156_\('([^']+)',(\d+(?:\.\d+)?),'([^']+)','([^']+)'\),?$/);
  if(row){if(!card)fail('RECIPE_CARD');result.push({cardKey:card,name:row[1],quantity:row[2],unit:row[3],section:row[4]});}
  else if(line.includes('estimatorMaterialItemV156_('))fail('RECIPE_PARSE');
 }
 if(result.length!==84||new Set(result.map(x=>x.cardKey)).size!==11)fail('RECIPE_COVERAGE');
 return result;
}
export function snapshotManifest(tables){
 if(!tables||typeof tables!=='object'||Array.isArray(tables)||Object.keys(tables).sort().join('|')!==keys.concat(emptyTables,absentTable).sort().join('|'))fail('TABLE_COVERAGE');
 const out={};
 for(let i=0;i<keys.length;i++){
  const k=keys[i],rows=tables[k],id=ids[i];
  if(!Array.isArray(rows)||rows.length>5000)fail('TABLE_ROWS');
  const seen=new Set();
  for(const row of rows){
   if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).sort().join('|')!==schema[k].slice().sort().join('|'))fail('FIELD_COVERAGE');
   // Export adapter must supply lossless scalar values: string or explicit null.
   if(Object.values(row).some(v=>v!==null&&typeof v!=='string'))fail('FIELD_TYPE');
   need(row[id],120);if(seen.has(row[id]))fail('DUPLICATE_ID');seen.add(row[id]);
   time(row.createdAt);time(row.updatedAt);
  }
  out[k]={count:rows.length,sha256:digest(rows.slice().sort((a,b)=>a[id]<b[id]?-1:a[id]>b[id]?1:0))};
 }
 for(const k of emptyTables){if(!Array.isArray(tables[k])||tables[k].length!==0)fail('NONEMPTY_UNSUPPORTED_TABLE');out[k]={count:0,sha256:digest([])};}
 // Null means proven absent in provider metadata, [] means present and empty.
 // Do not silently treat absence as a successful empty-table query.
 if(tables[absentTable]!==null&&(!Array.isArray(tables[absentTable])||tables[absentTable].length))fail('NONEMPTY_UNSUPPORTED_TABLE');
 out[absentTable]=tables[absentTable]===null?{presence:'ABSENT',count:null,sha256:null}:{presence:'PRESENT',count:0,sha256:digest([])};
 return out;
}
// Private comparison: no values are returned in mismatch reports. Null and
// empty string remain different; adapters must not silently normalize source values.
export function compareMaterialSnapshots(left,right){
 const a=snapshotManifest(left.tables),b=snapshotManifest(right.tables),differences=[];
 let comparedFields=0;
 for(let i=0;i<keys.length;i++){
  const name=keys[i],id=ids[i],lm=new Map(left.tables[name].map(x=>[x[id],x])),rm=new Map(right.tables[name].map(x=>[x[id],x]));
  for(const key of new Set([...lm.keys(),...rm.keys()])){
   const x=lm.get(key),y=rm.get(key);
   if(!x||!y){differences.push({table:name,id:key,field:'__ROW__'});continue;}
   for(const field of schema[name]){comparedFields++;if(x[field]!==y[field])differences.push({table:name,id:key,field});}
  }
 }
 for(const year of new Set([...Object.keys(left.counters||{}),...Object.keys(right.counters||{})]))if(left.counters?.[year]!==right.counters?.[year])differences.push({table:'COUNTERS',id:year,field:'lastValue'});
 if(a[absentTable].presence!==b[absentTable].presence)differences.push({table:absentTable,id:null,field:'__PRESENCE__'});
 const receiptSha256=digest({left:materialSnapshotDigest(left),right:materialSnapshotDigest(right),differences});
 return {equal:differences.length===0,comparedFields,differences,receiptSha256,leftManifest:a,rightManifest:b};
}
function ownerEnrichment(approval,index,specs){
 const input=approval.enrichment??[];
 if(!Array.isArray(input)||input.length>29)fail('ENRICHMENT_REVIEW');
 if(input.length&&approval.enrichmentSha256!==digest(input))fail('ENRICHMENT_DIGEST');
 const map=new Map(),attrTypes=new Map(),aliases=[];
 for(const x of input){
  if(!x||!index.has(x.materialId)||map.has(x.materialId)||!sha(x.evidenceSha256))fail('ENRICHMENT_REVIEW');
  const classification=x.classification??{};
  if(typeof classification!=='object'||Array.isArray(classification)||Object.keys(classification).some(k=>!['systemCode','categoryCode','productType','manufacturingMaterial'].includes(k)))fail('ENRICHMENT_CLASSIFICATION');
  // Only confirmed owner decisions are allowed in identity projection.
  const confirmed={};for(const [k,v] of Object.entries(classification)){if(v.confidence!=='confirmed'||!sha(v.evidenceSha256))fail('UNCONFIRMED_CLASSIFICATION');confirmed[k]=need(v.value,120);}
  const spec=specs.find(s=>s.materialId===x.materialId),attrs=[],seen=new Set();
  for(const a of x.attributes??[]){
   if(!a||!/^[A-Z][A-Z0-9_]{0,79}$/.test(a.key)||!['number','text','boolean'].includes(a.type)||typeof a.unit!=='string'||a.unit.length>30||!['confirmed','proposed','unknown'].includes(a.confidence))fail('ENRICHMENT_ATTRIBUTE');
   const ordinal=a.ordinal??1;if(!Number.isInteger(ordinal)||ordinal<1||ordinal>100||seen.has(a.key+'|'+ordinal))fail('ENRICHMENT_ATTRIBUTE');seen.add(a.key+'|'+ordinal);
   const t=a.type+'|'+a.unit;if(attrTypes.has(a.key)&&attrTypes.get(a.key)!==t)fail('ENRICHMENT_ATTRIBUTE_CONTRACT');attrTypes.set(a.key,t);
   if(a.confidence==='unknown'){if(a.value!==null)fail('ENRICHMENT_UNKNOWN_VALUE');}
   else{
    if(!sha(a.evidenceSha256))fail('ENRICHMENT_ATTRIBUTE_EVIDENCE');
    if(a.type==='number'&&(typeof a.value!=='string'||!/^[-]?\d{1,18}(?:\.\d{1,12})?$/.test(a.value)))fail('ENRICHMENT_NUMBER');
    if(a.type==='text')need(a.value,500);
    if(a.type==='boolean'&&typeof a.value!=='boolean')fail('ENRICHMENT_BOOLEAN');
   }
   attrs.push({specId:spec.materialSpecId,key:a.key,type:a.type,unit:a.unit,ordinal,confidence:a.confidence,value:a.value,evidence:a.confidence==='unknown'?null:a.evidenceSha256});
  }
  if(attrs.length>100)fail('ENRICHMENT_ATTRIBUTE_LIMIT');
  const aliasList=x.aliases??[];if(!Array.isArray(aliasList)||aliasList.length>20)fail('ENRICHMENT_ALIAS_LIMIT');
  for(const a of aliasList){
   const name=need(a.name);if(!['ru','hy','en'].includes(a.languageCode)||!sha(a.evidenceSha256))fail('ENRICHMENT_ALIAS');
   const aliasId='MAL-IMPORT-'+digest([x.materialId,name,a.languageCode]).slice(0,40);
   if(aliases.some(y=>y.aliasId===aliasId))fail('ENRICHMENT_ALIAS_DUPLICATE');
   aliases.push({aliasId,materialId:x.materialId,name,languageCode:a.languageCode,evidence:a.evidenceSha256});
  }
  map.set(x.materialId,{confirmed,attrs});
 }
 return {map,aliases,digest:digest(input)};
}
export function materialEnrichmentDigest(input){return digest(input);}
export function prepareMaterialSnapshot(snapshot,approval){
 if(!snapshot||!approval||!sha(approval.snapshotSha256)||!sha(approval.reconciliationReceiptSha256))fail('REVIEW_REQUIRED');
 const manifest=snapshotManifest(snapshot.tables);
 const checksum=digest({sourceSystem:snapshot.sourceSystem,asOf:snapshot.asOf,manifest,counters:snapshot.counters});
 if(checksum!==approval.snapshotSha256)fail('SNAPSHOT_DRIFT');
 time(snapshot.asOf);
 if(!['SYNTHETIC','LEGACY_GOOGLE','LEGACY_SUPABASE'].includes(snapshot.sourceSystem))fail('SOURCE');
 const t=snapshot.tables,materials=t.EstimatorMaterials,aliases=t.EstimatorMaterialAliases,specs=t.EstimatorMaterialSpecs,refs=t.EstimatorCardMaterialRefs;
 if(materials.length!==29||aliases.length!==29||specs.length!==29||refs.length!==84)fail('CHECKPOINT_COUNT_DRIFT');
 const redirect=approval.redirect;
 if(!redirect||!sha(redirect.evidenceSha256)||redirect.from===redirect.to)fail('REDIRECT_REVIEW');
 if(snapshot.sourceSystem!=='SYNTHETIC'&&(redirect.from!=='MAT-2026-0029'||redirect.to!=='MAT-2026-0008'))fail('REDIRECT_POLICY');
 if(snapshot.sourceSystem!=='SYNTHETIC'){
  if(snapshot.tables[absentTable]!==null)fail('SOURCE_SCHEMA_DRIFT');
  const expected=Array.from({length:29},(_,i)=>'MAT-2026-'+String(i+1).padStart(4,'0')).sort();
  if(materials.map(m=>m.materialId).sort().join('|')!==expected.join('|'))fail('HISTORICAL_ID_DRIFT');
 }
 const rawIndex=new Map(materials.map(m=>[m.materialId,m]));
 if(!rawIndex.has(redirect.from)||!rawIndex.has(redirect.to))fail('REDIRECT_REVIEW');
 const index=buildMaterialIndex(materials.map(m=>{
  if(m.status!=='active'||m.materialKey!==legacyKey(need(m.materialName),need(m.unit,30)))fail('MATERIAL_SOURCE_DRIFT');
  return {id:m.materialId,name:m.materialName,unit:m.unit,redirectTo:m.materialId===redirect.from?redirect.to:null};
 }));
 if([...index.values()].filter(x=>!x.redirectTo).length!==28)fail('CANONICAL_COUNT');
 for(const rows of [aliases,specs]){
  const parents=new Set();
  for(const row of rows){
   const m=rawIndex.get(row.materialId);if(!m||parents.has(row.materialId)||row.status!=='active')fail('PARENT_COVERAGE');parents.add(row.materialId);
   if(rows===aliases&&(row.unit!==m.unit||row.aliasKey!==legacyKey(need(row.aliasName),row.unit)))fail('ALIAS_DRIFT');
  }
  if(parents.size!==29)fail('PARENT_COVERAGE');
 }
 const recipes=sourceRecipeRows(),used=new Set(),sourceRefs=refs.map(ref=>{
  const m=rawIndex.get(ref.materialId);
  if(!m||ref.status!=='active'||ref.sourceType!=='SYSTEM_SOURCE'||ref.sourceMaterialKey!==m.materialKey||!ref.cardKey.startsWith('SYS:'))fail('REF_SOURCE_DRIFT');
  const card=ref.cardKey.slice(4);
  const expectedRefKey=ref.materialLineId?'LINE|'+ref.materialLineId:'SOURCE|'+ref.cardKey+'|'+ref.sourceMaterialKey;
  if(ref.refKey!==expectedRefKey)fail('REF_KEY_DRIFT');
  const match=recipes.map((row,i)=>({row,i})).filter(({row})=>row.cardKey===card&&row.name===m.materialName&&row.unit===m.unit);
  if(match.length!==1||used.has(match[0].i))fail('RECIPE_LINK_DRIFT');
  used.add(match[0].i);
  return {raw:ref,recipe:match[0].row,sourceLineId:ref.materialLineId||ref.refKey};
 });
 if(used.size!==84)fail('RECIPE_LINK_COVERAGE');
 if(!snapshot.counters||typeof snapshot.counters!=='object'||Array.isArray(snapshot.counters))fail('COUNTER_COVERAGE');
 const maxima={};for(const m of materials){const [,year,n]=m.materialId.split('-');maxima[year]=Math.max(maxima[year]||0,Number(n));}
 const counters=Object.entries(snapshot.counters).map(([year,value])=>{
  if(!/^[2-9]\d{3}$/.test(year)||Number(year)<2020||typeof value!=='string'||!/^\d{1,12}$/.test(value)||Number(value)<(maxima[year]||0))fail('COUNTER_DRIFT');
  return [Number(year),value];
 });
 if(Object.keys(maxima).some(y=>!Object.hasOwn(snapshot.counters,y)))fail('COUNTER_COVERAGE');
 const enrichment=ownerEnrichment(approval,index,specs);
 const authorityDigest=digest({checksum,redirect,receipt:approval.reconciliationReceiptSha256,enrichment:enrichment.digest});
 return {manifest,checksum,authorityDigest,index,materials,aliases,specs,sourceRefs,counters,redirect,enrichment,sourceSystem:snapshot.sourceSystem,asOf:snapshot.asOf};
}
export function materialSnapshotDigest(snapshot){
 return digest({sourceSystem:snapshot.sourceSystem,asOf:snapshot.asOf,manifest:snapshotManifest(snapshot.tables),counters:snapshot.counters});
}
async function verifyRows(c,p){
 for(const [table,id,expected,project] of [
  ['identities','material_id',p.materials,m=>({name:m.materialName,base_unit:m.unit,status:m.materialId===p.redirect.from?'redirect':'active',redirect_to:m.materialId===p.redirect.from?p.redirect.to:null,category_code:p.enrichment.map.get(m.materialId)?.confirmed.categoryCode??m.category,system_code:p.enrichment.map.get(m.materialId)?.confirmed.systemCode??null,product_type:p.enrichment.map.get(m.materialId)?.confirmed.productType??null,manufacturing_material:p.enrichment.map.get(m.materialId)?.confirmed.manufacturingMaterial??null,origin:p.sourceSystem})],
  ['aliases','alias_id',p.aliases,a=>({material_id:a.materialId,original_name:a.aliasName,lookup_key:normalizeMaterialLookup(a.aliasName),origin:p.sourceSystem,status:a.status,evidence_ref:a.sourceRef||null})],
  ['specs','spec_id',p.specs,s=>({material_id:s.materialId,revision:1,origin:p.sourceSystem})],
  ['source_refs','ref_id',p.sourceRefs.map(x=>x.raw),r=>{const f=p.sourceRefs.find(x=>x.raw===r);return {material_id:r.materialId,base_unit:f.recipe.unit,original_card_key:r.cardKey,card_key:f.recipe.cardKey,source_line_id:f.sourceLineId,original_name:f.recipe.name,section:f.recipe.section,recipe_blob:blob,quantity:f.recipe.quantity};}]
 ]){
  const sourceKey={identities:'materialId',aliases:'aliasId',specs:'materialSpecId',source_refs:'cardMaterialRefId'}[table];
  const rows=(await c.query('SELECT * FROM public.mvp_material_'+table)).rows;
  const map=new Map(rows.map(x=>[x[id],x]));
  if(rows.length!==expected.length+(table==='aliases'?p.enrichment.aliases.length:0))fail('READBACK_COUNT');
  for(const item of expected){
   const row=map.get(item[sourceKey]);if(!row||stable(row.legacy_record)!==stable(item))fail('READBACK_SOURCE');
   for(const [k,v] of Object.entries(project(item)))if(row[k]!==v)fail('READBACK_PROJECTION');
  }
 }
 const native=(await c.query("SELECT alias_id,material_id,original_name,lookup_key,language_code,evidence_ref,status,origin FROM public.mvp_material_aliases WHERE origin='OWNER_IMPORT'")).rows;
 if(native.length!==p.enrichment.aliases.length)fail('READBACK_ENRICHMENT_ALIAS');
 for(const a of p.enrichment.aliases){const n=native.find(r=>r.alias_id===a.aliasId);if(!n||n.material_id!==a.materialId||n.original_name!==a.name||n.lookup_key!==normalizeMaterialLookup(a.name)||n.language_code!==a.languageCode||n.evidence_ref!==a.evidence||n.status!=='active')fail('READBACK_ENRICHMENT_ALIAS');}
 const attrs=(await c.query('SELECT spec_id,attribute_key,value_type,unit,ordinal,confidence,number_value::text,text_value,boolean_value,evidence_ref FROM public.mvp_material_attributes')).rows;
 const wanted=[...p.enrichment.map.values()].flatMap(x=>x.attrs);
 if(attrs.length!==wanted.length)fail('READBACK_ENRICHMENT_ATTR');
 for(const a of wanted){
  const n=attrs.find(r=>r.spec_id===a.specId&&r.attribute_key===a.key&&r.ordinal===a.ordinal);
  if(!n||n.value_type!==a.type||n.unit!==a.unit||n.confidence!==a.confidence||n.evidence_ref!==a.evidence||(n.number_value??n.text_value??n.boolean_value)!==a.value)fail('READBACK_ENRICHMENT_ATTR');
 }
 const seq=(await c.query('SELECT year,last_value::text FROM public.mvp_material_sequences')).rows;
 if(seq.length!==p.counters.length||p.counters.some(([y,n])=>!seq.some(x=>x.year===y&&BigInt(x.last_value)===BigInt(n))))fail('READBACK_COUNTER');
}
export async function rehearseMaterialImport({pool,snapshot,approval,importKey}){
 if(typeof importKey!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(importKey))fail('REQUEST_KEY');
 const p=prepareMaterialSnapshot(snapshot,approval);
 // Only synthetic source allowed in the public runner; no real export upload.
 if(p.sourceSystem!=='SYNTHETIC')fail('REAL_SOURCE_NOT_AUTHORIZED');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const boundary=(await c.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version")).rows[0];
  if(boundary.db!=='vbos_material_ci'||boundary.version<170000||boundary.version>=180000)fail('DISPOSABLE_ONLY');
  const result=await writePreparedMaterialRows(c,p,importKey);
  await c.query('COMMIT');return result;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
// Deterministic seed operations only; no connection or permission to execute.
// Both transports use this exact preparation and insertion contract.
export function materialSeedOperations(p){
 const ops=[],emit=(sql,params)=>ops.push({sql,params});
  const sorted=p.materials.slice().sort((a,b)=>Number(a.materialId===p.redirect.from)-Number(b.materialId===p.redirect.from));
  for(const m of sorted){
   const x=p.enrichment.map.get(m.materialId)?.confirmed??{};
   emit('INSERT INTO public.mvp_material_identities(material_id,name,base_unit,category_code,system_code,product_type,manufacturing_material,status,redirect_to,origin,legacy_record,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[m.materialId,m.materialName,m.unit,x.categoryCode??m.category,x.systemCode??null,x.productType??null,x.manufacturingMaterial??null,m.materialId===p.redirect.from?'redirect':'active',m.materialId===p.redirect.from?p.redirect.to:null,p.sourceSystem,JSON.stringify(m),m.createdAt,m.updatedAt]);
  }
  for(const a of p.aliases)emit('INSERT INTO public.mvp_material_aliases(alias_id,material_id,original_name,lookup_key,origin,evidence_ref,status,legacy_record) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[a.aliasId,a.materialId,a.aliasName,normalizeMaterialLookup(a.aliasName),p.sourceSystem,a.sourceRef||null,a.status,JSON.stringify(a)]);
  for(const s of p.specs)emit('INSERT INTO public.mvp_material_specs(spec_id,material_id,revision,origin,legacy_record) VALUES($1,$2,1,$3,$4)',[s.materialSpecId,s.materialId,p.sourceSystem,JSON.stringify(s)]);
  for(const x of p.enrichment.map.values())for(const a of x.attrs){
   emit('INSERT INTO public.mvp_material_attribute_types VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[a.key,a.type,a.unit]);
   emit('INSERT INTO public.mvp_material_attributes(spec_id,attribute_key,value_type,unit,ordinal,confidence,number_value,text_value,boolean_value,evidence_ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[a.specId,a.key,a.type,a.unit,a.ordinal,a.confidence,a.type==='number'?a.value:null,a.type==='text'?a.value:null,a.type==='boolean'?a.value:null,a.evidence]);
  }
  for(const a of p.enrichment.aliases)emit("INSERT INTO public.mvp_material_aliases(alias_id,material_id,original_name,lookup_key,language_code,origin,evidence_ref) VALUES($1,$2,$3,$4,$5,'OWNER_IMPORT',$6)",[a.aliasId,a.materialId,a.name,normalizeMaterialLookup(a.name),a.languageCode,a.evidence]);
  for(const f of p.sourceRefs){const r=f.raw,x=f.recipe;emit('INSERT INTO public.mvp_material_source_refs(ref_id,material_id,base_unit,original_card_key,card_key,source_line_id,original_name,section,quantity,recipe_blob,legacy_record) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[r.cardMaterialRefId,r.materialId,x.unit,r.cardKey,x.cardKey,f.sourceLineId,x.name,x.section,x.quantity,blob,JSON.stringify(r)]);}
  for(const [y,n] of p.counters)emit('INSERT INTO public.mvp_material_sequences(year,last_value) VALUES($1,$2)',[y,n]);
 return ops;
}
// Single transaction core; not exported.
async function writePreparedMaterialRows(c,p,importKey,privateProof=null){
  const authority=(await c.query('SELECT phase,snapshot_sha256,fence_receipt_sha256 FROM public.mvp_material_authority WHERE id=1 FOR UPDATE')).rows[0];
  if(authority?.phase!=='BLOCKED'||(privateProof&&authority.fence_receipt_sha256!==null))fail('AUTHORITY_BLOCKED_REQUIRED');
  const old=(await c.query('SELECT source_sha256,field_manifest FROM public.mvp_material_imports WHERE import_key=$1',[importKey])).rows[0];
  if(old){
   if(old.source_sha256!==p.checksum||old.field_manifest.approvalSha256!==p.authorityDigest||authority.snapshot_sha256!==p.checksum)fail('REPLAY_CONFLICT');
   if(privateProof&&stable(old.field_manifest.privateExecution)!==stable(privateProof))fail('PRIVATE_REPLAY_PROOF');
   await verifyRows(c,p);return {imported:false,replayed:true,counts:{historical:29,canonical:28,refs:84},snapshotSha256:p.checksum};
  }
  if(authority.snapshot_sha256!==null)fail('TARGET_ALREADY_IMPORTED');
  // No merge or overwrite: initial import must own an empty material lane.
  for(const table of ['identities','aliases','specs','attribute_types','attributes','suppliers','manufacturers','variants','offers','pack_versions','source_refs','purchases','purchase_lines','requests','proposals','catalog_events','sequences','imports']){
   if((await c.query('SELECT EXISTS(SELECT 1 FROM public.mvp_material_'+table+') AS occupied')).rows[0].occupied)fail('TARGET_OCCUPIED');
  }
  for(const {sql,params} of materialSeedOperations(p))await c.query(sql,params);
  await verifyRows(c,p);
  await c.query('INSERT INTO public.mvp_material_imports(import_key,source_system,as_of,source_sha256,field_manifest) VALUES($1,$2,$3,$4,$5)',[importKey,p.sourceSystem,p.asOf,p.checksum,JSON.stringify({tables:p.manifest,approvalSha256:p.authorityDigest,...(privateProof?{privateExecution:privateProof}:{})})]);
  await c.query('UPDATE public.mvp_material_authority SET snapshot_sha256=$1 WHERE id=1 AND phase=\'BLOCKED\'',[p.checksum]);
  return {imported:true,replayed:false,counts:{historical:29,canonical:28,refs:84},snapshotSha256:p.checksum};
}

// Exact source/packet/target approval plus protected data before and after.
// One transaction owns additive DDL and import. No authority activation.
async function guardedPrivateImport({packet,permit,signature,publicKeyPem,target,mode,connectionString,neonReadToken}){
 const sourceCommit=exactPrivateSource();
 verifyPrivatePermit({packet,permit,signature,publicKeyPem,target,mode,sourceCommit});
 const p=prepareMaterialSnapshot(packet.snapshot,packet.approval);
 const pool=await openPrivatePool({connectionString,target,synthetic:mode==='SYNTHETIC_QUALIFICATION',neonReadToken});
 return guardedMaterialTransaction({packet,permit,p,pool,target,sourceCommit,assertCommit:()=>verifyPrivatePermit({packet,permit,signature,publicKeyPem,target,mode,sourceCommit:exactPrivateSource()})});
}
// One canonical transaction, shared by the unchanged signed boundary and the
// disabled-by-default native owner boundary. No separate seed/DDL writer.
async function guardedMaterialTransaction({packet,permit,p,pool,target,sourceCommit,assertCommit,assertBoundary=null,extraProof={}}){
 let c;try{
  c=await pool.connect();
  await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  await c.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'; SET LOCAL TimeZone='UTC'; SET LOCAL search_path=public,pg_catalog; SET LOCAL row_security=off");
  const boundary=(await c.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version")).rows[0];
  if(boundary.db!==target.database||boundary.version<170000||boundary.version>=180000)fail('PRIVATE_TARGET_DATABASE');
  if(assertBoundary)await assertBoundary(c);
  await c.query('SELECT pg_advisory_xact_lock(20261203,1)');
  const before=await protectedState(c,{lock:true});
  if(before!==permit.protectedSha256)fail('PROTECTED_DRIFT');
  await requireCleanMarkers(c);
  const count=await materialLaneCount(c);
  if(!count)await c.query(privateMigrationBody());
  else{
   const exists=(await c.query("SELECT to_regclass('public.mvp_material_imports') IS NOT NULL AS ok")).rows[0].ok;
   if(!exists)fail('PRIVATE_TARGET_OCCUPIED');
   const old=(await c.query('SELECT import_key::text FROM public.mvp_material_imports')).rows;
   if(old.length!==1||old[0].import_key!==packet.importKey.toLowerCase())fail('PRIVATE_TARGET_OCCUPIED');
  }
  const schema=await materialSchemaDigest(c);
  const proof={packetSha256:privatePacketDigest(packet),sourceCommit,target,protectedSha256:before,recoveryReceiptSha256:permit.recoveryReceiptSha256,fenceReceiptSha256:permit.fenceReceiptSha256,schemaSha256:schema,...extraProof};
  const result=await writePreparedMaterialRows(c,p,packet.importKey,proof);
  if(await protectedState(c)!==before||await materialSchemaDigest(c)!==schema)fail('PRIVATE_POSTFLIGHT_DRIFT');
  await requireCleanMarkers(c);
  const authority=(await c.query("SELECT phase,snapshot_sha256,fence_receipt_sha256 FROM public.mvp_material_authority WHERE id=1")).rows[0];
  if(authority?.phase!=='BLOCKED'||authority.snapshot_sha256!==p.checksum||authority.fence_receipt_sha256!==null)fail('PRIVATE_AUTHORITY_DRIFT');
  // Recheck signature/expiry immediately before the only commit.
  await assertCommit();
  await c.query('COMMIT');
  return {imported:result.imported,replayed:result.replayed,counts:result.counts,authority:'BLOCKED',protectedParity:true};
 }catch(e){if(c)await c.query('ROLLBACK').catch(()=>{});throw e;}
 finally{if(c)c.release();await pool.end();}
}
// Synthetic qualification hard-pinned to a loopback disposable database.
export function qualifyPrivateMaterialImport({packet,permit,signature,publicKeyPem,connectionString}){
 return guardedPrivateImport({packet,permit,signature,publicKeyPem,connectionString,target:syntheticTarget,mode:'SYNTHETIC_QUALIFICATION'});
}
// No route, startup migration, or environment enable switch.
export async function executePrivateMaterialImport({packet,permit,signature,connectionString,neonReadToken}={}){
 const release=requirePrivateRelease();
 try{
  return await guardedPrivateImport({packet,permit,signature,connectionString,neonReadToken,publicKeyPem:release.publicKeyPem,target:release.target,mode:'REAL_IMPORT'});
 }catch(e){
  const code=typeof e?.message==='string'&&/^MAT01_(?:IMPORT|PRIVATE)_[A-Z0-9_]+$/.test(e.message)?e.message:'MAT01_PRIVATE_EXECUTION_FAILED_OR_UNKNOWN';
  throw Error(code);
 }
}

// Trusted server-only caller after one-shot native password confirmation.
// The current native policy cannot admit any real target; signed release is unchanged.
export async function executeNativeMaterialImport({packet,policy,connectionString,assertOwnerApproval}){
 const current=requireNativePolicy(connectionString,policy);
 if(packet.importKey!==current.m.importKey||(packet.snapshot?.sourceSystem==='SYNTHETIC')!==current.synthetic||!['SYNTHETIC','LEGACY_GOOGLE','LEGACY_SUPABASE'].includes(packet.snapshot?.sourceSystem)||typeof assertOwnerApproval!=='function')fail('NATIVE_SCOPE');
 const packetDigest=privatePacketDigest(packet);
 const check=()=>{
  const next=requireNativePolicy(connectionString,current);
  if(privatePacketDigest(packet)!==packetDigest||assertOwnerApproval(next,packetDigest)!==true)fail('NATIVE_APPROVAL');
 };
 check();
 const p=prepareMaterialSnapshot(packet.snapshot,packet.approval);
 const pool=openNativePool(connectionString,current);
 return guardedMaterialTransaction({packet,permit:current.m,p,pool,target:current.m.target,sourceCommit:current.sourceCommit,assertBoundary:c=>nativeBoundary(c,current),assertCommit:check,extraProof:{nativeManifestSha256:current.manifestSha256,ownerConfirmation:'NATIVE_SUPERVISED_V1'}});
}

// Read-only receipt reconciliation; never re-enter DDL or INSERT on retry.
export async function verifyNativeInstalled({packet,policy,connectionString}){
 const current=requireNativePolicy(connectionString,policy);
 if(packet.importKey!==current.m.importKey)fail('NATIVE_SCOPE');
 const p=prepareMaterialSnapshot(packet.snapshot,packet.approval),pool=openNativePool(connectionString,current);
 let c;try{
  c=await pool.connect();await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await c.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'; SET LOCAL TimeZone='UTC'; SET LOCAL search_path=public,pg_catalog; SET LOCAL row_security=off");
  await nativeBoundary(c,current);await requireCleanMarkers(c);
  const rows=(await c.query('SELECT import_key::text,source_sha256,field_manifest FROM public.mvp_material_imports')).rows;
  const proof=rows[0]?.field_manifest?.privateExecution;
  const expected={packetSha256:privatePacketDigest(packet),sourceCommit:current.sourceCommit,target:current.m.target,protectedSha256:current.m.protectedSha256,recoveryReceiptSha256:current.m.recoveryReceiptSha256,fenceReceiptSha256:current.m.fenceReceiptSha256,schemaSha256:await materialSchemaDigest(c),nativeManifestSha256:current.manifestSha256,ownerConfirmation:'NATIVE_SUPERVISED_V1'};
  const authority=(await c.query('SELECT phase,snapshot_sha256,fence_receipt_sha256 FROM public.mvp_material_authority WHERE id=1')).rows[0];
  if(rows.length!==1||rows[0].import_key!==packet.importKey||rows[0].source_sha256!==p.checksum||rows[0].field_manifest.approvalSha256!==p.authorityDigest||stable(proof)!==stable(expected)||authority?.phase!=='BLOCKED'||authority.snapshot_sha256!==p.checksum||authority.fence_receipt_sha256!==null)fail('NATIVE_RECEIPT_DRIFT');
  await verifyRows(c,p);
  if(await protectedState(c)!==current.m.protectedSha256)fail('NATIVE_PROTECTED_DRIFT');
  await c.query('COMMIT');return {state:'installed',importKey:packet.importKey,authority:'BLOCKED',replayed:true,protectedParity:true,counts:{historical:29,canonical:28,refs:84}};
 }catch(e){if(c)await c.query('ROLLBACK').catch(()=>{});throw e;}finally{if(c)c.release();await pool.end();}
}
