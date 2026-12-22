// One real isolated PG17 C1-B qualification. No application server or working data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {Pool} from 'pg';
import {assertC1BUrl,assertC1BTarget,createC1BStore,c1Digest,C1B_DATABASES} from '../checklist-c1-persistence.mjs';
import {projectPilot,PILOT_TEMPLATE,FRONT_CONDITIONS,taskState,frontStatus,laborUnits} from '../checklist-c1-model.mjs';
import {pilotInput,taskFor} from './fixtures/checklist-c1-pilot.mjs';
const [original,baselineRestore,populatedRestore]=C1B_DATABASES;
const connection=process.env.C1B_TEST_DATABASE_URL;
assert.equal(assertC1BUrl(connection),original);
const container=process.env.C1B_PG_CONTAINER;
assert.match(container||'',/^[a-f0-9]{12,64}$/,'exact disposable CI service container ID required');
const raw=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const ddl=raw('migrations/checklist_c1_b_persistence_CANDIDATE_TEST_ONLY.sql');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const pools=[];
const poolFor=(db,max=4)=>{
 assert.ok(C1B_DATABASES.includes(db));
 const u=new URL(connection);u.pathname='/'+db;assert.equal(assertC1BUrl(u.toString()),db);
 const p=new Pool({connectionString:u.toString(),ssl:false,max});pools.push(p);return p;
};
const db=poolFor(original),raceA=poolFor(original,1),raceB=poolFor(original,1);
const actor='TEST-мастер',store=createC1BStore({pool:db,actor});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const until=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const gate=()=>{let release;return {wait:new Promise(r=>release=r),release};};
const docker=(args,input)=>execFileSync('docker',['exec',...(input!==undefined?['-i']:[]),container,...args],
 {input,maxBuffer:64*1024*1024,timeout:90000,stdio:['pipe','pipe','pipe']});
async function withTx(pool,fn,{fail=false}={}){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');await client.query("SET LOCAL lock_timeout='8s'; SET LOCAL statement_timeout='15s'");
  const data=await fn(client);
  if(fail)throw Error('TEST_INTENTIONAL_TRANSACTION_FAILURE');
  await client.query('COMMIT');return data;
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
 finally{client.release();}
}
const expectCode=async(fn,code)=>assert.rejects(fn,e=>e.code===code||e.message===code,
 'expected '+code);
const log=(marker,data={})=>console.log(marker,JSON.stringify(data));
const count=async(pool,where='',args=[])=>Number((await pool.query('SELECT count(*) n FROM public.mvp_checklist_c1_revisions '+where,args)).rows[0].n);
const nRuns=async pool=>Number((await pool.query('SELECT count(*) n FROM public.mvp_checklist_c1_runs')).rows[0].n);
const latest=(r,p,c)=>taskFor(r.run,p,c);
const status=(r,p,c)=>taskState(r.run,latest(r,p,c).id).state;
const ident=x=>({orderId:x.order.id,estimateId:x.estimate.id,acceptedRevision:x.estimate.acceptedRevision});
function spec(x,template=PILOT_TEMPLATE){
 return {points:x.points.map(p=>({id:p.id,room:p.room,fixture:p.fixture,
  parameter:{value:p.parameter.value,unit:p.parameter.unit,basis:p.parameter.basis}})),
  mapping:structuredClone(x.mapping),template:structuredClone(template)};
}
function variant(n,flags={}){
 const x=pilotInput(flags);
 if(n!==0){
  x.estimate.id=id(n*100+1);x.estimate.sourceLeadId=id(n*100+2);x.estimate.workOrderId=id(n*100+3);
  x.order.id=x.estimate.workOrderId;x.version.estimateId=x.estimate.id;x.version.snapshot.sourceLeadId=x.estimate.sourceLeadId;
 }
 for(const [i,l] of x.version.snapshot.lines.entries()){
  l.position=i+1;
  if(l.syntheticVariant){
   l.calculation={sourceAction:'C1B_SYNTHETIC_HVAC_STAGE_ONLY',syntheticVariant:l.syntheticVariant};
   l.unitPriceAMD='1';l.priceSource='OWNER_ENTERED';
  }
 }
 return x;
}
const main=variant(0),heating=variant(1,{heating:true}),ufh=variant(2,{ufh:true}),both=variant(3,{heating:true,ufh:true}),
 independent=variant(4),manual=variant(5),draft=variant(6),mismatched=variant(7),wrongRevision=variant(8);
const sibling={...structuredClone(independent.version.snapshot.lines[0]),lineKey:id(17),position:5,quantity:'1.000',
 description:'Синтетическая независимая ветвь канализации',serviceId:'SRV-9999-0017',
 serviceSnapshot:{serviceId:'SRV-9999-0017',actionCode:'CONNECT',defaultUnit:'point',source:'SYNTHETIC'}};
independent.version.snapshot.lines.push(sibling);
independent.mapping.push({lineKey:sibling.lineKey,serviceId:sibling.serviceId,actionCode:'CONNECT',pointIds:['WASH-01']});
manual.version.snapshot.lines.push({lineKey:id(18),position:5,kind:'WORK',description:'Синтетический ручной агрегат',
 quantity:'4.500',unit:'м',unitPriceAMD:'1',priceSource:'OWNER_ENTERED'});

