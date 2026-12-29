/* Restricted adapter to the existing ScheduleItem transaction.
 * Lead visits use the same manual note-link convention as native CRM visit
 * drafts. The native 30-minute CRM reminder is a different action; do not
 * create an automatic reminder, order, or CRM status change here.
 */
import {scheduleAction} from './schedule.mjs';
import {calendarAutoVisible} from './schedule-policy.mjs';
import {normalizeManualScheduleCommand,scheduleNoteLeadId} from './manual-calendar-command-contract.mjs';
const shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const localDay=v=>new Date(Date.parse(v)+14400000).toISOString().slice(0,10);
export async function manualScheduleSave({pool,p,uuid,safeDate,dayYerevan,AppError:E}){
 const {requestKey,...raw}=p||{},key=uuid(requestKey),cmd=normalizeManualScheduleCommand(raw,E),today=dayYerevan();
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  let lead=null;
  if(cmd.operation==='lead_task_create'){
   lead=(await db.query('SELECT id,title,status FROM public.mvp_leads WHERE id=$1 FOR SHARE',[cmd.leadId])).rows[0];
   if(!lead)throw new E(404,'CALENDAR_LEAD_NOT_FOUND');
   if(!['new','contacted','qualified'].includes(lead.status))throw new E(409,'CALENDAR_LEAD_NOT_OPEN');
  }
  await db.query('LOCK TABLE public.mvp_schedule_items,public.mvp_schedule_order_items,public.mvp_schedule_lead_items IN SHARE ROW EXCLUSIVE MODE');
  let old=null;
  if(cmd.id){
   old=(await db.query('SELECT * FROM public.mvp_schedule_items WHERE id=$1 FOR UPDATE',[cmd.id])).rows[0];
   if(!old||old.revision!==cmd.revision||old.status!=='planned')throw new E(409,'CALENDAR_STALE_ITEM');
   if(old.order_id)throw new E(409,'CALENDAR_ORDER_ITEM_USE_ORDER_COMMAND');
   const day=localDay(old.start_at);
   // Explicit confirmation that today's/earlier task was actually done is the
   // only permitted historical status update. Past rescheduling stays in UI.
   if(cmd.operation==='manual_complete'?day>today:day<today)throw new E(409,'CALENDAR_PAST_OR_FUTURE');
  }
  let time={};
  if(cmd.date){
   if(cmd.date<today||cmd.date>shift(today,365))throw new E(409,'CALENDAR_DATE_NOT_AVAILABLE');
   if(old&&localDay(old.start_at)!==localDay(new Date(+new Date(old.end_at)-1).toISOString()))throw new E(409,'CALENDAR_MULTI_DAY_EDIT_IN_CALENDAR');
   time={startAt:cmd.date+'T'+cmd.startClock,endAt:cmd.date+'T'+cmd.endClock};
   const conflict=(await db.query(`SELECT id FROM (
    SELECT id,start_at,end_at,status FROM public.mvp_schedule_items WHERE id IS DISTINCT FROM $3::uuid
    UNION ALL SELECT s.id,s.start_at,s.end_at,s.status FROM public.mvp_schedule_order_items s WHERE ${calendarAutoVisible('s')}
    UNION ALL SELECT id,start_at,end_at,status FROM public.mvp_schedule_lead_items
   ) s WHERE status='planned' AND start_at<$2::timestamptz AND end_at>$1::timestamptz LIMIT 1`,[time.startAt+':00+04:00',time.endAt+':00+04:00',cmd.id||null])).rows[0];
   if(conflict)throw new E(409,'CALENDAR_TIME_CONFLICT');
  }
  let payload;
  if(cmd.operation==='manual_create')payload={revision:0,status:'planned',...time,title:cmd.title,itemType:cmd.itemType,notes:cmd.notes};
  else if(cmd.operation==='lead_task_create'){
   const title=(cmd.itemType==='Осмотр'?'Осмотр · ':'Связаться · ')+lead.title;
   const notes=['CRM LEAD ID: '+lead.id,cmd.notes].filter(Boolean).join('\n');
   payload={revision:0,status:'planned',...time,title:title.slice(0,300),itemType:cmd.itemType,notes};
  }else if(cmd.operation==='manual_move')payload={id:old.id,revision:old.revision,...time};
  else payload={id:old.id,revision:old.revision,status:cmd.operation==='manual_complete'?'completed':'cancelled'};
  const result=await scheduleAction({pool,transactionClient:db,type:'schedule_save',p:payload,key,uuid,safeDate,AppError:E});
  const item=result?.item;
  if(!result.saved||!item||item.order_id||item.source_kind!=='manual'||(cmd.id&&item.id!==cmd.id)||item.revision!==(cmd.revision??0)+1||lead&&scheduleNoteLeadId(item.notes)!==lead.id)throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
  await db.query('COMMIT');
  return result;
 }catch(err){await db.query('ROLLBACK').catch(()=>{});throw err;}finally{db.release();}
}
