import {createHash,sign} from 'node:crypto';
import {isMasterCreateId,normalizeMasterCreateCommand,normalizeMasterCreateRead,canonicalVoiceMasterPhone} from './master-create-command-contract.mjs';
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function parseMasterCreateCommand(body,E){
 if(!exact(body,['requestId','master'])||typeof body.requestId!=='string'||!V4.test(body.requestId))throw new E(400,'MASTER_CREATE_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeMasterCreateCommand(body.master,E),h=hash('VBOS/AI/PROD/master_create/v1:'+requestId),
 requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function runMasterCreateCommand({parsed,config,E,write}){
 const p=parsed.p,result=await write({...p,requestKey:parsed.requestKey}),r=result?.item;
 const timestamp=r?.created_at instanceof Date?r.created_at:typeof r?.created_at==='string'?new Date(r.created_at):null;
 if(!result?.saved||result.source!=='CLEAN_CRM25_MASTER'||!isMasterCreateId(r?.id)||r.source_system!=='CLEAN_NATIVE'||r.name!==p.name||r.phone!==p.phone||r.service_area!==p.serviceArea||r.status!=='active'||r.revision!==1||!timestamp||!Number.isFinite(timestamp.getTime())||r.email!==''||r.notes!==''||r.quality_tier!==''||r.messenger_type!=='none'||r.messenger_contact!=='')
  throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_MASTER_CREATE_V1',committed:true,operation:'master_create',requestId:parsed.requestId,requestKey:parsed.requestKey,masterId:r.id,revision:r.revision,action:'create',status:'active',createdAt:timestamp.toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
/* Guard by runtime owner scope before calling. No PII beyond a minimal exact lookup; no pricing or rates. */
export async function readMasterCreate(pool,input,E){
 const p=normalizeMasterCreateRead(input,E);let phone='';
 try{phone=canonicalVoiceMasterPhone(p.query,E);}catch{}
 const rows=(await pool.query(
  "SELECT id,name,status,service_area FROM public.mvp_crm_masters WHERE id::text=lower($1) OR strpos(lower(name),lower($1))>0 OR ($2<>'' AND phone<>'' AND public.mvp_crm_phone_canonical(phone)=public.mvp_crm_phone_canonical($2::text)) ORDER BY CASE WHEN id::text=lower($1) THEN 0 WHEN lower(name)=lower($1) THEN 1 ELSE 2 END,name,id LIMIT 11",[p.query,phone])).rows;
 return {operation:p.operation,masters:rows.slice(0,10).map(r=>({masterId:r.id,name:r.name,status:r.status,serviceArea:r.service_area})),truncated:rows.length>10};
}
