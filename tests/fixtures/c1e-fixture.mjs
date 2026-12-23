// Fully fictional accepted estimate; canonical IDs approved by KPP, no private source export.
import {fixture,id,spec} from './c1c-fixture.mjs';
import {C1E_TEMPLATE} from '../../checklist-c1-model.mjs';
import {C1E_POINTS,quantityFor,serviceFor,C1E_TEST_TEXT} from '../../checklist-c1e-source.mjs';
import {BRIDGE_RULES,estimatorBridgeAction,resolveEstimateLineLinks} from '../../estimate-service-links.mjs';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
export const canonicalPilot=fixture(5);
const x=canonicalPilot;
x.points[0].fixture='Кухонная мойка';x.points[1].fixture='Умывальник';
x.version.snapshot.lines=[];x.mapping=[];
for(const [pointId,card] of Object.entries(C1E_POINTS)){
 for(const [action,rule] of Object.entries(BRIDGE_RULES)){
  const lineKey=id(600+x.mapping.length),serviceId=serviceFor(card,action);
  x.version.snapshot.lines.push({lineKey,position:x.mapping.length+1,kind:'WORK',description:'TEST '+card+' '+action,
   quantity:String(quantityFor(card,action)),unit:rule.unit,unitPriceAMD:'1',priceSource:'OWNER_ENTERED',
   calculation:{batchId:id(650),cardKey:card,sourceAction:action}});
  x.mapping.push({lineKey,serviceId,actionCode:rule.actionCode,pointIds:[pointId]});
 }
}
x.version.snapshot.lines.push({lineKey:id(660),position:7,kind:'MATERIAL',description:'TEST pipe',quantity:'12',unit:'м',unitPriceAMD:'1',priceSource:'OWNER_ENTERED'});
export const canonicalSpec=()=>({...spec(x),template:structuredClone(C1E_TEMPLATE)});
class E extends Error{constructor(status,message){super(message);this.status=status;}}
const hash=s=>createHash('sha256').update(s).digest('hex');
export async function seedC1E(pool){
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  // Existing MS3 schema prerequisite of the verified service source, no historic price rows.
  const ms3=readFileSync(new URL('../../migrations/ms3_master_prices_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8');
  const start=ms3.indexOf('DO $seed$'),end=ms3.indexOf('END $seed$;');
  if(start<0||end<start)throw Error('MS3_FIXTURE_SCHEMA_MISSING');
  await db.query(ms3.slice(0,start)+ms3.slice(end+'END $seed$;'.length));
  await db.query("UPDATE public.mvp_masters_services_authority SET phase='CLEAN',master_snapshot_hash=$1,dependency_receipt_hash=$2 WHERE id=1",[hash('TEST only masters'),hash('TEST only dependency')]);
  await db.query("UPDATE public.mvp_knowledge_authority SET phase='CLEAN',source_snapshot_hash=$1 WHERE id=1",[hash('TEST only knowledge')]);
  await db.query("INSERT INTO public.mvp_knowledge_items(knowledge_id,code,type,title,version,source_version,full_text) VALUES($1,'2.4','SOP','TEST only SOP metadata',$2,$3,$4)",
   [C1E_TEMPLATE.sop.knowledgeId,C1E_TEMPLATE.sop.version,C1E_TEMPLATE.sop.sourceVersion,C1E_TEST_TEXT]);
  for(const [serviceId,unit,action] of [['SRV-2026-0075','item','INSTALL'],['SRV-2026-0008','item','INSTALL'],['SRV-2026-0013','item','INSTALL'],['SRV-2026-0024','point','CONNECT'],['SRV-2026-0025','point','CONNECT']])
   await db.query("INSERT INTO public.mvp_services_catalog(service_id,status,category,service_name,default_unit,action_code) VALUES($1,'active','TEST',$1,$2,$3)",[serviceId,unit,action]);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 for(const card of ['BATH','KIT','WASH'])for(const action of Object.keys(BRIDGE_RULES))
  await estimatorBridgeAction({pool,p:{cardKey:card,actionType:action,serviceId:card==='BATH'&&action==='FIXTURE_INSTALL'?'SRV-2026-0013':serviceFor(card,action),expectedBridgeId:''},key:randomUUID(),AppError:E});
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const lines=await resolveEstimateLineLinks(c,x.version.snapshot.lines,[],E);
  await c.query("INSERT INTO public.mvp_leads(id,request_key,title,status) VALUES($1,$2,'TEST C1-E lead','won')",[x.estimate.sourceLeadId,randomUUID()]);
  await c.query("INSERT INTO public.mvp_orders(id,request_key,object_id,lead_id,title,status) VALUES($1,$2,$3,$4,'TEST C1-E apartment','open')",[x.order.id,randomUUID(),id(4),x.estimate.sourceLeadId]);
  await c.query("INSERT INTO public.mvp_estimates(id,source_lead_id,request_key,status,title,revision,accepted_at,accepted_revision,accepted_total_amd,work_order_id) VALUES($1,$2,$3,'accepted','TEST C1-E',3,now(),3,20,$4)",[x.estimate.id,x.estimate.sourceLeadId,randomUUID(),x.order.id]);
  await c.query("INSERT INTO public.mvp_estimate_versions(estimate_id,revision,snapshot) VALUES($1,3,$2::jsonb)",[x.estimate.id,JSON.stringify({...x.version.snapshot,lines})]);
  for(const l of lines)await c.query(`INSERT INTO public.mvp_estimate_lines(estimate_id,line_key,estimate_revision,position,kind,description,quantity,unit,unit_price_amd,price_source,calculation_context,service_id,action_code,service_snapshot)
   VALUES($1,$2,3,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13::jsonb)`,[x.estimate.id,l.lineKey,l.position,l.kind,l.description,l.quantity,l.unit,l.unitPriceAMD,l.priceSource,l.calculation?JSON.stringify(l.calculation):null,l.serviceId??null,l.actionCode??null,l.serviceSnapshot?JSON.stringify(l.serviceSnapshot):null]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
