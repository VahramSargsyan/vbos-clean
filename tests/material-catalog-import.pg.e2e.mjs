// Synthetic snapshot generated from frozen public recipe, not a legacy export.
import assert from 'node:assert/strict';
import {randomUUID,generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {sourceRecipeRows,materialSnapshotDigest,prepareMaterialSnapshot,rehearseMaterialImport,compareMaterialSnapshots,materialEnrichmentDigest,qualifyPrivateMaterialImport,executePrivateMaterialImport} from '../material-catalog-import.mjs';
import {privatePacketDigest,exactPrivateSource,syntheticTarget,protectedState,materialLaneCount} from '../material-catalog-private-guard.mjs';
import {materialCatalogAction} from '../material-catalog-actions.mjs';
import {estimatorCardsRead,estimatorCardAction} from '../estimator-cards.mjs';
import {calculatePlumbingEstimateBatch} from '../public/estimate-plumbing.mjs';
class ApiError extends Error{constructor(status,message){super(message);this.status=status;}}
const url=new URL(process.env.MAT01_IMPORT_TEST_DATABASE_URL||'');
if(url.hostname!=='127.0.0.1'||url.pathname!=='/vbos_material_ci'||url.protocol!=='postgresql:')throw Error('DISPOSABLE_ONLY');
const pool=new Pool({connectionString:url.toString(),ssl:false});
const ddl=readFileSync(new URL('../migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8');
const stamp='2099-01-01T00:00:00.000Z',common={createdAt:stamp,updatedAt:stamp,status:'active',clientRequestId:'SYNTHETIC'};
const key=(n,u)=>[n,u].map(x=>x.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()).join('|');
const recipes=sourceRecipeRows(),t={EstimatorMaterials:[],EstimatorMaterialAliases:[],EstimatorMaterialSpecs:[],EstimatorCardMaterialRefs:[],EstimatorSuppliers:[],EstimatorMaterialVariants:[],EstimatorMaterialPriceFacts:[],EstimatorCardMaterials:[],EstimatorBrands:[],EstimatorMaterialPriceHistory:null};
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
const enrichment=[{materialId:t.EstimatorMaterials[0].materialId,evidenceSha256:'c'.repeat(64),classification:{manufacturingMaterial:{value:'SYNTHETIC',confidence:'confirmed',evidenceSha256:'c'.repeat(64)}},attributes:[{key:'DIAMETER',type:'number',unit:'mm',confidence:'confirmed',value:'20',evidenceSha256:'c'.repeat(64)},{key:'MATERIAL',type:'text',unit:'',confidence:'proposed',value:'SYNTHETIC',evidenceSha256:'d'.repeat(64)},{key:'THREAD',type:'text',unit:'',confidence:'unknown',value:null}],aliases:[{name:'Փորձ',languageCode:'hy',evidenceSha256:'c'.repeat(64)}]}];
const approval={enrichment,enrichmentSha256:materialEnrichmentDigest(enrichment),snapshotSha256:materialSnapshotDigest(snapshot),reconciliationReceiptSha256:'a'.repeat(64),redirect:{from:byName.get(key('Тройник Ø110 45°','шт')),to:byName.get(key('Тройник Ø110-110-110 45°','шт')),evidenceSha256:'b'.repeat(64)}};
const approved=s=>({...approval,snapshotSha256:materialSnapshotDigest(s)});
const prepare=(s,a=approval)=>prepareMaterialSnapshot(s,a);
// Same guarded transaction as the private candidate, with a generated
// signing key and an isolated loopback DB. No legacy/private payload.
async function qualifyGuarded(){
 await assert.rejects(executePrivateMaterialImport(),/RELEASE_DISABLED/);
 await pool.query('CREATE DATABASE vbos_material_private_ci');
 const privateUrl=new URL(url);privateUrl.pathname='/vbos_material_private_ci';
 const privatePool=new Pool({connectionString:privateUrl.toString(),ssl:false,max:1});
 const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),publicKeyPem=publicKey.export({type:'spki',format:'pem'});
 const sourceCommit=exactPrivateSource();
 const packet={snapshot,approval,importKey:randomUUID()};
 const fingerprint=async()=>{
  const c=await privatePool.connect();try{
   await c.query('BEGIN READ ONLY');
   await c.query("SET LOCAL TimeZone='UTC'; SET LOCAL search_path=public,pg_catalog; SET LOCAL row_security=off");
   return await protectedState(c);
  }finally{await c.query('ROLLBACK');c.release();}
 };
 const permitFor=async(p=packet)=>({version:1,mode:'SYNTHETIC_QUALIFICATION',sourceCommit,packetSha256:privatePacketDigest(p),target:syntheticTarget,protectedSha256:await fingerprint(),recoveryReceiptSha256:'a'.repeat(64),fenceReceiptSha256:'b'.repeat(64),expiresAt:new Date(Date.now()+600000).toISOString(),maintenanceApproved:true});
 const signed=p=>sign(null,Buffer.from(stable(p)),privateKey).toString('base64');
 const run=(p,ticket,extra={})=>qualifyPrivateMaterialImport({packet:p,permit:ticket,signature:signed(ticket),publicKeyPem,connectionString:privateUrl.toString(),...extra});
 const count=async()=>{const c=await privatePool.connect();try{return await materialLaneCount(c);}finally{c.release();}};
 try{
  await privatePool.query("CREATE TABLE public.mvp_masters_services_authority(id int PRIMARY KEY,phase text,master_snapshot_hash text,dependency_receipt_hash text); INSERT INTO public.mvp_masters_services_authority VALUES(1,'CLEAN','synthetic-ms6','synthetic-dependency'); CREATE TABLE public.mat01_protected_finance(id int PRIMARY KEY,amount numeric); INSERT INTO public.mat01_protected_finance VALUES(1,100); CREATE SEQUENCE public.mat01_protected_sequence START 9; SELECT nextval('public.mat01_protected_sequence')");
  const initial=await permitFor();
  await assert.rejects(run(packet,{...initial,sourceCommit:'0'.repeat(40)}),/PRIVATE_SOURCE/);
  await assert.rejects(run(packet,{...initial,target:{...syntheticTarget,database:'vbos_mvp_clean'}}),/PRIVATE_TARGET/);
  await assert.rejects(run(packet,{...initial,expiresAt:'2000-01-01T00:00:00.000Z'}),/PRIVATE_EXPIRY/);
  await assert.rejects(run(packet,{...initial,maintenanceApproved:false}),/PRIVATE_RECEIPTS/);
  await assert.rejects(run(packet,{...initial,packetSha256:'0'.repeat(64)}),/PRIVATE_PACKET_DIGEST/);
  await assert.rejects(run(packet,initial,{signature:'A'.repeat(86)+'=='}),/PRIVATE_SIGNATURE/);
  await assert.rejects(run(packet,initial,{connectionString:url.toString()}),/PRIVATE_CONNECTION_TARGET/);
  const fakeLegacy={...packet,snapshot:{...snapshot,sourceSystem:'LEGACY_GOOGLE'}};
  await assert.rejects(run(fakeLegacy,await permitFor(fakeLegacy)),/PRIVATE_SOURCE_KIND/);
  await assert.rejects(run(packet,{...initial,protectedSha256:'0'.repeat(64)}),/IMPORT_PROTECTED_DRIFT/);
  assert.equal(await count(),0);
  // An intentionally injected late INSERT failure after DDL must roll back
  // the entire material schema, not just the data.
  await privatePool.query("CREATE FUNCTION public.mat01_private_abort_row() RETURNS trigger LANGUAGE plpgsql AS $mat01$ BEGIN RAISE EXCEPTION 'SYNTHETIC_ATOMIC_ABORT'; END $mat01$");
  await privatePool.query("CREATE FUNCTION public.mat01_private_inject() RETURNS event_trigger LANGUAGE plpgsql AS $mat01$ BEGIN EXECUTE 'CREATE TRIGGER mat01_test_abort BEFORE INSERT ON public.mvp_material_imports FOR EACH ROW EXECUTE FUNCTION public.mat01_private_abort_row()'; END $mat01$");
  await privatePool.query("CREATE EVENT TRIGGER mat01_private_inject ON ddl_command_end WHEN TAG IN ('CREATE VIEW') EXECUTE FUNCTION public.mat01_private_inject()");
  const injected=await permitFor();
  await assert.rejects(run(packet,injected),/SYNTHETIC_ATOMIC_ABORT/);
  assert.equal(await count(),0);assert.equal(await fingerprint(),injected.protectedSha256);
  await privatePool.query('DROP EVENT TRIGGER mat01_private_inject; DROP FUNCTION public.mat01_private_inject(); DROP FUNCTION public.mat01_private_abort_row()');
  const approved=await permitFor();
  const result=await run(packet,approved);assert.equal(result.imported,true);assert.equal(result.protectedParity,true);assert.equal(result.authority,'BLOCKED');assert.deepEqual(result.counts,{historical:29,canonical:28,refs:84});
  assert.equal(await fingerprint(),approved.protectedSha256);
  assert.equal((await run(packet,approved)).replayed,true);
  const next={...packet,importKey:randomUUID()};await assert.rejects(run(next,await permitFor(next)),/PRIVATE_TARGET_OCCUPIED/);
  const drift=structuredClone(packet);drift.snapshot.tables.EstimatorMaterials[0].notes='different';drift.approval.snapshotSha256=materialSnapshotDigest(drift.snapshot);
  await assert.rejects(run(drift,await permitFor(drift)),/REPLAY_CONFLICT/);
  assert.equal((await privatePool.query('SELECT count(*)::int AS n FROM public.mvp_material_identities')).rows[0].n,29);
  assert.equal((await privatePool.query('SELECT count(*)::int AS n FROM public.mvp_material_source_refs')).rows[0].n,84);
  assert.equal((await privatePool.query('SELECT phase FROM public.mvp_material_authority')).rows[0].phase,'BLOCKED');
  await privatePool.query('ALTER TABLE public.mvp_material_identities ADD COLUMN synthetic_drift text');
  await assert.rejects(run(packet,approved),/PRIVATE_REPLAY_PROOF/);
  assert.equal(await fingerprint(),approved.protectedSha256);
  console.log('MAT01_PRIVATE_GUARDED_ATOMIC_DDL_IMPORT_PROTECTED_PARITY_REPLAY_NEGATIVES_PASS');
 }finally{await privatePool.end();}
}
try{
 await qualifyGuarded();
 const db=(await pool.query("SELECT current_database() AS db,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n")).rows[0];
 assert.equal(db.db,'vbos_material_ci');assert.equal(db.n,0);
 const c=await pool.connect();try{await c.query("SET vbos.mat01_rehearsal='on'");await c.query(ddl);}finally{c.release();}
 assert.equal(prepare(snapshot).sourceRefs.length,84);
 assert.equal(t.EstimatorMaterials.length,29);
 const changed=structuredClone(snapshot);changed.tables.EstimatorMaterials[0].notes='changed';
 assert.throws(()=>prepare(changed),/SNAPSHOT_DRIFT/);
 assert.equal(compareMaterialSnapshots(snapshot,structuredClone(snapshot)).equal,true);
 const present=structuredClone(snapshot);present.tables.EstimatorMaterialPriceHistory=[];
 assert.notEqual(materialSnapshotDigest(present),materialSnapshotDigest(snapshot));
 assert.deepEqual(compareMaterialSnapshots(snapshot,present).differences,[{table:'EstimatorMaterialPriceHistory',id:null,field:'__PRESENCE__'}]);
 assert.equal(prepare(snapshot).manifest.EstimatorMaterialPriceHistory.presence,'ABSENT');
 const unobserved=structuredClone(snapshot);delete unobserved.tables.EstimatorMaterialPriceHistory;
 assert.throws(()=>materialSnapshotDigest(unobserved),/TABLE_COVERAGE/);
 const nonempty=structuredClone(snapshot);nonempty.tables.EstimatorMaterialPriceHistory=[{x:'unexpected'}];
 assert.throws(()=>materialSnapshotDigest(nonempty),/NONEMPTY_UNSUPPORTED_TABLE/);
 const compared=compareMaterialSnapshots(snapshot,changed);assert.equal(compared.equal,false);assert.deepEqual(compared.differences,[{table:'EstimatorMaterials',id:t.EstimatorMaterials[0].materialId,field:'notes'}]);
 const badEnrichment=structuredClone(approval);badEnrichment.enrichment[0].classification.manufacturingMaterial.confidence='proposed';badEnrichment.enrichmentSha256=materialEnrichmentDigest(badEnrichment.enrichment);assert.throws(()=>prepare(snapshot,badEnrichment),/UNCONFIRMED_CLASSIFICATION/);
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
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_aliases WHERE legacy_record IS NOT NULL')).rows[0].n,29);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_specs')).rows[0].n,29);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_source_refs')).rows[0].n,84);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM public.mvp_material_aliases WHERE origin='OWNER_IMPORT'")).rows[0].n,1);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM public.mvp_material_attributes")).rows[0].n,3);
 assert.equal((await pool.query("SELECT manufacturing_material FROM public.mvp_material_identities WHERE material_id=$1",[enrichment[0].materialId])).rows[0].manufacturing_material,'SYNTHETIC');
 console.log('MAT01_PRIVATE_FIELD_COMPARE_OWNER_CONFIDENCE_ENRICHMENT_PASS');
 await pool.query("UPDATE public.mvp_material_identities SET legacy_record=jsonb_set(legacy_record,'{notes}','\"tampered\"') WHERE material_id=$1",[t.EstimatorMaterials[0].materialId]);
 await assert.rejects(run(),/READBACK_SOURCE/);
 await pool.query('UPDATE public.mvp_material_identities SET legacy_record=$2 WHERE material_id=$1',[t.EstimatorMaterials[0].materialId,JSON.stringify(t.EstimatorMaterials[0])]);
 assert.equal((await run()).replayed,true);
 console.log('MAT01_PRIVATE_IMPORT_SYNTHETIC_29_28_29_29_84_FULL_FIELD_REPLAY_ROLLBACK_PASS');
 await pool.query(readFileSync(new URL('../migrations/0035_estimator_card_editor_TEST_ONLY.sql',import.meta.url),'utf8'));
 const cards=()=>estimatorCardsRead({pool,AppError:ApiError});
 const initial=await cards();
 assert.equal(initial.items.filter(x=>x.recipeMode==='SOURCE').flatMap(x=>x.materials).filter(x=>x.materialId&&x.sourceLineId).length,84);
 const initialCard=initial.items.find(x=>x.cardKey==='WC');
 assert.equal(initialCard.materials.length,9);
 const line=initialCard.materials[0];
 const calc=(items,key)=>calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:key,quantity:1,install:true,water:false,sewer:false}],cardCatalog:items,includeMaterials:true});
 for(const key of new Set(recipes.map(r=>r.cardKey))){
  const a=calc(initial.items,key),b=calc([],key);
  assert.deepEqual(a.groups[0].lines,b.groups[0].lines);
 }
 const historical=JSON.stringify(calc(initial.items,'WC'));
 // Seed an isolated saved-snapshot sentinel: catalog and recipe operations must not touch it.
 await pool.query("CREATE TABLE public.mat01_test_saved_estimate(id int PRIMARY KEY,snapshot jsonb); INSERT INTO public.mat01_test_saved_estimate VALUES(1,'{}')");
 await pool.query('UPDATE public.mat01_test_saved_estimate SET snapshot=$1 WHERE id=1',[historical]);
 const action=(type,payload,requestKey=randomUUID())=>materialCatalogAction({pool,authorizeOwner:()=>true,actorId:'synthetic-owner',requestKey,type,payload:{evidenceRef:'synthetic evidence',...payload}});
 const draftPayload={proposalType:'RECIPE_NORM',materialId:line.canonicalMaterialId,cardKey:'WC',baseRevision:0,payload:{description:'Synthetic measured use',workEvidenceRef:'synthetic work record',proposedQuantity:'2',sourceLineId:line.sourceLineId}};
 await assert.rejects(action('proposal_draft',draftPayload),/MATERIAL_WRITER_BLOCKED/);
 await pool.query("UPDATE public.mvp_material_authority SET phase='CLEAN',fence_receipt_sha256=repeat('b',64) WHERE id=1");
 const draft=await action('proposal_draft',draftPayload);
 const applyPayload={proposalId:draft.proposalId,proposalDigest:draft.proposalDigest,confirmed:true};
 assert.equal((await cards()).items.find(x=>x.cardKey==='WC').revision,0);
 await pool.query("CREATE FUNCTION public.mat01_test_recipe_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_RECIPE_ABORT'; END $$");
 await pool.query("CREATE TRIGGER mat01_test_recipe_abort BEFORE INSERT ON public.mvp_material_catalog_events FOR EACH ROW EXECUTE FUNCTION public.mat01_test_recipe_abort()");
 const applyKey=randomUUID();
 await assert.rejects(action('proposal_apply',applyPayload,applyKey),/SYNTHETIC_RECIPE_ABORT/);
 assert.equal((await cards()).items.find(x=>x.cardKey==='WC').revision,0);
 assert.equal((await pool.query('SELECT status FROM public.mvp_material_proposals WHERE proposal_id=$1',[draft.proposalId])).rows[0].status,'DRAFT');
 await pool.query('DROP TRIGGER mat01_test_recipe_abort ON public.mvp_material_catalog_events; DROP FUNCTION public.mat01_test_recipe_abort()');
 assert.equal((await action('proposal_apply',applyPayload,applyKey)).proposalStatus,'APPLIED');
 assert.equal((await action('proposal_apply',applyPayload,applyKey)).deduplicated,true);
 const after=await cards(),wc=after.items.find(x=>x.cardKey==='WC');
 assert.equal(wc.revision,1);assert.equal(wc.recipeMode,'OWNER_OVERRIDE');
 assert.equal(wc.materials[0].quantity,'2.000');assert.equal(wc.materials[0].materialId,line.materialId);
 assert.equal(wc.materials[0].section,line.section);
 assert.equal(calc(after.items,'WC').groups[0].lines.find(x=>x.description.endsWith(' · '+line.name)).quantity,'2.000');
 const stale=await action('proposal_draft',draftPayload);
 await assert.rejects(action('proposal_apply',{proposalId:stale.proposalId,proposalDigest:stale.proposalDigest,confirmed:true}),/STALE_RECIPE_REVISION/);
 assert.deepEqual((await pool.query('SELECT snapshot FROM public.mat01_test_saved_estimate WHERE id=1')).rows[0].snapshot,JSON.parse(historical));
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_material_source_refs')).rows[0].n,84);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.mvp_estimator_card_requests')).rows[0].n,1);
 console.log('MAT01_84_LINKS_11_CARD_PARITY_CANONICAL_RECIPE_WRITER_ATOMIC_ROLLBACK_PASS');

}finally{await pool.end();}
