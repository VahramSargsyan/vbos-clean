// MAT-01: pure candidate primitives. No database, writer or runtime registration.
import {createHash} from 'node:crypto';
const fail = message => { throw new Error(message); };
const text = (v,max=500) => {
 if(typeof v!=='string'||!v.trim()||v.length>max) fail('INVALID_TEXT');
 return v.trim().normalize('NFC');
};
const materialId = v => {
 if(typeof v!=='string'||!/^MAT-[0-9]{4}-[0-9]{4,12}$/.test(v)) fail('INVALID_MATERIAL_ID');
 return v;
};
export const normalizeMaterialLookup = v => text(v).toLowerCase().replace(/\s+/gu,' ');
export function buildMaterialIndex(rows){
 if(!Array.isArray(rows)) fail('INVALID_IDENTITIES');
 const index=new Map();
 for(const row of rows){
  const id=materialId(row.id),unit=text(row.unit,30);
  if(index.has(id)) fail('DUPLICATE_MATERIAL_ID');
  const target=row.redirectTo==null?null:materialId(row.redirectTo);
  index.set(id,Object.freeze({id,unit,name:text(row.name),redirectTo:target}));
 }
 for(const item of index.values()){
  if(item.redirectTo===null) continue;
  const target=index.get(item.redirectTo);
  // One-hop redirects only: no chains, cycles, self links or incompatible units.
  if(!target||target.redirectTo!==null||target.id===item.id||target.unit!==item.unit) fail('INVALID_REDIRECT');
 }
 return index;
}
export function resolveMaterialId(index,id){
 const item=index.get(materialId(id));
 if(!item) fail('UNKNOWN_MATERIAL_ID');
 return item.redirectTo??item.id;
}
export function exactAliasCandidates(index,aliases,query,unit){
 const key=normalizeMaterialLookup(query),u=unit==null?null:text(unit,30),matches=new Set();
 const add=(id,label)=>{
  const canonical=resolveMaterialId(index,id),item=index.get(canonical);
  if((u===null||item.unit===u)&&normalizeMaterialLookup(label)===key) matches.add(canonical);
 };
 for(const item of index.values()) add(item.id,item.name);
 for(const alias of aliases) add(alias.materialId,alias.name);
 return [...matches].sort(); // Zero or multiple candidates are not automatic mappings.
}
export function validateInitialImport({materials,aliases,specs,refs,expected}){
 const index=buildMaterialIndex(materials);
 const counts={historical:index.size,canonical:[...index.values()].filter(x=>x.redirectTo===null).length};
 for(const [name,rows] of Object.entries({aliases,specs,refs})){
  if(!Array.isArray(rows)) fail('INVALID_IMPORT_ROWS');
  const seen=new Set();
  for(const row of rows){
   const id=text(row.id,120);
   if(seen.has(id)) fail('DUPLICATE_SOURCE_ID');
   seen.add(id);resolveMaterialId(index,row.materialId);
   if(name==='refs'){text(row.cardKey,64);text(row.sourceLineId,120);}
  }
  counts[name]=seen.size;
 }
 for(const [k,v] of Object.entries(counts)) if(expected?.[k]!==v) fail('IMPORT_COUNT_MISMATCH:'+k);
 return counts; // Count/ID/link checks only; not a full content or recipe parity receipt.
}
function decimal(v){
 if(typeof v!=='string'||!/^\d{1,18}(?:\.\d{1,12})?$/.test(v)) fail('INVALID_DECIMAL');
 const [whole,fraction='']=v.split('.');
 return {n:BigInt(whole+fraction),d:10n**BigInt(fraction.length)};
}
function gcd(a,b){while(b){[a,b]=[b,a%b];}return a;}
function rational(n,d){if(d<=0n)fail('INVALID_DENOMINATOR');const g=gcd(n,d);return {numerator:String(n/g),denominator:String(d/g)};}
const decimalKey=v=>{const {n,d}=decimal(v);return rational(n,d);};
export function purchaseUnitPrice({netLineTotal,quantity,baseUnitsPerPurchaseUnit}){
 const a=decimal(netLineTotal),q=decimal(quantity),p=decimal(baseUnitsPerPurchaseUnit);
 if(q.n<=0n||p.n<=0n)fail('INVALID_QUANTITY_OR_PACK');
 return rational(a.n*q.d*p.d,a.d*q.n*p.n);
}
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function receiptFingerprint(raw){
 const supplierId=text(raw.supplierId,120),date=text(raw.date,10),currency=text(raw.currency,3);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)fail('INVALID_DATE');
 if(!/^[A-Z]{3}$/.test(currency))fail('INVALID_CURRENCY');
 const number=raw.number==null?null:text(raw.number,120);
 const evidence=raw.evidenceSha256??null;
 if(evidence!==null&&(typeof evidence!=='string'||! /^[a-f0-9]{64}$/.test(evidence)))fail('INVALID_EVIDENCE_DIGEST');
 if(!Array.isArray(raw.lines)||!raw.lines.length||raw.lines.length>1000)fail('INVALID_RECEIPT_LINES');
 const seen=new Set();
 const lines=raw.lines.map(l=>{
  if(!Number.isSafeInteger(l.position)||l.position<1||seen.has(l.position))fail('INVALID_LINE_POSITION');
  seen.add(l.position);
  const quantity=decimalKey(l.quantity);if(quantity.numerator==='0')fail('INVALID_QUANTITY');
  return [l.position,text(l.originalName),text(l.purchaseUnit,30),quantity,decimalKey(l.lineTotal)];
 }).sort((a,b)=>a[0]-b[0]);
 const documentKey=number===null?null:digest([supplierId,date,number]);
 const contentKey=digest([supplierId,date,number,currency,decimalKey(raw.total),lines]);
 return {documentKey,contentKey,evidenceSha256:evidence};
}
export function compareReceiptFingerprints(a,b){
 const sameEvidence=a.evidenceSha256!==null&&a.evidenceSha256===b.evidenceSha256;
 const sameDocument=a.documentKey!==null&&a.documentKey===b.documentKey;
 const sameContent=a.contentKey===b.contentKey;
 if(sameEvidence||sameDocument) return sameContent?'DUPLICATE':'CONFLICT_REVIEW';
 return sameContent?'POTENTIAL_DUPLICATE_REVIEW':'DISTINCT';
}
