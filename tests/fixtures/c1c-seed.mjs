import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {id,pilots,fixture} from './c1c-fixture.mjs';
import {assertC1BTarget,c1Digest} from '../../checklist-c1-persistence.mjs';
export const raw=name=>readFileSync(new URL('../../'+name,import.meta.url),'utf8');
export const sha=x=>createHash('sha256').update(x).digest('hex');
export const nonpilot=fixture(3);
export async function seedBaseline(db,target){
 await assertC1BTarget(db,target,{seeded:false,empty:true});
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  await c.query(raw('schema.sql'));
  // Existing DDL prerequisites of real state/login/order-card read methods, all fictional.
  for(const name of [
   '0001_daily_a1.sql','0002_object_presence.sql','0003_owner_activity.sql','0004_schedule_manual.sql',
   '0005_schedule_order_sync.sql','0006_worker_assignments.sql','0007_worker_days.sql','0008_v10_legacy_provenance.sql',
   '0009_worker_tasks.sql','0012_services_masterprices_REFERENCE_TEST_ONLY.sql',
   '0014_crm_lead_conversion_TEST_ONLY.sql','0015_crm_existing_client_intake_TEST_ONLY.sql',
   '0016_crm05a_manual_estimate_drafts_TEST_ONLY.sql','0019_crm06a_interactions_TEST_ONLY.sql',
   '0020_crm08a_next_action_calendar_TEST_ONLY.sql','0021_crm10a_lead_signals_TEST_ONLY.sql','0023_crm15a_client_profile_TEST_ONLY.sql',
   '0024_crm16a_estimate_handoff_TEST_ONLY.sql','0025_crm22a_lead_transfer_TEST_ONLY.sql','0028_crm25a_master_directory_CANDIDATE.sql',
   '0032_object_card_legacy_parity_CANDIDATE.sql','0033_order_contacts_CANDIDATE.sql',
   '0034_full_worklog_parity_CANDIDATE.sql','ms1_masters_services_authority_CANDIDATE_TEST_ONLY.sql'])
   await c.query(raw('migrations/'+name));
  const ms2=raw('migrations/ms2_services_catalog_CANDIDATE_TEST_ONLY.sql');
  const before=ms2.indexOf('DO $seed$'),after=ms2.indexOf('END $seed$;');
  assert.ok(before>0&&after>before);
  await c.query(ms2.slice(0,before)+ms2.slice(after+'END $seed$;'.length));
  await c.query(raw('migrations/estimator_saved_estimate_service_link_CANDIDATE_TEST_ONLY.sql'));
  await c.query("INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES('C1B_DISPOSABLE_MARKER','CHECKLIST_C1B_SYNTHETIC_ONLY'),('SYNTHETIC_KEEP','unchanged')");
  await c.query("INSERT INTO public.mvp_clients(id,request_key,name) VALUES($1,$2,'TEST only client')",[id(90),randomUUID()]);
  await c.query("INSERT INTO public.mvp_objects(id,request_key,client_id,name) VALUES($1,$2,$3,'TEST apartment')",[id(4),randomUUID(),id(90)]);
  for(const l of pilots[0].version.snapshot.lines.filter(l=>l.serviceId)){
   await c.query("INSERT INTO public.mvp_services_catalog(service_id,status,category,service_name,default_unit,action_code) VALUES($1,'active','TEST',$2,$3,$4)",[l.serviceId,l.description,l.serviceSnapshot.defaultUnit,l.actionCode]);
  }
  for(const [n,x] of [...pilots,nonpilot].entries()){
   await c.query("INSERT INTO public.mvp_leads(id,request_key,title,status) VALUES($1,$2,'TEST lead','won')",[x.estimate.sourceLeadId,randomUUID()]);
   await c.query("INSERT INTO public.mvp_orders(id,request_key,object_id,lead_id,title,status) VALUES($1,$2,$3,$4,$5,'open')",
    [x.order.id,randomUUID(),id(4),x.estimate.sourceLeadId,['TEST — квартира, две мойки','TEST — условные отопление/тёплый пол','TEST — неисправный источник','TEST — прежний формат v1','TEST — обычный заказ'][n]]);
   if(x===nonpilot)continue;
   await c.query(`INSERT INTO public.mvp_estimates(id,source_lead_id,request_key,status,title,revision,accepted_at,accepted_revision,accepted_total_amd,work_order_id)
    VALUES($1,$2,$3,'accepted','TEST estimate',3,'2026-12-22T10:00:00+04:00',3,'1000',$4)`,[x.estimate.id,x.estimate.sourceLeadId,randomUUID(),x.order.id]);
   await c.query("INSERT INTO public.mvp_estimate_versions(estimate_id,revision,snapshot) VALUES($1,3,$2::jsonb)",[x.estimate.id,JSON.stringify(x.version.snapshot)]);
   for(const [i,l] of x.version.snapshot.lines.entries()){
    await c.query(`INSERT INTO public.mvp_estimate_lines(estimate_id,line_key,estimate_revision,position,kind,description,quantity,unit,unit_price_amd,price_source,
      calculation_context,service_id,action_code,service_snapshot) VALUES($1,$2,3,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb)`,
     [x.estimate.id,l.lineKey,l.position,l.kind,n===2&&i===0?'TEST conflicting current line':l.description,l.quantity,l.unit,l.unitPriceAMD,l.priceSource,l.calculation?JSON.stringify(l.calculation):null,l.serviceId??null,l.actionCode??null,l.serviceSnapshot?JSON.stringify(l.serviceSnapshot):null]);
   }
  }
  await c.query("INSERT INTO public.mvp_work_logs(request_key,day_date,order_id,title,minutes,quantity,unit) VALUES($1,'2026-12-22',$2,'TEST old fact',23,1,'point')",[randomUUID(),pilots[0].order.id]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 // Existing Knowledge empty baseline: no authoritative SOP/Knowledge record seeded.
 await db.query(raw('migrations/0038_legacy_sop_knowledge_CANDIDATE.sql'));
 await assertC1BTarget(db,target);
}
export async function oldRows(db){
 const tables=(await db.query("SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','mvp_history') AND tablename NOT LIKE 'mvp_checklist_c1_%' ORDER BY schemaname,tablename")).rows;
 const result=[];
 for(const t of tables){
  assert.match(t.schemaname,/^[a-z0-9_]+$/);assert.match(t.tablename,/^[a-z0-9_]+$/);
  const rows=(await db.query('SELECT to_jsonb(t) row FROM '+t.schemaname+'.'+t.tablename+' t ORDER BY to_jsonb(t)::text')).rows.map(x=>x.row);
  result.push({name:t.schemaname+'.'+t.tablename,count:rows.length,digest:c1Digest(rows)});
 }
 return {digest:c1Digest(result),counts:Object.fromEntries(result.map(x=>[x.name,x.count]))};
}
