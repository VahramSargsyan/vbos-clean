import {createHash,sign} from 'node:crypto';
import {normalizeWorkdayCommand,normalizeWorkdayRead} from './workday-command-contract.mjs';
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
const localTime=v=>{const t=new Date(v).getTime();return v!=null&&Number.isFinite(t)?new Date(t+4*3600000).toISOString().slice(11,16):null};
const dateKey=v=>{if(v==null)return null;const t=new Date(v);return Number.isFinite(t.getTime())?t.toISOString().slice(0,10):null};
export function parseWorkdayCommand(body,E){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||typeof body.requestId!=='string'||!V4.test(body.requestId)||!Object.hasOwn(body,'workday'))throw new E(400,'WORKDAY_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeWorkdayCommand(body.workday,E),h=hash('VBOS/AI/PROD/workday_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
/* Narrow read projection; no logs, notes, contact details, finance or inferred focus order. */
export async function readWorkdayContext({pool,input,dayYerevan,E}){
 const p=normalizeWorkdayRead(input,E),date=p.date??dayYerevan();
 const [orders,days,sessions,visits]=await Promise.all([
  pool.query("SELECT o.id,o.object_id,o.status,EXISTS(SELECT 1 FROM public.mvp_settings s WHERE s.setting_key='legacy_order_archive_v1:'||o.id::text AND s.setting_value='archived') AS archived FROM public.mvp_orders o WHERE id=$1::uuid",[p.orderId]),
  pool.query("SELECT id,day_date::text AS day_date,status FROM public.mvp_work_days WHERE day_date=$1::date",[date]),
  pool.query("SELECT s.id,s.order_id,d.day_date::text AS day_date FROM public.mvp_sessions s JOIN public.mvp_work_days d ON d.id=s.day_id WHERE s.ended_at IS NULL LIMIT 1"),
  pool.query("SELECT id,day_id,day_date::text AS day_date,object_id,order_id,status,revision,arrived_at FROM public.mvp_object_presence WHERE status='open' LIMIT 1")
 ]);
 const order=orders.rows[0];if(!order)throw new E(404,'WORKDAY_ORDER_NOT_FOUND');
 return {date,order,day:days.rows[0]??null,activeSession:sessions.rows[0]??null,activePresence:visits.rows[0]??null,model:{day:'global_owner_day',order:'explicit_context',presence:'separate_owner_visit',session:'separate_work_interval'}};
}
/* Mutations use guarded native day/presence action callback, never direct assistant writes.
 * write(type,payload) must route to native action. day_open requires expectedDate
 * + absent-day assertion; day_close requires expectedDate+expectedDayId in its transaction.
 */
// Validate before the durable claim so an expected rejection (e.g. an active visit)
 // does not permanently consume a legitimate later command with the same payload.
export async function preflightWorkdayCommand({parsed,E,read,dayYerevan,now=()=>new Date()}){
 const p=parsed.p,fail=(code,msg)=>{throw new E(code,msg)};
 if(p.date!==dayYerevan())fail(409,'WORKDAY_NOT_TODAY');
 const context=await read({orderId:p.orderId,date:p.date});
 if(context?.date!==p.date||context?.order?.id!==p.orderId||context.order.object_id!==p.objectId)fail(409,'WORKDAY_ORDER_CONTEXT_CHANGED');
 if(['open_day','arrive'].includes(p.operation)&&(context.order.archived||!['open','active'].includes(context.order.status)))fail(409,'WORKDAY_ORDER_UNAVAILABLE');
 const d=context.day;
 if(p.operation==='open_day'){
  if(d||context.activeSession||context.activePresence)fail(409,'WORKDAY_ALREADY_EXISTS_OR_ACTIVE');
 }else{
  if(d?.id!==p.dayId||d.status!=='open'||d.day_date!==p.date)fail(409,'WORKDAY_STALE_DAY');
  if(p.operation==='close_day'){
   if(context.activeSession||context.activePresence)fail(409,'WORKDAY_ACTIVE_SESSION_OR_PRESENCE');
  }else{
   if((p.arrivalTime??p.departureTime)>localTime(now()))fail(409,'WORKDAY_FUTURE_PRESENCE');
   if(p.operation==='arrive'){
    if(context.activePresence)fail(409,'WORKDAY_ACTIVE_PRESENCE');
   }else{
    const a=context.activePresence;
    if(a?.id!==p.presenceId||a.day_id!==p.dayId||a.order_id!==p.orderId||a.object_id!==p.objectId||a.day_date!==p.date||a.status!=='open'||a.revision!==p.revision)fail(409,'WORKDAY_STALE_PRESENCE');
    if(!localTime(a.arrived_at)||p.departureTime<localTime(a.arrived_at))fail(400,'WORKDAY_DEPARTURE_BEFORE_ARRIVAL');
   }
  }
 }
 return context;
}
export async function runWorkdayCommand({parsed,config,E,read,write,dayYerevan,now=()=>new Date()}){
 const p=parsed.p,fail=(code,msg)=>{throw new E(code,msg)},unknown=()=>fail(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const context=await preflightWorkdayCommand({parsed,E,read,dayYerevan,now}),d=context.day;
 let result,r,dayId,dayStatus,presenceId=null,presenceStatus=null,presenceRevision=null,arrivalTime=null,departureTime=null;
 if(p.operation==='open_day'){
  if(d||context.activeSession||context.activePresence)fail(409,'WORKDAY_ALREADY_EXISTS_OR_ACTIVE');
  result=await write('day_open',{expectedDate:p.date,expectedOrderId:p.orderId,expectedObjectId:p.objectId,requireAbsent:true,requestKey:parsed.requestKey});
  r=result?.item;dayId=r?.id;dayStatus=r?.status;
  if(!result?.saved||!UUID.test(dayId??'')||dateKey(r.day_date)!==p.date||dayStatus!=='open')unknown();
 }else{
  if(d?.id!==p.dayId||d.status!=='open'||d.day_date!==p.date)fail(409,'WORKDAY_STALE_DAY');
  dayId=p.dayId;dayStatus='open';
  if(p.operation==='close_day'){
   if(context.activeSession||context.activePresence)fail(409,'WORKDAY_ACTIVE_SESSION_OR_PRESENCE');
   result=await write('day_close',{expectedDate:p.date,expectedDayId:p.dayId,expectedOrderId:p.orderId,expectedObjectId:p.objectId,requestKey:parsed.requestKey});
   r=result?.item;dayStatus=r?.status;
   if(!result?.saved||r?.id!==dayId||dateKey(r.day_date)!==p.date||dayStatus!=='closed')unknown();
  }else{
   if((p.arrivalTime??p.departureTime)>localTime(now()))fail(409,'WORKDAY_FUTURE_PRESENCE');
   if(p.operation==='arrive'){
    if(context.activePresence)fail(409,'WORKDAY_ACTIVE_PRESENCE');
    result=await write('presence_start',{date:p.date,objectId:p.objectId,orderId:p.orderId,arrivalTime:p.arrivalTime,assistantExpected:{dayId:p.dayId,orderId:p.orderId,objectId:p.objectId},requestKey:parsed.requestKey});
   }else{
    const a=context.activePresence;
    if(a?.id!==p.presenceId||a.day_id!==p.dayId||a.order_id!==p.orderId||a.object_id!==p.objectId||a.day_date!==p.date||a.status!=='open'||a.revision!==p.revision)fail(409,'WORKDAY_STALE_PRESENCE');
    if(!localTime(a.arrived_at)||p.departureTime<localTime(a.arrived_at))fail(400,'WORKDAY_DEPARTURE_BEFORE_ARRIVAL');
    result=await write('presence_stop',{date:p.date,id:p.presenceId,revision:p.revision,departureTime:p.departureTime,assistantExpected:{dayId:p.dayId,orderId:p.orderId,objectId:p.objectId},requestKey:parsed.requestKey});
   }
   r=result?.item;
   if(!result?.saved||!UUID.test(r?.id??'')||r.day_id!==dayId||r.order_id!==p.orderId||r.object_id!==p.objectId||dateKey(r.day_date)!==p.date)unknown();
   presenceId=r.id;presenceStatus=r.status;presenceRevision=r.revision;
   arrivalTime=localTime(r.arrived_at);departureTime=r.departed_at==null?null:localTime(r.departed_at);
   if(p.operation==='arrive'&&(presenceStatus!=='open'||presenceRevision!==1||arrivalTime!==p.arrivalTime||departureTime!==null))unknown();
   if(!arrivalTime)unknown();
   if(p.operation==='depart'&&(presenceId!==p.presenceId||presenceStatus!=='closed'||presenceRevision!==p.revision+1||arrivalTime!==localTime(context.activePresence.arrived_at)||departureTime!==p.departureTime))unknown();
  }
 }
 const receipt={version:1,contract:'AI_WORKDAY_RUNTIME_V1',committed:true,operation:'workday_update',requestId:parsed.requestId,requestKey:parsed.requestKey,action:p.operation,date:p.date,orderId:p.orderId,objectId:p.objectId,dayId,dayStatus,presenceId,presenceStatus,presenceRevision,arrivalTime,departureTime,createdAt:now().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
