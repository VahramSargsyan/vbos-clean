import {createHash,sign} from 'node:crypto';
import {isWorkerCreateId,normalizeWorkerCreateCommand,normalizeWorkerCreateRead,workerNameDuplicateKey,workerPhoneDuplicateKey,workerPhoneMatchKey} from './worker-create-command-contract.mjs';
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
export function parseWorkerCreateCommand(body,E){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||!Object.hasOwn(body,'requestId')||!Object.hasOwn(body,'worker')||typeof body.requestId!=='string'||!V4.test(body.requestId))throw new E(400,'WORKER_CREATE_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeWorkerCreateCommand(body.worker,E),h=hash('VBOS/AI/PROD/worker_create/v1:'+requestId);
 const requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function runWorkerCreateCommand({parsed,config,E,write}){
 const p=parsed.p,result=await write({...p,requestKey:parsed.requestKey}),r=result?.item;
 const ts=r?.created_at instanceof Date?r.created_at:typeof r?.created_at==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(r.created_at)?new Date(r.created_at):null;
 if(!result?.saved||!isWorkerCreateId(r?.id)||r.name!==p.name||r.phone!==p.phone||r.phone_key!==workerPhoneDuplicateKey(p.phone)||r.role_title!==p.roleTitle||r.status!=='active'||r.revision!==1||r.notes!==''||!ts||!Number.isFinite(ts.getTime()))throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_WORKER_CREATE_RUNTIME_V1',committed:true,operation:'worker_create',requestId:parsed.requestId,requestKey:parsed.requestKey,workerId:r.id,name:r.name,roleTitle:r.role_title,status:r.status,revision:r.revision,createdAt:ts.toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}

/* Invoke only after server identity + worker_create grant validation; no phone or notes returned. */
export async function readWorkerCreate(pool,input,E){
 const p=normalizeWorkerCreateRead(input,E),nameKey=workerNameDuplicateKey(p.query),isPhone=/^\+?[\d\s().-]+$/.test(p.query)&&workerPhoneDuplicateKey(p.query).length>=7&&workerPhoneDuplicateKey(p.query).length<=20,phoneKey=isPhone?workerPhoneMatchKey(p.query):'';
 const rows=(await pool.query('SELECT id,name,role_title,status,phone_key FROM public.mvp_workers ORDER BY name,id')).rows;
 const results=rows.filter(r=>r.id===p.query.toLowerCase()||workerNameDuplicateKey(r.name).includes(nameKey)||phoneKey&&workerPhoneMatchKey(r.phone_key)===phoneKey);
 const rank=r=>r.id===p.query.toLowerCase()?0:workerNameDuplicateKey(r.name)===nameKey||phoneKey&&workerPhoneMatchKey(r.phone_key)===phoneKey?1:2;
 results.sort((a,b)=>rank(a)-rank(b));
 return {operation:p.operation,workers:results.slice(0,10).map(r=>({workerId:r.id,name:r.name,roleTitle:r.role_title,status:r.status})),truncated:results.length>10};
}
