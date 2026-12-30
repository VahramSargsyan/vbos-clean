import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,verify} from 'node:crypto';
import {normalizeWorkerAssignmentCommand,normalizeWorkerAssignmentRead} from '../worker-assignment-command-contract.mjs';
import {parseWorkerAssignmentCommand,runWorkerAssignmentCommand,readWorkerAssignment} from '../assistant-worker-assignment-contract.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status}}
const workerId='11111111-2222-4333-8444-555555555555',orderId='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',id='cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa',p={operation:'assign',orderId,workerId},requestId=randomUUID();
const {privateKey,publicKey}=generateKeyPairSync('ed25519'),config={release:'a'.repeat(40),privateKey,keyId:'f'.repeat(64)};
const row={id,order_id:orderId,worker_id:workerId,status:'active',revision:4,assigned_at:new Date('2026-12-29T20:00:00.123Z'),removed_at:null,notes:'Never expose'};
test('strict assign-only shape: reject absent/non-ID worker/order, extra inputs, removed/archive/payroll/date, invalid request ID',()=>{
 assert.deepEqual(normalizeWorkerAssignmentCommand({...p,orderId:orderId.toUpperCase()},E),p);
 const {workerId:x,...missingWorker}=p;
 for(const bad of [null,[],missingWorker,{...p,workerId:'Костя'},{...p,orderId:'Аджапняк'},{...p,operation:'remove'},{...p,date:'2026-12-30'},{...p,pay:10000},{...p,workerId:'00000000-0000-0000-0000-000000000000'}])assert.throws(()=>normalizeWorkerAssignmentCommand(bad,E),/INVALID_COMMAND/);
 for(const bad of [{requestId:'bad',workerAssignment:p},{requestId,workerAssignment:p,payroll:true},{requestId,workerAssignment:p,orderId}])assert.throws(()=>parseWorkerAssignmentCommand(bad,E),/INVALID_COMMAND/);
});
test('deterministic request key and digest, native result is checked and signed, Yerevan day',async()=>{
 const parsed=parseWorkerAssignmentCommand({requestId,workerAssignment:p},E);
 assert.deepEqual(parsed,parseWorkerAssignmentCommand({requestId,workerAssignment:{workerId,orderId,operation:'assign'}},E));
 assert.notEqual(parsed.requestKey,parseWorkerAssignmentCommand({requestId:randomUUID(),workerAssignment:p},E).requestKey);
 assert.notEqual(parsed.payloadDigest,parseWorkerAssignmentCommand({requestId,workerAssignment:{...p,workerId:randomUUID()}},E).payloadDigest);
 const result=await runWorkerAssignmentCommand({parsed,config,E,write:async x=>{assert.deepEqual(x,{...p,requestKey:parsed.requestKey});return {saved:true,item:row}}});
 const r=result.receipt;
 assert.deepEqual(Object.keys(r),['version','contract','committed','operation','requestId','requestKey','assignmentId','orderId','workerId','revision','action','status','assignedAt','date','createdAt','release','payloadDigest','keyId']);
 assert.equal(r.assignmentId,id);assert.equal(r.orderId,orderId);assert.equal(r.workerId,workerId);assert.equal(r.date,'2026-12-30');assert.equal(r.assignedAt,'2026-12-29T20:00:00.123Z');assert.equal(r.revision,4);assert.equal(r.status,'active');assert.ok(verify(null,Buffer.from(JSON.stringify(r)),publicKey,Buffer.from(result.signature,'base64')));
 assert.equal('notes' in r,false);
 // Native duplicate-active result keeps old assignment ID/revision/timestamp: do not claim new insertion.
 assert.equal((await runWorkerAssignmentCommand({parsed,config,E,write:async()=>({saved:true,item:{...row,assigned_at:row.assigned_at.toISOString()}})})).receipt.assignmentId,id);
 for(const invalid of [{...row,id:'bad'},{...row,worker_id:randomUUID()},{...row,order_id:randomUUID()},{...row,status:'removed'},{...row,removed_at:row.assigned_at},{...row,revision:0},{...row,assigned_at:'not-a-date'}])await assert.rejects(runWorkerAssignmentCommand({parsed,config,E,write:async()=>({saved:true,item:invalid})}),/RESULT_UNKNOWN_DO_NOT_RETRY/);
});
test('reads strict, bounded, minimal and never write: lookup and assignments',async()=>{
 for(const bad of [null,{operation:'lookup_worker',query:''},{operation:'lookup_worker',query:'x'},{operation:'lookup_worker',query:'xx\n'},{operation:'lookup_worker',query:'x'.repeat(161)},{operation:'lookup_worker',query:'Костя',phone:true},{operation:'order_assignments',orderId,pay:true},{operation:'order_assignments'},{operation:'list_all'}])assert.throws(()=>normalizeWorkerAssignmentRead(bad,E),/INVALID_READ/);
 const calls=[],lookupPool={query:async(sql,params)=>{calls.push([sql,params]);assert.match(sql,/status='active'/);assert.match(sql,/LIMIT 11/);assert.deepEqual(params,['Костя']);return {rows:Array.from({length:11},()=>({id:workerId,name:'Костя',role_title:'worker',phone:'private',notes:'private'}))}}};
 const lookup=await readWorkerAssignment(lookupPool,{operation:'lookup_worker',query:'  Костя  '},E);
 assert.equal(lookup.truncated,true);assert.equal(lookup.workers.length,10);assert.deepEqual(lookup.workers[0],{workerId,name:'Костя',roleTitle:'worker'});
 const orderPool={query:async(sql,params)=>{calls.push([sql,params]);assert.deepEqual(params,[orderId]);return sql.includes('FROM public.mvp_orders')?{rows:[{id:orderId,title:'Test',status:'open',total:999}]}:{rows:[{id,worker_id:workerId,status:'active',revision:4,assigned_at:row.assigned_at,name:'Костя',worker_status:'active',notes:'private',pay:123}]}}};
 const ass=await readWorkerAssignment(orderPool,{operation:'order_assignments',orderId},E);assert.deepEqual(ass,{operation:'order_assignments',order:{orderId,title:'Test',status:'open'},assignments:[{assignmentId:id,workerId,name:'Костя',workerStatus:'active',status:'active',revision:4,assignedAt:row.assigned_at.toISOString()}],truncated:false});
 assert.equal(calls.length,3);assert.ok(calls.every(([sql])=>sql.startsWith('SELECT')));assert.match(calls[2][0],/LIMIT 101/);
 await assert.rejects(readWorkerAssignment({query:async()=>({rows:[]})},{operation:'order_assignments',orderId},E),/ORDER_NOT_FOUND/);
});
