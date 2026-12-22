// C1-D exact migration, mixed-format actual PG17/HTTP/Chromium/recovery.
import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {writeFileSync,unlinkSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {Pool} from 'pg';
import {assertC1BUrl,assertC1BTarget,createC1BStore,c1Digest} from '../checklist-c1-persistence.mjs';
import {laborUnits,projectPilot,evolvePilot} from '../checklist-c1-model.mjs';
import {pilots,testLogin,identity,spec} from './fixtures/c1c-fixture.mjs';
import {nonpilot,seedBaseline,oldRows,raw,sha} from './fixtures/c1c-seed.mjs';
import {disabledBrowser,mainBrowser,restartBrowser,withBrowser} from './fixtures/c1c-browser.mjs';

const connection=process.env.C1B_TEST_DATABASE_URL,target=assertC1BUrl(connection);
assert.equal(target,'vbos_checklist_c1b_ci');
const container=process.env.C1B_PG_CONTAINER;assert.match(container||'',/^[a-f0-9]{12,64}$/);
let db=new Pool({connectionString:connection,ssl:false,max:6});
const docker=(args,input)=>execFileSync('docker',['exec',...(input===undefined?[]:['-i']),container,...args],{input,timeout:90000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe']});
const ddlD=raw('migrations/checklist_c1_d_history_CANDIDATE_TEST_ONLY.sql');
const v1=pilots[3],baseSha='a3843526fd6e00447052f70ff908f6bc3c92ff75';
const restorations=[];
const checkedTx=async(pool,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r;}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}};
const code=async(fn,expected)=>assert.rejects(fn,e=>e.code===expected||e.message===expected);
const dump=name=>docker(['pg_dump','-U','postgres','-Fc','-d',name]);
const schemaFor=(name,old=false)=>sha(docker(['pg_dump','-U','postgres','--schema-only',...(old?['--exclude-table=public.mvp_checklist_c1_*']:[]),'-d',name]).toString().split('\n').filter(l=>!/^\\(un)?restrict /.test(l)).join('\n'));
const legacyFingerprint=async(pool,runId)=>c1Digest((await pool.query(`SELECT to_jsonb(r)-'format_version'-'event'-'event_sha256' row FROM public.mvp_checklist_c1_revisions r WHERE run_id=$1 ORDER BY request_key`,[runId])).rows);
const allFingerprint=async(pool)=>c1Digest({headers:(await pool.query('SELECT to_jsonb(t) row FROM public.mvp_checklist_c1_runs t ORDER BY id')).rows,
 revisions:(await pool.query('SELECT to_jsonb(t) row FROM public.mvp_checklist_c1_revisions t ORDER BY request_key')).rows});
const acl=async pool=>(await pool.query(`SELECT c.relname,pg_get_userbyid(c.relowner) owner,
  a.grantee,a.privilege_type,a.is_grantable FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
  WHERE c.oid IN ('public.mvp_checklist_c1_runs'::regclass,'public.mvp_checklist_c1_revisions'::regclass)
  ORDER BY c.relname,a.grantee,a.privilege_type`)).rows;
async function restore(name,backup){
 assert.ok(['vbos_checklist_c1b_baseline_restore','vbos_checklist_c1b_populated_restore'].includes(name));
 assert.equal((await db.query('SELECT count(*)::int n FROM pg_database WHERE datname=$1',[name])).rows[0].n,0);
 docker(['createdb','-U','postgres',name]);const u=new URL(connection);u.pathname='/'+name;assert.equal(assertC1BUrl(u.toString()),name);
 const p=new Pool({connectionString:u.toString(),ssl:false,max:2});restorations.push(p);
 await assertC1BTarget(p,name,{seeded:false,empty:true});
 assert.equal((await p.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0].id,system);
 docker(['pg_restore','-U','postgres','--exit-on-error','--single-transaction','-d',name],backup);
 await assertC1BTarget(p,name);return p;
}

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
async function historyAll(order,result){
 const events=[];let p=result;
 for(;;){events.unshift(...p.run.history);if(!p.historyBefore)break;
  p=(await expect(request(path(order,'?revision='+result.revision+'&before='+p.historyBefore)),200)).result;}
 return events;
}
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
 const v1Schema=schemaDigest(),oldSchema=schemaFor(target,true),oldAcl=await acl(db);
 // Exact prior code, not a mock nor the new implementation, populates v1.
 const oldFile='./.c1d-prior-store-'+randomUUID()+'.mjs';
 writeFileSync(oldFile,execFileSync('git',['show',baseSha+':checklist-c1-persistence.mjs']));
 let previous;
 try{previous=(await import(new URL('../'+oldFile,import.meta.url))).createC1BStore({pool:db,actor});}
 finally{unlinkSync(oldFile);}
 const v1Key=randomUUID(),v1Initial=await previous.generate({key:v1Key,identity:identity(v1),spec:spec(v1)});
 let v1Latest=v1Initial,v1First,v1FirstCmd;
 for(let n=1;n<=160;n++){
  const event={...front(v1Latest,'WASH-01','materials',n%2?'NOT_READY':'READY','TEST v1 condition '+n),expectedRevision:v1Latest.revision};
  const q={key:randomUUID(),runId:v1Latest.runId,event};v1Latest=await previous.command(q);
  if(n===1){v1First=v1Latest;v1FirstCmd=q;}
 }
 const v1Finger=await legacyFingerprint(db,v1Initial.runId),v1Complete=await allFingerprint(db);
 const baselineBackup=dump(target);log('C1D_V1_BACKUP',{bytes:baselineBackup.length,sha:sha(baselineBackup),schema:v1Schema,rows:v1Finger});
 const baseline=await restore('vbos_checklist_c1b_baseline_restore',baselineBackup);
 assert.equal(schemaFor('vbos_checklist_c1b_baseline_restore'),v1Schema);assert.equal(await allFingerprint(baseline),v1Complete);
 const beforeStore=createC1BStore({pool:baseline,actor});assert.deepEqual(await beforeStore.read(v1Initial.runId),v1Latest);
 assert.deepEqual(await beforeStore.command(v1FirstCmd),v1First);assert.deepEqual(await acl(baseline),oldAcl);
 await rejectedStart({},'C1D_QUALIFIED_SCHEMA_REQUIRED');
 // Real transactional DDL + intentional SQL error; full rollback, exact readback.
 await code(()=>checkedTx(db,async c=>{await assertC1BTarget(c,target);await c.query(ddlD);await c.query('SELECT 1/0');}),'22012');
 assert.equal(schemaDigest(),v1Schema);assert.equal(await allFingerprint(db),v1Complete);
 const migrate=async p=>checkedTx(p,async c=>{await assertC1BTarget(c,(await c.query('SELECT current_database() db')).rows[0].db);assert.equal((await c.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0].id,system);await c.query(ddlD);});
 await migrate(db);await migrate(baseline);
 const installedSchema=schemaDigest();
 assert.equal(schemaFor('vbos_checklist_c1b_baseline_restore'),installedSchema);
 assert.equal(await allFingerprint(db),await allFingerprint(baseline));
 await assert.rejects(()=>migrate(db));assert.equal(schemaDigest(),installedSchema);
 assert.equal(await legacyFingerprint(db,v1Initial.runId),v1Finger);assert.equal(await legacyFingerprint(baseline,v1Initial.runId),v1Finger);
 assert.deepEqual(await acl(db),oldAcl);assert.deepEqual(await acl(baseline),oldAcl);assert.equal(schemaFor(target,true),oldSchema);
 const compatibility=createC1BStore({pool:db,actor,format:2});
 assert.deepEqual(await compatibility.read(v1Initial.runId),v1Latest);
 assert.deepEqual(await compatibility.command(v1FirstCmd),v1First);
 assert.deepEqual(await compatibility.generate({key:v1Key,identity:identity(v1),spec:spec(v1)}),v1Initial);
 assert.deepEqual(await previous.read(v1Initial.runId),v1Latest);
 assert.deepEqual(await oldRows(db),old);
 log('C1D_D01_D03_D08_MIGRATION_PASS',{oldSchema,v1Schema,installedSchema,v1Finger,ddlSha:ddlHash,ddlDSha:sha(ddlD),repeatRefused:true,rollback:true,restore:true});
 // Correct allowlisted loopback target, wrong system identity: SELECT guard, no startup writes.
 const incorrect=system.slice(0,-1)+(system.endsWith('0')?'1':'0');
 await rejectedStart({C1C_PG_SYSTEM_ID:incorrect},'C1C_DISPOSABLE_SYSTEM_MISMATCH');
 assert.deepEqual(await oldRows(db),old);assert.equal(await rows(),161);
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
 assert.equal(await runs(),1);assert.equal(await rows(),161);
 log('C1C_C02_AUTH_CONTEXT_NEGATIVES_PASS');
 // Two real concurrent requests with distinct keys; one canonical run, one immutable alias.
 const keys=[randomUUID(),randomUUID()];
 const parallel=await lockRace('SELECT id FROM public.mvp_estimates WHERE id=$1 FOR UPDATE',[identity(pilots[1]).estimateId],
  keys.map(key=>()=>request(path(alt,'/generate'),{key})));
 assert.deepEqual(parallel.map(r=>r.status),[200,200]);assert.deepEqual(parallel[0].body,parallel[1].body);
 const initial=parallel[0].body;assert.equal(initial.result.revision,0);assert.equal(laborUnits(initial.result.run).planned,6);
 assert.equal(Object.keys(initial.result.run.points).length,2);assert.equal(await runs(),2);assert.equal(await rows(),163);
 const ids=run=>run.tasks.filter(t=>t.kind==='WORK').map(t=>t.id).sort();
 assert.deepEqual(ids(initial.result.run),ids(projectPilot(pilots[1])));
 const identical=await Promise.all([generate(alt,keys[0]),generate(alt,keys[0])]);
 assert.deepEqual(identical,[initial,initial]);assert.equal(await rows(),163);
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
 const first=await send(firstCmd);assert.equal(first.result.formatVersion,2);assert.equal(first.result.revision,1);assert.equal(first.result.run.history[0].actor,actor);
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
 const faulted=createC1BStore({pool:db,actor,format:2,fault:async phase=>{if(phase==='after-receipt')throw Error('C1D_TEST_INTERRUPT');}});
 const faultCommand=cmd(alt,winner.result,front(winner.result,'WASH-01','materials','NOT_READY'));
 const beforeFault=await rows();await code(()=>faulted.command(faultCommand.body),'C1D_TEST_INTERRUPT');
 assert.equal(await rows(),beforeFault);assert.equal(await receipt(faultCommand.body.key),undefined);
 const retry=await send(faultCommand);assert.equal(retry.result.revision,3);assert.deepEqual(await send(faultCommand),retry);
 const wrongActor=createC1BStore({pool:db,actor:'TEST-other',format:2});
 await code(()=>wrongActor.command(faultCommand.body),'C1B_REQUEST_KEY_CONFLICT');
 log('C1D_D05_ATOMIC_INTERRUPT_RETRY_PASS');
 // HTTP v1 still reads and replays; no extra v2 run for existing context.
 assert.deepEqual((await read(v1.order.id)).result,v1Latest);
 assert.deepEqual(await send({path:path(v1.order.id,'/command'),body:v1FirstCmd}),{result:v1First,digest:c1Digest(v1First.run)});
 assert.deepEqual((await generate(v1.order.id,v1Key)).result,v1Initial);
 let mainBound,mainBeforeBound,mainHistory;
 const samples=[],stats=[];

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
   const preEvents=await historyAll(main,x);assert.ok(preEvents.some(h=>h.diff.pointId==='WASH-02'&&h.diff.before.parameter.value===570&&h.diff.invalidated.some(z=>z.taskId)));
   mainHistory=await read(main,0);
   const start=performance.now();let last=start;
   const footprint=async()=>{const r=(await db.query(`SELECT count(*)::int n,count(event)::int events,
    count(*) FILTER(WHERE snapshot ? 'history')::int cumulative,
    sum(octet_length(snapshot::text))::bigint state_text,sum(pg_column_size(snapshot))::bigint state_pg,
    sum(octet_length(event::text))::bigint event_text,sum(pg_column_size(event))::bigint event_pg,
    max(octet_length(snapshot::text)) max_state,max(octet_length(event::text)) max_event
    FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND revision IS NOT NULL`,[x.runId])).rows[0];
    assert.equal(r.n,x.revision+1);assert.equal(r.events,x.revision);assert.equal(r.cumulative,0);
    const result={revision:x.revision,...r,responseBytes:Buffer.byteLength(JSON.stringify(x)),elapsedMs:Math.round(performance.now()-start),intervalMs:Math.round(performance.now()-last)};
    last=performance.now();stats.push(result);log('C1D_FOOTPRINT',result);
   };
   await footprint();const originalIds=x.run.tasks.map(t=>t.id),long='界'.repeat(285);
   while(x.revision<1005){
    const n=x.revision+1,reason=long+' '+n;
    const event=n%10===0?{type:'revisePoint',pointId:'WASH-02',
      parameter:{value:x.run.points['WASH-02'].parameter.value===570?620:570,unit:'мм',basis:reason},reason}:
      front(x,'WASH-01','materials',x.run.fronts['WASH-01/rough'].conditions.materials.state==='READY'?'NOT_READY':'READY',reason);
    const q=cmd(main,x,event),prior=x;
    const reply=await send(q);x=reply.result;
    assert.equal(x.revision,n);assert.equal(x.historyTotal,n);assert.equal(x.run.history.length,Math.min(n,25));
    const fact=x.run.history.at(-1);assert.equal(fact.revision,n);assert.equal(fact.actor,actor);assert.equal(fact.reason,reason);
    const predicted=evolvePilot({...prior.run,history:[]},{...q.body.event,actor,at:fact.at,
      ...(event.type==='revisePoint'?{parameter:{...event.parameter,actor,at:fact.at}}:{})});
    assert.deepEqual({...x.run,history:[]},{...predicted,history:[]});assert.deepEqual(fact,predicted.history[0]);
    assert.deepEqual(x.run.tasks.map(t=>t.id),originalIds);
    if([prior.revision===mainBeforeBound.revision? n:-1,160,500,1000,1005].includes(n))samples.push({q,reply});
    if([160,500,1000,1005].includes(n))await footprint();
   }
   mainBound=x;return x.revision;
  },durable:true
 });
 const bounded=(await read(main)).result;assert.deepEqual(bounded,mainBound);assert.equal(bounded.revision,1005);
 assert.deepEqual(await read(main,0),mainHistory);
 const events=await historyAll(main,bounded);assert.equal(events.length,1005);
 const pgEvents=(await db.query('SELECT event FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND event IS NOT NULL ORDER BY revision',[bounded.runId])).rows.map(x=>x.event);
 assert.deepEqual(events,pgEvents);assert.equal(new Set(events.map(x=>x.revision)).size,1005);
 assert.ok(events.every((e,i)=>e.revision===i+1&&e.actor===actor&&e.reason&&Number.isFinite(Date.parse(e.at))&&(i===0||Date.parse(e.at)>=Date.parse(events[i-1].at))));
 for(const {q,reply} of samples){assert.deepEqual(await send(q),reply);assert.deepEqual((await read(main,reply.result.revision)).result,reply.result);}
 // Invalid pagination and resource input, plus actual v1 bound rendered visibly.
 const count=await rows();
 await expect(request(path(main,'?revision=1005&before=1007')),400,'CHECKLIST_QUERY_INVALID');
 await expect(request(path(main,'?before=10')),400,'CHECKLIST_QUERY_INVALID');
 await expect(request(path(main,'?revision=2147483648')),400,'CHECKLIST_QUERY_INVALID');
 await expect(request(path(main,'?revision=2147483647')),404,'C1B_REVISION_NOT_FOUND');
 const oversize=cmd(main,bounded,front(bounded,'WASH-01','materials','READY','界'.repeat(301)));
 await expect(request(oversize.path,oversize.body),400,'INVALID_COMMAND');assert.equal(await rows(),count);
 await withBrowser({origin,password:pw,flow:async b=>{
  await b.login(375);await b.openOrder(v1.order.id);await b.waitRev(160);
  await b.click('[data-front="WASH-01/rough"] [data-condition=materials] [data-id="WASH-01/rough|materials|NOT_READY"]');
  await b.until('document.querySelector("[data-c1-message]")?.textContent.includes("Достигнут предел")&&!document.querySelector("[data-c1-loading]")','v1 bound retained');
  assert.equal(await b.rev(),160);await b.shot('09-v1-bound-375','.c1-panel');
 }});
 assert.equal(await rows(),count);assert.equal(await legacyFingerprint(db,v1Initial.runId),v1Finger);
 // Illegal writes at the DB boundary, with no trigger waiver and no changes.
 const row=(await db.query('SELECT * FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND revision=$2',[bounded.runId,bounded.revision])).rows[0];
 const ins=`INSERT INTO public.mvp_checklist_c1_revisions(request_key,run_id,revision,parent_revision,request_sha256,snapshot,snapshot_sha256,format_version,event,event_sha256)
 VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10)`;
 const nextState={...row.snapshot,revision:row.revision+1},nextEvent={...row.event,revision:row.revision+1};
 const args=(state=nextState,event=nextEvent,format=2,parent=row.revision,rev=row.revision+1)=>[randomUUID(),row.run_id,rev,parent,'b'.repeat(64),JSON.stringify(state),c1Digest(state),format,JSON.stringify(event),c1Digest(event)];
 await code(()=>db.query(ins,args(nextState,nextEvent,3)),'23514');
 await code(()=>db.query(ins,args({...nextState,history:[]},nextEvent)),'23514');
 await code(()=>db.query(ins,args(nextState,{...nextEvent,revision:1})),'23514');
 await code(()=>db.query(ins,args(nextState,null)),'23514');
 await code(()=>db.query(ins,args({...nextState,large:'界'.repeat(180000)},nextEvent)),'23514');
 await code(()=>db.query(ins,args(nextState,{...nextEvent,diff:{large:'界'.repeat(180000)}})),'23514');
 await code(()=>db.query(ins,args({...nextState,revision:row.revision+2},{...nextEvent,revision:row.revision+2},2,row.revision+1,row.revision+2)),'23503');
 // Alias with mismatched format would otherwise pass its local check; FK must reject.
 await code(()=>db.query(ins,[randomUUID(),row.run_id,null,0,'b'.repeat(64),null,null,1,null,null]),'23503');
 await code(()=>db.query("UPDATE public.mvp_checklist_c1_runs SET format_version=1 WHERE id=$1",[row.run_id]),'55000');
 await code(()=>db.query('DELETE FROM public.mvp_checklist_c1_revisions WHERE run_id=$1',[row.run_id]),'55000');
 await code(()=>db.query('TRUNCATE public.mvp_checklist_c1_revisions,public.mvp_checklist_c1_runs'),'55000');
 await code(()=>db.query('DELETE FROM public.mvp_estimate_versions WHERE estimate_id=$1 AND revision=3',[identity(pilots[0]).estimateId]),'23503');
 assert.equal(await rows(),count);assert.deepEqual(await oldRows(db),old);assert.equal(schemaDigest(),installedSchema);
 assert.equal(schemaFor(target,true),oldSchema);assert.deepEqual(await acl(db),oldAcl);assert.equal(oldAcl.some(a=>Number(a.grantee)===0),false);
 log('C1D_D02_D04_D05_CONSTRAINTS_HISTORY_PASS',{events:events.length,rows:count,stats,historyDigest:c1Digest(events)});
 // Genuine server and database container restart, new connection pool (not cached model/session).
 const mixedFinger=await allFingerprint(db);await stop();await db.end();
 execFileSync('docker',['restart',container],{timeout:60000});
 db=new Pool({connectionString:connection,ssl:false,max:6});
 for(let n=0;;n++){try{await assertC1BTarget(db,target);break;}catch(e){if(n>=60)throw e;await sleep(250);}}
 assert.equal((await db.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0].id,system);
 await start(true);
 assert.deepEqual((await read(main)).result,bounded);assert.deepEqual(await read(main,0),mainHistory);
 for(const {q,reply} of samples)assert.deepEqual(await send(q),reply);
 assert.deepEqual(await historyAll(main,bounded),events);assert.equal(await allFingerprint(db),mixedFinger);
 await restartBrowser({origin,password:pw},1005,true);await stop();
 log('C1D_D06_DB_AND_SERVER_RESTART_PASS',{latest:bounded.revision,fingerprint:mixedFinger});
 const mixedBackup=dump(target);log('C1D_MIXED_BACKUP',{bytes:mixedBackup.length,sha:sha(mixedBackup)});
 const recovered=await restore('vbos_checklist_c1b_populated_restore',mixedBackup);
 assert.equal(schemaFor('vbos_checklist_c1b_populated_restore'),installedSchema);
 assert.equal(await allFingerprint(recovered),mixedFinger);assert.deepEqual(await oldRows(recovered),old);
 assert.deepEqual(await acl(recovered),oldAcl);assert.equal(await legacyFingerprint(recovered,v1Initial.runId),v1Finger);
 const restoredStore=createC1BStore({pool:recovered,actor,format:2});
 assert.deepEqual(await restoredStore.read(bounded.runId),bounded);assert.deepEqual(await restoredStore.read(bounded.runId,0),mainHistory.result);
 assert.deepEqual(await restoredStore.read(v1Initial.runId),v1Latest);assert.deepEqual(await restoredStore.command(v1FirstCmd),v1First);
 for(const {q,reply} of samples)assert.deepEqual(await restoredStore.command(q.body),reply.result);
 const restoredEvents=[];let page=await restoredStore.read(bounded.runId);
 for(;;){restoredEvents.unshift(...page.run.history);if(!page.historyBefore)break;page=await restoredStore.read(bounded.runId,bounded.revision,page.historyBefore);}
 assert.deepEqual(restoredEvents,events);assert.equal(await allFingerprint(recovered),mixedFinger);
 await code(()=>recovered.query('DELETE FROM public.mvp_checklist_c1_revisions WHERE run_id=$1',[row.run_id]),'55000');
 await code(()=>recovered.query('DELETE FROM public.mvp_estimate_versions WHERE estimate_id=$1 AND revision=3',[identity(pilots[0]).estimateId]),'23503');
 // Only restored disposable copy: append wrong digest as NEW row, no trigger disable/old data update.
 const corrupt=args();corrupt[9]='0'.repeat(64);await recovered.query(ins,corrupt);
 await code(()=>restoredStore.read(bounded.runId),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 await code(()=>restoredStore.command(cmd(main,bounded,front(bounded)).body),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 assert.deepEqual(await restoredStore.read(bounded.runId,bounded.revision),bounded);
 assert.equal(await allFingerprint(db),mixedFinger);assert.equal(schemaDigest(),installedSchema);assert.deepEqual(await oldRows(db),old);
 log('C1D_D08_REAL_MIXED_RESTORE_PASS',{schema:installedSchema,rows:mixedFinger,history:c1Digest(restoredEvents),v1Finger,acl:oldAcl,corruptRejected:true});
 log('C1D_ALL_PASS',{D01:'PASS',D02:'PASS',D03:'PASS',D04:'PASS',D05:'PASS',D06:'PASS',D07:'PASS',D08:'PASS',D09:'PASS',latest:bounded.revision,events:events.length,rows:await rows(),history:c1Digest(events),old:old.digest});
}finally{await stop();for(const restore of restorations)await restore.end();if(!db.ended)await db.end();}
