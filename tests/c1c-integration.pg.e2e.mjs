// Real PG17 -> actual existing server session/login -> actual HTTP -> actual Chromium.
import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {Pool} from 'pg';
import {assertC1BUrl,assertC1BTarget,createC1BStore,c1Digest} from '../checklist-c1-persistence.mjs';
import {laborUnits,projectPilot,evolvePilot} from '../checklist-c1-model.mjs';
import {pilots,testLogin,identity,spec} from './fixtures/c1c-fixture.mjs';
import {nonpilot,seedBaseline,oldRows,raw,sha} from './fixtures/c1c-seed.mjs';
import {disabledBrowser,mainBrowser,restartBrowser} from './fixtures/c1c-browser.mjs';

const connection=process.env.C1B_TEST_DATABASE_URL,target=assertC1BUrl(connection);
assert.equal(target,'vbos_checklist_c1b_ci');
const container=process.env.C1B_PG_CONTAINER;assert.match(container||'',/^[a-f0-9]{12,64}$/);
const db=new Pool({connectionString:connection,ssl:false,max:6});
const docker=(args)=>execFileSync('docker',['exec',container,...args],{timeout:60000,maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
const sleep=n=>new Promise(r=>setTimeout(r,n));
const log=(label,data={})=>console.log(label,JSON.stringify(data));
const ddl=raw('migrations/checklist_c1_b_persistence_CANDIDATE_TEST_ONLY.sql');
const ddlHash='0156b4d946a5f3cfc0a8e09783d6f5a1b3ff5789bd75fc11838163a98899509a';
assert.equal(sha(ddl),ddlHash);
const main=pilots[0].order.id,alt=pilots[1].order.id,bad=pilots[2].order.id;
const pw=randomBytes(24).toString('hex'),claim=randomBytes(24).toString('hex'),secret=randomBytes(48).toString('hex');
const port=34361,origin='http://127.0.0.1:'+port;
const actor='TEST-'+testLogin;
let server,system,cookie='';
const env=()=>({PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:connection,
 COOKIE_KEY:secret,CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:String(port),ALLOWED_ORIGIN:origin});
const start=async enabled=>{
 let output='';
 server=spawn(process.execPath,['server.mjs'],{env:{...env(),...(enabled?{CHECKLIST_C1C_TEST:'1',C1C_PG_SYSTEM_ID:system}:{})},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',d=>{output+=d;process.stdout.write(d);});server.stderr.on('data',d=>{output+=d;process.stderr.write(d);});
 for(let i=0;i<160;i++){
  if(server.exitCode!==null)throw Error('SERVER_START_FAILED '+output.slice(-1500));
  try{const r=await fetch(origin+'/health');if(r.ok){assert.match(output,/MVP_POSTGRES_TRANSACTIONAL_WRITE_READBACK_ROLLBACK_PASS/);if(enabled)assert.match(output,/C1C_SERVER_GUARD_PASS/);return;}}catch(e){if(e?.name==='AssertionError')throw e;}
  await sleep(100);
 }
 throw Error('SERVER_START_TIMEOUT '+output.slice(-1500));
};
const stop=async()=>{if(!server)return;const child=server;server=null;if(child.exitCode===null&&child.signalCode===null){const ended=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await ended;}};
const rejectedStart=async(extra,code)=>{
 let out='';const child=spawn(process.execPath,['server.mjs'],{env:{...env(),CHECKLIST_C1C_TEST:'1',C1C_PG_SYSTEM_ID:system,...extra},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);
 let ended=false;const finish=new Promise(r=>child.once('exit',code=>{ended=true;r(code);}));
 const result=await Promise.race([finish,sleep(7000).then(()=>{if(!ended)child.kill('SIGKILL');return null;})]);
 assert.equal(result,1,'bad activation must exit with failure');assert.match(out,new RegExp(code));assert.doesNotMatch(out,/MVP_POSTGRES_TRANSACTIONAL_WRITE_READBACK_ROLLBACK_PASS|VBOS CLEAN MVP STARTED/);
 log('C1C_REJECTED_START_BEFORE_PROBE',{code});
};
async function request(path,payload,{session=cookie,source=origin}={}){
 const response=await fetch(origin+path,{method:payload===undefined?'GET':'POST',
  headers:{...(session?{Cookie:session}:{}),...(payload===undefined?{}:{'Content-Type':'application/json',...(source===null?{}:{Origin:source})})},
  ...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const body=await response.json();
 return {status:response.status,body,cookie:response.headers.get('set-cookie')?.split(';')[0]||''};
}
const path=(order,action='')=>'/api/checklist-c1/orders/'+order+action;
const expect=async(p,status,code)=>{
 const r=await p;assert.equal(r.status,status,JSON.stringify({expected:status,actual:r.status,body:r.body?.error||r.body?.result?.revision||r.body?.ok}));
 if(code)assert.match(r.body.error,new RegExp(code));
 return r.body;
};
const read=async(order,revision)=>expect(request(path(order,revision===undefined?'':'?revision='+revision)),200);
const generate=async(order,key=randomUUID())=>expect(request(path(order,'/generate'),{key}),200);
const cmd=(order,result,event,key=randomUUID())=>({path:path(order,'/command'),body:{key,runId:result.runId,event:{expectedRevision:result.revision,reason:'TEST confirmation',...event}}});
const send=async c=>expect(request(c.path,c.body),200);
const front=(result,point='WASH-01',condition='materials',state='READY',reason='TEST confirmation')=>({type:'front',frontId:point+'/rough',condition,state,reason});
const rows=async()=>Number((await db.query('SELECT count(*) n FROM public.mvp_checklist_c1_revisions')).rows[0].n);
const runs=async()=>Number((await db.query('SELECT count(*) n FROM public.mvp_checklist_c1_runs')).rows[0].n);
const receipt=async key=>(await db.query('SELECT run_id,revision,parent_revision,request_sha256,snapshot_sha256 FROM public.mvp_checklist_c1_revisions WHERE request_key=$1',[key])).rows[0];
const schemaDigest=()=>sha(docker(['pg_dump','-U','postgres','--schema-only','-d',target]).toString().split('\n').filter(l=>!/^\\(un)?restrict /.test(l)).join('\n'));
async function lockRace(sql,args,requests){
 const lock=await db.connect();let pending=[];
 try{
  await lock.query('BEGIN');await lock.query(sql,args);
  pending=requests.map(fn=>fn());
  let observed=[];
  for(let i=0;i<60;i++){
   observed=(await db.query("SELECT pid,wait_event FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND state='active'",[target])).rows;
   if(observed.length>=2)break;await sleep(50);
  }
  assert.ok(observed.length>=2,'two concurrent HTTP requests did not reach independent blocked PG sessions '+JSON.stringify(observed));
  log('C1C_REAL_HTTP_PG_LOCK_WAIT',observed);
  await lock.query('COMMIT');return await Promise.all(pending);
 }finally{await lock.query('ROLLBACK').catch(()=>{});lock.release();await Promise.allSettled(pending);}
}
async function boundInfo(runId){
 return (await db.query('SELECT revision,octet_length(snapshot::text) jsonb_text_bytes,pg_column_size(snapshot) stored_bytes FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND revision IS NOT NULL ORDER BY revision DESC LIMIT 1',[runId])).rows[0];
}
try{
 const pre=await assertC1BTarget(db,target,{seeded:false,empty:true});
 system=(await db.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0].id;
 assert.equal(system,docker(['psql','-U','postgres','-d',target,'-Atqc','SELECT system_identifier::text FROM pg_control_system()']).toString().trim());
 log('C1C_PG17_ISOLATED_CONTAINER',{database:pre.db,version:pre.version,initialTables:pre.tables,systemMatches:true});
 // Invalid target has a reachable TCP trap; no connection may be made, let alone a probe.
 let connections=0;const trap=createServer(socket=>{connections++;socket.destroy();});
 await new Promise(r=>trap.listen(0,'127.0.0.1',r));
 try{await rejectedStart({DATABASE_URL:'postgresql://postgres:synthetic@127.0.0.1:'+trap.address().port+'/'+target},'C1B_DISPOSABLE_URL_REQUIRED');assert.equal(connections,0);}
 finally{await new Promise(r=>trap.close(r));}
 await rejectedStart({NODE_ENV:'production'},'C1C_ISOLATED_ACTIVATION_REQUIRED');
 await seedBaseline(db,target);
 await rejectedStart({},'C1C_QUALIFIED_SCHEMA_REQUIRED');
 // Disabled real app with NO candidate SQL installed.
 assert.equal((await db.query("SELECT to_regclass('public.mvp_checklist_c1_runs') r")).rows[0].r,null);
 await start(false);
 assert.equal((await request('/api/bootstrap',undefined,{session:''})).body.setupRequired,true);
 const setup=await request('/api/setup',{login:testLogin,password:pw,claimCode:claim},{session:''});assert.equal(setup.status,201);
 const login=await request('/api/login',{login:testLogin,password:pw},{session:''});assert.equal(login.status,200);cookie=login.cookie;assert.ok(cookie);
 const state=await expect(request('/api/state'),200);assert.ok(!Object.hasOwn(state,'checklistPilotOrderIds'));
 await expect(request(path(main)),404);
 assert.equal((await fetch(origin+'/checklist-c1c-view.mjs')).status,404);
 await disabledBrowser({origin,password:pw});await stop();
 const old=await oldRows(db);
 const c=await db.connect();try{await c.query('BEGIN');await assertC1BTarget(c,target);await c.query(ddl);await c.query('COMMIT');}
 catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 assert.deepEqual(await oldRows(db),old);
 const installedSchema=schemaDigest();
 log('C1C_C01_EXACT_SQL_DISABLED_ISOLATION_PASS',{ddlSha:ddlHash,oldDigest:old.digest,schema:installedSchema});
 // Correct allowlisted loopback target, wrong system identity: SELECT guard, no startup writes.
 const incorrect=system.slice(0,-1)+(system.endsWith('0')?'1':'0');
 await rejectedStart({C1C_PG_SYSTEM_ID:incorrect},'C1C_DISPOSABLE_SYSTEM_MISMATCH');
 assert.deepEqual(await oldRows(db),old);assert.equal(await rows(),0);
 await start(true);
 const context=await expect(request('/api/state'),200);assert.deepEqual(context.checklistPilotOrderIds,pilots.map(x=>x.order.id));
 assert.equal((await read(main)).result,null);
 const fake='vbos_sid=invalid',ts=String(Date.now()-31*86400000),nonce=randomBytes(18).toString('base64url');
 const expired='vbos_sid='+ts+'.'+nonce+'.'+createHmac('sha256',secret).update(ts+'.'+nonce).digest('hex');
 await expect(request(path(main),undefined,{session:''}),401);await expect(request(path(main),undefined,{session:fake}),401);
 await expect(request(path(main),undefined,{session:expired}),401);
 await expect(request(path(main,'/generate'),{key:randomUUID()},{session:''}),401);
 await expect(request(path(main,'/generate'),{key:randomUUID()},{source:'https://foreign.invalid'}),403);
 await expect(request(path(main,'/generate'),{key:randomUUID()},{source:null}),403);
 await expect(request(path(main,'/generate'),{key:randomUUID(),actor:'injected'}),400);
 await expect(request(path(main,'/generate'),{key:randomUUID(),estimateId:identity(pilots[1]).estimateId}),400);
 await expect(request(path(nonpilot.order.id)),404);
 await expect(request(path(nonpilot.order.id,'/generate'),{key:randomUUID()}),404);
 await expect(request(path(bad,'/generate'),{key:randomUUID()}),409,'C1B_CANONICAL_LINES_MISMATCH');
 assert.equal(await runs(),0);assert.equal(await rows(),0);
 log('C1C_C02_AUTH_CONTEXT_NEGATIVES_PASS');
 // Two real concurrent requests with distinct keys; one canonical run, one immutable alias.
 const keys=[randomUUID(),randomUUID()];
 const parallel=await lockRace('SELECT id FROM public.mvp_estimates WHERE id=$1 FOR UPDATE',[identity(pilots[1]).estimateId],
  keys.map(key=>()=>request(path(alt,'/generate'),{key})));
 assert.deepEqual(parallel.map(r=>r.status),[200,200]);assert.deepEqual(parallel[0].body,parallel[1].body);
 const initial=parallel[0].body;assert.equal(initial.result.revision,0);assert.equal(laborUnits(initial.result.run).planned,6);
 assert.equal(Object.keys(initial.result.run.points).length,2);assert.equal(await runs(),1);assert.equal(await rows(),2);
 const ids=run=>run.tasks.filter(t=>t.kind==='WORK').map(t=>t.id).sort();
 assert.deepEqual(ids(initial.result.run),ids(projectPilot(pilots[1])));
 const identical=await Promise.all([generate(alt,keys[0]),generate(alt,keys[0])]);
 assert.deepEqual(identical,[initial,initial]);assert.equal(await rows(),2);
 assert.ok(initial.result.run.stages.some(s=>s.id==='heating'&&s.stageOnly));assert.ok(initial.result.run.stages.some(s=>s.id==='ufh'&&s.stageOnly));
 assert.equal(initial.result.run.tasks.some(t=>['heating','ufh'].includes(t.stage)),false);
 assert.deepEqual(await generate(alt,keys[0]),initial);
 const beforeNeg=await rows();
 await expect(request(path(main,'/generate'),{key:keys[0]}),409,'C1B_REQUEST_KEY_CONFLICT');
 const firstCmd=cmd(alt,initial.result,front(initial.result));
 await expect(request(path(main,'/command'),firstCmd.body),409,'CHECKLIST_RUN_ORDER_CONFLICT');
 await expect(request(firstCmd.path,{...firstCmd.body,event:{...firstCmd.body.event,actor:'forged'}}),400);
 await expect(request(firstCmd.path,{...firstCmd.body,event:{...firstCmd.body.event,at:'2020-01-01'}}),400);
 await expect(request(firstCmd.path,{...firstCmd.body,identity:{orderId:main}}),400);
 await expect(request(firstCmd.path,{...firstCmd.body,event:{type:'revisePoint',expectedRevision:0,pointId:'WASH-01',reason:'TEST',parameter:{value:620,unit:'мм',basis:'TEST',actor:'forged'}}}),400);
 assert.equal(await rows(),beforeNeg);assert.equal(await receipt(firstCmd.body.key),undefined);
 const first=await send(firstCmd);assert.equal(first.result.revision,1);assert.equal(first.result.run.history[0].actor,actor);
 assert.ok(Math.abs(Date.now()-Date.parse(first.result.run.history[0].at))<30000);
 const prior=await receipt(firstCmd.body.key);
 const conflict=cmd(alt,first.result,front(first.result,'WASH-01','tools'));
 const competing=cmd(alt,first.result,front(first.result,'WASH-01','access'));
 const race=await lockRace('SELECT id FROM public.mvp_checklist_c1_runs WHERE id=$1 FOR UPDATE',[first.result.runId],
  [()=>request(conflict.path,conflict.body),()=>request(competing.path,competing.body)]);
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);assert.match(race.find(r=>r.status===409).body.error,/STALE_RUN_REVISION/);
 const winner=race.find(r=>r.status===200).body;
 assert.equal(winner.result.revision,2);assert.deepEqual(await send(firstCmd),first);assert.deepEqual(await receipt(firstCmd.body.key),prior);
 await expect(request(firstCmd.path,{...firstCmd.body,event:{...firstCmd.body.event,reason:'another payload'}}),409,'C1B_REQUEST_KEY_CONFLICT');
 // Blocked task rollback and no key reservation at actual HTTP boundary.
 const work=winner.result.run.tasks.find(t=>t.kind==='WORK');
 const invalid=cmd(alt,winner.result,{type:'complete',taskId:work.id});
 const n=await rows();await expect(request(invalid.path,invalid.body),409,'TASK_NOT_READY');assert.equal(await rows(),n);assert.equal(await receipt(invalid.body.key),undefined);
 log('C1C_C03_C05_HTTP_CONCURRENCY_REPLAY_ROLLBACK_PASS',{runId:initial.result.runId,workIds:initial.result.run.tasks.filter(t=>t.kind==='WORK').map(t=>t.id),rev:winner.result.revision});
 let mainBound,mainBeforeBound,mainHistory;
 await mainBrowser({origin,password:pw},{
  externalStale:async oldRev=>{
   const x=(await read(main)).result;assert.equal(x.revision,oldRev);
   return (await send(cmd(main,x,front(x,'WASH-01','materials','NOT_READY','TEST external browser conflict')))).result.revision;
  },
  fillBound:async rev=>{
   let x=(await read(main)).result;assert.equal(x.revision,rev);mainBeforeBound=x;
   assert.equal(laborUnits(x.run).planned,6);assert.equal(x.run.tasks.find(t=>t.code==='roughHandover').status,'DONE');
   assert.equal(x.run.tasks.find(t=>t.code==='finalHandover').status,'DONE');
   assert.equal(x.run.points['WASH-02'].parameter.value,620);
   assert.ok(x.run.history.some(h=>h.diff.pointId==='WASH-02'&&h.diff.before.parameter.value===570&&h.diff.invalidated.some(z=>z.taskId)));
   mainHistory=await read(main,0);
   while(x.revision<160){
    x=(await send(cmd(main,x,front(x,'WASH-01','materials','READY','TEST explicit repeated confirmation '+(x.revision+1))))).result;
   }
   mainBound=x;log('C1C_REVISION_BOUND_REACHED',await boundInfo(x.runId));return x.revision;
  }
 });
 const bounded=(await read(main)).result;assert.deepEqual(bounded,mainBound);
 assert.equal(bounded.revision,160);assert.deepEqual(await read(main,0),mainHistory);
 assert.equal((await db.query('SELECT count(*)::int n FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND revision IS NOT NULL',[bounded.runId])).rows[0].n,161);
 const boundCmd=cmd(main,bounded,front(bounded,'WASH-01','materials','NOT_READY'));
 const countBefore=await rows();await expect(request(boundCmd.path,boundCmd.body),409,'C1B_PILOT_BOUND');
 assert.equal(await rows(),countBefore);assert.equal(await receipt(boundCmd.body.key),undefined);
 assert.deepEqual((await read(main)).result,mainBound);
 // Try to reach byte limit independently with high-byte valid point-revision metadata.
 let dense=(await read(alt)).result,reason='界'.repeat(299),failure;
 while(dense.revision<160){
  const event={type:'revisePoint',pointId:'WASH-02',parameter:{value:dense.revision%2?570:620,unit:'毫米',basis:reason},reason};
  const q=cmd(alt,dense,event);const count=await rows();const r=await request(q.path,q.body);
  if(r.status!==200){
   assert.equal(r.status,409);assert.ok(['C1B_PILOT_BOUND','C1B_SNAPSHOT_CONSTRAINT'].includes(r.body.error));
   // Prove which actual size bound was hit. Same qualified model, actor and
   // fixed-width authoritative timestamp shape; no insert, no weakened constraint.
   const at=(await db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString();
   const attempted=evolvePilot(dense.run,{...q.body.event,actor,at,parameter:{...event.parameter,actor,at}});
   const candidateBytes=Buffer.byteLength(JSON.stringify(attempted));
   const candidatePgBytes=(await db.query('SELECT pg_column_size($1::jsonb) bytes',[JSON.stringify(attempted)])).rows[0].bytes;
   assert.ok(candidateBytes>524288||candidatePgBytes>524288,'rejected snapshot must actually exceed one byte-count limit');
   if(r.body.error==='C1B_SNAPSHOT_CONSTRAINT')assert.ok(candidatePgBytes>524288,'actual PG JSONB check must exceed 512 KiB');
   assert.equal(await rows(),count);assert.equal(await receipt(q.body.key),undefined);
   failure='SNAPSHOT_BYTES_BEFORE_REV160';
   log('C1C_REAL_SNAPSHOT_BOUND_REJECTED',{status:r.status,error:r.body.error,retainedRevision:dense.revision,attemptedRevision:attempted.revision,candidateBytes,candidatePgBytes,noNewReceipt:true});break;
  }
  dense=r.body.result;
 }
 log('C1C_SNAPSHOT_BOUND_STRESS',{result:failure||'REV160_REACHED_BYTE_GUARD_NOT_INDEPENDENTLY_TRIGGERED',...await boundInfo(dense.runId),canonicalBytes:Buffer.byteLength(JSON.stringify(dense.run))});
 assert.deepEqual((await read(alt)).result,dense);assert.deepEqual(await send(firstCmd),first);
 assert.deepEqual(await oldRows(db),old);assert.equal(schemaDigest(),installedSchema);
 const compatible=createC1BStore({pool:db,actor});
 assert.deepEqual(await compatible.read(mainBound.runId),mainBound);assert.deepEqual(await compatible.read(mainBound.runId,0),mainHistory.result);
 assert.deepEqual(await compatible.read(initial.result.runId,1),first.result);
 log('C1C_C04_C06_C08_C09_PG_INVARIANTS_PASS',{oldRows:old.digest,schema:installedSchema,runs:await runs(),receiptRows:await rows(),mainCompletedRevision:mainBeforeBound.revision,mainBoundRevision:mainBound.revision});
 // Fresh real server process, existing exact owner cookie and durable snapshots.
 await stop();await start(true);
 assert.deepEqual((await read(main)).result,mainBound);assert.deepEqual(await read(main,0),mainHistory);
 assert.deepEqual(await send(firstCmd),first);assert.deepEqual(await receipt(firstCmd.body.key),prior);
 await restartBrowser({origin,password:pw},160);
 assert.deepEqual(await oldRows(db),old);assert.equal(schemaDigest(),installedSchema);
 log('C1C_ALL_PASS',{C01:'PASS',C02:'PASS',C03:'PASS',C04:'PASS',C05:'PASS',C06:'PASS',C07:'PASS',C08:'PASS',C09:'PASS',oldRows:old.digest,schema:installedSchema,runId:mainBound.runId,revision:mainBound.revision,receiptRows:await rows(),snapshot:await boundInfo(mainBound.runId)});
}finally{await stop();await db.end();}
