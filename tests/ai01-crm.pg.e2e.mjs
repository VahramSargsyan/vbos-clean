// Only a new empty local PostgreSQL 17 service DB on a disposable CI runner.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
const url=process.env.AI01_TEST_DATABASE_URL;
if(process.env.CI!=='true'||!url)throw Error('AI01_CI_ONLY');
const u=new URL(url);
if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_ai01_crm_test'||u.search||u.hash)throw Error('AI01_DISPOSABLE_ONLY');
const db=new pg.Client({connectionString:url,ssl:false});
const port=34281,base='http://127.0.0.1:'+port,owner='ai01-owner',grant=randomUUID(),installation=randomUUID(),token=randomBytes(32).toString('hex'),claim=randomBytes(24).toString('hex');
const sha=x=>createHash('sha256').update(x).digest('hex');
const env={PATH:process.env.PATH,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',PORT:String(port),DATABASE_URL:url,COOKIE_KEY:randomBytes(32).toString('hex'),CLAIM_TOKEN_SHA256:sha(claim),ALLOWED_ORIGIN:base,AI01_ENABLED:'true',AI01_DB_HOST:u.hostname,AI01_DB_ROLE:decodeURIComponent(u.username),AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:grant,AI01_OWNER:owner,AI01_SIGNING_KEY:randomBytes(32).toString('hex'),RENDER_GIT_COMMIT:process.env.GITHUB_SHA??'local'};
let server,cookie='',checks=0;
const pass=name=>{checks++;console.log('AI01_PG17_PASS',name)};
async function request(path,body,{machine=false,session=false,origin=base,badToken=false}={}){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:origin}),...(machine?{Authorization:'Bearer '+(badToken?'0'.repeat(64):token)}:{}),...(session?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 const contentType=r.headers.get('content-type')??'';
 return {status:r.status,body:contentType.startsWith('application/json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0]??''};
}
const m=(op,p)=>request('/api/ai01/'+op,p,{machine:true});
const o=(op,p,extra={})=>request('/api/ai01/'+op,p,{session:true,...extra});
const status=(r,n)=>{assert.equal(r.status,n,'HTTP '+r.status+' expected '+n+' '+String(r.body?.error??''));return r.body};
const counts=async()=> (await db.query('SELECT (SELECT count(*)::int FROM public.mvp_clients) AS clients,(SELECT count(*)::int FROM ai01_crm.receipts) AS receipts,(SELECT count(*)::int FROM ai01_crm.approvals) AS approvals')).rows[0];
async function start(extra={}){
 server=spawn(process.execPath,['server.mjs'],{env:{...env,...extra},stdio:'ignore'});
 for(let i=0;i<120;i++){
  if(server.exitCode!==null)throw Error('AI01_SERVER_EXITED');
  try{const h=await request('/health');if(h.status===200){assert.equal(h.body.ai01Installation,installation);assert.equal(h.body.ai01Lane,'AI01_CRM_TEST');assert.equal(h.body.commit,env.RENDER_GIT_COMMIT);return}}catch(e){if(e.code==='ERR_ASSERTION')throw e}
  await new Promise(r=>setTimeout(r,100));
 }
 throw Error('AI01_SERVER_NOT_READY');
}
async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){const p=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await p}server=null}
const card={name:'AI01 SYNTHETIC CLIENT',phone:'094111222',notes:'fixture'};
const draft=async p=>status(await m('draft',p),200);
const approval=async d=>status(await o('approve',{card:d.card,draftToken:d.draftToken}),200);
const writeInput=d=>({card:d.card,requestKey:d.requestKey,payloadDigest:d.payloadDigest});
try{
 await db.connect();
 const boundary=(await db.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname IN ('public','ai01_crm')) AS tables")).rows[0];
 assert.equal(boundary.db,'vbos_ai01_crm_test');assert.ok(boundary.version>=170000&&boundary.version<180000);assert.equal(boundary.tables,0);
 for(const path of ['../schema.sql','../migrations/0014_crm_lead_conversion_TEST_ONLY.sql','../migrations/0023_crm15a_client_profile_TEST_ONLY.sql','../migrations/ai01_crm_isolated_TEST_ONLY.sql']){
  await db.query(readFileSync(new URL(path,import.meta.url),'utf8'));
 }
 await db.query(readFileSync(new URL('../migrations/ai01_crm_isolated_TEST_ONLY.sql',import.meta.url),'utf8'));
 await db.query('INSERT INTO ai01_crm.identity(lane,installation_id) VALUES($1,$2)',['AI01_CRM_TEST',installation]);
 await db.query("INSERT INTO ai01_crm.grants(id,owner_login,token_hash,expires_at) VALUES($1,$2,$3,clock_timestamp()+interval '30 minutes')",[grant,owner,sha(token)]);
 pass('isolated empty PG17 schema and idempotent AI migration');
 await start();pass('exact health identity');
 const setup=await request('/api/setup',{claimCode:claim,login:owner,password:'Synthetic-only-password-12345'});
 status(setup,201);cookie=setup.cookie;assert.ok(cookie);assert.equal((await request('/ai01/approval')).status,200);assert.equal((await request('/ai01-approval.js')).status,200);pass('owner setup and approval UI served');
 status(await request('/api/ai01/search',{q:'AI01'}),401);
 status(await request('/api/ai01/search',{q:'AI01'},{machine:true,badToken:true}),401);
 status(await request('/api/catalog?entity=clients&q=AI01',undefined,{machine:true}),401);
 status(await m('arbitrary',{sql:'SELECT 1'}),404);pass('scope and missing/invalid authorization');
 const d=await draft(card);assert.equal(d.saved,false);assert.deepEqual(await counts(),{clients:0,receipts:0,approvals:0});assert.equal(d.duplicates.length,0);pass('draft no persistent write');
 status(await m('create',writeInput(d)),403);
 status(await request('/api/ai01/approve',{card:d.card,draftToken:d.draftToken},{machine:true}),403);
 status(await o('approve',{card:d.card,draftToken:d.draftToken},{origin:'https://wrong.example'}),403);
 status(await o('approve',{card:{...d.card,name:'changed'},draftToken:d.draftToken}),409);
 pass('owner confirmation and CSRF');
 const a=await approval(d);assert.equal(a.requestKey,d.requestKey);assert.equal(a.approvalToken,undefined);
 status(await m('create',{...writeInput(d),payloadDigest:'0'.repeat(64)}),403);
 status(await m('create',{...writeInput(d),card:{...d.card,name:'changed'}}),409);
 assert.deepEqual(await counts(),{clients:0,receipts:0,approvals:1});pass('digest/payload binding before write');
 const [r1,r2]=await Promise.all([m('create',writeInput(d)),m('create',writeInput(d))]);
 const one=status(r1,200),two=status(r2,200);assert.equal(one.id,two.id);assert.notEqual(one.replayed,two.replayed);
 assert.deepEqual(await counts(),{clients:1,receipts:1,approvals:1});
 const persisted=(await db.query('SELECT id,request_key,name,phone FROM public.mvp_clients WHERE id=$1',[one.id])).rows[0];
 assert.equal(persisted.request_key,d.requestKey);assert.equal(persisted.name,card.name);
 const rb=status(await m('readback',{requestKey:d.requestKey,payloadDigest:d.payloadDigest}),200);assert.equal(rb.id,one.id);
 const ui=status(await request('/api/catalog?entity=clients&q='+one.id,undefined,{session:true}),200);assert.equal(ui.items[0].id,one.id);pass('concurrent idempotency and independent SQL/UI API readback');
 const searched=status(await m('search',{q:'+374 94 111 222'}),200);assert.equal(searched.items[0].id,one.id);assert.deepEqual(Object.keys(searched.items[0]).sort(),['id','name','phone','status']);pass('normalized search and projection');
 const dup=await draft({...card,name:'Another',phone:'+374 94 111 222'});assert.equal(dup.duplicates[0].id,one.id);await approval(dup);status(await m('create',writeInput(dup)),409);
 assert.equal((await counts()).clients,1);pass('canonical normalized phone duplicate denied');
 const collision=await draft({name:'Collision',phone:'091111222'});await approval(collision);
 const normal=status(await request('/api/action',{type:'client_create',payload:{name:'Existing UI',phone:'091111222',requestKey:collision.requestKey}},{session:true}),200);
 status(await m('create',writeInput(collision)),409);
 const uiRetry=status(await request('/api/action',{type:'client_create',payload:{name:'Different UI value',phone:'093111222',requestKey:collision.requestKey}},{session:true}),200);assert.equal(uiRetry.item.id,normal.item.id);pass('existing canonical UI semantics and foreign key collision');
 const rollback=await draft({name:'Forced receipt rollback',phone:'092111222'});await approval(rollback);
 // Fixed local fixture only: force a failure AFTER canonical insert, before transaction commit.
 await db.query('ALTER TABLE ai01_crm.receipts ADD CONSTRAINT ai01_fixture_force_rollback CHECK(request_key <> '+db.escapeLiteral(rollback.requestKey)+'::uuid)');
 try{status(await m('create',writeInput(rollback)),500);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.mvp_clients WHERE request_key=$1',[rollback.requestKey])).rows[0].n,0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM ai01_crm.receipts WHERE request_key=$1',[rollback.requestKey])).rows[0].n,0);
 }finally{await db.query('ALTER TABLE ai01_crm.receipts DROP CONSTRAINT ai01_fixture_force_rollback')}
 pass('canonical row and receipt atomic rollback');
 // A known expired grant must not authorize a read; restore the synthetic fixture before revocation test.
 await db.query("UPDATE ai01_crm.grants SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[grant]);
 status(await m('search',{q:'AI01'}),403);
 await db.query("UPDATE ai01_crm.grants SET expires_at=clock_timestamp()+interval '30 minutes' WHERE id=$1",[grant]);pass('expired grant denied');
 const before=await counts();
 status(await request('/api/ai01/revoke',{}, {machine:true}),403);
 // Hold a shared lock, verify the real owner revoke waits for an admitted transaction.
 const lock=new pg.Client({connectionString:url,ssl:false});await lock.connect();
 let revoke;
 try{
  await lock.query('BEGIN');await lock.query('SELECT id FROM ai01_crm.grants WHERE id=$1 FOR SHARE',[grant]);
  revoke=o('revoke',{});
  let waiting=false;
  for(let i=0;i<40;i++){const q=await db.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'UPDATE ai01_crm.grants SET revoked_at%') AS waiting");if(q.rows[0].waiting){waiting=true;break}await new Promise(r=>setTimeout(r,50))}
  assert.equal(waiting,true);
 }finally{await lock.query('ROLLBACK').catch(()=>{});await lock.end()}
 status(await revoke,200);status(await m('search',{q:'AI01'}),403);status(await m('create',writeInput(d)),403);assert.deepEqual(await counts(),before);pass('linearized durable revocation');
 await stop();await start();status(await m('search',{q:'AI01'}),403);assert.deepEqual(await counts(),before);pass('revocation survives application restart');
 console.log('AI01_PG17_ASSERTION_GROUPS='+checks);
}finally{await stop();await db.end()}
