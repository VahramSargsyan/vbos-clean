// MAT-01 real localhost HTTP with disposable PG17 only; no hosted secrets.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {Client} from 'pg';
const u=new URL(process.env.MAT01_TEST_DATABASE_URL||'');
if(u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_material_ci'||u.protocol!=='postgresql:')throw Error('DISPOSABLE_ONLY');
const db=new Client({connectionString:u.toString(),ssl:false});
const base='http://127.0.0.1:34281',claim='MAT01-SYNTHETIC-ACTIVATION-CODE';
let server,cookie='';
async function req(path,data,auth=true,origin=base){
 const response=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...(auth&&cookie?{Cookie:cookie}:{}),...(data===undefined?{}:{'Content-Type':'application/json',Origin:origin})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 const body=await response.json();
 return {status:response.status,body,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
try{
 await db.connect();
 const boundary=(await db.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n")).rows[0];
 assert.equal(boundary.db,'vbos_material_ci');assert.equal(boundary.n,0);assert.ok(boundary.version>=170000&&boundary.version<180000);
 await db.query(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 await db.query(readFileSync(new URL('../migrations/0035_estimator_card_editor_TEST_ONLY.sql',import.meta.url),'utf8'));
 server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:u.toString(),COOKIE_KEY:'MAT01-ONLY-SYNTHETIC-LOCAL-KEY-'+randomUUID(),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34281',ALLOWED_ORIGIN:base},stdio:['ignore','pipe','pipe']});
 let ready=false;
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('SERVER_EXIT');try{if((await req('/health')).status===200){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal(ready,true);
 assert.equal((await req('/api/estimator/materials',undefined,false)).status,401);
 const setup=await req('/api/setup',{claimCode:claim,login:'mat01-ci-owner',password:'synthetic-strong-pass-12345'},false);
 assert.equal(setup.status,201);cookie=setup.cookie;assert.ok(cookie);
 assert.equal((await req('/api/estimator/materials')).status,503);
 await db.query("SET vbos.mat01_rehearsal='on'");
 await db.query(readFileSync(new URL('../migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 const action=(type,payload,key=randomUUID(),auth=true,origin=base)=>req('/api/estimator/materials/action',{type,requestKey:key,payload:{evidenceRef:'synthetic evidence',...payload}},auth,origin);
 assert.equal((await req('/api/estimator/materials')).body.authority,'BLOCKED');
 const material={name:'Синтетический образец',baseUnit:'шт'};
 assert.equal((await action('material_create',material)).status,409);
 assert.equal((await action('material_create',material,randomUUID(),false)).status,401);
 assert.equal((await action('material_create',material,randomUUID(),true,'https://example.invalid')).status,403);
 await db.query("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('a',64),fence_receipt_sha256=repeat('b',64) WHERE id=1");
 const key=randomUUID(),created=await action('material_create',material,key);
 assert.equal(created.status,200,created.body.error);assert.equal(created.body.saved,true);
 const mid=created.body.materialId;
 assert.equal((await action('material_create',material,key)).body.materialId,mid);

 // Existing exact E2E bootstrap + seed, not a manually invented incomplete schema.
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
 assert.equal((await db.query('SELECT count(*)::int n FROM public.mvp_master_prices_catalog')).rows[0].n,1);}
 await db.query(readFileSync(new URL('../migrations/estimator_saved_estimate_service_link_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 const beforeCards=(await db.query('SELECT * FROM public.mvp_estimator_cards ORDER BY card_key')).rows;
 const beforeMaterials=(await db.query('SELECT * FROM public.mvp_material_identities ORDER BY material_id')).rows;
 const beforeServices=(await db.query('SELECT * FROM public.mvp_services_catalog ORDER BY service_id')).rows;
 const actionCard=(payload,auth=true,origin=base)=>req('/api/action',{type:'estimator_card_save',payload},auth,origin);
 const definition={displayName:'Synthetic fixture quick create',category:'SANITARY',unit:'шт',supportsWater:true,waterPoints:2,supportsSewer:false,sewerPoints:0,supportsInstall:true,recipeMode:'OWNER_OVERRIDE',notes:'synthetic',materials:[{name:material.name,unit:'шт',quantity:'2',section:'',materialId:mid,sourceLineId:'SYNTHETIC-QUICK-CARD-1'}],requestKey:randomUUID()};
 assert.equal((await actionCard(definition,false)).status,401);
 assert.equal((await actionCard(definition,true,'https://example.invalid')).status,403);
 const result=await actionCard(definition);assert.equal(result.status,200,result.body.error);
 const cardKey=result.body.cardKey;assert.match(cardKey,/^USR:[0-9a-f-]{36}$/);assert.equal((await actionCard(definition)).body.cardKey,cardKey);
 const readCards=()=>req('/api/estimator/cards');assert.equal((await readCards()).status,200);
 const original=(await readCards()).body.items.find(x=>x.cardKey===cardKey);assert.equal(original.materials[0].materialId,mid);
 const update={...definition,cardKey,revision:original.revision,materials:[{...definition.materials[0],quantity:'3'},{name:'Synthetic manual pipe',unit:'м',quantity:'0.5',section:''}],requestKey:randomUUID()};
 const modified=await actionCard(update);assert.equal(modified.status,200,modified.body.error);assert.equal(modified.body.cardKey,cardKey);assert.equal(modified.body.revision,2);
 assert.equal((await actionCard({...update,requestKey:randomUUID()})).status,409);
 const cards=(await readCards()).body.items;
 const reopened=cards.find(x=>x.cardKey===cardKey);assert.equal(reopened.materials[0].materialId,mid);assert.equal(reopened.materials[0].quantity,'3.000');assert.equal(reopened.materials[1].quantity,'0.500');
 const mod=await import('../public/estimate-material-pricing.mjs');
 const code=cardKey.toUpperCase();
 const config={[code]:{water:true,sewer:false,install:true,waterPrice:'1000',installPrice:'5000'}};
 const selections={[code]:{quantity:'2'}};
 const calculated=mod.calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:code,quantity:2,...config[code]}],cardCatalog:cards,includeMaterials:true,applyFixedReferencePrices:false});
 const quoteRows=mod.plumbingQuoteRows(calculated);
 assert.equal(quoteRows.materials.length,2);
 const quotePrices=Object.fromEntries(quoteRows.materials.map(x=>[x.key,x.unit==='шт'?'200':'100']));
 const priced=mod.plumbingApplyQuotePrices(calculated,quotePrices);assert.equal(priced.totals.knownTotalAMD,'15300.000');
 assert.equal(priced.lines.find(x=>x.kind==='MATERIAL'&&x.unit==='шт').quantity,'6.000');
 const leadId=(await db.query("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Synthetic quick card estimate') RETURNING id",[randomUUID()])).rows[0].id;
 const draft=await req('/api/action',{type:'estimate_create',payload:{leadId,title:'Synthetic quick card estimate',requestKey:randomUUID()}});
 assert.equal(draft.status,200,draft.body.error);
 const {runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const start=source.indexOf('function estimateAppendCalculated('),end=source.indexOf('function estimateUsedBatches(',start);
 assert.ok(start>=0&&end>start);
 const append=runInNewContext(source.slice(start,end)+';estimateAppendCalculated',{crypto:{randomUUID}});
 const editor={lines:[],calculationBatches:[]};
 append(editor,priced.lines,calculated,'BATCH',{tariff:'ECONOM',cards:selections,config,includeMaterials:true,useFixedPrices:false,quotePrices,cardRevisions:[{cardKey,revision:reopened.revision}]});
 const payload={estimateId:draft.body.item.id,revision:draft.body.item.revision,title:'Synthetic quick card estimate',notes:'',...editor,requestKey:randomUUID()};
 const save=await req('/api/estimates/save',{type:'estimate_save',payload});assert.equal(save.status,200,save.body.error);assert.equal(save.body.totals.knownTotalAMD,'15300.000');
 assert.equal((await req('/api/estimates/save',{type:'estimate_save',payload},false)).status,401);
 assert.equal((await req('/api/estimates/save',{type:'estimate_save',payload})).body.deduplicated,true);
 const historic=(await db.query('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[payload.estimateId])).rows;
 const readEstimate=()=>req('/api/estimates?leadId='+leadId);
 const savedEstimate=await readEstimate();assert.equal(savedEstimate.status,200,savedEstimate.body.error);assert.equal(savedEstimate.body.estimate.id,payload.estimateId);assert.equal(savedEstimate.body.totals.knownTotalAMD,'15300.000');
 assert.deepEqual(savedEstimate.body.lines.map(x=>x.lineKey),save.body.lines.map(x=>x.lineKey));
 const changed=await actionCard({...update,revision:2,materials:[{...update.materials[0],quantity:'4'},update.materials[1]],requestKey:randomUUID()});assert.equal(changed.status,200,changed.body.error);
 const again=await readEstimate();assert.deepEqual(again.body.lines,savedEstimate.body.lines);assert.deepEqual(again.body.calculationBatches,savedEstimate.body.calculationBatches);assert.equal(again.body.totals.knownTotalAMD,'15300.000');
 assert.deepEqual((await db.query('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[payload.estimateId])).rows,historic);
 const afterCards=(await db.query('SELECT * FROM public.mvp_estimator_cards WHERE card_key<>$1 ORDER BY card_key',[cardKey])).rows;assert.deepEqual(afterCards,beforeCards);
 assert.deepEqual((await db.query('SELECT * FROM public.mvp_material_identities ORDER BY material_id')).rows,beforeMaterials);
 assert.deepEqual((await db.query('SELECT * FROM public.mvp_services_catalog ORDER BY service_id')).rows,beforeServices);
 console.log('QUICK_CARD_HTTP_PG17_CREATE_EDIT_LINKED_RECIPE_CALCULATE_SAVE_REOPEN_HISTORY_AUTH_PASS 15300.000 AMD');
}finally{if(server)server.kill();await db.end();}
