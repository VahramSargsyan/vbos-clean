/* Owner day and presence are distinct. Selected order is context, not day ownership. */
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function validWorkdayDate(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<'2000-01-01'||date>'2099-12-31')return false;
 const t=Date.parse(date+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date;
}
function id(v,bad){if(typeof v!=='string'||!UUID.test(v))bad();return v.toLowerCase()}
export function normalizeWorkdayRead(input,E){
 const bad=()=>{throw new E(400,'WORKDAY_INVALID_READ')};
 if(!plain(input)||Object.keys(input).some(k=>!['date','orderId'].includes(k))||input.date!==undefined&&!validWorkdayDate(input.date))bad();
 return {orderId:id(input.orderId,bad),...(input.date===undefined?{}:{date:input.date})};
}
export function normalizeWorkdayCommand(input,E){
 const bad=()=>{throw new E(400,'WORKDAY_INVALID_COMMAND')};
 if(!plain(input)||!['open_day','close_day','arrive','depart'].includes(input.operation)||!validWorkdayDate(input.date))bad();
 const p={operation:input.operation,date:input.date,orderId:id(input.orderId,bad),objectId:id(input.objectId,bad),dayId:input.operation==='open_day'?null:id(input.dayId,bad)};
 const base=['operation','date','orderId','objectId','dayId'];
 if(input.operation==='open_day'&&input.dayId!==null)bad();
 if(input.operation==='arrive'){
  base.push('arrivalTime');if(typeof input.arrivalTime!=='string'||!TIME.test(input.arrivalTime))bad();p.arrivalTime=input.arrivalTime;
 }
 if(input.operation==='depart'){
  base.push('presenceId','revision','departureTime');p.presenceId=id(input.presenceId,bad);
  if(!Number.isInteger(input.revision)||input.revision<1||input.revision>2147483646||typeof input.departureTime!=='string'||!TIME.test(input.departureTime))bad();
  p.revision=input.revision;p.departureTime=input.departureTime;
 }
 if(Object.keys(input).some(k=>!base.includes(k)))bad();
 return p;
}
