/* Plan owner work time separately from Calendar and accounting. */
import {orderPlanParent} from './order-payment-plan.mjs';
import {unionMinutes} from './domains/analytics/analytics-a1-model.mjs';
const PREFIX='order_time_plan_v1:',VERSION='ORDER_TIME_PLAN_V1';
const editable=o=>!o.legacy&&['open','active'].includes(o.status);
function minutes(v,E,status=400){
 const n=typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v)?Number(v):v;
 if(!Number.isSafeInteger(n)||n<0||n>600000)throw new E(status,'Некорректное плановое время (до 10000 часов).');
 return n;
}
async function current(db,id,uuid,E){
 const raw=(await db.query('SELECT setting_value FROM public.mvp_settings WHERE setting_key=$1',[PREFIX+id])).rows[0]?.setting_value;
 if(raw==null)return null;
 try{
  const x=JSON.parse(raw);
  if(x.version!==VERSION||x.orderId!==id||!Number.isInteger(x.revision)||x.revision<1||x.revision>2147483647||
     minutes(x.plannedMinutes,E,503)!==x.plannedMinutes||uuid(x.requestKey)!==x.requestKey)throw Error('invalid');
  return x;
 }catch{throw new E(503,'Сохранённый план времени повреждён. Не перезаписывай его.');}
}
export function summarizeOrderTime(rows,E){
 const owner=[],workers=new Map();let unknown=0;
 for(const row of rows){
  if(row.performer_mode==null){unknown++;continue;}
  const start=Date.parse(row.start_at),end=Date.parse(row.end_at);
  if(!['OWNER','JOINT','WORKER'].includes(row.performer_mode)||!Number.isFinite(start)||!Number.isFinite(end)||start>=end||
      (row.performer_mode!=='OWNER'&&!row.worker_id))throw new E(503,'Интервалы заказа не подтверждены.');
  const span={start,end};
  if(['OWNER','JOINT'].includes(row.performer_mode))owner.push(span);
  if(['WORKER','JOINT'].includes(row.performer_mode)){
   const list=workers.get(row.worker_id)||[];list.push(span);workers.set(row.worker_id,list);
  }
 }
 return {actualOwnerMinutes:owner.length?unionMinutes(owner):null,
  workerMinutes:workers.size?[...workers.values()].reduce((sum,x)=>sum+unionMinutes(x),0):null,
  unknownWorkLogs:unknown,workLogCount:rows.length};
}
async function readActual(db,id,E){
 // Same detailed elapsed intervals and owner/JOINТ scope as owner analytics;
 // all exact-order records, not the visible 10-record page.
 const q=await db.query("SELECT l.id,d.performer_mode,d.worker_id,(l.day_date+d.start_clock) AT TIME ZONE 'Asia/Yerevan' AS start_at,(l.day_date+d.end_clock) AT TIME ZONE 'Asia/Yerevan' AS end_at FROM public.mvp_work_logs l LEFT JOIN public.mvp_work_log_details d ON d.work_log_id=l.id WHERE l.order_id=$1 ORDER BY l.day_date,l.id LIMIT 10001",[id]);
 if(q.rows.length>10000)throw new E(503,'Слишком много записей для полного расчёта времени.');
 return summarizeOrderTime(q.rows,E);
}
function view(o,p,f){
 return {version:VERSION,orderId:o.id,revision:p?.revision??0,plannedMinutes:p?.plannedMinutes??null,editable:editable(o),...f,
  varianceMinutes:p&&f.actualOwnerMinutes!==null&&!f.unknownWorkLogs?f.actualOwnerMinutes-p.plannedMinutes:null};
}
export async function orderTimePlanRead({pool,orderId,uuid,AppError}){
 const id=uuid(orderId).toLowerCase(),db=await pool.connect();
 try{
  await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const order=await orderPlanParent(db,id,AppError);
  return view(order,await current(db,id,uuid,AppError),await readActual(db,id,AppError));
 }finally{await db.query('ROLLBACK').catch(()=>{});db.release();}
}
export async function orderTimePlanSave({pool,p,uuid,AppError}){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['orderId','requestKey','revision','plannedMinutes'].includes(k)))throw new AppError(400,'Некорректный план времени.');
 const id=uuid(p.orderId).toLowerCase(),key=uuid(p.requestKey).toLowerCase();
 const revision=typeof p.revision==='string'&&/^(0|[1-9]\d*)$/.test(p.revision)?Number(p.revision):p.revision;
 if(!Number.isInteger(revision)||revision<0||revision>=2147483647)throw new AppError(400,'Некорректная версия плана.');
 const plannedMinutes=minutes(p.plannedMinutes,AppError),db=await pool.connect();
 try{
  await db.query('BEGIN');
  const order=await orderPlanParent(db,id,AppError,true),old=await current(db,id,uuid,AppError);
  if(old?.requestKey===key){
   if(old.revision!==revision+1||old.plannedMinutes!==plannedMinutes)throw new AppError(409,'Ключ запроса уже использован с другим планом.');
   const result={saved:true,deduplicated:true,plan:view(order,old,await readActual(db,id,AppError))};
   await db.query('COMMIT');return result;
  }
  if(!editable(order))throw new AppError(409,'План можно менять только у открытого заказа Clean.');
  if((old?.revision??0)!==revision)throw new AppError(409,'План изменился. Обнови карточку заказа.');
  const next={version:VERSION,orderId:id,revision:revision+1,plannedMinutes,requestKey:key};
  await db.query('INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,changed_at=now()',[PREFIX+id,JSON.stringify(next)]);
  const result={saved:true,plan:view(order,next,await readActual(db,id,AppError))};
  await db.query('COMMIT');return result;
 }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}
