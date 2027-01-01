function fail(status,message){throw Object.assign(new Error(message),{status});}
const stale=()=>fail(409,'Остаток изменился. Обновите склад и проверьте историю.');
const clean="SELECT phase FROM public.mvp_material_authority WHERE id=1";
export async function stock(pool,history){
 if((await pool.query(clean)).rows[0]?.phase!=='CLEAN')fail(409,'Каталог недоступен.');
 if(history)return {events:(await pool.query(`SELECT id,recorded_at,actor,kind,quantity,previous_balance,balance,note,base_unit
 FROM public.mvp_stock_events WHERE variant_id=$1 ORDER BY id DESC LIMIT 30`,[history])).rows};
 return {items:(await pool.query(`SELECT v.variant_id,v.material_id,v.base_unit,m.name,v.name AS variant,
 b.name AS brand,s.id,s.balance FROM public.mvp_material_variants v
 JOIN public.mvp_material_identities m USING(material_id,base_unit)
 LEFT JOIN public.mvp_material_manufacturers b USING(manufacturer_id)
 LEFT JOIN LATERAL (SELECT id,balance FROM public.mvp_stock_events WHERE variant_id=v.variant_id ORDER BY id DESC LIMIT 1) s ON true
 WHERE m.status='active' ORDER BY m.name,v.name,v.variant_id`)).rows};
}
export async function move(pool,actor,body){
 const {requestKey,variant,material,unit,kind,quantity,previous,note}=body??{};
 if(!actor||![requestKey,variant,material,unit,kind,quantity,note].every(s=>typeof s==='string'&&s.trim()&&s.length<=200)
 ||!(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(requestKey))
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
  const args=[requestKey,actor,variant,material,unit,kind,quantity,previous,note];
  const old=(await db.query(`SELECT id,balance,(actor=$2 AND variant_id=$3 AND material_id=$4 AND base_unit=$5 AND kind=$6
   AND quantity=$7 AND previous_id IS NOT DISTINCT FROM $8 AND note=$9) AS replay FROM public.mvp_stock_events WHERE request_key=$1`,args)).rows[0];
  if(old&&!old.replay)fail(409,'Ключ уже использован.');
  let result=old;
  if(!old){
   const last=(await db.query('SELECT id,balance FROM public.mvp_stock_events WHERE variant_id=$1 ORDER BY id DESC LIMIT 1',[variant])).rows[0];
   if((last?.id??null)!==previous)stale();
   if(!last&&kind!=='count')fail(409,'Сначала подтвердите остаток.');
   result=(await db.query(`INSERT INTO public.mvp_stock_events(request_key,actor,variant_id,material_id,base_unit,kind,quantity,previous_id,note,previous_balance)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,balance`,[...args,last?.balance??null])).rows[0];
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
