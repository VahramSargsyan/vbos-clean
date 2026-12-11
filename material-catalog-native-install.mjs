// Release-specific, transient, owner-supervised MAT-01 install only.
import {randomBytes} from 'node:crypto';
import {prepareMaterialSnapshot,executeNativeMaterialImport,verifyNativeInstalled,snapshotManifest} from './material-catalog-import.mjs';
import {privatePacketDigest} from './material-catalog-private-guard.mjs';
import {nativeHash,nativePolicy,requireNativePolicy,nativeProtectedPreview,openNativePool,nativeBoundary} from './material-catalog-native-policy.mjs';
const error=(status,code)=>Object.assign(Error('MAT01_NATIVE_'+code),{status});
// Fixed server-side reason vocabulary only. Never log raw exceptions, URLs,
// manifest contents, digests, filenames, environment values or owner secrets.
const policyReasons=new Set(['MANIFEST','TARGET','EXPIRY','SOURCE_DIRTY','SOURCE_GIT_UNAVAILABLE','RELEASE_DISABLED','MANIFEST_PIN','RELEASE_TARGET','RENDER_COMMIT','CONNECTION','CONNECTION_OPTIONS','SYNTHETIC_TARGET','PROVIDER_TARGET']);
export function nativePolicyFailureReason(e){
 const message=typeof e?.message==='string'?e.message:'';
 const prefix='MAT01_NATIVE_',code=message.startsWith(prefix)?message.slice(prefix.length):'';
 return policyReasons.has(code)?code:'UNKNOWN';
}
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const need=(ok,status,code)=>{if(!ok)throw error(status,code);};
export function parseNativePacket(text,policy){
 need(typeof text==='string'&&Buffer.byteLength(text,'utf8')<=1024*1024&&text.isWellFormed(),400,'PACKET_SIZE');
 const match=/^\uFEFF?MAT01_PRIVATE_DRAFT_V1\r?\nSHA256=([a-f0-9]{64})\r?\n([\s\S]+)$/.exec(text);
 need(match&&nativeHash(match[2])===match[1]&&match[1]===policy.m.envelopeSha256,409,'PACKET_DIGEST');
 let envelope;try{envelope=JSON.parse(match[2]);}catch{throw error(400,'PACKET_JSON');}
 need(exact(envelope,['format','releaseAuthorized','sourceCommit','snapshot','manifest','approval','reconciliation','rawGoogle','rawSupabase','googleSequenceHeaders','googleSequenceRows','ownerEvidence'])&&envelope.format==='MAT01_PRIVATE_DRAFT_V1'&&envelope.releaseAuthorized===false&&typeof envelope.sourceCommit==='string'&&/^[a-f0-9]{40}$/.test(envelope.sourceCommit),400,'PACKET_FORMAT');
 const packet={snapshot:envelope.snapshot,approval:envelope.approval,importKey:policy.m.importKey};
 need(policy.synthetic?packet.snapshot?.sourceSystem==='SYNTHETIC':['LEGACY_GOOGLE','LEGACY_SUPABASE'].includes(packet.snapshot?.sourceSystem),409,'SOURCE_KIND');
 const prepared=prepareMaterialSnapshot(packet.snapshot,packet.approval);
 // Manifest comparison is by key and scalar value; property order is not evidence.
 const actual=snapshotManifest(packet.snapshot.tables);
 need(Object.keys(actual).length===Object.keys(envelope.manifest??{}).length&&Object.entries(actual).every(([k,v])=>envelope.manifest[k]&&Object.keys(v).length===Object.keys(envelope.manifest[k]).length&&Object.entries(v).every(([f,x])=>envelope.manifest[k][f]===x)),409,'SOURCE_MANIFEST');
 return {packet,packetDigest:privatePacketDigest(packet),sourceSystem:prepared.sourceSystem,asOf:prepared.asOf,sourceCommit:envelope.sourceCommit,bodySha256:match[1]};
}
export function createNativeInstaller({connectionString,verifyPassword,clock=Date.now}){
 let staged=null,timer=null,busy=false,unknown=false,attempts=0,attemptWindow=0;
 function clear(){staged=null;if(timer)clearTimeout(timer);timer=null;}
 function policy(){
  try{const p=nativePolicy(connectionString);need(p,503,'RELEASE_DISABLED');return p;}
  catch(e){console.warn('MAT01_NATIVE_POLICY_BLOCKED',nativePolicyFailureReason(e));if(e.status)throw e;throw error(503,'RELEASE_UNAVAILABLE');}
 }
 function expire(){if(staged&&staged.expiresAt<=clock())clear();}
 function sameSession(s,session,owner){return s?.sessionHash===nativeHash(session)&&s.owner===owner;}
 async function status(){const p=policy();try{return await nativeProtectedPreview(connectionString,p);}catch{throw error(409,'PREFLIGHT_BLOCKED');}}
 async function preview({body,session,owner}){
  const p=policy();expire();
  need(!busy,409,'BUSY');need(exact(body,['text'])&&typeof session==='string'&&typeof owner==='string'&&owner,400,'REQUEST');
  clear();busy=true;
  try{
   const parsed=parseNativePacket(body.text,p);
   const state=await nativeProtectedPreview(connectionString,p);
   if(state.installed){const verified=await verifyNativeInstalled({packet:parsed.packet,policy:p,connectionString});unknown=false;return verified;}
   unknown=false;
   const expiresAt=Math.min(Date.parse(p.m.expiresAt),clock()+300000);
   const challenge=randomBytes(32).toString('hex');
   const manifest={sourceCommit:p.sourceCommit,sourcePacketCommit:parsed.sourceCommit,packetSha256:parsed.packetDigest,envelopeSha256:parsed.bodySha256,target:p.m.target,importKey:p.m.importKey,protectedSha256:p.m.protectedSha256,recoveryReceiptSha256:p.m.recoveryReceiptSha256,fenceReceiptSha256:p.m.fenceReceiptSha256,expiresAt:new Date(expiresAt).toISOString(),action:'MAT01_INSTALL_BLOCKED'};
   const previewDigest=privatePacketDigest(manifest);
   staged={...parsed,policy:p,challenge,previewDigest,sessionHash:nativeHash(session),owner,expiresAt};
   timer=setTimeout(clear,Math.max(0,expiresAt-clock()));timer.unref();
   return {state:'preview',challenge,previewDigest,manifest,sourceSystem:parsed.sourceSystem,asOf:parsed.asOf,counts:{historical:29,canonical:28,refs:84},authority:'BLOCKED'};
  }catch(e){if(e.status)throw e;throw error(409,'PREFLIGHT_BLOCKED');}finally{busy=false;}
 }
 async function confirm({body,session,owner}){
  const p=policy();expire();
  need(!busy&&!unknown,409,'RECHECK_REQUIRED');
  need(exact(body,['challenge','previewDigest','password'])&&typeof body.password==='string'&&body.password.length>0&&body.password.length<=200,400,'REQUEST');
  const s=staged;
  need(s&&sameSession(s,session,owner)&&body.challenge===s.challenge&&body.previewDigest===s.previewDigest&&s.policy.manifestSha256===p.manifestSha256&&s.policy.sourceCommit===p.sourceCommit,409,'CONFIRMATION');
  // Consume before any await; even bad password requires a new preview.
  clear();busy=true;
  try{
   const now=clock();if(now-attemptWindow>=60000){attemptWindow=now;attempts=0;}
   need(attempts<6,429,'RATE_LIMIT');
   attempts++;
   const pool=openNativePool(connectionString,p);let c,ok=false;
   try{
    c=await pool.connect();await nativeBoundary(c,p);
    const rows=(await c.query("SELECT setting_key,setting_value FROM public.mvp_settings WHERE setting_key IN ('owner_login','password_hash')")).rows;
    const values=Object.fromEntries(rows.map(x=>[x.setting_key,x.setting_value]));
    ok=values.owner_login===owner&&typeof values.password_hash==='string'&&verifyPassword(body.password,values.password_hash);
   }finally{if(c)c.release();await pool.end();}
   need(ok,403,'OWNER_PASSWORD');
   attempts=0;
   const assertOwnerApproval=(next,digest)=>clock()<s.expiresAt&&next.manifestSha256===s.policy.manifestSha256&&next.sourceCommit===s.policy.sourceCommit&&digest===s.packetDigest;
   need(assertOwnerApproval(requireNativePolicy(connectionString,p),s.packetDigest),409,'EXPIRED');
   unknown=true;
   const result=await executeNativeMaterialImport({packet:s.packet,policy:p,connectionString,assertOwnerApproval});
   unknown=false;return {state:'installed',importKey:p.m.importKey,authority:'BLOCKED',...result};
  }catch(e){if(e.status)throw e;throw error(409,'RESULT_UNKNOWN_RECHECK');}finally{busy=false;}
 }
 return {status,preview,confirm};
}
