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

 // RECEIPT V1 — same disposable PG17, HTTP, canonical writer and ledger.
 const rp='/api/estimator/materials/receipts/import/preview',rc='/api/estimator/materials/receipts/import/confirm';
 const sourceLine=(position,name,extra={})=>({position,originalName:name,purchaseUnit:'шт',quantity:'1.5',unitPrice:'10',discount:'1',tax:'0',taxTreatment:'NONE',lineTotal:'14',...extra});
 const receiptPacket=(number='RECEIPT-1',evidence='1',extra={},lines=[sourceLine(1,'Synthetic alias'),sourceLine(2,'Синтетический образец')])=>({version:1,operation:'receipts.import',rows:[{date:'2099-01-01',supplierName:'Synthetic supplier',number,currency:'AMD',total:'28',discountTotal:'2',taxTotal:'0',paymentMethod:'synthetic cash',evidenceRef:'synthetic document fixture',evidenceSha256:evidence.repeat(64),lines,...extra}]});
 const packet=receiptPacket();
 const receiptCount=async()=> (await db.query("SELECT (SELECT count(*) FROM public.mvp_material_purchases)::int purchases,(SELECT count(*) FROM public.mvp_material_purchase_lines)::int lines,(SELECT count(*) FROM public.mvp_material_price_history)::int prices,(SELECT count(*) FROM public.mvp_material_requests)::int requests")).rows[0];
 const receiptBefore=await receiptCount();
 assert.equal((await req(rp,{packet},false)).status,401);
 assert.equal((await req(rc,{packet,previewDigest:'a'.repeat(64)},false)).status,401);
 assert.equal((await req(rp,{packet},true,'https://example.invalid')).status,403);
 const pv=await req(rp,{packet});assert.equal(pv.status,200,pv.body.error);assert.equal(pv.body.ready,true,JSON.stringify(pv.body.issues));assert.deepEqual(pv.body.rows.map(x=>x.mapping.materialId),[mid,mid]);assert.deepEqual(await receiptCount(),receiptBefore);
 const savedReceipt=await req(rc,{packet,previewDigest:pv.body.previewDigest});assert.equal(savedReceipt.status,200,savedReceipt.body.error);
 const pid=savedReceipt.body.receipt.purchaseId;
 assert.equal(savedReceipt.body.receipt.receiptImport.kind,'receipt_import_v1');assert.deepEqual(savedReceipt.body.receipt.receiptImport.packet,packet);assert.equal(savedReceipt.body.receipt.receiptImport.financeWrite,'DISABLED');
 assert.deepEqual(await receiptCount(),{purchases:receiptBefore.purchases+1,lines:receiptBefore.lines+2,prices:receiptBefore.prices+2,requests:receiptBefore.requests+1});
 assert.deepEqual((await req(rp,{packet})).body,savedReceipt.body);assert.deepEqual((await req(rc,{packet,previewDigest:pv.body.previewDigest})).body,savedReceipt.body);
 const rows=(await db.query('SELECT original_name,quantity::text AS quantity,unit_price::text AS unit_price,line_total::text AS line_total FROM public.mvp_material_purchase_lines WHERE purchase_id=$1 ORDER BY position',[pid])).rows;
 assert.deepEqual(rows,[{original_name:'Synthetic alias',quantity:'1.5',unit_price:'10',line_total:'14'},{original_name:'Синтетический образец',quantity:'1.5',unit_price:'10',line_total:'14'}]);
 assert.equal((await db.query('SELECT count(*)::int n FROM public.mvp_material_price_history WHERE purchase_id=$1',[pid])).rows[0].n,2);
 const priceEvidence=(await db.query('SELECT canonical_material_id,price_numerator::text AS numerator,price_denominator::text AS denominator,currency,document_date::text AS date FROM public.mvp_material_price_history WHERE purchase_id=$1 ORDER BY position',[pid])).rows;
 assert.equal(priceEvidence.length,2);
 for(const v of priceEvidence){assert.equal(v.canonical_material_id,mid);assert.equal(v.numerator,'14');assert.equal(v.denominator,'1.5');assert.equal(v.currency,'AMD');assert.equal(v.date,'2099-01-01');}
 assert.equal(savedReceipt.body.receipt.receiptImport.packet.rows[0].objectId,undefined);

 const dup=receiptPacket('RECEIPT-1','2');const dupv=await req(rp,{packet:dup});assert.equal(dupv.status,200);assert.equal(dupv.body.ready,false);assert.ok(dupv.body.issues.includes('PURCHASE_ALREADY_REGISTERED_REVIEW'));
 const mismatch=receiptPacket('RECEIPT-2','3',{total:'29'});const bad=await req(rp,{packet:mismatch});assert.equal(bad.status,200);assert.equal(bad.body.ready,false);
 const missing=receiptPacket('RECEIPT-2','3',{evidenceSha256:null});assert.equal((await req(rp,{packet:missing})).body.ready,false);
 const conflictReceipt=receiptPacket('RECEIPT-2','3',{},[sourceLine(1,'Brass socket',{attributes:[{key:'DIAMETER',type:'number',unit:'mm',ordinal:1,value:'25',evidenceRef:'synthetic'}]}),sourceLine(2,'Synthetic alias')]);assert.equal((await req(rp,{packet:conflictReceipt})).body.rows[0].status,'conflict');
 // Existing Finance schema and expense fixture ONLY inside disposable localhost CI.
 for(const name of ['0004_schedule_manual.sql','0006_worker_assignments.sql','0030_finance_native_cutover_CANDIDATE.sql'])await db.query(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 const fixtureFund=randomUUID(),expenseId=randomUUID(),fixtureHash='a'.repeat(64),fixtureSnapshot='SYN_RECEIPT_EXISTING_FINANCE';
 await db.query("INSERT INTO mvp_finance_native.opening_snapshot(source_snapshot_id,manifest_sha256,as_of_date,opening_cash_base,opening_profit_base,opening_worker_payable_base) VALUES($1,$2,'2098-12-31',100,0,0)",[fixtureSnapshot,fixtureHash]);
 await db.query("INSERT INTO mvp_finance_native.funds(fund_id,legacy_source_id,code,group_type,status,target_amount_base,allocation_share_pct) VALUES($1,'SYN-FUND','OPERATING_RESERVE','PROTECTIVE','active',100,0)",[fixtureFund]);
 await db.query("INSERT INTO mvp_finance_native.fund_openings(fund_id,legacy_balance_source_id,source_snapshot_id,opening_balance_base) VALUES($1,'SYN-OPEN',$2,100)",[fixtureFund,fixtureSnapshot]);
 await db.query("UPDATE mvp_finance_native.cutover_control SET phase='ACTIVE',financial_write_authority='POSTGRES',cutover_date_key='2099-01-01',snapshot_id=$1,manifest_sha256=$2,crm_bridge_sha256=$2,owner_identity_approved=true,google_frozen_confirmed=true,expected_fund_count=1 WHERE id=1",[fixtureSnapshot,fixtureHash]);
 await db.query("INSERT INTO mvp_finance_native.transactions(finance_transaction_id,request_key,transaction_date_key,operation_type,amount_base,cash_effect_base,profit_effect_base,worker_payable_effect_base,normalized) VALUES($1,$2,'2099-01-01','EXPENSE',28,-28,-28,0,$3)",[expenseId,randomUUID(),JSON.stringify({category:'materials',currencyOriginal:'AMD',amountOriginal:'28'})]);
 const finBefore=(await db.query("SELECT count(*)::int n,md5(string_agg(to_jsonb(t)::text,'' ORDER BY finance_transaction_id)) digest FROM mvp_finance_native.transactions t")).rows[0];
 const finPacket=receiptPacket('RECEIPT-FIN','4',{financeState:'already_recorded',financeTransactionId:expenseId});
 const finView=await req(rp,{packet:finPacket});assert.equal(finView.status,200,finView.body.error);assert.equal(finView.body.ready,true,JSON.stringify(finView.body.issues));assert.equal(finView.body.summary.financeReview,'REFERENCE_MATCHED_NOT_LINKED');
 const finSave=await req(rc,{packet:finPacket,previewDigest:finView.body.previewDigest});assert.equal(finSave.status,200,finSave.body.error);
 assert.deepEqual((await db.query("SELECT count(*)::int n,md5(string_agg(to_jsonb(t)::text,'' ORDER BY finance_transaction_id)) digest FROM mvp_finance_native.transactions t")).rows[0],finBefore);
 assert.equal((await db.query('SELECT count(*)::int n FROM mvp_finance_native.request_receipts')).rows[0].n,0);
 const failPacket=receiptPacket('RECEIPT-FAIL','5');const failView=await req(rp,{packet:failPacket});assert.equal(failView.status,200,failView.body.error);assert.equal(failView.body.ready,true);
 const beforeFail=await receiptCount();
 await db.query("ALTER TABLE public.mvp_material_purchase_lines ADD CONSTRAINT synthetic_receipt_failure CHECK(position<>2) NOT VALID");
 try{
  const denied=await req(rc,{packet:failPacket,previewDigest:failView.body.previewDigest});assert.ok(denied.status>=400);
  assert.deepEqual(await receiptCount(),beforeFail);assert.equal((await req(rp,{packet:failPacket})).body.state,'preview');
 }finally{await db.query("ALTER TABLE public.mvp_material_purchase_lines DROP CONSTRAINT synthetic_receipt_failure");}
 const recoveredReceipt=await req(rc,{packet:failPacket,previewDigest:failView.body.previewDigest});assert.equal(recoveredReceipt.status,200,recoveredReceipt.body.error);assert.equal((await receiptCount()).purchases,beforeFail.purchases+1);
 const driftReceipt=receiptPacket('RECEIPT-DRIFT','6'),driftView=await req(rp,{packet:driftReceipt});assert.equal(driftView.status,200,driftView.body.error);
 assert.equal((await action('material_create',row('Receipt drift unrelated synthetic material'))).status,200);
 assert.equal((await req(rc,{packet:driftReceipt,previewDigest:driftView.body.previewDigest})).status,409);
 assert.deepEqual((await db.query("SELECT count(*)::int n,md5(string_agg(to_jsonb(t)::text,'' ORDER BY finance_transaction_id)) digest FROM mvp_finance_native.transactions t")).rows[0],finBefore);
 console.log('RECEIPT_V1_REAL_HTTP_PG17_AUTH_PREVIEW_PURCHASE_PRICE_REPLAY_FINANCE_NO_WRITE_ROLLBACK_RETRY_DRIFT_PASS');
 // Recipe batch: owner-only, actual native card writer, append/replay/drift/rollback.
 const recipePreview='/api/estimator/cards/recipes/import/preview',recipeConfirm='/api/estimator/cards/recipes/import/confirm';
 const mkRecipe=(rows)=>({version:1,operation:'card_recipes.append',rows});
 const makeCard=async name=>{
  const x=await req('/api/action',{type:'estimator_card_save',payload:{requestKey:randomUUID(),displayName:name,category:'HEATING',unit:'шт',supportsInstall:true,recipeMode:'OWNER_OVERRIDE',materials:[]}});
  assert.equal(x.status,200,x.body.error);return x.body.cardKey;
 };
 const firstCard=await makeCard('Synthetic heat card A'),secondCard=await makeCard('Synthetic heat card B');
 const mat={materialId:mid,name:material.name,unit:'шт',quantity:'2'};
 const recipes=mkRecipe([{cardKey:firstCard,materials:[mat]},{cardKey:secondCard,materials:[{...mat,quantity:'3.125'}]}]);
 assert.equal((await req(recipePreview,{packet:recipes},false)).status,401);
 assert.equal((await req(recipePreview,{packet:recipes},true,'https://example.invalid')).status,403);
 const rv=await req(recipePreview,{packet:recipes});assert.equal(rv.status,200,rv.body.error);assert.equal(rv.body.counts.new,2);
 const request={packet:recipes,selected:[0,1],previewDigest:rv.body.previewDigest};
 const recipeState=async()=> (await db.query('SELECT card_key,revision,materials FROM public.mvp_estimator_cards WHERE card_key=ANY($1::text[]) ORDER BY card_key',[[firstCard,secondCard]])).rows;
 const beforeRecipes=await recipeState();
 assert.equal((await req(recipeConfirm,{...request,previewDigest:'0'.repeat(64)})).status,409);
 assert.deepEqual(await recipeState(),beforeRecipes);
 await db.query("ALTER TABLE public.mvp_estimator_cards ADD CONSTRAINT synthetic_recipe_failure CHECK(card_key<> '"+secondCard+"' OR jsonb_array_length(materials)=0) NOT VALID");
 try{assert.ok((await req(recipeConfirm,request)).status>=400);assert.deepEqual(await recipeState(),beforeRecipes);}
 finally{await db.query('ALTER TABLE public.mvp_estimator_cards DROP CONSTRAINT synthetic_recipe_failure');}
 const rsaved=await req(recipeConfirm,request);assert.equal(rsaved.status,200,rsaved.body.error);assert.equal(rsaved.body.receipt.count,2);
 const afterRecipes=await recipeState();assert.equal(afterRecipes.length,2);
 for(const x of afterRecipes){assert.equal(x.revision,2);assert.equal(x.materials[0].materialId,mid);assert.equal(x.materials[0].quantity,x.card_key===firstCard?'2.000':'3.125');}
 assert.deepEqual((await req(recipePreview,{packet:recipes})).body,rsaved.body);assert.deepEqual((await req(recipeConfirm,request)).body,rsaved.body);assert.deepEqual(await recipeState(),afterRecipes);
 assert.equal((await req(recipeConfirm,{...request,selected:[0]})).status,409);
 const nextMat=await action('material_create',{name:'Synthetic heat recipe fitting second',baseUnit:'шт'});
 assert.equal(nextMat.status,200,nextMat.body.error);
 const append=mkRecipe([{cardKey:firstCard,materials:[{name:'Synthetic heat recipe fitting second',unit:'шт',quantity:'1.250'}]}]);
 const appendView=await req(recipePreview,{packet:append});assert.equal(appendView.status,200,appendView.body.error);assert.equal(appendView.body.counts.new,1);
 const appendSave=await req(recipeConfirm,{packet:append,selected:[0],previewDigest:appendView.body.previewDigest});assert.equal(appendSave.status,200,appendSave.body.error);
 const firstBefore=afterRecipes.find(x=>x.card_key===firstCard),firstAfter=(await recipeState()).find(x=>x.card_key===firstCard);
 assert.equal(firstAfter.revision,3);assert.equal(firstAfter.materials.length,2);assert.deepEqual(firstAfter.materials[0],firstBefore.materials[0]);assert.equal(firstAfter.materials[1].materialId,nextMat.body.materialId);assert.equal(firstAfter.materials[1].quantity,'1.250');
 const equal=mkRecipe([{cardKey:firstCard,materials:[mat]}]);assert.equal((await req(recipePreview,{packet:equal})).body.rows[0].status,'existing');
 const unlinked=await req('/api/action',{type:'estimator_card_save',payload:{requestKey:randomUUID(),displayName:'Synthetic heat alias unlinked',category:'HEATING',unit:'шт',supportsInstall:true,recipeMode:'OWNER_OVERRIDE',materials:[{name:'Synthetic alias',quantity:'2',unit:'шт'}]}});
 assert.equal(unlinked.status,200,unlinked.body.error);
 const aliasDup=mkRecipe([{cardKey:unlinked.body.cardKey,materials:[mat]}]);assert.equal((await req(recipePreview,{packet:aliasDup})).body.rows[0].status,'conflict');
 const changed=mkRecipe([{cardKey:firstCard,materials:[{...mat,quantity:'4'}]}]);
 assert.equal((await req(recipePreview,{packet:changed})).body.rows[0].status,'conflict');
 const noVariant=mkRecipe([{cardKey:'BAXI',materials:[mat]}]);assert.equal((await req(recipePreview,{packet:noVariant})).body.rows[0].status,'conflict');
 const mismatchRecipe=mkRecipe([{cardKey:firstCard,materials:[{...mat,unit:'м'}]}]);assert.equal((await req(recipePreview,{packet:mismatchRecipe})).body.rows[0].status,'conflict');
 console.log('CARD_RECIPE_REAL_HTTP_PG17_AUTH_PREVIEW_ATOMIC_APPEND_REPLAY_ROLLBACK_PASS');
 // Create several native cards in the same existing JSON importer, not a parallel writer.
 const bulkCard=(displayName,quantity)=>({displayName,category:'SANITARY',unit:'шт',supportsInstall:true,materials:[{...mat,quantity}]});
 const cardPacket={version:1,operation:'cards.create',rows:[bulkCard('Synthetic bulk card A','2'),bulkCard('Synthetic bulk card B','3')]};
 const allCards=async()=> (await db.query('SELECT * FROM public.mvp_estimator_cards ORDER BY card_key')).rows;
 const beforeBulkCards=await allCards();
 const cardReceipts=async()=> (await db.query('SELECT count(*)::int n FROM public.mvp_estimator_card_requests')).rows[0].n;
 const beforeBulkReceipts=await cardReceipts();
 assert.equal((await req(recipePreview,{packet:cardPacket},false)).status,401);
 assert.equal((await req(recipePreview,{packet:cardPacket},true,'https://example.invalid')).status,403);
 const cv=await req(recipePreview,{packet:cardPacket});assert.equal(cv.status,200,cv.body.error);assert.equal(cv.body.counts.new,2);
 assert.deepEqual(await allCards(),beforeBulkCards);assert.equal(await cardReceipts(),beforeBulkReceipts);
 const cr={packet:cardPacket,selected:[0,1],previewDigest:cv.body.previewDigest};
 assert.equal((await req(recipeConfirm,{...cr,previewDigest:'0'.repeat(64)})).status,409);
 await db.query("ALTER TABLE public.mvp_estimator_cards ADD CONSTRAINT synthetic_create_card_failure CHECK(display_name <> 'Synthetic bulk card B') NOT VALID");
 try{assert.ok((await req(recipeConfirm,cr)).status>=400);assert.deepEqual(await allCards(),beforeBulkCards);assert.equal(await cardReceipts(),beforeBulkReceipts);}
 finally{await db.query('ALTER TABLE public.mvp_estimator_cards DROP CONSTRAINT synthetic_create_card_failure');}
 const cs=await req(recipeConfirm,cr);assert.equal(cs.status,200,cs.body.error);assert.equal(cs.body.receipt.kind,'cards_bulk_v1');assert.equal(cs.body.receipt.count,2);
 const newKeys=cs.body.receipt.inserted.map(x=>x.entityId);assert.equal(new Set(newKeys).size,2);for(const key of newKeys)assert.match(key,/^USR:[0-9a-f-]{36}$/);
 const afterBulkCards=await allCards();
 assert.deepEqual(afterBulkCards.filter(x=>!newKeys.includes(x.card_key)),beforeBulkCards);assert.equal(await cardReceipts(),beforeBulkReceipts+2);
 for(const [i,key] of newKeys.entries()){const row=afterBulkCards.find(x=>x.card_key===key);assert.equal(row.materials[0].materialId,mid);assert.equal(row.materials[0].quantity,i?'3.000':'2.000');}
 assert.deepEqual((await req(recipePreview,{packet:cardPacket})).body,cs.body);assert.deepEqual((await req(recipeConfirm,cr)).body,cs.body);assert.deepEqual(await allCards(),afterBulkCards);
 assert.equal((await req(recipeConfirm,{...cr,selected:[0]})).status,409);
 const changedCardPacket={...cardPacket,rows:[bulkCard('Synthetic bulk card A','4')]};
 assert.equal((await req(recipePreview,{packet:changedCardPacket})).body.rows[0].status,'conflict');
 const importedCatalog=await req('/api/estimator/cards');assert.equal(importedCatalog.status,200);
 const calculator=await import('../public/estimate-material-pricing.mjs');
 const newCode=newKeys[0].toUpperCase();
 assert.ok(calculator.listPlumbingItems(importedCatalog.body.items).some(x=>x.cardKey===newCode));
 const bulkCalc=calculator.calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:newCode,quantity:2,install:true,installPrice:'1000'}],cardCatalog:importedCatalog.body.items,includeMaterials:true,applyFixedReferencePrices:false});
 assert.equal(bulkCalc.lines.find(x=>x.kind==='MATERIAL'&&x.unit==='шт').quantity,'4.000');
 console.log('CARD_CREATE_BULK_REAL_HTTP_PG17_PREVIEW_ATOMIC_REPLAY_CALCULATOR_PASS');

 // Actual PG catalog identity validation for the new draft-material projection.
 const {prepareCatalogMaterialAppend}=await import('../public/estimate-combined-projection.mjs');
 const {verifyCombinedNewLineTx,validateCombinedSnapshot}=await import('../estimate-combined-contract.mjs');
 const {webcrypto}=await import('node:crypto');
 const catalogRead=await req('/api/estimator/materials?limit=100&status=active');
 assert.equal(catalogRead.status,200);
 const addition=await prepareCatalogMaterialAppend({materialId:mid,quantity:'2.125',snapshot:catalogRead.body},webcrypto);
 const additionRow=addition.batch.inputSnapshot.rows[0],additionLine=addition.lines[0];
 validateCombinedSnapshot(addition.batch.inputSnapshot,addition.batch.snapshotSha256);
 class CatalogTestError extends Error{constructor(status,message){super(message);this.status=status;}}
 await db.query('BEGIN');
 try{
  assert.equal((await verifyCombinedNewLineTx(db,additionRow,additionLine,CatalogTestError,async()=>{throw Error('Unexpected service read');})).serviceId,null);
  await assert.rejects(()=>verifyCombinedNewLineTx(db,additionRow,{...additionLine,unit:'м'},CatalogTestError),e=>e.status===409);
  await assert.rejects(()=>verifyCombinedNewLineTx(db,additionRow,{...additionLine,description:'Different material'},CatalogTestError),e=>e.status===409);
  await db.query("UPDATE public.mvp_material_identities SET status='archived' WHERE material_id=$1",[mid]);
  await assert.rejects(()=>verifyCombinedNewLineTx(db,additionRow,additionLine,CatalogTestError),e=>e.status===409);
 }finally{await db.query('ROLLBACK');}
 console.log('ESTIMATE_CATALOG_ADDITION_REAL_PG_ID_UNIT_NAME_ARCHIVE_PASS');
 {
 // Full estimate HTTP persistence, using the same disposable catalog fixture.
 // Service schema is a structural fixture only (no service links or MS2 seed in this case).
 // Do not relax or invoke the protected real MS2 installation gate.
 const fixtureSql=name=>readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8');
 await db.query(fixtureSql('0012_services_masterprices_REFERENCE_TEST_ONLY.sql'));
 const serviceFixtureDDL=fixtureSql('ms2_services_catalog_CANDIDATE_TEST_ONLY.sql').split('DO $seed$');
 assert.equal(serviceFixtureDDL.length,2);
 await db.query(serviceFixtureDDL[0]);
 await db.query(fixtureSql('0016_crm05a_manual_estimate_drafts_TEST_ONLY.sql'));
 await db.query(fixtureSql('estimator_saved_estimate_service_link_CANDIDATE_TEST_ONLY.sql'));
 await db.query(fixtureSql('0036_estimator_pricebook_TEST_ONLY.sql'));
 const leadId=(await db.query("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Synthetic catalog estimate') RETURNING id",[randomUUID()])).rows[0].id;
 const draft=await req('/api/action',{type:'estimate_create',payload:{leadId,title:'Synthetic catalog estimate',requestKey:randomUUID()}});
 assert.equal(draft.status,200,draft.body.error);
 const estimateId=draft.body.item.id;
 const saveEstimate=(payload,auth=true)=>req('/api/estimates/save',{type:'estimate_save',payload},auth);
 const readEstimate=()=>req('/api/estimates?leadId='+leadId);
 const work={lineKey:randomUUID(),kind:'WORK',description:'Synthetic independent work',quantity:'1.000',unit:'шт',unitPriceAMD:'1000'};
 const initial={estimateId,revision:draft.body.item.revision,title:'Synthetic catalog estimate',notes:'',lines:[work],requestKey:randomUUID()};
 const baseEstimate=await saveEstimate(initial);assert.equal(baseEstimate.status,200,baseEstimate.body.error);
 const payload={...initial,revision:baseEstimate.body.item.revision,lines:[...baseEstimate.body.lines,{...additionLine,unitPriceAMD:'100'}],calculationBatches:[addition.batch],requestKey:randomUUID()};
 assert.equal((await saveEstimate(payload,false)).status,401);
 assert.equal((await saveEstimate(payload)).status,503);
 await db.query(fixtureSql('estimator_heating_v1_CANDIDATE_TEST_ONLY.sql'));
 assert.equal((await saveEstimate({...payload,lines:[payload.lines[0],{...payload.lines[1],unit:'м'}],requestKey:randomUUID()})).status,409);
 await db.query("UPDATE public.mvp_material_authority SET phase='BLOCKED' WHERE id=1");
 try{assert.equal((await saveEstimate({...payload,requestKey:randomUUID()})).status,503);}
 finally{await db.query("UPDATE public.mvp_material_authority SET phase='CLEAN' WHERE id=1");}
 assert.equal((await readEstimate()).body.estimate.revision,baseEstimate.body.item.revision);
 const catalogSaved=await saveEstimate(payload);assert.equal(catalogSaved.status,200,catalogSaved.body.error);
 assert.equal(catalogSaved.body.totals.knownTotalAMD,'1212.500');
 assert.equal((await saveEstimate(payload)).body.deduplicated,true);
 const catalogReopen=await readEstimate();assert.equal(catalogReopen.status,200,catalogReopen.body.error);
 assert.deepEqual(catalogReopen.body.calculationBatches,JSON.parse(JSON.stringify([addition.batch])));
 assert.equal(catalogReopen.body.lines[1].quantity,'2.125');
 assert.equal(catalogReopen.body.lines[1].lineKey,additionLine.lineKey);
 assert.equal(catalogReopen.body.calculationBatches[0].inputSnapshot.rows[0].materialId,mid);
 await assert.rejects(()=>prepareCatalogMaterialAppend({materialId:mid,snapshot:catalogRead.body,existingLines:catalogReopen.body.lines,usedBatches:catalogReopen.body.calculationBatches},webcrypto),/MATERIAL_ALREADY_PRESENT/);
 const change={...payload,revision:catalogSaved.body.item.revision,lines:catalogReopen.body.lines.map(l=>l.lineKey===additionLine.lineKey?{...l,quantity:'3.000',unitPriceAMD:'150'}:l),requestKey:randomUUID()};
 const catalogEdited=await saveEstimate(change);assert.equal(catalogEdited.status,200,catalogEdited.body.error);
 assert.equal(catalogEdited.body.totals.knownTotalAMD,'1450.000');
 assert.equal((await saveEstimate({...change,requestKey:randomUUID()})).status,409);
 const catalogRemoved=await saveEstimate({...change,revision:catalogEdited.body.item.revision,lines:[catalogEdited.body.lines[0]],calculationBatches:[],requestKey:randomUUID()});
 assert.equal(catalogRemoved.status,200,catalogRemoved.body.error);
 assert.equal(catalogRemoved.body.totals.knownTotalAMD,'1000.000');
 const history=(await db.query('SELECT snapshot FROM public.mvp_estimate_versions WHERE estimate_id=$1 AND revision=$2',[estimateId,catalogSaved.body.item.revision])).rows[0].snapshot;
 assert.deepEqual(history.calculationBatches,JSON.parse(JSON.stringify([addition.batch])));
 assert.equal(history.lines.find(l=>l.lineKey===additionLine.lineKey).quantity,'2.125');
 assert.equal(history.lines.find(l=>l.lineKey===additionLine.lineKey).unitPriceAMD,'100');
 assert.equal((await readEstimate()).body.lines.length,1);
 console.log('ESTIMATE_CATALOG_ADDITION_REAL_HTTP_PG_SAVE_REOPEN_EDIT_REMOVE_HISTORY_PASS');
 }

 // Exact public create-only heating packet; all writes stay in disposable PG17.
 {
 const heatingPacket=JSON.parse(readFileSync(new URL('../docs/product/heating-v1/materials-create-candidate.json',import.meta.url),'utf8'));
 assert.equal(heatingPacket.rows.length,22);
 const identityRows=async()=>(await db.query('SELECT * FROM public.mvp_material_identities ORDER BY material_id')).rows;
 const old=await identityRows();
 const pv=await req(pp,{packet:heatingPacket});assert.equal(pv.status,200,pv.body.error);
 assert.equal(pv.body.counts.new,22,JSON.stringify(pv.body.rows));
 assert.deepEqual(await identityRows(),old);
 const confirm={packet:heatingPacket,previewDigest:pv.body.previewDigest,selected:heatingPacket.rows.map((_,i)=>i)};
 const saved=await req(cp,confirm);assert.equal(saved.status,200,saved.body.error);assert.equal(saved.body.receipt.count,22);
 const rows=await identityRows(),byId=new Map(rows.map(x=>[x.material_id,x]));
 assert.equal(rows.length,old.length+22);
 for(const x of old)assert.deepEqual(byId.get(x.material_id),x);
 for(const x of heatingPacket.rows){const hits=rows.filter(y=>y.name===x.name&&y.base_unit===x.baseUnit&&y.status==='active');assert.equal(hits.length,1,x.name);}
 assert.deepEqual((await req(cp,confirm)).body,saved.body);
 assert.deepEqual(await identityRows(),rows);
 console.log('HEATING_EXACT_MATERIAL_PACKET_22_HTTP_PG_IMPORT_REPLAY_LEGACY_PARITY_PASS');
 }
 // Synthetic fixture only: authority must block even replay and preview.
 await db.query("UPDATE public.mvp_material_authority SET phase='BLOCKED' WHERE id=1");
 assert.equal((await req(pp,{packet:p})).status,409);assert.equal((await req(cp,confirm)).status,409);
 assert.equal((await req(rp,{packet})).status,409);
 assert.equal((await req(recipePreview,{packet:recipes})).status,409);
 assert.equal((await req(recipeConfirm,request)).status,409);
 assert.equal((await req(rc,{packet,previewDigest:pv.body.previewDigest})).status,409);
 console.log('BULK_MATERIALS_REAL_HTTP_PG17_ATOMIC_ALIAS_SPEC_REPLAY_DRIFT_ROLLBACK_AUTHORITY_PASS');

 console.log('MAT01_REAL_LOCAL_HTTP_AUTH_ORIGIN_CATALOG_PURCHASE_PROPOSAL_PASS');
}finally{if(server)server.kill();await db.end();}
