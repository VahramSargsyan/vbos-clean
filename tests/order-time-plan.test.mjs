import test from 'node:test';
import assert from 'node:assert/strict';
import {orderTimePlanRead,orderTimePlanSave,summarizeOrderTime} from '../order-time-plan.mjs';
const id='11111111-1111-4111-8111-111111111111',key='22222222-2222-4222-8222-222222222222',key2='33333333-3333-4333-8333-333333333333';
class E extends Error{constructor(status,m){super(m);this.status=status;}}
const uuid=v=>{if(!/^[0-9a-f-]{36}$/.test(v||''))throw new E(400,'uuid');return v;};
const span=(mode,start,end,worker_id=null)=>({performer_mode:mode,worker_id,start_at:'2026-12-28T'+start+':00Z',end_at:'2026-12-28T'+end+':00Z'});
const logs=[span('OWNER','08:00','10:00'),span('JOINT','09:30','11:00','w1'),span('WORKER','08:00','10:00','w1'),span('WORKER','09:00','10:00','w2')];
function fixture({status='open',legacy=false,raw=null,rows=logs}={}){
 const calls=[];const db={async query(sql,args=[]){calls.push({sql,args});
  if(sql.startsWith('BEGIN')||sql==='ROLLBACK'||sql==='COMMIT')return {rows:[]};
  if(sql.includes('FROM public.mvp_orders'))return {rows:[{id,status,legacy,estimate_total:null}]};
  if(sql.startsWith('SELECT setting_value'))return {rows:raw===null?[]:[{setting_value:raw}]};
  if(sql.includes('FROM public.mvp_work_logs')){assert.equal(args[0],id);return {rows};}
  if(sql.startsWith('INSERT INTO public.mvp_settings')){assert.equal(args[0],'order_time_plan_v1:'+id);raw=args[1];return {rows:[]};}
  throw Error('Unexpected query '+sql);
 },release(){}};
 const opts={pool:{async connect(){return db;}},uuid,AppError:E};
 return {calls,read:()=>orderTimePlanRead({...opts,orderId:id}),save:p=>orderTimePlanSave({...opts,p}),get raw(){return raw;}};
}
const p={orderId:id,plannedMinutes:960,revision:0,requestKey:key};
test('owner and joint elapsed intervals count once; worker time separately and per-worker overlap union',()=>{
 assert.deepEqual(summarizeOrderTime(logs,E),{actualOwnerMinutes:180,workerMinutes:240,unknownWorkLogs:0,workLogCount:4});
 assert.deepEqual(summarizeOrderTime([],E),{actualOwnerMinutes:null,workerMinutes:null,unknownWorkLogs:0,workLogCount:0});
 assert.equal(summarizeOrderTime([{performer_mode:null}],E).unknownWorkLogs,1);
 assert.throws(()=>summarizeOrderTime([span('JOINT','07:00','08:00')],E),e=>e.status===503);
});
test('save/reopen/variance/idempotency; no change to payment or actual records',async()=>{
 const f=fixture();assert.equal((await f.read()).plannedMinutes,null);
 const v=await f.save(p);assert.equal(v.plan.plannedMinutes,960);assert.equal(v.plan.varianceMinutes,-780);
 assert.equal((await f.read()).actualOwnerMinutes,180);assert.equal((await f.save(p)).deduplicated,true);
 await assert.rejects(f.save({...p,plannedMinutes:500}),e=>e.status===409);
 await assert.rejects(f.save({...p,requestKey:key2}),e=>e.status===409);
 assert.equal((await f.save({...p,revision:1,plannedMinutes:100,requestKey:key2})).plan.varianceMinutes,80);
 const writes=f.calls.filter(x=>/^(INSERT|UPDATE|DELETE)/.test(x.sql));assert.equal(writes.length,2);assert.ok(writes.every(x=>x.args[0]==='order_time_plan_v1:'+id));
 const partial=fixture({rows:[...logs,{performer_mode:null}]});assert.equal((await partial.save(p)).plan.varianceMinutes,null);
});
test('reject invalid, legacy, closed and corrupt plans without write',async()=>{
 for(const n of [-1,0.1,600001,null,NaN,'',true]){const f=fixture();await assert.rejects(f.save({...p,plannedMinutes:n}),e=>e.status===400);assert.equal(f.raw,null);}
 for(const f of [fixture({legacy:true}),fixture({status:'done'})])await assert.rejects(f.save(p),e=>e.status===409);
 const corrupt=fixture({raw:'bad'});await assert.rejects(corrupt.save(p),e=>e.status===503);
});
