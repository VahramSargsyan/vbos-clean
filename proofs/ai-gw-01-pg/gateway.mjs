// AI-GW-01 isolated synthetic proof, not VBOS application or production auth.
import http from 'node:http';
import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const ROUTE='/proof/v1/services/search';
export const SCOPE='services:read';
export const OWNER='synthetic-owner';
const HEX=/^[a-f0-9]{64}$/;
export const digest=s=>createHash('sha256').update(s).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&HEX.test(a)&&HEX.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
export function signature(key,{owner,scope,ts,credential}){
  return createHmac('sha256',key).update(JSON.stringify(['POST',ROUTE,owner,scope,ts,digest(credential)])).digest('hex');
}
export function parseState(raw){
  const s=JSON.parse(raw);
  if(!s||s.schema!==1||!Number.isSafeInteger(s.revision)||s.revision<1||typeof s.enabled!=='boolean'||!Array.isArray(s.credentials)||s.credentials.length>16)throw Error('invalid-authority');
  const ids=new Set(),hashes=new Set();
  for(const c of s.credentials){
    if(!c||typeof c.id!=='string'||!/^[a-z0-9-]{1,40}$/.test(c.id)||typeof c.hash!=='string'||!HEX.test(c.hash)||!['active','revoked'].includes(c.status)||c.owner!==OWNER||c.scope!==SCOPE||!Number.isSafeInteger(c.expiresAt)||ids.has(c.id)||hashes.has(c.hash))throw Error('invalid-authority');
    ids.add(c.id);hashes.add(c.hash);
  }
  return s;
}
// No implicit fallback. File provider is local-only; on Render it is rejected.
// Render env provider has rollout-bound semantics, NOT live central revocation.
export function provider(env=process.env){
  if(env.AI_PROOF_STATE_FILE){
    if(env.RENDER==='true'||env.RENDER_SERVICE_ID)throw Error('file-authority-forbidden-on-render');
    if(env.AI_PROOF_STATE!==undefined)throw Error('ambiguous-authority');
    return ()=>parseState(readFileSync(env.AI_PROOF_STATE_FILE,'utf8'));
  }
  return ()=>parseState(env.AI_PROOF_STATE);
}
export function createGateway({readState,signingKey,now=()=>Date.now(),audit=()=>{}}){
  const instance=randomUUID();let handlerEntries=0; let highRevision=0;let lastStateHash=null;
  const revoked=new Set();
  const reply=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));};
  const log=(event)=>{try{audit(event)}catch{}};
  // After the asynchronous authority snapshot returns, no await before handler entry.
  // A later snapshot already observed by this process fences delayed older reads.
  // In-flight requests whose snapshot preceded a revocation are not retroactively cancelled; requests admitted before
  // a revocation are not retroactively cancelled; no real writes in this proof.
  return http.createServer({requestTimeout:5000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
    const requestId=randomUUID();let revision=null;
    const deny=(status,code)=>{log({event:'denial',requestId,instance,revision,code,handlerEntries});return reply(res,status,{requestId,instance,revision,code,handlerEntries,databaseWrites:0});};
    if(req.url==='/healthz'&&req.method==='GET')return reply(res,200,{status:'SYNTHETIC_ONLY',instance});
    if(req.url!==ROUTE)return deny(404,'NOT_FOUND');
    if(req.method!=='POST')return deny(405,'METHOD_DENIED');
    if(req.headers['content-length']&&req.headers['content-length']!=='0'||req.headers['transfer-encoding'])return deny(400,'BODY_DENIED');
    let state;
    try{
      state=await readState();revision=state.revision;
      const h=digest(JSON.stringify(state));
      if(revision<highRevision||(revision===highRevision&&lastStateHash!==null&&lastStateHash!==h))throw Error('stale-or-inconsistent-authority');
      for(const c of state.credentials)if(c.status==='active'&&revoked.has(c.hash))throw Error('resurrection');
      for(const c of state.credentials)if(c.status==='revoked')revoked.add(c.hash);
      highRevision=revision;lastStateHash=h;
    }catch{return deny(503,'AUTHORITY_UNAVAILABLE');}
    if(!state.enabled)return deny(503,'INTEGRATION_DISABLED');
    if(typeof signingKey!=='string'||!HEX.test(signingKey))return deny(503,'SIGNING_AUTHORITY_UNAVAILABLE');
    const a=req.headers.authorization??'';
    const m=/^Bearer ([a-f0-9]{64})$/.exec(a);
    if(!m)return deny(401,'CREDENTIAL_DENIED');
    const credential=m[1],hash=digest(credential);
    const c=state.credentials.find(x=>equal(x.hash,hash));
    if(!c||c.status!=='active'||c.expiresAt<=now())return deny(401,'CREDENTIAL_DENIED');
    const owner=req.headers['x-proof-owner'],scope=req.headers['x-proof-scope'],ts=req.headers['x-proof-ts'];
    const sig=req.headers['x-proof-signature'];
    if(owner!==c.owner||scope!==c.scope||typeof ts!=='string'||!/^\d{13}$/.test(ts)||Math.abs(now()-Number(ts))>30000||!equal(sig,signature(signingKey,{owner,scope,ts,credential})))return deny(403,'PRINCIPAL_OR_SCOPE_DENIED');
    // This counter increments ONLY on actual entry into the synthetic handler.
    const syntheticHandler=()=>{handlerEntries++;return [{serviceId:'SYNTHETIC-001',name:'Synthetic service'}];};
    const rows=syntheticHandler();
    log({event:'handler-entry',requestId,instance,revision,handlerEntries});
    return reply(res,200,{requestId,instance,revision,code:'ACCEPTED',handlerEntries,databaseWrites:0,rows});
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=createGateway({readState:provider(),signingKey:process.env.AI_PROOF_SIGNING_KEY,audit:e=>console.log(JSON.stringify(e))});
  server.listen(Number(process.env.PORT||8080),process.env.RENDER==='true'||process.env.RENDER_SERVICE_ID?'0.0.0.0':'127.0.0.1',()=>console.log(JSON.stringify({event:'listening',port:server.address().port})));
}
