import {createHash,sign} from 'node:crypto';
import {normalizeCalendarCommand} from './order-calendar-plan.mjs';
import {isManualScheduleOperation,normalizeManualScheduleCommand,scheduleNoteLeadId} from './manual-calendar-command-contract.mjs';
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
export function parseScheduleCommand(body,E){
 if(!body||Object.keys(body).length!==2||!Object.hasOwn(body,'schedule')||typeof body.requestId!=='string'||!V4.test(body.requestId))throw new E(400,'AI_RUNTIME_INVALID_SCHEDULE');
 const requestId=body.requestId.toLowerCase(),p=isManualScheduleOperation(body.schedule?.operation)?normalizeManualScheduleCommand(body.schedule,E):normalizeCalendarCommand(body.schedule,E),h=hash('VBOS/AI/PROD/schedule_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function runScheduleCommand({parsed,config,E,write}){
 const result=await write({...parsed.p,requestKey:parsed.requestKey});
 if(isManualScheduleOperation(parsed.p.operation)){
  const item=result?.item,cmd=parsed.p,leadId=scheduleNoteLeadId(item?.notes);
  const status=cmd.operation==='manual_complete'?'completed':cmd.operation==='manual_cancel'?'cancelled':'planned';
  if(!result?.saved||item?.source_kind!=='manual'||item.order_id||!item.id||item.revision!==(cmd.revision??0)+1||cmd.id&&item.id!==cmd.id||item.status!==status||cmd.leadId&&leadId!==cmd.leadId||cmd.date&&(item.schedule_date!==cmd.date||new Date(item.start_at).toISOString()!==new Date(cmd.date+'T'+cmd.startClock+':00+04:00').toISOString()||new Date(item.end_at).toISOString()!==new Date(cmd.date+'T'+cmd.endClock+':00+04:00').toISOString()))throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
  const receipt={version:1,contract:'AI_SCHEDULE_ITEM_RUNTIME_V1',committed:true,operation:'schedule_update',requestId:parsed.requestId,requestKey:parsed.requestKey,scheduleItemId:item.id,itemRevision:item.revision,action:cmd.operation,status:item.status,date:item.schedule_date,startAt:new Date(item.start_at).toISOString(),endAt:new Date(item.end_at).toISOString(),leadId,createdAt:new Date().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
  return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
 }
 const p=result?.plan;
 if(!result?.saved||p?.orderId!==parsed.p.orderId||p.revision!==parsed.p.revision+1)throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_SCHEDULE_RUNTIME_V1',committed:true,operation:'schedule_update',requestId:parsed.requestId,requestKey:parsed.requestKey,orderId:p.orderId,planRevision:p.revision,action:parsed.p.operation,scheduledDays:p.scheduledDays,actualDays:p.actualDays,remainingToSchedule:p.remainingToSchedule,paused:p.paused,createdAt:new Date().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
