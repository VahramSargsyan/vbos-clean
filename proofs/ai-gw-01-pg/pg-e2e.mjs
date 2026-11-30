// Run only through run-pg17-local.sh; no production DB URL accepted.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import pg from 'pg';
import {createGateway,digest,signature,OWNER,SCOPE,ROUTE} from './gateway.mjs';
import {pgAuthority} from './pg-authority.mjs';
import {verifyRuntimeRole} from './runtime-config.mjs';
const {PROOF_LOCAL_PORT:port,PROOF_LOCAL_DB:db,PROOF_LOCAL_ADMIN_PASSWORD:adminPassword,PROOF_LOCAL_READER_PASSWORD:readerPassword,PROOF_LOCAL_CONTROL_PASSWORD:controlPassword}=process.env;
assert.match(db??'',/^aigw01_proof_[a-z0-9_]{1,35}$/);assert.match(port??'',/^\d{1,5}$/);for(const secret of [adminPassword,readerPassword,controlPassword])assert.match(secret??'',/^[a-f0-9]{64}$/);assert.equal(new Set([adminPassword,readerPassword,controlPassword]).size,3);
const config={host:'127.0.0.1',port:Number(port),database:db,ssl:false,connectionTimeoutMillis:2000,statement_timeout:3000,query_timeout:4000,max:4};
const admin=new pg.Pool({...config,user:'postgres',password:adminPassword}),controller=new pg.Pool({...config,user:'aigw01_proof_control',password:controlPassword}),reader=new pg.Pool({...config,user:'aigw01_proof_runtime',password:readerPassword,options:'-c default_transaction_read_only=on'});
const state=(revision,enabled,credentials)=>({schema:1,revision,enabled,credentials});
const key=randomBytes(32).toString('hex'), token=randomBytes(32).toString('hex'), next=randomBytes(32).toString('hex');
const credential=(id,t)=>({id,hash:digest(t),owner:OWNER,scope:SCOPE,status:'active',expiresAt:Date.now()+600000});
const old=credential('old',token),fresh=credential('new',next),revoked={...old,status:'revoked'};
const set=(s)=>controller.query('SELECT aigw01_proof.set_state($1::jsonb)',[JSON.stringify(s)]);
const expectSql=async(fn,codes)=>{await assert.rejects(fn,e=>codes.includes(e.code));};
let server,entries=0,tests=0;const pass=x=>{tests++;console.log('PASS '+x);};
async function start(){server=createGateway({readState:pgAuthority(reader),signingKey:key,audit:e=>{if(e.event==='handler-entry')entries++;}});server.listen(0,'127.0.0.1');await once(server,'listening');}
async function stop(){if(server){await new Promise(r=>server.close(r));server=null;}}
async function call(t=token,extra={}){const ts=String(Date.now()),owner=OWNER,scope=SCOPE;const r=await fetch(`http://127.0.0.1:${server.address().port}${ROUTE}`,{method:'POST',headers:{authorization:`Bearer ${t}`,'x-proof-owner':owner,'x-proof-scope':scope,'x-proof-ts':ts,'x-proof-signature':signature(key,{owner,scope,ts,credential:t}),...extra}});return {status:r.status,...await r.json()};}
try{
 const v=(await admin.query('SHOW server_version_num')).rows[0].server_version_num;assert.ok(+v>=170000&&+v<180000);console.log('PG_VERSION_NUM '+v);
 await verifyRuntimeRole(reader);assert.equal((await pgAuthority(reader)()).enabled,false);pass('role preflight and initial disabled');
 await expectSql(()=>reader.query('UPDATE aigw01_proof.authority SET state=state'),['25006','42501']);
 const rc=await reader.connect();try{await rc.query('SET default_transaction_read_only=off');await expectSql(()=>rc.query('UPDATE aigw01_proof.authority SET state=state'),['42501']);await expectSql(()=>rc.query('SELECT aigw01_proof.set_state($1::jsonb)',['{}']),['42501']);}finally{rc.release(true);}
 await expectSql(()=>controller.query('SELECT state FROM aigw01_proof.authority'),['42501']);await expectSql(()=>controller.query('UPDATE aigw01_proof.authority SET state=state'),['42501']);pass('reader/controller least privilege');
 await start();assert.equal((await call()).status,503);await set(state(2,true,[old]));assert.equal((await call()).status,200);assert.equal((await call(next)).status,401);assert.equal((await call(token,{'x-proof-owner':'forged'})).status,403);assert.equal(entries,1);pass('valid, invalid and forged owner HTTP');
 const c=await controller.connect();try{await c.query('BEGIN');await c.query('SELECT aigw01_proof.set_state($1::jsonb)',[JSON.stringify(state(3,true,[revoked]))]);assert.equal((await call()).status,200);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 const denied=await Promise.all(Array.from({length:8},()=>call()));assert.ok(denied.every(r=>r.status===401));assert.equal(entries,2);pass('atomic revoke and 8 concurrent post-commit denials');
 await expectSql(()=>set(state(4,true,[old])),['P0001']);await expectSql(()=>set(state(4,true,[])),['P0001']);await expectSql(()=>set(state(4.1,true,[revoked])),['P0001']);assert.equal((await pgAuthority(reader)()).revision,3);pass('tombstone, no deletion, invalid revision');
 const race=await Promise.allSettled([set(state(4,true,[revoked,fresh])),set(state(4,true,[revoked,fresh]))]);assert.equal(race.filter(x=>x.status==='fulfilled').length,1);assert.equal(race.filter(x=>x.status==='rejected'&&x.reason.code==='P0001').length,1);assert.equal((await call()).status,401);assert.equal((await call(next)).status,200);pass('concurrent controller serialization and rotation');
 const before=await call(token);await stop();await start();const after=await call(token);assert.equal(after.status,401);assert.notEqual(before.instance,after.instance);assert.equal(after.handlerEntries,0);pass('new Gateway instance retains revoked credential');
 await set(state(5,false,[revoked,fresh]));assert.equal((await call(next)).status,503);assert.equal((await call(next)).code,'INTEGRATION_DISABLED');pass('independent disable');
 await reader.end();assert.equal((await call(next)).code,'AUTHORITY_UNAVAILABLE');pass('fail closed on closed DB pool');
 assert.equal((await admin.query('SELECT count(*)::int AS n FROM aigw01_proof.authority')).rows[0].n,1);assert.equal(entries,3);pass('singleton unchanged; handler entries expected');
 console.log('PG_E2E_PASS '+tests+'/'+tests);
}catch(e){console.error('PG_E2E_FAIL '+(e.code||e.name));process.exitCode=1;}finally{await stop();await Promise.allSettled([admin.end(),controller.end(),reader.end()]);}
