// Synthetic snapshot generated from frozen public recipe, not a legacy export.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {sourceRecipeRows,materialSnapshotDigest,prepareMaterialSnapshot,rehearseMaterialImport} from '../material-catalog-import.mjs';
const url=new URL(process.env.MAT01_IMPORT_TEST_DATABASE_URL||'');
if(url.hostname!=='127.0.0.1'||url.pathname!=='/vbos_material_ci'||url.protocol!=='postgresql:')throw Error('DISPOSABLE_ONLY');
const pool=new Pool({connectionString:url.toString(),ssl:false});
const ddl=readFileSync(new URL('../migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8');
const stamp='2099-01-01T00:00:00.000Z',common={createdAt:stamp,updatedAt:stamp,status:'active',clientRequestId:'SYNTHETIC'};
const key=(n,u)=>[n,u].map(x=>x.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()).join('|');
const recipes=sourceRecipeRows(),t={EstimatorMaterials:[],EstimatorMaterialAliases:[],EstimatorMaterialSpecs:[],EstimatorCardMaterialRefs:[],EstimatorSuppliers:[],EstimatorMaterialVariants:[],EstimatorMaterialPriceFacts:[],EstimatorCardMaterials:[],EstimatorBrands:[],EstimatorMaterialPriceHistory:[]};
const id=(p,n)=>p+'-2099-'+String(n).padStart(4,'0');
const byName=new Map();
for(const x of recipes){
 const k=key(x.name,x.unit);
 if(!byName.has(k)){
  const n=byName.size+1,materialId=id('MAT',n);
  byName.set(k,materialId);
  t.EstimatorMaterials.push({...common,materialId,materialKey:k,materialName:x.name,unit:x.unit,category:'OTHER',notes:'synthetic'});
  t.EstimatorMaterialAliases.push({...common,aliasId:id('MAL',n),materialId,aliasKey:k,aliasName:x.name,unit:x.unit,sourceType:'CANONICAL',sourceRef:'',notes:''});
  t.EstimatorMaterialSpecs.push({...common,materialSpecId:id('MSP',n),materialId,systemCode:'UNCLASSIFIED',classCode:'UNCLASSIFIED',subtypeCode:'',diameter:'',materialTypeCode:'UNCLASSIFIED',structureKey:'LEGACY|'+materialId,sourceType:'LEGACY_UNCLASSIFIED',notes:'',angleDeg:''});
 }
 const cardKey='SYS:'+x.cardKey;
 t.EstimatorCardMaterialRefs.push({...common,cardMaterialRefId:id('CMR',t.EstimatorCardMaterialRefs.length+1),refKey:'SOURCE|'+cardKey+'|'+k,cardKey,materialLineId:'',sourceMaterialKey:k,materialId:byName.get(k),sourceType:'SYSTEM_SOURCE',sourceRef:'synthetic'});
}
const snapshot={sourceSystem:'SYNTHETIC',asOf:stamp,tables:t,counters:{2099:'40'}};
const approval={snapshotSha256:materialSnapshotDigest(snapshot),reconciliationReceiptSha256:'a'.repeat(64),redirect:{from:byName.get(key('Тройник Ø110 45°','шт')),to:byName.get(key('Тройник Ø110-110-110 45°','шт')),evidenceSha256:'b'.repeat(64)}};
const approved=s=>({...approval,snapshotSha256:materialSnapshotDigest(s)});
const prepare=(s,a=approval)=>prepareMaterialSnapshot(s,a);
try{
 const db=(await pool.query("SELECT current_database() AS db,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n")).rows[0];
 assert.equal(db.db,'vbos_material_ci');assert.equal(db.n,0);
 const c=await pool.connect();try{await c.query("SET vbos.mat01_rehearsal='on'");await c.query(ddl);}finally{c.release();}
 assert.equal(prepare(snapshot).sourceRefs.length,84);
 assert.equal(t.EstimatorMaterials.length,29);
 const changed=structuredClone(snapshot);changed.tables.EstimatorMaterials[0].notes='changed';
 assert.throws(()=>prepare(changed),/SNAPSHOT_DRIFT/);
 const missing=structuredClone(snapshot);delete missing.tables.EstimatorMaterials[0].notes;
 assert.throws(()=>materialSnapshotDigest(missing),/FIELD_COVERAGE/);
 const unknown=structuredClone(snapshot);unknown.tables.EstimatorBrands.push({id:'unknown'});
 assert.throws(()=>materialSnapshotDigest(unknown),/NONEMPTY_UNSUPPORTED_TABLE/);
 const bad=structuredClone(snapshot);bad.tables.EstimatorCardMaterialRefs[0].materialId='MAT-2099-9999';
 assert.throws(()=>prepare(bad,approved(bad)),/REF_SOURCE_DRIFT/);
 const low=structuredClone(snapshot);low.counters['2099']='1';
 assert.throws(()=>prepare(low,approved(low)),/COUNTER_DRIFT/);
 // Inject a DB failure on the last stage; all preceding inserts must roll back.
 await pool.query("CREATE FUNCTION public.mat01_test_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_IMPORT_ABORT'; END $$");
 await pool.query("CREATE TRIGGER mat01_test_abort BEFORE INSERT ON public.mvp_material_imports FOR EACH ROW EXECUTE FUNCTION public.mat01_test_abort()");
 const importKey=randomUUID(),run=(s=snapshot,a=approval,k=importKey)=>rehearseMaterialImport({pool,snapshot:s,approval:a,importKey:k});
 await assert.rejects(run(),/SYNTHETIC_IMPORT_ABORT/);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_identities')).rows[0].n,0);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_source_refs')).rows[0].n,0);
 await pool.query('DROP TRIGGER mat01_test_abort ON public.mvp_material_imports; DROP FUNCTION public.mat01_test_abort()');
 const result=await run();assert.deepEqual(result.counts,{historical:29,canonical:28,refs:84});
 assert.equal((await run()).replayed,true);
 await assert.rejects(run(changed,approved(changed)),/REPLAY_CONFLICT/);
 await assert.rejects(run(snapshot,approval,randomUUID()),/TARGET_ALREADY_IMPORTED/);
 const a=(await pool.query('SELECT phase,snapshot_sha256 FROM public.mvp_material_authority')).rows[0];
 assert.equal(a.phase,'BLOCKED');assert.equal(a.snapshot_sha256,approval.snapshotSha256);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_identities WHERE is_canonical')).rows[0].n,28);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_aliases')).rows[0].n,29);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_specs')).rows[0].n,29);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_source_refs')).rows[0].n,84);
 await pool.query("UPDATE public.mvp_material_identities SET legacy_record=jsonb_set(legacy_record,'{notes}','\"tampered\"') WHERE material_id=$1",[t.EstimatorMaterials[0].materialId]);
 await assert.rejects(run(),/READBACK_SOURCE/);
 console.log('MAT01_PRIVATE_IMPORT_SYNTHETIC_29_28_29_29_84_FULL_FIELD_REPLAY_ROLLBACK_PASS');
}finally{await pool.end();}
