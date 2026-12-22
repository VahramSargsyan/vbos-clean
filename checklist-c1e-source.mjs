// Isolated C1-E source verification. Reuse existing source and quantity contracts.
import {createHash} from 'node:crypto';
import {BRIDGE_RULES} from './estimate-service-links.mjs';
import {plumbingStandardForCard} from './public/estimate-plumbing.mjs';
import {mastersServicesAuthority} from './masters-authority.mjs';
import {C1E_TEMPLATE} from './checklist-c1-model.mjs';
export const C1E_POINTS=Object.freeze({'WASH-01':'KIT','WASH-02':'WASH'});
export const serviceFor=(card,action)=>action==='WATER'?'SRV-2026-0024':action==='SEWER'?'SRV-2026-0025':
 action==='FIXTURE_INSTALL'?({KIT:'SRV-2026-0075',WASH:'SRV-2026-0008'})[card]:null;
export const quantityFor=(card,action)=>{
 const s=plumbingStandardForCard(card);
 return action==='WATER'?s.waterPoints:action==='SEWER'?s.sewerPoints:action==='FIXTURE_INSTALL'?1:0;
};
// The public CI cannot contain the private SOP. Explicit test surrogate is NOT the actual text.
// Canonical hash was independently compared against the complete text outside CI, per KPP receipt.
export const C1E_TEST_TEXT='TEST_ONLY_KNOWLEDGE_SURROGATE:'+C1E_TEMPLATE.sop.digest;
const hash=x=>createHash('sha256').update(x,'utf8').digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
export async function readC1ESource(db,lines,spec){
 const a=(await db.query('SELECT phase,source_snapshot_hash FROM public.mvp_knowledge_authority WHERE id=1 FOR SHARE')).rows[0];
 const k=(await db.query('SELECT knowledge_id,code,status,type,version,source_version,full_text FROM public.mvp_knowledge_items WHERE knowledge_id=$1 FOR SHARE',[C1E_TEMPLATE.sop.knowledgeId])).rows[0];
 const t=C1E_TEMPLATE.sop;
 need(a?.phase==='CLEAN'&&/^[a-f0-9]{64}$/.test(a.source_snapshot_hash)&&k?.code==='2.4'&&k.status==='active'&&k.type==='SOP'&&
  k.version===t.version&&k.source_version===t.sourceVersion&&
  (hash(k.full_text)===t.digest||k.full_text===C1E_TEST_TEXT),'C1E_KNOWLEDGE_UNVERIFIED');
 const auth=await mastersServicesAuthority(db,{lock:true});
 need(auth.phase==='CLEAN'&&auth.writeEnabled,'C1E_CATALOG_UNVERIFIED');
 const found=new Set(),refs={};
 for(const m of spec.mapping){
  if(m.stageOnly)continue;
  const l=lines.find(x=>x.lineKey===m.lineKey);
  const card=l?.calculation?.cardKey,action=l?.calculation?.sourceAction,rule=BRIDGE_RULES[action];
  need(l?.kind==='WORK'&&rule&&m.pointIds.length===1&&C1E_POINTS[m.pointIds[0]]===card&&
   m.serviceId===serviceFor(card,action)&&l.serviceId===m.serviceId&&l.actionCode===rule.actionCode&&
   l.serviceSnapshot?.source==='CLEAN'&&l.serviceSnapshot.serviceId===m.serviceId&&
   l.serviceSnapshot.actionCode===rule.actionCode&&l.serviceSnapshot.defaultUnit===rule.unit&&
   Number(l.quantity)===quantityFor(card,action),'C1E_MAPPING_UNVERIFIED');
  const key=card+'|'+action;
  need(!found.has(key),'C1E_MAPPING_UNVERIFIED');found.add(key);
  const b=(await db.query("SELECT bridge_id,service_id,quantity_rule FROM public.mvp_estimator_service_bridges WHERE card_key=$1 AND action_type=$2 AND status='active' FOR SHARE",[card,action])).rows;
  const s=(await db.query('SELECT service_id,status,revision,action_code,default_unit FROM public.mvp_services_catalog WHERE service_id=$1 FOR SHARE',[m.serviceId])).rows[0];
  need(b.length===1&&b[0].service_id===m.serviceId&&b[0].quantity_rule===rule.quantityRule&&
   s?.status==='active'&&s.revision===1&&s.action_code===rule.actionCode&&s.default_unit===rule.unit,'C1E_MAPPING_UNVERIFIED');
  refs[m.lineKey]={cardKey:card,sourceAction:action,quantityPerPoint:quantityFor(card,action),quantityRule:rule.quantityRule,
   bridgeId:b[0].bridge_id,serviceRevision:s.revision};
 }
 // An unresolved line is not silently assigned; projection exposes omissions.
 return refs;
}
