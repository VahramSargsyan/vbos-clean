import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {writeFileSync,unlinkSync} from 'node:fs';
import {Pool} from 'pg';
import {seedBaseline,oldRows,raw} from './fixtures/c1c-seed.mjs';
import {pilots,identity,spec,testLogin} from './fixtures/c1c-fixture.mjs';
import {canonicalPilot,canonicalSpec,seedC1E} from './fixtures/c1e-fixture.mjs';
import {C1E_TEST_TEXT} from '../checklist-c1e-source.mjs';
import {assertC1BUrl,assertC1BTarget,createC1BStore,c1Digest} from '../checklist-c1-persistence.mjs';
import {C1E_TEMPLATE,C1E_CONDITIONS,taskState} from '../checklist-c1-model.mjs';
import {withBrowser} from './fixtures/c1c-browser.mjs';

const connection=process.env.C1B_TEST_DATABASE_URL,target=assertC1BUrl(connection);
assert.equal(target,'vbos_checklist_c1b_ci');
const c=process.env.C1B_PG_CONTAINER;assert.match(c||'',/^[a-f0-9]{12,64}$/);
const docker=(args,input)=>execFileSync('docker',['exec',...(input===undefined?[]:['-i']),c,...args],{input,timeout:90000,maxBuffer:64*1024*1024});
const db=new Pool({connectionString:connection,ssl:false});
const actor='TEST-'+testLogin,order=canonicalPilot.order.id,path='/api/checklist-c1/orders/'+order;
const origin='http://127.0.0.1:34361',pw=randomBytes(24).toString('hex'),claim=randomBytes(24).toString('hex'),secret=randomBytes(48).toString('hex');
let server,cookie='',restored;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function start(system,checklist=true){
 let output='';
 server=spawn(process.execPath,['server.mjs'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:connection,
 COOKIE_KEY:secret,CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34361',ALLOWED_ORIGIN:origin,...(checklist?{CHECKLIST_C1C_TEST:'1',C1C_PG_SYSTEM_ID:system}:{})},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',d=>{output+=d;process.stdout.write(d);});server.stderr.on('data',d=>{output+=d;process.stderr.write(d);});
 for(let i=0;i<160;i++){if(server.exitCode!==null)throw Error(output);try{if((await fetch(origin+'/health')).ok){if(checklist)assert.match(output,/C1C_SERVER_GUARD_PASS/);else assert.doesNotMatch(output,/C1C_SERVER_GUARD_PASS/);return;}}catch(e){if(e.name==='AssertionError')throw e;}await sleep(100);}
 throw Error('SERVER_START_TIMEOUT '+output.slice(-1500));
}
async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){const end=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await end;}server=null;}
async function req(p,body,status=200,session=cookie){
 const r=await fetch(origin+p,{method:body===undefined?'GET':'POST',headers:{...(session?{Cookie:session}:{}),...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const j=await r.json();assert.equal(r.status,status,JSON.stringify(j).slice(0,700));return {body:j,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const all=async p=>c1Digest({h:(await p.query('SELECT to_jsonb(t) row FROM public.mvp_checklist_c1_runs t ORDER BY id')).rows,r:(await p.query('SELECT to_jsonb(t) row FROM public.mvp_checklist_c1_revisions t ORDER BY request_key')).rows});
const genKey=randomUUID(),generate=(status=200,key=genKey)=>req(path+'/generate',{key},status);
let run;
const push=async(event,status=200)=>{const q={key:randomUUID(),runId:run.runId,event:{expectedRevision:run.revision,reason:'TEST C1-E confirmed evidence',...event}};const result=(await req(path+'/command',q,status)).body;if(status===200)run=result.result;return {result,q};};
const task=(point,code)=>run.run.tasks.find(t=>t.pointId===point&&(t.code===code||t.kind==='WORK'&&t.stage===code));
const front=(point,condition,extra={},state='READY')=>push({type:'front',frontId:point+'/rough',condition,state,...extra});
try{
 await assertC1BTarget(db,target,{seeded:false,empty:true});
 const system=(await db.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0].id;
 assert.equal(system,docker(['psql','-U','postgres','-d',target,'-Atqc','SELECT system_identifier::text FROM pg_control_system()']).toString().trim());
 await seedBaseline(db,target);await db.query(raw('migrations/checklist_c1_b_persistence_CANDIDATE_TEST_ONLY.sql'));
 await db.query(raw('migrations/checklist_c1_d_history_CANDIDATE_TEST_ONLY.sql'));
 await seedC1E(db);
 // Exact prior C1-D store generates both historical formats; new code reads and replays byte-for-byte.
 const priorFile='.c1e-prior-'+randomUUID()+'.mjs';
 writeFileSync(priorFile,execFileSync('git',['show','267d5ccf6caf1bb2e078d4694a2a901be3b417d5:checklist-c1-persistence.mjs']));
 const prior=(await import('../'+priorFile)).createC1BStore;
 unlinkSync(priorFile);
 const legacy=[];
 for(const [format,pilot] of [[1,pilots[3]],[2,pilots[0]]]){
  const s=prior({pool:db,actor,format}),key=randomUUID(),i=await s.generate({key,identity:identity(pilot),spec:spec(pilot)});
  const q={key:randomUUID(),runId:i.runId,event:{type:'front',expectedRevision:0,reason:'TEST historical',frontId:'WASH-01/rough',condition:'materials',state:'READY'}};
  const result=await s.command(q);legacy.push({q,result});
  const newStore=createC1BStore({pool:db,actor,format:2});assert.deepEqual(await newStore.read(i.runId),result);assert.deepEqual(await newStore.command(q),result);
 }
 await start(system);
 await req('/api/setup',{login:testLogin,password:pw,claimCode:claim},201,'');
 cookie=(await req('/api/login',{login:testLogin,password:pw},200,'')).cookie;assert.ok(cookie);
 const fingerprint=await oldRows(db);
 const before=await all(db);
 // Stale/missing authority, wrong source content, archived service, and missing bridge all reject before insert.
 const invalidate=async(sql,args,restore,restoreArgs=[])=>{
  await db.query(sql,args);await generate(409,randomUUID());assert.equal(await all(db),before);await db.query(restore,restoreArgs);
 };
 await invalidate("UPDATE public.mvp_knowledge_items SET full_text='wrong' WHERE knowledge_id=$1",[C1E_TEMPLATE.sop.knowledgeId],"UPDATE public.mvp_knowledge_items SET full_text=$2 WHERE knowledge_id=$1",[C1E_TEMPLATE.sop.knowledgeId,C1E_TEST_TEXT]);
 await invalidate("UPDATE public.mvp_masters_services_authority SET phase='LEGACY' WHERE id=1",[],"UPDATE public.mvp_masters_services_authority SET phase='CLEAN' WHERE id=1");
 await invalidate("UPDATE public.mvp_services_catalog SET revision=2 WHERE service_id='SRV-2026-0075'",[],"UPDATE public.mvp_services_catalog SET revision=1 WHERE service_id='SRV-2026-0075'");
 await invalidate("UPDATE public.mvp_knowledge_items SET status='archived' WHERE knowledge_id=$1",[C1E_TEMPLATE.sop.knowledgeId],"UPDATE public.mvp_knowledge_items SET status='active' WHERE knowledge_id=$1",[C1E_TEMPLATE.sop.knowledgeId]);
 await invalidate("UPDATE public.mvp_estimator_service_bridges SET status='archived' WHERE card_key='KIT' AND action_type='WATER'",[],"UPDATE public.mvp_estimator_service_bridges SET status='active' WHERE card_key='KIT' AND action_type='WATER'");
 // Negative explicit mapping directly against same server-side store.
 const wrong=canonicalSpec();wrong.mapping[0].pointIds=['WASH-02'];
 await assert.rejects(createC1BStore({pool:db,actor,format:2}).generate({key:randomUUID(),identity:identity(canonicalPilot),spec:wrong}),/C1E_MAPPING_UNVERIFIED/);
 assert.equal(await all(db),before);
 const initial=(await generate()).body.result;run=initial;
 assert.deepEqual(initial.run.template,C1E_TEMPLATE);
 assert.equal(initial.run.tasks.filter(t=>t.kind==='WORK').length,6);
 assert.equal(initial.run.tasks.filter(t=>t.kind==='WORK').reduce((n,t)=>n+t.quantity,0),8);
 assert.equal(task('WASH-01','finish').serviceId,'SRV-2026-0075');assert.equal(task('WASH-02','finish').serviceId,'SRV-2026-0008');
 assert.equal(task('WASH-01','water').quantity,2);assert.equal(task('WASH-02','sewer').quantity,1);
 assert.equal(new Set(initial.run.tasks.map(t=>t.id)).size,initial.run.tasks.length);assert.equal(initial.run.omitted.length,0);
 assert.deepEqual((await generate()).body.result,initial);assert.deepEqual((await generate(200,randomUUID())).body.result,initial);
 // First source block remains independent of the other point.
 await push({type:'front',frontId:'WASH-02/rough',condition:'onsite',state:'READY'},409);
 const scope={scale:'MEDIUM',section:'TEST bathroom front',expectedDuration:'2 full days',sufficient:true,fullDays:2};
 await push({type:'front',frontId:'WASH-02/rough',condition:'scope',state:'READY',scope:{...scope,fullDays:1}},409);
 await front('WASH-02','scope',{scope});
 for(const key of ['agreement','access','place','materials','tools','conflicts','utilities','responsible'])await front('WASH-02',key);
 await front('WASH-02','evidence',{evidenceRef:'synthetic:written-and-current',written:true,currentArea:true});
 await front('WASH-02','schedule',{startDate:new Date().toISOString().slice(0,10)});
 await front('WASH-02','departure');await front('WASH-02','onsite');
 for(const code of ['agreement','bindings','route','sewer','sewerQC','sewerTest','water','waterQC','waterTest','evidence']){
  const t=task('WASH-02',code);await push({type:'complete',taskId:t.id,...(code==='evidence'?{evidenceRef:'synthetic:before-cover'}:{})});
 }
 assert.equal(taskState(run.run,task('WASH-01','sewer').id).state,'BLOCKED');
 const unaffected=run.run.tasks.filter(t=>t.pointId==='WASH-02');
 const oldRev=run.revision;
 await push({type:'revisePoint',pointId:'WASH-01',parameter:{value:620,unit:'мм',basis:'TEST local change'}});
 assert.deepEqual(run.run.tasks.filter(t=>t.pointId==='WASH-02'),unaffected);
 assert.equal(run.run.points['WASH-02'].parameter.value,570);
 assert.equal((await req(path+'?revision='+oldRev)).body.result.run.points['WASH-01'].parameter.value,570);
 // Completed affected facts are kept on local recheck; other front is unchanged.
 const beforeR=run.run.tasks.filter(t=>t.pointId==='WASH-01');
 const done=task('WASH-02','water');
 await push({type:'revisePoint',pointId:'WASH-02',parameter:{value:620,unit:'мм',basis:'TEST affected change'}});
 assert.deepEqual(run.run.tasks.filter(t=>t.pointId==='WASH-01'),beforeR);assert.equal(task('WASH-02','water').status,'RECHECK_REQUIRED');assert.deepEqual(task('WASH-02','water').fact,done.fact);
 assert.ok(Object.values(run.run.fronts['WASH-02/rough'].conditions).every(x=>x.state==='UNKNOWN'));
 // Current source drift must block new generation, but not mutate historical snapshots or original receipt.
 await db.query("UPDATE public.mvp_services_catalog SET revision=2 WHERE service_id='SRV-2026-0075'");
 await generate(409,randomUUID());assert.deepEqual((await generate()).body.result,initial);
 assert.deepEqual((await req(path)).body.result,run);
 await db.query("UPDATE public.mvp_services_catalog SET revision=1 WHERE service_id='SRV-2026-0075'");
 assert.deepEqual(await oldRows(db),fingerprint);
 for(const l of legacy){const s=createC1BStore({pool:db,actor,format:2});assert.deepEqual(await s.command(l.q),l.result);}
 await withBrowser({origin,password:pw,flow:async b=>{
  await b.login();await b.openOrder(order);await b.ready();await b.until('document.querySelector(".c1-panel").innerText.includes("KNW-2026-0009")');
  await b.until('!!document.querySelector("[data-condition=onsite]")');await b.layout(375);
  const selector='[data-front="WASH-01/rough"] [data-condition="scope"]';
  await b.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)});r.querySelector('[data-scope-section]').value='TEST kitchen';r.querySelector('[data-scope-duration]').value='one day';r.querySelector('[data-scope-scale]').value='SMALL';r.querySelector('[data-scope-enough]').checked=true;})()`);
  await b.act(selector+' [data-c1-action="front"][data-id="WASH-01/rough|scope|READY"]');
  await b.until('document.querySelector('+JSON.stringify(selector+' .c1-state')+')?.dataset.state==="READY"');
  await b.shot('c1e-canonical',selector);
 }});
 run=(await req(path)).body.result;
 assert.equal(run.run.fronts['WASH-01/rough'].conditions.scope.scope.section,'TEST kitchen');
 assert.equal(run.run.fronts['WASH-01/rough'].conditions.scope.scope.expectedDuration,'one day');
 assert.equal(run.run.fronts['WASH-02/rough'].conditions.scope.state,'UNKNOWN');
 await stop();await start(system);assert.deepEqual((await req(path)).body.result,run);await stop();
 // Working-mode simulation: C1 TEST writer disabled, but signed-owner memory preview works.
 await start(system,false);
 const protectedBefore=await oldRows(db),checklistBefore=await all(db);
 await req(path,undefined,404);
 const anon=await fetch(origin+'/checklist-c1-preview');assert.equal(anon.status,401);
 const anonymousScript=await fetch(origin+'/checklist-c1-preview.mjs');assert.equal(anonymousScript.status,401);
 const authorized=await fetch(origin+'/checklist-c1-preview',{headers:{Cookie:cookie}});
 assert.equal(authorized.status,200);assert.match(authorized.headers.get('content-security-policy'),/connect-src 'none'; form-action 'none'/);
 assert.equal((await fetch(origin+'/checklist-c1-preview',{method:'POST',headers:{Cookie:cookie}})).status,405);
 await withBrowser({origin,password:pw,flow:async b=>{
  await b.login();
  await b.cdp('Page.navigate',{url:origin+'/checklist-c1-preview'});
  await b.until('!!document.querySelector("[data-checklist-preview] [data-c1-empty]")');
  await b.click('[data-c1-action="generate"]');await b.waitRev(0);
  await b.until('document.querySelector(".c1-panel").innerText.includes("Демонстрация в памяти браузера")');
  await b.layout(375);
  await b.act('[data-c1-action="revise"][data-id="WASH-01"]');
  await b.until('document.querySelector("[data-c1-message]").innerText.includes("в демонстрации")');
  await b.shot('c1-release-preview');
  await b.cdp('Page.reload');await b.until('!!document.querySelector("[data-checklist-preview] [data-c1-empty]")');
 }});
 assert.deepEqual(await oldRows(db),protectedBefore);assert.equal(await all(db),checklistBefore);
 console.log('C1_RELEASE_MEMORY_PREVIEW_PASS AUTH=PASS NETWORK_CSP=PASS DB_UNCHANGED=PASS CHROMIUM=375 RESET=PASS');
 await stop();
 const digest=await all(db),backup=docker(['pg_dump','-U','postgres','-Fc','-d',target]);
 const name='vbos_checklist_c1b_populated_restore';docker(['createdb','-U','postgres',name]);
 const url=new URL(connection);url.pathname='/'+name;restored=new Pool({connectionString:url.toString(),ssl:false});
 await assertC1BTarget(restored,name,{seeded:false,empty:true});docker(['pg_restore','-U','postgres','--exit-on-error','--single-transaction','-d',name],backup);
 assert.equal(await all(restored),digest);assert.deepEqual(await oldRows(restored),fingerprint);
 assert.deepEqual(await createC1BStore({pool:restored,actor,format:2}).read(run.runId),run);
 console.log('C1E_E02_E06_PASS',JSON.stringify({work:6,quantity:8,revision:run.revision,history:run.historyTotal,oldFormats:2,sopFixture:'SURROGATE_PRIVATE_TEXT_NOT_EXPORTED',protectedRows:fingerprint.digest,restore:digest}));
}finally{await stop();await restored?.end();await db.end();}
