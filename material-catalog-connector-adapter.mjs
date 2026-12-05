// MAT-01 connector transport candidate. Only synthetic PG17 qualification.
// No real entrypoint, credential retrieval, HTTP route or automatic migration.
import {createHash} from 'node:crypto';
import {prepareMaterialSnapshot,materialSeedOperations} from './material-catalog-import.mjs';
import {exactPrivateSource,syntheticConnectorTarget,verifyPrivatePermit,privatePacketDigest,privateMigrationBody,materialLaneQuery,materialStructuralQuery,protectedInventoryQuery,protectedRowQuery,protectedObservationDigest} from './material-catalog-private-guard.mjs';
const fail=code=>{throw Error('MAT01_CONNECTOR_'+code);};
const need=(ok,code)=>{if(!ok)fail(code);};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const target=syntheticConnectorTarget;
const mode='SYNTHETIC_CONNECTOR_QUALIFICATION';
const settings=["SET LOCAL lock_timeout='5s'","SET LOCAL statement_timeout='60s'","SET LOCAL TimeZone='UTC'","SET LOCAL search_path=public,pg_catalog","SET LOCAL row_security=off"];
const literal=v=>{
 if(v===null)return 'NULL';
 if(typeof v==='boolean')return v?'TRUE':'FALSE';
 if(typeof v==='number'){need(Number.isSafeInteger(v),'PARAMETER');return String(v);}
 need(typeof v==='string'&&v.isWellFormed()&&!v.includes('\u0000'),'PARAMETER');
 return "E'"+v.replace(/\\/g,'\\\\').replace(/'/g,"''")+"'";
};
const json=v=>literal(JSON.stringify(v))+'::jsonb';
const ident=v=>{need(typeof v==='string'&&v.length>0&&v.isWellFormed()&&!v.includes('\u0000'),'IDENTIFIER');return '"'+v.replace(/"/g,'""')+'"';};
const relation=r=>ident(r.s)+'.'+ident(r.t);
const check=(condition,code)=>"IF ("+condition+") IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'MAT01_CONNECTOR_"+code+"'; END IF;";
const scalar=sql=>'('+sql+')';
const doBlock=(body,declare='')=>{
 const program=(declare?'DECLARE '+declare+'\n':'')+'BEGIN\n'+body+'\nEND';
 let tag='$mat01_'+createHash('sha256').update(program).digest('hex').slice(0,24)+'$';
 while(program.includes(tag))tag=tag.slice(0,-1)+'x$';
 return 'DO '+tag+'\n'+program+'\n'+tag;
};
const boundary=readOnly=>"current_database()="+literal(target.database)+" AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND current_setting('transaction_read_only')="+literal(readOnly?'on':'off')+" AND current_setting('server_encoding')='UTF8'";
const cleanMarkers="SELECT count(*)=1 AND count(*) FILTER(WHERE phase='CLEAN' AND nullif(master_snapshot_hash,'') IS NOT NULL AND nullif(dependency_receipt_hash,'') IS NOT NULL)=1 FROM public.mvp_masters_services_authority";
const sameRows=(query,rows)=>{
 const actual="(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY to_jsonb(q)::text),'[]'::jsonb) FROM ("+query+") q)";
 const expected="(SELECT coalesce(jsonb_agg(v ORDER BY v::text),'[]'::jsonb) FROM jsonb_array_elements("+json(rows)+") v)";
 return actual+' IS NOT DISTINCT FROM '+expected;
};
function inventory(rows){
 need(Array.isArray(rows)&&rows.length<=250,'INVENTORY');
 const seen=new Set();
 for(const r of rows){
  need(r&&Object.keys(r).sort().join(',')==='k,s,t'&&['r','p','S'].includes(r.k)&&typeof r.s==='string'&&typeof r.t==='string'&&!r.s.startsWith('pg_')&&!['pg_catalog','information_schema'].includes(r.s)&&!(r.s==='public'&&r.t.startsWith('mvp_material_')),'INVENTORY');
  relation(r);const k=JSON.stringify([r.s,r.t]);need(!seen.has(k),'INVENTORY');seen.add(k);
 }
 return rows;
}
// Contract mirrors Neon run_sql_transaction. All statements are submitted
// together, without caller-provided transaction boundaries or arbitrary SQL.
// Synthetic qualification supplies a trusted local implementation of this interface.
async function batch(transport,sql_statements){
 need(typeof transport==='function'&&Array.isArray(sql_statements)&&sql_statements.length<=270,'TRANSPORT');
 const out=await transport({project_id:target.project,branch_id:target.branch,database_name:target.database,sql_statements,max_rows:251});
 need(Array.isArray(out?.data)&&out.data.length===sql_statements.length,'RESULT_UNKNOWN');
 for(const r of out.data)need(Array.isArray(r?.rows)&&r.truncated===false&&r.totalRowCount===r.rows.length,'RESULT_UNKNOWN');
 return out.data;
}
const one=r=>{need(r?.rows?.length===1,'RESULT_UNKNOWN');return r.rows[0];};
const readStart=["SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",...settings,doBlock(check(boundary(true),'TARGET'))];
export async function readSyntheticConnectorProtected({transport}){
 const first=await batch(transport,[...readStart,protectedInventoryQuery()]);
 const rows=inventory(first.at(-1).rows);
 const queries=[protectedInventoryQuery(),...rows.map(protectedRowQuery),materialStructuralQuery(false)];
 const out=(await batch(transport,[...readStart,...queries])).slice(readStart.length);
 need(stable(out[0].rows)===stable(rows),'INVENTORY_DRIFT');
 const values=out.slice(1,-1).map(one),schema=one(out.at(-1)).digest;
 return {rows,values,schema,protectedSha256:protectedObservationDigest(rows,values,schema)};
}
function protectedChecks(obs){
 const rows=inventory(obs.rows);
 const hash=protectedObservationDigest(rows,obs.values,obs.schema);
 need(hash===obs.protectedSha256,'PROTECTED_DIGEST');
 return [
  check(sameRows(protectedInventoryQuery(),rows),'INVENTORY_DRIFT'),
  ...rows.map((r,i)=>check(sameRows(protectedRowQuery(r),[obs.values[i]]),'PROTECTED_DRIFT')),
  check(scalar(materialStructuralQuery(false))+'='+literal(obs.schema),'PROTECTED_SCHEMA_DRIFT'),
  check(scalar(cleanMarkers),'MS6_CLEAN_REQUIRED')
 ].join('\n');
}
const allTables=['identities','aliases','specs','attribute_types','attributes','suppliers','manufacturers','variants','offers','pack_versions','source_refs','purchases','purchase_lines','requests','proposals','catalog_events','sequences','imports'];
const table=n=>'public.mvp_material_'+n;
// Compile only the exact INSERT grammar emitted by the existing canonical
// materialSeedOperations. Values never become SQL syntax or identifiers.
function seedPlan(p){
 const inserts=[],matches=new Map(allTables.map(n=>[n,new Map()]));
 for(const {sql,params} of materialSeedOperations(p)){
  const m=/^INSERT INTO public\.mvp_material_([a-z_]+)(?:\(([a-z_,]+)\))? VALUES\(([^)]+)\)( ON CONFLICT DO NOTHING)?$/.exec(sql);
  need(m&&matches.has(m[1])&&m[1]!=='imports','SEED_GRAMMAR');
  const n=m[1],cols=m[2]?.split(',')??(n==='attribute_types'?['attribute_key','value_type','unit']:null);
  const tokens=m[3].split(',');
  need(cols&&cols.length===tokens.length&&new Set(cols).size===cols.length&&cols.every(c=>/^[a-z_]+$/.test(c))&&(!m[4]||n==='attribute_types'),'SEED_GRAMMAR');
  const used=[];
  const vals=tokens.map((x,i)=>{
   if(x==='1'){need(n==='specs'&&cols[i]==='revision','SEED_GRAMMAR');return '1';}
   if(x==="'OWNER_IMPORT'"){need(n==='aliases'&&cols[i]==='origin','SEED_GRAMMAR');return literal('OWNER_IMPORT');}
   const k=/^\$([1-9]\d*)$/.exec(x);
   need(k&&Number(k[1])<=params.length,'SEED_GRAMMAR');used.push(Number(k[1]));return literal(params[Number(k[1])-1]);
  });
  need(used.length===params.length&&new Set(used).size===params.length,'SEED_GRAMMAR');
  const insert='INSERT INTO '+table(n)+'('+cols.map(ident).join(',')+') VALUES('+vals.join(',')+')'+(m[4]||'');
  let predicates=cols.map((c,i)=>ident(c)+' IS NOT DISTINCT FROM '+vals[i]);
  // Preserve exact decimal text as the direct importer checks it.
  for(const c of ['quantity','number_value'])if(cols.includes(c)){
   const i=cols.indexOf(c);if(vals[i]!=='NULL')predicates.push(ident(c)+'::text IS NOT DISTINCT FROM '+vals[i]);
  }
  if(n==='identities')predicates.push('revision=1');
  if(n==='aliases'&&!cols.includes('status'))predicates.push("status='active'",'legacy_record IS NULL');
  if(n==='aliases'&&!cols.includes('language_code'))predicates.push('language_code IS NULL');
  const byTable=matches.get(n);
  if(byTable.has(insert))need(n==='attribute_types','SEED_DUPLICATE');
  else{byTable.set(insert,predicates.join(' AND '));inserts.push(insert+';');}
 }
 const checks=[];
 for(const [n,rows] of matches){
  if(n==='imports')continue;
  checks.push(check('(SELECT count(*) FROM '+table(n)+')='+rows.size,'READBACK_COUNT'));
  for(const pred of rows.values())checks.push(check('(SELECT count(*) FROM '+table(n)+' WHERE '+pred+')=1','READBACK_FIELD'));
 }
 return {inserts:inserts.join('\n'),checks:checks.join('\n')};
}
function buildPlan({packet,permit,observations,p,sourceCommit}){
 const obs=observations,protect=protectedChecks(obs);
 need(obs.protectedSha256===permit.protectedSha256,'PROTECTED_DIGEST');
 const key=literal(packet.importKey),checksum=literal(p.checksum),expiry=literal(permit.expiresAt);
 const current=()=>check('clock_timestamp()<'+expiry+'::timestamptz','EXPIRY');
 const proof={packetSha256:privatePacketDigest(packet),sourceCommit,target,protectedSha256:obs.protectedSha256,recoveryReceiptSha256:permit.recoveryReceiptSha256,fenceReceiptSha256:permit.fenceReceiptSha256,transport:'CONNECTOR_BATCH_V1'};
 const schema=materialStructuralQuery(true);
 const schemaCheck=check(scalar(schema)+'=material_schema','MATERIAL_SCHEMA_DRIFT');
 const authority=(initial)=>check("(SELECT count(*)=1 AND count(*) FILTER(WHERE id=1 AND phase='BLOCKED' AND fence_receipt_sha256 IS NULL AND snapshot_sha256 IS NOT DISTINCT FROM "+(initial?'NULL':checksum)+")=1 FROM public.mvp_material_authority)",'AUTHORITY');
 const ledger=check("(SELECT count(*)=1 AND count(*) FILTER(WHERE import_key="+key+"::uuid AND source_system="+literal(p.sourceSystem)+" AND as_of="+literal(p.asOf)+"::timestamptz AND source_sha256="+checksum+" AND field_manifest=expected_manifest)=1 FROM public.mvp_material_imports)",'REPLAY_PROOF');
 const empty=allTables.map(n=>check('NOT EXISTS(SELECT 1 FROM '+table(n)+')','TARGET_OCCUPIED')).join('\n');
 const seed=seedPlan(p);
 const tables=obs.rows.filter(r=>r.k!=='S');
 const body=[
  check(boundary(false)+" AND current_setting('transaction_isolation')='serializable'",'TARGET'),
  current(),'PERFORM pg_advisory_xact_lock(20261203,1);',
  check(sameRows(protectedInventoryQuery(),obs.rows),'INVENTORY_DRIFT'),
  tables.length?'LOCK TABLE '+tables.map(relation).join(',')+' IN SHARE MODE;':'',
  protect,
  'replayed := '+scalar(materialLaneQuery())+'<>0;',
  'IF NOT replayed THEN EXECUTE '+literal(privateMigrationBody())+'; END IF;',
  'SELECT digest INTO material_schema FROM ('+schema+') q;',
  check("material_schema ~ '^[a-f0-9]{64}$'",'MATERIAL_SCHEMA'),
  'expected_manifest := '+json({tables:p.manifest,approvalSha256:p.authorityDigest})+" || jsonb_build_object('privateExecution',"+json(proof)+" || jsonb_build_object('schemaSha256',material_schema));",
  'IF replayed THEN',
  check("to_regclass('public.mvp_material_imports') IS NOT NULL",'TARGET_OCCUPIED'),
  authority(false),ledger,
  'ELSE',authority(true),empty,seed.inserts,seed.checks,
  "INSERT INTO public.mvp_material_imports(import_key,source_system,as_of,source_sha256,field_manifest) VALUES("+key+"::uuid,"+literal(p.sourceSystem)+','+literal(p.asOf)+'::timestamptz,'+checksum+',expected_manifest);',
  "UPDATE public.mvp_material_authority SET snapshot_sha256="+checksum+" WHERE id=1 AND phase='BLOCKED';",
  'END IF;',
  seed.checks,ledger,authority(false),schemaCheck,protect,current(),
  "PERFORM set_config('vbos.mat01_connector_receipt',CASE WHEN replayed THEN 'REPLAYED' ELSE 'IMPORTED' END,true);"
 ].join('\n');
 const plan=["SET TRANSACTION ISOLATION LEVEL SERIALIZABLE READ WRITE",...settings,doBlock(body,'replayed boolean; material_schema text; expected_manifest jsonb;'),"SELECT current_setting('vbos.mat01_connector_receipt',true) AS status"];
 need(plan.reduce((n,s)=>n+Buffer.byteLength(s),0)<=4*1024*1024,'PLAN_SIZE');
 return plan;
}
export async function qualifyConnectorMaterialImport({transport,packet,permit,signature,publicKeyPem,observations}){
 const sourceCommit=exactPrivateSource();
 verifyPrivatePermit({packet,permit,signature,publicKeyPem,target,mode,sourceCommit});
 const p=prepareMaterialSnapshot(packet.snapshot,packet.approval);
 const plan=buildPlan({packet,permit,observations,p,sourceCommit});
 // Recheck exact source and ticket immediately before the single dispatch.
 verifyPrivatePermit({packet,permit,signature,publicKeyPem,target,mode,sourceCommit:exactPrivateSource()});
 const result=await batch(transport,plan);
 const status=one(result.at(-1)).status;
 need(['IMPORTED','REPLAYED'].includes(status),'RESULT_UNKNOWN');
 return {imported:status==='IMPORTED',replayed:status==='REPLAYED',counts:{historical:29,canonical:28,refs:84},authority:'BLOCKED',protectedParity:true};
}
// The connector runtime cannot currently run this Node module or verify
// owner signatures inside its sandbox. Never turn a synthetic plan into a
// real command by replacing database names or passing a different callback.
export async function executeConnectorMaterialImport(){fail('RELEASE_DISABLED');}
