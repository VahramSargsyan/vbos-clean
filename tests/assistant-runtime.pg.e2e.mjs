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
 assert.equal((await policy({action:'revoke'})).status,200);assert.equal((await request(path('worklog'),b('worklog',{...work,startClock:'09:00',endClock:'09:30'}),auth)).status,403);assert.equal(await count('mvp_work_logs'),2);console.log('ALL_FIVE_CREATE_SCOPES_MULTIPLE_WORKLOGS_WITHOUT_RESTART_PASS');

 // Calendar tests use live isolated PostgreSQL and native authenticated/AI entry points.
 const calRead=p=>request('/api/assistant/runtime/schedule-read',p,auth),calWrite=p=>request('/api/assistant/runtime/schedule-update',p,auth);
 const nativeRead=()=>request('/api/orders/calendar-plan?orderId='+orderId,undefined,{Cookie:cookie},'GET');
 const signedCalendar=(result,input)=>{assert.equal(result.status,200,JSON.stringify(result));const raw=result.body.receipt,keys=['version','contract','committed','operation','requestId','requestKey','orderId','planRevision','action','scheduledDays','actualDays','remainingToSchedule','paused','createdAt','release','payloadDigest','keyId'];assert.equal(raw.requestId,input.requestId);assert.equal(raw.orderId,orderId);assert.ok(verify(null,Buffer.from(JSON.stringify(Object.fromEntries(keys.map(k=>[k,raw[k]])))),publicKey,Buffer.from(result.body.signature,'base64')));return raw;};
 const today=new Date(Date.now()+14400000).toISOString().slice(0,10),date=n=>new Date(Date.parse(today+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
 const cbody=(revision,operation,rest={})=>({requestId:randomUUID(),schedule:{orderId,revision,operation,...rest}});
 assert.equal((await calRead({operation:'order',orderId})).status,403);
 const oldCommands=await count('mvp_ai_runtime_commands'),oldGrants=await count('mvp_ai_runtime_grants');
 for(let i=0;i<2;i++)await q(readFileSync(new URL('../migrations/assistant_runtime_schedule_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 assert.equal(await count('mvp_ai_runtime_commands'),oldCommands);assert.equal(await count('mvp_ai_runtime_grants'),oldGrants);
 const calGrant=await policy({action:'enable',scopes:['schedule'],days:1,password});assert.equal(calGrant.status,200,JSON.stringify(calGrant));
 assert.equal((await request('/api/assistant/runtime/lookup',{entity:'order',query:orderId},auth)).status,200);
 assert.equal((await request(path('client'),b('client',{name:'AI TEST not allowed'}),auth)).status,403);
 assert.equal((await request('/api/assistant/runtime/schedule-read',{operation:'order',orderId},{...auth,Origin:base})).status,403);
 const d0=await request('/api/orders/calendar-plan',{orderId,revision:0,operation:'set_days',plannedDays:15,requestKey:randomUUID()},{Origin:base,Cookie:cookie});
 assert.equal(d0.status,200,JSON.stringify(d0));assert.equal(d0.body.plan.plannedDays,15);
 const oldAuto=await calRead({operation:'calendar',viewMode:'week',anchorDate:'2030-03-15'});assert.equal(oldAuto.status,200,JSON.stringify(oldAuto));assert.ok(oldAuto.body.items.some(x=>x.source_kind==='work_order'&&x.order_id===orderId));
 const allocate=cbody(1,'add_dates',{dates:[date(1),date(2),date(7)],startClock:'09:00',endClock:'17:00'});
 const a1=await calWrite(allocate);assert.equal(signedCalendar(a1,allocate).scheduledDays,3);assert.equal(signedCalendar(await calWrite(allocate),allocate).scheduledDays,3);
 let cv=(await calRead({operation:'order',orderId})).body;assert.equal(cv.remainingToSchedule,11); // Existing fixture work on a separate day is counted, not the calendar placeholder.
 assert.equal(cv.items.length,3);assert.deepEqual(cv.items.map(x=>x.date),[date(1),date(2),date(7)]);
 const collision=cbody(cv.revision,'add_dates',{dates:[date(7),date(8)],startClock:'09:00',endClock:'17:00'});assert.equal((await calWrite(collision)).status,409);
 assert.equal((await nativeRead()).body.items.length,3);
 const hiddenAuto=await calRead({operation:'calendar',viewMode:'week',anchorDate:'2030-03-15'});assert.equal(hiddenAuto.status,200,JSON.stringify(hiddenAuto));assert.ok(!hiddenAuto.body.items.some(x=>x.source_kind==='work_order'&&x.order_id===orderId));
 assert.equal(await scalar('SELECT count(*)::int FROM public.mvp_schedule_order_items WHERE order_id=$1',[orderId]),1);
 await q("INSERT INTO public.mvp_schedule_items(start_at,end_at,schedule_date,title) VALUES($1,$2,$3,'Synthetic conflict')",[date(11)+'T10:00:00+04:00',date(11)+'T11:00:00+04:00',date(11)]);
 const conflict=cbody(cv.revision,'add_dates',{dates:[date(10),date(11)],startClock:'09:00',endClock:'17:00'});const conflictResult=await calWrite(conflict);assert.equal(conflictResult.status,409,JSON.stringify(conflictResult));assert.equal(conflictResult.body.error,'CALENDAR_TIME_CONFLICT');assert.equal((await nativeRead()).body.items.length,3);
 const readCal=await calRead({operation:'calendar',anchorDate:date(1),viewMode:'week'});assert.equal(readCal.status,200,JSON.stringify(readCal));assert.ok(readCal.body.items.some(x=>x.order_id===orderId));
 const readCap=await calRead({operation:'capacity',startDate:date(1),durationWorkingDays:1});assert.equal(readCap.status,200,JSON.stringify(readCap));assert.equal(readCap.body.days.find(x=>x.date===date(1)).busy,true);
 const r0=cv.items[0],r1=cv.items[1];const move=cbody(cv.revision,'move',{moves:[{id:r1.id,revision:r1.revision,date:date(4),startClock:'09:00',endClock:'17:00'}]});signedCalendar(await calWrite(move),move);
 // Simulate a known actual work date; do not mark the requested volume complete.
 await q("INSERT INTO public.mvp_work_logs(request_key,day_date,order_id,title,minutes) VALUES($1,$2,$3,'Synthetic worked visit',30)",[randomUUID(),date(1),orderId]);
 cv=(await nativeRead()).body;assert.equal(cv.items.find(x=>x.id===r0.id).workRecorded,true);assert.equal(cv.actualDays,2);
 const prevent=cbody(cv.revision,'cancel',{itemIds:[{id:r0.id,revision:r0.revision}]});assert.equal((await calWrite(prevent)).status,409);
 const pause=cbody(cv.revision,'pause');const paused=signedCalendar(await calWrite(pause),pause);assert.equal(paused.paused,true);
 cv=(await nativeRead()).body;assert.equal(cv.items.find(x=>x.id===r0.id).status,'planned');assert.equal(cv.items.filter(x=>x.status==='cancelled').length,2);assert.equal(cv.futureDays,0);
 const resume=cbody(cv.revision,'resume',{dates:[date(9),date(12)],startClock:'08:30',endClock:'16:30'});signedCalendar(await calWrite(resume),resume);assert.equal((await nativeRead()).body.futureDays,2);
 assert.equal(await count('mvp_orders'),1);assert.equal(await count('mvp_work_logs'),3);assert.equal(await count('mvp_legacy_finance_report'),0);

 const itemBody=(operation,args)=>({requestId:randomUUID(),schedule:{operation,...args}});
 const signedItem=(result,input)=>{assert.equal(result.status,200,JSON.stringify(result));const raw=result.body.receipt,keys=['version','contract','committed','operation','requestId','requestKey','scheduleItemId','itemRevision','action','status','date','startAt','endAt','leadId','createdAt','release','payloadDigest','keyId'];assert.equal(raw.contract,'AI_SCHEDULE_ITEM_RUNTIME_V1');assert.equal(raw.requestId,input.requestId);assert.ok(verify(null,Buffer.from(JSON.stringify(Object.fromEntries(keys.map(k=>[k,raw[k]])))),publicKey,Buffer.from(result.body.signature,'base64')));return raw;};
 const little=itemBody('manual_create',{title:'Synthetic manual task',date:date(13),startClock:'08:00',endClock:'09:00'});
 const littleFirst=signedItem(await calWrite(little),little);assert.equal(signedItem(await calWrite(little),little).scheduleItemId,littleFirst.scheduleItemId);
 const erroneous=itemBody('manual_move',{id:littleFirst.scheduleItemId,revision:99,date:date(15),startClock:'08:00',endClock:'09:00'});assert.equal((await calWrite(erroneous)).status,409);
 const overlapping=itemBody('manual_create',{title:'Conflict',date:date(11),startClock:'10:30',endClock:'11:30'});assert.equal((await calWrite(overlapping)).status,409);
 const otherId=await scalar("SELECT id FROM public.mvp_leads WHERE title='AI TEST Another need'");
 const leadTask=itemBody('lead_task_create',{leadId:otherId,date:date(14),startClock:'08:00',endClock:'09:00'});
 const leadVisit=signedItem(await calWrite(leadTask),leadTask);assert.equal(leadVisit.leadId,otherId);
 assert.equal(await scalar('SELECT status FROM public.mvp_leads WHERE id=$1',[otherId]),'new');
 const closedLeadTask=itemBody('lead_task_create',{leadId:lid,date:date(14),startClock:'09:00',endClock:'10:00'});assert.equal((await calWrite(closedLeadTask)).status,409);
 const leadRead=await calRead({operation:'calendar',anchorDate:date(14),viewMode:'week'});assert.equal(leadRead.status,200,JSON.stringify(leadRead));
 const linked=leadRead.body.items.find(x=>x.id===leadVisit.scheduleItemId);assert.equal(linked.linked_lead_id,otherId);assert.equal(linked.order_id,null);
 const littleMove=itemBody('manual_move',{id:littleFirst.scheduleItemId,revision:littleFirst.itemRevision,date:date(15),startClock:'08:00',endClock:'09:00'});
 const movedItem=signedItem(await calWrite(littleMove),littleMove);assert.equal(movedItem.date,date(15));
 const cancelLittle=itemBody('manual_cancel',{id:movedItem.scheduleItemId,revision:movedItem.itemRevision});assert.equal(signedItem(await calWrite(cancelLittle),cancelLittle).status,'cancelled');
 const todayTask=itemBody('manual_create',{title:'Synthetic completed today',date:today,startClock:'05:00',endClock:'06:00'});
 const todayItem=signedItem(await calWrite(todayTask),todayTask);
 const completeToday=itemBody('manual_complete',{id:todayItem.scheduleItemId,revision:todayItem.itemRevision});assert.equal(signedItem(await calWrite(completeToday),completeToday).status,'completed');
 const progress=await calRead({operation:'calendar',anchorDate:today,viewMode:'month'});assert.equal(progress.status,200,JSON.stringify(progress));
 assert.ok(progress.body.progress.days[today].completed>=1);assert.ok(progress.body.progress.total.rate!==null);
 const oldDay=await calRead({operation:'calendar',anchorDate:date(13),viewMode:'month'});assert.equal(oldDay.body.progress.days[date(13)].moves,1);
 const cancelDay=await calRead({operation:'calendar',anchorDate:date(15),viewMode:'month'});assert.ok(cancelDay.body.progress.days[date(15)].cancelled>=1);
 assert.equal(await count('mvp_orders'),1);assert.equal(await count('mvp_leads'),2);assert.equal(await count('mvp_work_logs'),3);
 console.log('CALENDAR_MANUAL_LEAD_CREATE_MOVE_CANCEL_COMPLETE_PROGRESS_SIGNED_REPLAY_PASS');
 assert.equal((await policy({action:'revoke'})).status,200);assert.equal((await calRead({operation:'order',orderId})).status,403);assert.equal((await calWrite(cbody(cv.revision+1,'pause'))).status,403);
 console.log('CALENDAR_NATIVE_DAYS_AI_DISCONTIGUOUS_MOVE_PAUSE_RESUME_WORKLOG_FACT_SIGNED_GRANT_REVOKE_PASS');
 // A won lead with native conversion linkage, no actual order and no import marker.
 const completedLead=await scalar("INSERT INTO public.mvp_leads(request_key,title,status) VALUES($1,'Synthetic historical handoff','won') RETURNING id",[randomUUID()]);
 await q('INSERT INTO public.mvp_crm_lead_client_links(lead_id,client_id,object_id,request_key) VALUES($1,$2,$3,$4)',[completedLead,cid,oid,randomUUID()]);
 const leadMark=(type,leadId=completedLead,revision=1,headers={Origin:base,Cookie:cookie})=>request('/api/action',{type,payload:{leadId,revision,requestKey:randomUUID()}},headers);
 assert.equal((await leadMark('legacy_lead_complete',completedLead,1,{})).status,401);
 assert.equal((await leadMark('legacy_lead_complete',lid)).status,409);
 const beforeOrders=await count('mvp_orders'),beforeLead=await count('mvp_leads');
 const mark=await leadMark('legacy_lead_complete');assert.equal(mark.status,200,JSON.stringify(mark));assert.equal(mark.body.completed,true);
 assert.equal((await leadMark('legacy_lead_complete')).status,200);
 assert.equal(await scalar('SELECT status FROM public.mvp_leads WHERE id=$1',[completedLead]),'won');
 let state=await request('/api/state',undefined,{Cookie:cookie},'GET');assert.equal(state.status,200,JSON.stringify(state));assert.ok(state.body.legacyLeadCompletion.completedIds.includes(completedLead));
 const nativeNew=await request('/api/action',{type:'order_create',payload:{objectId:oid,leadId:completedLead,title:'Synthetic duplicate',requestKey:randomUUID()}},{Origin:base,Cookie:cookie});assert.equal(nativeNew.status,409,JSON.stringify(nativeNew));assert.match(nativeNew.body.error,/завершена/);
 const restore=await leadMark('legacy_lead_reopen');assert.equal(restore.status,200,JSON.stringify(restore));assert.equal(restore.body.completed,false);
 state=await request('/api/state',undefined,{Cookie:cookie},'GET');assert.ok(!state.body.legacyLeadCompletion.completedIds.includes(completedLead));assert.ok(state.body.legacyLeadCompletion.eligibleIds.includes(completedLead));
 assert.equal(await count('mvp_leads'),beforeLead);assert.equal(await count('mvp_orders'),beforeOrders);
 console.log('LEGACY_LEAD_OWNER_COMPLETION_HISTORY_RESTORE_AND_ORDER_DUPLICATE_GUARD_PASS');


 // Test new scope migration and actual existing OwnerActivity writer, without WorkLog/finance changes.
 await q(readFileSync(new URL('../migrations/0003_owner_activity.sql',import.meta.url),'utf8'));
 const grantBefore=await count('mvp_ai_runtime_grants'),cmdBefore=await count('mvp_ai_runtime_commands');
 for(let i=0;i<2;i++)await q(readFileSync(new URL('../migrations/assistant_runtime_owner_activity_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 assert.equal(await count('mvp_ai_runtime_grants'),grantBefore);assert.equal(await count('mvp_ai_runtime_commands'),cmdBefore);
 const timerRead=p=>request('/api/assistant/runtime/owner-activity-read',p,auth),timerWrite=p=>request('/api/assistant/runtime/owner-activity-update',p,auth);
 assert.equal((await timerRead({})).status,403);
 assert.equal((await policy({action:'enable',scopes:['owner_activity'],days:1,password})).status,200);
 const timerDate=date(-1),timerBody=(operation,rest={})=>({requestId:randomUUID(),owner_activity:{operation,...rest}});
 const getTimer=async(p={})=>{const r=await timerRead(p);assert.equal(r.status,200,JSON.stringify(r));return r.body;};
 const signedTimer=(result,input)=>{assert.equal(result.status,200,JSON.stringify(result));const raw=result.body.receipt,keys=['version','contract','committed','operation','requestId','requestKey','activityId','revision','action','status','startAt','endAt','durationMinutes','totalDurationMinutes','splitCount','createdAt','release','payloadDigest','keyId'];assert.equal(raw.requestId,input.requestId);assert.equal(raw.action,input.owner_activity.operation);assert.ok(verify(null,Buffer.from(JSON.stringify(Object.fromEntries(keys.map(k=>[k,raw[k]])))),publicKey,Buffer.from(result.body.signature,'base64')));return raw;};
 const logsBefore=await count('mvp_work_logs'),financeBefore=await count('mvp_legacy_finance_report');
 assert.equal((await timerWrite(timerBody('archive',{id:randomUUID(),revision:1}))).status,400);
 assert.equal((await timerWrite(timerBody('start',{activityClass:'ORGANIZATION',startTime:date(1)+'T10:00'}))).status,400);
 assert.equal((await request('/api/assistant/runtime/owner-activity-read',{}, {...auth,Origin:base})).status,403);
 assert.equal((await request('/api/assistant/runtime/schedule-read',{operation:'calendar',anchorDate:today,viewMode:'week'},auth)).status,403);
 const start=timerBody('start',{activityClass:'ORGANIZATION',summary:'Synthetic admin work',startTime:timerDate+'T23:50'});
 const started=signedTimer(await timerWrite(start),start);assert.equal(started.revision,1);
 assert.equal(signedTimer(await timerWrite(start),start).activityId,started.activityId);
 assert.equal((await getTimer()).active.id,started.activityId);
 assert.equal((await timerWrite(timerBody('start',{activityClass:'BUSINESS_SYSTEM',summary:'Synthetic duplicate active'}))).status,409);
 const before=(await getTimer()).active;
 const stop=timerBody('stop',{id:before.id,revision:before.revision,endTime:today+'T00:10'});
 const stopped=signedTimer(await timerWrite(stop),stop);assert.equal(stopped.totalDurationMinutes,20);assert.equal(stopped.splitCount,1);assert.equal((await getTimer()).active,null);
 assert.equal((await getTimer({date:timerDate})).items[0].duration_minutes,10);
 const correction=timerBody('update',{id:started.activityId,revision:stopped.revision,activityClass:'ORGANIZATION',summary:'Synthetic admin work corrected',notes:'',startTime:timerDate+'T23:45',endTime:today+'T00:00'});
 // Existing native boundary permits midnight of next day for one segment.
 const edited=signedTimer(await timerWrite(correction),correction);assert.equal(edited.durationMinutes,15);assert.equal(edited.revision,3);
 assert.equal((await timerWrite(timerBody('update',{...correction.owner_activity,revision:2}))).status,409);
 const receipt=await request('/api/assistant/runtime/receipt',{requestId:correction.requestId},auth);signedTimer(receipt,correction);
 assert.equal(await count('mvp_work_logs'),logsBefore);assert.equal(await count('mvp_legacy_finance_report'),financeBefore);assert.equal(await count('mvp_owner_activities'),2);
 const nowStart=timerBody('start',{activityClass:'BUSINESS_SYSTEM',summary:'Synthetic immediate timer'});
 const startedNow=signedTimer(await timerWrite(nowStart),nowStart);assert.equal(startedNow.status,'active');assert.ok(Math.abs(Date.now()-Date.parse(startedNow.startAt))<120000);
 const current=(await getTimer()).active;const correctedStart=new Date(Date.now()+14400000-120000).toISOString().slice(0,16);
 const activeCorrection=timerBody('update',{id:current.id,revision:current.revision,activityClass:current.activity_class,summary:current.summary,notes:current.notes,startTime:correctedStart});
 const fixed=signedTimer(await timerWrite(activeCorrection),activeCorrection);assert.equal(fixed.status,'active');
 const stopNow=timerBody('stop',{id:fixed.activityId,revision:fixed.revision});
 const nowStopped=signedTimer(await timerWrite(stopNow),stopNow);assert.equal(nowStopped.status,'completed');assert.ok(nowStopped.durationMinutes>=2);assert.ok(Math.abs(Date.now()-Date.parse(nowStopped.endAt))<120000);
 assert.equal((await getTimer()).active,null);
 // Link the existing single timer to a real lead; persist history across midnight and lead status.
 assert.equal((await timerWrite(timerBody('start',{activityClass:'ORGANIZATION',leadId:randomUUID(),startTime:timerDate+'T20:00'}))).status,400);
 assert.equal((await getTimer()).active,null);
 const leadStart=timerBody('start',{activityClass:'ORGANIZATION',leadId:lid,summary:'Synthetic inspection',startTime:timerDate+'T21:50'});
 const leadStarted=signedTimer(await timerWrite(leadStart),leadStart);
 assert.equal((await getTimer({leadId:lid})).active.related_entity_id,lid);
 assert.equal((await getTimer({leadId:lid})).leadSummary.minutes,0);
 const leadStop=timerBody('stop',{id:leadStarted.activityId,revision:1,endTime:today+'T00:10'});
 const leadStopped=signedTimer(await timerWrite(leadStop),leadStop);assert.equal(leadStopped.totalDurationMinutes,140);assert.equal(leadStopped.splitCount,1);
 const leadSum=(await getTimer({leadId:lid})).leadSummary;
 assert.equal(leadSum.minutes,140);assert.equal(leadSum.records,2);
 assert.ok(leadSum.items.every(x=>x.related_entity_type==='Lead'&&x.related_entity_id===lid));
 const correctionLinked=timerBody('update',{id:leadStarted.activityId,revision:2,activityClass:'ORGANIZATION',summary:'Synthetic measurement',notes:'',startTime:timerDate+'T22:00',endTime:today+'T00:00'});
 signedTimer(await timerWrite(correctionLinked),correctionLinked);
 assert.equal((await getTimer({leadId:lid})).leadSummary.minutes,130);
 await q("UPDATE public.mvp_leads SET status='lost' WHERE id=$1",[lid]);
 assert.equal((await getTimer({leadId:lid})).leadSummary.minutes,130);
 const native=(await request('/api/owner-activity?leadId='+lid,undefined,{Cookie:cookie},'GET')).body;
 assert.equal(native.leadSummary.minutes,130);
 assert.equal((await timerRead({leadId:randomUUID()})).status,404);
 const otherLeadTimeId=await scalar("SELECT id FROM public.mvp_leads WHERE id<>$1 ORDER BY id LIMIT 1",[lid]);
 const reassign=timerBody('update',{...correctionLinked.owner_activity,revision:3,leadId:otherLeadTimeId});
 signedTimer(await timerWrite(reassign),reassign);
 assert.equal((await getTimer({leadId:lid})).leadSummary.minutes,10);
 assert.equal((await getTimer({leadId:otherLeadTimeId})).leadSummary.minutes,120);
 assert.equal(await count('mvp_work_logs'),logsBefore);assert.equal(await count('mvp_legacy_finance_report'),financeBefore);
 console.log('LEAD_TIME_SINGLE_COUNTER_MIDNIGHT_TOTAL_LOST_AND_CORRECTION_PASS');
 assert.equal((await policy({action:'revoke'})).status,200);assert.equal((await timerRead({})).status,403);assert.equal((await timerWrite(timerBody('start',{activityClass:'ORGANIZATION'}))).status,403);
 console.log('BUSINESS_TIMER_SCOPE_NATIVE_START_STOP_MIDNIGHT_EDIT_RECEIPT_DUPLICATE_REVOKE_PASS');

 // Daily A1 native writer, isolated scope; only one row, signed receipt, explicit completion.
 for(let i=0;i<2;i++)await q(readFileSync(new URL('../migrations/assistant_runtime_a1_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 const a1Date=date(0),a1Id='DA1-'+a1Date,a1Read=(input={date:a1Date})=>request('/api/assistant/runtime/a1-read',input,auth),a1Update=input=>request('/api/assistant/runtime/a1-update',input,auth);
 const makeA1=(operation,rest)=>({requestId:randomUUID(),a1:{operation,date:a1Date,...rest}});
 assert.equal((await a1Read()).status,403);
 assert.equal((await policy({action:'enable',scopes:['a1'],days:1,password})).status,200);
 assert.equal((await a1Read()).body.item,null);
 assert.equal((await request('/api/assistant/runtime/a1-read',{date:a1Date},{...auth,Cookie:cookie})).status,403);
 assert.equal((await a1Read({date:'2026-02-30'})).status,400);
 const create=makeA1('create',{revision:0,goal:'Fixture: measure time',reason:'Fixture reason',notes:''});
 const checkA1=(r,expected,status,rev,outcome)=>{assert.equal(r.status,200,JSON.stringify(r));const keys=['version','contract','committed','operation','requestId','requestKey','a1Id','date','revision','action','status','outcome','createdAt','release','payloadDigest','keyId'];const receipt=Object.fromEntries(keys.map(k=>[k,r.body.receipt[k]]));assert.equal(receipt.a1Id,a1Id);assert.equal(receipt.requestId,expected.requestId);assert.equal(receipt.status,status);assert.equal(receipt.revision,rev);assert.equal(receipt.outcome,outcome);assert.ok(verify(null,Buffer.from(JSON.stringify(receipt)),publicKey,Buffer.from(r.body.signature,'base64')));};
 checkA1(await a1Update(create),create,'open',1,'');
 checkA1(await a1Update(create),create,'open',1,'');
 assert.equal((await a1Read()).body.item.goal,create.a1.goal);
 assert.equal((await a1Update(makeA1('create',{revision:0,goal:'Unexpected overwrite',reason:'different'}))).status,409);
 assert.equal((await a1Update(makeA1('create',{revision:1,goal:'Unexpected edit',reason:'different'}))).status,400);
 assert.equal((await a1Update(makeA1('complete',{revision:2,id:a1Id,outcome:'COMPLETED'}))).status,409);
 const complete=makeA1('complete',{revision:1,id:a1Id,outcome:'COMPLETED',outcomeNote:'Owner confirmed fixture'});
 checkA1(await a1Update(complete),complete,'completed',2,'COMPLETED');
 checkA1(await request('/api/assistant/runtime/receipt',{requestId:complete.requestId},auth),complete,'completed',2,'COMPLETED');
 assert.equal((await a1Read()).body.item.outcome_note,'Owner confirmed fixture');
 assert.equal(await scalar('SELECT count(*)::int FROM public.mvp_daily_a1 WHERE day_date=$1::date',[a1Date]),1);
 assert.equal((await a1Update(makeA1('reopen',{revision:2,id:a1Id}))).status,400);
 assert.equal((await timerRead({})).status,403);assert.equal(await count('mvp_work_logs'),logsBefore);assert.equal(await count('mvp_legacy_finance_report'),financeBefore);
 assert.equal((await policy({action:'revoke'})).status,200);assert.equal((await a1Read()).status,403);
 console.log('A1_NATIVE_CREATE_COMPLETE_SCOPE_DUPLICATE_STALE_REVISION_SIGNED_RECEIPT_REVOKE_PASS');
 if(process.env.AI_LEAD_TIME_BROWSER==='1'){const {checkLeadOwnerActivityMobile}=await import('./lead-owner-activity.browser.mjs');const browserLead=await scalar("SELECT id FROM public.mvp_leads WHERE title='AI TEST Another need' LIMIT 1");await checkLeadOwnerActivityMobile({base,owner,password,leadId:browserLead});}
 if(process.env.AI_RUNTIME_BROWSER==='1'){const {checkOwnerActivityMobile}=await import('./owner-activity-runtime.browser.mjs');await checkOwnerActivityMobile({base,owner,password});const {checkRuntimeMobile}=await import('./assistant-runtime.browser.mjs');await checkRuntimeMobile({base,owner,password});const {checkCalendarMobile}=await import('./order-calendar-browser.mjs');await checkCalendarMobile({base,owner,password,orderId,date,completedLead});}

}finally{if(server&&server.exitCode===null)await new Promise(r=>{server.once('exit',r);server.kill();});await db.end();}
