// Single exact owner-authorized WorkLog, separate from the client permission.
import {createHash,sign,timingSafeEqual} from 'node:crypto';
import {readWorkLogServiceReferences} from './worklog-service-source.mjs';
import {pilotPermit,authorizePilotClient} from './assistant-client-create-pilot.mjs';
export const assistantWorkLogPath='/api/assistant/worklog-create';
export const workLogPilotPermit=(env,now=Date.now())=>pilotPermit(env,now,'worklog');
export const authorizeWorkLogPilot=authorizePilotClient;
const uuidRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuidV4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=v=>createHash('sha256').update(v).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const actions=['MOUNT','INSTALL','DISMANTLE','CONNECT','REPAIR','DIAGNOSE','PREPARE','CLEANUP','LOGISTICS','OTHER'];
const modes=['OWNER','WORKER','JOINT'];
const gaps=['','lunch','materials','tool','chasing','waiting','call','helper','project','reschedule','coordination','travel','coffee','other'];
const texts={location:300,category:200,serviceId:100,unit:30,workDetail:2000,lossReason:300,reworkReason:300,comment:5000,notes:5000};
const mandatory=['orderId','dayDate','startClock','endClock','performerMode','location','category','actionCode','serviceId','quantity','unit','complexity','lossMinutes','reworkStatus'];
const allowed=[...mandatory,...Object.keys(texts),'workerId','points','nodes','meters','reworkMinutes','gapReason'];
function clockMin(t){return Number(t.slice(0,2))*60+Number(t.slice(3,5));}
export function parseWorkLogPilot(body,E){
 const bad=()=>new E(400,'AI_WORKLOG_INVALID_OR_MISSING_FACT');
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['requestId','work'].includes(k))||typeof body.requestId!=='string'||!uuidV4.test(body.requestId))throw bad();
 const w=body.work;if(!w||typeof w!=='object'||Array.isArray(w)||Object.keys(w).some(k=>!allowed.includes(k))||mandatory.some(k=>!Object.hasOwn(w,k)))throw bad();
 const txt=k=>{const v=w[k]??'';if(typeof v!=='string'||v.length>(texts[k]??80)||/\p{Cc}/u.test(v))throw bad();return v.trim();};
 const id=k=>{const v=txt(k);if(!uuidRe.test(v))throw bad();return v.toLowerCase();};
 const date=txt('dayDate'),start=txt('startClock'),end=txt('endClock');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||clockMin(end)<=clockMin(start))throw bad();
 const mode=txt('performerMode'),action=txt('actionCode'),r=txt('reworkStatus'),gap=txt('gapReason');
 if(!modes.includes(mode)||!actions.includes(action)||!['no','yes','disputed'].includes(r)||!gaps.includes(gap))throw bad();
 if(mode==='OWNER'&&txt('workerId'))throw bad();
 const num=(k,{min=0,max=99999999999,integer=false,optional=false}={})=>{const v=w[k];if(optional&&(v===undefined||v===null||v===''))return null; if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v))||(!integer&&Number(v.toFixed(3))!==v))throw bad();return v;};
 const elapsed=clockMin(end)-clockMin(start),loss=num('lossMinutes',{max:elapsed-1,integer:true});
 const reworkMinutes=r==='no'?0:num('reworkMinutes',{max:elapsed,integer:true});
 if(r==='no'&&w.reworkMinutes!==undefined&&w.reworkMinutes!==0)throw bad();
 const p={orderId:id('orderId'),dayDate:date,startClock:start,endClock:end,performerMode:mode,workerId:mode==='OWNER'?'':id('workerId'),location:txt('location'),category:txt('category'),actionCode:action,serviceId:txt('serviceId'),quantity:num('quantity',{min:0.001}),unit:txt('unit'),complexity:num('complexity',{min:1,max:5,integer:true}),lossMinutes:loss,lossReason:txt('lossReason'),reworkStatus:r,reworkReason:txt('reworkReason'),reworkMinutes,gapReason:gap,workDetail:txt('workDetail'),points:num('points',{optional:true}),nodes:num('nodes',{optional:true}),meters:num('meters',{optional:true}),comment:txt('comment'),notes:txt('notes')};
 if(!p.location||!p.category||!p.serviceId||!p.unit||(loss>0)!==Boolean(p.lossReason)||(r!=='no')!==Boolean(p.reworkReason))throw bad();
 for(const k of ['points','nodes','meters'])if(p[k]!==null&&Number(p[k].toFixed(2))!==p[k])throw bad();
 const requestId=body.requestId.toLowerCase(),b=Buffer.from(hash('VBOS/AI/PROD/worklog_create/v1:'+requestId),'hex').subarray(0,16);b[6]=(b[6]&15)|0x40;b[8]=(b[8]&63)|0x80;
 const h=b.toString('hex'),requestKey=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
 return {requestId,requestKey,p,payloadDigest:hash(JSON.stringify(p)),elapsed};
}
export async function runWorkLogPilot({body,permit,AppError,pool,createWorkLog}){
 if(permit.scope!=='worklog')throw new AppError(403,'AI_WORKLOG_CREATE_SCOPE');
 const {requestId,requestKey,p,payloadDigest,elapsed}=parseWorkLogPilot(body,AppError);
 if(requestId!==permit.requestId||!equal(payloadDigest,permit.payloadDigest))throw new AppError(403,'AI_WORKLOG_REQUEST_NOT_AUTHORIZED');
 if(permit.local&&!p.location.startsWith('AI TEST '))throw new AppError(400,'AI_WORKLOG_LOCAL_SYNTHETIC_ONLY');
 if(!permit.local&&p.location.startsWith('AI TEST '))throw new AppError(400,'AI_WORKLOG_SYNTHETIC_ON_PROD');
 const target=(await pool.query("SELECT current_database() db,current_user actor,session_user login,(SELECT setting_value FROM public.mvp_settings WHERE setting_key='owner_login') owner,clock_timestamp() now")).rows[0];
 const now=+new Date(target?.now);
 if(!target||target.db!==permit.database||target.actor!==target.login||!target.owner||!equal(hash(target.actor),permit.roleDigest)||!equal(hash(target.owner),permit.ownerDigest)||now<permit.start||now>=permit.end)throw new AppError(403,'AI_WORKLOG_TARGET');
 if(!permit.local){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Yerevan',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));const today=parts.year+'-'+parts.month+'-'+parts.day;if(p.dayDate>today||(p.dayDate===today&&p.endClock>parts.hour+':'+parts.minute))throw new AppError(400,'AI_WORKLOG_FUTURE_FACT');}
 const catalog=await readWorkLogServiceReferences(pool,AppError);
 const service=catalog.rows?.find(x=>x.status==='active'&&x.service_id===p.serviceId&&String(x.category).trim()===p.category&&x.action_code===p.actionCode);
 if(catalog.unavailable||!service||typeof service.service_name!=='string'||!service.service_name.trim()||service.service_name.trim().length>180)throw new AppError(409,'AI_WORKLOG_SERVICE_NOT_VERIFIED');
 const result=await createWorkLog({...p,workType:service.service_name.trim(),requestKey});
 const item=result?.item,detail=item?.detail;
 if(!result?.saved||!item?.id||!item.created_at||item.request_key!==requestKey||item.order_id!==p.orderId||String(item.day_date).slice(0,10)!==p.dayDate||!detail||detail.service_id!==p.serviceId||detail.location!==p.location||detail.performer_mode!==p.performerMode||(detail.worker_id??'')!==p.workerId||String(detail.start_clock).slice(0,5)!==p.startClock||String(detail.end_clock).slice(0,5)!==p.endClock||Number(item.minutes)!==elapsed||Number(item.quantity)!==p.quantity||item.unit!==p.unit||Number(detail.loss_minutes)!==p.lossMinutes||Number(detail.clean_minutes)!==elapsed-p.lossMinutes)throw new AppError(503,'AI_WORKLOG_NOT_CONFIRMED');
 const receipt={version:1,contract:permit.local?'AI_WORKLOG_PROD_CI_V1':'AI_WORKLOG_PROD_PILOT_V1',committed:true,operation:'work_log_full_create',requestId,requestKey,workLogId:item.id,orderId:p.orderId,serviceId:p.serviceId,dayDate:p.dayDate,minutes:elapsed,quantity:p.quantity,unit:p.unit,createdAt:new Date(item.created_at).toISOString(),release:permit.release,payloadDigest,keyId:permit.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),permit.privateKey).toString('base64')};
}
