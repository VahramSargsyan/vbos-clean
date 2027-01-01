import {createHash,sign} from 'node:crypto';
import {normalizeFeedbackRead,normalizeFeedbackCommand} from './feedback-command-contract.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function parseFeedbackCommand(body,E){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||!V4.test(body.requestId??'')||!Object.hasOwn(body,'feedback'))throw new E(400,'FEEDBACK_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeFeedbackCommand(body.feedback,E),h=hash('VBOS/AI/PROD/feedback_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export async function readFeedbackScope(pool,input,E,dayYerevan){
 const p=normalizeFeedbackRead(input,E),today=dayYerevan(),worker=p.kind==='worker',item=p.operation==='item';
 const sql=worker?
 `WITH latest AS(SELECT DISTINCT ON(worker_day_id) * FROM public.mvp_worker_feedback_events ORDER BY worker_day_id,revision DESC)
 SELECT f.worker_day_id AS "targetId",d.worker_id AS "workerId",w.name AS name,d.day_date::text AS date,f.revision,f.status${item?',f.went_well AS "wentWell",f.difficulties,f.next_step AS "nextStep"':''}
 FROM latest f JOIN public.mvp_worker_days d ON d.id=f.worker_day_id JOIN public.mvp_workers w ON w.id=d.worker_id
 WHERE d.status='closed' AND d.day_date<=$1::date AND ${item?'f.worker_day_id=$2::uuid':"f.status='deferred' AND ($2='' OR strpos(lower(w.name),lower($2))>0 OR d.worker_id::text=$2 OR f.worker_day_id::text=$2)"}
 ORDER BY d.day_date DESC,d.id LIMIT ${item?1:21}`:
 `WITH latest AS(SELECT DISTINCT ON(order_id) * FROM public.mvp_customer_feedback_events ORDER BY order_id,revision DESC)
 SELECT f.order_id AS "targetId",o.title AS name,c.completion_date::text AS date,f.due_date::text AS "dueDate",f.revision,f.status${item?',f.function_status AS "functionStatus",f.satisfaction,f.clarity,f.improvement,f.next_step AS "nextStep"':''}
 FROM latest f JOIN public.mvp_native_order_close_facts c ON c.order_id=f.order_id JOIN public.mvp_orders o ON o.id=f.order_id
 WHERE o.status='done' AND c.completion_date<=$1::date AND ${item?'f.order_id=$2::uuid':"f.status<>'answered' AND ($2='' OR strpos(lower(o.title),lower($2))>0 OR f.order_id::text=$2)"} ${!item&&p.dueOnly?'AND f.due_date<=$1::date':''}
 ORDER BY f.due_date ASC,o.id LIMIT ${item?1:21}`;
 let rows;
 try{rows=(await pool.query(sql,[today,item?p.targetId:p.query])).rows;}catch(e){if(e?.code==='42P01')throw new E(503,'FEEDBACK_PILOT_UNAVAILABLE');throw e;}
 if(item&&!rows.length)throw new E(404,'FEEDBACK_ITEM_NOT_FOUND');
 return {kind:p.kind,operation:p.operation,today,...(item?{item:rows[0]}:{items:rows.slice(0,20),truncated:rows.length>20}),questions:worker?['Что получилось хорошо?','Что было трудно / что улучшить?','О чём договорились?']:['Всё ли работает как ожидалось?','Насколько довольны работой от 0 до 10?','Были ли понятны сроки, стоимость и ход работ?','Что можно улучшить?'],guidance:'Только явно продиктованные факты. Не отправляет опрос, не меняет заказ, смену, оплату, оценку работы, гарантию.'};
}
const answerFields=kind=>kind==='worker'?['wentWell','difficulties','nextStep']:['functionStatus','satisfaction','clarity','improvement','nextStep'];
const blank=v=>v===''||v===undefined?null:v;
export async function preflightFeedback({parsed,E,pool,dayYerevan}){
 const p=parsed.p,c=(await readFeedbackScope(pool,{kind:p.kind,operation:'item',targetId:p.targetId},E,dayYerevan)).item;
 if(c.revision!==p.revision)throw new E(409,'FEEDBACK_STALE_REVISION');
 if(c.status==='discussed'&&p.status!=='discussed'||c.status==='answered'&&p.status!=='answered'||c.status==='sent'&&p.status==='prepared')throw new E(409,'FEEDBACK_STATUS_REGRESSION');
 if(c.status===p.status&&answerFields(p.kind).every(k=>blank(c[k])===blank(p[k])))throw new E(409,'FEEDBACK_NO_CHANGE');
 return c;
}
export async function runFeedbackCommand({parsed,config,E,pool,dayYerevan,write,now=()=>new Date()}){
 const p=parsed.p;
 await preflightFeedback({parsed,E,pool,dayYerevan});
 const fields={ [p.kind==='worker'?'workerDayId':'orderId']:p.targetId,revision:p.revision,status:p.status,...Object.fromEntries(answerFields(p.kind).filter(k=>Object.hasOwn(p,k)).map(k=>[k,p[k]])),requestKey:parsed.requestKey };
 const result=await write(p.kind,fields),r=result?.item,cols=p.kind==='worker'?['went_well','difficulties','next_step']:['function_status','satisfaction','clarity','improvement','next_step'];
 if(!result?.saved||r?.[p.kind==='worker'?'worker_day_id':'order_id']!==p.targetId||r.revision!==p.revision+1||r.status!==p.status||answerFields(p.kind).some((k,i)=>blank(r[cols[i]])!==blank(p[k])))throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_FEEDBACK_RUNTIME_V1',committed:true,operation:'feedback_update',requestId:parsed.requestId,requestKey:parsed.requestKey,kind:p.kind,targetId:p.targetId,revision:r.revision,status:r.status,createdAt:now().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
