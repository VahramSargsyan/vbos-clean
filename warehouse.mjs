function fail(status,message){throw Object.assign(new Error(message),{status});}
const stale=()=>fail(409,'Остаток изменился. Обновите склад и проверьте историю.');
const clean="SELECT phase FROM public.mvp_material_authority WHERE id=1";
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const validId=id=>typeof id==='string'&&uuid.test(id);
export async function stock(pool,params){
 const history=params.get('history'),receipt=params.get('receipt'),order=params.get('order');
 if(receipt!==null){
  if(!validId(receipt))fail(400,'Неверный ключ.');
  return {event:(await pool.query('SELECT id,request_key,order_id,variant_id,kind,quantity,base_unit,balance,recorded_at FROM public.mvp_stock_events WHERE request_key=$1',[receipt])).rows[0]??null};
 }
 if(order!==null&&!validId(order))fail(400,'Неверный заказ.');
 if((await pool.query(clean)).rows[0]?.phase!=='CLEAN')fail(409,'Каталог недоступен.');
 if(history)return {events:(await pool.query(`SELECT id,order_id,request_key,recorded_at,actor,kind,quantity,previous_balance,balance,note,base_unit
 FROM public.mvp_stock_events WHERE variant_id=$1 ORDER BY id DESC LIMIT 30`,[history])).rows};
 const orders=(await pool.query(`SELECT o.id,o.title,o.status,obj.name AS object_name,o.created_at,e.id AS estimate_id,e.source_lead_id
  FROM public.mvp_orders o JOIN public.mvp_objects obj ON obj.id=o.object_id LEFT JOIN public.mvp_estimates e ON e.work_order_id=o.id AND e.status='accepted' AND e.source_lead_id=o.lead_id
  WHERE $1::uuid IS NULL OR o.id=$1 ORDER BY o.created_at DESC`,[order])).rows;
 if(order&&!orders.length)fail(404,'Заказ не найден.');
 return {orders,items:(await pool.query(`SELECT v.variant_id,v.material_id,v.base_unit,m.name,v.name AS variant,
 m.status,b.name AS brand,s.id,s.balance,flow.issued,flow.returned FROM public.mvp_material_variants v
 JOIN public.mvp_material_identities m USING(material_id,base_unit)
 LEFT JOIN public.mvp_material_manufacturers b USING(manufacturer_id)
 LEFT JOIN LATERAL (SELECT id,balance FROM public.mvp_stock_events WHERE variant_id=v.variant_id ORDER BY id DESC LIMIT 1) s ON true
 LEFT JOIN (SELECT variant_id,sum(CASE WHEN kind='out' THEN quantity ELSE 0 END) AS issued,
  sum(CASE WHEN kind='return' THEN quantity ELSE 0 END) AS returned
  FROM public.mvp_stock_events WHERE order_id=$1 AND kind IN ('out','return') GROUP BY variant_id) flow USING(variant_id)
 WHERE m.status='active' OR flow.variant_id IS NOT NULL ORDER BY m.name,v.name,v.variant_id`,[order])).rows};
}
export async function move(pool,actor,body){
 const {requestKey,variant,material,unit,kind,quantity,previous,orderId,note=''}=body??{};
 if(orderId!==null&&(!validId(orderId)||kind==='count'))fail(400,'Укажите заказ или явно выберите движение без заказа.');
 if(typeof note!=='string'||note.length>200)fail(400,'Проверьте примечание.');
 if(!actor||![requestKey,variant,material,unit,kind,quantity].every(s=>typeof s==='string'&&s.trim()&&s.length<=200)
 ||!validId(requestKey)
 ||!(previous===null||typeof previous==='string'&&/^[1-9]\d{0,18}$/.test(previous))
 ||!['count','in','out','return'].includes(kind)||!/^\d{1,18}(?:\.\d{1,12})?$/.test(quantity)
 ||kind!=='count'&&!/[1-9]/.test(quantity))fail(400,'Проверьте количество и основание.');
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  if((await db.query(clean+' FOR SHARE')).rows[0]?.phase!=='CLEAN')fail(409,'Каталог недоступен.');
  const found=await db.query(`SELECT v.variant_id FROM public.mvp_material_variants v JOIN public.mvp_material_identities m USING(material_id,base_unit)
   WHERE variant_id=$1 AND material_id=$2 AND base_unit=$3 AND m.status='active' FOR UPDATE OF v FOR SHARE OF m`,[variant,material,unit]);
  if(!found.rowCount)fail(409,'Проверьте вариант и единицу.');
  const args=[requestKey,actor,variant,material,unit,kind,quantity,previous,note,orderId];
  const old=(await db.query(`SELECT id,balance,(actor=$2 AND variant_id=$3 AND material_id=$4 AND base_unit=$5 AND kind=$6
   AND quantity=$7 AND previous_id IS NOT DISTINCT FROM $8 AND note=$9 AND order_id IS NOT DISTINCT FROM $10) AS replay FROM public.mvp_stock_events WHERE request_key=$1`,args)).rows[0];
  if(old&&!old.replay)fail(409,'Ключ уже использован.');
  let result=old;
  if(!old){
   if(orderId){
    const order=await db.query('SELECT id FROM public.mvp_orders WHERE id=$1 FOR KEY SHARE',[orderId]);
    if(!order.rowCount)fail(404,'Заказ не найден.');
    if(kind==='return'){
     // Same variant lock as the stock append. A receipt alone is never an issue.
     const check=await db.query(`SELECT coalesce(sum(CASE WHEN kind='out' THEN quantity ELSE -quantity END),0)>=$3::numeric AS allowed
      FROM public.mvp_stock_events WHERE order_id=$1 AND variant_id=$2 AND kind IN ('out','return')`,[orderId,variant,quantity]);
     if(!check.rows[0].allowed)fail(409,'Возврат превышает чистую выдачу этого варианта по заказу.');
    }
   }
   const last=(await db.query('SELECT id,balance FROM public.mvp_stock_events WHERE variant_id=$1 ORDER BY id DESC LIMIT 1',[variant])).rows[0];
   if((last?.id??null)!==previous)stale();
   if(!last&&kind!=='count')fail(409,'Сначала подтвердите остаток.');
   result=(await db.query(`INSERT INTO public.mvp_stock_events(request_key,actor,variant_id,material_id,base_unit,kind,quantity,previous_id,note,order_id,previous_balance)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,balance`,[...args,last?.balance??null])).rows[0];
  }
  await db.query('COMMIT');
  return result;
 }catch(e){
  await db.query('ROLLBACK');
  if(e.code==='23505')stale();
  if(['23514','22003'].includes(e.code))fail(409,'Недостаточно остатка или превышен предел количества.');
  throw e;
 }finally{db.release();}
}
