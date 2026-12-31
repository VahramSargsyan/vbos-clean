import assert from 'node:assert/strict';
import test from 'node:test';
import {aggregateWorkerTaskObservations,workerBenchmarksRead} from '../worker-benchmarks.mjs';

const sample=(qty,minutes,more={})=>({status:'completed',task_type:'Прокладка трубы',result_unit:'м',result_qty:String(qty),duration_minutes:minutes,...more});

test('V9F: weighted productivity is total result per total time, not simple mean',()=>{
 const rows=[sample(12.5,90),sample(7.5,30,{task_type:'  ПРОКЛАДКА  ТРУБЫ ',result_unit:'М'}),sample(0,20),sample(123,30,{status:'active'}),sample(7,40,{result_unit:''})];
 const items=aggregateWorkerTaskObservations(rows);
 assert.equal(items.length,1);
 assert.equal(items[0].sampleCount,2);
 assert.equal(items[0].totalResult,20);
 assert.equal(items[0].totalMinutes,120);
 assert.equal(items[0].observedPerHour,10);
 assert.equal(items[0].bestPerHour,15);
 assert.equal(items[0].status,'OBSERVATION_ONLY');
 console.log('V9F_WEIGHTED_OBSERVED_SPEED_SOURCE_PARITY_PASS');
});

test('V9F: different units/types are not mixed',()=>{
 const items=aggregateWorkerTaskObservations([sample(2,60),sample(20,60,{result_unit:'шт'}),sample(5,30,{task_type:'Демонтаж'})]);
 assert.equal(items.length,3);
 assert.deepEqual(items.map(x=>x.observedPerHour).sort((a,b)=>a-b),[2,10,20]);
 console.log('V9F_DISTINCT_UNITS_AND_TYPES_PASS');
});

test('V9F: validation and hard fail-closed on over 500 rows',async()=>{
 const wid='11111111-1111-4111-8111-111111111111';
 const AppError=class extends Error{constructor(status,msg){super(msg);this.status=status;}};
 const deps={
  uuid:x=>{if(x!==wid)throw new AppError(400,'UUID');return x;},
  safeDate:x=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(x)||Number.isNaN(Date.parse(x+'T00:00:00Z')))throw new AppError(400,'Date');return x;},
  dayYerevan:()=> '2026-11-04',AppError
 };
 const pool={query:async(sql)=>sql.startsWith('SELECT id FROM public.mvp_workers')?{rows:[{id:wid}]}:{rows:[sample(2,30)]}};
 const u=new URL('https://example.invalid/api/worker-benchmarks?workerId='+wid+'&from=2026-11-03&to=2026-11-04');
 const r=await workerBenchmarksRead(pool,u,deps);
 assert.equal(r.source,'CLEAN_WORKER_TASKS_ONLY');
 assert.equal(r.isApprovedBenchmark,false);
 assert.equal(r.isPayrollBasis,false);
 assert.equal(r.legacyHistoryImported,false);
 assert.equal(r.items[0].observedPerHour,4);
 await assert.rejects(workerBenchmarksRead(pool,new URL('https://example.invalid/api/worker-benchmarks?workerId='+wid+'&from=2026-11-05&to=2026-11-04'),deps),e=>e.status===400);
 await assert.rejects(workerBenchmarksRead(pool,new URL('https://example.invalid/api/worker-benchmarks'),deps),e=>e.status===400);
 const capped={query:async(sql)=>sql.startsWith('SELECT id FROM public.mvp_workers')?{rows:[{id:wid}]}:{rows:Array.from({length:501},()=>sample(1,30))}};
 await assert.rejects(workerBenchmarksRead(capped,u,deps),e=>e.status===409);
 console.log('V9F_EXACT_WINDOW_VALIDATION_AND_NO_PARTIAL_AGGREGATION_PASS');
});

