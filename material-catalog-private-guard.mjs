// MAT-01 candidate private execution boundary. No server route, live release or secrets.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {Pool} from 'pg';

const fail=code=>{throw Error('MAT01_PRIVATE_'+code);};
const need=(v,code)=>{if(!v)fail(code);};
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
export const privatePacketDigest=packet=>hash(stable(packet));
const exactKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;

// Deliberately NOT an environment switch. Separate reviewed release must pin
// the independent owner verification key and exact provider target.
const RELEASE=Object.freeze({enabled:false,publicKeyPem:null,target:null});
export function requirePrivateRelease(){
 need(RELEASE.enabled===true&&RELEASE.publicKeyPem&&RELEASE.target,'RELEASE_DISABLED');
 return RELEASE;
}
const root=new URL('./',import.meta.url);
export function exactPrivateSource(){
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 const head=git('rev-parse','HEAD');
 need(/^[a-f0-9]{40}$/.test(head)&&git('status','--porcelain','--untracked-files=normal')==='','SOURCE_DIRTY');
 return head;
}
export const syntheticTarget=Object.freeze({project:'SYNTHETIC',branch:'SYNTHETIC',endpoint:'SYNTHETIC',host:'127.0.0.1',database:'vbos_material_private_ci'});
export const syntheticConnectorTarget=Object.freeze({...syntheticTarget,database:'vbos_material_connector_ci'});
export function verifyPrivatePermit({packet,permit,signature,publicKeyPem,target,mode,sourceCommit,now=Date.now()}){
 need(exactKeys(packet,['snapshot','approval','importKey'])&&uuid(packet.importKey),'PACKET');
 need(exactKeys(permit,['version','mode','sourceCommit','packetSha256','target','protectedSha256','recoveryReceiptSha256','fenceReceiptSha256','expiresAt','maintenanceApproved']),'PERMIT');
 need(permit.version===1&&permit.mode===mode&&permit.sourceCommit===sourceCommit&&/^[a-f0-9]{40}$/.test(sourceCommit),'SOURCE');
 need(exactKeys(permit.target,['project','branch','endpoint','host','database'])&&stable(permit.target)===stable(target),'TARGET');
 need(permit.maintenanceApproved===true&&sha(permit.protectedSha256)&&sha(permit.recoveryReceiptSha256)&&sha(permit.fenceReceiptSha256),'RECEIPTS');
 need(iso(permit.expiresAt)&&Date.parse(permit.expiresAt)>now&&Date.parse(permit.expiresAt)<=now+3600000,'EXPIRY');
 need(sha(permit.packetSha256)&&permit.packetSha256===privatePacketDigest(packet),'PACKET_DIGEST');
 need(['SYNTHETIC_QUALIFICATION','SYNTHETIC_CONNECTOR_QUALIFICATION'].includes(mode)?packet.snapshot?.sourceSystem==='SYNTHETIC':mode==='REAL_IMPORT'&&['LEGACY_GOOGLE','LEGACY_SUPABASE'].includes(packet.snapshot?.sourceSystem),'SOURCE_KIND');
 let valid=false;
 try{
  const key=createPublicKey(publicKeyPem);
  valid=key.asymmetricKeyType==='ed25519'&&typeof signature==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(signature)&&verify(null,Buffer.from(stable(permit)),key,Buffer.from(signature,'base64'));
 }catch{}
 need(valid,'SIGNATURE');
 return hash(stable(permit));
}
function targetUrl(connectionString,target,synthetic){
 let url;try{url=new URL(connectionString);}catch{fail('CONNECTION');}
 need(url.protocol==='postgresql:'&&url.hostname===target.host&&url.pathname==='/'+target.database&&(!url.port||url.port==='5432')&&!url.search&&!url.hash&&url.username&&url.password,'CONNECTION_TARGET');
 if(synthetic)need(stable(target)===stable(syntheticTarget),'SYNTHETIC_TARGET');
 else need(target.project==='proud-hat-90291191'&&/^br-[a-z0-9-]+$/.test(target.branch)&&/^ep-[a-z0-9-]+$/.test(target.endpoint)&&target.database==='vbos_mvp_clean'&&/^[a-z0-9.-]+\.neon\.tech$/.test(target.host),'PROVIDER_TARGET');
 return {host:url.hostname,port:5432,database:target.database,user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),ssl:synthetic?false:{rejectUnauthorized:true,servername:target.host},max:1,connectionTimeoutMillis:10000};
}
export async function openPrivatePool({connectionString,target,synthetic,neonReadToken}){
 const config=targetUrl(connectionString,target,synthetic);
 if(!synthetic){
  need(typeof neonReadToken==='string'&&neonReadToken.length>10,'PROVIDER_CREDENTIAL');
  const base='https://console.neon.tech/api/v2/projects/'+target.project;
  let endpoint,branch;
  try{
   const get=async suffix=>{const r=await fetch(base+suffix,{headers:{Authorization:'Bearer '+neonReadToken},redirect:'error',signal:AbortSignal.timeout(10000)});need(r.ok,'PROVIDER_READ');return r.json();};
   endpoint=(await get('/endpoints/'+target.endpoint)).endpoint;
   branch=(await get('/branches/'+target.branch)).branch;
  }catch{fail('PROVIDER_READ');}
  need(endpoint?.id===target.endpoint&&endpoint.project_id===target.project&&endpoint.branch_id===target.branch&&endpoint.host===target.host&&endpoint.type==='read_write'&&branch?.id===target.branch&&branch.project_id===target.project&&branch.current_state==='ready','PROVIDER_IDENTITY');
 }
 return new Pool(config);
}
const ddlBlob='9b324246c821d6636891e446b64e23492e5efaef';
export function privateMigrationBody(){
 const raw=readFileSync(new URL('./migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url));
 need(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')===ddlBlob,'DDL_DRIFT');
 const text=raw.toString('utf8'),start=text.indexOf('CREATE TABLE IF NOT EXISTS public.mvp_material_authority('),end=text.lastIndexOf('COMMIT;');
 need(start>0&&end>start&&text.slice(0,start).includes('MAT01_DISPOSABLE_PG17_ONLY')&&text.slice(end+7).trim()==='','DDL_BOUNDARY');
 return text.slice(start,end);
}
const quoted=v=>'"'+v.replace(/"/g,'""')+'"';
const relation=r=>quoted(r.s)+'.'+quoted(r.t);
const predicate="n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%'";
const lane="(n.nspname='public' AND starts_with(c.relname,'mvp_material_'))";
export function materialLaneQuery(){return "SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE "+lane+")+(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND starts_with(p.proname,'mvp_material_')) AS n";}
export async function materialLaneCount(c){return Number((await c.query(materialLaneQuery())).rows[0].n);}
export function materialStructuralQuery(material){
 const filter=predicate+' AND '+(material?lane:'NOT '+lane);
 const fnFilter=predicate+" AND "+(material?"(n.nspname='public' AND starts_with(p.proname,'mvp_material_'))":"NOT (n.nspname='public' AND starts_with(p.proname,'mvp_material_'))");
 return "WITH rel AS (SELECT c.oid,n.nspname s,c.relname t,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text acl,pg_get_userbyid(c.relowner) owner_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE "+filter+" AND c.relkind IN ('r','p','v','m','S','f')), defs AS (SELECT 'R|'||s||'.'||t||'|'||relkind::text||'|'||relrowsecurity||'|'||relforcerowsecurity||'|'||coalesce(acl,'')||'|'||owner_name AS def FROM rel UNION ALL SELECT 'C|'||r.s||'.'||r.t||'|'||a.attnum||'|'||a.attname||'|'||format_type(a.atttypid,a.atttypmod)||'|'||a.attnotnull||'|'||a.attgenerated::text||'|'||a.attidentity::text||'|'||coalesce(a.attacl::text,'')||'|'||coalesce(pg_get_expr(d.adbin,d.adrelid),'') FROM rel r JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum UNION ALL SELECT 'K|'||r.s||'.'||r.t||'|'||k.conname||'|'||pg_get_constraintdef(k.oid)||'|'||k.convalidated FROM rel r JOIN pg_constraint k ON k.conrelid=r.oid UNION ALL SELECT 'I|'||r.s||'.'||r.t||'|'||pg_get_indexdef(i.indexrelid) FROM rel r JOIN pg_index i ON i.indrelid=r.oid UNION ALL SELECT 'T|'||r.s||'.'||r.t||'|'||t.tgname||'|'||t.tgenabled::text||'|'||pg_get_triggerdef(t.oid) FROM rel r JOIN pg_trigger t ON t.tgrelid=r.oid WHERE NOT t.tgisinternal UNION ALL SELECT 'V|'||s||'.'||t||'|'||pg_get_viewdef(oid,true) FROM rel WHERE relkind IN ('v','m') UNION ALL SELECT 'Q|'||r.s||'.'||r.t||'|'||q.polname||'|'||q.polcmd::text||'|'||q.polpermissive||'|'||q.polroles::text||'|'||coalesce(pg_get_expr(q.polqual,q.polrelid),'')||'|'||coalesce(pg_get_expr(q.polwithcheck,q.polrelid),'') FROM rel r JOIN pg_policy q ON q.polrelid=r.oid UNION ALL SELECT 'S|'||r.s||'.'||r.t||'|'||q.seqtypid::regtype::text||'|'||q.seqstart||'|'||q.seqincrement||'|'||q.seqmax||'|'||q.seqmin||'|'||q.seqcache||'|'||q.seqcycle FROM rel r JOIN pg_sequence q ON q.seqrelid=r.oid UNION ALL SELECT 'F|'||n.nspname||'.'||p.proname||'|'||pg_get_function_identity_arguments(p.oid)||'|'||pg_get_functiondef(p.oid)||'|'||coalesce(p.proacl::text,'')||'|'||pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE "+fnFilter+" AND p.prokind IN ('f','p','w')"+(material?"":" UNION ALL SELECT 'E|'||evtname||'|'||evtevent||'|'||evtenabled::text||'|'||coalesce(evttags::text,'')||'|'||evtfoid::regprocedure::text FROM pg_event_trigger UNION ALL SELECT 'N|'||nspname||'|'||pg_get_userbyid(nspowner)||'|'||coalesce(nspacl::text,'') FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema') AND nspname NOT LIKE 'pg_%'")+") SELECT encode(sha256(convert_to(coalesce(string_agg(def,E'\\n' ORDER BY def),''),'UTF8')),'hex') AS digest FROM defs";
}
async function structuralDigest(c,material){return (await c.query(materialStructuralQuery(material))).rows[0].digest;}
export const materialSchemaDigest=c=>structuralDigest(c,true);
// Bounded private readback: compare all existing non-material table rows and
// schema contracts in the same transaction; never return individual row values.
export const protectedInventoryQuery=()=>"SELECT n.nspname AS s,c.relname AS t,c.relkind::text AS k FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE "+predicate+" AND NOT "+lane+" AND c.relkind IN ('r','p','S') ORDER BY 1,2";
export function protectedRowQuery(r){
 const name=relation(r);
 return r.k==='S'?'SELECT last_value::text,is_called FROM '+name:"SELECT count(*)::text AS n,encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h),''),'UTF8')),'hex') AS digest FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS h FROM "+name+" t LIMIT 10001) q";
}
export function protectedObservationDigest(rows,values,schema){
 need(rows.length<=250&&rows.length===values.length,'PROTECTED_SCOPE');
 const state=rows.map((r,i)=>{
  const x=values[i];need(x&&typeof x==='object','PROTECTED_SCOPE');
  if(r.k==='S')need(typeof x.last_value==='string'&&typeof x.is_called==='boolean','PROTECTED_SCOPE');
  else need(typeof x.n==='string'&&/^\d+$/.test(x.n)&&Number(x.n)<=10000&&sha(x.digest),'PROTECTED_SCOPE');
  return [r.s,r.t,x];
 });
 need(sha(schema),'PROTECTED_SCOPE');
 return hash(stable({schema,state}));
}
export async function protectedState(c,{lock=false}={}){
 const rows=(await c.query(protectedInventoryQuery())).rows;
 need(rows.length<=250,'PROTECTED_SCOPE');
 const tables=rows.filter(r=>r.k!=='S');
 if(lock&&tables.length)await c.query('LOCK TABLE '+tables.map(relation).join(',')+' IN SHARE MODE');
 const values=[];
 for(const r of rows)values.push((await c.query(protectedRowQuery(r))).rows[0]);
 return protectedObservationDigest(rows,values,await structuralDigest(c,false));
}
export async function requireCleanMarkers(c){
 const r=await c.query("SELECT count(*)::int AS n,count(*) FILTER(WHERE phase='CLEAN' AND nullif(master_snapshot_hash,'') IS NOT NULL AND nullif(dependency_receipt_hash,'') IS NOT NULL)::int AS clean FROM public.mvp_masters_services_authority");
 need(r.rows[0].n===1&&r.rows[0].clean===1,'MS6_CLEAN_REQUIRED');
}
