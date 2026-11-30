import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {pgAuthority,READ_SQL} from './pg-authority.mjs';
import {createGateway,digest,signature,ROUTE,OWNER,SCOPE} from './gateway.mjs';
const key=randomBytes(32).toString('hex'),credential=randomBytes(32).toString('hex');
const active={id:'fixture-1',hash:digest(credential),owner:OWNER,scope:SCOPE,expiresAt:Date.now()+600000,status:'active'};
const state=(revision,enabled=true,status='active')=>({schema:1,revision,enabled,credentials:[{...active,status}]});
const row=s=>({rowCount:1,rows:[{state:s}]});
const events=[];
async function call(url){const ts=String(Date.now()),owner=OWNER,scope=SCOPE;const res=await fetch(url+ROUTE,{method:'POST',headers:{authorization:'Bearer '+credential,'x-proof-owner':owner,'x-proof-scope':scope,'x-proof-ts':ts,'x-proof-signature':signature(key,{owner,scope,ts,credential})}});return {status:res.status,...await res.json()};}
test('actual HTTP with injected async pool double; fresh snapshot, revoke, disable, outage, delayed stale read',async()=>{
 let current=state(1),calls=0,mode='normal',release,started;
 const pool={query:async q=>{assert.equal(q.text,READ_SQL);assert.deepEqual(q.values,[]);assert.equal(q.query_timeout,1500);calls++;if(mode==='outage')throw Error('synthetic DB outage');if(mode==='empty')return {rowCount:0,rows:[]};if(mode==='delay'){const snapshot=current;mode='normal';started();await new Promise(r=>release=r);return row(snapshot);}return row(current);}};
 const srv=createGateway({readState:pgAuthority(pool),signingKey:key,audit:e=>events.push(e)});srv.listen(0,'127.0.0.1');await once(srv,'listening');const url=`http://127.0.0.1:${srv.address().port}`;
 try{
  assert.equal((await call(url)).status,200);
  current=state(2,true,'revoked');const denied=await Promise.all(Array.from({length:8},()=>call(url)));assert.ok(denied.every(x=>x.status===401&&x.handlerEntries===1));
  current=state(3,false,'revoked');assert.equal((await call(url)).code,'INTEGRATION_DISABLED');
  mode='outage';assert.equal((await call(url)).code,'AUTHORITY_UNAVAILABLE');mode='empty';assert.equal((await call(url)).code,'AUTHORITY_UNAVAILABLE');
  mode='delay';const ready=new Promise(r=>started=r);const delayed=call(url);await ready;current=state(4,true,'revoked');assert.equal((await call(url)).status,401);release();assert.equal((await delayed).code,'AUTHORITY_UNAVAILABLE');
  assert.equal(calls,14);assert.equal(events.filter(x=>x.event==='handler-entry').length,1);
 }finally{await new Promise(r=>srv.close(r));}
});
test('pool adapter rejects absent and malformed snapshots',async()=>{for(const r of [{rowCount:0,rows:[]},row({}),{rowCount:2,rows:[{state:state(1)},{state:state(1)}]}])await assert.rejects(pgAuthority({query:async()=>r})());});
