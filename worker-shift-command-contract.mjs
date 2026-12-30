/* Narrow worker attendance contract: actual shift, not owner-day, wages or task logs. */
const U=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const isWorkerShiftId=v=>typeof v==='string'&&U.test(v);
export const validShiftDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='2000-01-01'&&v<='2099-12-31'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
export const shiftReasons=['work_done_early','no_work_front','no_materials','site_problem','personal_reason','manager_decision','unwell','activity_not_recorded','other'];
export function normalizeWorkerShiftRead(x,E){
 if(!plain(x)||Object.keys(x).length!==2||!isWorkerShiftId(x.workerId)||!validShiftDate(x.date))throw new E(400,'WORKER_SHIFT_INVALID_READ');
 return {workerId:x.workerId.toLowerCase(),date:x.date};
}
export function normalizeWorkerShiftCommand(x,E){
 const bad=()=>{throw new E(400,'WORKER_SHIFT_INVALID_COMMAND')};
 if(!plain(x)||!['open_shift','attach_order','close_shift'].includes(x.operation)||!validShiftDate(x.date)||!isWorkerShiftId(x.workerId))bad();
 const p={operation:x.operation,workerId:x.workerId.toLowerCase(),date:x.date};
 const keys=['operation','workerId','date','shiftId','revision'];
 if(x.operation==='open_shift'){
  keys.push('orderId','arrivalTime');if(x.shiftId!==null||x.revision!==0||!isWorkerShiftId(x.orderId)||typeof x.arrivalTime!=='string'||!time.test(x.arrivalTime))bad();
  return Object.keys(x).some(k=>!keys.includes(k))?bad():{...p,shiftId:null,revision:0,orderId:x.orderId.toLowerCase(),arrivalTime:x.arrivalTime};
 }
 if(!isWorkerShiftId(x.shiftId)||!Number.isInteger(x.revision)||x.revision<1||x.revision>2147483646)bad();
 p.shiftId=x.shiftId.toLowerCase();p.revision=x.revision;
 if(x.operation==='attach_order'){
  keys.push('orderId');if(!isWorkerShiftId(x.orderId))bad();p.orderId=x.orderId.toLowerCase();
 }else{
  keys.push('departureTime','reasonCode','reasonNote');
  if(typeof x.departureTime!=='string'||!time.test(x.departureTime)||!shiftReasons.includes(x.reasonCode))bad();
  const note=x.reasonNote===undefined?'':x.reasonNote;if(typeof note!=='string'||note.length>2000||/\p{Cc}/u.test(note)||x.reasonCode==='other'&&!note.trim())bad();
  p.departureTime=x.departureTime;p.reasonCode=x.reasonCode;p.reasonNote=note.trim();
 }
 if(Object.keys(x).some(k=>!keys.includes(k)))bad();
 return p;
}
