/* Calendar progress is a projection, never an automatic status or WorkLog write.
 * Only current canonical schedule items participate; archived or superseded
 * order mirrors are not duplicated. CRM reminders have no completed status and
 * stay separately visible. A matching WorkLog confirms a visit (not order/volume completion).
 */
import {calendarAutoVisible} from './schedule-policy.mjs';
const PROGRESS_KEYS=['completed','pending','overdue','recorded','upcoming','cancelled','reminders','moves'];
const blank=()=>Object.fromEntries(PROGRESS_KEYS.map(k=>[k,0]));
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
function derive(row){
 const due=row.completed+row.pending+row.overdue+row.recorded;
 return {...row,due,rate:due?Math.round((row.completed+row.recorded)*100/due):null};
}
export function summarizeScheduleProgress(countRows,moveRows,start,end,today){
 const days={};
 for(let day=start;day<=end;day=addDays(day,1))days[day]=blank();
 for(const row of countRows){
  const target=days[row.date];if(!target)continue;
  for(const key of PROGRESS_KEYS.filter(k=>k!=='moves'))target[key]+=Number(row[key]??0);
 }
 for(const row of moveRows)if(days[row.date])days[row.date].moves+=Number(row.moves??0);
 const total=blank();
 for(const day of Object.keys(days)){
  for(const k of PROGRESS_KEYS)total[k]+=days[day][k];
  days[day]=derive(days[day]);
 }
 return {version:'SCHEDULE_PROGRESS_V1',periodStart:start,periodEnd:end,today,days,total:derive(total),movementCoverage:'calendar_receipts_only'};
}
const statusUnion=alias=>{
 const src=alias==='order'?'mvp_schedule_order_items':alias==='crm'?'mvp_schedule_lead_items':'mvp_schedule_items';
 return `SELECT s.schedule_date::text date,s.status,s.source_kind,
 (s.order_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.mvp_work_logs l WHERE l.order_id=s.order_id AND l.day_date=s.schedule_date)) work_recorded
 FROM public.${src} s WHERE s.schedule_date BETWEEN $1::date AND $2::date AND s.status<>'archived'`+(alias==='order'?' AND '+calendarAutoVisible('s'):'');
};
export async function scheduleProgressRead(pool,start,end,today){
 const [items,moves]=await Promise.all([
  pool.query(`WITH calendar AS (${statusUnion('manual')} UNION ALL ${statusUnion('order')} UNION ALL ${statusUnion('crm')})
 SELECT date,
 count(*) FILTER(WHERE status='completed' AND source_kind<>'crm')::int completed,
 count(*) FILTER(WHERE status='planned' AND source_kind<>'crm' AND date=$3::text AND NOT work_recorded)::int pending,
 count(*) FILTER(WHERE status='planned' AND source_kind<>'crm' AND date<$3::text AND NOT work_recorded)::int overdue,
 count(*) FILTER(WHERE status='planned' AND source_kind<>'crm' AND date<=$3::text AND work_recorded)::int recorded,
 count(*) FILTER(WHERE status='planned' AND source_kind<>'crm' AND date>$3::text)::int upcoming,
 count(*) FILTER(WHERE status='cancelled' AND source_kind<>'crm')::int cancelled,
 count(*) FILTER(WHERE source_kind='crm')::int reminders
 FROM calendar GROUP BY date`,[start,end,today]),
  // The native receipt now saves fromDate explicitly. Earlier receipts may
  // prove a move only with consecutive revisions of the same item. Never
  // manufacture a historical failure from the old date of a moved item.
  pool.query(`WITH snapshots AS (
   SELECT response#>>'{item,id}' id,response#>>'{item,schedule_date}' next_day,
    (response#>>'{item,revision}')::bigint revision,response#>>'{movement,fromDate}' from_day,created_at,request_key
   FROM public.mvp_schedule_requests WHERE action='schedule_save'
    AND response->>'saved'='true' AND response#>>'{item,id}' IS NOT NULL
    AND response#>>'{item,schedule_date}' ~ '^\\d{4}-\\d{2}-\\d{2}$'
    AND response#>>'{item,revision}' ~ '^[0-9]{1,10}$'
  ), previous AS (
   SELECT *,lag(next_day) OVER w prior_day,lag(revision) OVER w prior_revision
   FROM snapshots WINDOW w AS(PARTITION BY id ORDER BY revision,created_at,request_key)
  ), evidence AS (
   SELECT next_day,COALESCE(from_day,CASE WHEN revision=prior_revision+1 THEN prior_day END) date FROM previous
  ) SELECT date,count(*)::int moves FROM evidence
   WHERE date BETWEEN $1::text AND $2::text AND date<>next_day GROUP BY date`,[start,end])
 ]);
 return summarizeScheduleProgress(items.rows,moves.rows,start,end,today);
}
