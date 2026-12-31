import {createHash,sign} from 'node:crypto';
import {normalizeWorkerTaskCommand,normalizeWorkerTaskRead} from './worker-task-command-contract.mjs';
import {readWorkerEvaluation} from './worker-evaluation.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const local=v=>new Date(+v+14400000).toISOString().slice(0,16);
export function parseWorkerTaskCommand(body,E){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||!V4.test(body.requestId??'')||!Object.hasOwn(body,'workerTask'))throw new E(400,'WORKER_TASK_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeWorkerTaskCommand(body.workerTask,E),h=hash('VBOS/AI/PROD/worker_task_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function readWorkerTaskScope(pool,input,E){
 const p=normalizeWorkerTaskRead(input,E);
 const worker=(await pool.query('SELECT id,name,status FROM public.mvp_workers WHERE id=$1',[p.workerId])).rows[0];
 if(!worker)throw new E(404,'WORKER_TASK_WORKER_NOT_FOUND');
 if(p.operation==='evaluation')return {worker,from:p.from,to:p.to,evaluation:await readWorkerEvaluation(pool,p.workerId,p.from,p.to,E)};
 const tasks=(await pool.query("SELECT id,worker_id,worker_day_id,order_id,day_date::text AS date,status,task_type,start_at,end_at,duration_minutes,result_qty::text AS result_qty,result_unit,management_minutes,outcome,problem,problem_type,rework,rework_minutes,notes,revision FROM public.mvp_worker_tasks WHERE worker_id=$1 AND day_date=$2::date AND status<>'archived' ORDER BY start_at DESC,id LIMIT 51",[p.workerId,p.date])).rows;
 const active=(await pool.query("SELECT id,worker_day_id,order_id,day_date::text AS date,start_at,revision,notes FROM public.mvp_worker_tasks WHERE worker_id=$1 AND status='active' LIMIT 1",[p.workerId])).rows[0]??null;
 const shift=(await pool.query("SELECT id,revision,status,arrival_at FROM public.mvp_worker_days WHERE worker_id=$1 AND day_date=$2::date AND status='open'",[p.workerId,p.date])).rows[0]??null;
 return {worker,date:p.date,shift,active,tasks:tasks.slice(0,50),truncated:tasks.length>50};
}
export async function preflightWorkerTask({parsed,E,pool,dayYerevan,now=()=>new Date()}){
 const p=parsed.p,fail=m=>{throw new E(409,m)};
 if(p.date!==dayYerevan()||p.date+'T'+(p.startClock??p.endClock)>local(now()))fail('WORKER_TASK_NOT_ACTUAL_TODAY');
 const c=await readWorkerTaskScope(pool,{operation:'tasks',workerId:p.workerId,date:p.date},E);
 if(!c.shift||c.worker.status!=='active')fail('WORKER_TASK_OPEN_SHIFT_REQUIRED');
 if(p.operation==='start'){
  if(c.shift.id!==p.workerDayId||c.active||p.date+'T'+p.startClock<c.shift.arrival_at)fail('WORKER_TASK_START_CONTEXT');
  const order=(await pool.query("SELECT 1 FROM public.mvp_worker_day_orders d JOIN public.mvp_worker_order_assignments a ON a.order_id=d.work_order_id AND a.worker_id=$3 AND a.status='active' JOIN public.mvp_orders o ON o.id=d.work_order_id AND o.status IN ('open','active') WHERE d.worker_day_id=$1 AND d.work_order_id=$2 AND d.status='active' AND NOT EXISTS(SELECT 1 FROM public.mvp_settings s WHERE s.setting_key='legacy_order_archive_v1:'||o.id::text AND s.setting_value='archived')",[p.workerDayId,p.orderId,p.workerId])).rows[0];
  if(!order)fail('WORKER_TASK_ORDER_NOT_ASSIGNED');
  const prev=(await pool.query("SELECT max(end_at) AS latest FROM public.mvp_worker_tasks WHERE worker_id=$1 AND day_date=$2::date AND status='completed'",[p.workerId,p.date])).rows[0]?.latest;
  if(prev&&p.date+'T'+p.startClock<prev)fail('WORKER_TASK_OVERLAP');
 }else{
  if(!c.active||c.active.id!==p.taskId||c.active.date!==p.date||c.active.revision!==p.revision||c.active.worker_day_id!==c.shift.id)fail('WORKER_TASK_STALE');
  const duration=(Date.parse(p.date+'T'+p.endClock+'Z')-Date.parse(c.active.start_at+'Z'))/60000;
  if(!Number.isInteger(duration)||duration<=0||p.managementMinutes>duration||p.reworkMinutes>duration)fail('WORKER_TASK_INVALID_DURATION');
 }
 return c;
}
export async function runWorkerTaskCommand({parsed,config,E,pool,dayYerevan,write,now=()=>new Date()}){
 const p=parsed.p,c=await preflightWorkerTask({parsed,E,pool,dayYerevan,now}),start=p.operation==='start';
 const fields=start?{workerId:p.workerId,orderId:p.orderId,workerDayId:p.workerDayId,startAt:p.date+'T'+p.startClock,notes:p.notes}:{id:p.taskId,revision:p.revision,endAt:p.date+'T'+p.endClock,taskType:p.taskType,outcome:p.outcome,managementMinutes:p.managementMinutes,resultQty:p.resultQty??'',resultUnit:p.resultUnit,problem:p.problem?'yes':'no',problemType:p.problemType,rework:p.rework?'yes':'no',reworkMinutes:p.reworkMinutes,...(p.notes!==undefined?{notes:p.notes}:{})};
 const result=await write(start?'worker_task_start':'worker_task_finish',{...fields,requestKey:parsed.requestKey});
 const r=result?.item,unknown=()=>{throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY')};
 if(!result?.saved||!r?.id||r.worker_id!==p.workerId||r.date_key!==p.date||r.worker_day_id!==c.shift.id||r.status!==(start?'active':'completed')||r.revision!==(start?1:p.revision+1)||r.order_id!==(start?p.orderId:c.active.order_id))unknown();
 if(start?r.start_at!==fields.startAt:r.id!==p.taskId||r.end_at!==fields.endAt||r.outcome!==p.outcome||r.management_minutes!==p.managementMinutes||r.rework!==p.rework||r.rework_minutes!==p.reworkMinutes||r.problem!==p.problem||r.task_type!==p.taskType||Number(r.result_qty??0)!==Number(p.resultQty??0)||r.result_unit!==p.resultUnit)unknown();
 const receipt={version:1,contract:'AI_WORKER_TASK_RUNTIME_V1',committed:true,operation:'worker_task_update',requestId:parsed.requestId,requestKey:parsed.requestKey,action:p.operation,workerId:p.workerId,date:p.date,taskId:r.id,revision:r.revision,status:r.status,orderId:r.order_id,startAt:r.start_at,endAt:r.end_at||null,createdAt:now().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
