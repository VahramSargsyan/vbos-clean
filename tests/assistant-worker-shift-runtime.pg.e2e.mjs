import {parseWorkLogPilot} from '../assistant-worklog-pilot.mjs';
import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {spawn} from 'node:child_process';import {createHash,generateKeyPairSync,randomBytes,randomUUID,verify} from 'node:crypto';import pg from 'pg';
const u=new URL(process.env.AI_RUNTIME_CI_URL||'');if(u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_ai_runtime_ci')throw Error('DISPOSABLE_ONLY');const db=new pg.Client({connectionString:u.toString(),ssl:false});const base='http://127.0.0.1:'+(process.env.AI_RUNTIME_CI_PORT||'35420'),owner='fixture-ai-owner',claim='FIXTURE-CLAIM-TOKEN',password='synthetic-owner-password-2026',release='1'.repeat(40),token=randomBytes(32).toString('base64url'),hash=v=>createHash('sha256').update(v).digest('hex');const {privateKey,publicKey}=generateKeyPairSync('ed25519');let server,role,cookie;const auth={Authorization:'Bearer '+token};
const q=(sql,args)=>db.query(sql,args);const scalar=async(sql,args)=>Object.values((await q(sql,args)).rows[0])[0];const count=async table=>Number(await scalar('SELECT count(*) FROM public.'+table));
const b=(scope,p)=>({requestId:randomUUID(),[scope==='worklog'?'work':scope]:p});const path=s=>'/api/assistant/runtime/'+s+'-create';
async function request(route,data,headers={},method='POST'){const r=await fetch(base+route,{method,headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
const policy=(p,headers={Origin:base,Cookie:cookie})=>request('/api/assistant-runtime-policy',p,headers,p===undefined?'GET':'POST');
function signed(r,scope,requestId){assert.equal(r.status,200,JSON.stringify(r));const raw=r.body.receipt;let receipt; // JSONB reorders keys after durable replay: reconstruct protocol order before signature verification.
 if(scope==='client'){receipt=Object.fromEntries(['version','contract','committed','operation','requestId','requestKey','clientId','createdAt','release','payloadDigest','keyId'].map(k=>[k,raw[k]]));}
 else if(scope==='worklog'){receipt=Object.fromEntries(['version','contract','committed','operation','requestId','requestKey','workLogId','orderId','serviceId','dayDate','minutes','quantity','unit','createdAt','release','payloadDigest','keyId'].map(k=>[k,raw[k]]));}else{receipt=Object.fromEntries(['version','contract','committed','operation','requestId','requestKey','entityId','parentId','createdAt','release','payloadDigest','keyId'].map(k=>[k,raw[k]]));}
 assert.equal(receipt.requestId,requestId);assert.ok(verify(null,Buffer.from(JSON.stringify(receipt)),publicKey,Buffer.from(r.body.signature,'base64')));return receipt.clientId||receipt.entityId||receipt.workLogId;}
try{await db.connect();const i=(await q("SELECT current_database() db,current_user role,current_setting('server_version_num')::int v,(SELECT count(*) FROM pg_tables WHERE schemaname='public')::int n")).rows[0];assert.equal(i.db,'vbos_ai_runtime_ci');assert.equal(i.n,0);assert.ok(i.v>=170000&&i.v<180000);role=i.role;for(const f of ['schema.sql','migrations/0001_daily_a1.sql','migrations/0016_crm05a_manual_estimate_drafts_TEST_ONLY.sql','migrations/0004_schedule_manual.sql','migrations/0005_schedule_order_sync.sql','migrations/0008_v10_legacy_provenance.sql','migrations/0014_crm_lead_conversion_TEST_ONLY.sql','migrations/0015_crm_existing_client_intake_TEST_ONLY.sql','migrations/0023_crm15a_client_profile_TEST_ONLY.sql','migrations/0032_object_card_legacy_parity_CANDIDATE.sql','migrations/0006_worker_assignments.sql','migrations/0007_worker_days.sql','migrations/0009_worker_tasks.sql','migrations/0012_services_masterprices_REFERENCE_TEST_ONLY.sql','migrations/0025_crm22a_lead_transfer_TEST_ONLY.sql','migrations/0028_crm25a_master_directory_CANDIDATE.sql','migrations/0034_full_worklog_parity_CANDIDATE.sql','migrations/0020_crm08a_next_action_calendar_TEST_ONLY.sql','migrations/assistant_runtime_v1_CANDIDATE_TEST_ONLY.sql'])await q(readFileSync(new URL('../'+f,import.meta.url),'utf8'));
 server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:u.toString(),COOKIE_KEY:'SYNTHETIC-LOCAL-COOKIE-'+randomUUID(),CLAIM_TOKEN_SHA256:hash(claim),PORT:process.env.AI_RUNTIME_CI_PORT||'35420',ALLOWED_ORIGIN:base,RENDER_GIT_COMMIT:release,AI_RUNTIME_ENABLED:'true',AI_RUNTIME_DB_HOST_SHA256:hash(u.hostname),AI_RUNTIME_DB_ROLE_SHA256:hash(role),AI_RUNTIME_OWNER_SHA256:hash(owner),AI_RUNTIME_TOKEN_SHA256:hash(token),AI_RUNTIME_SIGNING_PKCS8_B64:privateKey.export({type:'pkcs8',format:'der'}).toString('base64')},stdio:['ignore','pipe','pipe']});let logs='';server.stderr.on('data',d=>logs+=d);let ready=false;for(let j=0;j<60;j++){if(server.exitCode!==null)throw Error(logs);try{if((await fetch(base+'/health')).status===200){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready,logs);
 const r=await request('/api/setup',{claimCode:claim,login:owner,password},{Origin:base});assert.equal(r.status,201,JSON.stringify(r));cookie=r.cookie;const first=b('client',{name:'AI TEST First',phone:'5550101'});assert.equal((await request(path('client'),first,auth)).status,403);assert.equal((await policy({action:'enable',scopes:['client','lead'],days:1,password},{})).status,401);assert.equal((await policy({action:'enable',scopes:['client','lead'],days:1,password:'bad'})).status,403);const granted=await policy({action:'enable',scopes:['client','lead'],days:1,password});assert.equal(granted.status,200,JSON.stringify(granted));assert.equal(granted.body.grant.active,true);
 for(const [headers,status] of [[{},401],[{...auth,Origin:base},403],[{...auth,Cookie:cookie},403]])assert.equal((await request(path('client'),first,headers)).status,status);assert.equal((await request('/api/finance/post',{amount:1},auth)).status,401);
 const a=await request(path('client'),first,auth),cid=signed(a,'client',first.requestId);const second=b('client',{name:'AI TEST Second',phone:'5550102'});signed(await request(path('client'),second,auth),'client',second.requestId);assert.equal(await count('mvp_clients'),2);const matches=await request('/api/assistant/runtime/lookup',{entity:'client',query:'5550101'},auth);assert.equal(matches.status,200);assert.deepEqual(matches.body.items.map(x=>x.id),[cid]);assert.equal((await request('/api/assistant/runtime/lookup',{entity:'object',query:'fixture'},auth)).status,403);assert.equal((await request('/api/assistant/runtime/lookup',{entity:'finance',query:'all'},auth)).status,400);
 const lead=b('lead',{clientId:cid,title:'AI TEST Pressure'});const receipts=await Promise.all([request(path('lead'),lead,auth),request(path('lead'),lead,auth)]);assert.ok(receipts.some(x=>x.status===200));const final=await request(path('lead'),lead,auth);const lid=signed(final,'lead',lead.requestId);assert.equal(await count('mvp_leads'),1);assert.equal(await scalar('SELECT client_id FROM public.mvp_crm_lead_intakes WHERE lead_id=$1',[lid]),cid);assert.equal((await request(path('lead'),b('lead',lead.lead),auth)).status,409);assert.equal((await request(path('lead'),{...lead,lead:{...lead.lead,notes:'different'}},auth)).status,409);signed(await request('/api/assistant/runtime/receipt',{requestId:lead.requestId},auth),'lead',lead.requestId);
 const other=b('lead',{clientId:cid,title:'AI TEST Another need'});signed(await request(path('lead'),other,auth),'lead',other.requestId);assert.equal(await count('mvp_leads'),2);const readLeads=await request('/api/assistant/runtime/lookup',{entity:'lead',query:cid},auth);assert.equal(readLeads.status,200);assert.equal(readLeads.body.items.length,2);assert.equal((await request(path('object'),b('object',{clientId:cid,name:'AI TEST Object'}),auth)).status,403);console.log('REUSABLE_GRANT_TWO_CLIENTS_TWO_LEADS_SAME_PROCESS_SIGNED_RECEIPTS_PASS');
 const revoke=await policy({action:'revoke'});assert.equal(revoke.status,200);assert.equal(revoke.body.grant,null);assert.equal((await request(path('lead'),b('lead',{clientId:cid,title:'AI TEST After revoke'}),auth)).status,403);assert.equal((await request('/api/assistant/runtime/receipt',{requestId:lead.requestId},auth)).status,404);assert.equal((await request('/api/assistant/runtime/lookup',{entity:'client',query:'fixture'},auth)).status,403);assert.equal(await count('mvp_leads'),2);assert.equal(await count('mvp_ai_runtime_commands'),4);assert.equal(await count('mvp_orders'),0);assert.equal(await count('mvp_legacy_finance_report'),0);console.log('IMMEDIATE_REVOCATION_SCOPE_AND_DUPLICATE_DENIAL_WITHOUT_RESTART_PASS');
 const all=await policy({action:'enable',scopes:['client','lead','object','order','worklog'],days:7,password});assert.equal(all.status,200);assert.equal(all.body.grant.active,true);
 const ob=b('object',{clientId:cid,name:'AI TEST Runtime object',address:'TEST address',objectType:'Квартира'});const oid=signed(await request(path('object'),ob,auth),'object',ob.requestId);const ord=b('order',{leadId:lid,objectId:oid,title:'AI TEST Runtime order',plannedOn:'2030-03-15'});
 // Owner-approved conversion represented by isolated fixture; AI cannot perform it.
 await q("UPDATE public.mvp_leads SET status='won' WHERE id=$1",[lid]);await q('INSERT INTO public.mvp_crm_lead_client_links(lead_id,client_id,object_id,request_key) VALUES($1,$2,$3,$4)',[lid,cid,oid,randomUUID()]);const orderId=signed(await request(path('order'),ord,auth),'order',ord.requestId);assert.equal(await count('mvp_orders'),1);
 const batch='SERVICES_MASTERPRICES_V12_TEST_20261105_R1';await q("INSERT INTO public.mvp_service_reference_batches(batch_id,source_system,source_modified_at,services_count,prices_count,manifest_sha256,verified_at,status) VALUES ($1,'LEGACY_GOOGLE_VBOS','2026-11-03T19:06:09.263Z',37,1,$2,now(),'VERIFIED')",[batch,'fc85e0e51751b50c689fceaba8d6c273706a25e577e798df3e886deef3a8d674']);
 await q(`INSERT INTO public.mvp_services_reference(batch_id,service_id,created_at,updated_at,status,category,service_name,default_unit,notes,action_code) SELECT $1,'SRV-2026-'||lpad(n::text,4,'0'),'2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','Test roof','Synthetic service '||n,'item','','MOUNT' FROM generate_series(1,37)n`,[batch]);await q("INSERT INTO public.mvp_master_prices_reference(batch_id,master_price_id,created_at,updated_at,status,master_id,service_id,price_type,price_from,price_to,currency,unit) VALUES ($1,'MPR-2026-0001','2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','MST-2026-0001','SRV-2026-0001','range',100,200,'AMD','item')",[batch]);await q("INSERT INTO public.mvp_crm_masters(source_system,source_master_id,name) VALUES('LEGACY_GOOGLE','MST-2026-0001','Synthetic master')");
 for(const f of ['ms1_masters_services_authority_CANDIDATE_TEST_ONLY.sql','ms2_services_catalog_CANDIDATE_TEST_ONLY.sql','ms3_master_prices_CANDIDATE_TEST_ONLY.sql'])await q(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 await q("UPDATE public.mvp_masters_services_authority SET phase='CLEAN',master_snapshot_hash=$1,dependency_receipt_hash=$1 WHERE id=1",['a'.repeat(64)]);await q("INSERT INTO public.mvp_services_catalog(service_id,status,category,service_name,default_unit,action_code) VALUES('SRV-2026-0900','active','Test roof','Synthetic canonical drain install','item','MOUNT')");const dayDate='2030-03-15',dayId=await scalar("INSERT INTO public.mvp_work_days(day_date,status) VALUES($1,'open') RETURNING id",[dayDate]);await q("INSERT INTO public.mvp_sessions(request_key,day_id,order_id,description) VALUES($1,$2,$3,'Synthetic session')",[randomUUID(),dayId,orderId]);const work={orderId,dayDate,startClock:'08:00',endClock:'08:45',performerMode:'OWNER',location:'AI TEST Runtime zone',category:'Test roof',actionCode:'MOUNT',serviceId:'SRV-2026-0900',quantity:2,unit:'ед.',complexity:3,lossMinutes:0,reworkStatus:'no'};const w=b('worklog',work);signed(await request(path('worklog'),w,auth),'worklog',w.requestId);const w2=b('worklog',{...work,startClock:'08:45',endClock:'09:00',quantity:1});signed(await request(path('worklog'),w2,auth),'worklog',w2.requestId);assert.equal(await count('mvp_work_logs'),2);assert.equal(await count('mvp_clients'),2);assert.equal(await count('mvp_objects'),1);assert.equal(await count('mvp_orders'),1);assert.equal(await count('mvp_ai_runtime_commands'),8);const rec=await request('/api/assistant/runtime/receipt',{requestId:w2.requestId},auth);signed(rec,'worklog',w2.requestId);
 // Synthetic current-date worker attendance, using native HTTP entry points.
 for(const f of ['migrations/assistant_runtime_schedule_v1_CANDIDATE_TEST_ONLY.sql','migrations/assistant_runtime_owner_activity_v1_CANDIDATE_TEST_ONLY.sql','migrations/assistant_runtime_a1_workday_assignment_CANDIDATE_TEST_ONLY.sql','migrations/assistant_runtime_staff_create_CANDIDATE_TEST_ONLY.sql','migrations/assistant_runtime_worker_shift_CANDIDATE_TEST_ONLY.sql','migrations/assistant_runtime_worker_shift_CANDIDATE_TEST_ONLY.sql'])await q(readFileSync(new URL('../'+f,import.meta.url),'utf8'));
 for(const f of ['migrations/0013_native_order_close_MANUAL_FINANCE_TEST_ONLY.sql','migrations/feedback_pilot_v1_CANDIDATE_TEST_ONLY.sql','migrations/feedback_pilot_v1_CANDIDATE_TEST_ONLY.sql'])await q(readFileSync(new URL('../'+f,import.meta.url),'utf8'));
 const today=new Date(Date.now()+14400000).toISOString().slice(0,10);
 const wid=await scalar("INSERT INTO public.mvp_workers(name,status) VALUES('Shift fixture','active') RETURNING id");
 const order2=await scalar("INSERT INTO public.mvp_orders(request_key,object_id,title) VALUES($1,$2,'Another order') RETURNING id",[randomUUID(),oid]);
 await q('INSERT INTO public.mvp_worker_order_assignments(worker_id,order_id) VALUES($1,$2),($1,$3)',[wid,orderId,order2]);
 await q("UPDATE public.mvp_sessions SET ended_at=now() WHERE ended_at IS NULL");
 const day=await scalar("INSERT INTO public.mvp_work_days(day_date,status) VALUES($1,'open') RETURNING id",[today]);
 await q("INSERT INTO public.mvp_sessions(request_key,day_id,order_id,description) VALUES($1,$2,$3,'Synthetic session')",[randomUUID(),day,orderId]);
 const read=()=>request('/api/assistant/runtime/worker-shift-read',{workerId:wid,date:today},auth),write=p=>request('/api/assistant/runtime/worker-shift-update',p,auth);
 const cmd=(operation,shiftId,revision,rest={})=>({requestId:randomUUID(),workerShift:{operation,workerId:wid,date:today,shiftId,revision,...rest}});
 const sig=(r,p,expected={})=>{assert.equal(r.status,200,JSON.stringify(r));const raw=r.body.receipt,keys='version contract committed operation requestId requestKey action workerId date shiftId revision status orderId arrivalAt departureAt reasonCode createdAt release payloadDigest keyId'.split(' '),receipt=Object.fromEntries(keys.map(k=>[k,raw[k]]));assert.equal(receipt.contract,'AI_WORKER_SHIFT_RUNTIME_V1');assert.equal(receipt.requestId,p.requestId);for(const [k,v] of Object.entries(expected))assert.equal(receipt[k],v,k);assert.ok(verify(null,Buffer.from(JSON.stringify(receipt)),publicKey,Buffer.from(r.body.signature,'base64')));return receipt};
 const check=async(p,status)=>{const r=await p;assert.equal(r.status,status,JSON.stringify(r));return r.body};
 const open=cmd('open_shift',null,0,{orderId,arrivalTime:'00:00'});
 await check(read(),403);await check(write(open),403);
 await check(policy({action:'enable',scopes:['worker_shift','worklog'],days:1,password}),200);
 const context=await check(read(),200);assert.equal(context.shift,null);
 await check(write(cmd('open_shift',null,0,{orderId:randomUUID(),arrivalTime:'00:00'})),409);
 const created=sig(await write(open),open,{status:'open',revision:1,orderId,arrivalAt:today+'T00:00'}),sid=created.shiftId;
 sig(await write(open),open,{shiftId:sid,revision:1});assert.equal(await count('mvp_worker_days'),1);
 const attach=cmd('attach_order',sid,1,{orderId:order2});sig(await write(attach),attach,{shiftId:sid,orderId:order2,revision:1});
 assert.equal((await check(read(),200)).linkedOrderIds.length,2);await check(write(cmd('attach_order',sid,1,{orderId:order2})),409);
 // End-to-end: a joint WorkLog succeeds after the voice-opened shift/order.
 const completed={...work,dayDate:today,startClock:'00:00',endClock:'00:01',performerMode:'JOINT',workerId:wid,quantity:1,lossMinutes:0};
 const pre=await request('/api/assistant/runtime/worklog-diagnose',{work:completed},auth);assert.equal(pre.status,200,JSON.stringify(pre));assert.equal(pre.body.ready,true,JSON.stringify(pre));
 const w3=b('worklog',completed);signed(await request(path('worklog'),w3,auth),'worklog',w3.requestId);
 const beforeClose=await count('mvp_ai_runtime_commands');const refused=await check(write(cmd('close_shift',sid,1,{departureTime:'00:00',reasonCode:'manager_decision'})),409);assert.equal(refused.error,'WORKER_SHIFT_DEPARTURE_BEFORE_WORKLOG');assert.equal(await count('mvp_ai_runtime_commands'),beforeClose);
 const close=cmd('close_shift',sid,1,{departureTime:'00:01',reasonCode:'manager_decision'});
 sig(await write(close),close,{shiftId:sid,revision:2,status:'closed',departureAt:today+'T00:01',reasonCode:'manager_decision',orderId:null});
 sig(await request('/api/assistant/runtime/receipt',{requestId:close.requestId},auth),close,{shiftId:sid,revision:2,status:'closed'});
 await check(write(cmd('close_shift',sid,2,{departureTime:'00:01',reasonCode:'manager_decision'})),409);
 const prompt=await check(read(),200);
 assert.deepEqual(prompt.feedback.items,[{worker_day_id:sid,status:'deferred',date:today}]);
 assert.equal(prompt.feedback.questions.length,3);
 assert.equal(await count('mvp_worker_feedback_events'),1);
 assert.equal(await scalar('SELECT went_well FROM public.mvp_worker_feedback_events WHERE worker_day_id=$1',[sid]),'');
 // Current permission remains attendance-only: no extra response fields or arbitrary native actions.
 await check(write({...close,requestId:randomUUID(),workerShift:{...close.workerShift,wentWell:'forbidden'}}),400);
 assert.equal((await request('/api/action',{type:'worker_feedback_save',payload:{workerDayId:sid,revision:1,status:'discussed',wentWell:'unauthorized'}},auth)).status,401);
 console.log('FEEDBACK_SIGNED_VOICE_SHIFT_CLOSE_DEFERRED_READ_QUESTIONS_NO_SCOPE_EXPANSION_PASS');

 assert.equal(await scalar('SELECT status FROM public.mvp_orders WHERE id=$1',[orderId]),'open');assert.equal(await scalar('SELECT status FROM public.mvp_work_days WHERE id=$1',[day]),'open');assert.equal(await count('mvp_worker_tasks'),0);assert.equal(await count('mvp_legacy_finance_report'),0);
 await check(policy({action:'revoke'}),200);await check(read(),403);await check(write(close),403);
 console.log('WORKER_SHIFT_RUNTIME_PG_PASS: read/open/attach/close, signed replay, stale/invalid, joint WorkLog, close-before-work guard, no order/owner/finance changes, revoke');
 // Feedback voice extension, same owner/token/runtime and native writers. All data synthetic and loopback.
 const preGrants=await count('mvp_ai_runtime_grants'),preCommands=await count('mvp_ai_runtime_commands');
 for(const f of ['migrations/assistant_runtime_worker_task_CANDIDATE_TEST_ONLY.sql','migrations/assistant_runtime_feedback_CANDIDATE_TEST_ONLY.sql','migrations/assistant_runtime_feedback_CANDIDATE_TEST_ONLY.sql'])await q(readFileSync(new URL('../'+f,import.meta.url),'utf8'));
 assert.equal(await count('mvp_ai_runtime_grants'),preGrants);assert.equal(await count('mvp_ai_runtime_commands'),preCommands);
 const fr=x=>request('/api/assistant/runtime/feedback-read',x,auth),fw=x=>request('/api/assistant/runtime/feedback-update',x,auth);
 const fb=(kind,targetId,revision,status,fields={})=>({requestId:randomUUID(),feedback:{kind,targetId,revision,status,...fields}});
 const actual=fb('worker',sid,1,'discussed',{wentWell:'Synthetic fact',difficulties:null,nextStep:'Synthetic next step'});
 await check(fr({kind:'worker',operation:'pending'}),403);await check(fw(actual),403);
 await check(policy({action:'enable',scopes:['worker_shift'],days:1,password}),200);await check(fr({kind:'worker',operation:'pending'}),403);
 await check(policy({action:'enable',scopes:['feedback'],days:1,password}),200);
 await check(read(),403);await check(write(close),403);
 await check(request('/api/assistant/runtime/feedback-read',{kind:'worker',operation:'pending'},{}),401);
 await check(request('/api/assistant/runtime/feedback-read',{kind:'worker',operation:'pending'},{...auth,Origin:base}),403);
 const pend=await check(fr({kind:'worker',operation:'pending'}),200);assert.equal(pend.items.length,1);assert.equal(pend.items[0].targetId,sid);assert.equal(pend.items[0].revision,1);assert.ok(!Object.hasOwn(pend.items[0],'wentWell'));
 const exact=await check(fr({kind:'worker',operation:'item',targetId:sid}),200);assert.equal(exact.item.wentWell,'');
 await check(fr({kind:'customer',operation:'item',targetId:sid}),404);
 let commandsBefore=await count('mvp_ai_runtime_commands');
 await check(fw({...actual,feedback:{...actual.feedback,revision:3}}),409);
 await check(fw({...actual,feedback:{...actual.feedback,wentWell:null,difficulties:null,nextStep:null}}),400);
 assert.equal(await count('mvp_ai_runtime_commands'),commandsBefore);
 const sigFeedback=(r,p,revision)=>{assert.equal(r.status,200,JSON.stringify(r));const raw=r.body.receipt,keys='version contract committed operation requestId requestKey kind targetId revision status createdAt release payloadDigest keyId'.split(' '),receipt=Object.fromEntries(keys.map(k=>[k,raw[k]]));assert.equal(receipt.contract,'AI_FEEDBACK_RUNTIME_V1');assert.equal(receipt.kind,p.feedback.kind);assert.equal(receipt.requestId,p.requestId);assert.equal(receipt.targetId,p.feedback.targetId);assert.equal(receipt.revision,revision);assert.equal(receipt.status,p.feedback.status);assert.ok(verify(null,Buffer.from(JSON.stringify(receipt)),publicKey,Buffer.from(r.body.signature,'base64')));return receipt;};
 sigFeedback(await fw(actual),actual,2);sigFeedback(await fw(actual),actual,2);
 sigFeedback(await request('/api/assistant/runtime/receipt',{requestId:actual.requestId},auth),actual,2);
 await check(fw({...actual,feedback:{...actual.feedback,wentWell:'Different'}}),409);
 await check(fw(fb('worker',sid,1,'not_applicable')),409);
 await check(fw(fb('worker',sid,2,'deferred')),409);
 assert.equal((await check(fr({kind:'worker',operation:'pending'}),200)).items.length,0);
 assert.equal((await check(fr({kind:'worker',operation:'item',targetId:sid}),200)).item.wentWell,'Synthetic fact');
 assert.equal(await scalar('SELECT status FROM public.mvp_worker_days WHERE id=$1',[sid]),'closed');
 // Order already present; actual synthetic native order-close action creates prepared survey.
 const closeOrder={orderId:order2,revision:1,completionDate:today,financeChecked:'yes',financeReference:'Synthetic source check',unfinishedObligationsStatus:'NONE',clientAssessment:{satisfaction:'UNKNOWN',acceptance:'UNKNOWN',paymentBehavior:'UNKNOWN',communicationQuality:'UNKNOWN',scopeChanges:'UNKNOWN',workAgain:'UNKNOWN'}};
 const nativeClose=await request('/api/action',{type:'close_work_order',payload:{...closeOrder,requestKey:randomUUID()}},{Origin:base,Cookie:cookie});
 assert.equal(nativeClose.status,200,JSON.stringify(nativeClose));assert.equal(nativeClose.body.item.status,'done');
 const prepared=await check(fr({kind:'customer',operation:'pending',dueOnly:false}),200);assert.equal(prepared.items.length,1);assert.equal(prepared.items[0].targetId,order2);assert.equal(prepared.items[0].status,'prepared');assert.equal((await check(fr({kind:'customer',operation:'pending'}),200)).items.length,0);
 await check(fw(fb('customer',order2,1,'prepared')),409); // no change
 const sent=fb('customer',order2,1,'sent');sigFeedback(await fw(sent),sent,2);
 const answered=fb('customer',order2,2,'answered',{functionStatus:'not_checked',satisfaction:0,clarity:null,improvement:null,nextStep:null});sigFeedback(await fw(answered),answered,3);
 let item=(await check(fr({kind:'customer',operation:'item',targetId:order2}),200)).item;assert.equal(item.satisfaction,0);assert.equal(item.clarity,null);
 const correction=fb('customer',order2,3,'answered',{functionStatus:'not_checked',satisfaction:null,clarity:'yes',improvement:null,nextStep:null});sigFeedback(await fw(correction),correction,4);
 item=(await check(fr({kind:'customer',operation:'item',targetId:order2}),200)).item;assert.equal(item.satisfaction,null);assert.equal(item.clarity,'yes');
 assert.equal(await scalar('SELECT count(*)::int FROM public.mvp_customer_feedback_events WHERE order_id=$1',[order2]),4);assert.equal(await scalar('SELECT payment_status FROM public.mvp_native_order_close_facts WHERE order_id=$1',[order2]),'UNVERIFIED_IN_CLEAN');
 assert.equal(await scalar('SELECT status FROM public.mvp_orders WHERE id=$1',[order2]),'done');
 // Optional exact local MCP bundle integration through actual JSON-RPC. No network other than local fixture.
 if(process.env.AI_FEEDBACK_ADAPTER_FILE){
  const {pathToFileURL}=await import('node:url');
  const localFetch=globalThis.fetch;
  globalThis.fetch=(url,opts)=>{const u=new URL(url);if(u.origin==='https://vbos-clean-mvp-2026.onrender.com'){assert.ok(u.pathname==='/health'||u.pathname.startsWith('/api/assistant/runtime/'));return localFetch(base+u.pathname,opts);}return localFetch(url,opts);};
  try{
   const adapter=(await import(pathToFileURL(process.env.AI_FEEDBACK_ADAPTER_FILE).href)).default;
   const env={AI01_OWNER_EMAIL:'synthetic@example.invalid',AI_RUNTIME_RELEASE:release,AI_RUNTIME_TOKEN:token,AI_RUNTIME_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')};
   const call=(name,args,email='synthetic@example.invalid')=>adapter.fetch(new Request('https://fixture.invalid/mcp',{method:'POST',headers:{'oai-authenticated-user-id':'synthetic-owner','oai-authenticated-user-email':email},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),env);
   assert.equal((await call('vbos_feedback_read',{kind:'customer',operation:'item',targetId:order2},'other@example.invalid')).status,403);
   const out=async(name,args)=>{const r=await call(name,args);assert.equal(r.status,200);const j=await r.json();assert.equal(j.result.isError,false,JSON.stringify(j));return JSON.parse(j.result.content[0].text);};
   const wr=await out('vbos_feedback_read',{kind:'worker',operation:'item',targetId:sid});assert.equal(wr.item.revision,2);
   const wf=await out('vbos_feedback_update',{feedback:{kind:'worker',targetId:sid,revision:2,status:'discussed',wentWell:wr.item.wentWell,difficulties:'MCP synthetic detail',nextStep:wr.item.nextStep}});assert.equal(wf.status,'COMMITTED_VBOS_RUNTIME');assert.equal(wf.receipt.revision,3);
   const cr=await out('vbos_feedback_read',{kind:'customer',operation:'item',targetId:order2});assert.equal(cr.item.revision,4);
   const cf=await out('vbos_feedback_update',{feedback:{kind:'customer',targetId:order2,revision:4,status:'answered',functionStatus:cr.item.functionStatus,satisfaction:0,clarity:cr.item.clarity,improvement:null,nextStep:null}});assert.equal(cf.receipt.revision,5);
   const receipt=await out('vbos_command_receipt',{requestId:cf.receipt.requestId});assert.equal(receipt.receipt.targetId,order2);
   console.log('FEEDBACK_VOICE_REAL_MCP_OWNER_GATE_READ_BEFORE_WRITE_SIGNED_WORKER_CUSTOMER_RECEIPT_PASS');
  }finally{globalThis.fetch=localFetch;}
 }
 await check(policy({action:'revoke'}),200);await check(fr({kind:'worker',operation:'pending'}),403);await check(fw(actual),403);
 console.log('FEEDBACK_VOICE_SCOPE_MIGRATION_PG_AUTH_STALE_REPLAY_NO_CHANGE_ZERO_NULL_REVOCATION_PASS');
 if(process.env.VBOS_FEEDBACK_PERMISSION_BROWSER==='1'){
  const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
  try{for(const width of [375,390]){
   const ctx=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
   const [name,...value]=cookie.split('=');await ctx.addCookies([{name,value:value.join('='),url:base}]);
   const page=await ctx.newPage();await page.goto(base+'/assistant-access');await page.locator('#enable').waitFor();
   await page.waitForFunction(()=>!document.querySelector('#enable').disabled);
   const box=page.locator('input[name=scope][value=feedback]');assert.equal(await box.isChecked(),false);
   assert.equal(await page.locator('input[name=scope]').count(),16);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await box.check();await page.locator('input[name=password]').fill(password);
   const granted=page.waitForResponse(r=>r.url().endsWith('/api/assistant-runtime-policy')&&r.request().method()==='POST');
   await page.locator('#enable').click();assert.equal((await granted).status(),200);
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('обратная связь сотрудников и клиентов'));
   assert.deepEqual((await policy(undefined)).body.grant.scopes,['feedback']);
   const revoked=page.waitForResponse(r=>r.url().endsWith('/api/assistant-runtime-policy')&&r.request().method()==='POST');
   await page.locator('#revoke').click();assert.equal((await revoked).status(),200);
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Доступ отключён'));
   await ctx.close();
  }}finally{await browser.close();}
  console.log('FEEDBACK_VOICE_MOBILE_375_390_EXPLICIT_SINGLE_SCOPE_OPTIN_REVOKE_PASS');
 }


 // Catalog voice scope qualification, synthetic only. Guarded fixture migrations are remapped to this exact loopback PG17 runtime DB only.
 const migrations=['material_catalog_v1_CANDIDATE_TEST_ONLY.sql','warehouse_R4_TEST_ONLY.sql'];
 for(const [j,f] of migrations.entries()){
  await q(j===0?"SET vbos.mat01_rehearsal='on'":"SET vbos.r4_rehearsal='on'");
  await q(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8').replace("current_database() <> 'vbos_material_ci'","current_database() <> 'vbos_ai_runtime_ci'"));
 }
 await q("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('a',64),fence_receipt_sha256=repeat('b',64) WHERE id=1");
 const oldGrants=await count('mvp_ai_runtime_grants'),oldCommands=await count('mvp_ai_runtime_commands');
 for(let j=0;j<2;j++)await q(readFileSync(new URL('../migrations/assistant_runtime_catalog_materials_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 assert.equal(await count('mvp_ai_runtime_grants'),oldGrants);assert.equal(await count('mvp_ai_runtime_commands'),oldCommands);
 const catread=p=>request('/api/assistant/runtime/catalog-materials-read',p,auth),catwrite=p=>request('/api/assistant/runtime/catalog-materials-update',p,auth);
 const search={operation:'search',kind:'materials',query:'Pipe'};
 await check(catread(search),403);await check(policy({action:'enable',scopes:['feedback'],days:1,password}),200);await check(catread(search),403);
 await check(policy({action:'enable',scopes:['catalog_materials'],days:1,password}),200);await check(fr({kind:'worker',operation:'pending'}),403);
 const fixture={action:'material_create',name:'Synthetic pipe 32',baseUnit:'м',brandFree:true,evidenceRef:'Synthetic owner confirmation'};
 const preview=async candidate=>await check(catread({operation:'preview',candidate}),200);
 const envelope=(candidate,previewDigest)=>({requestId:randomUUID(),catalog:{candidate,previewDigest,confirmed:true}});
 const p0=await preview(fixture);assert.equal(p0.ready,true);await check(catwrite(envelope(fixture,'0'.repeat(64))),409);
 await check(catread({operation:'search',kind:'prices',query:'Pipe'}),400);await check(catread({operation:'preview',candidate:{...fixture,price:10}}),400);
 const m=envelope(p0.candidate,p0.previewDigest);const mr=await check(catwrite(m),200);const mid=mr.receipt.materialId;
 assert.equal(mr.receipt.entityId,mid);assert.ok(verify(null,Buffer.from(JSON.stringify(mr.receipt)),publicKey,Buffer.from(mr.signature,'base64')));
 const replay=await check(catwrite(m),200);assert.equal(replay.receipt.entityId,mid);await check(catwrite({...m,catalog:{...m.catalog,candidate:{...m.catalog.candidate,name:'Other'}}}),409);
 assert.equal((await check(catread(search),200)).items[0].material_id,mid);
 assert.equal((await preview({...fixture,name:'Synthetic pipe 32',baseUnit:'шт'})).ready,false);
 const alias=await request('/api/estimator/materials/action',{type:'alias_add',requestKey:randomUUID(),payload:{materialId:mid,revision:1,name:'Synthetic alias',evidenceRef:'Synthetic native alias'}},{Origin:base,Cookie:cookie});assert.equal(alias.status,200,JSON.stringify(alias));
 assert.equal((await preview({...fixture,name:'Synthetic alias'})).ready,false);
 const stale=await preview({action:'manufacturer_create',name:'SyntheticCo',evidenceRef:'Synthetic evidence'});
 const brand2=await preview({action:'manufacturer_create',name:'Another Brand',evidenceRef:'Synthetic evidence'});assert.equal(brand2.ready,true);
 await check(catwrite(envelope(brand2.candidate,brand2.previewDigest)),200);await check(catwrite(envelope(stale.candidate,stale.previewDigest)),409);
 const fresh=await preview(stale.candidate);const brand=await check(catwrite(envelope(fresh.candidate,fresh.previewDigest)),200);const makerId=brand.receipt.entityId;
 assert.equal((await preview({...fixture,name:'SyntheticCo distinct valve'})).ready,false);
 const v={action:'variant_create',name:'Synthetic 32 variant',materialId:mid,revision:2,baseUnit:'м',manufacturerId:makerId,evidenceRef:'Synthetic owner confirmation'};
 const vp=await preview(v);assert.equal(vp.ready,true);await check(catwrite(envelope(vp.candidate,vp.previewDigest)),200);
 assert.equal((await preview(v)).ready,false);assert.equal((await preview({...v,baseUnit:'шт'})).ready,false);
 // Unknown brand is explicit and distinct; duplicate on same canonical identity+maker blocked.
 const unknown=await preview({...v,manufacturerId:null});assert.equal(unknown.ready,true);
 const unknownCmd=envelope(unknown.candidate,unknown.previewDigest);await check(catwrite(unknownCmd),200);
 assert.equal(await count('mvp_material_identities'),1);
 assert.equal(await count('mvp_material_variants'),2);assert.equal(await count('mvp_stock_events'),0);
 assert.equal(await count('mvp_material_purchases'),0);assert.equal(await count('mvp_material_price_history'),0);
 assert.equal((await check(catread({operation:'search',kind:'variants',query:'Synthetic',materialId:mid}),200)).items.length,2);
 if(process.env.AI_FEEDBACK_ADAPTER_FILE){
  const {pathToFileURL}=await import('node:url');const localFetch=globalThis.fetch;
  globalThis.fetch=(url,opts)=>{const u=new URL(url);if(u.origin==='https://vbos-clean-mvp-2026.onrender.com'){assert.ok(u.pathname==='/health'||u.pathname.startsWith('/api/assistant/runtime/'));return localFetch(base+u.pathname,opts);}return localFetch(url,opts);};
  try{
   const adapter=(await import(pathToFileURL(process.env.AI_FEEDBACK_ADAPTER_FILE).href)).default;
   const env={AI01_OWNER_EMAIL:'synthetic@example.invalid',AI_RUNTIME_RELEASE:release,AI_RUNTIME_TOKEN:token,AI_RUNTIME_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')};
   const call=(name,args,email='synthetic@example.invalid')=>adapter.fetch(new Request('https://fixture.invalid/mcp',{method:'POST',headers:{'oai-authenticated-user-id':'synthetic-owner','oai-authenticated-user-email':email},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),env);
   const out=async(name,args)=>{const r=await call(name,args);assert.equal(r.status,200);const j=await r.json();assert.equal(j.result.isError,false,JSON.stringify(j));return JSON.parse(j.result.content[0].text);};
   assert.equal((await call('vbos_catalog_materials_read',search,'other@example.invalid')).status,403);
   const material=await out('vbos_catalog_materials_read',{operation:'preview',candidate:{...fixture,name:'Synthetic radiator panel'}});assert.equal(material.ready,true);
   const saved=await out('vbos_catalog_materials_create',{catalog:{candidate:material.candidate,previewDigest:material.previewDigest,confirmed:true}});assert.equal(saved.status,'COMMITTED_VBOS_RUNTIME');
   const receipt=await out('vbos_command_receipt',{requestId:saved.receipt.requestId});assert.equal(receipt.receipt.entityId,saved.receipt.entityId);
   const makerPreview=await out('vbos_catalog_materials_read',{operation:'preview',candidate:{action:'manufacturer_create',name:'MCP Fixture Brand',evidenceRef:'Synthetic owner confirmation'}});
   const makerSaved=await out('vbos_catalog_materials_create',{catalog:{candidate:makerPreview.candidate,previewDigest:makerPreview.previewDigest,confirmed:true}});assert.equal(makerSaved.status,'COMMITTED_VBOS_RUNTIME');
   const vp2=await out('vbos_catalog_materials_read',{operation:'preview',candidate:{action:'variant_create',name:'MCP Fixture panel',materialId:saved.receipt.materialId,revision:1,baseUnit:'м',manufacturerId:makerSaved.receipt.entityId,evidenceRef:'Synthetic owner confirmation'}});
   const vs=await out('vbos_catalog_materials_create',{catalog:{candidate:vp2.candidate,previewDigest:vp2.previewDigest,confirmed:true}});assert.equal(vs.receipt.materialId,saved.receipt.materialId);assert.equal(vs.status,'COMMITTED_VBOS_RUNTIME');
   const vr=await out('vbos_command_receipt',{requestId:vs.receipt.requestId});assert.equal(vr.receipt.entityId,vs.receipt.entityId);
   assert.equal(await count('mvp_stock_events'),0);assert.equal(await count('mvp_material_purchases'),0);

   assert.equal((await out('vbos_catalog_materials_read',{operation:'search',kind:'materials',query:'radiator'})).items.length,1);
   console.log('CATALOG_ACTUAL_MCP_READ_PREVIEW_SIGNED_CREATE_RECEIPT_PASS');
  }finally{globalThis.fetch=localFetch;}
 }
 await check(policy({action:'revoke'}),200);await check(catread(search),403);await check(catwrite(unknownCmd),403);
 console.log('CATALOG_SCOPE_MIGRATION_DUPLICATE_ALIAS_BRAND_UNIT_VARIANT_STALE_REPLAY_REVOKE_NO_PRICE_STOCK_PASS');
 if(process.env.VBOS_FEEDBACK_PERMISSION_BROWSER==='1'){
  const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
  try{for(const width of [375,390]){
   const ctx=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
   const [name,...value]=cookie.split('=');await ctx.addCookies([{name,value:value.join('='),url:base}]);
   const page=await ctx.newPage();await page.goto(base+'/assistant-access');await page.waitForFunction(()=>!document.querySelector('#enable').disabled);
   const box=page.locator('input[name=scope][value=catalog_materials]');assert.equal(await box.isChecked(),false);assert.equal(await page.locator('input[name=scope]').count(),16);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await box.check();await page.locator('input[name=password]').fill(password);
   const granted=page.waitForResponse(r=>r.url().endsWith('/api/assistant-runtime-policy')&&r.request().method()==='POST');await page.locator('#enable').click();assert.equal((await granted).status(),200);
   assert.deepEqual((await policy(undefined)).body.grant.scopes,['catalog_materials']);
   const revoked=page.waitForResponse(r=>r.url().endsWith('/api/assistant-runtime-policy')&&r.request().method()==='POST');await page.locator('#revoke').click();assert.equal((await revoked).status(),200);
   await ctx.close();
  }}finally{await browser.close();}
  console.log('CATALOG_SCOPE_MOBILE_375_390_OPTIN_REVOKE_PASS');
 }
}finally{if(server&&server.exitCode===null)await new Promise(r=>{server.once('exit',r);server.kill();});await db.end();}
