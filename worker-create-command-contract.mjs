/* Narrow assistant worker create: one explicit roster entry, no lifecycle/payroll/assignment. */
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const badText=/[\p{Cc}\p{Cf}]/u;
const keys=['operation','name','phone','roleTitle'];
export const isWorkerCreateId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export const workerNameDuplicateKey=v=>String(v??'').normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().replace(/\s+/gu,' ').toLowerCase();
export const workerPhoneDuplicateKey=v=>String(v??'').replace(/\D/g,'');
// Compare clear Armenian trunk/international variants without changing native storage/format.
// An unqualified eight-digit string remains literal; no country guessing or data rewriting.
export function workerPhoneMatchKey(v){
 const n=workerPhoneDuplicateKey(v);
 if(/^0\d{8}$/.test(n))return '374'+n.slice(1);
 if(/^00374\d{8}$/.test(n))return n.slice(2);
 return n;
}
export function normalizeWorkerCreateRead(input,E){
 if(!plain(input)||Object.keys(input).length!==2||!Object.hasOwn(input,'operation')||!Object.hasOwn(input,'query')||input.operation!=='lookup_worker'||typeof input.query!=='string'||input.query.length>160||badText.test(input.query)||input.query.trim().length<2)throw new E(400,'WORKER_CREATE_INVALID_READ');
 return {operation:'lookup_worker',query:input.query.normalize('NFC').trim().replace(/\s+/gu,' ')};
}
export function normalizeWorkerCreateCommand(input,E){
 const bad=()=>{throw new E(400,'WORKER_CREATE_INVALID_COMMAND')};
 if(!plain(input)||!Object.hasOwn(input,'operation')||input.operation!=='create'||!Object.hasOwn(input,'name')||Object.keys(input).some(k=>!keys.includes(k)))bad();
 function txt(v,max,required=false){
  if(v===undefined&&!required)return '';
  if(typeof v!=='string'||v.length>max||badText.test(v))bad();
  const t=v.normalize('NFC').trim().replace(/\s+/gu,' ');
  if(t.length>max||required&&(!t||!/\p{L}/u.test(t)))bad();
  return t;
 }
 const name=txt(input.name,160,true),roleTitle=txt(input.roleTitle,160);
 let phone=input.phone===undefined?'':input.phone;
 if(typeof phone!=='string'||phone.length>60||badText.test(phone))bad();
 phone=phone.trim();
 if(phone&&(!/^\+?[\d\s().-]+$/.test(phone)||workerPhoneDuplicateKey(phone).length<7||workerPhoneDuplicateKey(phone).length>20))bad();
 return {operation:'create',name,phone,roleTitle};
}
