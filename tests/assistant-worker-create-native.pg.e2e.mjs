/* Explicit synthetic local DB only. Never reads live credentials nor drops tables. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {generateKeyPairSync,randomUUID,verify} from 'node:crypto';
import {workerAction} from '../workers.mjs';
import {parseWorkerCreateCommand,runWorkerCreateCommand,readWorkerCreate} from '../assistant-worker-create-contract.mjs';
const root=resolve(process.env.VBOS_WORKER_TEST_NATIVE_ROOT||fileURLToPath(new URL('..',import.meta.url)));
const require=createRequire(root+'/package.json'),pg=require('pg');
const u=new URL(process.env.TEST_DATABASE_URL||'invalid:');
if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_worker_create_ci')throw Error('WORKER_CREATE_DISPOSABLE_LOCAL_DATABASE_ONLY');
const pool=new pg.Pool({connectionString:u.toString(),ssl:false});
class E extends Error{constructor(status,message){super(message);this.status=status}}
const {privateKey,publicKey}=generateKeyPairSync('ed25519'),config={release:'a'.repeat(40),privateKey,keyId:'f'.repeat(64)};
try{
 const {rows:[guard]}=await pool.query("SELECT current_database() db,to_regclass('public.mvp_workers') existing");
 assert.equal(guard.db,'vbos_worker_create_ci');assert.equal(guard.existing,null,'Fresh fixture database required');
 for(const filename of ['schema.sql','migrations/0004_schedule_manual.sql','migrations/0006_worker_assignments.sql','migrations/0007_worker_days.sql'])await pool.query(readFileSync(root+'/'+filename,'utf8'));
 const uuid=x=>{assert.match(x,/^[a-f0-9-]{36}$/i);return x};
 const native=(type,p,key=randomUUID(),assistantCreateOnly=false)=>workerAction({pool,type,p:{...p,requestKey:key},key,uuid,AppError:E,assistantCreateOnly});
 const run=parsed=>runWorkerCreateCommand({parsed,config,E,write:p=>native('worker_create',{name:p.name,phone:p.phone,roleTitle:p.roleTitle},p.requestKey,true)});
 const cmd=(name,phone,roleTitle)=>parseWorkerCreateCommand({requestId:randomUUID(),worker:{operation:'create',name,...(phone===undefined?{}:{phone}),...(roleTitle===undefined?{}:{roleTitle})}},E);
 const firstCmd=cmd('Արամ Test','077123456','Сантехник'),first=await run(firstCmd);
 assert.ok(verify(null,Buffer.from(JSON.stringify(first.receipt)),publicKey,Buffer.from(first.signature,'base64')));
 const replay=await run(firstCmd);assert.deepEqual(replay,first);
 await assert.rejects(run(cmd('  ԱՐԱՄ   test ')),/DUPLICATE_NAME/);
 await assert.rejects(run(cmd('Another','+374 77 123456')),/DUPLICATE_PHONE/);
 await assert.rejects(run(cmd('Another2','00374 77 123456')),/DUPLICATE_PHONE/);
 const archived=(await native('worker_create',{name:'Архивный сотрудник',status:'archived',phone:'093111222'})).item;
 await assert.rejects(run(cmd('АРХИВНЫЙ СОТРУДНИК')),/DUPLICATE_NAME/);
 await assert.rejects(run(cmd('new person','+37493111222')),/DUPLICATE_PHONE/);
 await assert.rejects(native('worker_create',{name:'No',status:'inactive'},randomUUID(),true),/INVALID_COMMAND/);
 await assert.rejects(native('worker_create',{name:'No',notes:'private'},randomUUID(),true),/INVALID_COMMAND/);
 await assert.rejects(native('worker_update',{name:'No'},randomUUID(),true),/INVALID_COMMAND/);
 const concurrent=await Promise.allSettled([run(cmd('Concurrent Person')),run(cmd('concurrent person'))]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);assert.match(concurrent.find(x=>x.status==='rejected').reason.message,/DUPLICATE_NAME/);
 const concurrentPhone=await Promise.allSettled([run(cmd('Concurrent Phone A','094123456')),run(cmd('Concurrent Phone B','+374 94 123456'))]);
 assert.equal(concurrentPhone.filter(x=>x.status==='fulfilled').length,1);assert.match(concurrentPhone.find(x=>x.status==='rejected').reason.message,/DUPLICATE_PHONE/);
 const lookup=await readWorkerCreate(pool,{operation:'lookup_worker',query:'+374 93 111222'},E);
 assert.deepEqual(lookup.workers,[{workerId:archived.id,name:archived.name,roleTitle:'',status:'archived'}]);
 // Manual path remains unchanged: same name may be created directly by owner UI, not assistant.
 await native('worker_create',{name:'Concurrent Person'});
 const {rows:[counts]}=await pool.query("SELECT (SELECT count(*) FROM public.mvp_workers)::int workers,(SELECT count(*) FROM public.mvp_worker_order_assignments)::int assignments,(SELECT count(*) FROM public.mvp_worker_days)::int worker_days,(SELECT count(*) FROM public.mvp_worker_day_orders)::int worker_day_orders,(SELECT count(*) FROM public.mvp_work_days)::int work_days,(SELECT count(*) FROM public.mvp_sessions)::int sessions,(SELECT count(*) FROM public.mvp_work_logs)::int logs,(SELECT count(*) FROM public.mvp_manual_plan_workers)::int manual_plan_workers,(SELECT count(*) FROM public.mvp_legacy_finance_report)::int finance");
 assert.deepEqual(counts,{workers:5,assignments:0,worker_days:0,worker_day_orders:0,work_days:0,sessions:0,logs:0,manual_plan_workers:0,finance:0});
 console.log('Native worker-create PG: PASS: signed receipt/replay, Unicode name duplicates, active+archived duplicate guard, Armenian phone variants, concurrent name/phone guard, strict action, unchanged manual path, no assignment/day/finance writes');
}finally{await pool.end()}
