// Run only on a new isolated C1B PG17 cluster. Reuse both qualified tables.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {Pool} from 'pg';
import {assertC1BUrl,assertC1BTarget,createC1BStore,c1Digest} from '../checklist-c1-persistence.mjs';
import {seedBaseline,oldRows,raw} from './fixtures/c1c-seed.mjs';
import {id,pilots,identity as pilotIdentity,spec as pilotSpec} from './fixtures/c1c-fixture.mjs';
import {executionFixture,E,O,L} from './fixtures/c1-estimate-execution-fixture.mjs';
import {planTaskState} from '../checklist-c1-estimate-execution.mjs';
const connection=process.env.C1B_TEST_DATABASE_URL,target=assertC1BUrl(connection);
assert.equal(target,'vbos_checklist_c1b_ci');
let pool=new Pool({connectionString:connection,ssl:false,max:4});
const actor='TEST-owner',identity={orderId:O,estimateId:E,acceptedRevision:2};
const seed=executionFixture();
try{
 await seedBaseline(pool,target);
 await pool.query(raw('migrations/checklist_c1_b_persistence_CANDIDATE_TEST_ONLY.sql'));
 await pool.query(raw('migrations/checklist_c1_d_history_CANDIDATE_TEST_ONLY.sql'));
 await pool.query("INSERT INTO public.mvp_leads(id,request_key,title,status) VALUES($1,$2,'TEST execution lead','won')",[L,randomUUID()]);
 await pool.query("INSERT INTO public.mvp_orders(id,request_key,object_id,lead_id,title,status) VALUES($1,$2,$3,$4,'TEST execution order','open')",[O,randomUUID(),id(4),L]);
 await pool.query("INSERT INTO public.mvp_estimates(id,source_lead_id,request_key,status,title,revision,accepted_at,accepted_revision,accepted_total_amd,work_order_id,calculation_batches) VALUES($1,$2,$3,'accepted','TEST estimate',2,now(),2,'16000',$4,$5::jsonb)",[E,L,randomUUID(),O,JSON.stringify(seed.calculationBatches)]);
 await pool.query("INSERT INTO public.mvp_estimate_versions(estimate_id,revision,snapshot) VALUES($1,2,$2::jsonb)",[E,JSON.stringify({sourceLeadId:L,lines:seed.lines,calculationBatches:seed.calculationBatches})]);
 for(const l of seed.lines)await pool.query("INSERT INTO public.mvp_estimate_lines(estimate_id,line_key,estimate_revision,position,kind,description,quantity,unit,unit_price_amd,price_source,calculation_context,service_id,action_code,service_snapshot) VALUES($1,$2,2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb)",[E,l.lineKey,l.position,l.kind,l.description,l.quantity,l.unit,l.unitPriceAMD,l.priceSource,JSON.stringify(l.calculation),l.serviceId,l.actionCode,l.serviceSnapshot]);
 const old=await oldRows(pool);
 let store=createC1BStore({pool,actor,format:2});
 const oldStore=createC1BStore({pool,actor,format:1});
 const oldRun=await oldStore.generate({key:randomUUID(),identity:pilotIdentity(pilots[0]),spec:pilotSpec(pilots[0])});
 const oldFact=await oldStore.command({key:randomUUID(),runId:oldRun.runId,event:{type:'front',frontId:'WASH-01/rough',condition:'materials',state:'READY',expectedRevision:0,reason:'TEST original pilot'}});
 assert.equal(oldFact.revision,1);
 assert.deepEqual(await store.read(oldRun.runId),oldFact);

 const key=randomUUID(),initial=await store.generateEstimatePlan({key,identity}),rid=initial.runId;
 assert.equal(initial.revision,0);assert.equal(Object.keys(initial.run.approvals).length,2);
 assert.deepEqual(await store.generateEstimatePlan({key,identity}),initial);
 assert.deepEqual(await store.generateEstimatePlan({key:randomUUID(),identity}),initial);
 await assert.rejects(()=>store.generateEstimatePlan({key:randomUUID(),identity:{...identity,orderId:randomUUID()}}),/C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED/);
 let r=initial;
 const command=async(event)=>{r=await store.command({key:randomUUID(),runId:rid,event:{...event,expectedRevision:r.revision,reason:'TEST confirmed'}});return r;};
 const ids=Object.keys(r.run.approvals),work=r.run.tasks.find(t=>t.kind==='WORK'&&t.stage==='water');
 await assert.rejects(()=>command({type:'complete',taskId:work.id}),/TASK_NOT_READY/);
 await command({type:'revisePoint',pointId:ids[0],agreement:{mode:'SOP'}});
 await command({type:'revisePoint',pointId:ids[1],agreement:{mode:'CUSTOM',side:'right',offsetCm:20,waterHeightCm:65,sewerHeightCm:45}});
 const front='area-0/rough';
 for(const condition of ['scope','agreement','access','place','materials','tools','conflicts','utilities','responsible','evidence','schedule','departure','onsite']){
  const today=(await pool.query('SELECT current_date::text AS current_day')).rows[0].current_day;
  const extra=condition==='scope'?{scope:{scale:'SMALL',section:'Ванная',expectedDuration:'2 hours',sufficient:true}}:condition==='evidence'?{evidenceRef:'synthetic:photo',written:true,currentArea:true}:condition==='schedule'?{startDate:today}:{};
  await command({type:'front',frontId:front,condition,state:'READY',...extra});
 }
 const doneKey=randomUUID(),doneEvent={type:'complete',taskId:work.id,expectedRevision:r.revision,reason:'TEST complete'};
 const done=await store.command({key:doneKey,runId:rid,event:doneEvent});
 assert.equal(planTaskState(done.run,work.id).state,'DONE');assert.deepEqual(await store.command({key:doneKey,runId:rid,event:doneEvent}),done);
 await assert.rejects(()=>store.command({key:randomUUID(),runId:rid,event:doneEvent}),/STALE_RUN_REVISION/);
 const digest=c1Digest(done);
 await pool.end();pool=new Pool({connectionString:connection,ssl:false,max:4});store=createC1BStore({pool,actor,format:2});
 assert.equal(c1Digest(await store.read(rid)),digest);
 assert.equal((await pool.query('SELECT count(*)::int n FROM public.mvp_checklist_c1_runs WHERE order_id=$1',[O])).rows[0].n,1);
 assert.deepEqual(await oldRows(pool),old);
 console.log('C1_ESTIMATE_PLAN_PG_GENERATE_APPROVE_DONE_PERSIST_REOPEN_NO_DUPLICATES_NO_BUSINESS_MUTATIONS_PASS');
 // Same guarded TEST HTTP surface and 375px order card. No live server.
 const system=(await pool.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0].id;
 const origin='http://127.0.0.1:34373',login='c1c-test-owner',password=randomBytes(22).toString('hex'),claim=randomBytes(20).toString('hex');
 let output='';
 const server=spawn(process.execPath,['server.mjs'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:connection,
 COOKIE_KEY:randomBytes(48).toString('hex'),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34373',ALLOWED_ORIGIN:origin,CHECKLIST_C1C_TEST:'1',C1C_PG_SYSTEM_ID:system},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',d=>output+=d);server.stderr.on('data',d=>output+=d);
 try{
  for(let i=0;i<160;i++){try{if((await fetch(origin+'/health')).ok)break;}catch{}if(server.exitCode!==null)throw Error(output);await new Promise(r=>setTimeout(r,100));}
  assert.match(output,/C1C_SERVER_GUARD_PASS/);
  const setup=await fetch(origin+'/api/setup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({login,password,claimCode:claim})});
  assert.equal(setup.status,201,await setup.text());
  const authFingerprint=await oldRows(pool);
  const path='/api/checklist-c1/estimate-orders/'+O;
  assert.equal((await fetch(origin+path)).status,401);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const ctx=await browser.newContext({viewport:{width:375,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  try{
   const auth=await ctx.request.post(origin+'/api/login',{headers:{Origin:origin},data:{login,password}});assert.equal(auth.status(),200);
   const p=await ctx.newPage();p.setDefaultTimeout(10000);await p.goto(origin);await p.click('#menuToggle');await p.click('[data-tab="orders"]');
   await p.locator('[data-record-id="'+O+'"]').click();await p.locator('[data-execution-panel]').waitFor();
   await p.getByText('Работы: 1 / 3',{exact:false}).waitFor();
   assert.equal(await p.locator('[data-execution-agreement]').count(),2);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   const agreement=p.locator('[data-execution-agreement="'+ids[1]+'"]');
   await p.locator('[data-execution-open="agreements:area-0"] summary').first().click();
   await p.locator('[data-execution-open="agreement:'+ids[1]+'"] summary').click();
   const sop=agreement.locator('[name="sop"]');await sop.check();
   const mutation=p.waitForResponse(r=>r.url().endsWith(path+'/command'));await agreement.locator('button[type=submit]').click();const response=await mutation;assert.equal(response.status(),200,await response.text());
   await p.locator('[data-execution-task="'+work.id+'"][data-execution-status="BLOCKED"]').waitFor();
   await p.reload();await p.click('#menuToggle');await p.click('[data-tab="orders"]');await p.locator('[data-record-id="'+O+'"]').click();await p.getByText('Работы: 0 / 3',{exact:false}).waitFor();
   assert.equal((await ctx.request.post(origin+path+'/generate',{headers:{Origin:'https://wrong.invalid'},data:{key:randomUUID()}})).status(),403);
   assert.equal((await ctx.request.get(origin+'/api/checklist-c1/estimate-orders/'+randomUUID())).status(),409);
   const reloaded=await store.read(rid);assert.equal(reloaded.run.tasks.find(t=>t.id===work.id).status,'RECHECK_REQUIRED');
   assert.deepEqual(await oldRows(pool),authFingerprint);
   console.log('C1_ESTIMATE_ORDER_MOBILE_TEST_HTTP_AGREEMENT_RECHECK_REOPEN_PASS');
  }finally{await ctx.close();await browser.close();}
 }finally{if(server.exitCode===null){const ended=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await ended;}}

}finally{await pool.end();}
