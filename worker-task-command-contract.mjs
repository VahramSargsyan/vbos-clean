/* Explicit individual work only; never joint WorkLog, attendance, payroll or score edits. */
import {isWorkerShiftId as id,validShiftDate as date} from './worker-shift-command-contract.mjs';
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v), clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const text=(v,max,required=false)=>typeof v==='string'&&v.length<=max&&!/\p{Cc}/u.test(v)&&(!required||v.trim().length>0);
export function normalizeWorkerTaskRead(x,E){
 const bad=()=>{throw new E(400,'WORKER_TASK_INVALID_READ')};
 if(!plain(x)||!id(x.workerId))bad();
 if(x.operation==='tasks'&&date(x.date)&&Object.keys(x).every(k=>['operation','workerId','date'].includes(k)))return {operation:x.operation,workerId:x.workerId.toLowerCase(),date:x.date};
 if(x.operation==='evaluation'&&date(x.from)&&date(x.to)&&x.from<=x.to&&(Date.parse(x.to)-Date.parse(x.from))/86400000<=365&&Object.keys(x).every(k=>['operation','workerId','from','to'].includes(k)))return {operation:x.operation,workerId:x.workerId.toLowerCase(),from:x.from,to:x.to};
 bad();
}
export function normalizeWorkerTaskCommand(x,E){
 const bad=()=>{throw new E(400,'WORKER_TASK_INVALID_COMMAND')};
 if(!plain(x)||!['start','finish'].includes(x.operation)||!id(x.workerId)||!date(x.date))bad();
 const base={operation:x.operation,workerId:x.workerId.toLowerCase(),date:x.date};
 if(x.notes!==undefined&&!text(x.notes,2000))bad();
 if(x.operation==='start'){
  if(Object.keys(x).some(k=>!['operation','workerId','date','orderId','workerDayId','startClock','notes'].includes(k))||!id(x.orderId)||!id(x.workerDayId)||typeof x.startClock!=='string'||!clock.test(x.startClock)||!text(x.notes,2000,true))bad();
  return {...base,orderId:x.orderId.toLowerCase(),workerDayId:x.workerDayId.toLowerCase(),startClock:x.startClock,notes:x.notes.trim()};
 }
 const keys=['operation','workerId','date','taskId','revision','endClock','taskType','outcome','managementMinutes','resultQty','resultUnit','problem','problemType','rework','reworkMinutes','notes'];
 if(Object.keys(x).some(k=>!keys.includes(k))||!id(x.taskId)||!Number.isInteger(x.revision)||x.revision<1||x.revision>2147483646||typeof x.endClock!=='string'||!clock.test(x.endClock)||!text(x.taskType,200,true)||x.taskType.trim()==='WORK_SESSION'||!['COMPLETED','PARTIAL','NOT_COMPLETED','WITH_ERROR'].includes(x.outcome)||!Number.isInteger(x.managementMinutes)||x.managementMinutes<0||x.managementMinutes>1440||typeof x.problem!=='boolean'||typeof x.rework!=='boolean'||!Number.isInteger(x.reworkMinutes)||x.reworkMinutes<0||x.reworkMinutes>1440||!x.rework&&x.reworkMinutes!==0)bad();
 if(x.problem&&!text(x.problemType,500,true)||!x.problem&&x.problemType!==undefined&&x.problemType!=='')bad();
 if(x.resultQty!==undefined&&x.resultQty!==null&&(typeof x.resultQty!=='number'||!Number.isFinite(x.resultQty)||x.resultQty<0||!/^[0-9]{1,11}(\.[0-9]{1,3})?$/.test(String(x.resultQty))))bad();
 if(x.resultQty>0&&!text(x.resultUnit,100,true)||x.resultUnit!==undefined&&!text(x.resultUnit,100))bad();
 return {...base,taskId:x.taskId.toLowerCase(),revision:x.revision,endClock:x.endClock,taskType:x.taskType.trim(),outcome:x.outcome,managementMinutes:x.managementMinutes,resultQty:x.resultQty??null,resultUnit:x.resultUnit?.trim()??'',problem:x.problem,problemType:x.problem?x.problemType.trim():'',rework:x.rework,reworkMinutes:x.reworkMinutes,...(x.notes!==undefined?{notes:x.notes.trim()}: {})};
}