async function seedBaseline(){
 await assertC1BTarget(db,original,{seeded:false,empty:true});
 await withTx(db,async c=>{
  await c.query(raw('schema.sql'));
  for(const name of ['0012_services_masterprices_REFERENCE_TEST_ONLY.sql','0016_crm05a_manual_estimate_drafts_TEST_ONLY.sql',
   '0024_crm16a_estimate_handoff_TEST_ONLY.sql','ms1_masters_services_authority_CANDIDATE_TEST_ONLY.sql'])
   await c.query(raw('migrations/'+name));
  const ms2=raw('migrations/ms2_services_catalog_CANDIDATE_TEST_ONLY.sql');
  const before=ms2.indexOf('DO $seed$'),after=ms2.indexOf('END $seed$;');
  assert.ok(before>0&&after>before,'existing catalog DDL boundary');
  // Real existing table DDL only. No fabricated V12 verified manifest/import/authority.
  await c.query(ms2.slice(0,before)+ms2.slice(after+'END $seed$;'.length));
  await c.query(raw('migrations/estimator_saved_estimate_service_link_CANDIDATE_TEST_ONLY.sql'));
  await c.query("INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES('C1B_DISPOSABLE_MARKER','CHECKLIST_C1B_SYNTHETIC_ONLY'),('SYNTHETIC_KEEP','unchanged')");
  await c.query("INSERT INTO public.mvp_clients(id,request_key,name) VALUES($1,$2,'TEST only client')",[id(90),randomUUID()]);
  await c.query("INSERT INTO public.mvp_objects(id,request_key,client_id,name) VALUES($1,$2,$3,'TEST apartment')",[id(4),randomUUID(),id(90)]);
  for(const l of [...main.version.snapshot.lines,sibling].filter(l=>l.serviceId)){
   await c.query(`INSERT INTO public.mvp_services_catalog(service_id,status,category,service_name,default_unit,action_code)
    VALUES($1,'active','TEST',$2,$3,$4)`,[l.serviceId,l.description,l.serviceSnapshot.defaultUnit,l.actionCode]);
  }
  for(const x of [main,heating,ufh,both,independent,manual,draft,mismatched,wrongRevision]){
   const isDraft=x===draft,revision=x===wrongRevision?4:3;
   await c.query("INSERT INTO public.mvp_leads(id,request_key,title,status) VALUES($1,$2,'TEST lead','won')",[x.estimate.sourceLeadId,randomUUID()]);
   await c.query("INSERT INTO public.mvp_orders(id,request_key,object_id,lead_id,title,status) VALUES($1,$2,$3,$4,'TEST order','open')",
    [x.order.id,randomUUID(),id(4),x.estimate.sourceLeadId]);
   await c.query(`INSERT INTO public.mvp_estimates(id,source_lead_id,request_key,status,title,revision,accepted_at,accepted_revision,accepted_total_amd,work_order_id)
    VALUES($1,$2,$3,$4,'TEST estimate',$5,$6,$7,$8,$9)`,[x.estimate.id,x.estimate.sourceLeadId,randomUUID(),
    isDraft?'draft':'accepted',revision,isDraft?null:'2026-12-22T10:00:00+04:00',isDraft?null:3,isDraft?null:'1000',isDraft?null:x.order.id]);
   await c.query("INSERT INTO public.mvp_estimate_versions(estimate_id,revision,snapshot) VALUES($1,3,$2::jsonb)",
    [x.estimate.id,JSON.stringify(x.version.snapshot)]);
   for(const [i,l] of x.version.snapshot.lines.entries()){
    await c.query(`INSERT INTO public.mvp_estimate_lines(estimate_id,line_key,estimate_revision,position,kind,description,quantity,unit,unit_price_amd,price_source,
     calculation_context,service_id,action_code,service_snapshot) VALUES($1,$2,3,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb)`,
     [x.estimate.id,l.lineKey,l.position,l.kind,x===mismatched&&i===0?'TEST contradictory current line':l.description,
      l.quantity,l.unit,l.unitPriceAMD,l.priceSource,l.calculation?JSON.stringify(l.calculation):null,l.serviceId??null,
      l.actionCode??null,l.serviceSnapshot?JSON.stringify(l.serviceSnapshot):null]);
   }
  }
  // Unrelated fictional old data only, before baseline capture. No actual business writer.
  await c.query("INSERT INTO public.mvp_work_logs(request_key,day_date,order_id,title,minutes,quantity,unit) VALUES($1,'2026-12-22',$2,'TEST old fact',23,1,'point')",
   [randomUUID(),main.order.id]);
 });
 await assertC1BTarget(db,original);
}
async function fingerprint(pool,{oldOnly=false}={}){
 const tableFilter=oldOnly?" AND c.relname NOT LIKE 'mvp_checklist_c1_%'":'';
 const tables=(await pool.query(`SELECT c.relname name,c.relrowsecurity rls,c.relforcerowsecurity force_rls,
 pg_get_userbyid(c.relowner) owner,
 (SELECT jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable)
 ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable)
 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a) acl
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r'${tableFilter} ORDER BY c.relname`)).rows;
 const schema=[],data=[];
 for(const t of tables){
  assert.match(t.name,/^[a-z0-9_]+$/);
  const name='public.'+t.name;
  const cols=(await pool.query(`SELECT a.attname,format_type(a.atttypid,a.atttypmod) type,a.attnotnull,a.attgenerated,
   pg_get_expr(d.adbin,d.adrelid) def FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
   WHERE a.attrelid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`,[name])).rows;
  const constraints=(await pool.query("SELECT conname,contype,condeferrable,condeferred,pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid=$1::regclass ORDER BY conname",[name])).rows;
  const indexes=(await pool.query("SELECT pg_get_indexdef(indexrelid) def FROM pg_index WHERE indrelid=$1::regclass ORDER BY pg_get_indexdef(indexrelid)",[name])).rows;
  const triggers=(await pool.query("SELECT tgname,tgenabled,pg_get_triggerdef(oid) def FROM pg_trigger WHERE tgrelid=$1::regclass AND NOT tgisinternal ORDER BY tgname",[name])).rows;
  const policies=(await pool.query("SELECT policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename=$1 ORDER BY policyname",[t.name])).rows;
  schema.push({table:t,cols,constraints,indexes,triggers,policies});
  const rows=(await pool.query('SELECT to_jsonb(t) row FROM '+name+' t ORDER BY to_jsonb(t)::text')).rows.map(r=>r.row);
  data.push({table:t.name,n:rows.length,sha:c1Digest(rows)});
 }
 const functions=(await pool.query(`SELECT p.proname,pg_get_functiondef(p.oid) def,
 pg_get_userbyid(p.proowner) owner,(SELECT jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable)
 ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable)
 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a) acl
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f'`+
  (oldOnly?" AND p.proname NOT LIKE 'mvp_checklist_c1_%'":"")+" ORDER BY p.proname,pg_get_functiondef(p.oid)")).rows;
 return {schema:c1Digest({schema,functions}),data:c1Digest(data),counts:Object.fromEntries(data.map(x=>[x.table,x.n])),
  schemaParts:Object.fromEntries([...schema.map(x=>[x.table.name,c1Digest(x)]),...functions.map(x=>['function:'+x.proname,c1Digest(x)])])};
}
async function restoreCopy(name,bytes){
 assert.ok([baselineRestore,populatedRestore].includes(name));
 // Fresh database creation only; no DROP/overwrite even on the disposable server.
 assert.equal((await db.query('SELECT count(*)::int n FROM pg_database WHERE datname=$1',[name])).rows[0].n,0);
 await db.query('CREATE DATABASE '+name);
 const p=poolFor(name);
 await assertC1BTarget(p,name,{seeded:false,empty:true});
 docker(['pg_restore','--username=postgres','--dbname='+name,'--exit-on-error','--single-transaction','--no-owner'],bytes);
 await assertC1BTarget(p,name);
 log('C1B_PG_RESTORE_PASS',{command:'pg_restore --exit-on-error --single-transaction --no-owner --dbname='+name,sha256:sha(bytes),bytes:bytes.length});
 return p;
}
function dump(name){
 assert.ok(C1B_DATABASES.includes(name));
 const bytes=docker(['pg_dump','--username=postgres','--format=custom','--dbname='+name]);
 assert.ok(bytes.length>1000);
 log('C1B_PG_DUMP_PASS',{command:'pg_dump --format=custom --dbname='+name,sha256:sha(bytes),bytes:bytes.length});
 return bytes;
}
const migrate=pool=>withTx(pool,async c=>{const target=assertC1BUrl(pool.options.connectionString);await assertC1BTarget(c,target);await c.query(ddl);});
async function expectKeyAbsent(pool,key){assert.equal(await count(pool,'WHERE request_key=$1',[key]),0);}
async function waitLock(pid){
 for(let i=0;i<60;i++){
  const r=(await db.query("SELECT wait_event_type,wait_event,state FROM pg_stat_activity WHERE pid=$1",[pid])).rows[0];
  if(r?.wait_event_type==='Lock'&&r.state==='active'){log('C1B_REAL_LOCK_WAIT',{pid,wait:r.wait_event});return;}
  await until(50);
 }
 throw Error('C1B_CONCURRENCY_NOT_OBSERVED');
}
const guarded=(p,fault)=>createC1BStore({pool:p,actor,fault});
const generate=(x,key=randomUUID(),customSpec=spec(x),s=store)=>s.generate({key,identity:ident(x),spec:customSpec});
const command=(r,event,key=randomUUID(),s=store)=>s.command({runId:r.runId,key,event:{expectedRevision:r.revision,reason:'TEST explicit confirmation',...event}});
const front=(r,point,phase,condition,state='READY',reason='TEST explicit confirmation')=>command(r,{type:'front',frontId:point+'/'+phase,condition,state,reason});
async function ready(r,point,phase,blocked=null){
 for(const condition of Object.keys(FRONT_CONDITIONS))r=await front(r,point,phase,condition,condition===blocked?'NOT_READY':'READY',
  condition===blocked?'TEST no '+condition:'TEST confirmed '+condition);
 return r;
}
const complete=(r,p,c)=>command(r,{type:'complete',taskId:latest(r,p,c).id,...(c==='evidence'?{evidenceRef:'synthetic:before-cover-'+p}:{})});
async function prepare(r,p){for(const c of ['agreement','bindings','route'])r=await complete(r,p,c);return r;}
async function rough(r,p){
 r=await ready(r,p,'rough');
 for(const c of ['agreement','bindings','route','sewer','sewerQC','sewerTest','water','waterQC','waterTest','evidence']){
  if(status(r,p,c)!=='DONE')r=await complete(r,p,c);
 }
 return r;
}
const direct=(pool,sql,args=[])=>withTx(pool,async c=>{await assertC1BTarget(c,assertC1BUrl(pool.options.connectionString));return c.query(sql,args);});
try{
 const pre=await assertC1BTarget(db,original,{seeded:false,empty:true});
 const actual=(await db.query('SELECT system_identifier::text system_id FROM pg_control_system()')).rows[0].system_id;
 const containerSystem=docker(['psql','-U','postgres','-d',original,'-Atqc','SELECT system_identifier::text FROM pg_control_system()']).toString().trim();
 assert.equal(actual,containerSystem);
 log('C1B_PG17_ISOLATION_VERIFIED',{database:pre.db,version:pre.version,initialTables:pre.tables,containerSystemMatches:true});
 await seedBaseline();
 const base=await fingerprint(db);
 log('C1B_BASELINE_FINGERPRINT',base);
 const baseDump=dump(original);
 const recoveredBaseline=await restoreCopy(baselineRestore,baseDump);
 // pg_dump may omit a default ACL that was explicitly materialized by an
 // equivalent REVOKE; verify *effective* privilege tuples, not null-vs-array
 // catalog representation. Log any actual representation difference for audit.
 const rawAcl=async p=>(await p.query("SELECT relname,relacl::text acl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' ORDER BY relname")).rows;
 const aclsA=await rawAcl(db),aclsB=await rawAcl(recoveredBaseline);
 const aclDiff=aclsA.filter((a,i)=>a.acl!==aclsB[i]?.acl).map(a=>a.relname);
 log('C1B_BASELINE_RAW_ACL_REPRESENTATION_DIFF',{tables:aclDiff});
 assert.deepEqual(await fingerprint(recoveredBaseline),base);
 log('C1B_BASELINE_RESTORE_EQUAL_PASS');
 // Real failed DDL transaction, deliberately before commit, then exact apply.
 await expectCode(()=>withTx(db,async c=>{await assertC1BTarget(c,original);await c.query(ddl);await c.query('SELECT 1/0');}),'22012');
 assert.deepEqual(await fingerprint(db),base);
 assert.equal((await db.query("SELECT to_regclass('public.mvp_checklist_c1_runs') r")).rows[0].r,null);
 log('C1B_DDL_FAILURE_ATOMIC_ROLLBACK_PASS');
 await migrate(db);const installed=await fingerprint(db);
 assert.deepEqual(await fingerprint(db,{oldOnly:true}),base);
 await expectCode(()=>migrate(db),'42P07');
 assert.deepEqual(await fingerprint(db),installed);
 await migrate(recoveredBaseline);assert.deepEqual(await fingerprint(recoveredBaseline),installed);
 log('C1B_DDL_EXACT_APPLY_REPEAT_REFUSAL_RESTORED_BASELINE_PASS',{ddlSha:sha(ddl),schema:installed.schema});
 // Wrong/unauthorized canonical sources and wrong explicit mapping: nothing written.
 for(const x of [draft,wrongRevision])await expectCode(()=>generate(x),'C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED');
 await expectCode(()=>store.generate({key:randomUUID(),identity:{...ident(main),orderId:heating.order.id},spec:spec(main)}),'C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED');
 await expectCode(()=>store.generate({key:randomUUID(),identity:{...ident(main),acceptedRevision:2},spec:spec(main)}),'C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED');
 await expectCode(()=>generate(mismatched),'C1B_CANONICAL_LINES_MISMATCH');
 const bad=spec(main);bad.mapping[0].serviceId='SRV-9999-9999';
 await expectCode(()=>generate(main,randomUUID(),bad),'EXPLICIT_SERVICE_MAPPING_REQUIRED');
 const wrongPoints=spec(main);wrongPoints.mapping[0].pointIds=['WASH-01'];
 await expectCode(()=>generate(main,randomUUID(),wrongPoints),'POINT_QUANTITY_MAPPING_REQUIRED');
 assert.equal(await nRuns(db),0);assert.equal(await count(db),0);
 assert.deepEqual(await fingerprint(db,{oldOnly:true}),base);
 log('C1B_B01_CANONICAL_SOURCE_GUARDS_PASS');
 // A true two-session race: hold winner after header insert, observe lock wait.
 const pidA=(await raceA.query('SELECT pg_backend_pid() pid')).rows[0].pid,pidB=(await raceB.query('SELECT pg_backend_pid() pid')).rows[0].pid;
 assert.notEqual(pidA,pidB);
 const acquired=gate(),release=gate(),key0=randomUUID(),aliasKey=randomUUID();
 const first=generate(main,key0,spec(main),guarded(raceA,async phase=>{if(phase==='after-header'){acquired.release();await release.wait;}}));
 await Promise.race([acquired.wait,first.then(()=>{throw Error('C1B_HEADER_GATE_NOT_REACHED');})]);
 const second=generate(main,aliasKey,spec(main),guarded(raceB,async()=>{}));
 try{await waitLock(pidB);assert.equal(await nRuns(db),0);}finally{release.release();}
 const [genesis,alias]=await Promise.all([first,second]);
 assert.deepEqual(alias,genesis);assert.equal(genesis.revision,0);assert.equal(await nRuns(db),1);
 assert.equal(await count(db,'WHERE run_id=$1 AND revision=0',[genesis.runId]),1);
 assert.equal(await count(db,'WHERE run_id=$1 AND revision IS NULL',[genesis.runId]),1);
 assert.deepEqual(await generate(main,key0),genesis);
 const expected=projectPilot(pilotInput()).tasks.filter(t=>t.kind==='WORK').map(t=>t.id);
 assert.deepEqual(genesis.run.tasks.filter(t=>t.kind==='WORK').map(t=>t.id),expected);
 assert.equal(new Set(expected).size,6);assert.deepEqual(Object.keys(genesis.run.points).sort(),['WASH-01','WASH-02']);
 const persisted=JSON.stringify(genesis.run.source);for(const forbidden of ['unitPriceAMD','priceSource','acceptedTotalAMD','TEST estimate','TEST only client','calculationBatches'])assert.ok(!persisted.includes(forbidden));
 const aliasChanged=spec(main);aliasChanged.points[0].room='TEST altered room';
 await expectCode(()=>generate(main,aliasKey,aliasChanged),'C1B_REQUEST_KEY_CONFLICT');
 await expectCode(()=>generate(main,randomUUID(),aliasChanged),'C1B_GENERATION_CONTEXT_CONFLICT');
 await expectCode(()=>generate(heating,key0),'C1B_REQUEST_KEY_CONFLICT');
 log('C1B_B02_CONCURRENT_GENERATION_PASS',{pidA,pidB,runId:genesis.runId,workIds:expected,alias:true});
 // Interrupted header insert leaves no orphan/header/key; safe retry.
 const failKey=randomUUID();
 await expectCode(()=>generate(heating,failKey,spec(heating),guarded(db,async phase=>{if(phase==='after-header')throw Error('TEST_HEADER_INTERRUPTION');})),'TEST_HEADER_INTERRUPTION');
 assert.equal(await nRuns(db),1);await expectKeyAbsent(db,failKey);
 const heat=await generate(heating,failKey);
 const floor=await generate(ufh);
 const v2=structuredClone(PILOT_TEMPLATE);v2.version=2;v2.sop.version='C1-B synthetic fixture v2';v2.checks.route='Допустимость трассы v2 TEST';
 const combined=await generate(both,randomUUID(),spec(both,v2));
 for(const [r,h,f] of [[genesis,false,false],[heat,true,false],[floor,false,true],[combined,true,true]]){
  assert.equal(r.run.stages.some(s=>s.id==='heating'),h);assert.equal(r.run.stages.some(s=>s.id==='ufh'),f);
  assert.equal(laborUnits(r.run).planned,6);assert.ok(!r.run.tasks.some(t=>['heating','ufh'].includes(t.stage)));
 }
 const man=await generate(manual);assert.equal(man.run.omitted.length,1);assert.equal(laborUnits(man.run).planned,6);
 assert.deepEqual(await store.read(genesis.runId,0),genesis);
 log('C1B_B02_CONDITIONAL_STAGES_UNMAPPED_MATERIAL_AND_V2_TEMPLATE_PASS');
 // Same-key competing commands on same expected revision, real lock wait.
 const event0={type:'front',frontId:'WASH-01/rough',condition:'access',state:'READY',expectedRevision:0,reason:'TEST access'};
 const cmdKey=randomUUID(),held=gate(),unhold=gate();
 const a=guarded(raceA,async phase=>{if(phase==='after-receipt'){held.release();await unhold.wait;}});
 const b=guarded(raceB,async()=>{});
 const promiseA=a.command({key:cmdKey,runId:genesis.runId,event:event0});await Promise.race([held.wait,promiseA.then(()=>{throw Error('C1B_RECEIPT_GATE_NOT_REACHED');})]);
 const promiseB=b.command({key:cmdKey,runId:genesis.runId,event:event0});
 try{await waitLock(pidB);assert.equal((await store.read(genesis.runId)).revision,0);}finally{unhold.release();}
 const [one,oneReplay]=await Promise.all([promiseA,promiseB]);assert.deepEqual(one,oneReplay);assert.equal(one.revision,1);
 assert.equal(await count(db,'WHERE run_id=$1 AND revision=1',[genesis.runId]),1);
 await expectCode(()=>store.command({key:cmdKey,runId:genesis.runId,event:{...event0,state:'NOT_READY'} }),'C1B_REQUEST_KEY_CONFLICT');
 await expectCode(()=>store.command({key:cmdKey,runId:heat.runId,event:event0}),'C1B_REQUEST_KEY_CONFLICT');
 await expectCode(()=>createC1BStore({pool:db,actor:'TEST-другой'}).command({key:cmdKey,runId:genesis.runId,event:event0}),'C1B_REQUEST_KEY_CONFLICT');
 // Different command keys, same expected revision: winner vs explicit stale loser.
 const held2=gate(),unhold2=gate(),winnerKey=randomUUID(),loserKey=randomUUID();
 const winning=guarded(raceA,async phase=>{if(phase==='after-receipt'){held2.release();await unhold2.wait;}}).command({
  key:winnerKey,runId:genesis.runId,event:{...event0,expectedRevision:1,condition:'tools'}});
 await Promise.race([held2.wait,winning.then(()=>{throw Error('C1B_WINNER_GATE_NOT_REACHED');})]);
 const losing=b.command({key:loserKey,runId:genesis.runId,event:{...event0,expectedRevision:1,condition:'materials'}});
 // attach rejection immediately to prevent an unhandled rejection on unexpected timing
 const rejected=expectCode(()=>losing,'STALE_RUN_REVISION');
 try{await waitLock(pidB);}finally{unhold2.release();}
 let r=await winning;await rejected;assert.equal(r.revision,2);assert.equal(r.run.fronts['WASH-01/rough'].conditions.tools.state,'READY');
 assert.equal(r.run.fronts['WASH-01/rough'].conditions.materials.state,'UNKNOWN');await expectKeyAbsent(db,loserKey);
 log('C1B_B03_CONCURRENT_REPLAY_STALE_AND_CONTEXT_PASS',{winner:r.revision,original:one.revision});
 // Real pre-commit interruption after the combined receipt/state INSERT: other session sees prior state; retry.
 const beforeFailure=r,interruptionKey=randomUUID(),held3=gate(),unhold3=gate();
 const interruptedEvent={...event0,expectedRevision:r.revision,condition:'materials',state:'NOT_READY',reason:'TEST interrupted'};
 const interrupted=guarded(raceA,async phase=>{if(phase==='after-receipt'){held3.release();await unhold3.wait;throw Error('TEST_RECEIPT_INTERRUPTION');}})
  .command({key:interruptionKey,runId:r.runId,event:interruptedEvent});
 const failed=expectCode(()=>interrupted,'TEST_RECEIPT_INTERRUPTION');await Promise.race([held3.wait,failed.then(()=>{throw Error('C1B_INTERRUPTION_GATE_NOT_REACHED');})]);
 try{assert.deepEqual(await store.read(r.runId),beforeFailure);await expectKeyAbsent(db,interruptionKey);}finally{unhold3.release();}
 await failed;assert.deepEqual(await store.read(r.runId),beforeFailure);await expectKeyAbsent(db,interruptionKey);
 r=await store.command({key:interruptionKey,runId:r.runId,event:interruptedEvent});assert.equal(r.revision,3);
 assert.deepEqual(await store.command({key:interruptionKey,runId:r.runId,event:interruptedEvent}),r);
 log('C1B_B04_INTERRUPTED_HEADER_AND_RECEIPT_ROLLBACK_RETRY_PASS');
 // Every separate SOP condition blocks only the affected point.
 r=await ready(r,'WASH-01','rough');r=await prepare(r,'WASH-01');
 r=await ready(r,'WASH-02','rough');r=await prepare(r,'WASH-02');
 for(const condition of Object.keys(FRONT_CONDITIONS)){
  for(const state of ['UNKNOWN','NOT_READY']){
   r=await front(r,'WASH-01','rough',condition,state,'TEST reason '+condition);
   assert.equal(frontStatus(r.run,'WASH-01/rough').state,state);
   assert.equal(status(r,'WASH-01','sewer'),'BLOCKED');assert.equal(status(r,'WASH-02','sewer'),'READY');
   await expectCode(()=>complete(r,'WASH-01','sewer'),'TASK_NOT_READY');
   assert.deepEqual(await store.read(r.runId),r);
  }
  r=await front(r,'WASH-01','rough',condition);
  assert.equal(status(r,'WASH-01','sewer'),'READY');assert.equal(latest(r,'WASH-01','sewer').status,'PENDING');
 }
 // Distinct synthetic sibling rows, same point/stage, no inter-sibling technological
 // dependency assumed in this explicitly fictional input. A failed sibling and
 // UNKNOWN finish front do not block the other rough sibling; their QC still requires both.
 let ind=await generate(independent);ind=await ready(ind,'WASH-01','rough');ind=await prepare(ind,'WASH-01');
 const siblings=ind.run.tasks.filter(t=>t.kind==='WORK'&&t.pointId==='WASH-01'&&t.stage==='sewer');
 assert.equal(siblings.length,2);assert.ok(siblings.every(t=>!t.dependencies.some(x=>siblings.some(s=>s.id===x))));
 ind=await command(ind,{type:'cancel',taskId:siblings[0].id,reason:'TEST independent branch cancelled'});
 assert.equal(taskState(ind.run,siblings[1].id).state,'READY');assert.equal(frontStatus(ind.run,'WASH-01/finish').state,'UNKNOWN');
 ind=await command(ind,{type:'complete',taskId:siblings[1].id});assert.equal(status(ind,'WASH-01','sewerQC'),'BLOCKED');
 assert.equal(laborUnits(ind.run).planned,7);assert.deepEqual(await store.read(ind.runId),ind);
 log('C1B_B06_LOCAL_AND_WITHIN_POINT_INDEPENDENCE_PASS',{explicitFictionalSibling:true,noNormativeClaim:true});
 // Revision changes only named point's confirmation/facts and preserves previous version.
 r=await complete(r,'WASH-02','sewer');r=await complete(r,'WASH-02','sewerQC');
 const old=r,unrelated=old.run.fronts['WASH-01/rough'],facts=laborUnits(old.run);
 r=await command(r,{type:'revisePoint',pointId:'WASH-02',parameter:{value:620,unit:'мм',basis:'TEST updated confirmed height'}});
 assert.equal(r.run.points['WASH-02'].parameter.value,620);assert.equal(r.run.points['WASH-02'].revision,2);
 assert.equal(frontStatus(r.run,'WASH-02/rough').state,'UNKNOWN');assert.equal(latest(r,'WASH-02','sewer').status,'RECHECK_REQUIRED');
 assert.deepEqual(latest(r,'WASH-02','sewer').fact,latest(old,'WASH-02','sewer').fact);
 assert.deepEqual(r.run.fronts['WASH-01/rough'],unrelated);assert.equal(status(r,'WASH-01','sewer'),'READY');
 assert.deepEqual(laborUnits(r.run),facts);assert.deepEqual(await store.read(r.runId,old.revision),old);
 assert.equal(r.run.history.at(-1).diff.before.parameter.value,570);assert.equal(r.run.history.at(-1).diff.after.parameter.value,620);
 assert.equal(r.run.history.at(-1).actor,actor);assert.ok(Date.parse(r.run.history.at(-1).at)>0);
 assert.equal(r.run.template.version,1);assert.equal(combined.run.template.version,2);assert.deepEqual(await store.read(genesis.runId,0),genesis);
 log('C1B_B07_POINT_REVISION_OLD_FACTS_AND_TEMPLATE_PASS',{before:old.revision,after:r.revision});
 // Actual persisted rough and final gates, no WorkLog/close call.
 assert.equal(status(r,'ORDER','roughHandover'),'BLOCKED');
 r=await rough(r,'WASH-01');r=await rough(r,'WASH-02');r=await complete(r,'ORDER','roughHandover');
 assert.equal(status(r,'ORDER','roughHandover'),'DONE');assert.equal(frontStatus(r.run,'WASH-01/finish').state,'UNKNOWN');
 assert.equal(status(r,'WASH-01','finish'),'BLOCKED');assert.equal(status(r,'ORDER','finalHandover'),'BLOCKED');
 r=await ready(r,'WASH-02','finish');assert.equal(status(r,'WASH-02','finish'),'READY');
 assert.equal(status(r,'WASH-01','finish'),'BLOCKED');r=await complete(r,'WASH-02','finish');
 r=await ready(r,'WASH-01','finish');r=await complete(r,'WASH-01','finish');r=await complete(r,'ORDER','finalHandover');
 assert.equal(status(r,'ORDER','finalHandover'),'DONE');assert.deepEqual(laborUnits(r.run),{planned:6,recorded:6});
 assert.deepEqual([r.run.metrics.plan,r.run.metrics.actual,r.run.metrics.progress],[null,null,null]);
 assert.deepEqual(await generate(main,key0),genesis);assert.deepEqual(await generate(main,aliasKey),genesis);
 assert.deepEqual(await store.command({key:cmdKey,runId:r.runId,event:event0}),one);
 log('C1B_B08_ROUGH_FINISH_AND_SIX_LABOR_UNITS_PASS',{latest:r.revision});
 // DB-level invariants, independently of adapter. Negative tests only, isolated PG.
 const h=(await db.query('SELECT * FROM public.mvp_checklist_c1_runs WHERE id=$1',[r.runId])).rows[0];
 const headerInsert=`INSERT INTO public.mvp_checklist_c1_runs(order_id,estimate_id,accepted_revision,format_version,
 accepted_snapshot_sha256,projection_sha256,template_sha256,generation_sha256) VALUES($1,$2,3,$3,$4,$5,$6,$7)`;
 const headers=(x,format)=>[x.order.id,x.estimate.id,format,h.accepted_snapshot_sha256,h.projection_sha256,h.template_sha256,h.generation_sha256];
 await expectCode(()=>direct(db,headerInsert,headers(main,1)),'23505');
 await expectCode(()=>direct(db,headerInsert,headers(mismatched,1)),'23503'); // deferred missing genesis
 await expectCode(()=>direct(db,headerInsert,headers(mismatched,2)),'23514'); // format
 await expectCode(()=>direct(db,"UPDATE public.mvp_checklist_c1_runs SET generation_sha256=generation_sha256 WHERE id=$1",[r.runId]),'55000');
 await expectCode(()=>direct(db,'DELETE FROM public.mvp_checklist_c1_revisions WHERE run_id=$1',[r.runId]),'55000');
 await expectCode(()=>direct(db,'TRUNCATE public.mvp_checklist_c1_revisions,public.mvp_checklist_c1_runs'),'55000');
 await expectCode(()=>direct(db,'DELETE FROM public.mvp_estimate_versions WHERE estimate_id=$1 AND revision=3',[main.estimate.id]),'23503');
 const zero=(await db.query('SELECT * FROM public.mvp_checklist_c1_revisions WHERE run_id=$1 AND revision=0',[r.runId])).rows[0];
 const insertRevision=`INSERT INTO public.mvp_checklist_c1_revisions(request_key,run_id,revision,parent_revision,request_sha256,snapshot,snapshot_sha256)
 VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)`;
 await expectCode(()=>direct(db,insertRevision,[randomUUID(),r.runId,0,null,zero.request_sha256,JSON.stringify(zero.snapshot),zero.snapshot_sha256]),'23505');
 await expectCode(()=>direct(db,insertRevision,[key0,r.runId,null,0,zero.request_sha256,null,null]),'23505');
 await expectCode(()=>direct(db,insertRevision,[randomUUID(),r.runId,null,1,zero.request_sha256,null,null]),'23514');
 await expectCode(()=>direct(db,insertRevision,[randomUUID(),r.runId,160,159,zero.request_sha256,JSON.stringify({revision:160,history:Array(160).fill({})}),'a'.repeat(64)]),'23503');
 assert.deepEqual(await store.read(r.runId),r);
 assert.deepEqual(await fingerprint(db,{oldOnly:true}),base);
 log('C1B_DB_CONSTRAINTS_PREDECESSOR_GENESIS_UNIQUE_FK_IMMUTABILITY_PASS');
 // Close both command connections and open genuinely separate JS process + session.
 await raceA.end();await raceB.end();
 const child=(await db.query('SELECT pg_backend_pid() pid')).rows[0].pid;
 const fresh={runId:r.runId,key:cmdKey,event:event0,latestSha:c1Digest(r),replaySha:c1Digest(one),priorPids:[pidA,pidB,child]};
 const freshLog=execFileSync(process.execPath,['tests/checklist-persistence-c1b-restart.mjs'],{input:JSON.stringify(fresh),encoding:'utf8',timeout:30000});
 console.log(freshLog.trim());
 // Populated dump/restore includes exactly all run, snapshot and request receipt rows.
 const populated=await fingerprint(db);log('C1B_POPULATED_FINGERPRINT',populated);
 const restored=await restoreCopy(populatedRestore,dump(original));
 assert.deepEqual(await fingerprint(restored),populated);assert.deepEqual(await fingerprint(restored,{oldOnly:true}),base);
 const recovered=createC1BStore({pool:restored,actor});
 assert.deepEqual(await recovered.read(r.runId),r);assert.deepEqual(await recovered.read(r.runId,old.revision),old);
 assert.deepEqual(await recovered.read(combined.runId),combined);assert.deepEqual(await recovered.read(ind.runId),ind);
 assert.deepEqual(await recovered.command({key:cmdKey,runId:r.runId,event:event0}),one);
 assert.deepEqual(await generate(main,aliasKey,spec(main),recovered),genesis);
 assert.deepEqual(await fingerprint(restored),populated);
 await expectCode(()=>direct(restored,'DELETE FROM public.mvp_estimate_versions WHERE estimate_id=$1 AND revision=3',[main.estimate.id]),'23503');
 await expectCode(()=>direct(restored,'UPDATE public.mvp_checklist_c1_revisions SET request_sha256=request_sha256 WHERE run_id=$1',[r.runId]),'55000');
 log('C1B_B09_POPULATED_RECOVERY_EXACT_HISTORY_RECEIPTS_FKS_PASS',{schema:populated.schema,data:populated.data,runs:await nRuns(restored),receipts:await count(restored)});
 // Deliberately corrupt a NEW row on the disposable restored copy only, after exact restore proof.
 // No trigger disabled, no committed historical row edited. Fail closed, no destructive fallback.
 const broken={...r.run,revision:r.revision+1,history:[...r.run.history,{revision:r.revision+1,actor,at:new Date().toISOString(),reason:'TEST corrupt row'}]};
 await direct(restored,insertRevision,[randomUUID(),r.runId,r.revision+1,r.revision,'b'.repeat(64),JSON.stringify(broken),'0'.repeat(64)]);
 await expectCode(()=>recovered.read(r.runId),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 await expectCode(()=>command(r,{type:'front',frontId:'WASH-01/rough',condition:'tools',state:'READY'},randomUUID(),recovered),'C1B_CORRUPT_OR_UNSUPPORTED_SNAPSHOT');
 assert.deepEqual(await recovered.read(r.runId,r.revision),r);
 assert.deepEqual(await fingerprint(db),populated);assert.deepEqual(await fingerprint(db,{oldOnly:true}),base);
 log('C1B_CORRUPT_SNAPSHOT_FAIL_CLOSED_ORIGINAL_UNTOUCHED_PASS');
 log('C1B_PG17_ALL_PASS',{latestRevision:r.revision,runs:await nRuns(db),receipts:await count(db),oldSchema:base.schema,oldRows:base.data});
}finally{
 for(const p of pools)if(!p.ended)await p.end();
}
