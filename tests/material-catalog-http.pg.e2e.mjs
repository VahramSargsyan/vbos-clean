// MAT-01 real localhost HTTP with disposable PG17 only; no hosted secrets.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {Client} from 'pg';
const u=new URL(process.env.MAT01_TEST_DATABASE_URL||'');
if(u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_material_ci'||u.protocol!=='postgresql:')throw Error('DISPOSABLE_ONLY');
const db=new Client({connectionString:u.toString(),ssl:false});
const base='http://127.0.0.1:34281',claim='MAT01-SYNTHETIC-ACTIVATION-CODE';
let server,cookie='';
async function req(path,data,auth=true,origin=base){
 const response=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...(auth&&cookie?{Cookie:cookie}:{}),...(data===undefined?{}:{'Content-Type':'application/json',Origin:origin})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 const body=await response.json();
 return {status:response.status,body,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
try{
 await db.connect();
 const boundary=(await db.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n")).rows[0];
 assert.equal(boundary.db,'vbos_material_ci');assert.equal(boundary.n,0);assert.ok(boundary.version>=170000&&boundary.version<180000);
 await db.query(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 await db.query(readFileSync(new URL('../migrations/0035_estimator_card_editor_TEST_ONLY.sql',import.meta.url),'utf8'));
 server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:u.toString(),COOKIE_KEY:'MAT01-ONLY-SYNTHETIC-LOCAL-KEY-'+randomUUID(),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34281',ALLOWED_ORIGIN:base},stdio:['ignore','pipe','pipe']});
 let ready=false;
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('SERVER_EXIT');try{if((await req('/health')).status===200){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal(ready,true);
 assert.equal((await req('/api/estimator/materials',undefined,false)).status,401);
 const setup=await req('/api/setup',{claimCode:claim,login:'mat01-ci-owner',password:'synthetic-strong-pass-12345'},false);
 assert.equal(setup.status,201);cookie=setup.cookie;assert.ok(cookie);
 assert.equal((await req('/api/estimator/materials')).status,503);
 await db.query("SET vbos.mat01_rehearsal='on'");
 await db.query(readFileSync(new URL('../migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 const action=(type,payload,key=randomUUID(),auth=true,origin=base)=>req('/api/estimator/materials/action',{type,requestKey:key,payload:{evidenceRef:'synthetic evidence',...payload}},auth,origin);
 assert.equal((await req('/api/estimator/materials')).body.authority,'BLOCKED');
 const material={name:'Синтетический образец',baseUnit:'шт'};
 assert.equal((await action('material_create',material)).status,409);
 assert.equal((await action('material_create',material,randomUUID(),false)).status,401);
 assert.equal((await action('material_create',material,randomUUID(),true,'https://example.invalid')).status,403);
 await db.query("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('a',64),fence_receipt_sha256=repeat('b',64) WHERE id=1");
 const key=randomUUID(),created=await action('material_create',material,key);
 assert.equal(created.status,200,created.body.error);assert.equal(created.body.saved,true);
 const mid=created.body.materialId;
 assert.equal((await action('material_create',material,key)).body.materialId,mid);
 const supplier=await action('supplier_create',{name:'Synthetic supplier'});assert.equal(supplier.status,200);
 const raw={supplierId:supplier.body.supplierId,date:'2099-01-01',number:'MAT01-HTTP',currency:'AMD',total:'10',evidenceSha256:'d'.repeat(64),lines:[{position:1,materialId:mid,originalName:'Образец',purchaseUnit:'шт',quantity:'2',unitPrice:'5',discount:'0',taxTreatment:'NONE',tax:'0',lineTotal:'10'}]};
 const purchase={requestKey:randomUUID(),payload:raw};
 const saved=await req('/api/estimator/materials/purchase',purchase);assert.equal(saved.status,200,saved.body.error);assert.equal(saved.body.saved,true);
 assert.equal((await req('/api/estimator/materials/purchase',purchase)).body.purchaseId,saved.body.purchaseId);
 const found=await req('/api/estimator/materials?'+new URLSearchParams({q:'Синтетический'}));assert.equal(found.body.items[0].material_id,mid);
 const detail=await req('/api/estimator/materials/detail?'+new URLSearchParams({materialId:mid,section:'prices'}));assert.equal(detail.status,200);assert.equal(detail.body.items[0].price_numerator,'10');
 const proposal=await action('proposal_draft',{proposalType:'ALIAS',payload:{materialId:mid,revision:1,name:'Synthetic alias'}});
 assert.equal(proposal.status,200);
 const queue=await req('/api/estimator/materials/lookup?kind=proposals');assert.equal(queue.status,200);
 const item=queue.body.items.find(x=>x.proposal_id===proposal.body.proposalId);assert.equal(item.proposal_digest,proposal.body.proposalDigest);
 assert.equal((await action('proposal_apply',{proposalId:item.proposal_id,proposalDigest:item.proposal_digest,confirmed:true})).body.proposalStatus,'APPLIED');
 assert.equal((await fetch(base+'/material-catalog-owner-view.mjs')).status,200);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM public.mvp_material_purchases')).rows[0].n,1);
 // BULK P0: same HTTP owner/origin guards, canonical writer, exact receipt and atomic PG rollback.
 const pp='/api/estimator/materials/import/preview',cp='/api/estimator/materials/import/confirm';
 const row=(name,extra={})=>({name,baseUnit:'шт',evidenceRef:'synthetic label',categoryCode:'TEST',...extra});
 const pack=rows=>({version:1,operation:'materials.create',rows});
 const attr={key:'DIAMETER',type:'number',unit:'mm',confidence:'confirmed',value:'20',evidenceRef:'synthetic measured label'};
 const p=pack([row('Synthetic brass coupling',{aliases:[{name:'Brass socket',languageCode:'en'}],attributes:[attr]}),row('Synthetic steel valve',{attributes:[{...attr,value:'25'}]}),row('Excluded test item'),row('Bad fixture',{baseUnit:''})]);
 const before=(await db.query("SELECT count(*)::int AS n FROM public.mvp_material_identities")).rows[0].n;
 assert.equal((await req(pp,{packet:p},false)).status,401);
 assert.equal((await req(cp,{packet:p,selected:[0],previewDigest:'a'.repeat(64)},false)).status,401);
 assert.equal((await req(pp,{packet:p},true,'https://example.invalid')).status,403);
 const view=await req(pp,{packet:p});assert.equal(view.status,200,view.body.error);
 assert.deepEqual(view.body.rows.map(x=>x.status),['new','new','new','invalid']);
 const confirm={packet:p,previewDigest:view.body.previewDigest,selected:[0,1]};
 const [one,two]=await Promise.all([req(cp,confirm),req(cp,confirm)]);
 assert.equal(one.status,200,one.body.error);assert.equal(two.status,200,two.body.error);assert.deepEqual(one.body,two.body);
 assert.equal(one.body.receipt.count,2);
 assert.deepEqual((await req(pp,{packet:p})).body,one.body);
 assert.equal((await req(cp,{...confirm,selected:[2]})).status,409);
 const a=one.body.receipt.inserted[0],b=one.body.receipt.inserted[1];
 assert.equal(a.revision,3);assert.equal(b.revision,2);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM public.mvp_material_identities")).rows[0].n,before+2);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM public.mvp_material_aliases WHERE material_id=$1",[a.materialId])).rows[0].n,2);
 assert.equal((await db.query("SELECT number_value::text AS v FROM public.mvp_material_attributes a JOIN public.mvp_material_specs s USING(spec_id) WHERE s.material_id=$1",[a.materialId])).rows[0].v,'20');
 assert.equal((await db.query("SELECT count(*)::int AS n FROM public.mvp_material_catalog_events WHERE material_id=$1",[a.materialId])).rows[0].n,3);
 const existing=await req(pp,{packet:pack([p.rows[0]])});assert.equal(existing.status,200);assert.equal(existing.body.rows[0].status,'existing');
 const conflict=await req(pp,{packet:pack([{...p.rows[0],baseUnit:'м'}])});assert.equal(conflict.body.rows[0].status,'conflict');
 const typeConflict=await req(pp,{packet:pack([row('Different unique pump',{attributes:[{...attr,type:'text',value:'twenty'}]})])});assert.equal(typeConflict.body.rows[0].status,'conflict');
 const aliasConflict=await req(pp,{packet:pack([row('Brass socket')])});assert.equal(aliasConflict.body.rows[0].status,'existing');
 const duplicate=await req(pp,{packet:pack([row('Duplicate label'),row('Duplicate label')])});assert.ok(duplicate.body.rows.every(x=>x.status==='possible_duplicate'));
 const drift=pack([row('Drift target rod')]),dp=await req(pp,{packet:drift});assert.equal(dp.status,200);
 assert.equal((await action('material_create',row('Unrelated native change'))).status,200);
 assert.equal((await req(cp,{packet:drift,previewDigest:dp.body.previewDigest,selected:[0]})).status,409);
 const f=pack([row('Rollback copper pipe',{aliases:[{name:'Rollback copper alternate'}],attributes:[attr]}),row('Rollback nylon joint',{attributes:[attr]})]);
 const fp=await req(pp,{packet:f});assert.equal(fp.status,200,fp.body.error);assert.equal(fp.body.counts.new,2);
 const snapshot=async()=> (await db.query("SELECT (SELECT count(*) FROM public.mvp_material_identities)::int AS materials,(SELECT count(*) FROM public.mvp_material_aliases)::int AS aliases,(SELECT count(*) FROM public.mvp_material_specs)::int AS specs,(SELECT count(*) FROM public.mvp_material_attributes)::int AS attributes,(SELECT count(*) FROM public.mvp_material_catalog_events)::int AS events,(SELECT count(*) FROM public.mvp_material_requests)::int AS requests,(SELECT coalesce(sum(last_value),0)::text FROM public.mvp_material_sequences) AS sequence")).rows[0];
 const pre=await snapshot();
 await db.query("ALTER TABLE public.mvp_material_identities ADD CONSTRAINT synthetic_bulk_fail CHECK(name<>'Rollback nylon joint') NOT VALID");
 try{
  assert.equal((await req(cp,{packet:f,previewDigest:fp.body.previewDigest,selected:[0,1]})).status,409);
  assert.deepEqual(await snapshot(),pre);
  assert.equal((await req(pp,{packet:f})).body.state,'preview');
 }finally{await db.query("ALTER TABLE public.mvp_material_identities DROP CONSTRAINT synthetic_bulk_fail");}
 const recovered=await req(cp,{packet:f,previewDigest:fp.body.previewDigest,selected:[0,1]});assert.equal(recovered.status,200,recovered.body.error);assert.equal(recovered.body.receipt.count,2);
 const module=await fetch(base+'/services-bulk-import-view.mjs');assert.equal(module.status,200);assert.match(await module.text(),/mountBulkImport/);
 // Synthetic fixture only: authority must block even replay and preview.
 await db.query("UPDATE public.mvp_material_authority SET phase='BLOCKED' WHERE id=1");
 assert.equal((await req(pp,{packet:p})).status,409);assert.equal((await req(cp,confirm)).status,409);
 console.log('BULK_MATERIALS_REAL_HTTP_PG17_ATOMIC_ALIAS_SPEC_REPLAY_DRIFT_ROLLBACK_AUTHORITY_PASS');

 console.log('MAT01_REAL_LOCAL_HTTP_AUTH_ORIGIN_CATALOG_PURCHASE_PROPOSAL_PASS');
}finally{if(server)server.kill();await db.end();}
