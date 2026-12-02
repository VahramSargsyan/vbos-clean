// MAT-01 disposable PostgreSQL 17. No external target; only synthetic data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {commitMaterialPurchase,normalizePurchase} from '../material-catalog-purchase.mjs';
import {materialCatalogPage,materialCatalogDetail} from '../material-catalog-read.mjs';
const url=new URL(process.env.MAT01_TEST_DATABASE_URL||'');
if(url.protocol!=='postgresql:'||url.hostname!=='127.0.0.1'||url.pathname!=='/vbos_material_ci')throw Error('MAT01_DISPOSABLE_ONLY');
const pool=new Pool({connectionString:url.toString(),ssl:false});
const a='MAT-2099-0001',b='MAT-2099-0002',c='MAT-2099-0003';
const ddl=readFileSync(new URL('../migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8');
const raw={supplierId:'S1',date:'2099-01-01',number:'R1',currency:'AMD',total:'12',evidenceSha256:'a'.repeat(64),lines:[{position:1,originalName:'Synthetic',purchaseUnit:'pack',quantity:'2',unitPrice:'7',discount:'2',taxTreatment:'NONE',tax:'0',lineTotal:'12',materialId:b,offerId:'O1',packRevision:1}]};
const act=(data=raw,key=randomUUID(),allow=true)=>commitMaterialPurchase({pool,authorizeOwner:()=>allow,actorId:'synthetic-owner',requestKey:key,raw:data});
try{
 const db=(await pool.query("SELECT current_database() AS db,current_setting('server_version_num') AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n")).rows[0];
 assert.equal(db.db,'vbos_material_ci');assert.equal(db.n,0);assert.ok(Number(db.version)>=170000&&Number(db.version)<180000);
 const client=await pool.connect();
 try{
  await assert.rejects(client.query(ddl),/MAT01_DISPOSABLE_PG17_ONLY/);await client.query('ROLLBACK');
  await client.query("SET vbos.mat01_rehearsal='on'");
  await client.query(ddl);await client.query(ddl);
 }finally{client.release();}
 console.log('MAT01_DDL_DISPOSABLE_GUARD_AND_REPLAY_PASS');
 await pool.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,status,origin) VALUES($1,'Sample','шт','active','SYNTHETIC'),($2,'Other','м','active','SYNTHETIC')",[a,c]);
 await pool.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,status,redirect_to,origin) VALUES($1,'Old','шт','redirect',$2,'SYNTHETIC')",[b,a]);
 await assert.rejects(pool.query("UPDATE public.mvp_material_identities SET redirect_to=$1,status='redirect' WHERE material_id=$2",[b,a]),e=>e.code==='23503');
 await assert.rejects(pool.query("UPDATE public.mvp_material_identities SET redirect_to=$1 WHERE material_id=$2",[c,b]),e=>e.code==='23503');
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_identities')).rows[0].n,3);
 await pool.query("INSERT INTO public.mvp_material_aliases(alias_id,material_id,original_name,lookup_key,origin) VALUES('A1',$1,'ՏԵՍՏ','տեստ','SYNTHETIC'),('A2',$2,'ՏԵՍՏ','տեստ','SYNTHETIC')",[a,c]);
 await pool.query("INSERT INTO public.mvp_material_source_refs(ref_id,material_id,base_unit,original_card_key,card_key,source_line_id,original_name,section,quantity,recipe_blob) VALUES('REF1',$1,'шт','SYS:WC','WC','L1','Old','Water',1,repeat('a',40))",[b]);
 await pool.query("INSERT INTO public.mvp_material_suppliers VALUES('S1','Sample Supplier','SYNTHETIC',NULL),('S2','Other Supplier','SYNTHETIC',NULL)");
 await pool.query("INSERT INTO public.mvp_material_variants(variant_id,material_id,base_unit,name,origin) VALUES('V1',$1,'шт','Sample','SYNTHETIC')",[a]);
 await pool.query("INSERT INTO public.mvp_material_offers(offer_id,supplier_id,variant_id,material_id,base_unit,supplier_sku,original_name) VALUES('O1','S1','V1',$1,'шт','SKU1','Sample'),('O2','S2','V1',$1,'шт','SKU1','Sample')",[a]);
 await pool.query("INSERT INTO public.mvp_material_pack_versions VALUES('O1',1,'pack',3,'synthetic evidence','2098-01-01')");
 await assert.rejects(act(raw,randomUUID(),false),e=>e.status===403);
 await assert.rejects(act(),/MATERIAL_WRITER_BLOCKED/);
 await assert.rejects(pool.query("INSERT INTO public.mvp_material_purchases(purchase_id,supplier_id,document_date,currency,total,line_count,evidence_sha256,content_sha256,actor_id) VALUES($1,'S1','2099-01-01','AMD',1,1,repeat('d',64),repeat('e',64),'test')",[randomUUID()]),/MAT01_WRITER_BLOCKED/);
 // Synthetic activation in this disposable database only; NOT a live cutover receipt.
 await pool.query("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('a',64),fence_receipt_sha256=repeat('b',64) WHERE id=1");
 const request=randomUUID(),first=await act(raw,request);
 assert.equal(first.deduplicated,false);
 assert.equal((await act(raw,request)).purchaseId,first.purchaseId);
 assert.equal((await act({...raw,evidenceSha256:'b'.repeat(64)})).purchaseId,first.purchaseId);
 await assert.rejects(act({...raw,number:'OTHER'},request),/REQUEST_KEY_CONFLICT/);
 await assert.rejects(act({...raw,number:'R2',evidenceSha256:'a'.repeat(64)}),/DUPLICATE_REVIEW_REQUIRED/);
 const next={...raw,number:'R2',evidenceSha256:'c'.repeat(64)};
 const race=await Promise.all([act(next),act(next)]);
 assert.equal(race[0].purchaseId,race[1].purchaseId);
 assert.notEqual(first.purchaseId,race[0].purchaseId);
 assert.equal(race.filter(x=>!x.deduplicated).length,1);
 const conflict={...raw,number:'R3',evidenceSha256:'d'.repeat(64),lines:[{...raw.lines[0],offerId:'O2'}]};
 await assert.rejects(act(conflict),/PACK_MAPPING_REVIEW_REQUIRED/);
 const unnumbered={...raw,number:null,evidenceSha256:'e'.repeat(64)};
 await act(unnumbered);
 await assert.rejects(act({...unnumbered,evidenceSha256:'f'.repeat(64)}),/DUPLICATE_REVIEW_REQUIRED/);
 assert.throws(()=>normalizePurchase({...raw,total:'13'}),/DOCUMENT_TOTAL_REVIEW_REQUIRED/);
 assert.throws(()=>normalizePurchase({...raw,lines:[{...raw.lines[0],unitPrice:'8'}]}),/LINE_TOTAL_REVIEW_REQUIRED/);
 assert.throws(()=>normalizePurchase({...raw,lines:[{...raw.lines[0],quantity:2}]}),/INVALID_DECIMAL/);
 const price=(await pool.query('SELECT price_numerator::text AS n,price_denominator::text AS d,matched_material_id,canonical_material_id FROM public.mvp_material_price_history WHERE purchase_id=$1',[first.purchaseId])).rows[0];
 assert.deepEqual(price,{n:'12',d:'6',matched_material_id:b,canonical_material_id:a});
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_purchases')).rows[0].n,3);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_purchase_lines')).rows[0].n,3);
 await assert.rejects(pool.query('UPDATE public.mvp_material_purchases SET total=0 WHERE purchase_id=$1',[first.purchaseId]),/MAT01_IMMUTABLE_PURCHASE/);
 await assert.rejects(pool.query('DELETE FROM public.mvp_material_purchase_lines WHERE purchase_id=$1',[first.purchaseId]),/MAT01_IMMUTABLE_PURCHASE/);
 const isolated=await pool.connect();
 try{
  await isolated.query('BEGIN');
  await isolated.query("INSERT INTO public.mvp_material_purchases(purchase_id,supplier_id,document_date,currency,total,line_count,evidence_sha256,content_sha256,actor_id) VALUES($1,'S1','2099-01-03','AMD',1,1,repeat('d',64),repeat('d',64),'test')",[randomUUID()]);
  await assert.rejects(isolated.query('COMMIT'),/MAT01_PURCHASE_UNBALANCED/);
 }finally{await isolated.query('ROLLBACK');isolated.release();}
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_purchases')).rows[0].n,3);
 console.log('MAT01_REDIRECT_AUTHORITY_PACK_PURCHASE_REPLAY_RACE_ROLLBACK_PRICE_HISTORY_PASS');
 const page=p=>materialCatalogPage({pool,params:new URLSearchParams(p),authorizeOwner:()=>true});
 const detail=p=>materialCatalogDetail({pool,params:new URLSearchParams(p),authorizeOwner:()=>true});
 assert.equal((await page({q:'ՏԵՍՏ'})).items.length,2);
 assert.equal((await page({q:'SKU1'})).items[0].material_id,a);
 assert.equal((await page({q:b})).items[0].material_id,a);
 const firstPage=await page({limit:'1'});
 assert.equal(firstPage.items.length,1);assert.ok(firstPage.nextCursor);
 assert.equal((await page({limit:'1',cursor:firstPage.nextCursor})).items[0].material_id,c);
 const historic=await detail({materialId:b,section:'references'});
 assert.equal(historic.material.material_id,a);assert.equal(historic.items[0].material_id,b);
 const pricePage=await detail({materialId:a,section:'prices',limit:'1'});
 assert.equal(pricePage.items.length,1);assert.ok(pricePage.nextCursor);
 assert.notEqual((await detail({materialId:a,section:'prices',limit:'1',cursor:pricePage.nextCursor})).items[0].purchase_id,pricePage.items[0].purchase_id);
 await assert.rejects(materialCatalogPage({pool,params:new URLSearchParams(),authorizeOwner:()=>false}),e=>e.status===403);
 console.log('MAT01_CATALOG_SEARCH_PAGING_HISTORICAL_DETAIL_PASS');
}finally{await pool.end();}
