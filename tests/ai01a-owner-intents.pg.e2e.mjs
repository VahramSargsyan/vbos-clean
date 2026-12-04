// Disposable CI only; no production or hosted credentials.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {randomBytes,randomUUID,createHash,createHmac} from 'node:crypto';
import pg from 'pg';
import {syntheticCard} from '../ai01a-owner-intents.mjs';
const url=process.env.AI01_TEST_DATABASE_URL;
if(process.env.CI!=='true'||!url)throw Error('CI_ONLY');
const u=new URL(url);
if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_ai01_crm_test'||u.search||u.hash)throw Error('DISPOSABLE_ONLY');
const db=new pg.Client({connectionString:url,ssl:false});
const port=34281,base='http://127.0.0.1:'+port,owner='ai01-owner',installation=randomUUID(),grant=randomUUID(),claim=randomBytes(24).toString('hex');
const sha=x=>createHash('sha256').update(x).digest('hex'),release=process.env.GITHUB_SHA;
const password='Synthetic-only-password-12345';
const env={PATH:process.env.PATH,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',PORT:String(port),DATABASE_URL:url,COOKIE_KEY:randomBytes(32).toString('hex'),CLAIM_TOKEN_SHA256:sha(claim),ALLOWED_ORIGIN:base,AI01_ENABLED:'true',AI01_DB_HOST:u.hostname,AI01_DB_ROLE:decodeURIComponent(u.username),AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:grant,AI01_OWNER:owner,AI01_SIGNING_KEY:randomBytes(32).toString('hex'),RENDER_GIT_COMMIT:release,AI01A_ENABLED:'true'};
let server,cookie='',checks=0;
const pass=name=>{checks++;console.log('AI01A_PG17_PASS',name)};
async function request(path,body,{session=false,origin=base,headers={}}={}){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(session?{Cookie:typeof session==='string'?session:cookie}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 const ct=r.headers.get('content-type')??'';
 return {status:r.status,body:ct.startsWith('application/json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0]??''};
}
const status=(r,n)=>{assert.equal(r.status,n,'HTTP '+r.status+' expected '+n+' '+String(r.body?.error??''));return r.body};
const input={card:syntheticCard,installation,release};
const route=(op,p,opts={})=>request('/api/ai01a/'+op,p,opts);
const own=(op,p,opts={})=>route(op,p,{session:true,...opts});
const count=async()=> (await db.query("SELECT (SELECT count(*)::int FROM public.mvp_clients) AS clients,(SELECT count(*)::int FROM ai01_crm.owner_intents WHERE state='committed') AS receipts,(SELECT count(*)::int FROM ai01_crm.grants) AS grants,(SELECT count(*)::int FROM ai01_crm.owner_intents) AS intents")).rows[0];
const armFixture=()=>db.query("UPDATE ai01_crm.owner_pilot SET armed_at=now(),admission_until=now()+interval '30 minutes',closed_at=NULL WHERE singleton"); // test fixture only; no production rearm path.
async function start(enabled=true){
 server=spawn(process.execPath,['server.mjs'],{env:{...env,AI01A_ENABLED:String(enabled)},stdio:'ignore'});
 for(let i=0;i<120;i++){if(server.exitCode!==null)throw Error('SERVER_EXITED');try{const h=await request('/health');if(h.status===200){assert.equal(h.body.ai01Installation,installation);assert.equal(h.body.commit,release);assert.equal(h.body.ai01aProtocol,enabled?'OWNER_INTENT_V1':undefined);return}}catch(e){if(e.code==='ERR_ASSERTION')throw e}await new Promise(r=>setTimeout(r,100))}
 throw Error('SERVER_NOT_READY');
}
async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){const p=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await p}server=null}
const inspect=async d=>status(await own('inspect',{intentId:d.intentId}),200);
const args=v=>({intentId:v.intentId,payloadDigest:v.payloadDigest,pairing:v.pairing,csrf:v.csrf});
const login=async()=>{const r=await request('/api/login',{login:owner,password});status(r,200);cookie=r.cookie;assert.ok(cookie)};
const newIntent=async()=>status(await route('intent',input),201);
try{
 await db.connect();
 const b=(await db.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname IN ('public','ai01_crm')) AS tables")).rows[0];
 assert.equal(b.db,'vbos_ai01_crm_test');assert.ok(b.version>=170000&&b.version<180000);assert.equal(b.tables,0);
 for(const p of ['../schema.sql','../migrations/0014_crm_lead_conversion_TEST_ONLY.sql','../migrations/0023_crm15a_client_profile_TEST_ONLY.sql','../migrations/ai01_crm_isolated_TEST_ONLY.sql'])await db.query(readFileSync(new URL(p,import.meta.url),'utf8'));
 await db.query('INSERT INTO ai01_crm.identity(lane,installation_id) VALUES($1,$2)',['AI01_CRM_TEST',installation]);
 const migration=readFileSync(new URL('../migrations/ai01a_owner_intents_TEST_ONLY.sql',import.meta.url),'utf8');
 await db.query(migration);await db.query(migration);
 await start(false);
 const setup=await request('/api/setup',{claimCode:claim,login:owner,password});status(setup,201);cookie=setup.cookie;
 status(await route('intent',input),404);status(await request('/api/ai01/search',{q:'test'},{headers:{Authorization:'Bearer '+'a'.repeat(64)}}),410);
 assert.deepEqual(await count(),{clients:0,receipts:0,grants:0,intents:0});pass('default closed and legacy disabled without grant lookup');
 await stop();await start();
 status(await route('intent',input),403);await armFixture();
 const hashBefore=(await db.query("SELECT setting_value FROM public.mvp_settings WHERE setting_key='password_hash'")).rows[0].setting_value;
 status(await route('intent',{...input,owner}),400);
 status(await route('intent',{...input,installation:randomUUID()}),400);
 status(await route('intent',{...input,release:'0'.repeat(40)}),400);
 status(await route('intent',{...input,card:{...syntheticCard,name:'not allowed'}}),400);
 status(await route('intent',{...input,card:{...syntheticCard,notes:'a'.repeat(2000)}}),413);
 status(await route('intent',input,{headers:{Authorization:'Bearer '+'a'.repeat(64)}}),400);
 pass('strict synthetic scope, exact target, size and no bearer');
 const two=await Promise.all([route('intent',input),route('intent',input)]);
 assert.deepEqual(two.map(x=>x.status).sort(),[201,429]);const d=two.find(x=>x.status===201).body;
 assert.equal(d.saved,false);assert.equal(d.clientId,undefined);assert.equal(d.card,undefined);assert.equal(d.csrf,undefined);
 assert.deepEqual(await count(),{clients:0,receipts:0,grants:0,intents:1});
 status(await request('/ai01a/approval?intent='+d.intentId),200);
 assert.equal((await count()).clients,0);
 status(await route('inspect',{intentId:d.intentId}),401);status(await route('confirm',{}),401);
 status(await request('/api/catalog?entity=clients&q=AI01A'),401);
 status(await request('/api/ai01a/inspect?intent='+d.intentId),404);
 for(const op of ['search','draft','create','readback','approve','revoke'])status(await request('/api/ai01/'+op,{}, {headers:{Authorization:'Bearer '+'a'.repeat(64)}}),410);
 pass('bounded concurrent intent, no preapproval CRM read/write or public receipt');
 const v=await inspect(d);
 assert.equal(v.card.name,syntheticCard.name);assert.equal(v.pairing,d.pairing);
 status(await own('inspect',{intentId:d.intentId},{origin:'https://other.example'}),403);
 status(await own('inspect',{intentId:d.intentId},{session:'vbos_sid=forged'}),401);
 status(await own('inspect',{intentId:d.intentId},{headers:{'Sec-Fetch-Site':'cross-site'}}),403);
 const old=String(Date.now()-3600000)+'.'+randomBytes(18).toString('base64url');
 status(await own('inspect',{intentId:d.intentId},{session:'vbos_sid='+old+'.'+createHmac('sha256',env.COOKIE_KEY).update(old).digest('hex')}),403);
 status(await own('confirm',{...args(v),owner}),400);
 status(await own('confirm',{...args(v),csrf:'a'.repeat(64)}),403);
 status(await own('confirm',{...args(v),payloadDigest:'a'.repeat(64)}),403);
 status(await own('confirm',{...args(v),pairing:'000000000000'}),403);
 status(await own('confirm',{...args(v),intentId:randomUUID()}),404);
 pass('actual owner session, freshness, origin, CSRF, immutable digest/pairing');
 await db.query('UPDATE ai01_crm.owner_intents SET release_sha=$2 WHERE request_key=$1',[d.intentId,'0'.repeat(40)]);
 status(await own('inspect',{intentId:d.intentId}),403);
 await db.query('UPDATE ai01_crm.owner_intents SET release_sha=$2 WHERE request_key=$1',[d.intentId,release]);
 await db.query("UPDATE ai01_crm.owner_intents SET payload=jsonb_set(payload,'{name}',to_jsonb('tampered'::text)) WHERE request_key=$1",[d.intentId]);
 status(await own('inspect',{intentId:d.intentId}),403);
 await db.query("UPDATE ai01_crm.owner_intents SET payload=jsonb_set(payload,'{name}',to_jsonb($2::text)) WHERE request_key=$1",[d.intentId,syntheticCard.name]);
 pass('stored release and payload tamper denied');
 // A correctly signed expired synthetic fixture: expiry is tested independently of HMAC corruption.
 const expires=new Date(Date.now()-1000),created=new Date(expires.getTime()-60000);
 const envelope=['AI01_CRM_TEST','vbos_ai01_crm_test',installation,release,owner,'client_create',d.intentId,v.payloadDigest,expires.getTime()];
 const mac=createHmac('sha256',Buffer.from(env.AI01_SIGNING_KEY,'hex')).update(JSON.stringify(['AI01A_V1','intent',envelope])).digest('hex');
 await db.query('UPDATE ai01_crm.owner_intents SET created_at=$2,expires_at=$3,envelope_mac=$4 WHERE request_key=$1',[d.intentId,created,expires,mac]);
 const expired=status(await own('inspect',{intentId:d.intentId}),403);assert.match(JSON.stringify(expired),/INTENT_INACTIVE/);
 const revoked=await newIntent(),rv=await inspect(revoked);
 status(await own('revoke',args(rv)),200);status(await own('confirm',args(rv)),403);status(await route('intent',input),403);
 pass('expiry and revocation fail closed');
 await armFixture();
 const logged=await newIntent(),lv=await inspect(logged),oldCookie=cookie;
 status(await request('/api/logout',{}, {session:true}),200);
 status(await own('confirm',args(lv),{session:oldCookie}),403);
 await new Promise(r=>setTimeout(r,20));await login();await armFixture();
 status(await own('confirm',args(lv)),403);
 pass('logout invalidates old cookie for AI01A and revokes pending');
 const next=await newIntent(),nv=await inspect(next);
 const fixture=status(await request('/api/action',{type:'client_create',payload:{name:'SYNTHETIC DUPLICATE FIXTURE',phone:syntheticCard.phone,requestKey:randomUUID()}},{session:true}),200).item;
 status(await own('confirm',args(nv)),409);
 assert.equal((await count()).receipts,0);
 status(await request('/api/action',{type:'client_update',payload:{id:fixture.id,revision:fixture.revision,name:fixture.name,phone:fixture.phone,status:'archived'}},{session:true}),200);
 pass('existing canonical phone duplicate guard and normal UI writer');
 await db.query("ALTER TABLE ai01_crm.owner_intents ADD CONSTRAINT synthetic_receipt_failure CHECK(state<>'committed')");
 try{
  status(await own('confirm',args(nv)),500);
  assert.equal((await count()).clients,1);assert.equal((await count()).receipts,0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.mvp_clients WHERE request_key=$1',[next.intentId])).rows[0].n,0);
 }finally{await db.query('ALTER TABLE ai01_crm.owner_intents DROP CONSTRAINT synthetic_receipt_failure')}
 pass('forced receipt failure rolls canonical row back atomically');
 const both=await Promise.all([own('confirm',args(nv)),own('confirm',args(nv))]);
 const a=status(both[0],200),z=status(both[1],200);
 assert.equal(a.clientId,z.clientId);assert.notEqual(a.replayed,z.replayed);
 const row=(await db.query('SELECT id::text,request_key::text,name,phone FROM public.mvp_clients WHERE request_key=$1',[next.intentId])).rows[0];
 assert.equal(row.id,a.clientId);assert.equal(row.name,syntheticCard.name);
 assert.equal((await count()).clients,2);assert.equal((await count()).receipts,1);assert.equal((await count()).grants,0);
 const repeat=status(await own('confirm',args(nv)),200);assert.equal(repeat.clientId,a.clientId);assert.equal(repeat.replayed,true);
 const ui=status(await request('/api/catalog?entity=clients&q='+a.clientId,undefined,{session:true}),200);assert.equal(ui.items[0].id,a.clientId);
 pass('concurrent and repeated approval exactly one canonical client and receipt; UI readback');
 await stop();await start();const recovered=await inspect(next);assert.equal(recovered.clientId,a.clientId);
 status(await route('intent',input),429);
 status(await own('revoke',args(recovered)),200);
 status(await own('confirm',args(recovered)),403);
 status(await route('intent',input),403);
 assert.equal((await inspect(next)).clientId,a.clientId);
 assert.equal((await db.query("SELECT setting_value FROM public.mvp_settings WHERE setting_key='password_hash'")).rows[0].setting_value,hashBefore);
 pass('restart reconciliation, consumed pilot, close, preserved receipt and credentials');
 // Recovery demonstration on the same disposable PostgreSQL service, new restore database.
 await stop();
 const container=process.env.AI01_PG_CONTAINER;
 if(!/^[a-f0-9]{12,64}$/.test(container??''))throw Error('DISPOSABLE_CONTAINER_REQUIRED');
 const docker=(args,options={})=>execFileSync('docker',['exec',...args],{maxBuffer:32*1024*1024,...options});
 const dump=docker([container,'pg_dump','-U','postgres','-Fc','vbos_ai01_crm_test']);
 await db.query('CREATE DATABASE vbos_ai01a_restore');
 docker(['-i',container,'pg_restore','-U','postgres','--exit-on-error','-d','vbos_ai01a_restore'],{input:dump});
 const restoreUrl=url.replace('/vbos_ai01_crm_test','/vbos_ai01a_restore');
 const restored=new pg.Client({connectionString:restoreUrl,ssl:false});
 await restored.connect();
 try{
  const digestQuery="SELECT encode(sha256(convert_to(jsonb_build_object('owner',(SELECT jsonb_agg(to_jsonb(s) ORDER BY setting_key) FROM public.mvp_settings s),'clients',(SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM public.mvp_clients c),'intents',(SELECT jsonb_agg(to_jsonb(i) ORDER BY request_key) FROM ai01_crm.owner_intents i),'pilot',(SELECT to_jsonb(p) FROM ai01_crm.owner_pilot p WHERE singleton),'identity',(SELECT to_jsonb(i) FROM ai01_crm.identity i WHERE singleton),'grants',(SELECT count(*) FROM ai01_crm.grants))::text,'UTF8')),'hex') AS digest";
  assert.equal((await restored.query(digestQuery)).rows[0].digest,(await db.query(digestQuery)).rows[0].digest);
  const r=(await restored.query("SELECT count(*)::int AS n FROM ai01_crm.owner_intents WHERE state='committed' AND client_id=$1",[a.clientId])).rows[0];assert.equal(r.n,1);
 }finally{await restored.end()}
 pass('actual pg_dump/pg_restore and owner/client/receipt/pilot/identity digest parity');
 console.log('AI01A_PG17_ASSERTION_GROUPS='+checks);
}finally{await stop();await db.end()}
