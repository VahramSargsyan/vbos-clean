// Local disposable PG17 only. Based on PR #48 comment 7659024001.
// Node 24, npm install --no-save --package-lock=false --ignore-scripts playwright@1.62.1
// Put PostgreSQL 17 tools on PATH. Use a fresh loopback-only cluster on 5432,
// with disposable postgres role and local trust. Export PGHOST=127.0.0.1 PGUSER=postgres.
// createdb vbos_material_ci (leave vbos_recovery_restored absent).
// Set TEST_DATABASE_URL to the synthetic src constant below. No hosted credentials.
// Check out 8e04d56371ac9bbd3394237bb36ceb4c83cb7931 in ../fallback with dependencies.
// Optional CHROMIUM_PATH defaults to /usr/bin/chromium. Run from candidate root:
// node tests/estimator-templates.browser.pg.e2e.mjs
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createHash,randomUUID,webcrypto} from 'node:crypto';
import {once} from 'node:events';
import {Client} from 'pg';
import {prepareCombinedEstimateCandidate,combinedRowCardKey,combinedRowOriginal} from '../estimate-combined-contract.mjs';
import {prepareCatalogMaterialAppend} from '../public/estimate-combined-projection.mjs';
const src='postgresql://postgres:synthetic_recovery_only@127.0.0.1:5432/vbos_material_ci';
const target='postgresql://postgres:synthetic_recovery_only@127.0.0.1:5432/vbos_recovery_restored';
assert.equal(process.env.TEST_DATABASE_URL,src);
assert.equal(process.env.PGHOST,'127.0.0.1');
const root=resolve('.'),fallback=resolve('../fallback');
const base='http://127.0.0.1:34271';
const claim='CI-ONLY-SYNTHETIC-RECOVERY-ACTIVATION';
const cookieKey='CI-ONLY-SYNTHETIC-RECOVERY-HMAC-KEY-'+randomUUID();
const sha=x=>createHash('sha256').update(x).digest('hex');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const migration=n=>read('migrations/'+n);
const client=connectionString=>new Client({connectionString,ssl:false});
const sleep=n=>new Promise(r=>setTimeout(r,n));
let db=client(src),server,cookie='';
async function request(path,payload,auth=true){
 const r=await fetch(base+path,{method:payload===undefined?'GET':'POST',headers:{...(auth&&cookie?{Cookie:cookie}:{}),...(payload===undefined?{}:{'Content-Type':'application/json',Origin:base})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
async function stop(){if(!server)return;const s=server;server=undefined;if(s.exitCode===null&&s.signalCode===null){const closed=once(s,'exit');s.kill('SIGTERM');await Promise.race([closed,sleep(2500)]);if(s.exitCode===null&&s.signalCode===null){s.kill('SIGKILL');await closed;}}}
async function start(dir,url){
 assert.ok([src,target].includes(url));
 server=spawn(process.execPath,[resolve(dir,'server.mjs')],{cwd:dir,env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:url,COOKIE_KEY:cookieKey,CLAIM_TOKEN_SHA256:sha(claim),PORT:'34271',ALLOWED_ORIGIN:base},stdio:['ignore','ignore','ignore']});
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('RECOVERY_SERVER_EXIT');try{const h=await request('/health');if(h.status===200&&h.body.ok)return;}catch{}await sleep(125);}
 throw Error('RECOVERY_SERVER_NOT_READY');
}
async function q(sql,params=[]){return (await db.query(sql,params)).rows;}
function pgTool(args,input){const r=spawnSync(args[0],args.slice(1),{env:{PATH:process.env.PATH,PGHOST:'127.0.0.1',PGPORT:'5432'},input,maxBuffer:32*1024*1024});if(r.status!==0)throw Error('LOCAL_POSTGRES_TOOL_FAILED '+args[0]);return r.stdout;}
const ident=s=>'"'+s.replaceAll('"','""')+'"';
async function fingerprint(){
 const result={tables:[],sequences:[]};
 for(const {schemaname,tablename} of await q("SELECT schemaname,tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_%' ORDER BY 1,2")){
  const rows=await q('SELECT to_jsonb(t)::text AS row FROM '+ident(schemaname)+'.'+ident(tablename)+' t ORDER BY to_jsonb(t)::text COLLATE "C"');
  result.tables.push([schemaname,tablename,rows.length,sha(JSON.stringify(rows))]);
 }
 for(const {schemaname,sequencename} of await q("SELECT schemaname,sequencename FROM pg_sequences WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1,2")){
  const value=await q('SELECT last_value::text,is_called FROM '+ident(schemaname)+'.'+ident(sequencename));result.sequences.push([schemaname,sequencename,value]);
 }
 return result;
}
const schemaDump=name=>pgTool(['pg_dump','-U','postgres','--schema-only',name]).toString().split('\n').filter(x=>!/^\\(un)?restrict /.test(x)).join('\n');
async function importPacket(kind,packet,count,table,id){
 const prefix=kind==='materials'?'/api/estimator/materials/import/':'/api/masters/services/import/';
 const before=await q('SELECT * FROM '+table+' ORDER BY '+id);
 const preview=await request(prefix+'preview',{packet});assert.equal(preview.status,200,preview.body.error);
 assert.equal(preview.body.rows.filter(x=>x.status==='new').length,count);
 assert.deepEqual(await q('SELECT * FROM '+table+' ORDER BY '+id),before);
 const confirm={packet,previewDigest:preview.body.previewDigest,selected:packet.rows.map((_,i)=>i)};
 const saved=await request(prefix+'confirm',confirm);assert.equal(saved.status,200,saved.body.error);assert.equal(saved.body.receipt.count,count);
 const after=await q('SELECT * FROM '+table+' ORDER BY '+id);
 assert.equal(after.length,before.length+count);
 const byId=new Map(after.map(r=>[r[id],r]));for(const row of before)assert.deepEqual(byId.get(row[id]),row);
 assert.deepEqual((await request(prefix+'confirm',confirm)).body,saved.body);
 assert.deepEqual(await q('SELECT * FROM '+table+' ORDER BY '+id),after);
 return after.filter(r=>!before.some(x=>x[id]===r[id]));
}
try{
 await db.connect();
 const boundary=(await q("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n"))[0];
 assert.equal(boundary.db,'vbos_material_ci');assert.equal(boundary.n,0);assert.ok(boundary.version>=170000&&boundary.version<180000);
 // Reuse exact canonical E2E preparation and seed from pinned tests/e2e.mjs.
 {const database=db;
 await database.query(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 const v10Provenance=readFileSync(new URL('../migrations/0008_v10_legacy_provenance.sql',import.meta.url),'utf8');
 await database.query(v10Provenance);await database.query(v10Provenance);
 assert.equal((await database.query("SELECT to_regclass('public.mvp_legacy_import_map') IS NOT NULL AS present")).rows[0].present,true);
 console.log('V10_GOOGLE_LEGACY_ID_PROVENANCE_ADDITIVE_SCHEMA_TWICE_PASS');
 const a1Migration=readFileSync(new URL('../migrations/0001_daily_a1.sql',import.meta.url),'utf8');
 await database.query(a1Migration);
 await database.query(a1Migration);
 const a1Schema=await database.query("SELECT (to_regclass('public.mvp_daily_a1') IS NOT NULL) AS goal_table,(to_regclass('public.mvp_a1_requests') IS NOT NULL) AS receipt_table");
 assert.equal(a1Schema.rows[0].goal_table,true);
 assert.equal(a1Schema.rows[0].receipt_table,true);
 console.log('V6_A1_ADDITIVE_IDEMPOTENT_SCHEMA_REHEARSAL_PASS');
 const pSchema=readFileSync(new URL('../migrations/0002_object_presence.sql',import.meta.url),'utf8');
 await database.query(pSchema);
 await database.query(pSchema);
 const pSchemaCheck=await database.query("SELECT to_regclass('public.mvp_object_presence') IS NOT NULL AS visits, to_regclass('public.mvp_presence_requests') IS NOT NULL AS receipts");
 assert.equal(pSchemaCheck.rows[0].visits,true);
 assert.equal(pSchemaCheck.rows[0].receipts,true);
 console.log('V7_OBJECT_PRESENCE_ADDITIVE_SCHEMA_IDEMPOTENCE_PASS');
 const ownerSchema=readFileSync(new URL('../migrations/0003_owner_activity.sql',import.meta.url),'utf8');
 await database.query(ownerSchema);await database.query(ownerSchema);
 const ownerSchemaCheck=await database.query("SELECT to_regclass('public.mvp_owner_activities') IS NOT NULL AS activities,to_regclass('public.mvp_owner_activity_requests') IS NOT NULL AS receipts");
 assert.equal(ownerSchemaCheck.rows[0].activities,true);
 assert.equal(ownerSchemaCheck.rows[0].receipts,true);
 console.log('V8_OWNER_ACTIVITY_SCHEMA_REHEARSED_TWICE_PASS');
 const scheduleSql=readFileSync(new URL('../migrations/0004_schedule_manual.sql',import.meta.url),'utf8');
 await database.query(scheduleSql);await database.query(scheduleSql);
 const scheduleTables=await database.query("SELECT to_regclass('public.mvp_schedule_items') IS NOT NULL AS items,to_regclass('public.mvp_schedule_requests') IS NOT NULL AS receipts");
 assert.equal(scheduleTables.rows[0].items,true);
 assert.equal(scheduleTables.rows[0].receipts,true);
 console.log('V9A_SCHEDULE_ADDITIVE_SQL_REPLAY_TWICE_PASS');
 const autoScheduleSql=readFileSync(new URL('../migrations/0005_schedule_order_sync.sql',import.meta.url),'utf8');
 await database.query(autoScheduleSql);await database.query(autoScheduleSql);
 const autoTables=await database.query("SELECT to_regclass('public.mvp_schedule_order_items') IS NOT NULL AS items,to_regclass('public.mvp_order_schedule_requests') IS NOT NULL AS requests");
 assert.equal(autoTables.rows[0].items,true);
 assert.equal(autoTables.rows[0].requests,true);
 console.log('V9B_AUTO_SCHEDULE_ADDITIVE_SCHEMA_REHEARSED_TWICE_PASS');
 const workerSql=readFileSync(new URL('../migrations/0006_worker_assignments.sql',import.meta.url),'utf8');
 await database.query(workerSql);await database.query(workerSql);
 const workerSchema=await database.query("SELECT to_regclass('public.mvp_workers') IS NOT NULL AS workers,to_regclass('public.mvp_worker_order_assignments') IS NOT NULL AS orders,to_regclass('public.mvp_manual_plan_workers') IS NOT NULL AS plans,to_regclass('public.mvp_worker_requests') IS NOT NULL AS requests");
 assert.deepEqual(workerSchema.rows[0],{workers:true,orders:true,plans:true,requests:true});
 console.log('V9C_WORKER_ASSIGNMENT_ADDITIVE_SQL_TWICE_PASS');
 const workerDaySql=readFileSync(new URL('../migrations/0007_worker_days.sql',import.meta.url),'utf8');
 await database.query(workerDaySql);await database.query(workerDaySql);
 const dayTables=await database.query("SELECT to_regclass('public.mvp_worker_days') IS NOT NULL AS days,to_regclass('public.mvp_worker_day_orders') IS NOT NULL AS orders,to_regclass('public.mvp_worker_day_requests') IS NOT NULL AS receipts");
 assert.deepEqual(dayTables.rows[0],{days:true,orders:true,receipts:true});
 console.log('V9D_WORKER_DAY_SCHEMA_IDEMPOTENCE_TWICE_PASS');
 const workerTaskSql=readFileSync(new URL('../migrations/0009_worker_tasks.sql',import.meta.url),'utf8');
 await database.query(workerTaskSql);await database.query(workerTaskSql);
 const taskTables=await database.query("SELECT to_regclass('public.mvp_worker_tasks') IS NOT NULL AS tasks,to_regclass('public.mvp_worker_task_requests') IS NOT NULL AS receipts");
 assert.deepEqual(taskTables.rows[0],{tasks:true,receipts:true});
 console.log('V9E_WORKER_TASK_SCHEMA_IDEMPOTENCE_TWICE_PASS');

 const benchmarkSchemaSql=readFileSync(new URL('../migrations/0010_benchmark_approvals.sql',import.meta.url),'utf8');
 await database.query(benchmarkSchemaSql);await database.query(benchmarkSchemaSql);
 const v9hSchema=await database.query("SELECT to_regclass('public.mvp_benchmark_proposals') IS NOT NULL AS proposals,to_regclass('public.mvp_benchmark_approvals') IS NOT NULL AS approvals,to_regclass('public.mvp_benchmark_approval_events') IS NOT NULL AS events");
 assert.deepEqual(v9hSchema.rows[0],{proposals:true,approvals:true,events:true});
 console.log('V9H_MANUAL_BENCHMARK_SCHEMA_REPLAY_TWICE_PASS');
 const refSchemaSql=readFileSync(new URL('../migrations/0012_services_masterprices_REFERENCE_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(refSchemaSql);await database.query(refSchemaSql);
 const refTables=await database.query("SELECT to_regclass('public.mvp_service_reference_batches') IS NOT NULL AS batches,to_regclass('public.mvp_services_reference') IS NOT NULL AS services,to_regclass('public.mvp_master_prices_reference') IS NOT NULL AS prices");
 assert.deepEqual(refTables.rows[0],{batches:true,services:true,prices:true});
 console.log('V12_REFERENCE_ADDITIVE_SCHEMA_REPLAY_TWICE_PASS');
 const nativeCloseSql=readFileSync(new URL('../migrations/0013_native_order_close_MANUAL_FINANCE_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(nativeCloseSql);await database.query(nativeCloseSql);
 const nativeCloseSchema=await database.query("SELECT to_regclass('public.mvp_native_client_assessments') IS NOT NULL AS assessments,to_regclass('public.mvp_native_order_close_facts') IS NOT NULL AS facts");
 assert.deepEqual(nativeCloseSchema.rows[0],{assessments:true,facts:true});
 console.log('V13B2_NATIVE_CLOSE_SCHEMA_REPLAY_TWICE_PASS');
 const crm01Sql=readFileSync(new URL('../migrations/0014_crm_lead_conversion_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm01Sql);await database.query(crm01Sql);
 const crmTables=await database.query("SELECT to_regclass('public.mvp_crm_lead_client_links') IS NOT NULL AS links,to_regclass('public.mvp_crm_conversion_requests') IS NOT NULL AS receipts");
 assert.deepEqual(crmTables.rows[0],{links:true,receipts:true});
 assert.equal((await database.query("SELECT public.mvp_crm_phone_canonical('+374 91 234 56 78') phone")).rows[0].phone,'374912345678');
 assert.equal((await database.query("SELECT public.mvp_crm_phone_canonical('091234567') phone")).rows[0].phone,'37491234567');
 console.log('CRM01_LINKS_AND_PHONE_CANONICAL_SCHEMA_REPLAY_TWICE_PASS');
 const crm02Sql=readFileSync(new URL('../migrations/0015_crm_existing_client_intake_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm02Sql);await database.query(crm02Sql);
 assert.equal((await database.query("SELECT to_regclass('public.mvp_crm_lead_intakes') IS NOT NULL AS ready")).rows[0].ready,true);
 console.log('CRM02_EXISTING_CLIENT_INTAKE_SCHEMA_REPLAY_TWICE_PASS');
 const crm15Sql=readFileSync(new URL('../migrations/0023_crm15a_client_profile_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm15Sql);await database.query(crm15Sql);
 const profileCols=(await database.query("SELECT email,address,status,client_tier,referral_status,client_label_note FROM public.mvp_clients LIMIT 0")).fields.map(x=>x.name);
 assert.deepEqual(profileCols,['email','address','status','client_tier','referral_status','client_label_note']);
 console.log('CRM15A_ADDITIVE_CLIENT_PROFILE_SQL_REPLAY_TWICE_PASS');
 const crm05Sql=readFileSync(new URL('../migrations/0016_crm05a_manual_estimate_drafts_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm05Sql);await database.query(crm05Sql);
 const crm05Schema=(await database.query("SELECT to_regclass('public.mvp_estimates') IS NOT NULL AS drafts,to_regclass('public.mvp_estimate_lines') IS NOT NULL AS lines,to_regclass('public.mvp_estimate_versions') IS NOT NULL AS versions,to_regclass('public.mvp_estimate_mutation_requests') IS NOT NULL AS requests")).rows[0];
 assert.deepEqual(crm05Schema,{drafts:true,lines:true,versions:true,requests:true});
 console.log('CRM05A_VERSIONED_ESTIMATE_ADDITIVE_SCHEMA_REPLAY_TWICE_PASS');
 const crm16Sql=readFileSync(new URL('../migrations/0024_crm16a_estimate_handoff_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm16Sql);await database.query(crm16Sql);
 assert.deepEqual((await database.query("SELECT status,work_order_id,accepted_total_amd FROM public.mvp_estimates LIMIT 0")).fields.map(x=>x.name),['status','work_order_id','accepted_total_amd']);
 assert.equal((await database.query("SELECT to_regclass('public.mvp_estimate_handoff_requests') IS NOT NULL AS ready")).rows[0].ready,true);
 console.log('CRM16A_ACCEPTED_ESTIMATE_HANDOFF_ADDITIVE_SQL_REPLAY_TWICE_PASS');
 const crm06Sql=readFileSync(new URL('../migrations/0019_crm06a_interactions_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm06Sql);await database.query(crm06Sql);
 assert.equal((await database.query("SELECT to_regclass('public.mvp_crm_interactions') IS NOT NULL AS ready")).rows[0].ready,true);
 console.log('CRM06A_ADDITIVE_INTERACTION_SCHEMA_TWICE_PASS');
 const crm08Sql=readFileSync(new URL('../migrations/0020_crm08a_next_action_calendar_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm08Sql);await database.query(crm08Sql);
 const crm08Schema=(await database.query("SELECT to_regclass('public.mvp_schedule_lead_items') IS NOT NULL AS plans,to_regclass('public.mvp_crm_reminder_requests') IS NOT NULL AS requests,(SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='mvp_leads' AND column_name IN ('next_action','next_action_at')) AS lead_fields")).rows[0];
 assert.deepEqual(crm08Schema,{plans:true,requests:true,lead_fields:2});
 console.log('CRM08A_ADD_ONLY_SCHEMA_REPLAY_TWICE_PASS');
 const crm10Sql=readFileSync(new URL('../migrations/0021_crm10a_lead_signals_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm10Sql);await database.query(crm10Sql);
 const crm10Schema=(await database.query("SELECT to_regclass('public.mvp_crm_signal_requests') IS NOT NULL AS receipts,(SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='mvp_leads' AND column_name IN ('agreement_stage','source_channel','need_summary')) AS fields")).rows[0];
 assert.deepEqual(crm10Schema,{receipts:true,fields:3});
 console.log('CRM10A_ADDITIVE_SIGNAL_SCHEMA_REPLAY_TWICE_PASS');
 const crm12Sql=readFileSync(new URL('../migrations/0022_crm12a_score_history_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm12Sql);
 const initialEpoch=(await database.query("SELECT schema_version,tracking_since FROM public.mvp_crm_score_history_meta WHERE singleton=true")).rows[0];
 assert.equal(initialEpoch.schema_version,'CRM_SCORE_HISTORY_V1');
 assert.ok(new Date(initialEpoch.tracking_since).getTime()>0);
 await database.query(crm12Sql);
 const replayEpoch=(await database.query("SELECT schema_version,tracking_since FROM public.mvp_crm_score_history_meta WHERE singleton=true")).rows[0];
 assert.deepEqual(replayEpoch,initialEpoch,'Migration replay may not reset tracking epoch');
 assert.equal((await database.query('SELECT count(*)::int n FROM public.mvp_lead_score_snapshots')).rows[0].n,0);
 console.log('CRM12A_ADD_ONLY_HISTORY_SCHEMA_REPLAY_TWICE_TRACKING_EPOCH_STABLE_PASS');
 const crm22Sql=readFileSync(new URL('../migrations/0025_crm22a_lead_transfer_TEST_ONLY.sql',import.meta.url),'utf8');
 await database.query(crm22Sql);await database.query(crm22Sql);
 const transferTable=(await database.query(
  "SELECT to_regclass('public.mvp_crm_lead_transfers') IS NOT NULL AS present")).rows[0].present;
 assert.equal(transferTable,true);
 const transferStatus=(await database.query(
  "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint "+
  "WHERE conrelid='public.mvp_leads'::regclass AND conname='mvp_leads_status_check'")).rows[0].def;
 assert.match(transferStatus,/transferred/);
 console.log('CRM22A_TEST_SQL_0025_IDEMPOTENT_DOUBLE_REPLAY_PASS');
 const crm26Sql=readFileSync(new URL('../migrations/0029_crm26a_legacy_transfer_archive_CANDIDATE.sql',import.meta.url),'utf8');
 await database.query(crm26Sql);await database.query(crm26Sql);
 assert.deepEqual((await database.query("SELECT to_regclass('mvp_history.crm_legacy_lead_transfers') IS NOT NULL AS archive,to_regclass('mvp_history.crm_legacy_transfer_batches') IS NOT NULL AS batches")).rows[0],
  {archive:true,batches:true});
 console.log('CRM26_ARCHIVE_ADD_ONLY_SQL_REPLAY_TWICE_PASS');
 const crm25Sql=readFileSync(new URL('../migrations/0028_crm25a_master_directory_CANDIDATE.sql',import.meta.url),'utf8');
 await database.query(crm25Sql);await database.query(crm25Sql);
 const crm25Schema=(await database.query("SELECT to_regclass('public.mvp_crm_masters') IS NOT NULL AS masters,(SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='mvp_crm_lead_transfers' AND column_name='master_id') AS fkcol")).rows[0];
 assert.deepEqual(crm25Schema,{masters:true,fkcol:1});
 console.log('CRM25_MASTER_SCHEMA_DOUBLE_REPLAY_PASS');
 const objParityMigration=readFileSync(new URL('../migrations/0032_object_card_legacy_parity_CANDIDATE.sql',import.meta.url),'utf8');
 await database.query(objParityMigration);await database.query(objParityMigration);
 const paritySchema=(await database.query(
  "SELECT to_regclass('public.mvp_object_interactions') IS NOT NULL AS contact_table,"+
  "(SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='mvp_objects' AND column_name='object_type') AS type_columns")).rows[0];
 assert.deepEqual(paritySchema,{contact_table:true,type_columns:1});
 console.log('OBJECT_CARD_BATCH2_ADDITIVE_SCHEMA_DOUBLE_REPLAY_PASS');
 // 0033 isolated Order contacts: execute twice, preserving all parent tables.
 const oldOrderRowCount=(await database.query('SELECT count(*)::int n FROM public.mvp_orders')).rows[0].n;
 const oldObjectContacts=(await database.query('SELECT count(*)::int n FROM public.mvp_object_interactions')).rows[0].n;
 const orderContactsMigration=readFileSync(new URL('../migrations/0033_order_contacts_CANDIDATE.sql',import.meta.url),'utf8');
 await database.query(orderContactsMigration);await database.query(orderContactsMigration);
 const orderContactsSchema=(await database.query(
  "SELECT to_regclass('public.mvp_order_interactions') IS NOT NULL AS table_present,"+
  "(SELECT count(*)::int FROM pg_constraint WHERE conrelid='public.mvp_order_interactions'::regclass AND contype='f') AS fk_count,"+
  "(SELECT count(*)::int FROM pg_indexes WHERE tablename='mvp_order_interactions' AND indexname='mvp_order_interactions_order_created_idx') AS index_count")).rows[0];
 assert.deepEqual(orderContactsSchema,{table_present:true,fk_count:1,index_count:1});
 assert.equal((await database.query('SELECT count(*)::int n FROM public.mvp_orders')).rows[0].n,oldOrderRowCount);
 assert.equal((await database.query('SELECT count(*)::int n FROM public.mvp_object_interactions')).rows[0].n,oldObjectContacts);
 console.log('ORDER_CONTACTS_0033_DOUBLE_REPLAY_FK_INDEX_PARENT_PRESERVED_PG_PASS');
 // Full WorkLog 0034: two exact additive rehearsals, with no old rows rewritten.
 const workLogFullSql=readFileSync(new URL('../migrations/0034_full_worklog_parity_CANDIDATE.sql',import.meta.url),'utf8');
 const basicLogsBefore=(await database.query('SELECT count(*)::int n FROM public.mvp_work_logs')).rows[0].n;
 await database.query(workLogFullSql);await database.query(workLogFullSql);
 const detailSchema=(await database.query(
  "SELECT to_regclass('public.mvp_work_log_details') IS NOT NULL AS detail,"+
  "to_regclass('public.mvp_work_log_full_requests') IS NOT NULL AS receipts,"+
  "(SELECT count(*)::int FROM pg_indexes WHERE tablename='mvp_work_log_details' AND indexname='mvp_work_log_details_day_start_idx') AS day_idx")).rows[0];
 assert.deepEqual(detailSchema,{detail:true,receipts:true,day_idx:1});
 assert.equal((await database.query('SELECT count(*)::int n FROM public.mvp_work_logs')).rows[0].n,basicLogsBefore);
 console.log('FULL_WORKLOG_0034_ADDITIVE_SQL_TWICE_PRESERVE_CANONICAL_LOGS_PASS');
 const refBatch='SERVICES_MASTERPRICES_V12_TEST_20261105_R1';
 await database.query("INSERT INTO public.mvp_service_reference_batches(batch_id,source_system,source_modified_at,services_count,prices_count,manifest_sha256,verified_at,status) VALUES ($1,'LEGACY_GOOGLE_VBOS','2026-11-03T19:06:09.263Z',37,1,$2,now(),'VERIFIED')",[refBatch,'fc85e0e51751b50c689fceaba8d6c273706a25e577e798df3e886deef3a8d674']);
 await database.query(`INSERT INTO public.mvp_services_reference(batch_id,service_id,created_at,updated_at,status,category,service_name,default_unit,notes,action_code)
  SELECT $1,'SRV-2026-'||lpad(n::text,4,'0'), '2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','Сантехника',
  'Пробная услуга '||CASE WHEN n IN (3,5,7) THEN n-1 ELSE n END,CASE WHEN n IN (35,36) THEN 'point' ELSE 'item' END,'',CASE WHEN n=37 THEN NULL WHEN n IN (35,36) THEN 'CONNECT' ELSE 'INSTALL' END
  FROM generate_series(1,37) n`,[refBatch]);
 await database.query("INSERT INTO public.mvp_master_prices_reference(batch_id,master_price_id,created_at,updated_at,status,master_id,service_id,price_type,price_from,price_to,currency,unit,valid_from) VALUES ($1,'MPR-2026-0001','2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','MST-2026-0001','SRV-2026-0001','range',3000,5000,'AMD','item','2026-08-16')",[refBatch]);
  await database.query("INSERT INTO public.mvp_crm_masters(source_system,source_master_id,name,status,quality_tier,messenger_type) SELECT 'LEGACY_GOOGLE','MST-2026-'||lpad(n::text,4,'0'),'Synthetic migration master '||n,'active','normal','none' FROM generate_series(1,5) n");
  const msSql=['ms1_masters_services_authority','ms2_services_catalog','ms3_master_prices'].map(name=>readFileSync(new URL('../migrations/'+name+'_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
  await database.query('BEGIN');
  try{for(const sql of msSql)await database.query(sql);await database.query('COMMIT');}catch(err){await database.query('ROLLBACK');throw err;}
  await database.query("UPDATE public.mvp_masters_services_authority SET phase='CLEAN',master_snapshot_hash=$1,dependency_receipt_hash=$2 WHERE id=1",['a'.repeat(64),'b'.repeat(64)]);
 assert.equal((await database.query('SELECT count(*)::int AS n FROM public.mvp_services_catalog')).rows[0].n,37);
 assert.equal((await database.query('SELECT count(*)::int AS n FROM public.mvp_master_prices_catalog')).rows[0].n,1);
 }
for(const [id,name,action,unit] of [['SRV-2026-0063','Монтаж радиатора отопления','MOUNT','item'],['SRV-2026-0081','Установка полотенцесушителя','INSTALL','item'],['SRV-2026-0083','Монтаж тёплого пола','MOUNT','square_meter'],['SRV-2026-0084','Монтаж коллектора отопления','MOUNT','item']])await db.query("INSERT INTO public.mvp_services_catalog(service_id,service_name,category,action_code,default_unit,status) VALUES($1,$2,'Сантехника',$3,$4,'active')",[id,name,action,unit]);
 await db.query("UPDATE public.mvp_services_catalog SET service_name='Установка газового котла' WHERE service_id='SRV-2026-0009'");
 await db.query('UPDATE public.mvp_services_catalog_sequences SET last_value=84 WHERE year=2026');
 for(const name of ['0035_estimator_card_editor_TEST_ONLY.sql','estimator_saved_estimate_service_link_CANDIDATE_TEST_ONLY.sql','0036_estimator_pricebook_TEST_ONLY.sql'])await db.query(migration(name));
 console.log('RECOVERY_CANONICAL_E2E_BOOTSTRAP_MS1_MS2_MS3_PASS');
 await db.query("SET vbos.mat01_rehearsal='on'");
 await db.query(migration('material_catalog_v1_CANDIDATE_TEST_ONLY.sql'));
 await db.query("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('c',64),fence_receipt_sha256=repeat('d',64) WHERE id=1");
 await start(root,src);
 const setup=await request('/api/setup',{claimCode:claim,login:'recovery-ci-owner',password:'synthetic-recovery-ci-password-123'},false);assert.equal(setup.status,201,setup.body.error);cookie=setup.cookie;assert.ok(cookie);
 const oldMat=await request('/api/estimator/materials/action',{type:'material_create',requestKey:randomUUID(),payload:{name:'Synthetic pre-existing fitting',baseUnit:'шт',evidenceRef:'Synthetic recovery fixture'}});assert.equal(oldMat.status,200,oldMat.body.error);
 const leadId=(await q("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Synthetic recovery estimate') RETURNING id",[randomUUID()]))[0].id;
 const draft=await request('/api/action',{type:'estimate_create',payload:{leadId,title:'Synthetic recovery estimate',requestKey:randomUUID()}});assert.equal(draft.status,200,draft.body.error);
 const estimateId=draft.body.item.id;
 const save=(payload,auth=true)=>request('/api/estimates/save',{type:'estimate_save',payload},auth);
 const oldLine={lineKey:randomUUID(),kind:'WORK',description:'Synthetic existing work',quantity:'1.000',unit:'шт',unitPriceAMD:'1000'};
 const seed={estimateId,revision:draft.body.item.revision,title:'Synthetic recovery estimate',notes:'',lines:[oldLine],requestKey:randomUUID()};
 const baseline=await save(seed);assert.equal(baseline.status,200,baseline.body.error);assert.equal(baseline.body.totals.knownTotalAMD,'1000.000');
 const beforeMigration=await fingerprint();
 await db.query('BEGIN');try{await db.query(migration('estimator_heating_v1_CANDIDATE_TEST_ONLY.sql'));await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
 assert.deepEqual(await fingerprint(),beforeMigration);
 await db.query('BEGIN');try{await db.query("SET LOCAL vbos.estimator_capacity_migration='on'");await db.query(migration('estimator_capacity_500_baxi_pending_v1_CANDIDATE.sql'));await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
 assert.deepEqual(await fingerprint(),beforeMigration);
 await db.query('BEGIN');try{await db.query("SET LOCAL vbos.estimator_capacity_migration='on'");await db.query(migration('estimator_capacity_500_baxi_pending_v1_CANDIDATE.sql'));await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
 assert.deepEqual(await fingerprint(),beforeMigration);
 console.log('RECOVERY_INITIAL_ROWS_AND_SEQUENCES_MIGRATION_PARITY_PASS');
 // Disposable fixture only: frozen recipe identities plus exact owner-approved heating bindings.
 const {sourceRecipeRows}=await import('../material-catalog-import.mjs');
 const bindings=[
  ['Угольник 20×20 90°','0019','Угольник Ø20 90°','шт'],
  ['Угольник 20×20 45°','0047','Угольник 20 20 45°','шт'],
  ['Угольник 25×25 90°','0050','Угольник 25 25 90°','шт'],
  ['Угольник 25×25 45°','0051','Угольник 25 25 45°','шт'],
  ['Тройник 25×25×25','0043','Тройник 25 25 25','шт'],
  ['Тройник 25×20×25','0044','Тройник 25 20 25','шт'],
  ['Труба 20','0005','Труба Ø20','м'],
  ['Переход 25×20','0045','Переход 25 20 ППР','шт'],
  ['Прямой переход 20×20 ППР–НР','0042','Переход 20 20 ППР НР','шт'],
  ['Переход 20×20 ППР–НР','0042','Переход 20 20 ППР НР','шт'],
  ['Прямой переход 25×25 ППР–НР','0049','Переход 25 25 ППР НР','шт'],
  ['Фильтр 20','0024','Фильтр Ø20','шт'],
  ["Труба 25","0052","Труба 25 ППР Henco с фольгой","м"],
  ["Фильтр 25","0057","Фильтр 25 25 ВР ВР","шт"],
  ["Вентиль 20×20 ВР–ВР","0023","Вентиль Ø20 ВР","шт"],
  ["Вентиль 25×25 ВР–ВР","0056","Вентиль джакомини 25 25 ВР ВР","шт"],
  ["Комплект радиатора","0068","Комплект крепления радиаторов 20","шт"],
  ["Американка 20×20 ППР–ВР гайковая","0027","Американка Ø20","шт"],
  ["Американка 25×25 ППР–ВР гайковая","0030","Американка 25 25 ППР ВР","шт"]
 ];
 if(process.env.MAGISTRALS_ONLY==='1'||process.env.COMPACT_ALL_MODES_ONLY==='1'||process.env.CLIENT_EXPORT_ONLY==='1')bindings.push(
  ['Угольник Ø50 90°','0012','Угольник Ø50 90°','шт'],
  ['Угольник Ø50 45°','0013','Угольник Ø50 45°','шт'],
  ['Угольник Ø110 45°','0028','Угольник Ø110 45°','шт'],
  ['Угольник 110 110 90°','0062','Угольник 110 110 90°','шт']);
 const identities=new Map();
 for(const [,suffix,name,unit] of bindings)identities.set(JSON.stringify([name,unit]),'MAT-2026-'+suffix);
 for(const [key,id] of identities){const [name,unit]=JSON.parse(key);await db.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,status,origin) VALUES($1,$2,$3,'active','SYNTHETIC_CI')",[id,name,unit]);}
 let index=0;
 for(const row of sourceRecipeRows()){
  const key=JSON.stringify([row.name,row.unit]);let id=identities.get(key);
  if(!id){id='MAT-2099-'+String(1000+identities.size);identities.set(key,id);await db.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,status,origin) VALUES($1,$2,$3,'active','SYNTHETIC_CI')",[id,row.name,row.unit]);}
  const ref='CI:'+ ++index;
  await db.query("INSERT INTO public.mvp_material_source_refs(ref_id,material_id,base_unit,original_card_key,card_key,source_line_id,original_name,section,quantity,recipe_blob) VALUES($1,$2,$3,$4,$4,$1,$5,$6,$7,$8)",[ref,id,row.unit,row.cardKey,row.name,row.section,row.quantity,'aaf74d00f5beff8861aeef668aab96d494b3b5a2']);
 }
 assert.equal(index,84);
 await db.query("INSERT INTO public.mvp_material_sequences(year,last_value) VALUES(2026,68) ON CONFLICT(year) DO UPDATE SET last_value=greatest(mvp_material_sequences.last_value,68)");
 console.log('SYNTHETIC_FROZEN_RECIPE_LINKS_84_PASS');
 const materials=await importPacket('materials',JSON.parse(read('docs/product/heating-v1/materials-create-candidate.json')),22,'public.mvp_material_identities','material_id');
 const newServices=await importPacket('services',JSON.parse(read('docs/product/heating-v1/services-create-candidate.json')),2,'public.mvp_services_catalog','service_id');
 console.log('RECOVERY_SAME_DB_EXACT_22_MATERIAL_2_SERVICE_HTTP_IMPORT_PASS');
 if(process.env.ROOM_GROUPING_ONLY==='1'){
  const {qualifyRoomGrouping}=await import('./estimator-room-grouping.browser.mjs');
  await qualifyRoomGrouping({db,q,request,base,migration});
 }else if(process.env.CLIENT_EXPORT_ONLY==='1'){
  const {qualifyClientExcelExport}=await import('./estimator-client-export.browser.mjs');
  const sewerPipes=await importPacket('materials',JSON.parse(read('docs/product/magistrals-v1/materials-create-candidate.json')),2,'public.mvp_material_identities','material_id');
  await qualifyClientExcelExport({db,q,request,base,migration,sewerPipes});
 }else if(process.env.COMPACT_ALL_MODES_ONLY==='1'){
  const {qualifyCompactAllModes}=await import('./estimator-magistrals.browser.mjs');
  const sewerPipes=await importPacket('materials',JSON.parse(read('docs/product/magistrals-v1/materials-create-candidate.json')),2,'public.mvp_material_identities','material_id');
  await qualifyCompactAllModes({db,q,request,base,migration,sewerPipes,estimateId});
 }else if(process.env.MAGISTRALS_ONLY==='1'){
  const {qualifyMagistrals}=await import('./estimator-magistrals.browser.mjs');
  const sewerPipes=await importPacket('materials',JSON.parse(read('docs/product/magistrals-v1/materials-create-candidate.json')),2,'public.mvp_material_identities','material_id');
  assert.deepEqual(sewerPipes.map(x=>x.name).sort(),['Труба канализационная Ø110','Труба канализационная Ø50']);
  assert.ok(sewerPipes.every(x=>x.status==='active'&&x.system_code==='SEWER'&&x.product_type==='PIPE'&&x.base_unit==='м'));
  console.log('MAGISTRALS_SEWER_CANONICAL_IMPORT_TWO_ROWS_REPLAY_EXISTING_UNCHANGED_PASS');
  const currentPipes={version:1,operation:'materials.create',rows:[...['32','40'].map(d=>({name:'Труба канализационная Ø'+d,baseUnit:'м',systemCode:'SEWER',productType:'PIPE',evidenceRef:'Synthetic copy of accepted V1 catalog'})),...['32','40','50'].map(d=>({name:'Труба водопроводная Ø'+d,baseUnit:'м',systemCode:'WATER',productType:'PIPE',evidenceRef:'Synthetic copy of accepted V1 catalog'}))]};
  const otherPipes=await importPacket('materials',currentPipes,5,'public.mvp_material_identities','material_id');
  const v2Materials=await importPacket('materials',JSON.parse(read('docs/product/magistrals-v2/materials-create-candidate.json')),12,'public.mvp_material_identities','material_id');
  console.log('MAGISTRALS_V2_12_ROW_IMPORT_PREVIEW_REPLAY_EXISTING_UNCHANGED_PASS');
  const result=await qualifyMagistrals({db,q,request,base,migration,estimateId,sewerPipes,otherPipes,v2Materials,materials});
  if(process.env.MAGISTRALS_ROLLBACK_ROOT){
   const rollbackRoot=resolve(process.env.MAGISTRALS_ROLLBACK_ROOT);
   const rev=spawnSync('git',['-C',rollbackRoot,'rev-parse','HEAD'],{encoding:'utf8'});
   assert.equal(rev.stdout.trim(),'15c3a1fe060fee5eb710e9a7a714a50b511f8152');
   await stop();await start(rollbackRoot,src);
   const priorEstimate=await request('/api/estimates?leadId='+result.lead);
   assert.equal(priorEstimate.status,200);assert.ok(priorEstimate.body.lines.some(x=>x.description.includes('Монтаж магистрали')));
   const priorTemplate=await request('/api/estimator/templates');
   assert.deepEqual(priorTemplate.body.items.find(x=>x.id===result.item.id),result.item);
   assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[result.newId]),result.historic);
   console.log('MAGISTRALS_PRIOR_EXACT_SOURCE_READ_ONLY_DATA_PRESERVATION_PASS');
  }
 }else{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 try{
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  async function login(context){
   assert.equal((await context.cookies()).length,0);
   const response=await context.request.post(base+'/api/login',{headers:{Origin:base},data:{login:'recovery-ci-owner',password:'synthetic-recovery-ci-password-123'}});
   assert.equal(response.status(),200);
   const cookies=await context.cookies();assert.equal(cookies.length,1);
   return sha(cookies[0].value);
  }
  const freshLead=(await q("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Template UI') RETURNING id",[randomUUID()]))[0].id;
  const mobile=await login(ctx);
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',err=>errors.push(String(err)));
  async function nav(){await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator('#menuToggle').waitFor({state:'visible'});await page.locator('#menuToggle').click();const toolsGroup=page.locator('details.nav-group').filter({has:page.locator('summary').getByText('Инструменты',{exact:true})});if(!await toolsGroup.evaluate(x=>x.open))await toolsGroup.locator('summary').click();await page.locator('[data-tab="estimator"]').click();await page.locator('[data-pw-domain="heating"]').waitFor({state:'visible'});}
  async function decide(p,selector,answer,pattern){
   const dialog=p.waitForEvent('dialog');
   const click=p.locator(selector).click();
   const d=await dialog;
   const message=d.message();
   if(answer===false)await d.dismiss();else await d.accept(typeof answer==='string'?answer:undefined);
   await click;assert.match(message,pattern);
  }
  const templatePath='/api/estimator/templates';
  const historyBefore=await q('SELECT * FROM public.mvp_estimate_versions ORDER BY estimate_id,revision');
  const initial=await fingerprint();
  assert.equal((await request(templatePath)).status,503);
  await db.query(migration('estimator_templates_v1_CANDIDATE.sql'));
  await db.query(migration('estimator_templates_v1_CANDIDATE.sql'));
  const afterMigration=await fingerprint();
  assert.deepEqual(afterMigration.tables.filter(x=>!x[1].startsWith('mvp_estimator_template')),initial.tables);
  assert.deepEqual(afterMigration.sequences,initial.sequences);
  assert.equal((await request(templatePath,undefined,false)).status,401);
  await nav();
  const pick=page.locator('[data-pw-pick="WC"]');await pick.check();
  await page.locator('[data-pw-qty="WC"]').fill('2');
  await page.locator('[data-pw-domain="heating"]').click();
  await page.locator('[name="heatQty_BAXI"]').fill('1');
  await page.locator('[data-pw-next]').click();
  await page.locator('#pwConfig').waitFor();
  const createResponse=page.waitForResponse(r=>r.url().endsWith(templatePath)&&r.request().method()==='POST');
  page.once('dialog',d=>d.accept('Synthetic template'));
  await page.locator('[data-template-action="create"]').click();
  assert.equal((await createResponse).status(),200);
  let items=(await request(templatePath)).body.items;assert.equal(items.length,1);
  const item=items[0];assert.equal(item.configuration.cards.WC.quantity,'2');assert.equal(item.configuration.heatSelection.counts.BAXI,1);
  let historyAfter;
  const ctx2=await browser.newContext({viewport:{width:1280,height:800}});
  try{
   assert.notEqual(await login(ctx2),mobile);
   const p2=await ctx2.newPage();p2.setDefaultTimeout(5000);p2.on('pageerror',err=>errors.push(String(err)));await p2.goto(base);await p2.locator('#menuToggle').click();
   const g=p2.locator('details.nav-group').filter({has:p2.locator('summary').getByText('Инструменты',{exact:true})});if(!await g.evaluate(x=>x.open))await g.locator('summary').click();
   await p2.locator('[data-tab="estimator"]').click();
   await p2.locator('[data-pw-pick="WC"]').check();
   await p2.locator('[data-pw-qty="WC"]').fill('3');
   await p2.locator('[data-template-action="list"]').click();
   await p2.locator('[data-template-action="apply"]').waitFor();
   await decide(p2,'[data-template-action="apply"]',false,/Заменить/);
   assert.equal(await p2.locator('[data-pw-qty="WC"]').inputValue(),'3');
   await decide(p2,'[data-template-action="apply"]',true,/Заменить/);
   await p2.locator('#pwConfig').waitFor();assert.match(await p2.locator('[data-pw-actions="WC"]').innerText(),/2/);
   await p2.locator('[data-pw-calculate]').click();await p2.locator('#combinedQuoteEditor').waitFor();
   assert.deepEqual((await request(templatePath)).body.items,[item]);
   console.log('INDEPENDENT_LOGIN_APPLY_PASS');
   await p2.selectOption('#estimatorLeadId',String(freshLead));
   await p2.click('[data-estimator-bind]');
   await p2.click('[data-act="estimate_create"] button');
   await p2.click('[data-combined-add]');
   await p2.locator('#combinedQuoteEditor').waitFor({state:'detached'});
   const saveResponse=p2.waitForResponse(r=>r.url().endsWith('/api/estimates/save'));
   await p2.click('#estimateDraftEditor button[type=submit]');
   const response=await saveResponse;
   assert.equal(response.request().postDataJSON().type,'estimate_save');
   assert.equal(response.status(),200,(await response.json()).error);
   const savedId=response.request().postDataJSON().payload.estimateId;
   assert.notEqual(savedId,estimateId);
   const versions=await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[savedId]);
   assert.equal(versions.length,2);
   const snapshot=versions.at(-1).snapshot;
   assert.equal(snapshot.sourceLeadId,freshLead);
   assert.ok(snapshot.lines.length>1&&snapshot.lines.length<=500);
   assert.ok(snapshot.lines.some(l=>l.calculation?.cardKey==='WC'&&l.quantity==='2.000'));
   assert.ok(snapshot.lines.some(l=>l.calculation?.cardKey==='BAXI'&&l.serviceId==='SRV-2026-0009'));
   assert.ok(snapshot.lines.some(l=>l.kind==='MATERIAL'&&l.unitPriceAMD===null));
   console.log('WRITER_PG_PASS lines='+snapshot.lines.length);
   historyAfter=[...historyBefore,...versions].sort((a,b)=>a.estimate_id.localeCompare(b.estimate_id)||a.revision-b.revision);

  }finally{await ctx2.close();}
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions ORDER BY estimate_id,revision'),historyAfter);
  const row=async id=>(await q('SELECT * FROM public.mvp_estimator_templates WHERE id=$1',[id]))[0];
  const action=name=>'[data-template-action="'+name+'"]';
  const keyed=(name,id)=>action(name)+'[data-template-id="'+id+'"]';
  async function write(name,answer,pattern,selector=action(name)){
   const post=page.waitForResponse(r=>r.url().endsWith(templatePath)&&r.request().method()==='POST');
   const refreshed=page.waitForResponse(r=>r.url().endsWith(templatePath)&&r.request().method()==='GET');
   await decide(page,selector,answer,pattern);
   const result=await post;assert.equal(result.status(),200);
   await refreshed;
   await page.waitForFunction(()=>!document.querySelector('[data-template-action][disabled]'));
   return (await result.json()).item;
  }
  const custom=await request('/api/action',{type:'estimator_card_save',payload:{
   requestKey:randomUUID(),cardKey:'',revision:0,displayName:'Synthetic filter',
   category:'SANITARY',unit:'шт',supportsWater:true,supportsSewer:false,supportsInstall:true,
   waterPoints:2,sewerPoints:0,notes:'',recipeMode:'OWNER_OVERRIDE',
   materials:[{name:'Synthetic fitting',quantity:'2.250',unit:'шт',section:'Вода'}]}});
  assert.equal(custom.status,200,custom.body.error);
  const key=custom.body.cardKey.toUpperCase();assert.match(key,/^USR:/);
  await nav();
  await page.click(action('list'));
  await decide(page,keyed('apply',item.id),true,/Заменить/);
  await page.click('[data-pw-prev]');
  await page.click('[data-pw-domain="plumbing"]');
  await page.check('[data-pw-pick="'+key+'"]');
  await page.fill('[data-pw-qty="WC"]','4');
  await page.click('[data-pw-next]');
  const edited=await write('update',true,/Перезаписать/);
  assert.equal(edited.id,item.id);assert.equal(edited.revision,item.revision+1);
  const original=await row(item.id);
  assert.deepEqual(original.configuration,edited.configuration);
  assert.ok(original.configuration.cards[key]);
  assert.equal(original.configuration.cards.WC.quantity,'4');
  assert.equal(original.configuration.heatSelection.counts.BAXI,1);
  console.log('EDIT_COMPOSITION_PG_PASS');
  await page.click('[data-pw-prev]');
  await page.click('[data-pw-domain="plumbing"]');
  await page.fill('[data-pw-qty="WC"]','5');
  await page.click('[data-pw-next]');
  const copy=await write('create','Independent',/Название/);
  assert.notEqual(copy.id,item.id);
  const duplicate=await row(copy.id);
  assert.equal(duplicate.configuration.cards.WC.quantity,'5');
  assert.deepEqual(await row(item.id),original);
  console.log('INDEPENDENT_COPY_PG_PASS');
  await page.click(action('list'));
  const remove=keyed('delete',copy.id);
  await decide(page,remove,false,/Удалить.*Independent/);
  assert.deepEqual(await row(copy.id),duplicate);
  await write('delete',true,/Удалить.*Independent/,remove);
  await page.locator(remove).waitFor({state:'detached'});
  assert.ok((await row(copy.id)).deleted_at);
  assert.deepEqual(await row(item.id),original);
  console.log('DELETE_CANCEL_CONFIRM_PG_PASS');
  const archive=await request('/api/action',{type:'estimator_card_archive',payload:{cardKey:custom.body.cardKey,revision:1,requestKey:randomUUID()}});
  assert.equal(archive.body.status,'archived');
  const archived=async()=>q('SELECT * FROM public.mvp_estimator_cards WHERE card_key=$1',[custom.body.cardKey]);
  const frozen=await archived();assert.equal(frozen[0].status,'archived');
  for(const accept of [false,true]){
   const first=page.waitForEvent('dialog');
   const click=page.click(keyed('apply',item.id));
   const replace=await first;assert.match(replace.message(),/Заменить/);
   const second=page.waitForEvent('dialog');
   await replace.accept();
   const missing=await second;assert.match(missing.message(),/Недоступные услуги/);assert.ok(missing.message().includes(key));
   if(accept)await missing.accept();else await missing.dismiss();
   await click;
   if(!accept){
    assert.match(await page.innerText('[data-pw-actions="WC"]'),/5/);
    assert.ok(await page.locator('[data-pw-actions="'+key+'"]').count());
   }else{
    await page.click('[data-pw-domain="plumbing"]');
    assert.equal(await page.inputValue('[data-pw-qty="WC"]'),'4');
    assert.equal(await page.locator('[data-pw-pick="'+key+'"]').count(),0);
    await page.click('[data-pw-next]');
    await page.waitForSelector('#pwConfig');
    assert.equal(await page.locator('[data-pw-actions="'+key+'"]').count(),0);
   }
   assert.deepEqual(await archived(),frozen);
   assert.deepEqual(await row(item.id),original);
  }
  assert.deepEqual(errors,[]);
  console.log('UNAVAILABLE_CANCEL_EXCLUDE_NO_REACTIVATION_PG_PASS');
  const update={type:'update',id:item.id,revision:edited.revision,name:'Renamed',configuration:edited.configuration,requestKey:randomUUID()};
  const saved=await request(templatePath,update);assert.equal(saved.status,200,saved.body.error);assert.equal(saved.body.item.id,item.id);
  assert.equal((await request(templatePath,update)).body.deduplicated,true);
  assert.equal((await request(templatePath,{...update,name:'Different'})).status,409);
  assert.equal((await request(templatePath,{...update,requestKey:randomUUID()})).status,409);
  const deletion={type:'delete',id:item.id,revision:saved.body.item.revision,requestKey:randomUUID()};
  assert.equal((await request(templatePath,deletion)).status,200);
  assert.equal((await request(templatePath,deletion)).body.deduplicated,true);
  assert.equal((await request(templatePath)).body.items.length,0);
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions ORDER BY estimate_id,revision'),historyAfter);
  console.log('TEMPLATES_HTTP_MOBILE_DESKTOP_CRUD_RETRY_HISTORY_PASS');
  await stop();
  const sourceFingerprint=await fingerprint(),sourceSchema=schemaDump('vbos_material_ci');
  const dump=pgTool(['pg_dump','-U','postgres','-Fc','vbos_material_ci']);assert.ok(dump.length>0);
  pgTool(['createdb','-U','postgres','vbos_recovery_restored']);
  pgTool(['pg_restore','-U','postgres','--exit-on-error','-d','vbos_recovery_restored'],dump);
  await db.end();db=client(target);await db.connect();
  assert.deepEqual(await fingerprint(),sourceFingerprint);assert.equal(schemaDump('vbos_recovery_restored'),sourceSchema);
  await start(fallback,target);
  assert.equal((await request('/api/estimates?leadId='+leadId)).status,200);
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions ORDER BY estimate_id,revision'),historyAfter);
  console.log('TEMPLATES_RECOVERY_AND_PRIOR_SOURCE_READ_PASS');
 }finally{await browser.close();}
 }
}finally{await stop();await db.end().catch(()=>{});}
