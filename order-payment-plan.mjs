/* Order payment planning only, never a ledger transaction.
 * Reuse the existing persisted settings store with an exact Order UUID key.
 * No migrations or startup writes; old releases ignore this namespace.
 */
const PREFIX='order_payment_plan_v1:';
const VERSION='ORDER_PAYMENT_PLAN_V1';
const MONEY=/^(0|[1-9]\d{0,16})(?:[.,]\d{1,3})?$/;
function canonicalAmount(value,E,status=400){
 const s=typeof value==='string'?value.trim():'';
 if(!MONEY.test(s))throw new E(status,'Укажи корректную плановую сумму в AMD (до 3 знаков после запятой).');
 const [whole,fraction='']=s.replace(',','.').split('.');
 const tail=fraction.replace(/0+$/,'');return whole+(tail?'.'+tail:'');
}
function parseStored(raw,orderId,E,safeDate,uuid){
 if(raw==null)return null;
 try{
  const x=JSON.parse(raw);
  if(x.version!==VERSION||x.orderId!==orderId||!Number.isInteger(x.revision)||x.revision<1||x.revision>2147483647||
     typeof x.dueDate!=='string'&&x.dueDate!==null||typeof x.requestKey!=='string'||
     canonicalAmount(x.amountAMD,E,503)!==x.amountAMD||uuid(x.requestKey)!==x.requestKey||
     x.dueDate!==null&&safeDate(x.dueDate)!==x.dueDate)throw Error('invalid');
  return x;
 }catch{throw new E(503,'Сохранённый план поступления повреждён. Не перезаписывай его.');}
}
export async function orderPlanParent(db,orderId,E,lock=false){
 const r=(await db.query(
  "SELECT o.id,o.status,EXISTS(SELECT 1 FROM public.mvp_legacy_import_map m WHERE m.target_id=o.id AND m.source_entity='WorkOrders' AND m.source_system='Working IP APP / M8C cutover baseline') AS legacy,"+
  "(SELECT accepted_total_amd::text FROM public.mvp_estimates WHERE work_order_id=o.id AND status='accepted') AS estimate_total "+
  'FROM public.mvp_orders o WHERE o.id=$1'+(lock?' FOR UPDATE OF o':''),[orderId])).rows[0];
 if(!r)throw new E(404,'Заказ не найден.');
 return r;
}
async function current(db,id,E,safeDate,uuid){
 const r=(await db.query('SELECT setting_value FROM public.mvp_settings WHERE setting_key=$1',[PREFIX+id])).rows[0];
 return parseStored(r?.setting_value,id,E,safeDate,uuid);
}
function view(order,x,E){
 let amountAMD=x?.amountAMD??null,source=x?'MANUAL':'NONE';
 if(!x&&order.estimate_total!=null){amountAMD=canonicalAmount(order.estimate_total,E,503);source='ACCEPTED_ESTIMATE';}
 return {version:VERSION,orderId:order.id,source,revision:x?.revision??0,amountAMD,
  dueDate:x?.dueDate??null,editable:!order.legacy&&['open','active'].includes(order.status)};
}
export async function orderPaymentPlanRead({pool,orderId,uuid,safeDate,AppError}){
 const id=uuid(orderId).toLowerCase();
 const db=await pool.connect();
 try{
  await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const order=await orderPlanParent(db,id,AppError);
  return view(order,await current(db,id,AppError,safeDate,uuid),AppError);
 }finally{await db.query('ROLLBACK').catch(()=>{});db.release();}
}
export async function orderPaymentPlanSave({pool,p,uuid,safeDate,AppError}){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['orderId','requestKey','revision','amountAMD','dueDate'].includes(k)))
  throw new AppError(400,'Некорректный план поступления.');
 const id=uuid(p.orderId).toLowerCase(),key=uuid(p.requestKey).toLowerCase();
 const revision=typeof p.revision==='string'&&/^(0|[1-9]\d*)$/.test(p.revision)?Number(p.revision):p.revision;
 if(!Number.isInteger(revision)||revision<0||revision>=2147483647)throw new AppError(400,'Некорректная версия плана.');
 const amountAMD=canonicalAmount(p.amountAMD,AppError);
 if(p.dueDate!=null&&typeof p.dueDate!=='string')throw new AppError(400,'Некорректная дата поступления.');
 const dueDate=p.dueDate?safeDate(p.dueDate):null;
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  // Locks this exact order, including the first write when the settings row does not exist.
  const order=await orderPlanParent(db,id,AppError,true);
  const old=await current(db,id,AppError,safeDate,uuid);
  if(old?.requestKey===key){
   if(old.revision!==revision+1||old.amountAMD!==amountAMD||old.dueDate!==dueDate)
    throw new AppError(409,'Ключ запроса уже использован с другим планом.');
   await db.query('COMMIT');
   return {saved:true,deduplicated:true,plan:view(order,old,AppError)};
  }
  if(!view(order,old,AppError).editable)throw new AppError(409,'План можно менять только у открытого заказа Clean.');
  if((old?.revision??0)!==revision)throw new AppError(409,'План изменился. Обнови карточку заказа.');
  const next={version:VERSION,orderId:id,revision:revision+1,amountAMD,dueDate,requestKey:key};
  await db.query('INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,changed_at=now()',[PREFIX+id,JSON.stringify(next)]);
  await db.query('COMMIT');
  return {saved:true,plan:view(order,next,AppError)};
 }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}
