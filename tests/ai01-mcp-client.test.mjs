import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createAi01McpClient,toolDefinitions} from '../ai01-mcp-client.mjs';
import {assertAi01Config} from '../ai01-crm-pg.mjs';
const origin='https://vbos-ai01-crm-test.onrender.com';
const installation=randomUUID(),commit='a'.repeat(40),token='b'.repeat(64);
const config={origin,installation,commit,token};
const health={ok:true,database:'PostgreSQL',mode:'CLEAN_START',transactionalWriteRollback:'PASS',commit,ai01Lane:'AI01_CRM_TEST',ai01Installation:installation};
const input={card:{name:'Synthetic'},requestKey:randomUUID(),payloadDigest:'c'.repeat(64)};
function fixture(replies,{authorizeCaller=()=>true,...overrides}={}){
 let t=0;const calls=[];
 const invoke=createAi01McpClient({config,authorizeCaller,now:()=>t,sleep:async ms=>{t+=ms},fetchImpl:async(url,options)=>{
  calls.push({path:new URL(url).pathname,options});
  assert.equal(new URL(url).origin,origin);
  assert.equal(options.redirect,'error');
  assert.ok(options.signal);
  if(!replies.length)throw Error('unexpected fetch');
  const r=replies.shift();if(r instanceof Error)throw r;return r;
 },...overrides});
 return {invoke,calls};
}
const paths=f=>f.calls.map(c=>c.path);
test('only three fixed tools and create explicitly write',()=>{
 assert.deepEqual(toolDefinitions.map(t=>[t.name,t.annotations.readOnlyHint]),[['crm_client_search',true],['crm_client_draft',true],['crm_client_create',false]]);
});
test('owner binding required before any outbound call',async()=>{
 for(const identity of [false,'owner',undefined]){
  const f=fixture([],{authorizeCaller:()=>identity});await assert.rejects(f.invoke('crm_client_search',{q:'abc'}),/SITE_OWNER_REQUIRED/);assert.equal(f.calls.length,0);
 }
});
test('cold start retries safe GET, then exact read; no credentials on health',async()=>{
 const f=fixture([new Response('Starting',{status:503}),new Response('<html>loading</html>',{headers:{'content-type':'text/html'}}),Response.json(health),Response.json({items:[]})]);
 assert.deepEqual(await f.invoke('crm_client_search',{q:'abc'}),{items:[]});
 assert.deepEqual(paths(f),['/health','/health','/health','/api/ai01/search']);
 assert.ok(f.calls.slice(0,3).every(c=>c.options.method==='GET'&&!c.options.headers.Authorization));
 assert.equal(f.calls[3].options.headers.Authorization,'Bearer '+token);
});
test('wrong candidate, lane or installation cannot cause a POST',async()=>{
 for(const patch of [{commit:'d'.repeat(40)},{ai01Installation:randomUUID()},{ai01Lane:'PROD'}]){
  const f=fixture([Response.json({...health,...patch})]);
  await assert.rejects(f.invoke('crm_client_create',input),/HEALTH_IDENTITY_MISMATCH/);assert.deepEqual(paths(f),['/health']);
 }
});
test('readiness bounded when always unavailable',async()=>{
 const f=fixture(Array.from({length:5},()=>new Response(null,{status:503})));
 await assert.rejects(f.invoke('crm_client_search',{q:'abc'}),/VBOS_NOT_READY/);assert.equal(f.calls.length,5);
 assert.ok(f.calls.every(c=>c.options.method==='GET'));
});
test('draft includes exact approval URL and does not pretend saved',async()=>{
 const d={saved:false,card:input.card,requestKey:input.requestKey,payloadDigest:input.payloadDigest,draftToken:'synthetic'};
 const f=fixture([Response.json(health),Response.json(d)]);
 const r=await f.invoke('crm_client_draft',input.card);assert.equal(r.approvalUrl,origin+'/ai01/approval');assert.equal(r.saved,false);
});
test('write sends original digest and key; cannot fake an approval boolean',async()=>{
 const r={id:randomUUID(),saved:true,requestKey:input.requestKey,payloadDigest:input.payloadDigest};
 const f=fixture([Response.json(health),Response.json(r)]);
 await assert.rejects(f.invoke('crm_client_create',{...input,approved:true}),/INVALID_FIELDS/);
 assert.deepEqual(await f.invoke('crm_client_create',input),r);
 assert.deepEqual(JSON.parse(f.calls[1].options.body),input);
});
test('unknown write outcome uses one readback, never another write',async()=>{
 const receipt={found:true,id:randomUUID(),requestKey:input.requestKey,payloadDigest:input.payloadDigest};
 const f=fixture([Response.json(health),Error('simulated disconnect'),Response.json(receipt)]);
 const r=await f.invoke('crm_client_create',input);assert.equal(r.recoveredByReadback,true);
 assert.deepEqual(paths(f),['/health','/api/ai01/create','/api/ai01/readback']);
 assert.deepEqual(JSON.parse(f.calls[2].options.body),{requestKey:input.requestKey,payloadDigest:input.payloadDigest});
});
test('unconfirmed write remains UNKNOWN and keeps exact key',async()=>{
 const f=fixture([Response.json(health),new Response(null,{status:502}),Response.json({found:false})]);
 const r=await f.invoke('crm_client_create',input);assert.equal(r.saved,null);assert.equal(r.status,'UNKNOWN_WRITE_OUTCOME');assert.equal(r.requestKey,input.requestKey);assert.equal(f.calls.length,3);
});
test('authorization denial never retried',async()=>{
 const f=fixture([Response.json(health),new Response(null,{status:403})]);await assert.rejects(f.invoke('crm_client_create',input),e=>e.status===403);assert.equal(f.calls.length,2);
});
test('fixed origin and DB config reject production and weakened TLS',()=>{
 const env={AI01_ENABLED:'true',DATABASE_URL:'postgresql://fixture:synthetic@ep-fixture.eu-central-1.aws.neon.tech/vbos_ai01_crm_test?sslmode=verify-full',AI01_DB_HOST:'ep-fixture.eu-central-1.aws.neon.tech',AI01_DB_ROLE:'fixture',AI01_INSTALLATION_ID:installation,AI01_GRANT_ID:randomUUID(),AI01_SIGNING_KEY:'a'.repeat(64),AI01_OWNER:'fixture-owner',ALLOWED_ORIGIN:origin};
 assert.equal(assertAi01Config(env).database,'vbos_ai01_crm_test');
 assert.equal(assertAi01Config({}),null);
 for(const e of [{DATABASE_URL:env.DATABASE_URL.replace('vbos_ai01_crm_test','vbos_mvp_clean')},{DATABASE_URL:env.DATABASE_URL.replace('verify-full','disable')},{DATABASE_URL:env.DATABASE_URL+'&host=other'},{MVP_DATABASE_SSL:'disable',NODE_ENV:'test'},{AI01_DB_HOST:'wrong'},{ALLOWED_ORIGIN:'https://vbos-clean-mvp-2026.onrender.com'}])assert.throws(()=>assertAi01Config({...env,...e}),/AI01_CONFIG_FENCE/);
 assert.throws(()=>createAi01McpClient({config:{...config,origin:'https://example.com'},authorizeCaller:()=>true}),/MCP_CONFIG_FENCE/);
});
