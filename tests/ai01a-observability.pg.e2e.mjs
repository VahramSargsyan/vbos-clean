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
let server,cookie='',checks=0;let logs='';
const pass=name=>{checks++;console.log('AI01A_PG17_PASS',name)};
async function request(path,body,{session=false,origin=base,headers={}}={}){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(session?{Cookie:typeof session==='string'?session:cookie}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 const ct=r.headers.get('content-type')??'';
 return {status:r.status,body:ct.startsWith('application/json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0]??'',trace:r.headers.get('x-ai01a-trace')};
}
const status=(r,n)=>{assert.equal(r.status,n,'HTTP '+r.status+' expected '+n+' '+String(r.body?.error??''));return r.body};
const input={card:syntheticCard,installation,release};
const route=(op,p,opts={})=>request('/api/ai01a/'+op,p,opts);
const own=(op,p,opts={})=>route(op,p,{session:true,...opts});
const count=async()=> (await db.query("SELECT (SELECT count(*)::int FROM public.mvp_clients) AS clients,(SELECT count(*)::int FROM ai01_crm.owner_intents WHERE state='committed') AS receipts,(SELECT count(*)::int FROM ai01_crm.grants) AS grants,(SELECT count(*)::int FROM ai01_crm.owner_intents) AS intents")).rows[0];
const armFixture=()=>db.query("UPDATE ai01_crm.owner_pilot SET armed_at=now(),admission_until=now()+interval '30 minutes',closed_at=NULL WHERE singleton"); // test fixture only; no production rearm path.
async function start(enabled=true){
 server=spawn(process.execPath,['server.mjs'],{env:{...env,AI01A_ENABLED:String(enabled)},stdio:['ignore','pipe','pipe']});server.stdout.on('data',b=>{logs+=b.toString()});server.stderr.on('data',()=>{});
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
 for(const p of ['../schema.sql','../migrations/0014_crm_lead_conversion_TEST_ONLY.sql','../migrations/0023_crm15a_client_profile_TEST_ONLY.sql','../migrations/ai01_crm_isolated_TEST_ONLY.sql','../migrations/ai01a_owner_intents_TEST_ONLY.sql']){
  if(p.includes('ai01a_owner'))await db.query('INSERT INTO ai01_crm.identity(lane,installation_id) VALUES($1,$2)',['AI01_CRM_TEST',installation]);
  await db.query(readFileSync(new URL(p,import.meta.url),'utf8'));
 }
 await start();
 const before=await count();assert.deepEqual(before,{clients:0,receipts:0,grants:0,intents:0});
 const h=randomUUID(),d=randomUUID();
 const health=await request('/health',undefined,{headers:{'X-AI01A-Trace':h}});status(health,200);assert.equal(health.trace,h);
 const denial=await route('intent',input,{headers:{'X-AI01A-Trace':d}});assert.deepEqual(status(denial,403),{error:'PILOT_CLOSED'});assert.equal(denial.trace,d);
 const invalid=await route('intent',input,{headers:{'X-AI01A-Trace':'private-malformed-trace'}});status(invalid,403);assert.equal(invalid.trace,null);
 const wrong=await route('intent',{...input,release:'0'.repeat(40)},{headers:{'X-AI01A-Trace':randomUUID()}});status(wrong,400);assert.equal(wrong.trace,null);
 const bearer=await route('intent',input,{headers:{'X-AI01A-Trace':randomUUID(),Authorization:'Bearer private-test-token'}});status(bearer,400);assert.equal(bearer.trace,null);
 let echoed=1;
 for(let i=0;i<20;i++){const id=randomUUID(),r=await request('/health',undefined,{headers:{'X-AI01A-Trace':id}});status(r,200);if(r.trace){assert.equal(r.trace,id);echoed++}}
 assert.equal(echoed,16);
 let closed=2;for(let i=0;i<15;i++){const id=randomUUID(),r=await route('intent',input,{headers:{'X-AI01A-Trace':id}});if(r.status===403){assert.equal(r.trace,id);closed++}else{status(r,429);assert.equal(r.trace,null)}}
 assert.equal(closed,15); // 16 counted requests minus invalid release; bearer denied before rate count.
 await stop();
 const lines=logs.split('\n').filter(l=>l.startsWith('AI01A_TRACE ')).map(l=>JSON.parse(l.slice(12)));
 assert.equal(lines.filter(x=>x.route==='GET /health').length,16);
 assert.equal(lines.filter(x=>x.route==='POST /api/ai01a/intent').length,closed-1);
 assert.deepEqual(lines.find(x=>x.traceId===h),{traceId:h,route:'GET /health',status:200,code:'HEALTH_OK',release,installation});
 assert.deepEqual(lines.find(x=>x.traceId===d),{traceId:d,route:'POST /api/ai01a/intent',status:403,code:'PILOT_CLOSED',release,installation});
 assert.doesNotMatch(JSON.stringify(lines),/private-|syntheticCard|094111222|password|cookie|authorization/i);
 assert.deepEqual(await count(),before);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM ai01_crm.owner_pilot WHERE armed_at IS NULL AND admission_until IS NULL')).rows[0].n,1);
 console.log('AI01A_OBSERVABILITY_PG17_PASS real HTTP health/closed correlation, bounded logs, denied inputs, zero rows');
}finally{await stop();await db.end()}
