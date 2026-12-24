import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectEstimateExecution,evolveEstimateExecution,planTaskState} from '../checklist-c1-estimate-execution.mjs';
import {executionFixture} from './fixtures/c1-estimate-execution-fixture.mjs';
const at='2026-12-24T12:00:00Z',actor='TEST-owner';
const command=(run,event)=>evolveEstimateExecution(run,{...event,actor,at,reason:'TEST confirmed',expectedRevision:run.revision});
test('real room plan creates one agreement per actual fixture, work only after explicit approval and SOP front readiness',()=>{
 let r=projectEstimateExecution(executionFixture());
 const ids=Object.keys(r.approvals),front='area-0/rough',work=r.tasks.find(t=>t.kind==='WORK'&&t.stage==='water');
 assert.equal(ids.length,2);assert.equal(work.quantity,'4.000');
 assert.equal(r.areas[0].materials[0].quantity,'8.000');
 assert.equal(planTaskState(r,work.id).state,'BLOCKED');
 assert.throws(()=>command(r,{type:'front',frontId:front,condition:'agreement',state:'READY'}),/POINT_PARAMETER_UNKNOWN/);
 r=command(r,{type:'revisePoint',pointId:ids[0],agreement:{mode:'SOP'}});
 assert.throws(()=>command(r,{type:'revisePoint',pointId:ids[1],agreement:{mode:'CUSTOM',side:'left',offsetCm:20,waterHeightCm:60}}),/INVALID_PLAN_AGREEMENT/);
 r=command(r,{type:'revisePoint',pointId:ids[1],agreement:{mode:'CUSTOM',side:'right',offsetCm:20,waterHeightCm:60,sewerHeightCm:45}});
 assert.equal(r.points['area-0'].parameter.value,2);
 for(const condition of ['scope','agreement','access','place','materials','tools','conflicts','utilities','responsible','evidence','schedule','departure','onsite']){
  const extra=condition==='scope'?{scope:{scale:'SMALL',section:'Ванная',expectedDuration:'2 hours',sufficient:true}}:condition==='evidence'?{evidenceRef:'synthetic:photo',written:true,currentArea:true}:condition==='schedule'?{startDate:'2026-12-24'}:{};
  r=command(r,{type:'front',frontId:front,condition,state:'READY',...extra});
 }
 assert.equal(planTaskState(r,work.id).state,'READY');
 r=command(r,{type:'complete',taskId:work.id});assert.equal(planTaskState(r,work.id).state,'DONE');
 const before=r;assert.throws(()=>command(r,{type:'complete',taskId:work.id}),/TASK_NOT_READY/);
 r=command(r,{type:'revisePoint',pointId:ids[1],agreement:{mode:'CUSTOM',side:'right',offsetCm:30,waterHeightCm:60,sewerHeightCm:45}});
 assert.equal(r.tasks.find(t=>t.id===work.id).status,'RECHECK_REQUIRED');
 assert.equal(before.tasks.find(t=>t.id===work.id).status,'DONE');
 assert.equal(planTaskState(r,work.id).state,'BLOCKED');
 assert.equal(r.history.length,r.revision);
});
test('unaccepted and missing order never generate execution',()=>{
 const f=executionFixture();f.estimate.status='draft';assert.throws(()=>projectEstimateExecution(f),/согласованной сметы/);
});
