// Exact candidate checkout, disposable local PG17 only. No deployed credentials.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createServer,request as httpRequest} from 'node:http';
import {connect} from 'node:net';
import pg from 'pg';
import {syntheticCard} from '../ai01a-owner-intents.mjs';
const release='da5e32538ec5b2f526300bb52f84f2a01a152ba7',url=process.env.AI01_TEST_DATABASE_URL;
if(process.env.CI!=='true'||process.env.AI01A_SOURCE!==release||!url)throw Error('CI_EXACT_ONLY');
const u=new URL(url);
if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_ai01_crm_test'||u.search||u.hash||u.username!=='postgres')throw Error('DISPOSABLE_ONLY');
const db=new pg.Client({connectionString:url,ssl:false});
const runtime='vbos_ai01_runtime',ru=new URL(url);
ru.username=runtime;ru.password=randomBytes(24).toString('hex');
const installation=randomUUID(),claim=randomBytes(24).toString('hex'),owner='ai01-owner',password='Synthetic-password-12345',newPassword='Changed-synthetic-password-67890';
const sha=x=>createHash('sha256').update(x).digest('hex');
const port=34381,base='http://127.0.0.1:'+port;
const env={PATH:process.env.PATH,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',PORT:String(port),DATABASE_URL:ru.href,COOKIE_KEY:randomBytes(32).toString('hex'),CLAIM_TOKEN_SHA256:sha(claim),ALLOWED_ORIGIN:base,AI01_ENABLED:'true',AI01_DB_HOST:u.hostname,AI01_DB_ROLE:runtime,AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:randomUUID(),AI01_OWNER:owner,AI01_SIGNING_KEY:randomBytes(32).toString('hex'),RENDER_GIT_COMMIT:release,AI01A_ENABLED:'true'};
let server,cookie='',groups=0;
const pass=x=>{groups++;console.log('AI01A_RELEASE_GAP_PASS '+x)};
const input={card:syntheticCard,installation,release};
const route='/api/ai01a/';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function req(path,body,session='',origin=base){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(session?{Cookie:session}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]??''};
}
const status=(r,n)=>{assert.equal(r.status,n,'unexpected status '+r.status+' '+String(r.body?.error??''));return r.body};
const intent=async()=>status(await req(route+'intent',input),201);
const inspect=async d=>status(await req(route+'inspect',{intentId:d.intentId},cookie),200);
const args=v=>({intentId:v.intentId,payloadDigest:v.payloadDigest,pairing:v.pairing,csrf:v.csrf});
const counts=async()=> (await db.query("SELECT (SELECT count(*)::int FROM public.mvp_clients) clients,(SELECT count(*)::int FROM ai01_crm.owner_intents WHERE state='committed') receipts,(SELECT count(*)::int FROM ai01_crm.owner_intents) intents,(SELECT count(*)::int FROM ai01_crm.grants) grants")).rows[0];
const arm=()=>db.query("UPDATE ai01_crm.owner_pilot SET armed_at=clock_timestamp(),admission_until=clock_timestamp()+interval '29 minutes',closed_at=NULL WHERE singleton"); // disposable fixture only
async function start(){
 server=spawn(process.execPath,['server.mjs'],{env,stdio:'ignore'});
 for(let i=0;i<120;i++){if(server.exitCode!==null)throw Error('SERVER_EXITED');try{const r=await req('/health');if(r.status===200){assert.equal(r.body.commit,release);assert.equal(r.body.ai01Installation,installation);assert.equal(r.body.ai01aProtocol,'OWNER_INTENT_V1');return}}catch(e){if(e.code==='ERR_ASSERTION')throw e}await pause(100)}
 throw Error('NOT_READY');
}
async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){const done=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await done}server=null}
async function restart(){await stop();await start()}
try{
 await db.connect();
 const f=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') tables")).rows[0];
 assert.equal(f.db,'vbos_ai01_crm_test');assert.ok(f.version>=170000&&f.version<180000);assert.equal(f.tables,0);
 for(const p of ['../schema.sql','../migrations/0014_crm_lead_conversion_TEST_ONLY.sql','../migrations/0023_crm15a_client_profile_TEST_ONLY.sql','../migrations/ai01_crm_isolated_TEST_ONLY.sql'])await db.query(readFileSync(new URL(p,import.meta.url),'utf8'));
 await db.query('INSERT INTO ai01_crm.identity(lane,installation_id) VALUES($1,$2)',['AI01_CRM_TEST',installation]);
 await db.query(readFileSync(new URL('../migrations/ai01a_owner_intents_TEST_ONLY.sql',import.meta.url),'utf8'));
 // Reproduce current broad public-table CRUD and precisely planned AI01A column grants.
 // Synthetic local role/password only, never real Neon credentials.
 await db.query("CREATE ROLE "+runtime+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '"+ru.password+"'");
 await db.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public,ai01_crm TO '+runtime);
 await db.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO '+runtime);
 await db.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO '+runtime);
 await db.query('GRANT SELECT ON ai01_crm.identity,ai01_crm.grants,ai01_crm.approvals,ai01_crm.receipts,ai01_crm.owner_pilot,ai01_crm.owner_intents TO '+runtime);
 await db.query('GRANT UPDATE(revoked_at) ON ai01_crm.grants TO '+runtime+'; GRANT INSERT ON ai01_crm.approvals,ai01_crm.receipts TO '+runtime+'; GRANT UPDATE(approval_token) ON ai01_crm.approvals TO '+runtime);
 await db.query('GRANT INSERT ON ai01_crm.owner_intents TO '+runtime+'; GRANT UPDATE(state,client_id,committed_at) ON ai01_crm.owner_intents TO '+runtime+'; GRANT UPDATE(closed_at,invalidated_at) ON ai01_crm.owner_pilot TO '+runtime);
 const rt=new pg.Client({connectionString:ru.href,ssl:false});
 await rt.connect();
 try{
  const r=(await rt.query("SELECT current_user role,(SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls FROM pg_roles WHERE rolname=current_user) elevated,has_schema_privilege(current_user,'public','CREATE') public_ddl,has_schema_privilege(current_user,'ai01_crm','CREATE') ai_ddl")).rows[0];
  assert.deepEqual(r,{role:runtime,elevated:false,public_ddl:false,ai_ddl:false});
  for(const sql of ["CREATE TABLE ai01_crm.synthetic_forbidden(id int)","UPDATE ai01_crm.owner_pilot SET armed_at=now()","UPDATE ai01_crm.owner_pilot SET admission_until=now()","UPDATE ai01_crm.owner_intents SET payload='{}'::jsonb","UPDATE ai01_crm.owner_intents SET expires_at=now()","DELETE FROM ai01_crm.owner_intents","UPDATE ai01_crm.identity SET installation_id=gen_random_uuid()","INSERT INTO ai01_crm.grants(id,owner_login,token_hash,expires_at) VALUES(gen_random_uuid(),'x',repeat('a',64),now())","UPDATE ai01_crm.grants SET token_hash=repeat('a',64)"]){
   await assert.rejects(rt.query(sql),e=>e.code==='42501');
  }
 }finally{await rt.end()}
 pass('restricted role actual denials (9 SQL), no DDL or grant issue, immutable envelope and pilot arm');
 await start();
 const setup=await req('/api/setup',{claimCode:claim,login:owner,password});status(setup,201);cookie=setup.cookie;assert.ok(cookie);
 // Full 16/17 admission rate cap with valid exact requests, no control/business writes.
 for(let i=0;i<16;i++)status(await req(route+'intent',input),403);
 status(await req(route+'intent',input),429);
 assert.deepEqual(await counts(),{clients:0,receipts:0,intents:0,grants:0});
 pass('closed-admission rate cap 16/17 and no rows');
 await restart();
 // Hold two genuinely incomplete HTTP bodies; third request must be denied before parsing.
 const raw=async()=>{const s=connect(port,'127.0.0.1');await new Promise((r,j)=>{s.once('connect',r);s.once('error',j)});s.on('error',()=>{});s.write('POST /api/ai01a/intent HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 400\r\nConnection: close\r\n\r\n{');return s};
 const sockets=await Promise.all([raw(),raw()]);
 try{await pause(200);status(await req(route+'intent',input),429)}finally{for(const s of sockets)s.destroy()}
 await pause(50);assert.equal((await counts()).intents,0);
 pass('actual two in-flight body cap');
 await restart();await arm();
 const a=await intent(),av=await inspect(a),priorCookie=cookie;
 assert.ok(Date.parse(a.expiresAt)-Date.now()<=300000);
 // Password change via actual authenticated existing route, not direct SQL.
 status(await req('/api/password',{oldPassword:password,newPassword},cookie),200);
 status(await req(route+'confirm',args(av),priorCookie),403);
 const st=(await db.query("SELECT (SELECT state FROM ai01_crm.owner_intents WHERE request_key=$1) state,closed_at IS NOT NULL closed,invalidated_at IS NOT NULL invalidated FROM ai01_crm.owner_pilot",[a.intentId])).rows[0];
 assert.deepEqual(st,{state:'revoked',closed:true,invalidated:true});
 status(await req(route+'intent',input),403);
 status(await req('/api/login',{login:owner,password}),401);
 await pause(20);const li=await req('/api/login',{login:owner,password:newPassword});status(li,200);cookie=li.cookie;
 await arm();status(await req(route+'confirm',args(av),cookie),403);
 assert.equal((await counts()).clients,0);pass('password change revokes pending, closes pilot, invalidates old session and CSRF');
 // Full 8 lifetime records and expiry clipping. Admin manipulates clock only in disposable fixtures.
 await restart();
 const b=await intent();assert.ok(Date.parse(b.expiresAt)-Date.now()<=300000);
 for(let i=2;i<7;i++){
  await db.query("UPDATE ai01_crm.owner_intents SET created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' WHERE state='pending'");
  await intent();
 }
 assert.equal((await counts()).intents,7);
 await db.query("UPDATE ai01_crm.owner_intents SET created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' WHERE state='pending'");
 // Verify actual database 30m cap and clipping to admission end.
 await assert.rejects(db.query("UPDATE ai01_crm.owner_pilot SET armed_at=now(),admission_until=now()+interval '31 minutes' WHERE singleton"),e=>e.code==='23514');
 await db.query("UPDATE ai01_crm.owner_pilot SET armed_at=now()-interval '28 minutes',admission_until=now()+interval '90 seconds' WHERE singleton");
 const final=await intent(),v=await inspect(final);
 const until=(await db.query('SELECT admission_until FROM ai01_crm.owner_pilot')).rows[0].admission_until;
 assert.equal(Date.parse(final.expiresAt),new Date(until).getTime());
 assert.equal((await counts()).intents,8);
 status(await req(route+'intent',input),429);
 pass('full lifetime cap 8, database 30-min cap, expiry clipped to window');
 // Actual HTTP response loss AFTER backend committed: a local proxy forwards exactly
 // one confirm, receives its complete successful response, destroys downstream socket.
 // No synthetic business insert outside canonical writer.
 let upstreamResult=null,proxyCalls=0;
 const proxy=createServer((incoming,out)=>{
  proxyCalls++;
  const upstream=httpRequest(base+route+'confirm',{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:cookie}},res=>{
   let data='';res.on('data',chunk=>data+=chunk);
   res.on('end',()=>{upstreamResult={status:res.statusCode,body:JSON.parse(data)};out.destroy()});
  });
  upstream.on('error',()=>out.destroy());incoming.pipe(upstream);
 });
 await new Promise(r=>proxy.listen(0,'127.0.0.1',r));
 try{
  await assert.rejects(fetch('http://127.0.0.1:'+proxy.address().port+'/lost',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args(v)),signal:AbortSignal.timeout(10000)}));
 }finally{await new Promise(r=>proxy.close(r))}
 assert.equal(proxyCalls,1);assert.equal(upstreamResult?.status,200);assert.equal(upstreamResult.body.saved,true);
 const recovered=await inspect(final);assert.equal(recovered.clientId,upstreamResult.body.clientId);
 assert.deepEqual(await counts(),{clients:1,receipts:1,intents:8,grants:0});
 const again=status(await req(route+'confirm',args(v),cookie),200);assert.equal(again.replayed,true);assert.equal(again.clientId,recovered.clientId);
 status(await req(route+'inspect',{intentId:final.intentId}),401);
 pass('actual interrupted response after commit, owner-only reconciliation, replay same UUID under restricted role');
 await restart();assert.equal((await inspect(final)).clientId,recovered.clientId);
 status(await req(route+'revoke',args(await inspect(final)),cookie),200);
 status(await req(route+'intent',input),403);assert.equal((await counts()).clients,1);
 pass('restricted-role restart, revoke, exact one client/receipt and closed admission');
 console.log('AI01A_RELEASE_GAP_GROUPS='+groups+' SOURCE='+release);
}finally{await stop();await db.end()}
