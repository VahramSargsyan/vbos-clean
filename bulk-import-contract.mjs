import {createHash} from 'node:crypto';
const sha=v=>createHash('sha256').update(v).digest('hex');
const fail=(E,m)=>{throw new E(400,m);};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export function stable(x,E,d=0){
 if(d>8)fail(E,'IMPORT_NESTING_LIMIT');
 if(Array.isArray(x))return '['+x.map(v=>stable(v,E,d+1)).join(',')+']';
 if(object(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k],E,d+1)).join(',')+'}';
 return JSON.stringify(x);
}
export function packageDigest(p,E,operation='services.create'){
 if(!object(p)||Object.keys(p).some(k=>!['version','operation','rows'].includes(k))||p.version!==1||p.operation!==operation||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>100)fail(E,'INVALID_IMPORT_PACKAGE');
 const raw=stable(p,E);if(Buffer.byteLength(raw,'utf8')>131072)fail(E,'IMPORT_FILE_TOO_LARGE');
 return sha('VBOS_BULK_V1:'+raw);
}
export function packageKey(s,domain='SERVICES'){const h=sha('VBOS_'+domain+'_BULK_V1:'+s).slice(0,32).split('');h[12]='8';h[16]='8';const x=h.join('');return x.slice(0,8)+'-'+x.slice(8,12)+'-'+x.slice(12,16)+'-'+x.slice(16,20)+'-'+x.slice(20);}
export function selection(x,n,E){
 if(!Array.isArray(x)||!x.length||x.length>n||x.some(i=>!Number.isInteger(i)||i<0||i>=n)||new Set(x).size!==x.length)fail(E,'INVALID_IMPORT_SELECTION');
 return [...x].sort((a,b)=>a-b);
}
const norm=x=>String(x??'').trim().toLowerCase().replace(/\s+/gu,' ');
const tokens=x=>new Set(norm(x).replace(/[^\p{L}\p{N}]+/gu,' ').split(' ').filter(Boolean));
export function near(a,b){
 if(norm(a)===norm(b))return true;
 const x=tokens(a),y=tokens(b);
 if(!x.size||!y.size)return false;
 return [...x].filter(v=>y.has(v)).length/Math.max(x.size,y.size)>=0.8;
}
export function classifyPackage(packet,existing,validate,E){
 const digest=packageDigest(packet,E);
 const normalized=packet.rows.map(raw=>{
  try{
   if(!object(raw)||Object.keys(raw).some(k=>!['category','serviceName','defaultUnit','notes','actionCode'].includes(k)))fail(E,'CREATE_ONLY_FIELDS');
   return {value:validate(raw,E)};
  }catch(e){if(e.status!==400)throw e;return {error:e.message};}
 });
 const rows=normalized.map((entry,index)=>{
  if(entry.error)return {index,status:'invalid',message:entry.error};
  const v=entry.value,display={index,category:v.category,name:v.serviceName,unit:v.defaultUnit,actionCode:v.actionCode,notes:v.notes};
  const exact=existing.filter(x=>norm(x.category)===norm(v.category)&&norm(x.service_name)===norm(v.serviceName));
  if(normalized.some((other,j)=>j!==index&&other.value&&norm(other.value.category)===norm(v.category)&&near(other.value.serviceName,v.serviceName)))return {...display,status:'possible_duplicate',message:'Похожая строка в файле'};
  if(exact.length){
   const same=exact.length===1&&exact[0].status==='active'&&exact[0].default_unit===v.defaultUnit&&(exact[0].action_code??null)===v.actionCode&&(exact[0].notes??'')===v.notes;
   return {...display,status:same?'existing':'conflict',matches:exact.map(x=>x.service_id),message:same?'Уже существует':'Совпадение имени; проверь характеристики или архив'};
  }
  const candidates=existing.filter(x=>near(x.service_name,v.serviceName));
  if(candidates.length)return {...display,status:'possible_duplicate',matches:candidates.map(x=>x.service_id),message:'Похожее название; автоматического объединения нет'};
  if(!existing.some(x=>x.category===v.category&&x.status==='active'))return {...display,status:'invalid',message:'Используй существующую активную категорию'};
  return {...display,status:'new',message:'Добавить новую услугу'};
 });
 const counts={total:rows.length,new:0,existing:0,possible_duplicate:0,conflict:0,invalid:0};
 for(const row of rows)counts[row.status]++;
 return {packageDigest:digest,previewDigest:sha(stable({digest,existing,rows},E)),rows,counts};
}
