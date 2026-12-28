import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {receiptSigner,verifyReceipt,digest} from '../isolated-command-engine.mjs';
const url=process.env.AI01_SCOPED_TEST_DATABASE_URL;
const u=new URL(url||'');
if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_ai01_crm_test'||u.username!=='postgres')throw Error('DISPOSABLE_ONLY');
const db=new pg.Client({connectionString:url,ssl:false});
const pass=()=>randomBytes(32).toString('hex'),rp=pass(),secret=pass(),claim=pass(),token=randomBytes(32).toString('base64url');
const release='a'.repeat(40),installation=randomUUID(),grant=randomUUID(),rid=randomUUID(),owner='ai01-owner';
const port=34328,origin='http://127.0.0.1:'+port,path='/api/assistant/client-create';
const runtime=new URL(url);runtime.username='vbos_ai01_runtime';runtime.password=rp;
let server,logs='',cookie;
const hash=s=>createHash('sha256').update(s).digest('hex');
async function start(overrides={}){
 const now=Date.now();
 const env={PATH:process.env.PATH,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',PORT:String(port),DATABASE_URL:runtime.toString(),COOKIE_KEY:pass(),CLAIM_TOKEN_SHA256:hash(claim),ALLOWED_ORIGIN:origin,AI01_ENABLED:'true',AI01_DB_HOST:'127.0.0.1',AI01_DB_ROLE:'vbos_ai01_runtime',AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:grant,AI01_OWNER:owner,AI01_SIGNING_KEY:secret,RENDER_GIT_COMMIT:release,AI01A_ENABLED:'false',NEON_DIRECT_TEST_ENABLED:'false',ICE_TEST_ENABLED:'false',AI_CLIENT_CREATE_TEST_ENABLED:'true',AI_CLIENT_CREATE_TEST_RELEASE:release,AI_CLIENT_CREATE_TEST_TOKEN_SHA256:hash(token),AI_CLIENT_CREATE_TEST_REQUEST_ID:rid,AI_CLIENT_CREATE_TEST_START_MS:String(now-1000),AI_CLIENT_CREATE_TEST_END_MS:String(now+180000),...overrides};
 logs='';server=spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',b=>{logs+=b});server.stderr.on('data',b=>{logs+=b});
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('SERVER_EXIT '+logs.slice(-1000));try{const r=await fetch(origin+'/health');if(r.ok){const h=await r.json();assert.equal(h.ai01Installation,installation);assert.equal(h.commit,release);return}}catch(e){if(e.code==='ERR_ASSERTION')throw e}await new Promise(r=>setTimeout(r,100));}
 throw Error('SERVER_NOT_READY '+logs.slice(-1000));
}
async function stop(){if(server&&server.exitCode===null){await new Promise(r=>{server.once('exit',r);server.kill();});}server=null;}
async function req(p,data,headers={},method='POST'){const r=await fetch(origin+p,{method,headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
const auth={Authorization:'Bearer '+token};
const card={name:'AI TEST Scoped client example',phone:'5550145',email:'',address:'',notes:'Synthetic scoped call'};
const packet={requestId:rid,client:card};
const count=async()=>Number((await db.query('SELECT count(*) FROM public.mvp_clients')).rows[0].count);
try{
 await db.connect();
 const identity=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*) FROM pg_tables WHERE schemaname IN ('public','ai01_crm'))::int n")).rows[0];
 assert.equal(identity.db,'vbos_ai01_crm_test');assert.equal(identity.n,0);assert.ok(identity.v>=170000&&identity.v<180000);
 await db.query("CREATE ROLE vbos_ai01_test_owner NOLOGIN; CREATE ROLE vbos_ai01_runtime LOGIN NOINHERIT PASSWORD '"+rp+"'; CREATE ROLE vbos_ai_assistant_test LOGIN NOINHERIT PASSWORD '"+pass()+"'; ALTER DATABASE vbos_ai01_crm_test OWNER TO vbos_ai01_test_owner; ALTER ROLE vbos_ai_assistant_test SET default_transaction_read_only=on; SET ROLE vbos_ai01_test_owner");
 for(const p of ['../schema.sql','../migrations/0014_crm_lead_conversion_TEST_ONLY.sql','../migrations/0023_crm15a_client_profile_TEST_ONLY.sql','../migrations/ai01_crm_isolated_TEST_ONLY.sql','../migrations/ai01a_owner_intents_TEST_ONLY.sql']){
  if(p.includes('ai01a_owner'))await db.query('INSERT INTO ai01_crm.identity(lane,installation_id) VALUES($1,$2)',['AI01_CRM_TEST',installation]);
  await db.query(readFileSync(new URL(p,import.meta.url),'utf8'));
 }
 await db.query('GRANT USAGE ON SCHEMA ai01_crm TO vbos_ai_assistant_test,vbos_ai01_runtime; GRANT SELECT(lane) ON ai01_crm.identity TO vbos_ai_assistant_test; GRANT SELECT ON ai01_crm.identity,ai01_crm.owner_pilot TO vbos_ai01_runtime; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO vbos_ai01_runtime');
 for(const p of ['../migrations/ice_v1_business_TEST_ONLY.sql','../migrations/ice_v2_owner_batch_business_TEST_ONLY.sql','../migrations/ice_v3_variable_business_TEST_ONLY.sql'])await db.query(readFileSync(new URL(p,import.meta.url),'utf8'));
 await start();
 assert.equal((await req(path,packet,auth)).status,403); // owner not created
 const setup=await req('/api/setup',{claimCode:claim,login:owner,password:'SYNTHETIC-only-Test-pass-12345'},{Origin:origin});
 assert.equal(setup.status,201);cookie=setup.cookie;
 for(const [headers,status] of [[{},401],[{Authorization:'Bearer '+randomBytes(32).toString('base64url')},401],[{...auth,Origin:origin},403],[{...auth,Cookie:cookie},403]])assert.equal((await req(path,packet,headers)).status,status);
 assert.equal((await req(path,{...packet,requestId:randomUUID()},auth)).status,403);
 assert.equal((await req(path,{...packet,type:'client_update'},auth)).status,400);
 assert.equal((await req(path,{...packet,client:{...card,status:'archived'}},auth)).status,400);
 assert.equal((await req(path,{...packet,client:{...card,name:'Not synthetic'}},auth)).status,400);
 assert.equal((await req(path,{...packet,client:{...card,phone:'094111222'}},auth)).status,400);
 assert.equal((await req(path,{...packet,client:{...card,email:'person@example.com'}},auth)).status,400);
 assert.equal((await req('/api/action',{type:'client_create',payload:card},auth)).status,401);
 assert.equal((await req('/api/finance/post',{amount:1},auth)).status,401);
 assert.equal(await count(),0);
 console.log('SCOPED_HOSTED_TEST_AUTH_IDENTITY_AND_OPERATION_PASS');
 const [one,two]=await Promise.all([req(path,packet,auth),req(path,packet,auth)]);
 assert.equal(one.status,200,JSON.stringify(one.body));assert.equal(two.status,200,JSON.stringify(two.body));assert.deepEqual(one.body,two.body);assert.equal(await count(),1);
 assert.equal(one.body.receipt.operation,'client_create');assert.equal(one.body.receipt.installation,installation);assert.equal(one.body.receipt.release,release);assert.equal(one.body.receipt.requestId,rid);assert.equal(one.body.receipt.payloadDigest,digest(card));
 const signer=receiptSigner(secret);assert.equal(one.body.receipt.keyId,signer.keyId);assert.equal(verifyReceipt(one.body.receipt,one.body.signature,signer.publicKey),true);
 const actual=(await db.query('SELECT name,phone,email,address,notes,request_key::text FROM public.mvp_clients WHERE id=$1',[one.body.receipt.clientId])).rows;
 assert.deepEqual(actual,[{...card,request_key:one.body.receipt.requestKey}]);
 assert.equal((await req(path,{...packet,client:{...card,name:'AI TEST Changed'}},auth)).status,409);
 assert.equal(await count(),1);
 console.log('SCOPED_HOSTED_TEST_COMMIT_SIGNED_READBACK_REPLAY_PASS');
 const native=await req('/api/action',{type:'client_create',payload:{name:'Native synthetic',phone:'5550146',requestKey:randomUUID()}},{Origin:origin,Cookie:cookie});
 assert.equal(native.status,200);assert.equal(await count(),2);
 const receipts=(await db.query('SELECT count(*)::int n FROM ai01_crm.isolated_command_receipts')).rows[0].n;assert.equal(receipts,0);
 await stop();await start({AI_CLIENT_CREATE_TEST_RELEASE:'b'.repeat(40)});assert.equal((await req(path,packet,auth)).status,404);
 await stop();await start({AI_CLIENT_CREATE_TEST_ENABLED:'false'});assert.equal((await req(path,packet,auth)).status,404);
 await stop();await start({AI_CLIENT_CREATE_TEST_START_MS:String(Date.now()-60000),AI_CLIENT_CREATE_TEST_END_MS:String(Date.now()-1000)});assert.equal((await req(path,packet,auth)).status,404);
 await stop();await start({AI_CLIENT_CREATE_TEST_TOKEN_SHA256:hash(randomBytes(32).toString('base64url'))});assert.equal((await req(path,packet,auth)).status,401);
 assert.equal(await count(),2);
 console.log('SCOPED_HOSTED_TEST_PIN_EXPIRED_REVOKED_NATIVE_PASS');
}finally{await stop();await db.end();}
