// Actual HTTP + PG17; only loopback disposable database and synthetic source.
import assert from 'node:assert/strict';
import {randomUUID,createHash,scryptSync,randomBytes} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
import {TLSSocket,createSecureContext} from 'node:tls';
import {Pool} from 'pg';
import {sourceRecipeRows,materialSnapshotDigest,materialEnrichmentDigest,snapshotManifest,executePrivateMaterialImport} from '../material-catalog-import.mjs';
import {protectedState,materialLaneCount,exactPrivateSource} from '../material-catalog-private-guard.mjs';
import {nativeConnectionConfig,nativeHash,nativePolicy,nativeBoundary,nativePreflightFailureReason} from '../material-catalog-native-policy.mjs';
import {parseNativePacket,createNativeInstaller,nativePolicyFailureReason} from '../material-catalog-native-install.mjs';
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

const url=new URL(process.env.MAT01_NATIVE_TEST_DATABASE_URL||'');
if(url.protocol!=='postgresql:'||url.hostname!=='127.0.0.1'||url.pathname!=='/vbos_material_native_ci')throw Error('DISPOSABLE_ONLY');
const pool=new Pool({connectionString:url.toString(),ssl:false,max:2});
const origin='http://127.0.0.1:34283',owner='native-ci-owner',password='synthetic-owner-password-1234',claim='SYNTHETIC-CLAIM-ONLY';
const target={project:'SYNTHETIC',branch:'SYNTHETIC',endpoint:'SYNTHETIC',host:'127.0.0.1',database:'vbos_material_native_ci',role:decodeURIComponent(url.username)};
const envelope={format:'MAT01_PRIVATE_DRAFT_V1',releaseAuthorized:false,sourceCommit:exactPrivateSource(),snapshot,manifest:snapshotManifest(snapshot.tables),approval,reconciliation:{synthetic:true},rawGoogle:{},rawSupabase:{},googleSequenceHeaders:[],googleSequenceRows:[],ownerEvidence:{}};
const body=JSON.stringify(envelope),envelopeSha256=nativeHash(body),file='\uFEFFMAT01_PRIVATE_DRAFT_V1\r\nSHA256='+envelopeSha256+'\r\n'+body,importKey=randomUUID();
let server,cookie,csrf,manifest;
const request=async(path,data,{auth=true,from=origin,token=csrf,session=cookie}={})=>{
 const res=await fetch(origin+path,{method:data===undefined?'GET':'POST',headers:{...(auth&&session?{Cookie:session}:{}),...(data===undefined?{}:{'Content-Type':'application/json',Origin:from,...(token?{'X-VBOS-CSRF':token}:{})})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
};
const status=()=>request('/api/mat01/install/status');
const preview=(text=file,opts)=>request('/api/mat01/install/preview',{text},opts);
const confirm=(p,pass=password,opts)=>request('/api/mat01/install/confirm',{challenge:p.challenge,previewDigest:p.previewDigest,password:pass},opts);
async function fingerprint(){
 const c=await pool.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await c.query("SET LOCAL TimeZone='UTC'; SET LOCAL search_path=public,pg_catalog; SET LOCAL row_security=off");return await protectedState(c);}
 finally{await c.query('ROLLBACK');c.release();}
}
async function count(){const c=await pool.connect();try{return await materialLaneCount(c);}finally{c.release();}}
async function stop(){if(server&&server.exitCode===null){const exit=new Promise(resolve=>server.once('exit',resolve));server.kill();await exit;}server=null;}
async function boot(m){
 await stop();
 const env={...process.env,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:url.toString(),COOKIE_KEY:'SYNTHETIC-MAT01-NATIVE-ONLY-'+randomUUID(),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34283',ALLOWED_ORIGIN:origin};
 delete env.MAT01_NATIVE_TEST_MANIFEST;delete env.MAT01_NATIVE_RELEASE_MANIFEST;
 if(m)env.MAT01_NATIVE_TEST_MANIFEST=JSON.stringify(m);
 server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env,stdio:['ignore','pipe','pipe']});
 let stderr='';server.stderr.on('data',c=>{stderr+=c.toString();});server.stdout.resume();
 for(let j=0;j<100;j++){if(server.exitCode!==null)throw Error('SERVER_EXIT '+stderr.slice(-500));try{if((await request('/health',undefined,{auth:false})).status===200)break;}catch{}if(j===99)throw Error('SERVER_NOT_READY '+stderr.slice(-500));await new Promise(r=>setTimeout(r,100));}
 const login=await request('/api/login',{login:owner,password},{auth:false});assert.equal(login.status,200);cookie=login.cookie;csrf=null;
}
async function ready(){const x=await status();assert.equal(x.status,200,JSON.stringify(x.body));csrf=x.body.csrf;return x.body;}
async function newManifest(){return {version:1,importKey,envelopeSha256,protectedSha256:await fingerprint(),recoveryReceiptSha256:'a'.repeat(64),fenceReceiptSha256:'b'.repeat(64),expiresAt:new Date(Date.now()+900000).toISOString(),target};}
const check=async()=>{const p=await preview();assert.equal(p.status,200,JSON.stringify(p.body));assert.equal(p.body.state,'preview');assert.equal(p.body.authority,'BLOCKED');assert.equal(p.body.manifest.importKey,importKey);assert.equal(p.body.manifest.envelopeSha256,envelopeSha256);assert.equal(p.body.manifest.sourceCommit,exactPrivateSource());assert.equal(JSON.stringify(p.body).includes('rawGoogle'),false);return p.body;};
// Model a real PostgreSQL wire-protocol TLS termination hop (as at Neon):
// actual pg driver, actual certificate/hostname validation, actual PG17,
// backend reports SSL=false. No real credentials, endpoint or resource.
async function testProxyTls(){
 const dir=mkdtempSync(join(tmpdir(),'mat01-tls-')),keyFile=join(dir,'key.pem'),certFile=join(dir,'cert.pem');
 let relay;const sockets=new Set(),pools=[];
 const track=s=>{sockets.add(s);s.once('close',()=>sockets.delete(s));s.on('error',()=>{});return s;};
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
  const cert=readFileSync(certFile),secureContext=createSecureContext({key:readFileSync(keyFile),cert,minVersion:'TLSv1.2'});
  relay=net.createServer(raw=>{
   track(raw);
   let buffered=Buffer.alloc(0);
   const first=chunk=>{
    buffered=Buffer.concat([buffered,chunk]);
    if(buffered.length<8)return;
    raw.off('data',first);
    if(buffered.length!==8||buffered.readInt32BE(0)!==8||buffered.readInt32BE(4)!==80877103){raw.destroy();return;}
    raw.write('S');
    const tls=track(new TLSSocket(raw,{isServer:true,secureContext}));
    tls.once('secure',()=>{
     const upstream=track(net.connect({host:'127.0.0.1',port:Number(url.port||5432)}));
     upstream.on('error',()=>tls.destroy());tls.on('error',()=>upstream.destroy());
     tls.once('close',()=>upstream.destroy());upstream.once('close',()=>tls.destroy());
     tls.pipe(upstream).pipe(tls);
    });
   };
   raw.on('data',first);
  });
  await new Promise((resolve,reject)=>{relay.once('error',reject);relay.listen(0,'127.0.0.1',resolve);});
  const base={host:'127.0.0.1',port:relay.address().port,database:target.database,user:target.role,password:decodeURIComponent(url.password),max:1,connectionTimeoutMillis:5000};
  const make=ssl=>{const x=new Pool({...base,ssl});pools.push(x);return x;};
  const verified=make({ca:cert,rejectUnauthorized:true,servername:'localhost'});
  const p={synthetic:false,m:{target:{...target,host:'localhost'}}};
  const c=await verified.connect();
  try{
   assert.equal((await c.query("SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()")).rows[0].ssl,false);
   await nativeBoundary(c,p);
   await assert.rejects(nativeBoundary(c,{...p,m:{target:{...p.m.target,host:'wrong.invalid'}}}),/CLIENT_TLS/);
   await assert.rejects(nativeBoundary(c,{...p,synthetic:true}),/SYNTHETIC_TLS/);
   await assert.rejects(nativeBoundary(c,{...p,m:{target:{...p.m.target,role:'wrong-role'}}}),/DATABASE_BOUNDARY/);
  }finally{c.release();}
  const plain=await pool.connect();
  try{await assert.rejects(nativeBoundary(plain,p),/CLIENT_TLS/);await nativeBoundary(plain,{synthetic:true,m:{target}});}
  finally{plain.release();}
  await assert.rejects(make({rejectUnauthorized:true,servername:'localhost'}).connect());
  await assert.rejects(make({ca:cert,rejectUnauthorized:true,servername:'wrong.invalid'}).connect());
  assert.equal(nativePreflightFailureReason(Error('MAT01_NATIVE_CLIENT_TLS')),'CLIENT_TLS');
  assert.equal(nativePreflightFailureReason(Error('MAT01_PRIVATE_MS6_CLEAN_REQUIRED')),'MS6_CLEAN_REQUIRED');
  assert.equal(nativePreflightFailureReason(Object.assign(Error('SYNTHETIC_SECRET'),{code:'28P01'})),'28P01');
  assert.equal(nativePreflightFailureReason(Object.assign(Error('SYNTHETIC_SECRET'),{code:'SYNTHETIC_SECRET'})),'UNKNOWN');
  console.log('MAT01_NATIVE_REAL_TLS_PROXY_PG17_BACKEND_SSL_OFF_STRICT_PEER_NEGATIVES_PASS');
 }finally{
  for(const s of sockets)s.destroy();
  await Promise.all(pools.map(x=>x.end()));
  if(relay)await new Promise(resolve=>relay.close(resolve));
  rmSync(dir,{recursive:true,force:true});
 }
}
try{
 await testProxyTls();
 assert.equal((await pool.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n,0);
 await pool.query(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 const salt=randomBytes(16),hash=salt.toString('hex')+':'+scryptSync(password,salt,64).toString('hex');
 await pool.query("INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES('owner_login',$1),('password_hash',$2)",[owner,hash]);
 await pool.query("CREATE TABLE public.mvp_masters_services_authority(id int PRIMARY KEY,phase text,master_snapshot_hash text,dependency_receipt_hash text); INSERT INTO public.mvp_masters_services_authority VALUES(1,'CLEAN','synthetic-ms6','synthetic-dependency'); CREATE TABLE public.mat01_protected_finance(id int PRIMARY KEY,amount numeric); INSERT INTO public.mat01_protected_finance VALUES(1,100); CREATE SEQUENCE public.mat01_protected_sequence START 9; SELECT nextval('public.mat01_protected_sequence')");
 await assert.rejects(executePrivateMaterialImport(),/RELEASE_DISABLED/);
 const real={...target,project:'proud-hat-90291191',branch:'br-example',endpoint:'ep-example',host:'ep-example.neon.tech',database:'vbos_mvp_clean'};
 assert.equal(nativeConnectionConfig('postgresql://'+target.role+':synthetic@ep-example.neon.tech/vbos_mvp_clean?sslmode=require',real,false).ssl.rejectUnauthorized,true);
 const pooled='postgresql://'+target.role+':synthetic@ep-example-pooler.neon.tech/vbos_mvp_clean?channel_binding=require&sslmode=require';
 const direct=nativeConnectionConfig(pooled,real,false);
 assert.equal(direct.host,real.host);assert.equal(direct.database,real.database);assert.equal(direct.user,real.role);
 assert.deepEqual(direct.ssl,{rejectUnauthorized:true,servername:real.host});
 assert.equal(direct.enableChannelBinding,true);assert.equal(direct.max,1);
 for(const invalid of [
  pooled.replace('ep-example-pooler','ep-other-pooler'),
  pooled.replace('ep-example-pooler','ep-example-pooler-extra'),
  pooled.replace('.neon.tech/','.neon.tech.evil.test/'),
  pooled.replace('/vbos_mvp_clean?','/another_database?'),
  pooled.replace(target.role+':','other:'),
  pooled.replace('sslmode=require','sslmode=disable'),
  pooled+'&sslmode=require',
  pooled.replace('channel_binding=require','channel_binding=disable'),
  pooled.replace('.neon.tech/','.neon.tech:6432/'),
  pooled+'#fragment'
 ])assert.throws(()=>nativeConnectionConfig(invalid,real,false),/TARGET|CONNECTION_OPTIONS/);
 assert.throws(()=>nativeConnectionConfig(pooled,{...real,endpoint:'ep-other'},false),/TARGET/);
 assert.throws(()=>nativeConnectionConfig(pooled,{...real,host:'ep-example-pooler.neon.tech'},false),/PROVIDER_TARGET/);
 assert.throws(()=>nativeConnectionConfig(url.toString().replace('127.0.0.1','127.0.0.1-pooler'),target,true),/TARGET/);
 console.log('MAT01_NATIVE_EXACT_POOLED_ALIAS_TO_DIRECT_STRICT_TLS_PASS');
 assert.throws(()=>nativeConnectionConfig('postgresql://'+target.role+':synthetic@ep-example.neon.tech/vbos_mvp_clean?sslmode=disable',real,false),/CONNECTION_OPTIONS/);
 assert.throws(()=>nativeConnectionConfig('postgresql://other:synthetic@ep-example.neon.tech/vbos_mvp_clean',real,false),/TARGET/);
 assert.throws(()=>nativeConnectionConfig(url.toString(),{...target,database:'vbos_mvp_clean'},true),/TARGET/);
 assert.equal(nativePolicy(url.toString()),null);
 // Native manifest validity is bounded independently of the five-minute owner challenge.
 const savedEnv=Object.fromEntries(['NODE_ENV','MVP_DATABASE_SSL','MAT01_NATIVE_TEST_MANIFEST'].map(k=>[k,process.env[k]]));
 const originalNow=Date.now, fixedNow=originalNow(), maxTtl=30*24*60*60*1000;
 const boundaryManifest=await newManifest();
 try{
  process.env.NODE_ENV='test';process.env.MVP_DATABASE_SSL='disable';
  Date.now=()=>fixedNow;
  const at=delta=>{process.env.MAT01_NATIVE_TEST_MANIFEST=JSON.stringify({...boundaryManifest,expiresAt:new Date(fixedNow+delta).toISOString()});return nativePolicy(url.toString());};
  assert.throws(()=>at(-1),/EXPIRY/);
  assert.throws(()=>at(0),/EXPIRY/);
  assert.equal(at(1).synthetic,true);
  assert.equal(at(maxTtl).synthetic,true);
  assert.throws(()=>at(maxTtl+1),/EXPIRY/);
 }finally{
  Date.now=originalNow;
  for(const [k,v] of Object.entries(savedEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
 console.log('MAT01_NATIVE_30D_TTL_BOUNDARY_PASS');
 // Safe diagnostics preserve all policy denials and the generic client response.
 const captured=[],originalWarn=console.warn;
 try{
  process.env.NODE_ENV='test';process.env.MVP_DATABASE_SSL='disable';
  console.warn=(...args)=>captured.push(args);
  const diagnostic=createNativeInstaller({connectionString:url.toString(),verifyPassword:()=>false});
  const blocked=async(raw,reason,response='RELEASE_UNAVAILABLE')=>{
   if(raw===null)delete process.env.MAT01_NATIVE_TEST_MANIFEST;
   else process.env.MAT01_NATIVE_TEST_MANIFEST=raw;
   await assert.rejects(diagnostic.status(),e=>e.status===503&&e.message==='MAT01_NATIVE_'+response);
   assert.deepEqual(captured.pop(),['MAT01_NATIVE_POLICY_BLOCKED',reason]);
  };
  await blocked('{SYNTHETIC_SECRET_NOT_FOR_LOGS','MANIFEST');
  await blocked(JSON.stringify({...boundaryManifest,expiresAt:new Date(Date.now()-1000).toISOString()}),'EXPIRY');
  await blocked(JSON.stringify({...boundaryManifest,target:{...target,role:'wrong-role'}}),'TARGET');
  await blocked(null,'RELEASE_DISABLED','RELEASE_DISABLED');
  assert.equal(nativePolicyFailureReason(Error('postgresql://secret@example.test')),'UNKNOWN');
  assert.equal(nativePolicyFailureReason(Error('MAT01_NATIVE_TARGET private-data')),'UNKNOWN');
  assert.equal(nativePolicyFailureReason(Error('MAT01_NATIVE_SOURCE_GIT_UNAVAILABLE')),'SOURCE_GIT_UNAVAILABLE');
  assert.equal(nativePolicyFailureReason(Error('MAT01_NATIVE_MANIFEST_PIN')),'MANIFEST_PIN');
  assert.equal(nativePolicyFailureReason(Error('MAT01_NATIVE_RENDER_COMMIT')),'RENDER_COMMIT');
  assert.equal(captured.length,0);
 }finally{
  console.warn=originalWarn;
  for(const [k,v] of Object.entries(savedEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
 assert.equal(await count(),0);
 console.log('MAT01_NATIVE_POLICY_SAFE_DIAGNOSTICS_FAIL_CLOSED_PASS');
 await boot(null);
 assert.equal((await status()).status,503);
 assert.equal((await request('/api/estimator/materials')).status,503);
 assert.equal(await count(),0);
 // Rollback proof: trigger deliberately fails the import receipt INSERT after DDL and seed.
 await pool.query("CREATE FUNCTION public.mat01_native_abort_row() RETURNS trigger LANGUAGE plpgsql AS $mat01$ BEGIN RAISE EXCEPTION 'SYNTHETIC_ATOMIC_ABORT'; END $mat01$");
 await pool.query("CREATE FUNCTION public.mat01_native_inject() RETURNS event_trigger LANGUAGE plpgsql AS $mat01$ BEGIN EXECUTE 'CREATE TRIGGER mat01_test_abort BEFORE INSERT ON public.mvp_material_imports FOR EACH ROW EXECUTE FUNCTION public.mat01_native_abort_row()'; END $mat01$");
 await pool.query("CREATE EVENT TRIGGER mat01_native_inject ON ddl_command_end WHEN TAG IN ('CREATE VIEW') EXECUTE FUNCTION public.mat01_native_inject()");
 manifest=await newManifest();await boot(manifest);await ready();let p=await check();
 assert.equal((await confirm(p)).status,409);assert.equal(await count(),0);assert.equal(await fingerprint(),manifest.protectedSha256);
 assert.equal((await confirm(p)).status,409);
 // Recover from failed transaction, not from a partially written schema.
 await stop();await pool.query('DROP EVENT TRIGGER mat01_native_inject; DROP FUNCTION public.mat01_native_inject(); DROP FUNCTION public.mat01_native_abort_row()');
 manifest=await newManifest();await boot(manifest);await ready();
 assert.equal((await preview(file,{auth:false})).status,401);
 assert.equal((await preview(file,{from:'https://invalid.example'})).status,403);
 assert.equal((await preview(file,{token:'0'.repeat(64)})).status,403);
 assert.equal((await preview(file+' ')).status,409);
 const altered=JSON.stringify({...envelope,releaseAuthorized:true});assert.equal((await preview('MAT01_PRIVATE_DRAFT_V1\nSHA256='+nativeHash(altered)+'\n'+altered)).status,409);
 p=await check();assert.equal(await count(),0);
 assert.equal((await confirm({...p,previewDigest:'0'.repeat(64)})).status,409);
 const second=(await request('/api/login',{login:owner,password},{auth:false})).cookie;
 const secondCsrf=(await request('/api/mat01/install/status',undefined,{session:second})).body.csrf;
 assert.equal((await confirm(p,password,{session:second,token:secondCsrf})).status,409);
 assert.equal((await confirm(p,'incorrect')).status,403);assert.equal((await confirm(p)).status,409);
 // Expired challenge through the same actual native staging object, controlled clock,
 // no mutation; test process allowed only on exact disposable loopback target.
 process.env.NODE_ENV='test';process.env.MVP_DATABASE_SSL='disable';process.env.MAT01_NATIVE_TEST_MANIFEST=JSON.stringify(manifest);
 let clock=Date.now();const local=createNativeInstaller({connectionString:url.toString(),verifyPassword:()=>false,clock:()=>clock});
 const lp=await local.preview({body:{text:file},session:'synthetic-expiry',owner});
 assert.equal(lp.manifest.expiresAt,new Date(clock+300000).toISOString());clock+=301000;
 await assert.rejects(local.confirm({body:{challenge:lp.challenge,previewDigest:lp.previewDigest,password},session:'synthetic-expiry',owner}),/CONFIRMATION/);
 // A shorter manifest deadline must cap the owner challenge, too.
 clock=Date.now();
 const shortExpiry=new Date(clock+60000).toISOString();
 process.env.MAT01_NATIVE_TEST_MANIFEST=JSON.stringify({...manifest,expiresAt:shortExpiry});
 const short=await local.preview({body:{text:file},session:'synthetic-expiry',owner});
 assert.equal(short.manifest.expiresAt,shortExpiry);
 clock+=60001;
 await assert.rejects(local.confirm({body:{challenge:short.challenge,previewDigest:short.previewDigest,password},session:'synthetic-expiry',owner}),/CONFIRMATION/);
 console.log('MAT01_NATIVE_CONFIRMATION_5MIN_AND_MANIFEST_CAP_PASS');
 delete process.env.MAT01_NATIVE_TEST_MANIFEST;
 p=await check();await pool.query('UPDATE public.mat01_protected_finance SET amount=101 WHERE id=1');
 assert.equal((await confirm(p)).status,409);assert.equal(await count(),0);
 await pool.query('UPDATE public.mat01_protected_finance SET amount=100 WHERE id=1');
 p=await check();await boot(manifest);await ready();
 assert.equal((await confirm(p)).status,409); // restart discarded staged approval
 p=await check();
 const parallel=await Promise.all([confirm(p),confirm(p)]);assert.deepEqual(parallel.map(x=>x.status).sort(),[200,409]);
 const installed=parallel.find(x=>x.status===200).body;assert.equal(installed.authority,'BLOCKED');assert.equal(installed.imported,true);assert.equal(installed.importKey,importKey);
 assert.equal(await fingerprint(),manifest.protectedSha256);
 assert.equal((await pool.query("SELECT count(*)::int n FROM public.mvp_material_imports")).rows[0].n,1);
 assert.deepEqual((await pool.query('SELECT material_id FROM public.mvp_material_identities ORDER BY material_id')).rows.map(x=>x.material_id),t.EstimatorMaterials.map(x=>x.materialId).sort());
 assert.equal((await pool.query("SELECT count(*)::int n FROM public.mvp_material_source_refs")).rows[0].n,84);
 assert.deepEqual((await pool.query("SELECT phase,fence_receipt_sha256 FROM public.mvp_material_authority")).rows,[{phase:'BLOCKED',fence_receipt_sha256:null}]);
 assert.equal((await request('/api/estimator/materials/action',{type:'material_create',requestKey:randomUUID(),payload:{name:'forbidden',baseUnit:'шт',evidenceRef:'synthetic'}})).status,409);
 const replay=await preview();assert.equal(replay.status,200,JSON.stringify(replay.body));assert.equal(replay.body.replayed,true);assert.equal(replay.body.protectedParity,true);
 assert.equal((await confirm(p)).status,409);
 await boot(manifest);await ready();assert.equal((await preview()).body.replayed,true);
 assert.equal((await pool.query("SELECT count(*)::int n FROM public.mvp_material_imports")).rows[0].n,1);
 assert.equal(await fingerprint(),manifest.protectedSha256);
 console.log('MAT01_NATIVE_REAL_HTTP_PG17_NO_SCHEMA_AUTH_CSRF_PACKET_EXPIRY_RACE_RESTART_ATOMIC_ROLLBACK_IDS_PROTECTED_RECEIPT_BLOCKED_PASS');
}finally{await stop();await pool.end();}
