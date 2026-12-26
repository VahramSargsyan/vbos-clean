import test from 'node:test';
import assert from 'node:assert/strict';
import {applyGoalAction} from '../goals-v1.mjs';
import {progress,horizonProgress} from '../public/goals-v1-view.mjs';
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
const lotusPackage=(g)=>({format:'vbos.business-goal-lotus.v1',year:g.year,goal:g.title,groups:Array.from({length:8},(_,i)=>({title:'Synthetic group '+i,tasks:Array.from({length:8},(_,j)=>'Synthetic task '+i+'-'+j)}))});
test('lotus adds 64 private tasks without replacing existing milestones or other goals',()=>{
 let s=seeded(),g=s.goals[0];s=applyGoalAction(s,{revision:s.revision,action:'step-mark',goalId:g.id,stepId:g.steps[0].id,done:true},'2027-01-02');g=s.goals[0];
 const before=structuredClone(g);s=applyGoalAction(s,{revision:s.revision,action:'add',goal:{year:2028,title:'Other'}});
 const oldOther=structuredClone(s.goals[1]),pkg=lotusPackage(g);
 const added=applyGoalAction(s,{revision:s.revision,action:'lotus-add',goalId:g.id,package:pkg});
 const a=added.goals[0],group=a.lotus.groups[3],t=group.tasks[4];
 assert.deepEqual(a.steps,before.steps);assert.equal(a.id,before.id);assert.deepEqual(added.goals[1],oldOther);
 assert.deepEqual(progress(a),{done:0,total:64,percent:0});
 assert.throws(()=>applyGoalAction(added,{revision:added.revision,action:'lotus-add',goalId:g.id,package:pkg}),{status:409});
 const marked=applyGoalAction(added,{revision:added.revision,action:'lotus-mark',goalId:g.id,groupId:group.id,taskId:t.id,done:true},'2027-02-01');
 assert.deepEqual(progress(marked.goals[0]),{done:1,total:64,percent:1.6});assert.equal(marked.goals[0].lotus.groups[3].tasks[4].completedOn,'2027-02-01');assert.deepEqual(marked.goals[0].steps,before.steps);
 assert.throws(()=>applyGoalAction(marked,{revision:marked.revision,action:'lotus-mark',goalId:g.id,groupId:a.lotus.groups[0].id,taskId:t.id,done:true}),{status:400});
 const undo=applyGoalAction(marked,{revision:marked.revision,action:'lotus-mark',goalId:g.id,groupId:group.id,taskId:t.id,done:false},'2027-02-02');
 assert.equal(undo.goals[0].lotus.groups[3].tasks[4].completedOn,null);
});
test('lotus rejects wrong target, malformed dimensions, duplicates and stale revisions',()=>{
 const s=seeded(),g=s.goals[0],base=lotusPackage(g);
 for(const change of [{year:2026},{goal:'wrong'},{groups:base.groups.slice(1)},{groups:[...base.groups.slice(0,7),base.groups[0]]},{groups:base.groups.map((x,i)=>i?x:{...x,tasks:Array(8).fill('same')})}]){
  assert.throws(()=>applyGoalAction(s,{revision:s.revision,action:'lotus-add',goalId:g.id,package:{...base,...change}}),{status:400});
 }
 assert.throws(()=>applyGoalAction(s,{revision:0,action:'lotus-add',goalId:g.id,package:base}),{status:409});
});
test('batch import validates every goal atomically, preserves populated lotus and marks, rejects retries',()=>{
 let s=seeded();const g=s.goals[0];s=applyGoalAction(s,{revision:s.revision,action:'add',goal:{year:2028,title:'Other',steps:['Keep']}});
 const other=s.goals[1];const one=lotusPackage(g),two=lotusPackage(other);
 s=applyGoalAction(s,{revision:s.revision,action:'lotus-add',goalId:g.id,package:one});
 const grp=s.goals[0].lotus.groups[0],t=grp.tasks[0];
 s=applyGoalAction(s,{revision:s.revision,action:'lotus-mark',goalId:g.id,groupId:grp.id,taskId:t.id,done:true},'2027-01-02');
 const saved=structuredClone(s);
 const pack={format:'vbos.business-goal-lotus.batch.v1',lotuses:[one,two]};
 assert.throws(()=>applyGoalAction(s,{revision:s.revision,action:'lotus-batch',package:{...pack,lotuses:[one,two,{...two,goal:'Missing'}]}}),{status:400});
 assert.deepEqual(s,saved);
 const result=applyGoalAction(s,{revision:s.revision,action:'lotus-batch',package:pack});
 assert.deepEqual(result.goals[0],saved.goals[0]);assert.deepEqual(result.goals[1].steps,other.steps);assert.equal(progress(result.goals[1]).total,64);
 assert.throws(()=>applyGoalAction(result,{revision:result.revision,action:'lotus-batch',package:pack}),{status:409});
});
test('optional third lotus level rolls completion up without changing other tasks or original stages',()=>{
 let s=seeded(),g=s.goals[0];s=applyGoalAction(s,{revision:s.revision,action:'lotus-add',goalId:g.id,package:lotusPackage(g)});
 const before=structuredClone(s),group=s.goals[0].lotus.groups[0],t=group.tasks[0];
 const args={goalId:g.id,groupId:group.id,taskId:t.id};
 const act=(action,extra={})=>s=applyGoalAction(s,{...args,...extra,revision:s.revision,action},'2027-01-02');
 const add=titles=>act('lotus-child-add',{titles});
 assert.throws(()=>add(Array(9).fill('x')),{status:400});assert.throws(()=>add(['x','X']),{status:400});
 add(['One','Two']);const a=s.goals[0].lotus.groups[0].tasks[0];assert.equal(a.children.length,2);
 assert.deepEqual(s.goals[0].steps,before.goals[0].steps);assert.deepEqual(s.goals[0].lotus.groups.slice(1),before.goals[0].lotus.groups.slice(1));
 assert.throws(()=>act('lotus-mark',{done:true}),{status:409});
 act('lotus-child-mark',{childId:a.children[0].id,done:true});assert.equal(s.goals[0].lotus.groups[0].tasks[0].done,false);
 act('lotus-child-mark',{childId:a.children[1].id,done:true});assert.equal(s.goals[0].lotus.groups[0].tasks[0].done,true);
 assert.equal(progress(s.goals[0]).done,1);assert.equal(s.goals[0].lotus.groups[0].tasks[0].completedOn,'2027-01-02');
 assert.throws(()=>add(['Three']),{status:409});
 act('lotus-child-mark',{childId:a.children[0].id,done:false});assert.equal(s.goals[0].lotus.groups[0].tasks[0].done,false);assert.equal(s.goals[0].lotus.groups[0].tasks[0].completedOn,null);
 add(['Three']);assert.equal(s.goals[0].lotus.groups[0].tasks[0].children.length,3);
 assert.equal(s.goals[0].lotus.groups[0].tasks[0].children[1].done,true);
 assert.throws(()=>act('lotus-child-mark',{childId:'foreign',done:true}),{status:400});
});
test('nested batch adds only unexpanded, unfinished targets; existing child states remain untouched',()=>{
 let s=seeded(),g=s.goals[0];
 s=applyGoalAction(s,{revision:s.revision,action:'lotus-add',goalId:g.id,package:lotusPackage(g)});
 g=s.goals[0];const gr=g.lotus.groups[0],args={goalId:g.id,groupId:gr.id};
 s=applyGoalAction(s,{revision:s.revision,action:'lotus-mark',...args,taskId:gr.tasks[0].id,done:true});
 s=applyGoalAction(s,{revision:s.revision,action:'lotus-child-add',...args,taskId:gr.tasks[1].id,titles:['Existing']});
 const original=structuredClone(s);const entries=gr.tasks.slice(0,3).map(t=>({year:g.year,goal:g.title,group:gr.title,task:t.title,titles:['New 1','New 2']}));
 const pkg={format:'vbos.business-goal-lotus.children.v1',entries};
 assert.throws(()=>applyGoalAction(s,{revision:s.revision,action:'lotus-child-batch',package:{...pkg,entries:[...entries,{...entries[0],task:'Missing'}]}}),{status:400});
 assert.deepEqual(s,original);
 const r=applyGoalAction(s,{revision:s.revision,action:'lotus-child-batch',package:pkg}),ts=r.goals[0].lotus.groups[0].tasks;
 assert.deepEqual(ts[0],original.goals[0].lotus.groups[0].tasks[0]);assert.deepEqual(ts[1],original.goals[0].lotus.groups[0].tasks[1]);assert.equal(ts[2].children.length,2);
 assert.throws(()=>applyGoalAction(r,{revision:r.revision,action:'lotus-child-batch',package:pkg}),{status:409});
});

