/* Feedback pilot: only explicit factual feedback; no automatic assessments, pay, finance or communication. */
import {createHash} from 'node:crypto';
const digest=p=>createHash('sha256').update(JSON.stringify(p)).digest('hex');
const allowed=(x,items,E)=>{if(!items.includes(x))throw new E(400,'Выбери допустимый статус или ответ.');return x;};
const bounded=(x,E)=>{if(x===undefined||x===null)return '';if(typeof x!=='string'||x.length>2000)throw new E(400,'Текст должен быть до 2000 символов.');return x.trim();};
const optional=(x,items,E)=>x===''||x===null||x===undefined?null:allowed(x,items,E);
const cfg={
 worker:{table:'mvp_worker_feedback_events',parent:'mvp_worker_days',key:'worker_day_id',input:'workerDayId',fields:['wentWell','difficulties','nextStep'],cols:['went_well','difficulties','next_step']},
 customer:{table:'mvp_customer_feedback_events',parent:'mvp_native_order_close_facts',key:'order_id',input:'orderId',fields:['functionStatus','satisfaction','clarity','improvement','nextStep'],cols:['function_status','satisfaction','clarity','improvement','next_step']}
};
export function normalizeFeedback(kind,p,uuid,E){
 const c=cfg[kind];
 if(!c||!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>![c.input,'revision','status','requestKey',...c.fields].includes(k)))throw new E(400,'Недопустимое поле обратной связи.');
 const id=uuid(p[c.input]),rev=typeof p.revision==='number'?p.revision:typeof p.revision==='string'&&/^\d+$/.test(p.revision)?Number(p.revision):NaN;
 if(!Number.isInteger(rev)||rev<1||rev>2147483646)throw new E(400,'Неверная версия обратной связи.');
 if(kind==='worker'){
  const status=allowed(p.status,['deferred','discussed','not_applicable'],E),values=c.fields.map(f=>bounded(p[f],E));
  if((status==='discussed')!==values.some(Boolean))throw new E(400,status==='discussed'?'Запиши хотя бы один реальный ответ.':'Ответы сохраняются только если обсудили.');
  return {id,rev,status,values};
 }
 const status=allowed(p.status,['prepared','sent','answered'],E);
 const score=p.satisfaction===''||p.satisfaction===null||p.satisfaction===undefined?null:typeof p.satisfaction==='number'?p.satisfaction:typeof p.satisfaction==='string'&&/^(?:[0-9]|10)$/.test(p.satisfaction)?Number(p.satisfaction):NaN;
 if(score!==null&&(!Number.isInteger(score)||score<0||score>10))throw new E(400,'Оценка должна быть от 0 до 10 либо пустой.');
 const values=[optional(p.functionStatus,['yes','no','not_checked'],E),score,optional(p.clarity,['yes','partial','no'],E),bounded(p.improvement,E),bounded(p.nextStep,E)];
 if(status==='answered'&&!values.slice(0,4).some(v=>v!==null&&v!==''))throw new E(400,'Запиши хотя бы один фактический ответ клиента.');
 if(status!=='answered'&&values.some(v=>v!==null&&v!==''))throw new E(400,'Ответы сохраняются только в статусе «Ответил».');
 return {id,rev,status,values};
}
const unavailable=e=>e?.code==='42P01';
export async function saveFeedback({pool,kind,p,key,uuid,AppError:E}){
 const c=cfg[kind],n=normalizeFeedback(kind,p,uuid,E),hash=digest(n);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const parent=await client.query(kind==='worker'?'SELECT id,status FROM public.mvp_worker_days WHERE id=$1 FOR UPDATE':'SELECT order_id FROM public.mvp_native_order_close_facts WHERE order_id=$1 FOR KEY SHARE',[n.id]);
  if(!parent.rowCount)throw new E(404,'Исходная смена или закрытый заказ не найдены.');
  if(kind==='worker'&&parent.rows[0].status!=='closed')throw new E(409,'Обратная связь записывается после окончания смены.');
  // Serialize customer feedback against immutable parent order identity, not its close evidence.
  if(kind==='customer')await client.query('SELECT id FROM public.mvp_orders WHERE id=$1 FOR UPDATE',[n.id]);
  const replay=(await client.query('SELECT * FROM public.'+c.table+' WHERE request_key=$1',[key])).rows[0];
  if(replay){if(replay[c.key]!==n.id||replay.payload_sha256!==hash)throw new E(409,'Ключ запроса уже использован.');await client.query('COMMIT');return {saved:true,item:publicItem(replay),deduplicated:true};}
  const previous=(await client.query('SELECT *'+(kind==='customer'?',due_date::text AS due_date':'')+' FROM public.'+c.table+' WHERE '+c.key+'=$1 ORDER BY revision DESC LIMIT 1',[n.id])).rows[0];
  if(!previous)throw new E(409,'Эта смена или заказ не входит в пилот. Старые записи не изменяются.');
  if(previous.revision!==n.rev)throw new E(409,'Обратная связь изменилась. Обнови данные.');
  if(previous.status==='answered'&&n.status!=='answered'||previous.status==='discussed'&&n.status!=='discussed')throw new E(409,'Уже полученный ответ нельзя заменить отсутствием ответа. Можно уточнить факты.');
  if(kind==='customer'&&previous.status==='sent'&&n.status==='prepared')throw new E(409,'Опрос уже отмечен как отправленный.');
  const cols=[c.key,'revision','request_key','payload_sha256','status',...c.cols],values=[n.id,n.rev+1,key,hash,n.status,...n.values];
  if(kind==='customer'){cols.push('due_date');values.push(previous.due_date);}
  const saved=(await client.query('INSERT INTO public.'+c.table+'('+cols.join(',')+') VALUES('+values.map((_,i)=>'$'+(i+1)).join(',')+') RETURNING *',values)).rows[0];
  await client.query('COMMIT');return {saved:true,item:publicItem(saved)};
 }catch(e){await client.query('ROLLBACK').catch(()=>{});if(unavailable(e))throw new E(503,'Пилот обратной связи ещё не установлен.');if(e?.code==='23505')throw new E(409,'Обратная связь уже изменена. Обнови данные.');throw e;}finally{client.release();}
}
function publicItem(r){const {request_key,payload_sha256,...rest}=r;return rest;}
// Owner UI gets pending records first, plus recent answers. Bound independent of historic /state lists.
export async function feedbackState(pool){
 try{
  const [w,c]=await Promise.all([
   pool.query(`WITH latest AS (SELECT DISTINCT ON(worker_day_id) * FROM public.mvp_worker_feedback_events ORDER BY worker_day_id,revision DESC)
    SELECT f.*,d.worker_id,d.day_date::text AS day_date,w.name AS worker_name FROM latest f JOIN public.mvp_worker_days d ON d.id=f.worker_day_id JOIN public.mvp_workers w ON w.id=d.worker_id WHERE d.status='closed' ORDER BY (f.status='deferred') DESC,d.day_date DESC,d.id LIMIT 501`),
   pool.query(`WITH latest AS (SELECT DISTINCT ON(order_id) * FROM public.mvp_customer_feedback_events ORDER BY order_id,revision DESC)
    SELECT f.*,f.due_date::text AS due_date,o.title AS order_title FROM latest f JOIN public.mvp_orders o ON o.id=f.order_id WHERE o.status='done' ORDER BY (f.status<>'answered') DESC,f.due_date ASC,o.id LIMIT 501`)
  ]);
  return {available:true,worker:w.rows.slice(0,500).map(publicItem),customer:c.rows.slice(0,500).map(publicItem),truncated:w.rows.length>500||c.rows.length>500};
 }catch(e){if(unavailable(e))return {available:false,worker:[],customer:[],truncated:false};throw e;}
}
/** Existing worker_shift permission: status metadata only, no private feedback text or writes. */
export async function workerFeedbackPrompt(pool,workerId,shiftId){
 try{
  const r=await pool.query(`WITH latest AS(SELECT DISTINCT ON(f.worker_day_id) f.worker_day_id,f.status,d.day_date,d.id FROM public.mvp_worker_feedback_events f JOIN public.mvp_worker_days d ON d.id=f.worker_day_id WHERE d.worker_id=$1 AND d.status='closed' ORDER BY f.worker_day_id,f.revision DESC)
   SELECT worker_day_id,status,day_date::text AS date FROM latest WHERE status='deferred' OR worker_day_id=$2 ORDER BY day_date DESC,id LIMIT 21`,[workerId,shiftId]);
  return {items:r.rows.slice(0,20),truncated:r.rows.length>20,questions:['Что получилось хорошо?','Что было трудно / что улучшить?','О чём договорились?'],guidance:'Только фактические ответы. Если разговор не состоялся, оставь отложенным; запись ухода не зависит от ответов.'};
 }catch(e){if(unavailable(e))return null;throw e;}
}

// Owner export preserves full append-only history, including earlier answers.
export async function feedbackExport(pool,E){
 try{
  const [w,c]=await Promise.all([
   pool.query('SELECT * FROM public.mvp_worker_feedback_events ORDER BY worker_day_id,revision LIMIT 501'),
   pool.query('SELECT *,due_date::text AS due_date FROM public.mvp_customer_feedback_events ORDER BY order_id,revision LIMIT 501')
  ]);
  if(w.rows.length>500||c.rows.length>500)throw new E(409,'Экспорт истории обратной связи превышает 500 записей. Требуется постраничная выгрузка.');
  return {workerFeedbackHistory:w.rows.map(publicItem),customerFeedbackHistory:c.rows.map(publicItem)};
 }catch(e){if(unavailable(e))return {workerFeedbackHistory:null,customerFeedbackHistory:null};throw e;}
}
