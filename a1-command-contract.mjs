/* Shared narrow owner A1 command, no arbitrary actions or finance. */
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function validA1Date(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<'2000-01-01'||date>'2099-12-31')return false;
 const t=Date.parse(date+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date;
}
export function normalizeA1Command(input,E){
 const bad=()=>{throw new E(400,'A1_INVALID_COMMAND')};
 if(!plain(input)||!['create','complete'].includes(input.operation)||!validA1Date(input.date))bad();
 const p={operation:input.operation,date:input.date,revision:input.revision};
 const keys=p.operation==='create'?['operation','date','revision','goal','reason','notes']:['operation','date','revision','id','outcome','outcomeNote'];
 if(Object.keys(input).some(k=>!keys.includes(k))||!Number.isInteger(p.revision)||p.revision<0||p.revision>2147483646)bad();
 function txt(v,max,required){if(v===undefined&&!required)return '';if(typeof v!=='string'||v.length>max||/\p{Cc}/u.test(v)||required&&!v.trim())bad();return v.trim()}
 if(p.operation==='create'){
  if(p.revision!==0)bad();p.goal=txt(input.goal,1000,true);p.reason=txt(input.reason,2000,true);p.notes=txt(input.notes,5000,false);
 }else{
  if(p.revision<1||input.id!=='DA1-'+p.date||!['COMPLETED','PARTIAL','NOT_COMPLETED'].includes(input.outcome))bad();
  p.id=input.id;p.outcome=input.outcome;p.outcomeNote=txt(input.outcomeNote,3000,false);
 }
 return p;
}
