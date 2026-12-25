// Owner-only visibility overlay for frozen Google WorkOrders. Canonical order
// status, source provenance, WorkLogs, assignments, schedule and finance stay intact.
const PREFIX='legacy_order_archive_v1:';
const SOURCE='Working IP APP / M8C cutover baseline';
const fail=(E,status,message)=>{throw new E(status,message);};

export async function readLegacyOrderArchive(pool){
 const result=await pool.query(`SELECT o.id FROM public.mvp_orders o
  JOIN public.mvp_settings s ON s.setting_key=$1||o.id::text AND s.setting_value='archived'
  WHERE EXISTS(SELECT 1 FROM public.mvp_legacy_import_map m
    WHERE m.target_id=o.id AND m.source_entity='WorkOrders' AND m.source_system=$2)
  ORDER BY o.id LIMIT 501`,[PREFIX,SOURCE]);
 if(result.rows.length>500)throw Error('Legacy order archive exceeds supported bound');
 return result.rows.map(r=>r.id);
}

export async function legacyOrderArchiveAction({pool,type,p,uuid,AppError:E}){
 if(!['legacy_orders_archive','legacy_orders_restore'].includes(type)||
    !p||!Array.isArray(p.orderIds)||p.orderIds.length<1||p.orderIds.length>100)
  fail(E,400,'Выбери от 1 до 100 старых заказов.');
 const ids=p.orderIds.map(id=>uuid(id).toLowerCase()).sort();
 if(new Set(ids).size!==ids.length)fail(E,400,'Заказы повторяются.');
 const archiving=type==='legacy_orders_archive',client=await pool.connect();
 try{
  await client.query('BEGIN');
  // Serialize archive/restore of overlapping orders and validate authoritative provenance.
  const found=(await client.query(`SELECT o.id,o.status,
    EXISTS(SELECT 1 FROM public.mvp_legacy_import_map m WHERE m.target_id=o.id AND m.source_entity='WorkOrders' AND m.source_system=$2) AS legacy,
    EXISTS(SELECT 1 FROM public.mvp_sessions s WHERE s.order_id=o.id AND s.ended_at IS NULL) AS has_session,
    EXISTS(SELECT 1 FROM public.mvp_worker_tasks t WHERE t.order_id=o.id AND t.status='active') AS has_task,
    EXISTS(SELECT 1 FROM public.mvp_object_presence v WHERE v.order_id=o.id AND v.status='open') AS has_presence
   FROM public.mvp_orders o WHERE o.id=ANY($1::uuid[]) ORDER BY o.id FOR UPDATE OF o`,[ids,SOURCE])).rows;
  if(found.length!==ids.length||found.some(x=>!x.legacy))
   fail(E,409,'В архив старых заказов можно помещать только подтверждённые заказы Google VBOS.');
  if(archiving&&found.some(x=>!['open','active'].includes(x.status)||x.has_session||x.has_task||x.has_presence))
   fail(E,409,'Есть завершённый заказ или незавершённая работа. Список не изменён.');
  const keys=ids.map(id=>PREFIX+id);
  if(archiving)
   await client.query(`INSERT INTO public.mvp_settings(setting_key,setting_value)
    SELECT k,'archived' FROM unnest($1::text[]) AS rows(k)
    ON CONFLICT(setting_key) DO NOTHING`,[keys]);
  else
   await client.query("DELETE FROM public.mvp_settings WHERE setting_key=ANY($1::text[]) AND setting_value='archived'",[keys]);
  const saved=(await client.query("SELECT setting_key FROM public.mvp_settings WHERE setting_key=ANY($1::text[]) AND setting_value='archived'",[keys])).rows;
  if(saved.length!==(archiving?ids.length:0))fail(E,409,'Отметка архива не подтверждена.');
  await client.query('COMMIT');
  return {saved:true,archived:archiving,orderIds:ids,count:ids.length};
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
 finally{client.release();}
}
