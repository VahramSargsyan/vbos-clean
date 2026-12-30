import {createHash,sign} from 'node:crypto';
import {normalizeA1Command} from './a1-command-contract.mjs';
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
export function parseA1Command(body,E){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||typeof body.requestId!=='string'||!V4.test(body.requestId)||!Object.hasOwn(body,'a1'))throw new E(400,'A1_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeA1Command(body.a1,E),h=hash('VBOS/AI/PROD/a1_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function runA1Command({parsed,config,E,write}){
 const p=parsed.p,result=await write({...p,requestKey:parsed.requestKey}),r=result?.item;
 const status=p.operation==='create'?'open':'completed',outcome=p.operation==='create'?'':p.outcome;
 if(!result?.saved||r?.id!=='DA1-'+p.date||r.date!==p.date||r.revision!==p.revision+1||r.status!==status||r.outcome!==outcome||p.operation==='create'&&(r.goal!==p.goal||r.reason!==p.reason||r.notes!==p.notes)||p.operation==='complete'&&r.outcome_note!==p.outcomeNote)throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_A1_RUNTIME_V1',committed:true,operation:'a1_update',requestId:parsed.requestId,requestKey:parsed.requestKey,a1Id:r.id,date:r.date,revision:r.revision,action:p.operation,status:r.status,outcome:r.outcome,createdAt:new Date().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
