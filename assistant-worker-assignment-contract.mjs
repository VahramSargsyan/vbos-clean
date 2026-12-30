import {createHash,sign} from 'node:crypto';
import {isWorkerAssignmentId,normalizeWorkerAssignmentCommand,normalizeWorkerAssignmentRead} from './worker-assignment-command-contract.mjs';
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=s=>createHash('sha256').update(s).digest('hex');
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function parseWorkerAssignmentCommand(body,E){
 if(!exact(body,['requestId','workerAssignment'])||typeof body.requestId!=='string'||!V4.test(body.requestId))throw new E(400,'WORKER_ASSIGNMENT_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeWorkerAssignmentCommand(body.workerAssignment,E);
 const h=hash('VBOS/AI/PROD/worker_assignment_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
const dayFormat=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Yerevan',year:'numeric',month:'2-digit',day:'2-digit'});
function localDay(t){const p=Object.fromEntries(dayFormat.formatToParts(t).map(({type,value})=>[type,value]));return p.year+'-'+p.month+'-'+p.day;}
export async function runWorkerAssignmentCommand({parsed,config,E,write}){
 const p=parsed.p,result=await write({...p,requestKey:parsed.requestKey}),r=result?.item;
 const timestamp=r?.assigned_at instanceof Date?r.assigned_at:typeof r?.assigned_at==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(r.assigned_at)?new Date(r.assigned_at):null;
 if(!result?.saved||!isWorkerAssignmentId(r?.id)||r.order_id!==p.orderId||r.worker_id!==p.workerId||r.status!=='active'||r.removed_at!==null||!Number.isInteger(r.revision)||r.revision<1||!timestamp||!Number.isFinite(timestamp.getTime()))throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_WORKER_ASSIGNMENT_RUNTIME_V1',committed:true,operation:'worker_assignment_update',requestId:parsed.requestId,requestKey:parsed.requestKey,assignmentId:r.id,orderId:r.order_id,workerId:r.worker_id,revision:r.revision,action:p.operation,status:r.status,assignedAt:timestamp.toISOString(),date:localDay(timestamp),createdAt:new Date().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
/* Call only after runtimeServerAuth + identity + worker_assignment owner-grant validation. */
export async function readWorkerAssignment(pool,input,E){
 const p=normalizeWorkerAssignmentRead(input,E);
 if(p.operation==='lookup_worker'){
  const q=p.query;
  const rows=(await pool.query("SELECT id,name,role_title FROM public.mvp_workers WHERE status='active' AND (id::text=lower($1) OR strpos(lower(name),lower($1))>0) ORDER BY CASE WHEN id::text=lower($1) THEN 0 WHEN lower(name)=lower($1) THEN 1 ELSE 2 END,name,id LIMIT 11",[q])).rows;
  return {operation:p.operation,workers:rows.slice(0,10).map(r=>({workerId:r.id,name:r.name,roleTitle:r.role_title})),truncated:rows.length>10};
 }
 const order=(await pool.query('SELECT id,title,status FROM public.mvp_orders WHERE id=$1',[p.orderId])).rows[0];
 if(!order)throw new E(404,'WORKER_ASSIGNMENT_ORDER_NOT_FOUND');
 const rows=(await pool.query("SELECT a.id,a.worker_id,a.status,a.revision,a.assigned_at,w.name,w.status worker_status FROM public.mvp_worker_order_assignments a JOIN public.mvp_workers w ON w.id=a.worker_id WHERE a.order_id=$1 AND a.status='active' ORDER BY w.name,w.id LIMIT 101",[p.orderId])).rows;
 return {operation:p.operation,order:{orderId:order.id,title:order.title,status:order.status},assignments:rows.slice(0,100).map(r=>({assignmentId:r.id,workerId:r.worker_id,name:r.name,workerStatus:r.worker_status,status:r.status,revision:r.revision,assignedAt:new Date(r.assigned_at).toISOString()})),truncated:rows.length>100};
}