test('V9F2: equal nonoverlapping comparison by normalized work type and unit',async()=>{
 const wid='11111111-1111-4111-8111-111111111111';
 const AppError=class extends Error{constructor(status,msg){super(msg);this.status=status;}};
 const deps={uuid:x=>x,safeDate:x=>x,dayYerevan:()=> '2026-11-04',AppError};
 const queries=[];
 const pool={query:async(sql,params)=>{
  if(sql.startsWith('SELECT id FROM public.mvp_workers'))return {rows:[{id:wid}]};
  queries.push(params);
  if(params[1]==='2026-11-01')return {rows:[sample(20,120),sample(1,30,{result_unit:'шт'})]};
  if(params[1]==='2026-10-28')return {rows:[sample(5,60,{task_type:'  ПРОКЛАДКА ТРУБЫ  ',result_unit:'М'})]};
  return {rows:[]};
 }};
 const url=new URL('https://example.invalid/api/worker-benchmarks?workerId='+wid+'&from=2026-11-01&to=2026-11-04&compare=previous');
 const r=await workerBenchmarksRead(pool,url,deps);
 assert.equal(r.compareMode,'previous');
 assert.equal(r.previousFrom,'2026-10-28');assert.equal(r.previousTo,'2026-10-31');
 assert.equal(queries.length,2);
 assert.equal(r.sampleCount,2);assert.equal(r.previousSampleCount,1);
 const metres=r.items.find(i=>i.resultUnit==='м');
 assert.equal(metres.previousSampleCount,1);assert.equal(metres.previousObservedPerHour,5);
 assert.equal(metres.observedPerHour,10);assert.equal(metres.observedChangePct,100);
 const pieces=r.items.find(i=>i.resultUnit==='шт');
 assert.equal(pieces.previousSampleCount,0);
 assert.equal(pieces.previousObservedPerHour,null);assert.equal(pieces.observedChangePct,null);
 await assert.rejects(workerBenchmarksRead(pool,new URL(String(url).replace('compare=previous','compare=invalid')),deps),e=>e.status===400);
 console.log('V9F2_EQUAL_NONOVERLAPPING_PERIOD_NORMALIZED_GROUP_COMPARE_NO_BASELINE_PASS');
});

test('V9F2: previous-window overflow fails closed',async()=>{
 const wid='11111111-1111-4111-8111-111111111111';
 const AppError=class extends Error{constructor(status,msg){super(msg);this.status=status;}};
 let n=0;
 const pool={query:async(sql)=>{
  if(sql.startsWith('SELECT id FROM public.mvp_workers'))return {rows:[{id:wid}]};
  n++;return {rows:n===1?[sample(12.5,90)]:Array.from({length:501},()=>sample(2,60))};
 }};
 await assert.rejects(workerBenchmarksRead(pool,new URL('https://example.invalid/api/worker-benchmarks?workerId='+wid+'&from=2026-11-01&to=2026-11-04&compare=previous'),
  {uuid:x=>x,safeDate:x=>x,dayYerevan:()=> '2026-11-04',AppError}),e=>e.status===409);
 console.log('V9F2_PREVIOUS_HISTORY_LIMIT_FAIL_CLOSED_PASS');
});

