import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,generateKeyPairSync,verify} from 'node:crypto';
import {normalizeA1Command,validA1Date} from '../a1-command-contract.mjs';
import {parseA1Command,runA1Command} from '../assistant-a1-contract.mjs';
class E extends Error {constructor(status,msg){super(msg);this.status=status}}
const date='2026-12-30',id='DA1-'+date,p={operation:'create',date,revision:0,goal:'Measure work',reason:'Real data'},c={operation:'complete',date,revision:1,id,outcome:'COMPLETED',outcomeNote:'Owner confirmed'};
const {privateKey,publicKey}=generateKeyPairSync('ed25519'),config={release:'a'.repeat(40),privateKey,keyId:'f'.repeat(64)};
test('strict A1 fields, real date, create-only revision, explicit outcome',()=>{
 assert.equal(validA1Date('2026-02-30'),false);assert.equal(validA1Date('2024-02-29'),true);
 for(const bad of [{...p,revision:1},{...p,operation:'reopen'},{...p,date:'2026-02-30'},{...p,finance:1},{...p,reason:''},{...c,id:'wrong'},{...c,outcome:'MAYBE'},{...c,revision:0},{...c,goal:'extra'}])assert.throws(()=>normalizeA1Command(bad,E),/A1_INVALID_COMMAND/);
 assert.deepEqual(normalizeA1Command(p,E),{...p,notes:''});
});
test('signed native receipt matches exact action, date, revision, outcome',async()=>{
 for(const input of [p,c]){const parsed=parseA1Command({requestId:randomUUID(),a1:input},E),v=parsed.p;
  const item={id,date,revision:v.revision+1,status:v.operation==='create'?'open':'completed',outcome:v.operation==='create'?'':v.outcome,goal:p.goal,reason:p.reason,notes:'',outcome_note:v.outcomeNote??''};
  const result=await runA1Command({parsed,config,E,write:async x=>{assert.deepEqual(x,{...v,requestKey:parsed.requestKey});return {saved:true,item}}});
  assert.equal(result.receipt.a1Id,id);assert.equal(result.receipt.action,input.operation);assert.ok(verify(null,Buffer.from(JSON.stringify(result.receipt)),publicKey,Buffer.from(result.signature,'base64')));
  for(const invalid of [{...item,id:'DA1-2026-12-31'},{...item,revision:8},{...item,status:'wrong'},{...item,outcome:'PARTIAL'},...(input.operation==='create'?[{...item,goal:'changed'}]:[{...item,outcome_note:'changed'}])])await assert.rejects(runA1Command({parsed,config,E,write:async()=>({saved:true,item:invalid})}),/RESULT_UNKNOWN/);
 }
});
