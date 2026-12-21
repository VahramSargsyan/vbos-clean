// Two independent disposable PG17 clusters, no hosted credentials or data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {createIsolatedProcessor,receiptSigner,verifyReceipt,digest,CARD,queueConnection,issueTestCommandAuthorization,verifyTestCommandAuthorization,verifyBoundReceipt} from '../isolated-command-engine.mjs';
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
const enqueue=(key,payload,op='client_create',v=3)=>sub.query('INSERT INTO ice.commands(request_key,contract_version,operation,payload) VALUES($1,$2,$3,$4) RETURNING request_key',[key,v,op,payload]);
class AppError extends Error{constructor(status,message){super(message);this.status=status}}
const requireText=(v,max=180)=>{const s=String(v??'').trim();if(!s||s.length>max)throw new AppError(400,'required');return s};
const optText=(v,max=2000)=>{const s=String(v??'').trim();if(s.length>max)throw new AppError(400,'length');return s};
const allow=(v,values)=>{if(!values.includes(v))throw new AppError(400,'enum');return v};
const uuid=v=>{assert.match(v,/^[a-f0-9-]{36}$/);return v};
const safeRevision=v=>{assert.ok(Number.isSafeInteger(v)&&v>0);return v};
const writerContext={AppError,requireText,optText,allow,uuid,safeRevision};
const startMs=Date.now()-1000,endMs=startMs+20*60*1000,permit={enabled:true,approvedRelease:release,startMs,endMs};
const config={environment:'AI01_CRM_TEST',database:'vbos_ai01_crm_test',role:'vbos_ai01_runtime',installation,owner:'ai01-owner',grantId:grant,signingKey:secret};
const signer=receiptSigner(secret);
const deps={queuePool:qp,businessPool:pool,config,queueInstallation,release,permit,normalizeCard,guardedClientActionInTransaction,writerContext,signer};

