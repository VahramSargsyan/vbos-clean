import test from 'node:test';
import assert from 'node:assert/strict';
import {applyGoalAction} from '../goals-v1.mjs';
import {progress} from '../public/goals-v1-view.mjs';
const empty={revision:0,goals:[]};
const pkg={format:'vbos.business-goals.v1',goals:[{year:2027,title:'Synthetic target',description:'Test only',deadline:'2027-12-31',steps:['First','Second']}]};
const seeded=()=>applyGoalAction(empty,{revision:0,action:'import',package:pkg});
test('import is private-plan only, initializes unchecked steps, stable IDs and date',()=>{
 const s=seeded(),g=s.goals[0];assert.equal(s.revision,1);assert.equal(g.steps.length,2);assert.deepEqual(progress(g),{done:0,total:2,percent:0});assert.equal(g.steps[0].completedOn,null);
 const t=applyGoalAction(s,{revision:1,action:'step-mark',goalId:g.id,stepId:g.steps[0].id,done:true},'2027-01-02');
 assert.equal(t.goals[0].id,g.id);assert.equal(t.goals[0].steps[0].completedOn,'2027-01-02');assert.equal(progress(t.goals[0]).percent,50);assert.equal(s.goals[0].steps[0].done,false);
});
test('stale revisions and repeat import cannot overwrite',()=>{
 const s=seeded();assert.throws(()=>applyGoalAction(s,{revision:0,action:'import',package:pkg}),{status:409});assert.throws(()=>applyGoalAction(s,{revision:1,action:'import',package:pkg}),{status:409});
});
test('invalid date, year and duplicate milestones rejected',()=>{
 for(const fields of [{year:2032},{deadline:'2027-02-31'},{steps:['x','X']}])assert.throws(()=>applyGoalAction(empty,{revision:0,action:'import',package:{...pkg,goals:[{...pkg.goals[0],...fields}]}}),{status:400});
});
test('add, edit, milestone and undo preserve unrelated goals and stable identifiers',()=>{
 let s=seeded(),g=s.goals[0];s=applyGoalAction(s,{revision:s.revision,action:'add',goal:{year:2028,title:'Another'}});assert.deepEqual(s.goals[0],g);
 s=applyGoalAction(s,{revision:s.revision,action:'edit',goalId:g.id,goal:{title:'Updated',description:'New',deadline:'2027-11-01'}});assert.equal(s.goals[0].id,g.id);assert.deepEqual(s.goals[0].steps,g.steps);
 s=applyGoalAction(s,{revision:s.revision,action:'step-add',goalId:g.id,title:'Third'});assert.equal(s.goals[0].steps.length,3);
 s=applyGoalAction(s,{revision:s.revision,action:'step-mark',goalId:g.id,stepId:g.steps[0].id,done:true},'2027-01-02');
 s=applyGoalAction(s,{revision:s.revision,action:'step-mark',goalId:g.id,stepId:g.steps[0].id,done:false},'2027-01-03');
 assert.equal(s.goals[0].steps[0].completedOn,null);
});
