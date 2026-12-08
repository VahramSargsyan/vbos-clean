// Domain adapter for the shared BULK V1 contract; no mutation SQL here.
import {createHash} from 'node:crypto';
import {packageDigest,stable,near} from './bulk-import-contract.mjs';
import {normalizeMaterialLookup,buildMaterialIndex,exactAliasCandidates} from './material-catalog-contract.mjs';
const bad=(E,m)=>{throw new E(400,m);};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function fields(x,allowed,E){if(!obj(x)||Object.keys(x).some(k=>!allowed.includes(k)))bad(E,'CREATE_ONLY_FIELDS');}
function cleanText(x,E){if(typeof x==='string'&&/[\u0000-\u001f\u007f]/u.test(x))bad(E,'INVALID_CONTROL_CHARACTER');}
const classes=['systemCode','categoryCode','productType','manufacturingMaterial'];
const columns=['system_code','category_code','product_type','manufacturing_material'];
export function normalizeImportRow(raw,normalize,E){
 fields(raw,['name','baseUnit','evidenceRef',...classes,'aliases','attributes'],E);
 const {aliases=[],attributes=[],...payload}=raw;
 for(const v of Object.values(payload))cleanText(v,E);
 const material=normalize('material_create',payload);
 if(!Array.isArray(aliases)||aliases.length>10||!Array.isArray(attributes)||attributes.length>20)bad(E,'IMPORT_ROW_LIMIT');
 const keys=new Set([normalizeMaterialLookup(material.name)]);
 const normalizedAliases=aliases.map(a=>{
  fields(a,['name','languageCode'],E);for(const v of Object.values(a))cleanText(v,E);
  // Reuse exact writer validation without inventing a persisted ID.
  if(typeof a.name!=='string'||!a.name.trim()||a.name.length>500||a.languageCode!=null&&(typeof a.languageCode!=='string'||a.languageCode.length>16))bad(E,'INVALID_ALIAS');
  const name=a.name.trim().normalize('NFC'),languageCode=a.languageCode?.trim().normalize('NFC')||null,key=normalizeMaterialLookup(name);
  if(keys.has(key))bad(E,'DUPLICATE_ALIAS_IN_ROW');keys.add(key);return {name,languageCode};
 });
 for(const a of attributes){
  fields(a,['key','type','unit','ordinal','confidence','value','evidenceRef'],E);
  for(const v of Object.values(a))cleanText(v,E);
 }
 // spec normalizer only uses ID and revision to validate the action envelope; expose its exact attribute validator via callback.
 const normalizedAttributes=attributes.length?normalize('bulk_attributes',attributes):[];
 const types=new Map();
 for(const a of normalizedAttributes){
  const t=JSON.stringify([a.type,a.unit]);
  if(types.has(a.key)&&types.get(a.key)!==t)bad(E,'ATTRIBUTE_CONTRACT_CONFLICT');
  types.set(a.key,t);
 }
 return {material,aliases:normalizedAliases,attributes:normalizedAttributes};
}
async function bounded(c,sql,limit,E){
 const rows=(await c.query(sql+' LIMIT '+(limit+1))).rows;
 if(rows.length>limit)throw new E(409,'CATALOG_LIMIT_REQUIRES_REVIEW');return rows;
}
export async function readMaterialImportSnapshot(c,E){
 return {
  materials:await bounded(c,'SELECT material_id,name,base_unit,system_code,category_code,product_type,manufacturing_material,status,redirect_to,revision FROM public.mvp_material_identities ORDER BY material_id',5000,E),
  aliases:await bounded(c,"SELECT alias_id,material_id,original_name,language_code,status FROM public.mvp_material_aliases ORDER BY alias_id",20000,E),
  attributes:await bounded(c,'SELECT s.material_id,s.revision AS spec_revision,a.attribute_key,a.value_type,a.unit,a.ordinal,a.confidence,a.number_value::text,a.text_value,a.boolean_value FROM public.mvp_material_specs s JOIN public.mvp_material_attributes a USING(spec_id) ORDER BY s.material_id,s.revision,a.attribute_key,a.ordinal',30000,E),
  types:await bounded(c,'SELECT attribute_key,value_type,unit FROM public.mvp_material_attribute_types ORDER BY attribute_key,value_type,unit',2000,E)
 };
}
const names=v=>[v.material.name,...v.aliases.map(a=>a.name)];
const typeKey=a=>JSON.stringify([a.type,a.unit]);
function decimalKey(x){let s=String(x);if(s.includes('.'))s=s.replace(/0+$/,'').replace(/\.$/,'');s=s.replace(/^(-?)0+(?=\d)/,'$1');return s==='-0'?'0':s;}
function sameAttr(a,b){
 return a.key===b.attribute_key&&a.type===b.value_type&&a.unit===b.unit&&a.ordinal===b.ordinal&&a.confidence===b.confidence&&
 (a.value===null?b.number_value===null&&b.text_value===null&&b.boolean_value===null:a.type==='number'?b.number_value!==null&&decimalKey(a.value)===decimalKey(b.number_value):a.type==='text'?a.value===b.text_value:a.value===b.boolean_value);
}
export function classifyMaterials(packet,snapshot,normalize,E){
 const digest=packageDigest(packet,E,'materials.create');
 const rows=packet.rows.map(raw=>{try{return {value:normalizeImportRow(raw,normalize,E)};}catch(e){if(e.status!==400)throw e;return {error:e.message};}});
 const index=buildMaterialIndex(snapshot.materials.map(m=>({id:m.material_id,unit:m.base_unit,name:m.name,redirectTo:m.redirect_to})));
 const activeAliases=snapshot.aliases.filter(a=>a.status==='active').map(a=>({materialId:a.material_id,name:a.original_name}));
 const historicalAliases=snapshot.aliases.map(a=>({materialId:a.material_id,name:a.original_name}));
 const existingNames=[...snapshot.materials.map(m=>({id:m.material_id,name:m.name})),...historicalAliases.map(a=>({id:a.materialId,name:a.name}))];
 const result=rows.map((entry,i)=>{
  if(entry.error)return {index:i,status:'invalid',message:entry.error};
  const v=entry.value,m=v.material,labels=names(v),display={index:i,name:m.name,category:m.categoryCode,unit:m.baseUnit,classification:Object.fromEntries(classes.map(k=>[k,m[k]])),aliases:v.aliases,attributes:v.attributes,evidenceRef:m.evidenceRef};
  const out=(status,message,matches=[])=>({...display,status,message,matches});
  if(v.attributes.some(a=>snapshot.types.some(t=>t.attribute_key===a.key&&(t.value_type!==a.type||t.unit!==a.unit))||rows.some((other,j)=>j!==i&&other.value?.attributes.some(b=>b.key===a.key&&typeKey(b)!==typeKey(a)))))return out('conflict','Конфликт типа или единицы характеристики');
  if(rows.some((other,j)=>j!==i&&other.value&&labels.some(n=>names(other.value).some(b=>near(n,b)))))return out('possible_duplicate','Похожее название или алиас в файле');
  // Canonical matching follows redirects. Match without unit first to expose unit conflicts.
  const matches=[...new Set(labels.flatMap(n=>exactAliasCandidates(index,historicalAliases,n,null)))].sort();
  if(matches.length){
   const old=matches.length===1?snapshot.materials.find(x=>x.material_id===matches[0]):null;
   const identity=old&&old.status==='active'&&old.base_unit===m.baseUnit&&classes.every((k,j)=>m[k]===null||m[k]===old[columns[j]]);
   const aliases=identity&&v.aliases.every(a=>activeAliases.some(b=>normalizeMaterialLookup(a.name)===normalizeMaterialLookup(b.name)&&exactAliasCandidates(index,[b],b.name,null).includes(old.material_id)&&snapshot.aliases.some(x=>x.material_id===b.materialId&&x.original_name===b.name&&(a.languageCode===null||a.languageCode===x.language_code))));
   const latest=old?Math.max(0,...snapshot.attributes.filter(a=>a.material_id===old.material_id).map(a=>a.spec_revision)):0;
   const attributes=identity&&v.attributes.every(a=>snapshot.attributes.some(b=>b.material_id===old.material_id&&b.spec_revision===latest&&sameAttr(a,b)));
   const primary=identity&&exactAliasCandidates(index,activeAliases,m.name,null).includes(old.material_id);
   return primary&&aliases&&attributes?out('existing','Уже существует; дополнений не требуется',matches):out('conflict','Совпадение имени/алиаса; характеристики или статус требуют проверки',matches);
  }
  const similar=[...new Set(existingNames.filter(x=>labels.some(n=>near(x.name,n))).map(x=>x.id))].sort();
  if(similar.length)return out('possible_duplicate','Похожее название; автоматического объединения нет',similar);
  return out('new','Добавить материал, алиасы и характеристики');
 });
 const counts={total:result.length,new:0,existing:0,possible_duplicate:0,conflict:0,invalid:0};
 for(const x of result)counts[x.status]++;
 return {packageDigest:digest,previewDigest:createHash('sha256').update(stable({digest,snapshot,rows:result},E)).digest('hex'),rows:result,counts};
}
