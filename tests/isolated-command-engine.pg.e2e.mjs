// Two independent disposable PG17 clusters, no hosted credentials or data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {createIsolatedProcessor,receiptSigner,verifyReceipt,digest,CARD,queueConnection} from '../isolated-command-engine.mjs';
import {normalizeCard} from '../ai01-crm.mjs';
import {guardedClientActionInTransaction} from '../crm-client-duplicates.mjs';
const url=process.env.AI01_TEST_DATABASE_URL,qu=process.env.ICE_CI_QUEUE_ADMIN_URL,release=process.env.GITHUB_SHA;
if(process.env.CI!=='true'||!/^[a-f0-9]{40}$/.test(release??''))throw Error('CI_ONLY');
const check=(s,path,port)=>{const u=new URL(s);assert.equal(u.protocol,'postgresql:');assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,port);assert.equal(u.pathname,'/'+path);assert.equal(u.username,'postgres');assert.equal(u.search+u.hash,'');return u};
check(url,'vbos_ai01_crm_test','5432');check(qu,'vbos_ice_test','5433');
const db=new pg.Client({connectionString:url,ssl:false}),qa=new pg.Client({connectionString:qu,ssl:false});
const pass=()=>randomBytes(24).toString('hex'),ap=pass(),rp=pass(),sp=pass(),wp=pass();
const installation=randomUUID(),queueInstallation=randomUUID(),grant=randomUUID(),control=randomUUID(),secret=randomBytes(32).toString('hex');
const connection=(base,role,p)=>{const v=new URL(base);v.username=role;v.password=p;return v.toString()};
const runtimeUrl=connection(url,'vbos_ai01_runtime',rp),workerUrl=connection(qu,'vbos_ice_worker',wp),submitterUrl=connection(qu,'vbos_ice_submitter',sp);
const pool=new pg.Pool({connectionString:runtimeUrl,ssl:false,max:3}),qp=new pg.Pool({connectionString:workerUrl,ssl:false,max:2});
const sub=new pg.Client({connectionString:submitterUrl,ssl:false});
let server,logs='',checks=0;
const readFile=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ok=n=>{checks++;console.log('ICE_PG17_PASS '+n)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const clients=async key=>(await db.query('SELECT id::text,request_key::text,name,status FROM public.mvp_clients WHERE request_key=$1',[key])).rows;
const ledger=async key=>(await db.query('SELECT request_key::text,payload_digest,state,client_id::text,error_code FROM ai01_crm.isolated_command_receipts WHERE request_key=$1',[key])).rows;
const state=async key=>(await sub.query('SELECT request_key::text,state,payload_digest,result,receipt,signature,error_code FROM ice.commands WHERE request_key=$1',[key])).rows[0];
const enqueue=(key,payload=CARD,op='client_create',v=1)=>sub.query('INSERT INTO ice.commands(request_key,contract_version,operation,payload) VALUES($1,$2,$3,$4) RETURNING request_key',[key,v,op,payload]);
class AppError extends Error{constructor(status,message){super(message);this.status=status}}
const requireText=(v,max=180)=>{const s=String(v??'').trim();if(!s||s.length>max)throw new AppError(400,'required');return s};
const optText=(v,max=2000)=>{const s=String(v??'').trim();if(s.length>max)throw new AppError(400,'length');return s};
const allow=(v,values)=>{if(!values.includes(v))throw new AppError(400,'enum');return v};
const uuid=v=>{assert.match(v,/^[a-f0-9-]{36}$/);return v};
const safeRevision=v=>{assert.ok(Number.isSafeInteger(v)&&v>0);return v};
const writerContext={AppError,requireText,optText,allow,uuid,safeRevision};
const startMs=Date.now()-1000,endMs=startMs+20*60*1000,permit={enabled:true,approvedRelease:release,startMs,endMs};
const config={environment:'AI01_CRM_TEST',database:'vbos_ai01_crm_test',role:'vbos_ai01_runtime',installation};
const signer=receiptSigner(secret);
const deps={queuePool:qp,businessPool:pool,config,queueInstallation,release,permit,normalizeCard,guardedClientActionInTransaction,writerContext,signer};
const processor=createIsolatedProcessor(deps);
const port=34283,origin='http://127.0.0.1:'+port;
const env={PATH:process.env.PATH,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',PORT:String(port),DATABASE_URL:runtimeUrl,COOKIE_KEY:pass(),CLAIM_TOKEN_SHA256:createHash('sha256').update(pass()).digest('hex'),ALLOWED_ORIGIN:origin,AI01_ENABLED:'true',AI01_DB_HOST:'127.0.0.1',AI01_DB_ROLE:'vbos_ai01_runtime',AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:grant,AI01_OWNER:'ai01-owner',AI01_SIGNING_KEY:secret,RENDER_GIT_COMMIT:release,AI01A_ENABLED:'true',NEON_DIRECT_TEST_ENABLED:'false',ICE_TEST_ENABLED:'true',ICE_TEST_RELEASE:release,ICE_TEST_START_MS:String(startMs),ICE_TEST_END_MS:String(endMs),ICE_TEST_QUEUE_URL:workerUrl,ICE_TEST_QUEUE_INSTALLATION:queueInstallation};
async function start(enabled=true){
 logs='';server=spawn(process.execPath,['server.mjs'],{env:{...env,ICE_TEST_ENABLED:String(enabled)},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',b=>{logs+=b.toString()});server.stderr.on('data',b=>{logs+=b.toString()});
 for(let i=0;i<160;i++){if(server.exitCode!==null)throw Error('SERVER_EXITED '+logs.slice(-500));try{const r=await fetch(origin+'/health',{signal:AbortSignal.timeout(1000)});if(r.ok){const h=await r.json();assert.equal(h.commit,release);assert.equal(h.ai01Installation,installation);return}}catch(e){if(e.code==='ERR_ASSERTION')throw e}await sleep(100);}
 throw Error('SERVER_NOT_READY');
}
async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){const p=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await p}server=null}
async function waitState(key,wanted){for(let i=0;i<100;i++){const r=await state(key);if(r?.state===wanted)return r;if(server?.exitCode!==null&&server?.exitCode!==undefined)throw Error('SERVER_EXITED');await sleep(150)}throw Error('RECEIPT_NOT_READY '+logs.slice(-500))}
const denied=(client,sql,code='42501')=>assert.rejects(client.query(sql),e=>e.code===code);
try{
 await db.connect();await qa.connect();
 const a=(await db.query('SELECT system_identifier::text id FROM pg_control_system()')).rows[0].id;
 const bq=(await qa.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT system_identifier::text FROM pg_control_system()) id")).rows[0];
 assert.equal(bq.db,'vbos_ice_test');assert.ok(bq.v>=170000&&bq.v<180000);assert.notEqual(a,bq.id);
 const b=(await db.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname IN ('public','ai01_crm')) AS tables")).rows[0];
 assert.equal(b.db,'vbos_ai01_crm_test');assert.ok(b.version>=170000&&b.version<180000);assert.equal(b.tables,0);
 await db.query("CREATE ROLE vbos_ai01_test_owner NOLOGIN; CREATE ROLE vbos_ai01_runtime LOGIN NOINHERIT PASSWORD '"+rp+"'; CREATE ROLE vbos_ai_assistant_test LOGIN NOINHERIT PASSWORD '"+ap+"'; ALTER DATABASE vbos_ai01_crm_test OWNER TO vbos_ai01_test_owner; ALTER ROLE vbos_ai_assistant_test SET default_transaction_read_only=on");
 await db.query("SET ROLE vbos_ai01_test_owner");
 for(const p of ['../schema.sql','../migrations/0014_crm_lead_conversion_TEST_ONLY.sql','../migrations/0023_crm15a_client_profile_TEST_ONLY.sql','../migrations/ai01_crm_isolated_TEST_ONLY.sql','../migrations/ai01a_owner_intents_TEST_ONLY.sql']){
  if(p.includes('ai01a_owner'))await db.query('INSERT INTO ai01_crm.identity(lane,installation_id) VALUES($1,$2)',['AI01_CRM_TEST',installation]);
  await db.query(readFile(p));
 }
 await db.query('GRANT USAGE ON SCHEMA ai01_crm TO vbos_ai_assistant_test,vbos_ai01_runtime; GRANT SELECT(lane) ON ai01_crm.identity TO vbos_ai_assistant_test; GRANT SELECT ON ai01_crm.identity,ai01_crm.owner_pilot TO vbos_ai01_runtime; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO vbos_ai01_runtime');
 await db.query("INSERT INTO public.mvp_clients(request_key,name) VALUES($1,'UNRELATED SYNTHETIC CONTROL')",[control]);

 const bm=readFile('../migrations/ice_v1_business_TEST_ONLY.sql'),qm=readFile('../migrations/ice_v1_queue_TEST_ONLY.sql');
 await db.query(bm);await db.query('DROP TABLE ai01_crm.isolated_command_receipts RESTRICT');await db.query(bm);
 await qa.query("CREATE ROLE vbos_ice_owner NOLOGIN; CREATE ROLE vbos_ice_submitter LOGIN NOINHERIT PASSWORD '"+sp+"'; CREATE ROLE vbos_ice_worker LOGIN NOINHERIT PASSWORD '"+wp+"'; ALTER DATABASE vbos_ice_test OWNER TO vbos_ice_owner; REVOKE CONNECT,TEMP ON DATABASE vbos_ice_test FROM PUBLIC; GRANT CONNECT ON DATABASE vbos_ice_test TO vbos_ice_submitter,vbos_ice_worker; REVOKE CREATE ON SCHEMA public FROM PUBLIC; SET ROLE vbos_ice_owner");
 await qa.query(qm);await qa.query('DROP TABLE ice.commands,ice.identity; DROP SCHEMA ice RESTRICT');await qa.query(qm);
 await qa.query('INSERT INTO ice.identity(installation_id) VALUES($1)',[queueInstallation]);
 await sub.connect();
 assert.equal((await clients(control)).length,1);
 ok('TWO_DISTINCT_PG17_CLUSTERS_MIGRATION_EMPTY_ROLLBACK_REAPPLY');
 await denied(sub,"UPDATE ice.commands SET state='committed' WHERE false");
 await denied(sub,"INSERT INTO ice.commands(request_key,contract_version,operation,payload,submitted_by) VALUES(gen_random_uuid(),1,'client_create','{}','vbos_ice_submitter')");
 await denied(sub,'SELECT payload FROM ice.commands WHERE false');
 await denied(sub,'SELECT * FROM ice.identity');
 await denied(sub,'CREATE TABLE ice.bad(id int)');
 await denied(sub,'SET ROLE vbos_ice_owner');
 await assert.rejects(new pg.Client({connectionString:connection(url,'vbos_ice_submitter',sp),ssl:false}).connect(),e=>['28P01','28000'].includes(e.code));
 assert.throws(()=>queueConnection({...env,ICE_TEST_QUEUE_URL:runtimeUrl}),/QUEUE_CONFIG/);
 const badTarget=createIsolatedProcessor({...deps,queueInstallation:randomUUID()});
 await assert.rejects(badTarget.processOne(),/QUEUE_TARGET_FENCE/);
 ok('ROLE_ACL_CROSS_CLUSTER_TARGET_FENCE');
 const key=randomUUID();await enqueue(key);
 await qa.query("CREATE FUNCTION ice.fixture_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ICE_PUBLICATION_FAULT'; END $$; CREATE TRIGGER ice_fixture_fault BEFORE UPDATE ON ice.commands FOR EACH ROW EXECUTE FUNCTION ice.fixture_fault()");
 await assert.rejects(processor.processOne(),e=>e.code==='P0001'&&e.message==='ICE_PUBLICATION_FAULT');
 assert.equal((await clients(key)).length,1);assert.equal((await ledger(key)).length,1);assert.equal((await state(key)).state,'pending');
 const id=(await clients(key))[0].id;
 await qa.query('DROP TRIGGER ice_fixture_fault ON ice.commands; DROP FUNCTION ice.fixture_fault()');
 ok('BUSINESS_COMMIT_SURVIVES_QUEUE_PUBLICATION_ROLLBACK');
 // Restart actual existing server with already committed business row and pending queue.
 await start();const first=await waitState(key,'committed');await stop();
 assert.equal(first.result.clientId,id);assert.equal(first.payload_digest,digest({contractVersion:1,operation:'client_create',payload:CARD}));
 assert.equal(verifyReceipt(first.receipt,first.signature,signer.publicKey),true);
 assert.equal(verifyReceipt({...first.receipt,result:{clientId:randomUUID()}},first.signature,signer.publicKey),false);
 assert.equal((await qa.query('SELECT payload IS NULL n FROM ice.commands WHERE request_key=$1',[key])).rows[0].n,true);
 assert.equal((await clients(key)).length,1);
 ok('ACTUAL_SERVER_RESTART_RECONCILES_SIGNED_RECEIPT_AND_PURGES_PAYLOAD');
 await assert.rejects(enqueue(key),e=>e.code==='23505');await assert.rejects(enqueue(key,{...CARD,name:'CHANGED'}),e=>e.code==='23505');
 // Simulate queue restore/loss, including changed payload, in disposable cluster.
 await qa.query('DELETE FROM ice.commands WHERE request_key=$1',[key]);await enqueue(key);await processor.processOne();
 const replay=await state(key);assert.deepEqual(replay.receipt,first.receipt);assert.equal(replay.signature,first.signature);
 await qa.query('DELETE FROM ice.commands WHERE request_key=$1',[key]);await enqueue(key,{...CARD,name:'CHANGED'});await processor.processOne();
 const conflict=await state(key);assert.equal(conflict.error_code,'KEY_CONFLICT');assert.equal(conflict.result,null);
 assert.equal(verifyReceipt(conflict.receipt,conflict.signature,signer.publicKey),true);assert.equal((await clients(key)).length,1);assert.equal((await ledger(key)).length,1);
 ok('REPLAY_QUEUE_LOSS_CHANGED_PAYLOAD_CONFLICT_NO_DUPLICATE');
 // A real lost queue connection after business commit, not a mocked writer.
 const lost=randomUUID();await enqueue(lost);
 const breakQueue=createIsolatedProcessor({...deps,afterCreate:async()=>{
  await qa.query('RESET ROLE');
  try{const killed=(await qa.query("SELECT pg_terminate_backend(pid) AS killed FROM pg_stat_activity WHERE usename='vbos_ice_worker' AND datname='vbos_ice_test' AND state='idle in transaction'")).rows;assert.ok(killed.some(x=>x.killed));}
  finally{await qa.query('SET ROLE vbos_ice_owner');}
 }});
 // pg may emit idle-client errors when the server terminates a connection.
 qp.on('error',()=>{});
 await assert.rejects(breakQueue.processOne());
 assert.equal((await clients(lost)).length,1);assert.equal((await ledger(lost)).length,1);assert.equal((await state(lost)).state,'pending');
 await processor.processOne();const recovered=await state(lost);
 assert.equal(recovered.state,'committed');assert.equal(recovered.result.clientId,(await clients(lost))[0].id);assert.equal((await clients(lost)).length,1);
 ok('REAL_QUEUE_CONNECTION_LOSS_AFTER_COMMIT_RECOVERED');
 const invalid=randomUUID(),wrong=randomUUID();
 await enqueue(invalid,CARD,'client_delete');await enqueue(wrong,{name:'NOT SYNTHETIC'});
 await processor.processOne();await processor.processOne();
 assert.equal((await state(invalid)).error_code,'OPERATION_DENIED');assert.equal((await state(wrong)).error_code,'SYNTHETIC_SCOPE_ONLY');assert.equal((await clients(invalid)).length+(await clients(wrong)).length,0);
 ok('ALLOWLIST_AND_SYNTHETIC_PAYLOAD_FENCE');
 const pending=randomUUID();await enqueue(pending);await start(false);await sleep(2300);await stop();
 assert.equal((await state(pending)).state,'pending');assert.equal((await clients(pending)).length,0);
 assert.deepEqual(await createIsolatedProcessor({...deps,permit:{enabled:false}}).processOne(),{status:'DISABLED'});
 await qa.query('REVOKE INSERT(request_key,contract_version,operation,payload) ON ice.commands FROM vbos_ice_submitter');await denied(sub,"INSERT INTO ice.commands(request_key,contract_version,operation,payload) VALUES(gen_random_uuid(),1,'client_create','{}')");
 assert.equal((await clients(control)).length,1);assert.equal((await clients(key)).length,1);
 ok('DISABLE_REVOKE_PRESERVES_LAWFUL_RECORDS');
 console.log('ICE_PG17_TOTAL '+checks+'/8');
}finally{await stop();await sub.end().catch(()=>{});await qp.end().catch(()=>{});await pool.end().catch(()=>{});await qa.end().catch(()=>{});await db.end().catch(()=>{})}
