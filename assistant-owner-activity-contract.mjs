import {createHash,sign} from 'node:crypto';
import {normalizeOwnerActivityCommand,ownerNowLocal} from './owner-activity-command-contract.mjs';
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
export function parseOwnerActivityCommand(body,E){
 if(!body||Object.keys(body).length!==2||typeof body.requestId!=='string'||!V4.test(body.requestId)||!Object.hasOwn(body,'owner_activity'))throw new E(400,'OWNER_ACTIVITY_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeOwnerActivityCommand(body.owner_activity,E),h=hash('VBOS/AI/PROD/owner_activity_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function runOwnerActivityCommand({parsed,config,E,write}){
 const p={...parsed.p},now=ownerNowLocal();
 if(p.operation==='start'&&!p.startTime)p.startTime=now;
 if(p.operation==='stop'&&!p.endTime)p.endTime=now;
 if([p.startTime,p.endTime].some(t=>t&&t>now))throw new E(400,'OWNER_ACTIVITY_FUTURE_TIME');
 // Preserve native idempotency, revision and midnight split; no archive command.
 const result=await write({...p,requestKey:parsed.requestKey}),r=result?.item;
 if((p.leadId!==undefined&&(p.leadId===null?(r?.related_entity_id!==null||r?.related_entity_type!==''):(r?.related_entity_id!==p.leadId||r?.related_entity_type!=='Lead')))||!result?.saved||!r?.id||!Number.isInteger(r.revision)||(p.id&&(r.id!==p.id||r.revision!==p.revision+1))||(p.operation==='start'&&(r.status!=='active'||r.revision!==1))||(p.operation==='stop'&&r.status!=='completed'))throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_OWNER_ACTIVITY_RUNTIME_V1',committed:true,operation:'owner_activity_update',requestId:parsed.requestId,requestKey:parsed.requestKey,activityId:r.id,revision:r.revision,action:p.operation,status:r.status,startAt:new Date(r.start_at).toISOString(),endAt:r.end_at?new Date(r.end_at).toISOString():null,durationMinutes:r.duration_minutes??null,totalDurationMinutes:result.totalDurationMinutes??r.duration_minutes??null,splitCount:result.splitCount??0,createdAt:new Date().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