const claim=pass();const port=34283,origin='http://127.0.0.1:'+port;
const env={PATH:process.env.PATH,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',PORT:String(port),DATABASE_URL:runtimeUrl,COOKIE_KEY:pass(),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),ALLOWED_ORIGIN:origin,AI01_ENABLED:'true',AI01_DB_HOST:'127.0.0.1',AI01_DB_ROLE:'vbos_ai01_runtime',AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:grant,AI01_OWNER:'ai01-owner',AI01_SIGNING_KEY:secret,RENDER_GIT_COMMIT:release,AI01A_ENABLED:'true',NEON_DIRECT_TEST_ENABLED:'false',ICE_TEST_ENABLED:'true',ICE_TEST_RELEASE:release,ICE_TEST_START_MS:String(startMs),ICE_TEST_END_MS:String(endMs),ICE_TEST_QUEUE_URL:workerUrl,ICE_TEST_QUEUE_INSTALLATION:queueInstallation};
async function start(enabled=true,overrides={}){
 logs='';server=spawn(process.execPath,['server.mjs'],{env:{...env,ICE_TEST_ENABLED:String(enabled),...overrides},stdio:['ignore','pipe','pipe']});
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
 await db.query(bm);
 await qa.query("CREATE ROLE vbos_ice_owner NOLOGIN; CREATE ROLE vbos_ice_submitter LOGIN NOINHERIT PASSWORD '"+sp+"'; CREATE ROLE vbos_ice_worker LOGIN NOINHERIT PASSWORD '"+wp+"'; ALTER DATABASE vbos_ice_test OWNER TO vbos_ice_owner; REVOKE CONNECT,TEMP ON DATABASE vbos_ice_test FROM PUBLIC; GRANT CONNECT ON DATABASE vbos_ice_test TO vbos_ice_submitter,vbos_ice_worker; REVOKE CREATE ON SCHEMA public FROM PUBLIC; SET ROLE vbos_ice_owner");
 await qa.query(qm);
 await qa.query('INSERT INTO ice.identity(installation_id) VALUES($1)',[queueInstallation]);
 await sub.connect();
 assert.equal((await clients(control)).length,1);

 await qa.query('REVOKE INSERT(request_key,contract_version,operation,payload) ON ice.commands FROM vbos_ice_submitter');
 await qa.query(readFile('../migrations/ice_v2_operational_queue_TEST_ONLY.sql'));
 await db.query(readFile('../migrations/ice_v2_owner_batch_business_TEST_ONLY.sql'));
 await qa.query(readFile('../migrations/ice_v2_owner_tickets_queue_TEST_ONLY.sql'));
 await db.query(readFile('../migrations/ice_v3_variable_business_TEST_ONLY.sql'));
 await qa.query(readFile('../migrations/ice_v3_variable_queue_TEST_ONLY.sql'));
 await qa.query('GRANT INSERT(request_key,contract_version,operation,payload) ON ice.commands TO vbos_ice_submitter');

 const password=pass()+'A1!';
 let cookie='';
 async function http(path,{method='GET',body,csrf,session=cookie,requestOrigin=origin}={}){
  const headers={};if(session)headers.cookie=session;
  if(method==='POST'){headers.origin=requestOrigin;headers['content-type']='application/json';if(csrf)headers['x-ice-csrf']=csrf;}
  const r=await fetch(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
  const data=await r.json();return {status:r.status,data,cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 const tickets=async()=>(await sub.query('SELECT request_key::text,payload,expires_ms FROM ice.available_authorizations ORDER BY request_key')).rows;
 const requestTicket=k=>sub.query("INSERT INTO ice.commands(request_key,contract_version,operation,payload) SELECT request_key,3,'client_create',payload FROM ice.available_authorizations WHERE request_key=$1 RETURNING request_key",[k]);
 async function login(){const a=await http('/api/login',{method:'POST',body:{login:config.owner,password},session:''});assert.equal(a.status,200);cookie=a.cookie;assert.ok(cookie);}
 const cards=[{name:'TEST Aram Example',phone:'5550101',email:'aram@example.invalid',address:'TEST Street 12',notes:'Synthetic kitchen repair'},{name:'TEST Mariam Example',phone:'5550102',email:'mariam@example.invalid',address:'TEST Street 15',notes:'Synthetic heating request'}];
 let activePreview='';
 const post=(confirm,csrf,options={})=>http('/api/ice/owner-batch',{method:'POST',body:confirm==='AUTHORIZE_CLIENT_CARDS'?{confirm,cards,previewId:activePreview}:{confirm},csrf,...options});
 const prepare=(csrf,cards,options={})=>post('PREVIEW_CLIENT_CARDS',csrf,{body:{confirm:'PREVIEW_CLIENT_CARDS',cards},...options});
 const approval=(csrf,cards,previewId,options={})=>post('AUTHORIZE_CLIENT_CARDS',csrf,{body:{confirm:'AUTHORIZE_CLIENT_CARDS',cards,previewId},...options});
 const countBatches=async()=>(await db.query('SELECT count(*)::int n FROM ai01_crm.ice_owner_batches')).rows[0].n;
 const countClients=async()=>(await db.query('SELECT count(*)::int n FROM public.mvp_clients')).rows[0].n;
 const single={name:'TEST Single Client',phone:'5550199',email:'single@example.invalid',address:'TEST Street 99',notes:'<img src=x onerror=alert(1)> TEST literal'};
 async function mobileSingle(csrf){
  const initialClients=await countClients(),initialBatches=await countBatches();
  const browser=await chromium.launch({headless:true});
  try{
   const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   const page=await ctx.newPage();page.setDefaultTimeout(15000);
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));
   await page.goto(origin+'/ice/owner');
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Сначала войди'));
   assert.equal(await page.locator('#paste').isDisabled(),true);
   const sep=cookie.indexOf('=');await ctx.addCookies([{name:cookie.slice(0,sep),value:cookie.slice(sep+1),url:origin}]);
   await page.reload();await page.locator('#paste').fill('not JSON');
   await page.locator('#preview').click();
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('корректный JSON'));
   assert.equal(await countBatches(),initialBatches);assert.equal(await countClients(),initialClients);
   const paste=async()=>{await page.locator('#paste').fill(JSON.stringify({...single,name:'  '+single.name+'  '}));const resp=page.waitForResponse(r=>r.url().endsWith('/api/ice/owner-batch')&&r.request().method()==='POST');await page.locator('#preview').click();const result=await resp;assert.equal(result.status(),200);await page.locator('#review').waitFor({state:'visible'});const body=await result.json();assert.deepEqual(body.cards,[single]);assert.equal(body.fixedFields.status,'active');assert.equal(await page.locator('#paste').inputValue(),'');assert.equal(await page.locator('#fields article').count(),1);assert.equal(await page.locator('[data-field="name"]').textContent(),single.name);assert.equal(await page.locator('[data-field="notes"]').textContent(),single.notes);assert.equal(await page.locator('#fields img').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);return body.previewId;};
   const cancelled=await paste();
   assert.equal((await tickets()).length,0);assert.equal(await countBatches(),initialBatches);assert.equal(await countClients(),initialClients);
   await page.locator('#cancel').click();await page.locator('#review').waitFor({state:'hidden'});assert.equal(await page.locator('#paste').inputValue(),'');assert.equal(await page.locator('#fields article').count(),0);
   assert.equal((await approval(csrf,[single],cancelled)).status,403);
   const id=await paste();
   assert.equal((await approval(csrf,[{...single,name:'TEST altered'}],id)).status,409);
   assert.equal((await approval(csrf,[single],randomUUID())).status,403);
   const other=await http('/api/login',{method:'POST',body:{login:config.owner,password},session:''});assert.equal(other.status,200);
   const otherCsrf=(await http('/api/ice/owner-batch',{session:other.cookie})).data.csrf;
   assert.notEqual(otherCsrf,csrf);
   assert.equal((await approval(otherCsrf,[single],id,{session:other.cookie})).status,403);
   assert.equal(await countBatches(),initialBatches);assert.equal(await countClients(),initialClients);assert.equal((await tickets()).length,0);
   ok('MOBILE_CHROMIUM_PASTE_NORMALIZED_PREVIEW_CANCEL_TAMPER_SESSION_NO_PREAPPROVAL_WRITE');
   let lost=false;
   await page.route('**/api/ice/owner-batch',async route=>{
    let body;try{body=route.request().postDataJSON()}catch{}
    if(!lost&&body?.confirm==='AUTHORIZE_CLIENT_CARDS'){
     lost=true;const actual=await route.fetch();assert.equal(actual.status(),200);await route.abort();return;
    }
    await route.continue();
   });
   await page.locator('#authorize').click();
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Результат не подтверждён'));
   assert.equal(lost,true);assert.equal(await page.locator('#cancel').isDisabled(),true);assert.equal(await page.locator('#paste').isDisabled(),true);
   const issued=await tickets();assert.equal(issued.length,1);assert.equal(await countClients(),initialClients);
   assert.equal((await db.query('SELECT count(*)::int n FROM ai01_crm.ice_owner_batches WHERE card_a IS NOT NULL AND card_b IS NULL')).rows[0].n,1);
   const secondKey=(await db.query('SELECT key_b::text FROM ai01_crm.ice_owner_batches')).rows[0].key_b;
   assert.notEqual(secondKey,issued[0].request_key);
   assert.equal((await requestTicket(secondKey)).rowCount,0);
   await page.locator('#authorize').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Разрешение выдано'));
   assert.equal(await page.locator('#review').isVisible(),false);assert.equal(await page.locator('#fields article').count(),0);assert.equal(await page.locator('#paste').inputValue(),'');assert.deepEqual(await tickets(),issued);
   const ticket=issued[0];
   assert.equal((await requestTicket(ticket.request_key)).rowCount,1);
   const committed=await waitState(ticket.request_key,'committed');
   const expected={requestKey:ticket.request_key,contractVersion:3,operation:'client_create',payloadDigest:digest({contractVersion:3,operation:'client_create',payload:ticket.payload}),businessInstallation:installation,queueInstallation};
   assert.equal(verifyBoundReceipt(committed.receipt,committed.signature,signer.publicKey,expected),true);
   assert.deepEqual((await db.query('SELECT name,phone,email,address,notes FROM public.mvp_clients WHERE request_key=$1',[ticket.request_key])).rows,[single]);
   assert.equal(await countClients(),initialClients+1);assert.equal((await clients(secondKey)).length,0);
   assert.equal((await db.query('SELECT count(*)::int n FROM ai01_crm.ice_owner_batches WHERE card_a IS NOT NULL OR card_b IS NOT NULL')).rows[0].n,0);
   assert.equal((await qa.query('SELECT count(*)::int n FROM ice.authorization_tickets')).rows[0].n,0);
   assert.equal((await approval(csrf,[single],id)).status,200);assert.equal((await tickets()).length,0);
   assert.equal((await requestTicket(ticket.request_key)).rowCount,0);
   assert.deepEqual(errors,[]);await ctx.close();
   ok('MOBILE_SINGLE_CONFIRM_LOST_RESPONSE_EXACT_RETRY_SIGNED_RECEIPT_NO_DUMMY_CLEANUP');
  }finally{await browser.close();}
 }
 await start(false);
 const setupOwner=await http('/api/setup',{method:'POST',body:{claimCode:claim,login:config.owner,password},session:''});
 assert.equal(setupOwner.status,201);cookie=setupOwner.cookie;assert.ok(cookie);
 assert.equal((await http('/api/ice/owner-batch')).status,404);
 const native=await http('/api/action',{method:'POST',body:{type:'client_create',payload:{name:'NATIVE SYNTHETIC CONTROL',requestKey:randomUUID()}}});
 assert.equal(native.status,200);assert.equal(native.data.saved,true);
 await stop();ok('CURRENT_NATIVE_AUTH_AND_CANONICAL_WRITER_UNCHANGED_WHEN_ICE_DISABLED');
 await start();await login();
 assert.equal((await http('/api/ice/owner-batch',{session:''})).status,401);
 assert.equal((await post('AUTHORIZE_CLIENT_CARDS','0'.repeat(64))).status,403);
 const auth=await http('/api/ice/owner-batch');assert.equal(auth.status,200);
 let csrf=auth.data.csrf;assert.match(csrf,/^[0-9a-f]{64}$/);
 assert.equal((await post('AUTHORIZE_CLIENT_CARDS',csrf,{requestOrigin:'https://invalid.example'})).status,403);
 assert.equal((await post('ARBITRARY',csrf)).status,400);
 assert.equal((await tickets()).length,0);
 assert.equal((await approval(csrf,[cards[0]],randomUUID())).status,403);
 assert.equal((await prepare(csrf,[])).status,400);
 assert.equal((await prepare(csrf,[cards[0],cards[1],cards[0]])).status,400);
 assert.equal((await prepare(csrf,[cards[0],cards[0]])).status,400);
 assert.equal((await prepare(csrf,[{...cards[0],unexpected:'TEST'}])).status,400);
 ok('ACTUAL_HTTP_REJECTS_ANONYMOUS_CSRF_CROSS_ORIGIN_UNKNOWN_AND_UNPREVIEWED_ACTION');
 await mobileSingle(csrf);
 await stop();
 const batchStart=Date.now()-1;await start(true,{ICE_TEST_START_MS:String(batchStart),ICE_TEST_END_MS:String(batchStart+120000)});await login();
 csrf=(await http('/api/ice/owner-batch')).data.csrf;
 const prepared=await prepare(csrf,cards);assert.equal(prepared.status,200);assert.deepEqual(prepared.data.cards,cards);activePreview=prepared.data.previewId;
 assert.equal((await tickets()).length,0);
 const issued=await post('AUTHORIZE_CLIENT_CARDS',csrf);
 assert.equal(issued.status,200);assert.equal(issued.data.authorized,true);assert.equal(issued.data.maximumCommands,2);
 assert.equal(issued.data.authorizedCount,2);assert.deepEqual(Object.keys(issued.data).sort(),['authorized','authorizedCount','expiresAt','maximumCommands','operation','syntheticOnly']);
 const batch=await tickets();assert.equal(batch.length,2);
 assert.equal((await post('AUTHORIZE_CLIENT_CARDS',csrf)).status,200);
 assert.deepEqual(await tickets(),batch);
 assert.equal((await post('AUTHORIZE_CLIENT_CARDS',csrf,{body:{confirm:'AUTHORIZE_CLIENT_CARDS',cards:[{...cards[0],name:'TAMPERED'},cards[1]],previewId:activePreview}})).status,409);
 const stored=(await db.query('SELECT card_a,card_b FROM ai01_crm.ice_owner_batches WHERE card_a IS NOT NULL AND card_b IS NOT NULL')).rows[0];assert.ok(stored.card_a&&stored.card_b&&!JSON.stringify(stored).includes('Example'));assert.ok(!JSON.stringify(batch).includes('Example'));
 await denied(sub,'SELECT payload FROM ice.authorization_tickets');
 await denied(sub,"UPDATE ice.authorization_tickets SET expires_ms=0 WHERE false");
 ok('ONE_OWNER_SESSION_ISSUES_EXACT_TWO_TICKETS_IDEMPOTENTLY_WITH_RESTRICTED_QUEUE_ACL');
 for(const t of batch){
  assert.equal((await requestTicket(t.request_key)).rowCount,1);
  const committed=await waitState(t.request_key,'committed');
  const expected={requestKey:t.request_key,contractVersion:3,operation:'client_create',payloadDigest:digest({contractVersion:3,operation:'client_create',payload:t.payload}),businessInstallation:installation,queueInstallation};
  assert.equal(verifyBoundReceipt(committed.receipt,committed.signature,signer.publicKey,expected),true);
  assert.equal((await clients(t.request_key)).length,1);
 }
 const saved=(await db.query('SELECT name,phone,email,address,notes FROM public.mvp_clients WHERE request_key=ANY($1::uuid[]) ORDER BY name',[batch.map(x=>x.request_key)])).rows;assert.deepEqual(saved,cards);
 assert.equal((await db.query('SELECT count(*)::int n FROM ai01_crm.ice_owner_batches WHERE card_a IS NOT NULL OR card_b IS NOT NULL')).rows[0].n,0);
 assert.equal((await tickets()).length,0);
 assert.equal((await qa.query('SELECT count(*)::int n FROM ice.authorization_tickets')).rows[0].n,0);
 assert.equal((await post('AUTHORIZE_CLIENT_CARDS',csrf)).status,200);assert.equal((await tickets()).length,0);
 ok('TWO_AUTOMATIC_SIGNED_COMMANDS_WITH_ONE_OWNER_APPROVAL_AND_NO_EXTRA_TICKETS');
 const forge=randomUUID(),now=Date.now()-10,forged=issueTestCommandAuthorization({config,release,queueInstallation,key:forge,issuedAt:now,expiresAt:now+120000,card:normalizeCard(cards[0])});
 await enqueue(forge,forged);const deniedForge=await waitState(forge,'rejected');
 assert.equal(deniedForge.error_code,'OWNER_COMMAND_DENIED');assert.equal((await clients(forge)).length,0);
 ok('VALID_MAC_WITHOUT_OWNER_BATCH_CANNOT_CREATE_CLIENT');
 await stop();
 const newStart=Date.now()-1;await start(true,{ICE_TEST_START_MS:String(newStart),ICE_TEST_END_MS:String(newStart+120000)});await login();
 const csrf2=(await http('/api/ice/owner-batch')).data.csrf;const p2=await prepare(csrf2,cards);assert.equal(p2.status,200);activePreview=p2.data.previewId;assert.equal((await post('AUTHORIZE_CLIENT_CARDS',csrf2)).status,200);
 const second=await tickets();assert.equal(second.length,2);
 assert.equal((await post('REVOKE',csrf2)).status,200);
 await enqueue(second[0].request_key,second[0].payload);
 const deniedRevoked=await waitState(second[0].request_key,'rejected');
 assert.equal(deniedRevoked.error_code,'OWNER_COMMAND_DENIED');assert.equal((await clients(second[0].request_key)).length,0);
 await enqueue(second[1].request_key,second[1].payload);
 assert.equal((await waitState(second[1].request_key,'rejected')).error_code,'OWNER_COMMAND_DENIED');
 assert.equal((await clients(second[1].request_key)).length,0);
 assert.equal((await tickets()).length,0);
 assert.equal((await post('AUTHORIZE_CLIENT_CARDS',csrf2)).status,403);
 ok('REVOKED_BATCH_AND_STALE_OWNER_SESSION_DENIED');
 await stop();
 // Natural expiry in a short disposable window: no sleeping or hosted service action.
 const expiryStart=Date.now()-1,expiryEnd=expiryStart+10000;
 await start(true,{ICE_TEST_START_MS:String(expiryStart),ICE_TEST_END_MS:String(expiryEnd)});await login();
 const csrf3=(await http('/api/ice/owner-batch')).data.csrf;
 const expired=await prepare(csrf3,[{name:'TEST Expired Preview'}]);assert.equal(expired.status,200);
 const beforeExpiry=await countClients(),beforeExpiryBatch=await countBatches();
 await sleep(Math.max(0,expired.data.expiresAt-Date.now()+100));
 assert.equal((await approval(csrf3,[{name:'TEST Expired Preview'}],expired.data.previewId)).status,403);
 assert.equal(await countClients(),beforeExpiry);assert.equal(await countBatches(),beforeExpiryBatch);assert.equal((await tickets()).length,0);
 ok('EXPIRED_PREVIEW_NO_AUTHORIZATION_OR_CLIENT');
 await stop();await qa.query('REVOKE INSERT(request_key,contract_version,operation,payload) ON ice.commands FROM vbos_ice_submitter');
 await denied(sub,"INSERT INTO ice.commands(request_key,contract_version,operation,payload) VALUES(gen_random_uuid(),3,'client_create','{}')");
 assert.equal((await clients(control)).length,1);console.log('ICE_INTEGRATION_TOTAL '+checks+'/9');assert.equal(checks,9);
}finally{await stop();await sub.end().catch(()=>{});await qp.end().catch(()=>{});await pool.end().catch(()=>{});await qa.end().catch(()=>{});await db.end().catch(()=>{})}
