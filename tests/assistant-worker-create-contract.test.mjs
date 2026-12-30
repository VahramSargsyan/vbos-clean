import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,verify} from 'node:crypto';
import {normalizeWorkerCreateCommand,normalizeWorkerCreateRead,workerNameDuplicateKey,workerPhoneMatchKey} from '../worker-create-command-contract.mjs';
import {parseWorkerCreateCommand,runWorkerCreateCommand,readWorkerCreate} from '../assistant-worker-create-contract.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status}}
const id=randomUUID(),requestId=randomUUID(),p={operation:'create',name:'Արամ Test',phone:'+374 77 123456',roleTitle:'Сантехник'};
const {privateKey,publicKey}=generateKeyPairSync('ed25519'),config={release:'a'.repeat(40),privateKey,keyId:'f'.repeat(64)};
const row={id,name:p.name,phone:p.phone,phone_key:'37477123456',role_title:p.roleTitle,status:'active',revision:1,notes:'',created_at:new Date('2026-12-30T10:01:02.345Z')};
test('strict create-only input, explicit name, optional phone/role, invalid control/unknown fields',()=>{
 assert.deepEqual(normalizeWorkerCreateCommand({operation:'create',name:'  Արմեն   Test  '},E),{operation:'create',name:'Արմեն Test',phone:'',roleTitle:''});
 for(const bad of [null,[],{...p,operation:'update'},{operation:'create'},{...p,name:''},{...p,name:'123'},{...p,name:'x\u200b'},{...p,name:'x\n'},{...p,name:'x'.repeat(161)},{...p,phone:'no phone'},{...p,phone:'1234'},{...p,phone:null},{...p,roleTitle:7},{...p,status:'archived'},{...p,pay:10000},{...p,notes:'unauthorised'},{...p,orderId:randomUUID()}])assert.throws(()=>normalizeWorkerCreateCommand(bad,E),/INVALID_COMMAND/);
 for(const bad of [{requestId:'not-uuid',worker:p},{requestId,worker:p,extra:true},{requestId,workerAssignment:p}])assert.throws(()=>parseWorkerCreateCommand(bad,E),/INVALID_COMMAND/);
 assert.equal(workerNameDuplicateKey('  ԱՐԱՄ   TEST '),workerNameDuplicateKey(p.name));
 assert.equal(workerPhoneMatchKey('077 123456'),workerPhoneMatchKey(p.phone));
 assert.equal(workerPhoneMatchKey('00374 77 123456'),workerPhoneMatchKey(p.phone));
 assert.notEqual(workerPhoneMatchKey('77123456'),workerPhoneMatchKey(p.phone));
});
test('canonical payload hash, signed exact native receipt excludes phone/notes',async()=>{
 const parsed=parseWorkerCreateCommand({requestId,worker:p},E);
 assert.deepEqual(parsed,parseWorkerCreateCommand({worker:{phone:p.phone,operation:'create',roleTitle:p.roleTitle,name:p.name},requestId},E));
 assert.notEqual(parsed.payloadDigest,parseWorkerCreateCommand({requestId,worker:{...p,phone:''}},E).payloadDigest);
 const r=await runWorkerCreateCommand({parsed,config,E,write:async x=>{assert.deepEqual(x,{...p,requestKey:parsed.requestKey});return {saved:true,item:row}}});
 assert.deepEqual(Object.keys(r.receipt),['version','contract','committed','operation','requestId','requestKey','workerId','name','roleTitle','status','revision','createdAt','release','payloadDigest','keyId']);
 assert.equal(r.receipt.workerId,id);assert.equal(r.receipt.createdAt,row.created_at.toISOString());assert.equal(r.receipt.name,p.name);assert.equal(r.receipt.roleTitle,p.roleTitle);
 assert.ok(verify(null,Buffer.from(JSON.stringify(r.receipt)),publicKey,Buffer.from(r.signature,'base64')));
 assert.equal('phone' in r.receipt,false);assert.equal('notes' in r.receipt,false);
 for(const bad of [{...row,id:'bad'},{...row,name:'Other'},{...row,phone:''},{...row,phone_key:'wrong'},{...row,role_title:'Other'},{...row,notes:'private'},{...row,status:'archived'},{...row,revision:2},{...row,created_at:'bad'}])await assert.rejects(runWorkerCreateCommand({parsed,config,E,write:async()=>({saved:true,item:bad})}),/RESULT_UNKNOWN_DO_NOT_RETRY/);
});
test('minimal lookup includes active, inactive, archived and exact phone equivalent, no private phone returned',async()=>{
 for(const bad of [null,{operation:'lookup_worker',query:'x'},{operation:'lookup_worker',query:'x\n'},{operation:'lookup_worker',query:'x'.repeat(161)},{operation:'lookup_worker',query:'Костя',phone:true},{operation:'list_all'},{operation:'lookup_worker',query:42}])assert.throws(()=>normalizeWorkerCreateRead(bad,E),/INVALID_READ/);
 const names=[{id,name:p.name,role_title:p.roleTitle,status:'archived',phone_key:'077123456',phone:'private',notes:'private'},{id:randomUUID(),name:'Արամ',role_title:'',status:'inactive',phone_key:''},{id:randomUUID(),name:'Արամ Another',role_title:'',status:'active',phone_key:''}];
 const pool={query:async(sql)=>{assert.match(sql,/^SELECT /);return {rows:names}}};
 const lookup=await readWorkerCreate(pool,{operation:'lookup_worker',query:'ԱՐԱՄ'},E);
 assert.equal(lookup.workers.length,3);assert.equal(lookup.workers.find(w=>w.workerId===id).status,'archived');assert.ok(lookup.workers.every(w=>!('phone' in w)&&!('phone_key' in w)&&!('notes' in w)));
 assert.deepEqual((await readWorkerCreate(pool,{operation:'lookup_worker',query:'+374 77 123456'},E)).workers,[{workerId:id,name:p.name,roleTitle:p.roleTitle,status:'archived'}]);
 assert.equal((await readWorkerCreate({query:async()=>({rows:Array(11).fill(names[0])})},{operation:'lookup_worker',query:'Արամ'},E)).truncated,true);
});
