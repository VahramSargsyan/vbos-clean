// Disposable synthetic catalog mutation checks. No real material data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {materialCatalogAction} from '../material-catalog-actions.mjs';
import {commitMaterialPurchase} from '../material-catalog-purchase.mjs';
import {materialCatalogPage} from '../material-catalog-read.mjs';
const url=new URL(process.env.MAT01_TEST_DATABASE_URL||'');
if(url.protocol!=='postgresql:'||url.hostname!=='127.0.0.1'||url.pathname!=='/vbos_material_ci')throw Error('DISPOSABLE_ONLY');
const pool=new Pool({connectionString:url.toString(),ssl:false});
const ddl=readFileSync(new URL('../migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8');
const run=(type,payload,key=randomUUID(),allow=true)=>materialCatalogAction({pool,authorizeOwner:()=>allow,actorId:'synthetic-owner',requestKey:key,type,payload:{evidenceRef:'synthetic proof',...payload}});
const seed={name:'Synthetic fitting',baseUnit:'шт',systemCode:'TEST',productType:'FITTING'};
try{
 const db=(await pool.query("SELECT current_database() AS db,current_setting('server_version_num') AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n")).rows[0];
 assert.equal(db.db,'vbos_material_ci');assert.equal(db.n,0);assert.ok(Number(db.version)>=170000&&Number(db.version)<180000);
 const c=await pool.connect();
 try{await c.query("SET vbos.mat01_rehearsal='on'");await c.query(ddl);await c.query(ddl);}finally{c.release();}
 await assert.rejects(run('material_create',seed,randomUUID(),false),e=>e.status===403);
 await assert.rejects(run('material_create',seed),/MATERIAL_WRITER_BLOCKED/);
 // Synthetic activation only.
 await pool.query("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('a',64),fence_receipt_sha256=repeat('b',64) WHERE id=1");
 const year=(await pool.query("SELECT extract(year FROM now() AT TIME ZONE 'Asia/Yerevan')::int AS y")).rows[0].y;
 await pool.query('INSERT INTO public.mvp_material_sequences VALUES($1,100)',[year]);
 const key=randomUUID(),a=await run('material_create',seed,key);
 assert.equal(a.materialId,'MAT-'+year+'-0101');assert.equal(a.revision,1);
 assert.equal((await run('material_create',seed,key)).materialId,a.materialId);
 await assert.rejects(run('material_create',{...seed,name:'Changed'},key),/REQUEST_KEY_CONFLICT/);
 await assert.rejects(run('material_create',seed),/POTENTIAL_DUPLICATE_REVIEW_REQUIRED/);
 const b=await run('material_create',{...seed,distinctReason:'Synthetic separate fitting geometry'});
 assert.notEqual(a.materialId,b.materialId);
 const upd=await run('material_update',{materialId:a.materialId,revision:1,name:'Synthetic renamed',categoryCode:'TEST'});
 assert.equal(upd.revision,2);
 await assert.rejects(run('material_update',{materialId:a.materialId,revision:1,name:'stale'}),/STALE_MATERIAL_REVISION/);
 await assert.rejects(run('material_update',{materialId:a.materialId,revision:2,baseUnit:'м',name:'unit change'}),/IDENTITY_FIELDS_IMMUTABLE/);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM public.mvp_material_aliases WHERE material_id=$1 AND original_name=$2",[a.materialId,seed.name])).rows[0].n,1);
 const alias=await run('alias_add',{materialId:a.materialId,revision:2,name:'Փորձնական',languageCode:'hy'});
 assert.equal(alias.revision,3);
 const found=await materialCatalogPage({pool,params:new URLSearchParams({q:'ՓՈՐՁՆԱԿԱՆ'}),authorizeOwner:()=>true});
 assert.equal(found.items[0].material_id,a.materialId);
 const spec=await run('spec_add',{materialId:a.materialId,revision:3,attributes:[
  {key:'DIAMETER',type:'number',unit:'mm',ordinal:1,confidence:'confirmed',value:'20',evidenceRef:'synthetic'},
  {key:'DIAMETER',type:'number',unit:'mm',ordinal:2,confidence:'proposed',value:'25',evidenceRef:'synthetic'},
  {key:'PRESSURE',type:'number',unit:'bar',confidence:'unknown',value:null}
 ]});
 assert.equal(spec.revision,4);
 await assert.rejects(run('spec_add',{materialId:a.materialId,revision:4,attributes:[{key:'DIAMETER',type:'text',unit:'mm',confidence:'confirmed',value:'unknown',evidenceRef:'synthetic'}]}),/ATTRIBUTE_CONTRACT_CONFLICT/);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_specs WHERE material_id=$1',[a.materialId])).rows[0].n,1);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM public.mvp_material_attributes WHERE confidence='unknown' AND number_value IS NULL")).rows[0].n,1);
 const s1=await run('supplier_create',{name:'Synthetic supplier 1'}),s2=await run('supplier_create',{name:'Synthetic supplier 2'});
 const manufacturer=await run('manufacturer_create',{name:'Synthetic manufacturer'});
 const v=await run('variant_create',{materialId:a.materialId,name:'Synthetic variant',manufacturerId:manufacturer.manufacturerId});
 const o1=await run('offer_create',{variantId:v.variantId,supplierId:s1.supplierId,sku:'SKU-1',originalName:'Synthetic vendor label'});
 const o2=await run('offer_create',{variantId:v.variantId,supplierId:s2.supplierId,sku:'SKU-1',originalName:'Other vendor label'});
 assert.notEqual(o1.offerId,o2.offerId);
 await assert.rejects(run('offer_create',{variantId:v.variantId,supplierId:s1.supplierId,sku:'SKU-1',originalName:'duplicate'}),/MATERIAL_CONSTRAINT_CONFLICT/);
 const pack=await run('pack_add',{offerId:o1.offerId,expectedRevision:0,purchaseUnit:'pack',factor:'3',effectiveFrom:'2098-01-01'});
 assert.equal(pack.packRevision,1);
 await assert.rejects(run('pack_add',{offerId:o1.offerId,expectedRevision:0,purchaseUnit:'pack',factor:'4',effectiveFrom:'2098-01-02'}),/STALE_PACK_REVISION/);
 const draft=await run('proposal_draft',{proposalType:'ALIAS',payload:{materialId:a.materialId,revision:4,name:'Draft name',languageCode:'en'}});
 assert.equal((await pool.query('SELECT revision FROM public.mvp_material_identities WHERE material_id=$1',[a.materialId])).rows[0].revision,4);
 await assert.rejects(run('proposal_apply',{proposalId:draft.proposalId,proposalDigest:draft.proposalDigest,confirmed:false}),/EXPLICIT_PROPOSAL_CONFIRMATION_REQUIRED/);
 const applied=await run('proposal_apply',{proposalId:draft.proposalId,proposalDigest:draft.proposalDigest,confirmed:true});
 assert.equal(applied.proposalStatus,'APPLIED');
 assert.equal((await pool.query('SELECT revision FROM public.mvp_material_identities WHERE material_id=$1',[a.materialId])).rows[0].revision,5);
 const stale=await run('proposal_draft',{proposalType:'ALIAS',payload:{materialId:a.materialId,revision:5,name:'Stale name'}});
 await run('alias_add',{materialId:a.materialId,revision:5,name:'New name'});
 await assert.rejects(run('proposal_apply',{proposalId:stale.proposalId,proposalDigest:stale.proposalDigest,confirmed:true}),/STALE_MATERIAL_REVISION/);
 assert.equal((await pool.query('SELECT status FROM public.mvp_material_proposals WHERE proposal_id=$1',[stale.proposalId])).rows[0].status,'DRAFT');
 const rejected=await run('proposal_reject',{proposalId:stale.proposalId,proposalDigest:stale.proposalDigest,confirmed:true});
 assert.equal(rejected.proposalStatus,'REJECTED');
 const recipe=await run('proposal_draft',{proposalType:'RECIPE_NORM',materialId:a.materialId,cardKey:'WC',baseRevision:0,payload:{description:'Synthetic proposal',proposedQuantity:'2'}});
 await assert.rejects(run('proposal_apply',{proposalId:recipe.proposalId,proposalDigest:recipe.proposalDigest,confirmed:true}),/WORK_EVIDENCE_REQUIRED/);
 const raw={supplierId:s1.supplierId,date:'2099-01-01',number:'SYNTHETIC',currency:'AMD',total:'12',evidenceSha256:'a'.repeat(64),lines:[{position:1,originalName:'Synthetic',purchaseUnit:'pack',quantity:'2',unitPrice:'6',discount:'0',taxTreatment:'NONE',tax:'0',lineTotal:'12',materialId:a.materialId,offerId:o1.offerId,packRevision:1}]};
 await assert.rejects(commitMaterialPurchase({pool,authorizeOwner:()=>true,actorId:'synthetic-owner',requestKey:key,raw}),/REQUEST_KEY_CONFLICT/);
 const purchase=await commitMaterialPurchase({pool,authorizeOwner:()=>true,actorId:'synthetic-owner',requestKey:randomUUID(),raw});
 assert.equal(purchase.saved,true);
 assert.equal((await pool.query("SELECT normalized_quantity::text AS q FROM public.mvp_material_purchase_lines WHERE purchase_id=$1",[purchase.purchaseId])).rows[0].q,'6');
 const duplicate=await run('proposal_draft',{proposalType:'DUPLICATE',materialId:b.materialId,baseRevision:1,payload:{otherMaterialId:a.materialId,targetRevision:6,reason:'Synthetic same fitting confirmed'}});
 const duplicateResult=await run('proposal_apply',{proposalId:duplicate.proposalId,proposalDigest:duplicate.proposalDigest,confirmed:true});
 assert.equal(duplicateResult.proposalStatus,'APPLIED');
 assert.equal((await pool.query('SELECT redirect_to FROM public.mvp_material_identities WHERE material_id=$1',[b.materialId])).rows[0].redirect_to,a.materialId);
 const other=await run('material_create',{name:'Another synthetic fitting',baseUnit:'шт'});
 const unsafe=await run('proposal_draft',{proposalType:'DUPLICATE',materialId:a.materialId,baseRevision:6,payload:{otherMaterialId:other.materialId,targetRevision:1,reason:'Has dependencies'}});
 await assert.rejects(run('proposal_apply',{proposalId:unsafe.proposalId,proposalDigest:unsafe.proposalDigest,confirmed:true}),/DUPLICATE_DEPENDENCIES_REQUIRE_REVIEW/);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM public.mvp_material_catalog_events WHERE action='material_update'")).rows[0].n,1);
 await assert.rejects(pool.query("DELETE FROM public.mvp_material_catalog_events WHERE request_key=$1",[key]),/MAT01_IMMUTABLE_PURCHASE/);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public' AND (tablename LIKE '%finance%' OR tablename LIKE '%stock%' OR tablename LIKE '%warehouse%')")).rows[0].n,0);
 console.log('MAT01_NATIVE_CATALOG_SEQUENCE_REVISION_ALIAS_SPEC_SUPPLIER_PACK_PROPOSAL_SHARED_LEDGER_PASS');
}finally{await pool.end();}
