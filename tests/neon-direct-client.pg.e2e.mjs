// Actual PG17, disposable GitHub-hosted CI only. Never accepts a Neon or production URL.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {createDraftProcessor,VALID_KEY,INVALID_KEY,CARD} from '../neon-direct-client.mjs';
import {normalizeCard,cardDigest} from '../ai01-crm.mjs';
import {guardedClientAction,guardedClientActionInTransaction} from '../crm-client-duplicates.mjs';
const url=process.env.AI01_TEST_DATABASE_URL,release=process.env.GITHUB_SHA;
if(process.env.CI!=='true'||!url||!/^[a-f0-9]{40}$/.test(release??''))throw Error('CI_ONLY');
const u=new URL(url);
if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_ai01_crm_test'||u.username!=='postgres'||u.search||u.hash)throw Error('DISPOSABLE_ONLY');
const db=new pg.Client({connectionString:url,ssl:false});
const pass=()=>randomBytes(24).toString('hex');
const ap=pass(),rp=pass(),installation=randomUUID(),grant=randomUUID(),control=randomUUID();
const connection=(role,p)=>{const v=new URL(url);v.username=role;v.password=p;return v.toString()};
const assistantUrl=connection('vbos_ai_assistant_test',ap),runtimeUrl=connection('vbos_ai01_runtime',rp);
const pool=new pg.Pool({connectionString:runtimeUrl,ssl:false,max:3});
let assistant,server,logs='',checks=0;
const tbl='ai01_crm.neon_direct_client_commands';
const readFile=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const ok=n=>{checks++;console.log('NEON_DIRECT_PG17_PASS',n)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const clients=async key=>(await db.query('SELECT id::text,request_key::text,name,status,revision FROM public.mvp_clients WHERE request_key=$1',[key])).rows;
const state=async key=>(await assistant.query('SELECT request_key::text,state,payload_digest,client_id::text,client_snapshot,error_code FROM '+tbl+' WHERE request_key=$1',[key])).rows[0];
const enqueue=(key,payload)=>assistant.query('INSERT INTO '+tbl+' (request_key,payload) VALUES($1,$2) ON CONFLICT(request_key) DO NOTHING RETURNING request_key',[key,payload]);
const expectDenied=async(sql,code='42501')=>{await assert.rejects(assistant.query(sql),e=>e.code===code)};
class AppError extends Error{constructor(status,message){super(message);this.status=status}}
const requireText=(v,max=180)=>{const s=String(v??'').trim();if(!s||s.length>max)throw new AppError(400,'required');return s};
const optText=(v,max=2000)=>{const s=String(v??'').trim();if(s.length>max)throw new AppError(400,'length');return s};
const allow=(v,values)=>{if(!values.includes(v))throw new AppError(400,'enum');return v};
const uuid=v=>{assert.match(v,/^[a-f0-9-]{36}$/);return v};
const safeRevision=v=>{assert.ok(Number.isSafeInteger(v)&&v>0);return v};
const writerContext={AppError,requireText,optText,allow,uuid,safeRevision};
const startMs=Date.now()-1000,endMs=startMs+20*60*1000;
const permit={enabled:true,approvedRelease:release,startMs,endMs};
const config={environment:'AI01_CRM_TEST',database:'vbos_ai01_crm_test',role:'vbos_ai01_runtime',installation};
const processor=createDraftProcessor({pool,config,release,permit,normalizeCard,cardDigest,guardedClientActionInTransaction,writerContext});
const port=34282,origin='http://127.0.0.1:'+port;
const env={PATH:process.env.PATH,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',PORT:String(port),DATABASE_URL:runtimeUrl,COOKIE_KEY:pass(),CLAIM_TOKEN_SHA256:createHash('sha256').update(pass()).digest('hex'),ALLOWED_ORIGIN:origin,AI01_ENABLED:'true',AI01_DB_HOST:'127.0.0.1',AI01_DB_ROLE:'vbos_ai01_runtime',AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:grant,AI01_OWNER:'ai01-owner',AI01_SIGNING_KEY:randomBytes(32).toString('hex'),RENDER_GIT_COMMIT:release,AI01A_ENABLED:'true',NEON_DIRECT_TEST_ENABLED:'true',NEON_DIRECT_TEST_RELEASE:release,NEON_DIRECT_TEST_START_MS:String(startMs),NEON_DIRECT_TEST_END_MS:String(endMs)};
async function start(){
 server=spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',b=>{logs+=b.toString()});server.stderr.on('data',b=>{logs+=b.toString()});
 for(let i=0;i<160;i++){
  if(server.exitCode!==null)throw Error('SERVER_EXITED '+logs.slice(-1000));
  try{const r=await fetch(origin+'/health',{signal:AbortSignal.timeout(1000)});if(r.ok){const h=await r.json();assert.equal(h.commit,release);assert.equal(h.ai01Lane,'AI01_CRM_TEST');assert.equal(h.ai01Installation,installation);assert.equal(h.ai01aProtocol,'OWNER_INTENT_V1');return}}catch(e){if(e.code==='ERR_ASSERTION')throw e}
  await sleep(100);
 }
 throw Error('SERVER_NOT_READY');
}
async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){const p=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await p}server=null}
async function waitState(key,wanted){for(let i=0;i<100;i++){const r=await state(key);if(r?.state===wanted)return r;if(server?.exitCode!==null&&server?.exitCode!==undefined)throw Error('SERVER_EXITED');await sleep(150)}throw Error('RECEIPT_NOT_READY '+logs.slice(-1000))}
try{
 await db.connect();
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
 const fingerprint=async()=>JSON.stringify((await db.query("SELECT n.nspname,c.relname,c.relkind,c.relacl::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','ai01_crm') ORDER BY 1,2,3")).rows);
 const old=await fingerprint(),oldRow=await clients(control);
 const migration=readFile('../migrations/neon_direct_client_TEST_ONLY.sql');
 await db.query(migration);
 assert.equal((await db.query('SELECT count(*)::int n FROM '+tbl)).rows[0].n,0);
 // Rehearse exact additive migration rollback before any intake, in disposable fixture only.
 await db.query('DROP TABLE '+tbl+' RESTRICT');
 assert.equal(await fingerprint(),old);assert.deepEqual(await clients(control),oldRow);
 await db.query(migration);
 ok('ADDITIVE_MIGRATION_AND_EMPTY_ROLLBACK_REAPPLY');
 await db.query('RESET ROLE');
 await db.query("ALTER ROLE vbos_ai_assistant_test IN DATABASE vbos_ai01_crm_test SET default_transaction_read_only=off");
 assistant=new pg.Client({connectionString:assistantUrl,ssl:false});await assistant.connect();
 const role=(await assistant.query("SELECT current_user AS r,session_user AS s,current_setting('transaction_read_only') AS ro,has_schema_privilege(current_user,'public','CREATE') AS pc,has_schema_privilege(current_user,'ai01_crm','CREATE') AS ac")).rows[0];
 assert.deepEqual(role,{r:'vbos_ai_assistant_test',s:'vbos_ai_assistant_test',ro:'off',pc:false,ac:false});
 await expectDenied('EXPLAIN UPDATE public.mvp_clients SET name=name WHERE false');
 await expectDenied('EXPLAIN UPDATE '+tbl+" SET state='committed' WHERE false");
 await expectDenied('SET ROLE vbos_ai01_test_owner');
 await expectDenied('SELECT installation_id FROM ai01_crm.identity WHERE false');
 await expectDenied('SELECT payload FROM '+tbl+' WHERE false');
 ok('WRITE_SCOPE_BUSINESS_DML_RECEIPT_SPOOF_ROLE_DDL_DENIED');
 assert.equal((await enqueue(VALID_KEY,CARD)).rowCount,1);
 assert.equal((await state(VALID_KEY)).state,'pending');
 // Inject a receipt update fault ONLY in the disposable CI fixture.
 await db.query("CREATE FUNCTION ai01_crm.nd_fixture_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.state='committed' THEN RAISE EXCEPTION 'ND_TEST_FAULT'; END IF; RETURN NEW; END $$; CREATE TRIGGER nd_fixture_fault BEFORE UPDATE ON "+tbl+" FOR EACH ROW EXECUTE FUNCTION ai01_crm.nd_fixture_fault()");
 await assert.rejects(processor.processOne(),e=>e.code==='P0001'&&e.message==='ND_TEST_FAULT');
 assert.equal((await clients(VALID_KEY)).length,0);assert.equal((await state(VALID_KEY)).state,'pending');
 await db.query('DROP TRIGGER nd_fixture_fault ON '+tbl+'; DROP FUNCTION ai01_crm.nd_fixture_fault()');
 ok('REAL_CANONICAL_WRITE_RECEIPT_FAILURE_ATOMIC_ROLLBACK');
 // Queue already present before process startup. Exact integrated server, not a fake writer.
 await start();
 const saved=await waitState(VALID_KEY,'committed');
 const created=(await clients(VALID_KEY))[0];
 assert.ok(created?.id);assert.equal(saved.client_id,created.id);
 assert.deepEqual(saved.client_snapshot,{id:created.id,request_key:VALID_KEY,name:CARD.name,status:'active'});
 assert.equal(saved.payload_digest,cardDigest(normalizeCard(CARD)));
 ok('ACTUAL_SERVER_START_PROCESS_CANONICAL_CREATE_READBACK_RECEIPT');
 assert.equal((await enqueue(VALID_KEY,CARD)).rowCount,0);
 assert.equal((await enqueue(VALID_KEY,{...CARD,name:'OTHER'})).rowCount,0);
 assert.deepEqual(await state(VALID_KEY),saved);assert.equal((await clients(VALID_KEY)).length,1);
 assert.equal((await enqueue(INVALID_KEY,{name:''})).rowCount,1);
 const bad=await waitState(INVALID_KEY,'rejected');assert.equal(bad.error_code,'INVALID_CARD');assert.equal(bad.client_id,null);assert.equal((await clients(INVALID_KEY)).length,0);
 ok('REPLAY_CONFLICT_AND_INVALID_REJECTION');
 await stop();await start();await sleep(2300);
 assert.deepEqual(await state(VALID_KEY),saved);assert.equal((await clients(VALID_KEY)).length,1);
 const legacy=await fetch(origin+'/api/ai01/create',{method:'POST'});assert.equal(legacy.status,410);
 await stop();
 ok('PROCESS_RESTART_NO_DUPLICATE_LEGACY_CLOSED');
 const archived=await guardedClientAction({pool,type:'client_update',p:{...CARD,id:created.id,revision:created.revision,status:'archived'},key:randomUUID(),...writerContext});
 assert.equal(archived.item.status,'archived');assert.equal((await clients(VALID_KEY))[0].status,'archived');assert.deepEqual(await state(VALID_KEY),saved);
 assert.deepEqual(await clients(control),oldRow);
 ok('CANONICAL_ARCHIVE_PRESERVES_RECEIPT_CONTROL');
 await db.query('REVOKE INSERT(request_key,payload) ON '+tbl+' FROM vbos_ai_assistant_test');
 await db.query('ALTER ROLE vbos_ai_assistant_test IN DATABASE vbos_ai01_crm_test RESET default_transaction_read_only');
 await expectDenied("INSERT INTO "+tbl+"(request_key,payload) VALUES('ad13a501-0565-4bf0-8be3-265e1a020001','{}')");
 await assistant.end();assistant=new pg.Client({connectionString:assistantUrl,ssl:false});await assistant.connect();
 assert.equal((await assistant.query("SHOW transaction_read_only")).rows[0].transaction_read_only,'on');
 assert.deepEqual(await state(VALID_KEY),saved);
 ok('REVOKE_INTAKE_RESTORE_ROLE_DEFAULT_KEEP_RECEIPT');
 console.log('NEON_DIRECT_PG17_DONE '+checks+'/8');
}finally{await stop();if(assistant)await assistant.end().catch(()=>{});await pool.end();await db.end()}
