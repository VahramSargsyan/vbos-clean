import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHealthProbe,createIntentClient,healthTool} from '../ai01a-mcp-intent.mjs';
import {syntheticCard} from '../ai01a-owner-intents.mjs';
const release='a'.repeat(40),installation=randomUUID(),health={ok:true,database:'PostgreSQL',mode:'CLEAN_START',transactionalWriteRollback:'PASS',commit:release,ai01Lane:'AI01_CRM_TEST',ai01Installation:installation,ai01aProtocol:'OWNER_INTENT_V1'};
const fixture=fn=>{let clock=0;const calls=[];const opts={release,installation,traceFactory:randomUUID,now:()=>clock,sleep:async t=>{clock+=t},fetchImpl:async(url,options)=>{calls.push({url,options});return fn(url,options,calls.length)}};return {calls,probe:createHealthProbe(opts),intent:createIntentClient(opts)}};
const ok=opts=>Response.json(health,{headers:{'X-AI01A-Trace':opts.headers['X-AI01A-Trace']}});
test('fixed GET-only zero-argument tool and identity/trace',async()=>{
 const f=fixture((u,o)=>ok(o));assert.equal(healthTool.annotations.readOnlyHint,true);
 await assert.rejects(f.probe({url:'https://invalid.example'}),/NO_ARGUMENTS/);assert.equal(f.calls.length,0);
 const r=await f.probe({});assert.equal(r.ready,true);assert.equal(r.attempts[0].traceMatched,true);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].url,'https://vbos-ai01-crm-test.onrender.com/health');
 assert.equal(f.calls[0].options.method,'GET');assert.equal(f.calls[0].options.credentials,'omit');assert.equal(f.calls[0].options.redirect,'error');
});
test('bounded failure categories, no raw data, five GETs',async()=>{
 const f=fixture((u,o,i)=>{switch(i){case 1:throw Error('private-token-never-echo');case 2:return new Response('private-response',{status:503});case 3:return new Response('private-html',{headers:{'Content-Type':'text/html'}});case 4:return new Response('x'.repeat(4097),{headers:{'Content-Type':'application/json'}});default:return new Response('private-invalid-json',{headers:{'Content-Type':'application/json'}})}});
 const r=await f.probe({});assert.equal(r.code,'VBOS_NOT_READY');assert.equal(r.attempts.length,5);
 assert.deepEqual(r.attempts.map(x=>x.code),['FETCH_TRANSPORT_OR_REDIRECT','UNEXPECTED_HTTP_STATUS','RESPONSE_TYPE','RESPONSE_SIZE','INVALID_JSON']);
 assert.equal(r.attempts[1].status,503);assert.doesNotMatch(JSON.stringify(r),/private-|xxxx/);assert.ok(f.calls.every(c=>c.options.method==='GET'));
});
test('fatal UTF8 and stream failure are distinguished',async()=>{
 const f=fixture((u,o,i)=>i===1?new Response(new Uint8Array([255]),{headers:{'Content-Type':'application/json'}}):i===2?new Response(new ReadableStream({start(c){c.error(Error('private-stream'))}}),{headers:{'Content-Type':'application/json'}}):ok(o));
 const r=await f.probe({});assert.deepEqual(r.attempts.map(x=>x.code),['INVALID_UTF8','BODY_READ_FAILURE','HEALTH_OK']);assert.doesNotMatch(JSON.stringify(r),/private-stream/);
});
test('wrong exact identity aborts immediately, no POST',async()=>{
 const f=fixture(()=>Response.json({...health,ai01Installation:randomUUID()}));await assert.rejects(f.intent({card:syntheticCard}),/HEALTH_IDENTITY_MISMATCH/);assert.equal(f.calls.length,1);
});
test('readiness failure cannot POST',async()=>{
 const f=fixture(()=>new Response(null,{status:503}));await assert.rejects(f.intent({card:syntheticCard}),/VBOS_NOT_READY/);assert.equal(f.calls.length,5);assert.ok(f.calls.every(x=>x.options.method==='GET'));
});
test('one closed POST with exact response and trace, explicit non-success',async()=>{
 const f=fixture((u,o)=>o.method==='GET'?ok(o):Response.json({error:'PILOT_CLOSED'},{status:403,headers:{'X-AI01A-Trace':o.headers['X-AI01A-Trace']}}));
 const r=await f.intent({card:syntheticCard});assert.deepEqual(r,{saved:false,status:403,code:'PILOT_CLOSED',traceId:f.calls[1].options.headers['X-AI01A-Trace'],doNotRetry:true});assert.equal(f.calls.length,2);
});
test('403 absent/wrong trace or code, malformed and ambiguous outcomes never retry',async()=>{
 for(const response of [o=>Response.json({error:'PILOT_CLOSED'},{status:403}),o=>Response.json({error:'PILOT_CLOSED'},{status:403,headers:{'X-AI01A-Trace':randomUUID()}}),o=>Response.json({error:'OTHER'},{status:403,headers:{'X-AI01A-Trace':o.headers['X-AI01A-Trace']}}),o=>Response.json({error:'PILOT_CLOSED',extra:'private'},{status:403,headers:{'X-AI01A-Trace':o.headers['X-AI01A-Trace']}}),o=>Response.json({error:'PILOT_CLOSED'},{status:502}),()=>{throw Error('private-disconnect')} ]){
  const f=fixture((u,o)=>o.method==='GET'?ok(o):response(o));await assert.rejects(f.intent({card:syntheticCard}),/DO_NOT_RETRY/);assert.equal(f.calls.length,2);
 }
});
test('actual local abort classified without increasing deadline',async()=>{
 let clockCalls=0;const f=createHealthProbe({release,installation,traceFactory:randomUUID,now:()=>[0,0,0,89999,90000,90000,90000,90000][clockCalls++]??90000,sleep:async()=>{},fetchImpl:(u,o)=>new Promise((resolve,reject)=>o.signal.addEventListener('abort',()=>reject(Error('private-abort')),{once:true}))});
 const r=await f({});assert.equal(r.attempts.length,1);assert.equal(r.attempts[0].code,'LOCAL_TIMEOUT');
});
