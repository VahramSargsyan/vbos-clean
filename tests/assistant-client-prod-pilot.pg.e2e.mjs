// Runs solely against a NEW dedicated loopback PostgreSQL 17 database.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHash,generateKeyPairSync,randomBytes,randomUUID,verify} from 'node:crypto';
import {Client} from 'pg';
import {pilotPermit,runPilotClient,parsePilotClient} from '../assistant-client-create-pilot.mjs';
const u=new URL(process.env.AI_CLIENT_PROD_PILOT_CI_URL||'');
if(!['postgresql:','postgres:'].includes(u.protocol)||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_ai_client_prod_ci')throw Error('DISPOSABLE_ONLY');
const db=new Client({connectionString:u.toString(),ssl:false});
const token=randomBytes(32).toString('base64url'),claim='SCOPED-AI-PILOT-SYNTHETIC-SETUP';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const hash=v=>createHash('sha256').update(v).digest('hex');
const release='1'.repeat(40),port=34328,base='http://127.0.0.1:'+port,route='/api/assistant/client-create';
const owner='ai-prod-ci-owner';let role;
const auth={Authorization:'Bearer '+token};
const data={requestId:randomUUID(),client:{name:'AI TEST Scoped Pilot',phone:'5550101',email:'synthetic@example.invalid',address:'TEST address',notes:'Synthetic only'}};
class E extends Error{constructor(status,message){super(message);this.status=status;}}
const unpack=payload=>parsePilotClient(payload,E);
let server,cookie;
function envFor(payload=data,extra={}){const now=Date.now();return {...process.env,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:u.toString(),COOKIE_KEY:'SYNTHETIC-LOCAL-COOKIE-'+randomUUID(),CLAIM_TOKEN_SHA256:hash(claim),PORT:String(port),ALLOWED_ORIGIN:base,RENDER_GIT_COMMIT:release,AI_CLIENT_CREATE_PILOT_ENABLED:'true',AI_CLIENT_CREATE_PILOT_DB_HOST_SHA256:hash(u.hostname),AI_CLIENT_CREATE_PILOT_DB_ROLE_SHA256:hash(role),AI_CLIENT_CREATE_PILOT_OWNER_SHA256:hash(owner),AI_CLIENT_CREATE_PILOT_TOKEN_SHA256:hash(token),AI_CLIENT_CREATE_PILOT_RELEASE:release,AI_CLIENT_CREATE_PILOT_REQUEST_ID:payload.requestId,AI_CLIENT_CREATE_PILOT_PAYLOAD_SHA256:unpack(payload).payloadDigest,AI_CLIENT_CREATE_PILOT_START_MS:String(now-1000),AI_CLIENT_CREATE_PILOT_END_MS:String(now+120000),AI_CLIENT_CREATE_PILOT_SIGNING_PKCS8_B64:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),...extra};}
async function start(payload=data,extra={}){server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:envFor(payload,extra),stdio:['ignore','pipe','pipe']});let logs='';server.stderr.on('data',d=>logs+=d);for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('START_FAILED '+logs);try{if((await fetch(base+'/health')).status===200)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('NOT_READY '+logs);}
async function stop(){if(server&&server.exitCode===null)await new Promise(r=>{server.once('exit',r);server.kill();});}
async function req(path,data,headers={},method='POST'){const r=await fetch(base+path,{method,headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
const count=async()=>Number((await db.query('SELECT count(*) FROM public.mvp_clients')).rows[0].count);
function inspectReceipt(r){assert.equal(r.status,200,r.body.error);const {receipt:q,signature:s}=r.body;assert.equal(q.contract,'AI_DIRECT_PROD_CI_V1');assert.equal(q.requestId,data.requestId);assert.equal(q.requestKey,unpack(data).requestKey);assert.equal(q.payloadDigest,unpack(data).payloadDigest);assert.equal(q.release,release);assert.equal(q.operation,'client_create');assert.equal(q.committed,true);assert.equal(q.keyId,hash(publicKey.export({type:'spki',format:'der'})));assert.ok(verify(null,Buffer.from(JSON.stringify(q)),publicKey,Buffer.from(s,'base64')));return q;}
try{
 await db.connect();const id=(await db.query("SELECT current_database() db,current_user role,current_setting('server_version_num')::int v,(SELECT count(*) FROM pg_tables WHERE schemaname='public')::int n")).rows[0];role=id.role;assert.equal(id.db,'vbos_ai_client_prod_ci');assert.equal(id.n,0);assert.ok(id.v>=170000&&id.v<180000);
 for(const path of ['../schema.sql','../migrations/0014_crm_lead_conversion_TEST_ONLY.sql','../migrations/0023_crm15a_client_profile_TEST_ONLY.sql'])await db.query(readFileSync(new URL(path,import.meta.url),'utf8'));
 const localEnv=envFor();const prod={...localEnv,NODE_ENV:'production',MVP_DATABASE_SSL:'require',DATABASE_URL:'postgresql://fictional:fictional@fake.neon.tech/vbos_mvp_clean',RENDER_EXTERNAL_URL:'https://vbos-clean-mvp-2026.onrender.com',ALLOWED_ORIGIN:'https://vbos-clean-mvp-2026.onrender.com',AI_CLIENT_CREATE_PILOT_DB_HOST_SHA256:hash('fake.neon.tech')};
 assert.equal(pilotPermit(prod)?.local,false);assert.equal(pilotPermit({...prod,RENDER_EXTERNAL_URL:'https://wrong.example'}),null);assert.equal(pilotPermit({...prod,DATABASE_URL:prod.DATABASE_URL.replace('fake.neon.tech','other.neon.tech')}),null);assert.equal(pilotPermit({...prod,ALLOWED_ORIGIN:'https://wrong.example'}),null);assert.equal(pilotPermit({...prod,RENDER_GIT_COMMIT:'2'.repeat(40)}),null);assert.equal(pilotPermit({...prod,AI_CLIENT_CREATE_PILOT_ENABLED:undefined}),null);
 // No connection or actual write in this production-configuration unit branch.
 await assert.rejects(runPilotClient({body:data,permit:pilotPermit(prod),AppError:E,pool:{query(){throw Error('unexpected database access');}},createClient(){throw Error('unexpected write');}}),e=>e.message==='AI_CLIENT_CREATE_SYNTHETIC_ON_PROD');
 await start();assert.equal((await req(route,data,auth)).status,403); // owner not configured
 const setup=await req('/api/setup',{claimCode:claim,login:owner,password:'SYNTHETIC-only-password-12345'},{Origin:base});assert.equal(setup.status,201);cookie=setup.cookie;
 for(const [headers,status] of [[{},401],[{Authorization:'Bearer '+randomBytes(32).toString('base64url')},401],[{...auth,Origin:base},403],[{...auth,Cookie:cookie},403]])assert.equal((await req(route,data,headers)).status,status);
 assert.equal((await req(route,undefined,auth,'GET')).status,405);
 assert.equal((await req(route,{...data,client:{...data.client,name:'AI TEST Changed'}},auth)).status,403);
 assert.equal((await req(route,{...data,requestId:randomUUID()},auth)).status,403);
 assert.equal((await req(route,{...data,client:{...data.client,status:'archived'}},auth)).status,400);
 assert.equal((await req('/api/action',{type:'client_create',payload:data.client},auth)).status,401);
 assert.equal((await req('/api/finance/post',{amount:123},auth)).status,401);assert.equal(await count(),0);
 console.log('PROD_PILOT_SCOPE_AND_PAYLOAD_AUTHORITY_PASS');
 const [a,b]=await Promise.all([req(route,data,auth),req(route,data,auth)]);const q=inspectReceipt(a);inspectReceipt(b);assert.deepEqual(a.body,b.body);assert.equal(await count(),1);
 const persisted=(await db.query('SELECT name,phone,email,address,notes FROM public.mvp_clients WHERE id=$1',[q.clientId])).rows;assert.deepEqual(persisted,[data.client]);
 const bad=await req('/api/action',{type:'client_create',payload:{name:'Native synthetic duplicate',phone:'5550101',requestKey:randomUUID()}},{Origin:base,Cookie:cookie});assert.equal(bad.status,409);
 const native=await req('/api/action',{type:'client_create',payload:{name:'Native synthetic',phone:'5550102',requestKey:randomUUID()}},{Origin:base,Cookie:cookie});assert.equal(native.status,200,native.body.error);assert.equal(await count(),2);
 console.log('PROD_PILOT_SIGNED_COMMIT_REPLAY_AND_NATIVE_DUPLICATE_PASS');
 const other={requestId:randomUUID(),client:{name:'AI TEST Duplicate',phone:'5550102'}};await stop();await start(other);assert.equal((await req(route,other,auth)).status,409);assert.equal(await count(),2);
 for(const [extra,status] of [[{AI_CLIENT_CREATE_PILOT_ENABLED:'false'},404],[{AI_CLIENT_CREATE_PILOT_START_MS:String(Date.now()-60000),AI_CLIENT_CREATE_PILOT_END_MS:String(Date.now()-1000)},404],[{AI_CLIENT_CREATE_PILOT_OWNER_SHA256:hash('wrong')},403],[{AI_CLIENT_CREATE_PILOT_DB_ROLE_SHA256:hash('wrong')},403],[{AI_CLIENT_CREATE_PILOT_TOKEN_SHA256:hash(randomBytes(32))},401]]){await stop();await start(data,extra);assert.equal((await req(route,data,auth)).status,status);assert.equal(await count(),2);}
 console.log('PROD_PILOT_DISABLED_EXPIRED_WRONG_TARGET_REVOKED_PASS');
}finally{await stop();await db.end();}
