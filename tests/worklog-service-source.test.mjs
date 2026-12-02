import test from 'node:test';
import assert from 'node:assert/strict';
import {readWorkLogServiceReferences,requireActiveWorkLogServiceTx} from '../worklog-service-source.mjs';
import {REFERENCE_BATCH,REFERENCE_SOURCE_MANIFEST,REFERENCE_SOURCE_MODIFIED} from '../service-reference.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status;}}
const tuple=(serviceId,category='Сантехника',actionCode='INSTALL')=>({serviceId,category,actionCode});
function fixture({phase=null,catalog=phase==='CLEAN',prices=catalog,confirmed=true,verified=true,active=true,error=null}={}){
 const calls=[];
 const legacy={service_id:'SRV-2026-0001',status:'active',category:'Сантехника',action_code:'INSTALL'};
 const clean={service_id:'SRV-2026-0061',status:'active',category:'Сантехника',action_code:'INSTALL'};
 const match=(row,sql,args)=>active&&(!sql.includes('btrim(category)')||(row.service_id===args[0]&&row.category===args[1]&&row.action_code===args[2]));
 const db={async query(sql,args=[]){
  calls.push({sql,args});
  if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK'||sql.startsWith('SET LOCAL'))return {rows:[]};
  if(sql.includes('to_regclass'))return {rows:[{authority_exists:phase!==null,catalog_exists:catalog,prices_exists:prices}]};
  if(sql.startsWith('SELECT phase'))return {rows:phase==='MISSING'?[]:[{phase,master_snapshot_hash:confirmed?'a'.repeat(64):null,dependency_receipt_hash:confirmed?'b'.repeat(64):null}]};
  if(sql.startsWith('SELECT 1 FROM public.mvp_service_reference_batches'))return {rows:verified?[{}]:[]};
  if(sql.includes('FROM public.mvp_services_catalog')){
   if(error)throw Object.assign(new Error('catalog unavailable'),{code:error});
   return {rows:match(clean,sql,args)?[clean]:[],rowCount:match(clean,sql,args)?1:0};
  }
  if(sql.includes('FROM public.mvp_services_reference'))return {rows:match(legacy,sql,args)?[legacy]:[],rowCount:match(legacy,sql,args)?1:0};
  throw Error('Unexpected SQL: '+sql);
 },release(){calls.push({sql:'RELEASE'});}};
 return {calls,db,pool:{async connect(){return db;}}};
}
test('before migration, only the verified legacy batch supplies WorkLog references',async()=>{
 const f=fixture();const r=await readWorkLogServiceReferences(f.pool,E);
 assert.equal(r.rows[0].service_id,'SRV-2026-0001');assert.equal(r.unavailable,false);
 assert.deepEqual(f.calls.find(x=>x.sql.startsWith('SELECT 1 FROM')).args,[REFERENCE_BATCH,REFERENCE_SOURCE_MANIFEST,REFERENCE_SOURCE_MODIFIED]);
 assert.deepEqual(f.calls.find(x=>x.sql.startsWith('SELECT service_id,')).args,[REFERENCE_BATCH]);
 assert.equal(f.calls.at(-2).sql,'COMMIT');assert.equal(f.calls.at(-1).sql,'RELEASE');
});
test('LEGACY with prepared catalogs still uses historical batch, locks authority',async()=>{
 const f=fixture({phase:'LEGACY',catalog:true});await requireActiveWorkLogServiceTx(f.db,tuple('SRV-2026-0001'),E);
 assert.match(f.calls.find(x=>x.sql.startsWith('SELECT phase')).sql,/FOR SHARE$/);
 assert.deepEqual(f.calls.at(-1).args,['SRV-2026-0001','Сантехника','INSTALL',REFERENCE_BATCH]);
 assert.match(f.calls.at(-1).sql,/status='active' AND btrim\(category\)=\$2 AND action_code=\$3 AND batch_id=\$4 LIMIT 1 FOR SHARE/);
});
test('CLEAN uses canonical references and exact active ID under row lock; never falls back',async()=>{
 const f=fixture({phase:'CLEAN'});const r=await readWorkLogServiceReferences(f.pool,E);
 assert.equal(r.rows[0].service_id,'SRV-2026-0061');
 await requireActiveWorkLogServiceTx(f.db,tuple('SRV-2026-0061'),E);
 assert.match(f.calls.at(-1).sql,/mvp_services_catalog WHERE service_id=\$1 AND status='active' AND btrim\(category\)=\$2 AND action_code=\$3 LIMIT 1 FOR SHARE/);
 assert.deepEqual(f.calls.at(-1).args,['SRV-2026-0061','Сантехника','INSTALL']);
 assert.ok(!f.calls.some(x=>x.sql.includes('mvp_services_reference WHERE')));
});
test('archive or unknown service is rejected; missing tuple fails before any query',async()=>{
 const f=fixture({phase:'CLEAN',active:false});
 for(const t of [tuple(''),tuple('SRV-2026-0061','','INSTALL'),tuple('SRV-2026-0061','Сантехника',''),tuple('SRV-2026-0061','Сантехника','UNKNOWN')])await assert.rejects(requireActiveWorkLogServiceTx(f.db,t,E),{status:400});
 assert.equal(f.calls.length,0);
 await assert.rejects(requireActiveWorkLogServiceTx(f.db,tuple('SRV-2026-0001'),E),{status:409});
});
test('invalid authority, partial CLEAN schema or unverified snapshot are unavailable, not stale fallback',async()=>{
 for(const cfg of [{phase:'CLEAN',confirmed:false},{phase:'CLEAN',prices:false},{phase:'MISSING',catalog:true},{catalog:true},{verified:false}]){
  const f=fixture(cfg);
  assert.deepEqual(await readWorkLogServiceReferences(f.pool,E),{rows:[],unavailable:true});
  assert.equal(f.calls.at(-2).sql,'ROLLBACK');assert.equal(f.calls.at(-1).sql,'RELEASE');
  await assert.rejects(requireActiveWorkLogServiceTx(f.db,tuple('SRV-2026-0001'),E),{status:503});
  assert.ok(!f.calls.some(x=>x.sql.startsWith('SELECT service_id')));
 }
});
test('missing canonical table during read is explicitly unavailable, never legacy fallback',async()=>{
 const f=fixture({phase:'CLEAN',error:'42P01'});
 assert.deepEqual(await readWorkLogServiceReferences(f.pool,E),{rows:[],unavailable:true});
 assert.ok(!f.calls.some(x=>x.sql.includes('mvp_services_reference WHERE')));
});

test('both authorities reject a valid ID with a mismatched category or action',async()=>{
 for(const phase of ['LEGACY','CLEAN']){const f=fixture({phase,catalog:true}),id=phase==='CLEAN'?'SRV-2026-0061':'SRV-2026-0001';
  await assert.rejects(requireActiveWorkLogServiceTx(f.db,tuple(id,'Чужая категория','INSTALL'),E),{status:409});
  await assert.rejects(requireActiveWorkLogServiceTx(f.db,tuple(id,'Сантехника','REPAIR'),E),{status:409});
 }
});
