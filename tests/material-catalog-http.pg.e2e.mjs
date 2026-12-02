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
 console.log('MAT01_REAL_LOCAL_HTTP_AUTH_ORIGIN_CATALOG_PURCHASE_PROPOSAL_PASS');
}finally{if(server)server.kill();await db.end();}
