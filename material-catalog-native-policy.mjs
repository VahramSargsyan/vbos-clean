// MAT-01 temporary native installer: exact one-shot manifest pin; no live authorization by source alone.
// No environment-only switch, no independent signer change, no generic SQL API.
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {TLSSocket,checkServerIdentity} from 'node:tls';
import {exactPrivateSource,protectedState,materialLaneCount,requireCleanMarkers} from './material-catalog-private-guard.mjs';
const REAL_RELEASE=Object.freeze({manifestSha256:"6e9af91b51a3d33dbb616251476d51adac60546f4dc1d25db8a0961a0d30d6ed",target:Object.freeze({"project":"proud-hat-90291191","branch":"br-crimson-hat-b9kwg7n6","endpoint":"ep-withered-star-b9k7o59n","host":"ep-withered-star-b9k7o59n.c-7.eu-central-1.aws.neon.tech","database":"vbos_mvp_clean","role":"vbos_mywork_test_owner"})});
const err=code=>{throw Error('MAT01_NATIVE_'+code);};
const need=(x,code)=>{if(!x)err(code);};
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const keys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===k.slice().sort().join('|');
export const nativeHash=v=>createHash('sha256').update(v).digest('hex');
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
export const nativeManifestHash=v=>nativeHash(stable(v));
export function nativeConnectionConfig(connectionString,target,synthetic){
 let u;try{u=new URL(connectionString);}catch{err('CONNECTION');}
 // The working application may use Neon pooler credentials. Accept only
 // the exact paired alias of the pinned direct endpoint, never a generic
 // pooler hostname. The installer always connects directly with strict TLS.
 const pairedPooler=!synthetic&&target.host.startsWith(target.endpoint+'.')?target.endpoint+'-pooler'+target.host.slice(target.endpoint.length):null;
 need(u.protocol==='postgresql:'&&(u.hostname===target.host||u.hostname===pairedPooler)&&u.pathname==='/'+target.database&&(!u.port||u.port==='5432')&&!u.hash&&u.username&&u.password&&decodeURIComponent(u.username)===target.role,'TARGET');
 const entries=[...u.searchParams.entries()];
 need(new Set(entries.map(x=>x[0])).size===entries.length&&entries.every(([k,v])=>k==='sslmode'&&['require','verify-full'].includes(v)||k==='channel_binding'&&['prefer','require'].includes(v)),'CONNECTION_OPTIONS');
 if(synthetic)need(target.project==='SYNTHETIC'&&target.branch==='SYNTHETIC'&&target.endpoint==='SYNTHETIC'&&target.host==='127.0.0.1'&&target.database==='vbos_material_native_ci','SYNTHETIC_TARGET');
 else need(target.project==='proud-hat-90291191'&&/^br-[a-z0-9-]+$/.test(target.branch)&&/^ep-[a-z0-9-]+$/.test(target.endpoint)&&target.database==='vbos_mvp_clean'&&/^[a-z0-9.-]+\.neon\.tech$/.test(target.host)&&!target.host.includes('-pooler.'),'PROVIDER_TARGET');
 return {host:target.host,port:5432,database:target.database,user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),ssl:synthetic?false:{rejectUnauthorized:true,servername:target.host},enableChannelBinding:!synthetic&&u.searchParams.get('channel_binding')==='require',max:1,connectionTimeoutMillis:10000};
}
export function nativePolicy(connectionString){
 const synthetic=process.env.NODE_ENV==='test'&&process.env.MVP_DATABASE_SSL==='disable'&&(()=>{try{const u=new URL(connectionString);return u.hostname==='127.0.0.1'&&u.pathname==='/vbos_material_native_ci';}catch{return false;}})();
 const raw=synthetic?process.env.MAT01_NATIVE_TEST_MANIFEST:REAL_RELEASE?process.env.MAT01_NATIVE_RELEASE_MANIFEST:null;
 if(!raw)return null;
 let m;try{m=JSON.parse(raw);}catch{err('MANIFEST');}
 need(keys(m,['version','importKey','envelopeSha256','protectedSha256','recoveryReceiptSha256','fenceReceiptSha256','expiresAt','target'])&&m.version===1&&uuid(m.importKey)&&['envelopeSha256','protectedSha256','recoveryReceiptSha256','fenceReceiptSha256'].every(k=>sha(m[k])),'MANIFEST');
 need(keys(m.target,['project','branch','endpoint','host','database','role'])&&typeof m.target.role==='string'&&m.target.role.length>0,'TARGET');
 const expires=Date.parse(m.expiresAt),now=Date.now();
 need(Number.isFinite(expires)&&new Date(expires).toISOString()===m.expiresAt&&expires>now&&expires<=now+30*24*60*60*1000,'EXPIRY');
 let sourceCommit;
 try{sourceCommit=exactPrivateSource();}catch(e){err(e?.message==='MAT01_PRIVATE_SOURCE_DIRTY'?'SOURCE_DIRTY':'SOURCE_GIT_UNAVAILABLE');}
 if(!synthetic){
  need(REAL_RELEASE,'RELEASE_DISABLED');
  need(nativeManifestHash(m)===REAL_RELEASE.manifestSha256,'MANIFEST_PIN');
  need(stable(m.target)===stable(REAL_RELEASE.target),'RELEASE_TARGET');
  need(process.env.RENDER_GIT_COMMIT===sourceCommit,'RENDER_COMMIT');
 }
 nativeConnectionConfig(connectionString,m.target,synthetic);
 return {m,synthetic,sourceCommit,manifestSha256:nativeManifestHash(m)};
}
export function requireNativePolicy(connectionString,expected){
 const p=nativePolicy(connectionString);
 need(p&&p.manifestSha256===expected.manifestSha256&&p.sourceCommit===expected.sourceCommit&&p.synthetic===expected.synthetic,'RELEASE_CHANGED');
 return p;
}
// Neon terminates client TLS at its proxy; pg_stat_ssl describes the
// PostgreSQL backend hop, not the authenticated client socket.
export function nativeClientTlsBoundary(c,p){
 const s=c.connection?.stream;
 if(p.synthetic){need(!(s instanceof TLSSocket),'SYNTHETIC_TLS');return;}
 need(s instanceof TLSSocket&&s.encrypted===true&&s.authorized===true&&!s.authorizationError&&!s.destroyed&&s.servername===p.m.target.host&&['TLSv1.2','TLSv1.3'].includes(s.getProtocol()),'CLIENT_TLS');
 const cert=s.getPeerCertificate();
 need(cert&&Object.keys(cert).length>0&&!checkServerIdentity(p.m.target.host,cert),'CLIENT_TLS_PEER');
}
const previewReasons=new Set(['DATABASE_BOUNDARY','CLIENT_TLS','CLIENT_TLS_PEER','SYNTHETIC_TLS','TARGET_OCCUPIED','AUTHORITY','PROTECTED_DRIFT']);
const privatePreviewReasons=new Set(['MS6_CLEAN_REQUIRED','PROTECTED_SCOPE']);
const transportCodes=new Set(['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EHOSTUNREACH','ENOTFOUND','EAI_AGAIN','CERT_HAS_EXPIRED','SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_CERT_ALTNAME_INVALID','ERR_SSL_WRONG_VERSION_NUMBER','28P01','28000','42501','57014','55P03']);
export function nativePreflightFailureReason(e){
 const msg=typeof e?.message==='string'?e.message:'';
 const n='MAT01_NATIVE_',p='MAT01_PRIVATE_';
 if(msg.startsWith(n)&&previewReasons.has(msg.slice(n.length)))return msg.slice(n.length);
 if(msg.startsWith(p)&&privatePreviewReasons.has(msg.slice(p.length)))return msg.slice(p.length);
 return transportCodes.has(e?.code)?e.code:'UNKNOWN';
}
export async function nativeBoundary(c,p){
 nativeClientTlsBoundary(c,p);
 const q=(await c.query("SELECT current_database() AS db,current_user AS role,session_user AS session_role,current_setting('server_version_num')::int AS version,current_setting('server_encoding') AS encoding,has_schema_privilege(current_user,'public','CREATE') AS can_create,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS ssl")).rows[0];
 need(q?.db===p.m.target.database&&q.role===p.m.target.role&&q.session_role===q.role&&q.version>=170000&&q.version<180000&&q.encoding==='UTF8'&&q.can_create===true&&typeof q.ssl==='boolean'&&(!p.synthetic||q.ssl===false),'DATABASE_BOUNDARY');
 if(!p.synthetic&&!q.ssl)console.info('MAT01_NATIVE_TLS_CLIENT_VERIFIED_BACKEND_SSL_OFF');
}
export function openNativePool(connectionString,p){return new Pool(nativeConnectionConfig(connectionString,p.m.target,p.synthetic));}
export async function nativeProtectedPreview(connectionString,p){
 const pool=openNativePool(connectionString,p);let c,phase='CONNECT';
 try{
  c=await pool.connect();phase='TRANSACTION';await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await c.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'; SET LOCAL TimeZone='UTC'; SET LOCAL search_path=public,pg_catalog; SET LOCAL row_security=off");
  phase='BOUNDARY';await nativeBoundary(c,p);phase='CLEAN_MARKERS';await requireCleanMarkers(c);
  phase='MATERIAL_LANE';const lane=await materialLaneCount(c);
  if(lane){
   const exists=(await c.query("SELECT to_regclass('public.mvp_material_imports') IS NOT NULL AS ok")).rows[0].ok;
   need(exists,'TARGET_OCCUPIED');
   const r=(await c.query('SELECT import_key::text,field_manifest FROM public.mvp_material_imports')).rows;
   const proof=r[0]?.field_manifest?.privateExecution;
   need(r.length===1&&r[0].import_key===p.m.importKey&&proof?.nativeManifestSha256===p.manifestSha256&&proof?.sourceCommit===p.sourceCommit,'TARGET_OCCUPIED');
   const authority=(await c.query('SELECT phase FROM public.mvp_material_authority WHERE id=1')).rows[0]?.phase;
   need(authority==='BLOCKED','AUTHORITY');
   await c.query('COMMIT');return {installed:true,needsReadback:true,importKey:p.m.importKey,authority:'BLOCKED'};
  }
  phase='PROTECTED_STATE';const before=await protectedState(c);need(before===p.m.protectedSha256,'PROTECTED_DRIFT');
  await c.query('COMMIT');return {installed:false};
 }catch(e){console.warn('MAT01_NATIVE_PREFLIGHT_DENIED',phase,nativePreflightFailureReason(e));if(c)await c.query('ROLLBACK').catch(()=>{});throw e;}finally{if(c)c.release();await pool.end();}
}
