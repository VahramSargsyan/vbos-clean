// AI01 first production pilot: one explicit, payload-bound client-create only.
// Disabled by default; no generic dispatcher, finance, read API or DB credentials for AI.
import {createHash,createPrivateKey,createPublicKey,sign,timingSafeEqual} from 'node:crypto';
export const assistantClientPath='/api/assistant/client-create';
const fields={name:160,phone:60,email:200,address:500,notes:5000};
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hex64=/^[0-9a-f]{64}$/;
const hash=v=>createHash('sha256').update(v).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function pilotPermit(env,now=Date.now(),scope='client'){
 if(!['client','worklog','lead','object','order'].includes(scope))return null;
 const prefix='AI_'+scope.toUpperCase()+'_CREATE_PILOT_';
 const p=k=>env[prefix+k];
 if(p('ENABLED')!=='true')return null;
 let db;try{db=new URL(env.DATABASE_URL);}catch{return null;}
 if(!['postgres:','postgresql:'].includes(db.protocol))return null;
 const local=env.NODE_ENV==='test'&&env.MVP_DATABASE_SSL==='disable'&&db.hostname==='127.0.0.1'&&db.pathname===(['client','worklog'].includes(scope)?'/vbos_ai_'+scope+'_prod_ci':'/vbos_ai_crm_create_ci')&&env.ALLOWED_ORIGIN?.startsWith('http://127.0.0.1:');
 const production=env.NODE_ENV!=='test'&&env.MVP_DATABASE_SSL!=='disable'&&env.RENDER_EXTERNAL_URL==='https://vbos-clean-mvp-2026.onrender.com'&&env.ALLOWED_ORIGIN===env.RENDER_EXTERNAL_URL&&db.pathname==='/vbos_mvp_clean'&&db.hostname.endsWith('.neon.tech');
 if(!local&&!production)return null;
 if(!hex64.test(p('DB_HOST_SHA256')||'')||!equal(hash(db.hostname),p('DB_HOST_SHA256')))return null;
 const release=p('RELEASE'),requestId=p('REQUEST_ID'),start=Number(p('START_MS')),end=Number(p('END_MS'));
 if(!/^[0-9a-f]{40}$/.test(release??'')||env.RENDER_GIT_COMMIT!==release||!uuid4.test(requestId??'')||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||end-start>1800000||now<start||now>=end)return null;
 for(const k of ['TOKEN_SHA256','PAYLOAD_SHA256','OWNER_SHA256','DB_ROLE_SHA256'])if(!hex64.test(p(k)||''))return null;
 let privateKey,publicKey;try{privateKey=createPrivateKey({key:Buffer.from(p('SIGNING_PKCS8_B64')||'','base64'),format:'der',type:'pkcs8'});if(privateKey.asymmetricKeyType!=='ed25519')return null;publicKey=createPublicKey(privateKey).export({type:'spki',format:'der'});}catch{return null;}
 return {scope,local,database:db.pathname.slice(1),release,requestId:requestId.toLowerCase(),start,end,tokenDigest:p('TOKEN_SHA256'),payloadDigest:p('PAYLOAD_SHA256'),ownerDigest:p('OWNER_SHA256'),roleDigest:p('DB_ROLE_SHA256'),privateKey,keyId:hash(publicKey)};
}
export function authorizePilotClient(req,permit,AppError,now=Date.now()){
 if(!permit||now<permit.start||now>=permit.end)throw new AppError(404,'AI_CLIENT_CREATE_DISABLED');
 if(req.method!=='POST')throw new AppError(405,'AI_CLIENT_CREATE_POST_ONLY');
 if(req.headers.origin!==undefined||req.headers.cookie!==undefined)throw new AppError(403,'AI_CLIENT_CREATE_SERVER_ONLY');
 const a=req.headers.authorization;
 if(typeof a!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(a)||!equal(hash(a.slice(7)),permit.tokenDigest))throw new AppError(401,'AI_CLIENT_CREATE_UNAUTHORIZED');
}
export function parsePilotClient(body,AppError){
 const bad=()=>new AppError(400,'AI_CLIENT_CREATE_INVALID_INPUT');
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['requestId','client'].includes(k))||typeof body.requestId!=='string'||!uuid4.test(body.requestId))throw bad();
 const c=body.client;
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!Object.hasOwn(fields,k)))throw bad();
 const p={};for(const [k,max] of Object.entries(fields)){
  if(c[k]!==undefined&&typeof c[k]!=='string')throw bad();p[k]=(c[k]??'').trim();
  if(p[k].length>max||/\p{Cc}/u.test(p[k]))throw bad();
 }
 if(!p.name)throw bad();
 const requestId=body.requestId.toLowerCase();
 const b=Buffer.from(hash('VBOS/AI/PROD/client_create/v1:'+requestId),'hex').subarray(0,16);b[6]=(b[6]&15)|0x40;b[8]=(b[8]&63)|0x80;
 const hex=b.toString('hex'),requestKey=hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function runPilotClient({body,permit,AppError,pool,createClient}){
 if(permit.scope!=='client')throw new AppError(403,'AI_CLIENT_CREATE_SCOPE');
 const {requestId,p,requestKey,payloadDigest}=parsePilotClient(body,AppError);
 if(requestId!==permit.requestId||!equal(payloadDigest,permit.payloadDigest))throw new AppError(403,'AI_CLIENT_CREATE_REQUEST_NOT_AUTHORIZED');
 // Synthetic local test never admits actual customer fields; production is explicitly bound to an approved payload.
 if(permit.local&&(!p.name.startsWith('AI TEST ')||(p.email&&!/^[a-z0-9._+-]+@example\.invalid$/i.test(p.email))||(p.address&&!p.address.startsWith('TEST '))))throw new AppError(400,'AI_CLIENT_CREATE_LOCAL_SYNTHETIC_ONLY');
 if(!permit.local&&p.name.startsWith('AI TEST '))throw new AppError(400,'AI_CLIENT_CREATE_SYNTHETIC_ON_PROD');
 const target=(await pool.query("SELECT current_database() db,current_user actor,session_user login,(SELECT setting_value FROM public.mvp_settings WHERE setting_key='owner_login') owner,clock_timestamp() now")).rows[0];
 const now=+new Date(target?.now);
 if(!target||target.db!==permit.database||target.actor!==target.login||!target.owner||!equal(hash(target.actor),permit.roleDigest)||!equal(hash(target.owner),permit.ownerDigest)||now<permit.start||now>=permit.end)throw new AppError(403,'AI_CLIENT_CREATE_TARGET');
 // The only callable writer is the app's existing native duplicate-guarded client create.
 let result;try{result=await createClient({...p,requestKey});}catch(e){if(e instanceof AppError&&e.status===409)throw new AppError(409,'AI_CLIENT_CREATE_CONFLICT');throw e;}
 const item=result?.item;
 if(!result?.saved||!item?.id||!item.created_at||item.request_key!==requestKey)throw new AppError(503,'AI_CLIENT_CREATE_NOT_CONFIRMED');
 if(Object.keys(fields).some(k=>(item[k]??'')!==p[k]))throw new AppError(409,'AI_CLIENT_CREATE_REQUEST_CONFLICT');
 const receipt={version:1,contract:permit.local?'AI_DIRECT_PROD_CI_V1':'AI_DIRECT_PROD_PILOT_V1',committed:true,operation:'client_create',requestId,requestKey,clientId:item.id,createdAt:new Date(item.created_at).toISOString(),release:permit.release,payloadDigest,keyId:permit.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),permit.privateKey).toString('base64')};
}
