/* Calendar allocation, separate from Order time plan/WorkLog/finance. All calendar
 * writes use native scheduleAction, in one transaction. No order lifecycle mutation. */
import {createHash} from 'node:crypto';
import {scheduleAction} from './schedule.mjs';
import {calendarAutoVisible} from './schedule-policy.mjs';
import {normalizeCalendarCommand} from './calendar-command-contract.mjs';
export {normalizeCalendarCommand} from './calendar-command-contract.mjs';
const PREFIX='order_calendar_plan_v1:', VERSION='ORDER_CALENDAR_PLAN_V1', WORK='Рабочий выезд';
const editable=o=>!o.legacy&&['open','active'].includes(o.status);
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day=v=>new Date(Date.parse(v)+14400000).toISOString().slice(0,10);
const shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function subKey(key,i){const h=digest(['CALENDAR_V1',key,i]);return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);}
async function parent(db,id,E,lock=false){
 const o=(await db.query("SELECT o.id,o.title,o.object_id,o.status,o.planned_on::text, EXISTS(SELECT 1 FROM public.mvp_legacy_import_map m WHERE m.target_id=o.id AND m.source_entity='WorkOrders' AND m.source_system='Working IP APP / M8C cutover baseline') AS legacy FROM public.mvp_orders o WHERE o.id=$1"+(lock?' FOR UPDATE OF o':''),[id])).rows[0];
 if(!o)throw new E(404,'Заказ не найден.');return o;
}
async function state(db,id,E){
 const row=(await db.query('SELECT setting_value FROM public.mvp_settings WHERE setting_key=$1',[PREFIX+id])).rows[0];if(!row)return {revision:0,plannedDays:null,managed:false,paused:false};
 try{const x=JSON.parse(row.setting_value);if(x.version!==VERSION||x.orderId!==id||!Number.isInteger(x.revision)||x.revision<1||x.revision>2147483647||!(x.plannedDays===null||Number.isInteger(x.plannedDays)&&x.plannedDays>=1&&x.plannedDays<=365)||typeof x.managed!=='boolean'||typeof x.paused!=='boolean'||!uuidPattern.test(x.requestKey)||!(/^[a-f0-9]{64}$/.test(x.digest)))throw Error();return x;}catch{throw new E(503,'CALENDAR_PLAN_CORRUPT');}
}
async function facts(db,id,E){
 const [a,b]=await Promise.all([
 db.query("SELECT id,revision,status,schedule_date::text AS date,start_at,end_at,item_type FROM public.mvp_schedule_items WHERE order_id=$1 AND item_type IN ('Работа','Рабочий выезд') AND status<>'archived' ORDER BY start_at,id LIMIT 1501",[id]),
 db.query("SELECT DISTINCT day_date::text AS date FROM public.mvp_work_logs WHERE order_id=$1 ORDER BY 1 LIMIT 1001",[id])]);
 if(a.rows.length>1500||b.rows.length>1000)throw new E(503,'CALENDAR_PLAN_LIMIT');
 return {items:a.rows,actualDates:b.rows.map(x=>x.date)};
}
export function summarizeCalendar(p,f,today,E=Error){
 const actual=new Set(f.actualDates),scheduled=new Set(),future=new Set(),missed=new Set();
 for(const x of f.items)if(x.status!=='cancelled'){
  let at=day(x.start_at),end=day(new Date(+new Date(x.end_at)-1));let n=0;
  for(;at<=end;at=shift(at,1)){if(++n>370)throw new E(503,'CALENDAR_RANGE_LIMIT');scheduled.add(at);if(actual.has(at))continue;if(at>=today&&x.status==='planned')future.add(at);else if(at<today)missed.add(at);}
 }
 const covered=new Set([...actual,...future]);
 return {scheduledDays:scheduled.size,actualDays:actual.size,futureDays:future.size,missedDays:missed.size,
  remainingToSchedule:p.plannedDays===null?null:Math.max(0,p.plannedDays-covered.size),
  overPlanDays:p.plannedDays===null?null:Math.max(0,covered.size-p.plannedDays)};
}
function view(o,p,f,today,E){
 return {version:VERSION,orderId:o.id,revision:p.revision,plannedDays:p.plannedDays,managed:p.managed,paused:p.paused,editable:editable(o),today,actualDates:f.actualDates,
  items:f.items.map(x=>({...x,workRecorded:f.actualDates.includes(x.date)})),...summarizeCalendar(p,f,today,E)};
}
export async function orderCalendarRead({pool,orderId,uuid,dayYerevan,AppError:E}){
 const id=uuid(orderId).toLowerCase(),db=await pool.connect();try{await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');return view(await parent(db,id,E),await state(db,id,E),await facts(db,id,E),dayYerevan(),E);}finally{await db.query('ROLLBACK').catch(()=>{});db.release();}
}
// Read-side suppression is explicit and durable; old order date and auto mirror
// are retained as source/history. Once work dates are explicitly managed, use them.

export async function orderCalendarSave({pool,p,uuid,safeDate,dayYerevan,AppError:E}){
 const {requestKey,...raw}=p||{},key=uuid(requestKey).toLowerCase(),cmd=normalizeCalendarCommand(raw,E),id=cmd.orderId,h=digest(cmd),db=await pool.connect();
 try{await db.query('BEGIN');const o=await parent(db,id,E,true),old=await state(db,id,E),today=dayYerevan();
  if(old.requestKey===key){if(old.digest!==h)throw new E(409,'CALENDAR_REQUEST_CONFLICT');const plan=view(o,old,await facts(db,id,E),today,E);await db.query('COMMIT');return {saved:true,deduplicated:true,plan};}
  if(!editable(o))throw new E(409,'CALENDAR_ORDER_NOT_EDITABLE');if(old.revision!==cmd.revision)throw new E(409,'CALENDAR_STALE_PLAN');
  // Lock all three schedule writers for consistent overlap checks with native UI.
  await db.query('LOCK TABLE public.mvp_schedule_items,public.mvp_schedule_order_items,public.mvp_schedule_lead_items IN SHARE ROW EXCLUSIVE MODE');
  const f=await facts(db,id,E),byId=new Map(f.items.map(x=>[x.id,x])),actual=new Set(f.actualDates);
  const ensureFuture=x=>{if(x.status!=='planned'||x.date<today||[...actual].some(d=>d>=x.date&&d<=day(new Date(+new Date(x.end_at)-1))))throw new E(409,'CALENDAR_PAST_OR_RECORDED');};
  const take=x=>{const row=byId.get(x.id);if(!row||row.revision!==x.revision)throw new E(409,'CALENDAR_STALE_ITEM');ensureFuture(row);return row;};
  const destination=(date,startClock,endClock)=>{if(date<today||actual.has(date)||date>shift(today,365))throw new E(409,'CALENDAR_DATE_NOT_AVAILABLE');return {date,startAt:date+'T'+startClock,endAt:date+'T'+endClock};};
  const moves=cmd.operation==='move'?cmd.moves.map(x=>{const row=take(x);if(row.date!==day(new Date(+new Date(row.end_at)-1)))throw new E(409,'CALENDAR_MULTI_DAY_LEGACY_EDIT_IN_CALENDAR');return {...destination(x.date,x.startClock,x.endClock),row};}):[];
  const adds=['add_dates','resume'].includes(cmd.operation)?cmd.dates.map(d=>destination(d,cmd.startClock,cmd.endClock)):[];
  const cancellations=cmd.operation==='cancel'?cmd.itemIds.map(take):cmd.operation==='pause'?f.items.filter(x=>x.status==='planned'&&x.date>=today&&!actual.has(x.date)).map(x=>{ensureFuture(x);return x;}):[];
  const skip=moves.map(x=>x.row.id);
  const targets=[...moves,...adds];
  for(const t of targets){
   // A second work visit for this order on the same day is not an additional allocated day.
   if(f.items.some(x=>x.status!=='cancelled'&&!skip.includes(x.id)&&t.date>=x.date&&t.date<=day(new Date(+new Date(x.end_at)-1))))throw new E(409,'CALENDAR_DUPLICATE_DATE');
   if(targets.filter(x=>x.date===t.date).length!==1)throw new E(409,'CALENDAR_DUPLICATE_DATE');
   const conflict=(await db.query(`SELECT id FROM (
    SELECT id,order_id,start_at,end_at,status FROM public.mvp_schedule_items WHERE NOT(id=ANY($3::uuid[]))
    UNION ALL SELECT s.id,s.order_id,s.start_at,s.end_at,s.status FROM public.mvp_schedule_order_items s WHERE s.order_id<>$4 AND ${calendarAutoVisible('s')}
    UNION ALL SELECT id,order_id,start_at,end_at,status FROM public.mvp_schedule_lead_items
    ) s WHERE status='planned' AND start_at < $2::timestamptz AND end_at > $1::timestamptz LIMIT 1`,[t.startAt+':00+04:00',t.endAt+':00+04:00',skip,id])).rows[0];
   if(conflict)throw new E(409,'CALENDAR_TIME_CONFLICT');
  }
  let i=0;const save=x=>scheduleAction({pool,transactionClient:db,type:'schedule_save',p:x,key:subKey(key,i++),uuid,safeDate,AppError:E});
  for(const x of cancellations)await save({id:x.id,revision:x.revision,status:'cancelled'});
  for(const t of moves)await save({id:t.row.id,revision:t.row.revision,startAt:t.startAt,endAt:t.endAt});
  for(const t of adds)await save({revision:0,startAt:t.startAt,endAt:t.endAt,orderId:id,itemType:WORK,title:o.title,status:'planned'});
  const next={version:VERSION,orderId:id,revision:old.revision+1,plannedDays:cmd.operation==='set_days'?cmd.plannedDays:old.plannedDays,managed:old.managed||cmd.operation!=='set_days',paused:cmd.operation==='pause'?true:['add_dates','resume','move'].includes(cmd.operation)?false:old.paused,requestKey:key,digest:h};
  await db.query('INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,changed_at=now()',[PREFIX+id,JSON.stringify(next)]);
  const plan=view(o,next,await facts(db,id,E),today,E);await db.query('COMMIT');return {saved:true,plan};
 }catch(err){await db.query('ROLLBACK').catch(()=>{});throw err;}finally{db.release();}
}
