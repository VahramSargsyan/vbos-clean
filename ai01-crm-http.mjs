import {createHash} from 'node:crypto';
import {Ai01Error,createAi01Crm} from './ai01-crm.mjs';
const fail=(status,code)=>{throw new Ai01Error(status,code)};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function createAi01Http({config,store,sessionValid,ownerLogin,readBody,json,afterCreate}){
 const api=createAi01Crm({config,store});
 const scope={id:config.grantId,owner:config.owner,lane:config.environment,database:config.database};
 const machineArgs=h=>{if(typeof h!=='string'||!/^Bearer [a-f0-9]{64}$/.test(h))fail(401,'GRANT_REQUIRED');return {...scope,tokenHash:createHash('sha256').update(h.slice(7)).digest('hex')}};
 async function owner(req){
  if(!sessionValid(req)||req.headers.origin!==config.origin||await ownerLogin()!==config.owner)fail(403,'OWNER_REQUIRED');
  return {sessionValid:true,sameOrigin:true,owner:config.owner};
 }
 const known=new Set(['search','draft','create','readback','approve','revoke']);
 // Rate bound admitted requests, without weakening durable grant validation.
 let since=0,count=0;
 return async(req,res,pathname)=>{
  const op=pathname.slice('/api/ai01/'.length);
  if(req.method!=='POST'||!known.has(op))fail(404,'AI01_ROUTE_NOT_FOUND');
  const header=req.headers.authorization;
  if(op==='approve'||op==='revoke'){
   const ctx=await owner(req),p=await readBody(req,16000);
   if(op==='revoke'){if(Object.keys(p).length!==0)fail(400,'INVALID_FIELDS');return json(res,200,await api.revoke(ctx))}
   const approval=await api.approve(ctx,p);
   return json(res,200,await store.saveApproval(scope,approval));
  }
  const grant=machineArgs(header);
  // Revocation and owner confirmation never share the machine rate-limit bucket.
  const now=Date.now();if(now-since>=60000){since=now;count=0}if(++count>120)fail(429,'AI01_RATE_LIMIT');
  const p=await readBody(req,16000);
  if(op==='search')return json(res,200,await api.search(header,p));
  if(op==='draft')return json(res,200,await api.draft(header,p));
  if(op==='readback')return json(res,200,await api.readback(header,p));
  if(Object.keys(p).length!==3||!Object.hasOwn(p,'card')||typeof p.requestKey!=='string'||!uuid.test(p.requestKey)||typeof p.payloadDigest!=='string'||!/^[a-f0-9]{64}$/.test(p.payloadDigest))fail(400,'INVALID_FIELDS');
  const token=await store.getApproval(grant,p.requestKey,p.payloadDigest);
  const result=await api.create(header,{card:p.card,approvalToken:token});
  if(result.requestKey!==p.requestKey)fail(502,'RECEIPT_MISMATCH');
  if(!result.replayed)await afterCreate({...p.card,requestKey:result.requestKey});
  return json(res,200,result);
 };
}
