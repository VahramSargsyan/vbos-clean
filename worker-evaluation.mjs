/* Room Journal v1.6.15 100-point task evaluation, conservative read-only Clean projection.
 * Never infer personal results from joint WorkLogs, never derive pay or qualification.
 */
const normalize=v=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
const key=(type,unit)=>JSON.stringify([normalize(type),normalize(unit)]);
const avg=xs=>xs.length?Math.round(xs.reduce((s,x)=>s+x,0)/xs.length):null;
const round1=x=>Math.round(x*10)/10;
const outcomes=new Set(['COMPLETED','PARTIAL','NOT_COMPLETED','WITH_ERROR']);

export function uniqueApprovedBenchmarks(rows){
 const groups=new Map();
 for(const row of rows){
  if(row.status!=='APPROVED'||!normalize(row.work_type)||!normalize(row.result_unit))continue;
  const rate=Number(row.approved_rate);
  if(!Number.isFinite(rate)||rate<=0)continue;
  const k=key(row.work_type,row.result_unit);
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push({rate,benchmarkId:row.benchmark_id});
 }
 return new Map([...groups].filter(([,entries])=>entries.length===1).map(([k,entries])=>[k,entries[0]]));
}
function scoreSpeed(row,benchmarks){
 const b=benchmarks.get(key(row.task_type,row.result_unit));
 const qty=Number(row.result_qty),duration=Number(row.duration_minutes);
 if(!b||!normalize(row.task_type)||!normalize(row.result_unit)||!Number.isFinite(qty)||qty<=0||!Number.isFinite(duration)||duration<=0)return null;
 const speed=round1(qty*60/duration),target=round1(b.rate*.8);
 if(speed<=0||target<=0)return null;
 const ratio=Math.round(speed/target*100);
 return speed>=target?100:ratio>=80?85:ratio>=60?70:ratio>=40?55:40;
}
// The original formula uses result(30)+quality(20), autonomy(20),
// tempo(15)+tools(10)+closure(5), and the speed subindex. No manual overrides.
export function evaluateWorkerTask(row,benchmarks=new Map()){
 if(row.status!=='completed')return {excluded:'NOT_COMPLETED_RECORD'};
 if(!outcomes.has(row.outcome)||!Number.isInteger(row.duration_minutes)||row.duration_minutes<=0||
  !Number.isInteger(row.management_minutes)||row.management_minutes<0||row.management_minutes>row.duration_minutes||
  typeof row.problem!=='boolean'||typeof row.rework!=='boolean'||!Number.isInteger(row.rework_minutes)||row.rework_minutes<0||row.rework_minutes>row.duration_minutes||!row.end_at)
  return {excluded:'MISSING_FACTS'};
 // Clean has free-text problem descriptions, not confirmed attribution. Do not assume blame.
 if(row.problem)return {excluded:'UNATTRIBUTED_PROBLEM'};
 const status=row.outcome,management=row.management_minutes;
 const result=status==='COMPLETED'?30:status==='PARTIAL'?15:status==='WITH_ERROR'?5:0;
 const quality=row.rework?(row.rework_minutes>=30?0:6):20;
 const autonomy=management>60?0:management>=60?4:management>=30?8:management>=15?12:management>0?16:20;
 const tempo=status==='NOT_COMPLETED'?0:status==='PARTIAL'?8:15;
 const tools=10,closure=status==='NOT_COMPLETED'?0:status==='PARTIAL'?3:5;
 return {quality:Math.round((result+quality)*2),independence:Math.round(autonomy*5),
  reliability:Math.round((tempo+tools+closure)/30*100),speed:scoreSpeed(row,benchmarks)};
}
export function summarizeWorkerEvaluation(rows,benchmarkRows=[]){
 const benchmarks=uniqueApprovedBenchmarks(benchmarkRows);
 const records=rows.filter(row=>row.status==='completed');
 const scored=records.map(row=>evaluateWorkerTask(row,benchmarks));
 const eligible=scored.filter(x=>!x.excluded);
 const dimensions={};const coverage={};
 for(const dim of ['quality','independence','reliability','speed']){
  const values=eligible.map(row=>row[dim]).filter(v=>v!==null);
  dimensions[dim]=avg(values);coverage[dim]=values.length;
 }
 const score=avg(Object.values(dimensions).filter(v=>v!==null));
 const reasons={unattributedProblem:scored.filter(x=>x.excluded==='UNATTRIBUTED_PROBLEM').length,missingFacts:scored.filter(x=>x.excluded==='MISSING_FACTS').length};
 return {model:'ROOM_JOURNAL_100_CLEAN_PREVIEW_V1',status:score===null?'NO_ELIGIBLE_SAMPLES':'OBSERVATION_ONLY',score,dimensions,coverage,
  totalTasks:records.length,scoredTasks:eligible.length,excludedTasks:records.length-eligible.length,excludedReasons:reasons,
  problemTasks:records.filter(x=>x.problem===true).length,reworkTasks:records.filter(x=>x.rework===true).length,
  completedTasks:records.filter(x=>x.outcome==='COMPLETED').length,managementMinutes:records.reduce((sum,x)=>sum+(Number.isInteger(x.management_minutes)&&x.management_minutes>=0?x.management_minutes:0),0),
  preliminary:eligible.length<20||eligible.length!==records.length||coverage.speed<eligible.length,
  source:'CLEAN_INDIVIDUAL_WORKER_TASKS_ONLY',speedReference:'CURRENT_UNIQUE_APPROVED_BENCHMARK_80_PERCENT',isPayrollBasis:false,isQualificationBasis:false};
}
export async function readWorkerEvaluation(pool,workerId,from,to,AppError){
 const rows=await pool.query("SELECT status,task_type,result_unit,result_qty::text AS result_qty,duration_minutes,management_minutes,outcome,problem,rework,rework_minutes,end_at FROM public.mvp_worker_tasks WHERE worker_id=$1::uuid AND day_date BETWEEN $2::date AND $3::date AND status='completed' ORDER BY day_date DESC,id DESC LIMIT 501",[workerId,from,to]);
 if(rows.rows.length>500)throw new AppError(409,'Более 500 завершённых задач для оценки. Сузь период: неполный индекс недопустим.');
 if(!rows.rows.length)return summarizeWorkerEvaluation([]);
 const bench=await pool.query("SELECT p.benchmark_id,p.work_type,p.result_unit,a.status,a.approved_rate::text AS approved_rate FROM public.mvp_benchmark_proposals p JOIN public.mvp_benchmark_approvals a USING(benchmark_id) WHERE a.status='APPROVED' ORDER BY p.benchmark_id LIMIT 501");
 if(bench.rows.length>500)throw new AppError(409,'Более 500 утверждённых эталонов: неполное сопоставление недопустимо.');
 return summarizeWorkerEvaluation(rows.rows,bench.rows);
}
