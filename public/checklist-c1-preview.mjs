// Owner-only in-browser acceptance: no fetch, storage, real records or PostgreSQL writer.
import {projectPilot,pilotSession,evolvePilot,C1E_TEMPLATE} from '../checklist-c1-model.mjs';
import {mount} from './checklist-c1c-view.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const previewOrderId=id(503);
const runId=id(699),base='/api/checklist-c1/orders/'+previewOrderId,actor='TEST-PREVIEW';
const uuid=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/i.test(s);
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
function fail(code){throw Object.assign(Error(code),{status:409});}
// Same six already-qualified pilot work instances; fictional line/order IDs.
// These identifiers/quantities are scenario inputs, not live catalog lookups.
export function previewInput(at){
 const lines=[],mapping=[],points=[];
 for(const [point,room,fixture,install] of [['WASH-01','Кухня','Кухонная мойка','SRV-2026-0075'],['WASH-02','Ванная','Умывальник','SRV-2026-0008']]){
  points.push({id:point,room,fixture,revision:1,parameter:{value:570,unit:'мм',basis:'Только демонстрация',actor,at}});
  for(const [sourceAction,serviceId,actionCode,unit,quantity,description] of [
   ['SEWER','SRV-2026-0025','CONNECT','point',1,'Монтаж канализации'],
   ['WATER','SRV-2026-0024','CONNECT','point',2,'Монтаж воды'],
   ['FIXTURE_INSTALL',install,'INSTALL','item',1,'Установка прибора']]){
   const lineKey=id(600+lines.length);
   lines.push({lineKey,kind:'WORK',description,quantity:String(quantity),unit,
    calculation:{sourceAction,quantityPerPoint:quantity},serviceId,actionCode,
    serviceSnapshot:{serviceId,actionCode,defaultUnit:unit,source:'PREVIEW_ONLY'}});
   mapping.push({lineKey,serviceId,actionCode,pointIds:[point]});
  }
 }
 lines.push({lineKey:id(660),kind:'MATERIAL'});
 return {estimate:{id:id(501),sourceLeadId:id(502),status:'accepted',revision:3,acceptedRevision:3,workOrderId:previewOrderId},
  order:{id:previewOrderId},version:{estimateId:id(501),revision:3,snapshot:{sourceLeadId:id(502),lines}},points,mapping};
}
export function createPreviewApi(){
 let session=null;
 const snapshots=[],receipts=new Map();
 const result=(revision,before=null)=>{
  if(!session)return null;
  const run=snapshots[revision];
  if(!run)fail('C1B_REVISION_NOT_FOUND');
  const last=before===null?revision:before-1,first=Math.max(1,last-24);
  if(!Number.isInteger(last)||last<0||last>revision)fail('C1B_REVISION_NOT_FOUND');
  return {runId,revision,formatVersion:2,historyTotal:revision,historyBefore:first>1?first:null,
   run:{...run,history:run.history.slice(first-1,last)}};
 };
 return async function api(path,body){
  try{
   const u=new URL(path,'https://preview.invalid');
   if(u.origin!=='https://preview.invalid'||![base,base+'/generate',base+'/command'].includes(u.pathname))fail('CHECKLIST_PREVIEW_SCOPE');
   if(body===undefined){
    if(u.pathname!==base)fail('CHECKLIST_PREVIEW_SCOPE');
    const revision=u.searchParams.has('revision')?Number(u.searchParams.get('revision')):session?.run.revision??0;
    const before=u.searchParams.has('before')?Number(u.searchParams.get('before')):null;
    return {result:result(revision,before)};
   }
   if(u.search||!uuid(body.key))fail('CHECKLIST_PREVIEW_SCOPE');
   const fingerprint=stable({path:u.pathname,body}),prior=receipts.get(body.key);
   if(prior){if(prior.fingerprint!==fingerprint)fail('C1B_REQUEST_KEY_CONFLICT');return {result:prior.result};}
   let r;
   if(u.pathname===base+'/generate'){
    if(!session){session=pilotSession(projectPilot(previewInput(new Date().toISOString()),C1E_TEMPLATE));snapshots.push(session.run);}
    r=result(0);
   }else if(u.pathname===base+'/command'&&session&&body.runId===runId&&body.event){
    const at=new Date().toISOString(),event={...body.event,actor,at};
    if(event.type==='revisePoint')event.parameter={...event.parameter,actor,at};
    if(event.type==='sharedFront'||event.type==='pointAgreement'){
     // Expand an explicit shared confirmation into the existing immutable SOP events.
     // Validate the entire group before publishing any revision; no partial writes on error.
     let next=session.run;const staged=[];
     if(event.expectedRevision!==next.revision)fail('STALE_RUN_REVISION');
     const apply=e=>{next=evolvePilot(next,{...e,actor,at,reason:event.reason,expectedRevision:next.revision});staged.push(next);};
     if(event.type==='sharedFront'){
      if(!['tools','responsible'].includes(event.condition)||!['READY','NOT_READY'].includes(event.state))fail('INVALID_FRONT_CONDITION');
      for(const f of Object.values(next.fronts))if(f.conditions[event.condition].state!==event.state)
       apply({type:'front',frontId:f.id,condition:event.condition,state:event.state});
     }else{
      if(!Object.hasOwn(next.points,event.pointId))fail('UNKNOWN_FRONT');
      const t=next.tasks.find(t=>t.pointId===event.pointId&&t.code==='agreement');
      if(t&&t.status!=='DONE')apply({type:'complete',taskId:t.id});
      for(const f of Object.values(next.fronts).filter(f=>f.pointId===event.pointId))
       if(f.conditions.agreement.state!=='READY')apply({type:'front',frontId:f.id,condition:'agreement',state:'READY'});
     }
     snapshots.push(...staged);session=pilotSession(next);r=result(next.revision);
    }else{
     const next=session.submit(body.key,event);snapshots.push(next);r=result(next.revision);
    }
   }else fail('CHECKLIST_PREVIEW_SCOPE');
   receipts.set(body.key,{fingerprint,result:r});return {result:r};
  }catch(e){throw Object.assign(e,{status:e.status||409});}
 };
}
if(typeof document!=='undefined'){
 const root=document.querySelector('[data-checklist-preview]');
 if(root){root.dataset.c1Order=previewOrderId;mount(root,createPreviewApi(),{preview:true});}
}
