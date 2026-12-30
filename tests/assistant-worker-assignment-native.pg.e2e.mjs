/* Explicit isolated local run only. Never loads business credentials or drops tables. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {generateKeyPairSync,randomUUID,verify} from 'node:crypto';
import {parseWorkerAssignmentCommand,runWorkerAssignmentCommand,readWorkerAssignment} from '../assistant-worker-assignment-contract.mjs';
const root=resolve(process.env.VBOS_WORKER_TEST_NATIVE_ROOT||fileURLToPath(new URL('..',import.meta.url)));
const {workerAction}=await import(pathToFileURL(root+'/workers.mjs'));
const require=createRequire(root+'/package.json'),pg=require('pg');
const u=new URL(process.env.TEST_DATABASE_URL||'invalid:');
if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_worker_voice_ci')throw Error('WORKER_TEST_DISPOSABLE_LOCAL_DATABASE_ONLY');
const pool=new pg.Pool({connectionString:u.toString(),ssl:false});
class E extends Error{constructor(status,message){super(message);this.status=status}}
const {privateKey,publicKey}=generateKeyPairSync('ed25519'),config={release:'a'.repeat(40),privateKey,keyId:'f'.repeat(64)};
const {rows:[guard]}=await pool.query("SELECT current_database() db,to_regclass('public.mvp_workers') existing");
assert.equal(guard.db,'vbos_worker_voice_ci');assert.equal(guard.existing,null,'Fresh fixture database required');
try{
 for(const filename of ['schema.sql','migrations/0004_schedule_manual.sql','migrations/0006_worker_assignments.sql','migrations/0007_worker_days.sql'])await pool.query(readFileSync(root+'/'+filename,'utf8'));
 const uuid=x=>{assert.match(x,/^[a-f0-9-]{36}$/i);return x};
 const native=(type,p,key=randomUUID())=>workerAction({pool,type,p:{...p,requestKey:key},key,uuid,AppError:E});
 const {rows:[client]}=await pool.query("INSERT INTO public.mvp_clients(request_key,name) VALUES($1,'Test synthetic client') RETURNING id",[randomUUID()]);
 const {rows:[object]}=await pool.query("INSERT INTO public.mvp_objects(request_key,client_id,name) VALUES($1,$2,'Test synthetic object') RETURNING id",[randomUUID(),client.id]);
 const {rows:[order]}=await pool.query("INSERT INTO public.mvp_orders(request_key,object_id,title) VALUES($1,$2,'Test synthetic order') RETURNING id",[randomUUID(),object.id]);
 const {rows:[closed]}=await pool.query("INSERT INTO public.mvp_orders(request_key,object_id,title,status) VALUES($1,$2,'Test closed order','done') RETURNING id",[randomUUID(),object.id]);
 const worker=(await native('worker_create',{name:'Synthetic Kosta',status:'active',phone:'12345678'})).item;
 const inactive=(await native('worker_create',{name:'Synthetic Kosta inactive',status:'inactive'})).item;
 const parsed=(orderId=order.id,workerId=worker.id,requestId=randomUUID())=>parseWorkerAssignmentCommand({requestId,workerAssignment:{operation:'assign',orderId,workerId}},E);
 const run=(cmd)=>runWorkerAssignmentCommand({parsed:cmd,config,E,write:p=>native('worker_assign_order',{workerId:p.workerId,orderId:p.orderId},p.requestKey)});
 const lookup=await readWorkerAssignment(pool,{operation:'lookup_worker',query:'Kosta'},E);
 assert.deepEqual(lookup.workers,[{workerId:worker.id,name:'Synthetic Kosta',roleTitle:''}]);
 const firstCommand=parsed(),first=await run(firstCommand);assert.ok(verify(null,Buffer.from(JSON.stringify(first.receipt)),publicKey,Buffer.from(first.signature,'base64')));
 const replay=await run(firstCommand),newDuplicate=await run(parsed());
 for(const r of [replay.receipt,newDuplicate.receipt]){assert.equal(r.assignmentId,first.receipt.assignmentId);assert.equal(r.revision,1);assert.equal(r.assignedAt,first.receipt.assignedAt)}
 const read=await readWorkerAssignment(pool,{operation:'order_assignments',orderId:order.id},E);assert.equal(read.assignments.length,1);assert.equal(read.assignments[0].assignmentId,first.receipt.assignmentId);
 await assert.rejects(run(parsed(order.id,inactive.id)),/действующего исполнителя/);
 await assert.rejects(run(parsed(closed.id,worker.id)),/завершённый/);
 await assert.rejects(run(parsed(randomUUID(),worker.id)),/завершённый/);
 await assert.rejects(run(parsed(order.id,randomUUID())),/действующего исполнителя/);
 const removed=await native('worker_remove_order',{workerId:worker.id,orderId:order.id});assert.equal(removed.item.revision,2);
 const reassign=await run(parsed());assert.equal(reassign.receipt.assignmentId,first.receipt.assignmentId);assert.equal(reassign.receipt.revision,3);
 const {rows:[counts]}=await pool.query("SELECT (SELECT count(*) FROM public.mvp_workers)::int workers,(SELECT count(*) FROM public.mvp_worker_order_assignments)::int assignments,(SELECT count(*) FROM public.mvp_worker_days)::int worker_days,(SELECT count(*) FROM public.mvp_worker_day_orders)::int worker_day_orders,(SELECT count(*) FROM public.mvp_work_days)::int work_days,(SELECT count(*) FROM public.mvp_sessions)::int sessions,(SELECT count(*) FROM public.mvp_work_logs)::int logs,(SELECT count(*) FROM public.mvp_manual_plan_workers)::int manual_plan_workers,(SELECT count(*) FROM public.mvp_legacy_finance_report)::int finance");
 assert.deepEqual(counts,{workers:2,assignments:1,worker_days:0,worker_day_orders:0,work_days:0,sessions:0,logs:0,manual_plan_workers:0,finance:0});
 console.log('Native worker assignment PG: PASS: existing active worker, explicit order, signed receipt, replay, no duplicate, native reactivation, blocked inactive/closed/missing, no day/log/finance writes');
}finally{await pool.end()}
