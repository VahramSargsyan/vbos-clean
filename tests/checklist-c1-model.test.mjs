import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPilot,pilotSession,PILOT_TEMPLATE,frontStatus,taskState,nextAction,laborUnits,FRONT_CONDITIONS} from '../checklist-c1-model.mjs';
import {pilotInput,demoSession,confirmFront,prepare,complete,finishRough,submit,taskFor,parameter,stamp} from './fixtures/checklist-c1-pilot.mjs';
const base=()=>projectPilot(pilotInput());
const task=(s,p,c)=>taskFor(s.run,p,c);
const status=(s,p,c)=>taskState(s.run,task(s,p,c).id).state;
test('accepted estimate, accepted revision, exact order and version required',()=>{
 for(const mutate of [
  x=>x.estimate.status='draft',x=>x.estimate.revision++,x=>x.version.revision++,
  x=>x.version.estimateId=x.order.id,x=>x.estimate.workOrderId=x.estimate.id,
  x=>x.version.snapshot.sourceLeadId=x.order.id
 ]){const x=pilotInput();mutate(x);assert.throws(()=>projectPilot(x),/ACCEPTED_REVISION/);}
});
test('exactly two instances per mapped quantity, stable order/point/line/service/action provenance and deterministic replay',()=>{
 const x=pilotInput(),a=projectPilot(x),b=projectPilot(structuredClone(x));
 assert.deepEqual(a,b);
 const works=a.tasks.filter(t=>t.kind==='WORK');
 assert.equal(works.length,6);
 assert.equal(new Set(works.map(t=>t.id)).size,6);
 for(const l of x.version.snapshot.lines.filter(l=>l.kind==='WORK')){
  const group=works.filter(t=>t.lineKey===l.lineKey);
  assert.equal(group.length,2);assert.deepEqual(group.map(t=>t.pointId),['WASH-01','WASH-02']);
  for(const w of group){assert.equal(w.orderId,a.orderId);assert.equal(w.estimateRevision,3);assert.equal(w.serviceId,l.serviceId);assert.equal(w.actionCode,l.actionCode);}
 }
 assert.equal(works.some(w=>w.lineKey===x.version.snapshot.lines.at(-1).lineKey),false);
 assert.equal(a.omitted.length,0);
});
test('unmapped manual/aggregate rows are visible, never guessed; invalid or material mapping rejected',()=>{
 const x=pilotInput();x.mapping.pop();const a=projectPilot(x);assert.equal(a.omitted.length,1);assert.equal(laborUnits(a).planned,4);
 for(const mutate of [x=>x.mapping[0].pointIds=['WASH-01'],x=>x.mapping[0].pointIds=['WASH-01','WASH-01'],
  x=>x.mapping[0].serviceId='SRV-9999-9999',x=>delete x.version.snapshot.lines[0].serviceSnapshot,
  x=>x.mapping.push({lineKey:x.version.snapshot.lines.at(-1).lineKey}),x=>x.version.snapshot.lines[0].quantity='2.5']){
  const y=pilotInput();mutate(y);assert.throws(()=>projectPilot(y));
 }
});
test('only explicitly chosen HVAC stage variants; no HVAC work or procedures',()=>{
 for(const heating of [false,true])for(const ufh of [false,true]){
  const run=projectPilot(pilotInput({heating,ufh}));
  assert.equal(run.stages.some(s=>s.id==='heating'),heating);
  assert.equal(run.stages.some(s=>s.id==='ufh'),ufh);
  assert.equal(run.tasks.some(t=>['heating','ufh'].includes(t.stage)),false);
 }
});
for(const condition of Object.keys(FRONT_CONDITIONS))test('SOP 2.4 '+condition+' independently gates affected work, not the other point',()=>{
 const session=pilotSession(base());
 for(const p of ['WASH-01','WASH-02']){confirmFront(session,p,'rough');prepare(session,p);}
 assert.equal(status(session,'WASH-01','sewer'),'READY');
 for(const state of ['UNKNOWN','NOT_READY']){
  submit(session,{type:'front',frontId:'WASH-01/rough',condition,state},'Тестовая причина '+condition);
  const f=frontStatus(session.run,'WASH-01/rough');
  assert.equal(f.state,state);assert.equal(f.blockers[0].key,condition);
  assert.match(f.blockers[0].reason,/Тестовая причина/);
  assert.equal(status(session,'WASH-01','sewer'),'BLOCKED');
  assert.equal(status(session,'WASH-02','sewer'),'READY');
  assert.throws(()=>complete(session,'WASH-01','sewer'),/TASK_NOT_READY/);
 }
 submit(session,{type:'front',frontId:'WASH-01/rough',condition,state:'READY'});
 assert.equal(status(session,'WASH-01','sewer'),'READY');
 const history=session.run.history.filter(h=>h.diff.frontId==='WASH-01/rough'&&h.diff.condition===condition);
 assert.deepEqual(history.map(h=>h.diff.after.state),['READY','UNKNOWN','NOT_READY','READY']);
 assert.equal(task(session,'WASH-01','sewer').status,'PENDING');
});
test('N/A for mandatory conditions forbidden; confirmation requires metadata; readiness is not QC or completed work',()=>{
 const s=demoSession();
 assert.equal(nextAction(s.run).pointId,'WASH-02');assert.equal(nextAction(s.run).kind,'WORK');
 assert.throws(()=>submit(s,{type:'front',frontId:'WASH-01/rough',condition:'tools',state:'NA'}),/INVALID_FRONT/);
 assert.throws(()=>s.submit('missing',{expectedRevision:s.run.revision,type:'front',frontId:'WASH-01/rough',condition:'tools',state:'READY'}),/METADATA/);
 assert.equal(task(s,'WASH-02','sewer').status,'PENDING');
 assert.equal(status(s,'WASH-02','sewerQC'),'BLOCKED');
 assert.equal(laborUnits(s.run).recorded,0);
});
test('unknown point parameter is explicit and cannot auto-pass agreement',()=>{
 const x=pilotInput();x.points[0].parameter=parameter(null);
 const s=pilotSession(projectPilot(x));
 assert.equal(status(s,'WASH-01','agreement'),'BLOCKED');
 assert.throws(()=>submit(s,{type:'front',frontId:'WASH-01/rough',condition:'agreement',state:'READY'}),/POINT_PARAMETER_UNKNOWN/);
 assert.equal(status(s,'WASH-02','agreement'),'READY');
});
test('570→620 keeps exact accepted source, prior facts and template; targeted recheck',()=>{
 const s=demoSession();complete(s,'WASH-02','sewer');
 complete(s,'WASH-02','sewerQC');
 const old=s.run,other=old.fronts['WASH-01/rough'];
 const event={type:'revisePoint',pointId:'WASH-02',parameter:parameter(620,'Новое подтверждение')};
 submit(s,event,'Изменена высота от чистого пола');
 assert.equal(old.points['WASH-02'].parameter.value,570);
 assert.equal(s.run.points['WASH-02'].parameter.value,620);
 assert.equal(s.run.points['WASH-02'].revision,2);
 assert.deepEqual(s.run.fronts['WASH-01/rough'],other);
 assert.equal(frontStatus(s.run,'WASH-02/rough').state,'UNKNOWN');
 assert.equal(task(s,'WASH-02','sewer').status,'RECHECK_REQUIRED');
 assert.deepEqual(task(s,'WASH-02','sewer').fact,taskFor(old,'WASH-02','sewer').fact);
 assert.deepEqual(s.run.source,old.source);
 assert.equal(s.run.history.at(-1).diff.before.parameter.value,570);
 assert.equal(s.run.history.at(-1).diff.after.parameter.value,620);
 assert.equal(s.run.history.at(-1).actor,'TEST-мастер');
 assert.equal(laborUnits(s.run).recorded,1);
 assert.equal(task(s,'WASH-02','sewerQC').status,'RECHECK_REQUIRED');
 assert.throws(()=>complete(s,'WASH-02','sewer'),/TASK_NOT_READY/);
 confirmFront(s,'WASH-02','rough');prepare(s,'WASH-02');complete(s,'WASH-02','sewer');
 assert.equal(laborUnits(s.run).recorded,1);
 const v2=structuredClone(PILOT_TEMPLATE);v2.version=2;v2.checks.route='Новая редакция трассы';
 assert.equal(projectPilot(pilotInput(),v2).template.version,2);
 assert.equal(old.template.version,1);assert.equal(old.template.checks.route,PILOT_TEMPLATE.checks.route);
 assert.throws(()=>{old.points['WASH-02'].parameter.value=1;},TypeError);
});
test('snapshots are detached; request-key replay and conflict/stale model only',()=>{
 const x=pilotInput(),initial=projectPilot(x);x.points[0].parameter.value=111;
 assert.equal(initial.points['WASH-01'].parameter.value,570);
 const s=pilotSession(initial),event={type:'front',frontId:'WASH-01/rough',condition:'access',state:'READY',expectedRevision:0,actor:'TEST',at:stamp,reason:'Доступ проверен'};
 const a=s.submit('request-1',event);assert.strictEqual(s.submit('request-1',{...event}),a);
 assert.equal(s.run.revision,1);assert.throws(()=>s.submit('request-1',{...event,state:'UNKNOWN'}),/REQUEST_KEY_CONFLICT/);
 assert.throws(()=>s.submit('request-2',event),/STALE_RUN_REVISION/);
 assert.equal(s.run.history.length,1);
});
test('rough phase accepted independently of finish; evidence gate; finish phase and final handover gated',()=>{
 const s=pilotSession(base());
 assert.equal(status(s,'ORDER','roughHandover'),'BLOCKED');
 finishRough(s);assert.equal(status(s,'ORDER','roughHandover'),'DONE');
 assert.equal(frontStatus(s.run,'WASH-01/finish').state,'UNKNOWN');
 assert.equal(status(s,'WASH-01','finish'),'BLOCKED');
 assert.equal(status(s,'ORDER','finalHandover'),'BLOCKED');
 confirmFront(s,'WASH-02','finish');assert.equal(status(s,'WASH-02','finish'),'READY');
 assert.equal(status(s,'WASH-01','finish'),'BLOCKED');complete(s,'WASH-02','finish');
 confirmFront(s,'WASH-01','finish');complete(s,'WASH-01','finish');complete(s,'ORDER','finalHandover');
 assert.equal(status(s,'ORDER','finalHandover'),'DONE');
 assert.equal(laborUnits(s.run).recorded,6);
 assert.deepEqual([s.run.metrics.plan,s.run.metrics.actual,s.run.metrics.progress],[null,null,null]);
 assert.equal(s.run.source.order.status,'open'); // NOT WorkOrder Close
 assert.equal(s.run.tasks.filter(t=>t.kind==='WORK').length,6);
});
test('cancellation is history and does not silently pass a dependent task',()=>{
 const s=demoSession();submit(s,{type:'cancel',taskId:task(s,'WASH-02','sewer').id},'Отклонение TEST');
 assert.equal(status(s,'WASH-02','sewer'),'CANCELLED');
 assert.equal(status(s,'WASH-02','sewerQC'),'BLOCKED');
 assert.equal(s.run.history.at(-1).type,'cancel');
 assert.equal(laborUnits(s.run).recorded,0);
});
