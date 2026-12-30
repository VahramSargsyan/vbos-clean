/* Owner-granted WorkLog diagnostics. Only bounded SELECTs for a single supplied real command.
 * No native action, no write, no automatic retry or release of a durable unknown claim. */
import {parseWorkLogPilot} from './assistant-worklog-pilot.mjs';
import {readWorkLogServiceReferences} from './worklog-service-source.mjs';
const FIXTURE_ID='00000000-0000-4000-8000-000000000000';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const cm=t=>Number(String(t).slice(0,2))*60+Number(String(t).slice(3,5));
const local=t=>new Date(+new Date(t)+14400000).toISOString();
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const steps={
 WORKLOG_FUTURE_FACT:'Укажи фактическое завершение работы, не будущее время.',
 WORKLOG_ORDER_UNAVAILABLE:'Проверь выбранный действующий заказ.',
 WORKLOG_DAY_NOT_OPEN:'Открой рабочий день нужной даты.',
 WORKLOG_ORDER_NOT_SELECTED:'Выбери этот заказ в рабочем дне («Начать работу»).',
 WORKLOG_WORKER_UNASSIGNED:'Назначь действующего сотрудника на этот заказ.',
 WORKLOG_WORKER_SHIFT_MISSING:'Открой отдельную смену сотрудника на эту дату.',
 WORKLOG_WORKER_SHIFT_CLOSED:'Смена сотрудника закрыта; проверь фактические данные.',
 WORKLOG_WORKER_SHIFT_ORDER_MISSING:'Привяжи этот заказ к открытой смене сотрудника.',
 WORKLOG_SERVICE_NOT_VERIFIED:'Выбери действующую услугу, правильную категорию и вид работы.',
 WORKLOG_OVERLAP:'Проверь пересечение с уже сохранённым временем исполнителя.',
 WORKLOG_GAP_REASON_REQUIRED:'Укажи причину разрыва перед этой работой.',
 WORKLOG_SUCCESSOR_GAP_REASON_REQUIRED:'Проверь причину разрыва перед следующей записью.',
 WORKLOG_TOO_MANY_INTERVALS:'Проверь историю в приложении: слишком много интервалов.',
 WORKLOG_PAYLOAD_ALREADY_CLAIMED:'Сверь исходную команду и квитанцию. Не повторяй неизвестный результат.',
 WORKLOG_PAYLOAD_COMMITTED:'Эти данные уже были сохранены. Не повторяй запись.',
 WORKLOG_REQUEST_NOT_AVAILABLE:'Запрос не найден в текущем разрешении или данные не совпадают.',
 WORKLOG_REQUEST_UNCERTAIN:'Результат неизвестен. Не повторяй; сверяй историю и квитанцию.',
 WORKLOG_REQUEST_NATIVE_FOUND:'В журнале есть запись с исходным ключом. Не создавай дубль.'
};
export function parseWorkLogDiagnostic(input,E){
 if(!plain(input)||Object.keys(input).some(k=>!['work','requestId'].includes(k))||!plain(input.work)||input.requestId!==undefined&&(typeof input.requestId!=='string'||!uuid.test(input.requestId)))throw new E(400,'WORKLOG_DIAG_INVALID_INPUT');
 const parsed=parseWorkLogPilot({requestId:input.requestId??FIXTURE_ID,work:input.work},E);
 const d=new Date(parsed.p.dayDate+'T00:00:00Z');
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==parsed.p.dayDate)throw new E(400,'WORKLOG_DIAG_INVALID_INPUT');
 return {parsed,priorRequestId:input.requestId?.toLowerCase()??null};
}
export async function diagnoseWorkLog({pool,parsed,priorRequestId=null,grantId=null,now=new Date(),localFixture=false,E}){
 const p=parsed.p,checks=[],blockers=[];
 const add=(name,ok,code=null,detail={})=>{checks.push({check:name,status:ok?'PASS':'BLOCKED',...(code?{code}:{}),...detail});if(!ok)blockers.push({code,nextStep:steps[code]||'Проверь данные в приложении.'});};
 const stamp=local(now),today=stamp.slice(0,10),hm=stamp.slice(11,16);
 add('actual_time',localFixture||p.dayDate<today||p.dayDate===today&&p.endClock<=hm,'WORKLOG_FUTURE_FACT');
 const [ord,legacy,day,assigned,catalog,used]=await Promise.all([
 pool.query('SELECT status FROM public.mvp_orders WHERE id=$1',[p.orderId]),
 pool.query("SELECT source_payload->>'status' AS status FROM public.mvp_legacy_import_map WHERE source_system='Working IP APP / M8C cutover baseline' AND source_entity='WorkOrders' AND target_id=$1 LIMIT 1",[p.orderId]),
 pool.query('SELECT id,status FROM public.mvp_work_days WHERE day_date=$1::date',[p.dayDate]),
 p.workerId?pool.query("SELECT w.status worker_status,a.status assignment_status FROM public.mvp_workers w LEFT JOIN public.mvp_worker_order_assignments a ON a.worker_id=w.id AND a.order_id=$2 WHERE w.id=$1",[p.workerId,p.orderId]):Promise.resolve({rows:[]}),
 readWorkLogServiceReferences(pool,E),
 pool.query("SELECT status,request_id,request_key,grant_id FROM public.mvp_ai_runtime_commands WHERE scope='worklog' AND payload_sha256=$1 AND created_at>clock_timestamp()-interval '24 hours' ORDER BY created_at DESC LIMIT 2",[parsed.payloadDigest])
 ]);
 const orderOK=['open','active'].includes(ord.rows[0]?.status)&&!['completed','cancelled','archived'].includes(legacy.rows[0]?.status);
 add('order',orderOK,'WORKLOG_ORDER_UNAVAILABLE');
 const ownerDay=day.rows[0],dayOK=ownerDay?.status==='open';
 add('owner_day',dayOK,'WORKLOG_DAY_NOT_OPEN');
 if(dayOK&&orderOK){const link=await pool.query('SELECT id FROM public.mvp_sessions WHERE day_id=$1 AND order_id=$2 LIMIT 1',[ownerDay.id,p.orderId]);add('order_selected',link.rows.length===1,'WORKLOG_ORDER_NOT_SELECTED');}
 if(p.workerId){
  const worker=assigned.rows[0],assignedOK=worker?.worker_status==='active'&&worker.assignment_status==='active';
  add('worker_assignment',assignedOK,'WORKLOG_WORKER_UNASSIGNED');
  const shifts=await pool.query("SELECT d.status,a.status AS order_status FROM public.mvp_worker_days d LEFT JOIN public.mvp_worker_day_orders a ON a.worker_day_id=d.id AND a.work_order_id=$2 WHERE d.worker_id=$1 AND d.day_date=$3::date",[p.workerId,p.orderId,p.dayDate]);
  const open=shifts.rows.filter(r=>r.status==='open');
  add('worker_shift',open.length>0,shifts.rows.length?'WORKLOG_WORKER_SHIFT_CLOSED':'WORKLOG_WORKER_SHIFT_MISSING');
  if(open.length)add('worker_shift_order',open.some(r=>r.order_status==='active'),'WORKLOG_WORKER_SHIFT_ORDER_MISSING');
 }
 const service=catalog.rows?.find(x=>x.status==='active'&&x.service_id===p.serviceId&&String(x.category).trim()===p.category&&x.action_code===p.actionCode);
 add('service',!catalog.unavailable&&typeof service?.service_name==='string'&&service.service_name.trim().length>0&&service.service_name.trim().length<=180,'WORKLOG_SERVICE_NOT_VERIFIED');
 if(dayOK){
  const d=await pool.query('SELECT performer_mode,worker_id,start_clock::text,end_clock::text,gap_reason FROM public.mvp_work_log_details WHERE work_day_id=$1 ORDER BY start_clock,work_log_id LIMIT 501',[ownerDay.id]);
  if(d.rows.length>500)add('interval_limit',false,'WORKLOG_TOO_MANY_INTERVALS');
  else {
   const rows=d.rows.filter(r=>p.performerMode!=='WORKER'&&r.performer_mode!=='WORKER'||p.workerId&&r.worker_id===p.workerId);
   const start=cm(p.startClock),end=cm(p.endClock),overlap=rows.some(r=>cm(r.start_clock)<end&&cm(r.end_clock)>start);
   add('interval_overlap',!overlap,'WORKLOG_OVERLAP');
   if(!overlap){let prev=null,next=null;for(const r of rows){const st=cm(r.start_clock),en=cm(r.end_clock);if(en<=start&&(prev===null||en>prev))prev=en;if(st>=end&&(!next||st<next.start))next={start:st,reason:r.gap_reason};}
    const gap=prev===null?0:start-prev,after=next?next.start-end:0;
    add('prior_gap',gap<=15||Boolean(p.gapReason),'WORKLOG_GAP_REASON_REQUIRED',{minutes:gap});
    add('successor_gap',after<=15||Boolean(next?.reason),'WORKLOG_SUCCESSOR_GAP_REASON_REQUIRED',{minutes:after});
   }
  }
 }
 if(used.rows.length){const committed=used.rows.some(x=>x.status==='committed');add('duplicate_payload',false,committed?'WORKLOG_PAYLOAD_COMMITTED':'WORKLOG_PAYLOAD_ALREADY_CLAIMED');}
 else add('duplicate_payload',true);
 if(priorRequestId){
  const r=(await pool.query("SELECT status,request_key FROM public.mvp_ai_runtime_commands WHERE request_id=$1 AND scope='worklog' AND grant_id=$2 AND payload_sha256=$3",[priorRequestId,grantId,parsed.payloadDigest])).rows[0];
  if(!r)add('request',false,'WORKLOG_REQUEST_NOT_AVAILABLE');
  else {const saved=await pool.query('SELECT id FROM public.mvp_work_logs WHERE request_key=$1',[r.request_key]);
   if(saved.rows.length)add('request',false,'WORKLOG_REQUEST_NATIVE_FOUND',{requestStatus:r.status,nativeRow:true});
   else add('request',false,'WORKLOG_REQUEST_UNCERTAIN',{requestStatus:r.status,nativeRow:false});
  }
 }
 // PASS checks never carry failure labels; result is a snapshot, not authorization or a write receipt.
 for(const c of checks)if(c.status==='PASS')delete c.code;
 return {contract:'AI_WORKLOG_DIAGNOSTIC_V1',readOnly:true,ready:blockers.length===0,checkedAt:new Date(now).toISOString(),checks,blockers};
}