test('fractional progress rises through lotus and horizon without rounding each year first',()=>{
 const goals=[2026,2027,2028,2029,2030,2031].map(year=>({year,steps:[],lotus:{groups:Array.from({length:8},()=>({tasks:Array.from({length:8},()=>({done:false}))}))}}));
 const t=goals[0].lotus.groups[0].tasks[0];
 t.children=Array.from({length:7},(_,i)=>({done:i<6}));
 assert.equal(progress(goals[0]).done,0);
 assert.equal(progress(goals[0]).percent,1.3);
 assert.deepEqual(horizonProgress(goals),{coveredYears:6,totalYears:6,percent:0.2});
 assert.deepEqual(horizonProgress([]),{coveredYears:0,totalYears:6,percent:null});
 for(const g of goals)for(const group of g.lotus.groups)for(const t of group.tasks){t.done=true;delete t.children;}
 goals[0].lotus.groups[0].tasks[0].children=Array.from({length:8},(_,i)=>({done:i<7}));
 assert.equal(progress(goals[0]).percent,99.8);
 assert.equal(horizonProgress(goals).percent,99.9);
});
test('review batch atomically renames and adds children, preserving IDs, dates, marks and unrelated years',()=>{
 let s=seeded(),g=s.goals[0];s=applyGoalAction(s,{revision:s.revision,action:'lotus-add',goalId:g.id,package:lotusPackage(g)});
 g=s.goals[0];const group=g.lotus.groups[0],t=group.tasks[0],a=group.tasks[1],b=group.tasks[2];
 s=applyGoalAction(s,{revision:s.revision,action:'lotus-mark',goalId:g.id,groupId:group.id,taskId:t.id,done:true},'2027-03-01');
 const old=structuredClone(s);
 const entry=task=>({year:g.year,goal:g.title,group:group.title,task:task.title});
 const entries=[{...entry(t),rename:'Clear title'},{...entry(a),titles:['One','Two','Three']}];
 const act=(entries,revision=s.revision)=>applyGoalAction(s,{revision,action:'lotus-review-batch',package:{format:'vbos.business-goal-lotus.review.v1',entries}});
 for(const invalid of [[...entries,{...entry(b),rename:'Clear title'}],[entries[0],{...entry(a),titles:['Dup','dup']}],[entries[0],{...entry(t),titles:['Other']}],[entries[0],{...entry(a),task:'Missing',titles:['Other']}]]){
  assert.throws(()=>act(invalid));assert.deepEqual(s,old);
 }
 assert.throws(()=>act(entries,0),{status:409});
 const result=act(entries),ts=result.goals[0].lotus.groups[0].tasks;
 assert.deepEqual(ts[0],{...old.goals[0].lotus.groups[0].tasks[0],title:'Clear title'});
 assert.equal(ts[1].id,a.id);assert.deepEqual(ts[1].children.map(x=>[x.title,x.done,x.completedOn]),[['One',false,null],['Two',false,null],['Three',false,null]]);
 assert.deepEqual(ts.slice(2),old.goals[0].lotus.groups[0].tasks.slice(2));
 assert.deepEqual(result.goals[0].lotus.groups.slice(1),old.goals[0].lotus.groups.slice(1));
 assert.throws(()=>applyGoalAction(result,{revision:result.revision,action:'lotus-review-batch',package:{format:'vbos.business-goal-lotus.review.v1',entries}}));
});
