import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,renameSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createGateway,provider,digest,signature,ROUTE,SCOPE,OWNER} from './gateway.mjs';
const random=()=>randomBytes(32).toString('hex');
const key=random(),token=random(),next=random(),unknown=random();
const record=(t,status='active',expiresAt=Date.now()+600000,id='credential-1')=>({id,hash:digest(t),status,owner:OWNER,scope:SCOPE,expiresAt});
const original=record(token);const state=(revision,enabled=true,credentials=[original])=>({schema:1,revision,enabled,credentials});
async function start(readState){const events=[];const server=createGateway({readState,signingKey:key,audit:e=>events.push(e)});server.listen(0,'127.0.0.1');await once(server,'listening');return {server,events,url:`http://127.0.0.1:${server.address().port}`,close:()=>new Promise(r=>server.close(r))};}
async function call(s,credential=token,extra={}){const ts=String(Date.now()),owner=OWNER,scope=SCOPE;const headers={authorization:`Bearer ${credential}`,'x-proof-owner':owner,'x-proof-scope':scope,'x-proof-ts':ts,'x-proof-signature':signature(key,{owner,scope,ts,credential}),...extra};const r=await fetch(s.url+ROUTE,{method:'POST',headers});return {status:r.status,...await r.json()};}
const check=(r,status,code,count)=>{assert.equal(r.status,status);assert.equal(r.code,code);assert.equal(r.handlerEntries,count);assert.equal(r.databaseWrites,0);};
test('independent atomic local authority: live revoke, disabled, unavailable, concurrent, restart, rotation, expiry and actual handler count',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'aigw-'));const path=join(dir,'state.json');const set=s=>{writeFileSync(path+'.tmp',JSON.stringify(s),{mode:0o600});renameSync(path+'.tmp',path);};set(state(1));
 let srv=await start(provider({AI_PROOF_STATE_FILE:path}));
 try{
 await t.test('valid accepted; invalid, forged owner/scope, missing bearer denied',async()=>{check(await call(srv),200,'ACCEPTED',1);check(await call(srv,unknown),401,'CREDENTIAL_DENIED',1);check(await call(srv,token,{'x-proof-owner':'forged'}),403,'PRINCIPAL_OR_SCOPE_DENIED',1);check(await call(srv,token,{'x-proof-scope':'services:write'}),403,'PRINCIPAL_OR_SCOPE_DENIED',1);check(await call(srv,token,{authorization:''}),401,'CREDENTIAL_DENIED',1);});
 await t.test('live revocation on authority alone; concurrent requests denied',async()=>{set(state(2,true,[{...original,status:'revoked'}]));const results=await Promise.all(Array.from({length:8},()=>call(srv)));for(const r of results)check(r,401,'CREDENTIAL_DENIED',1);});
 await t.test('reject stale authority and resurrection within process',async()=>{set(state(1));check(await call(srv),503,'AUTHORITY_UNAVAILABLE',1);set(state(3));check(await call(srv),503,'AUTHORITY_UNAVAILABLE',1);});
 await t.test('rotation retains revoked tombstone; old denied; new accepted',async()=>{set(state(4,true,[{...original,status:'revoked'},record(next,'active',Date.now()+600000,'credential-2')]));check(await call(srv),401,'CREDENTIAL_DENIED',1);check(await call(srv,next),200,'ACCEPTED',2);});
 await t.test('kill switch and unavailable authority deny before handler',async()=>{set(state(5,false,[{...original,status:'revoked'},record(next,'active',Date.now()+600000,'credential-2')]));check(await call(srv,next),503,'INTEGRATION_DISABLED',2);unlinkSync(path);check(await call(srv,next),503,'AUTHORITY_UNAVAILABLE',2);assert.equal(srv.events.filter(e=>e.event==='handler-entry').length,2);});
 await t.test('restart with durable revoked record; expiry and malformed authority fail closed',async()=>{set(state(6,true,[{...original,status:'revoked'},record(next,'active',Date.now()-1000,'credential-2')]));const oldInstance=(await call(srv)).instance;await srv.close();srv=await start(provider({AI_PROOF_STATE_FILE:path}));const r=await call(srv);assert.notEqual(r.instance,oldInstance);check(r,401,'CREDENTIAL_DENIED',0);check(await call(srv,next),401,'CREDENTIAL_DENIED',0);writeFileSync(path,'corrupt');check(await call(srv),503,'AUTHORITY_UNAVAILABLE',0);assert.equal(srv.events.filter(e=>e.event==='handler-entry').length,0);});
 }finally{await srv.close();rmSync(dir,{recursive:true,force:true});}
});
test('Render configuration provider: positive then new instances explicit revoke, disabled, unavailable; never claim live revoke',async t=>{
 const cases=[[state(1),200,'ACCEPTED',1],[state(2,true,[{...original,status:'revoked'}]),401,'CREDENTIAL_DENIED',0],[state(3,false),503,'INTEGRATION_DISABLED',0],[undefined,503,'AUTHORITY_UNAVAILABLE',0]];
 for(const [s,status,code,count] of cases){const env={RENDER:'true'};if(s)env.AI_PROOF_STATE=JSON.stringify(s);const srv=await start(provider(env));try{check(await call(srv),status,code,count);assert.equal(srv.events.filter(e=>e.event==='handler-entry').length,count);}finally{await srv.close();}}
 assert.throws(()=>provider({RENDER:'true',AI_PROOF_STATE_FILE:'/tmp/unsafe'}));
});

// Actual OS process restart; state is deliberately external to Node process.
test('fresh OS process after revoke cannot accept previous key',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'aigw-restart-'));const path=join(dir,'state.json');
 const set=s=>{writeFileSync(path+'.tmp',JSON.stringify(s),{mode:0o600});renameSync(path+'.tmp',path);};
 const startProcess=()=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('./gateway.mjs',import.meta.url))],{env:{PATH:process.env.PATH,PORT:'0',AI_PROOF_STATE_FILE:path,AI_PROOF_SIGNING_KEY:key},stdio:['ignore','pipe','pipe']});
  let buf='';const events=[];let settled=false;
  const timer=setTimeout(()=>{if(!settled){settled=true;child.kill();reject(Error('startup timeout'));}},5000);
  child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('exit',()=>{if(!settled){settled=true;clearTimeout(timer);reject(Error('unexpected early exit'));}});
  child.stdout.on('data',chunk=>{buf+=chunk;let i;while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i);buf=buf.slice(i+1);const e=JSON.parse(line);events.push(e);if(e.event==='listening'&&!settled){settled=true;clearTimeout(timer);resolve({child,events,url:`http://127.0.0.1:${e.port}`,close:async()=>{if(child.exitCode!==null)return;const done=once(child,'exit');child.kill();await done;}});}}});
 });
 let srv;try{set(state(1));srv=await startProcess();const first=await call(srv);check(first,200,'ACCEPTED',1);set(state(2,true,[{...original,status:'revoked'}]));check(await call(srv),401,'CREDENTIAL_DENIED',1);await srv.close();srv=await startProcess();const after=await call(srv);assert.notEqual(first.instance,after.instance);check(after,401,'CREDENTIAL_DENIED',0);assert.equal(srv.events.filter(e=>e.event==='handler-entry').length,0);}finally{if(srv)await srv.close();rmSync(dir,{recursive:true,force:true});}
});