// Legacy 0–100 restoration, explicitly observational and only separately recorded WorkerTasks.
import {evaluateWorkerTask,summarizeWorkerEvaluation,uniqueApprovedBenchmarks} from '../worker-evaluation.mjs';
const evaluatedTask=(more={})=>sample(12.5,90,{management_minutes:10,outcome:'COMPLETED',problem:false,rework:false,rework_minutes:0,end_at:'2026-11-04T11:00',...more});
const approval=(more={})=>({benchmark_id:'test-bench',work_type:'Прокладка трубы',result_unit:'м',status:'APPROVED',approved_rate:'10',...more});
test('Worker evaluation: original four subindices and missing speed are transparent',()=>{
 const b=summarizeWorkerEvaluation([evaluatedTask()]);
 assert.deepEqual(b.dimensions,{quality:100,independence:80,reliability:100,speed:null});
 assert.equal(b.score,93);assert.deepEqual(b.coverage,{quality:1,independence:1,reliability:1,speed:0});
 assert.equal(b.scoredTasks,1);assert.equal(b.preliminary,true);assert.equal(b.isPayrollBasis,false);assert.equal(b.isQualificationBasis,false);
 const a=summarizeWorkerEvaluation([evaluatedTask()], [approval()]);
 assert.equal(a.dimensions.speed,100);assert.equal(a.score,95);
 assert.equal(summarizeWorkerEvaluation([]).score,null);
});
test('Worker evaluation: legacy speed bands, exact normalized unit/type, ambiguity, revoked norm',()=>{
 const b=uniqueApprovedBenchmarks([approval({work_type:'  ПРОКЛАДКА  ТРУБЫ ',result_unit:'М'})]);
 for(const [qty,speed] of [[8,100],[6.4,85],[4.8,70],[3.2,55],[2,40]])assert.equal(evaluateWorkerTask(evaluatedTask({duration_minutes:60,result_qty:qty}),b).speed,speed);
 assert.equal(evaluateWorkerTask(evaluatedTask({result_unit:'шт'}),b).speed,null);
 assert.equal(evaluateWorkerTask(evaluatedTask({task_type:'Демонтаж'}),b).speed,null);
 assert.equal(evaluateWorkerTask(evaluatedTask(),uniqueApprovedBenchmarks([approval(),approval({benchmark_id:'another'})])).speed,null);
 assert.equal(evaluateWorkerTask(evaluatedTask(),uniqueApprovedBenchmarks([approval({status:'REVOKED'})])).speed,null);
});
test('Worker evaluation: external/unknown problems excluded visibly; no false empty/active score; rework and incomplete outcome retained',()=>{
 const a=summarizeWorkerEvaluation([evaluatedTask(),evaluatedTask({problem:true,problem_type:'Нет материалов',outcome:'PARTIAL'}),evaluatedTask({status:'active'}),evaluatedTask({management_minutes:null})]);
 assert.equal(a.totalTasks,3);assert.equal(a.scoredTasks,1);assert.equal(a.excludedTasks,2);assert.equal(a.excludedReasons.unattributedProblem,1);assert.equal(a.excludedReasons.missingFacts,1);assert.equal(a.problemTasks,1);assert.equal(a.score,93);
 const reworked=evaluateWorkerTask(evaluatedTask({rework:true,rework_minutes:30,management_minutes:60,outcome:'NOT_COMPLETED'}));
 assert.deepEqual(reworked,{quality:0,independence:20,reliability:33,speed:null});
 assert.equal(summarizeWorkerEvaluation([evaluatedTask({problem:true})]).score,null);
});
test('Worker evaluation: optional API is bounded, uses only individual WorkerTasks; no extra queries on old route',async()=>{
 const wid='11111111-1111-4111-8111-111111111111',AppError=class extends Error{constructor(status,m){super(m);this.status=status;}};
 const deps={uuid:x=>x,safeDate:x=>x,dayYerevan:()=> '2026-11-04',AppError};
 const calls=[];const rows=[evaluatedTask(),evaluatedTask({problem:true,outcome:'PARTIAL',result_qty:null})];
 const pool={query:async(sql,params)=>{calls.push(sql);if(sql.startsWith('SELECT id FROM'))return {rows:[{id:wid}]};if(sql.includes('JOIN public.mvp_benchmark_approvals'))return {rows:[approval()]};if(sql.includes('management_minutes'))return {rows};return {rows:[rows[0]]};}};
 const url=new URL('https://example.invalid/api/worker-benchmarks?workerId='+wid+'&from=2026-11-04&to=2026-11-04');
 const old=await workerBenchmarksRead(pool,url,deps);assert.equal(old.evaluation,undefined);assert.equal(calls.length,2);
 url.searchParams.set('evaluation','1');const result=await workerBenchmarksRead(pool,url,deps);
 assert.equal(result.evaluation.score,95);assert.equal(result.evaluation.totalTasks,2);assert.equal(result.sampleCount,1);
 assert.ok(calls.every(sql=>!sql.includes('mvp_work_logs')));
 const over={query:async(sql)=>sql.includes('management_minutes')?{rows:Array.from({length:501},()=>evaluatedTask())}:pool.query(sql)};
 await assert.rejects(workerBenchmarksRead(over,url,deps),e=>e.status===409);
 url.searchParams.set('evaluation','bad');await assert.rejects(workerBenchmarksRead(pool,url,deps),e=>e.status===400);
});
