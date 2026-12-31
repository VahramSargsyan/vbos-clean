import {createHash,sign} from 'node:crypto';
import {workerFeedbackPrompt} from './feedback.mjs';
import {normalizeWorkerShiftCommand,normalizeWorkerShiftRead,isWorkerShiftId} from './worker-shift-command-contract.mjs';
const v4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
const local=v=>new Date(+new Date(v)+14400000).toISOString().slice(0,16);
export function parseWorkerShiftCommand(body,E){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||typeof body.requestId!=='string'||!v4.test(body.requestId)||!Object.hasOwn(body,'workerShift'))throw new E(400,'WORKER_SHIFT_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeWorkerShiftCommand(body.workerShift,E),h=hash('VBOS/AI/PROD/worker_shift_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function readWorkerShift(pool,input,E){
 const p=normalizeWorkerShiftRead(input,E);
 const [w,d,other,orders]=await Promise.all([
  pool.query('SELECT id,name,status FROM public.mvp_workers WHERE id=$1',[p.workerId]),
  pool.query("SELECT id,worker_id,day_date::text AS date,status,arrival_at,departure_at,revision FROM public.mvp_worker_days WHERE worker_id=$1 AND day_date=$2::date AND status<>'archived' LIMIT 1",[p.workerId,p.date]),
  pool.query("SELECT id,day_date::text AS date FROM public.mvp_worker_days WHERE worker_id=$1 AND status='open' AND day_date<>$2::date LIMIT 1",[p.workerId,p.date]),
  pool.query("SELECT o.id,o.title,o.status FROM public.mvp_worker_order_assignments a JOIN public.mvp_orders o ON o.id=a.order_id WHERE a.worker_id=$1 AND a.status='active' AND o.status IN ('open','active') AND NOT EXISTS(SELECT 1 FROM public.mvp_settings s WHERE s.setting_key='legacy_order_archive_v1:'||o.id::text AND s.setting_value='archived') ORDER BY o.title,o.id LIMIT 101",[p.workerId])
 ]);
 if(!w.rows[0])throw new E(404,'WORKER_SHIFT_WORKER_NOT_FOUND');
 const shift=d.rows[0]??null;
 const links=shift?(await pool.query("SELECT work_order_id AS order_id FROM public.mvp_worker_day_orders WHERE worker_day_id=$1 AND status='active' ORDER BY work_order_id LIMIT 101",[shift.id])).rows:[];
 const bounds=shift?(await pool.query("SELECT (SELECT count(*)::int FROM public.mvp_worker_tasks WHERE worker_day_id=$1 AND status='active') AS active_tasks,(SELECT max(end_at) FROM public.mvp_worker_tasks WHERE worker_day_id=$1 AND status='completed') AS latest_task_end,(SELECT max(d.end_clock)::text FROM public.mvp_work_log_details d JOIN public.mvp_work_days wd ON wd.id=d.work_day_id WHERE d.worker_id=$2 AND wd.day_date=$3::date) AS latest_worklog_end",[shift.id,p.workerId,p.date])).rows[0]:null;
 const feedback=await workerFeedbackPrompt(pool,p.workerId,shift?.id??null);
 return {worker:w.rows[0],date:p.date,shift,bounds,otherOpen:other.rows[0]??null,assignedOrders:orders.rows.slice(0,100),linkedOrderIds:links.slice(0,100).map(x=>x.order_id),truncated:orders.rows.length>100||links.length>100,model:'worker_attendance_only',...(feedback?{feedback}:{})};
}
export async function preflightWorkerShift({parsed,E,read,dayYerevan,now=()=>new Date()}){
 const p=parsed.p;const fail=(msg)=>{throw new E(409,msg)};
 if(p.date!==dayYerevan())fail('WORKER_SHIFT_NOT_TODAY');
 if((p.arrivalTime||p.departureTime)&&p.date+'T'+(p.arrivalTime||p.departureTime)>local(now()))fail('WORKER_SHIFT_FUTURE_TIME');
 const c=await read({workerId:p.workerId,date:p.date});
 if(c.worker?.id!==p.workerId||c.date!==p.date)fail('WORKER_SHIFT_CONTEXT_CHANGED');
 if(c.truncated)fail('WORKER_SHIFT_CONTEXT_TOO_LARGE');
 if(p.operation!=='close_shift'&&(c.worker.status!=='active'||!c.assignedOrders.some(o=>o.id===p.orderId)))fail('WORKER_SHIFT_ASSIGNMENT_REQUIRED');
 if(p.operation==='open_shift'){
  if(c.shift||c.otherOpen)fail('WORKER_SHIFT_ALREADY_EXISTS_OR_OTHER_OPEN');
 }else{
  if(c.shift?.id!==p.shiftId||c.shift?.revision!==p.revision||c.shift?.status!=='open'||c.shift.worker_id!==p.workerId||c.shift.date!==p.date)fail('WORKER_SHIFT_STALE');
  if(p.operation==='attach_order'&&c.linkedOrderIds.includes(p.orderId))fail('WORKER_SHIFT_ALREADY_LINKED');
  if(p.operation==='close_shift'){
   if(p.date+'T'+p.departureTime<c.shift.arrival_at)fail('WORKER_SHIFT_DEPARTURE_BEFORE_ARRIVAL');
   if(c.bounds?.active_tasks>0)fail('WORKER_SHIFT_ACTIVE_TASK');
   if(c.bounds?.latest_task_end&&p.date+'T'+p.departureTime<c.bounds.latest_task_end)fail('WORKER_SHIFT_DEPARTURE_BEFORE_TASK');
   if(c.bounds?.latest_worklog_end&&p.departureTime<c.bounds.latest_worklog_end.slice(0,5))fail('WORKER_SHIFT_DEPARTURE_BEFORE_WORKLOG');
  }
 }
 return c;
}
export async function runWorkerShiftCommand({parsed,config,E,read,write,dayYerevan,now=()=>new Date()}){
 const p=parsed.p,c=await preflightWorkerShift({parsed,E,read,dayYerevan,now}),close=p.operation==='close_shift',attach=p.operation==='attach_order';
 const expected={operation:p.operation,workerId:p.workerId,date:p.date,shiftId:p.shiftId,revision:p.revision,orderId:p.orderId??null};
 const result=await (close?write('worker_day_depart',{id:p.shiftId,revision:p.revision,departureAt:p.date+'T'+p.departureTime,closeReasonCode:p.reasonCode,closeReasonNote:p.reasonNote,requestKey:parsed.requestKey},expected):write('worker_day_arrive',{workerId:p.workerId,orderId:p.orderId,date:p.date,arrivalAt:attach?c.shift.arrival_at:p.date+'T'+p.arrivalTime,requestKey:parsed.requestKey},expected));
 const r=result?.item,unknown=()=>{throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY')};
 if(!result?.saved||!isWorkerShiftId(r?.id)||r.worker_id!==p.workerId||r.day_date!==p.date||r.status!==(close?'closed':'open')||typeof r.arrival_at!=='string'||r.arrival_at.slice(0,10)!==p.date)unknown();
 if(close&&(r.id!==p.shiftId||r.revision!==p.revision+1||r.departure_at!==p.date+'T'+p.departureTime||r.close_reason_code!==p.reasonCode))unknown();
 if(attach&&(r.id!==p.shiftId||r.revision!==p.revision||r.arrival_at!==c.shift.arrival_at||result.attachedExisting!==true||result.linkedOrder!==true))unknown();
 if(p.operation==='open_shift'&&(r.revision!==1||r.arrival_at!==p.date+'T'+p.arrivalTime||result.attachedExisting!==false||result.linkedOrder!==true))unknown();
 if(!close&&r.departure_at!=='')unknown();
 const receipt={version:1,contract:'AI_WORKER_SHIFT_RUNTIME_V1',committed:true,operation:'worker_shift_update',requestId:parsed.requestId,requestKey:parsed.requestKey,action:p.operation,workerId:p.workerId,date:p.date,shiftId:r.id,revision:r.revision,status:r.status,orderId:p.orderId??null,arrivalAt:r.arrival_at,departureAt:r.departure_at||null,reasonCode:close?r.close_reason_code:null,createdAt:now().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
