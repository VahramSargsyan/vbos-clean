import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify,randomUUID} from 'node:crypto';
import {normalizeWorkdayCommand,normalizeWorkdayRead} from '../workday-command-contract.mjs';
import {parseWorkdayCommand,runWorkdayCommand,readWorkdayContext} from '../assistant-workday-contract.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status}}
const orderId=randomUUID(),objectId=randomUUID(),dayId=randomUUID(),presenceId=randomUUID(),requestId=randomUUID();
const date='2026-12-30',dayYerevan=()=>date,now=()=>new Date(date+'T11:00:00Z');
const {privateKey,publicKey}=generateKeyPairSync('ed25519'),config={privateKey,keyId:'test',release:'test-sha'};
const open={operation:'open_day',date,orderId,objectId,dayId:null},close={...open,operation:'close_day',dayId},arrive={...close,operation:'arrive',arrivalTime:'10:00'},depart={...close,operation:'depart',presenceId,revision:1,departureTime:'13:00'};
const day={id:dayId,day_date:date,status:'open'},presence={id:presenceId,day_id:dayId,day_date:date,object_id:objectId,order_id:orderId,status:'open',revision:1,arrived_at:date+'T06:00:00.000Z',departed_at:null};
const context={date,order:{id:orderId,object_id:objectId,status:'open',archived:false},day,activeSession:null,activePresence:null};
const parsed=p=>parseWorkdayCommand({requestId,workday:p},E);
const run=(p,c,result,check)=>runWorkdayCommand({parsed:parsed(p),config,E,dayYerevan,now,read:async()=>c,write:async(type,payload)=>{check?.(type,payload);return result}});
const verifyReceipt=r=>{assert.equal(r.receipt.contract,'AI_WORKDAY_RUNTIME_V1');assert.ok(verify(null,Buffer.from(JSON.stringify(r.receipt)),publicKey,Buffer.from(r.signature,'base64')));assert.deepEqual(Object.keys(r.receipt),['version','contract','committed','operation','requestId','requestKey','action','date','orderId','objectId','dayId','dayStatus','presenceId','presenceStatus','presenceRevision','arrivalTime','departureTime','createdAt','release','payloadDigest','keyId'])};
test('normalization strict, exact IDs and times; no generic payload',()=>{
 assert.deepEqual(normalizeWorkdayCommand(open,E),open);assert.deepEqual(normalizeWorkdayRead({orderId},E),{orderId});
 for(const p of [{...open,dayId},{...open,dayId:undefined},{...open,operation:'order_close'},{...open,notes:'extra'},{...close,date:'2026-02-30'},{...arrive,arrivalTime:'9:00'},{...depart,revision:'1'},{...depart,presenceId:null},{...depart,departureTime:'24:00'},{...arrive,presenceId}])assert.throws(()=>normalizeWorkdayCommand(p,E),/WORKDAY_INVALID_COMMAND/);
 assert.throws(()=>normalizeWorkdayRead({},E));assert.throws(()=>normalizeWorkdayRead({orderId,query:'wildcard'},E));
 assert.throws(()=>parseWorkdayCommand({requestId,workday:open,extra:true},E));
 assert.equal(parsed(open).requestKey,parsed({...open}).requestKey);assert.notEqual(parsed(open).payloadDigest,parsed(close).payloadDigest);
});
test('signed exact open uses only native global day action, no timer',async()=>{
 const r=await run(open,{...context,day:null},{saved:true,item:{...day,day_date:new Date(date+'T00:00:00Z')}},(t,p)=>{assert.equal(t,'day_open');assert.equal(p.requireAbsent,true);assert.equal(p.expectedOrderId,orderId);assert.equal(p.expectedDate,date);assert.equal(p.expectedObjectId,objectId)});
 verifyReceipt(r);assert.equal(r.receipt.dayStatus,'open');assert.equal(r.receipt.presenceId,null);
});
test('signed exact close permits closed order, never closes order',async()=>{
 const r=await run(close,{...context,order:{...context.order,status:'done'}},{saved:true,item:{...day,status:'closed'}},(t,p)=>{assert.equal(t,'day_close');assert.equal(p.expectedDayId,dayId)});
 verifyReceipt(r);assert.equal(r.receipt.dayStatus,'closed');
});
test('signed arrival uses explicit time and binding',async()=>{
 const r=await run(arrive,context,{saved:true,item:presence},(t,p)=>{assert.equal(t,'presence_start');assert.equal(p.arrivalTime,'10:00');assert.deepEqual(p.assistantExpected,{dayId,orderId,objectId})});
 verifyReceipt(r);assert.equal(r.receipt.presenceId,presenceId);assert.equal(r.receipt.arrivalTime,'10:00');assert.equal(r.receipt.presenceStatus,'open');
});
test('signed departure uses exact revision and retains arrival',async()=>{
 const r=await run(depart,{...context,activePresence:presence},{saved:true,item:{...presence,status:'closed',revision:2,departed_at:date+'T09:00:00Z'}},(t,p)=>{assert.equal(t,'presence_stop');assert.equal(p.id,presenceId);assert.equal(p.revision,1);assert.equal(p.departureTime,'13:00')});
 verifyReceipt(r);assert.equal(r.receipt.presenceRevision,2);assert.equal(r.receipt.presenceStatus,'closed');assert.equal(r.receipt.departureTime,'13:00');
});
test('no native writes for stale/duplicate/blocked/ambiguous/future commands',async()=>{
 const noWrite=()=>assert.fail('unexpected write');
 for(const [p,c,err] of [
  [open,context,'WORKDAY_ALREADY_EXISTS_OR_ACTIVE'],
  [open,{...context,day:null,activeSession:{}},'WORKDAY_ALREADY_EXISTS_OR_ACTIVE'],
  [close,{...context,activeSession:{}},'WORKDAY_ACTIVE_SESSION_OR_PRESENCE'],
  [close,{...context,activePresence:presence},'WORKDAY_ACTIVE_SESSION_OR_PRESENCE'],
  [close,{...context,day:{...day,status:'closed'}},'WORKDAY_STALE_DAY'],
  [close,{...context,day:{...day,id:randomUUID()}},'WORKDAY_STALE_DAY'],
  [arrive,{...context,activePresence:presence},'WORKDAY_ACTIVE_PRESENCE'],
  [arrive,{...context,order:{...context.order,object_id:randomUUID()}},'WORKDAY_ORDER_CONTEXT_CHANGED'],
  [arrive,{...context,order:{...context.order,archived:true}},'WORKDAY_ORDER_UNAVAILABLE'],
  [{...arrive,arrivalTime:'22:00'},context,'WORKDAY_FUTURE_PRESENCE'],
  [{...arrive,date:'2026-12-29'},context,'WORKDAY_NOT_TODAY'],
  [depart,{...context,activePresence:{...presence,revision:2}},'WORKDAY_STALE_PRESENCE'],
  [depart,{...context,activePresence:{...presence,order_id:randomUUID()}},'WORKDAY_STALE_PRESENCE'],
  [{...depart,departureTime:'09:00'},{...context,activePresence:presence},'WORKDAY_DEPARTURE_BEFORE_ARRIVAL']
 ])await assert.rejects(()=>run(p,c,null,noWrite),new RegExp(err));
});
test('malformed native success is never signed',async()=>{
 for(const bad of [null,{saved:true,item:{...presence,order_id:randomUUID()}},{saved:true,item:{...presence,revision:2}},{saved:true,item:{...presence,arrived_at:'invalid'}}])await assert.rejects(()=>run(arrive,context,bad),/AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY/);
 await assert.rejects(()=>run(close,context,{saved:true,item:{...day,status:'open'}}),/AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY/);
});
test('read exact order + global day, session and presence projection only',async()=>{
 const queries=[];const pool={query:async(sql,args)=>{queries.push({sql,args});return {rows:sql.includes('mvp_orders o')?[context.order]:sql.includes('mvp_work_days WHERE')?[day]:sql.includes('mvp_object_presence')?[presence]:[]}}};
 const r=await readWorkdayContext({pool,input:{orderId},dayYerevan,E});
 assert.equal(r.order.id,orderId);assert.equal(r.day.id,dayId);assert.equal(r.activePresence.id,presenceId);assert.equal(queries.length,4);assert.deepEqual(queries[0].args,[orderId]);
 assert.ok(queries.every(q=>q.sql.startsWith('SELECT ')));assert.ok(!queries.some(q=>/finance|payments|phone|notes/i.test(q.sql)));
});
