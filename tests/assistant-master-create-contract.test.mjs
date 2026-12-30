import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID,generateKeyPairSync,verify} from 'node:crypto';
import {normalizeMasterCreateCommand,normalizeMasterCreateRead} from '../master-create-command-contract.mjs';
import {parseMasterCreateCommand,runMasterCreateCommand,readMasterCreate} from '../assistant-master-create-contract.mjs';
import {mastersAction,normalizeMasterPhone} from '../crm-masters.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status}}
const p={name:'Aram Master',phone:'091 234 567',serviceArea:'Yerevan'};
const parsed=parseMasterCreateCommand({requestId:randomUUID(),master:p},E),id=randomUUID();
test('strict bounded input and canonical country phone, cannot alter identity/status/finance',()=>{
 assert.deepEqual(parsed.p,{name:'Aram Master',phone:'+37491234567',serviceArea:'Yerevan'});
 assert.deepEqual(normalizeMasterCreateCommand({name:' Հովհաննես    Սարգսյան '},E),{name:'Հովհաննես Սարգսյան',phone:'',serviceArea:''});
 for(const phone of ['091 234 567','0037491234567','+37491234567','37491234567','+12025550123'])assert.equal(normalizeMasterCreateCommand({...p,phone},E).phone,normalizeMasterPhone(phone,E));
 for(const extra of [{status:'active'},{rate:100},{salary:100},{serviceId:'x'},{note:'x'},{operation:'update'},{id},{phone:null},{name:'1234'},{name:'\u200Bx'},{name:'  '},{phone:'999'}])assert.throws(()=>normalizeMasterCreateCommand({...p,...extra},E),/MASTER_CREATE_INVALID_COMMAND/);
 assert.throws(()=>parseMasterCreateCommand({requestId:randomUUID(),master:p,foo:1},E));
 assert.throws(()=>normalizeMasterCreateRead({operation:'lookup_master',query:'Aram',limit:100},E));
});
const baseRow={id,source_system:'CLEAN_NATIVE',created_at:new Date('2026-12-30T06:00:00.000Z'),name:parsed.p.name,phone:parsed.p.phone,service_area:parsed.p.serviceArea,revision:1,status:'active',email:'',notes:'',quality_tier:'',messenger_type:'none',messenger_contact:''};
test('signed precise native receipt with stable request key; mismatch fails closed',async()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),config={privateKey,release:'release',keyId:'key'},write=async p=>{assert.deepEqual(p,{...parsed.p,requestKey:parsed.requestKey});return {saved:true,item:baseRow,source:'CLEAN_CRM25_MASTER'}};
 const result=await runMasterCreateCommand({parsed,E,config,write});assert.equal(result.receipt.masterId,id);assert.equal(result.receipt.contract,'AI_MASTER_CREATE_V1');assert.equal(result.receipt.createdAt,'2026-12-30T06:00:00.000Z');
 assert.ok(verify(null,Buffer.from(JSON.stringify(result.receipt)),publicKey,Buffer.from(result.signature,'base64')));
 assert.equal(parseMasterCreateCommand({requestId:parsed.requestId,master:p},E).requestKey,parsed.requestKey);
 for(const r of [{...baseRow,phone:''},{...baseRow,revision:2},{...baseRow,status:'archived'},{...baseRow,source_system:'LEGACY_GOOGLE'},{...baseRow,notes:'x'}])await assert.rejects(runMasterCreateCommand({parsed,E,config,write:async()=>({saved:true,source:'CLEAN_CRM25_MASTER',item:r})}),/AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY/);
});
test('lookup has narrow projection, bound and includes archived matches',async()=>{
 let query;
 const pool={query:async(sql,args)=>{query={sql,args};return {rows:Array.from({length:11},()=>({...baseRow,status:'archived',service_area:'Yerevan',secret:'hidden'}))}}};
 const r=await readMasterCreate(pool,{operation:'lookup_master',query:'091-234-567'},E);
 assert.equal(r.masters.length,10);assert.equal(r.truncated,true);assert.deepEqual(query.args,['091-234-567','+37491234567']);assert.match(query.sql,/LIMIT 11/);
 assert.deepEqual(Object.keys(r.masters[0]),['masterId','name','status','serviceArea']);assert.equal(r.masters[0].status,'archived');
});
test('native bounded write uses authority, lock, duplicate guard under same transaction; blocks updates and unknown fields',async()=>{
 const key=parsed.requestKey,make=(phase='CLEAN',duplicate=false)=>{
  const calls=[];
  const db={async query(sql,args){calls.push(sql);if(sql.includes('FROM public.mvp_masters_services_authority'))return {rows:[{phase,master_snapshot_hash:'a'.repeat(64),dependency_receipt_hash:'b'.repeat(64)}]};if(sql.includes('btrim(regexp_replace(name'))return {rows:duplicate?[{id}]:[]};if(sql.startsWith('INSERT INTO public.mvp_crm_masters'))return {rows:[baseRow]};return {rows:[]}},release(){}};
  return {pool:{connect:async()=>db},calls};
 };
 const call=(pool,p,type='crm_master_create')=>mastersAction({pool,type,p,key,uuid:()=>id,safeRevision:()=>1,AppError:E,assistantCreateOnly:true});
 const ok=make();assert.equal((await call(ok.pool,{...parsed.p,requestKey:key})).saved,true);
 assert.ok(ok.calls.findIndex(x=>x.includes('LOCK TABLE'))<ok.calls.findIndex(x=>x.includes('btrim(regexp_replace(name')));
 assert.ok(ok.calls.some(x=>x.includes('btrim(regexp_replace(name')&&!x.includes('status IN')));
 assert.ok(ok.calls.includes('COMMIT'));
 const dup=make('CLEAN',true);await assert.rejects(call(dup.pool,parsed.p),/MASTER_CREATE_DUPLICATE/);assert.ok(dup.calls.includes('ROLLBACK'));assert.ok(!dup.calls.some(s=>s.startsWith('INSERT')));
 const denied=make('LEGACY');await assert.rejects(call(denied.pool,parsed.p),/заблокирована/);assert.ok(!denied.calls.some(s=>s.startsWith('INSERT')));
 await assert.rejects(call(ok.pool,parsed.p,'crm_master_update'),/MASTER_CREATE_INVALID_COMMAND/);
 await assert.rejects(call(ok.pool,{...parsed.p,notes:'hidden'}),/MASTER_CREATE_INVALID_COMMAND/);
});
