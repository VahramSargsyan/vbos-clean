/* Shared bounded voice contract for EXTERNAL masters, NOT worker or payroll records. */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isMasterCreateId=v=>typeof v==='string'&&UUID.test(v);
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
const allowed=(v,keys)=>plain(v)&&Object.keys(v).every(k=>keys.includes(k));
const bad=E=>{throw new E(400,'MASTER_CREATE_INVALID_COMMAND');};
function text(v,max,E,required=false){
 if(typeof v!=='string'||/\p{Cc}|\p{Cf}/u.test(v))bad(E);
 const s=v.trim().replace(/\s+/gu,' ');
 if(s.length>max||required&&!s)bad(E);
 return s;
}
// Match existing normalizeMasterPhone; canonical Armenian local number and international number.
export function canonicalVoiceMasterPhone(raw,E){
 const s=text(raw,100,E).replace(/[\s().-]+/g,'');
 if(!s)return '';
 if(!/^(?:\+|00)?[0-9]+$/.test(s))bad(E);
 const international=s.startsWith('+')||s.startsWith('00');
 const digits=s.startsWith('+')?s.slice(1):s.startsWith('00')?s.slice(2):s;
 if(digits.startsWith('374')){
  if(digits.length!==11||(international&&digits.startsWith('3740')))bad(E);
  return '+'+digits;
 }
 if(international){
  if(digits.length<8||digits.length>15)bad(E);
  return '+'+digits;
 }
 if(digits.startsWith('0')&&digits.length===9)return '+374'+digits.slice(1);
 bad(E);
}
export function normalizeMasterCreateCommand(input,E){
 if(!allowed(input,['name','phone','serviceArea'])||!Object.hasOwn(input,'name'))bad(E);
 const name=text(input.name,300,E,true);
 if(!/\p{L}/u.test(name))bad(E);
 return {name,phone:Object.hasOwn(input,'phone')?canonicalVoiceMasterPhone(input.phone,E):'',serviceArea:Object.hasOwn(input,'serviceArea')?text(input.serviceArea,500,E):''};
}
export function normalizeMasterCreateRead(input,E){
 const fail=()=>{throw new E(400,'MASTER_CREATE_INVALID_READ');};
 if(!allowed(input,['operation','query'])||Object.keys(input).length!==2||input.operation!=='lookup_master'||typeof input.query!=='string'||/\p{Cc}|\p{Cf}/u.test(input.query)||input.query.length>300)fail();
 const query=input.query.trim().replace(/\s+/gu,' ');
 if(query.length<2||query.length>300)fail();
 return {operation:'lookup_master',query};
}
