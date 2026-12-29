// Dismiss only a successful lead's pending-order handoff when the
// owner confirms the work was already done outside current VBOS. Never mutate the lead
// outcome, source record, orders, contacts, finance or WorkLog.
const PREFIX='legacy_lead_completion_v1:';
export async function readLegacyLeadCompletion(pool,leadIds){
 if(!leadIds?.length)return {eligibleIds:[],completedIds:[]};
 const r=await pool.query(`SELECT l.id, (s.setting_value='completed') IS TRUE AS completed
 FROM public.mvp_leads l
 JOIN public.mvp_crm_lead_client_links k ON k.lead_id=l.id
 LEFT JOIN public.mvp_settings s ON s.setting_key=$2||l.id::text
 WHERE l.id=ANY($1::uuid[]) AND l.status='won' AND NOT EXISTS(SELECT 1 FROM public.mvp_orders o WHERE o.lead_id=l.id)
 ORDER BY l.id LIMIT 501`,[leadIds,PREFIX]);
 if(r.rows.length>500)throw Error('Legacy lead handoff state exceeds supported bound');
 return {eligibleIds:r.rows.map(x=>x.id),completedIds:r.rows.filter(x=>x.completed).map(x=>x.id)};
}
// Requires caller's lead row lock before checking the owner completion marker.
export async function assertLegacyLeadNotCompleted(db,id,E){
 const row=(await db.query('SELECT setting_value FROM public.mvp_settings WHERE setting_key=$1',[PREFIX+id])).rows[0];
 if(row?.setting_value==='completed')throw new E(409,'Владелец подтвердил, что работа по этому лиду уже завершена. Сначала верни лид в очередь, если действительно нужен новый заказ.');
}
export async function legacyLeadCompletionAction({pool,type,p,uuid,safeRevision,AppError:E}){
 if(!['legacy_lead_complete','legacy_lead_reopen'].includes(type)||!p||Object.keys(p).some(k=>!['leadId','revision','requestKey'].includes(k)))throw new E(400,'Некорректная операция.');
 const id=uuid(p.leadId).toLowerCase(),expected=safeRevision(p.revision),complete=type==='legacy_lead_complete';
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  // Serialize with both order-creation entrypoints through the Lead row.
  const lead=(await db.query('SELECT id,status,revision FROM public.mvp_leads WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!lead||lead.status!=='won'||lead.revision!==expected)throw new E(409,'Лид изменился. Обнови карточку.');
  const eligible=(await db.query(`SELECT EXISTS(SELECT 1 FROM public.mvp_crm_lead_client_links WHERE lead_id=$1) AS linked,
  EXISTS(SELECT 1 FROM public.mvp_orders WHERE lead_id=$1) AS has_order`,[id])).rows[0];
  if(!eligible?.linked||eligible.has_order)throw new E(409,'Эта отметка только для выигранного лида без связанного заказа, если владелец подтверждает выполненную ранее работу.');
  const value=complete?'completed':'reopened';
  await db.query('INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,changed_at=now() WHERE public.mvp_settings.setting_value<>EXCLUDED.setting_value',[PREFIX+id,value]);
  const saved=(await db.query('SELECT setting_value FROM public.mvp_settings WHERE setting_key=$1',[PREFIX+id])).rows[0];
  if(saved?.setting_value!==value)throw new E(503,'Отметка не подтверждена.');
  await db.query('COMMIT');return {saved:true,leadId:id,completed:complete};
 }catch(err){await db.query('ROLLBACK').catch(()=>{});throw err;}finally{db.release();}
}
