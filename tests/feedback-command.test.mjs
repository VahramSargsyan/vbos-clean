import test from 'node:test';import assert from 'node:assert/strict';import {normalizeFeedbackCommand as cmd,normalizeFeedbackRead as read} from '../feedback-command-contract.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status;}}
const id='11111111-1111-4111-8111-111111111111';
const w={kind:'worker',targetId:id,revision:1,status:'discussed',wentWell:' actual ',difficulties:null,nextStep:null};
const c={kind:'customer',targetId:id,revision:1,status:'answered',functionStatus:'not_checked',satisfaction:0,clarity:null,improvement:null,nextStep:null};
test('strict factual worker and customer commands; nullable but explicit questions',()=>{
 assert.equal(cmd(w,E).wentWell,'actual');assert.equal(cmd(c,E).satisfaction,0);
 assert.equal(cmd({...c,satisfaction:null},E).satisfaction,null);
 for(const x of [{...w,difficulties:undefined},{...w,wentWell:null},{...w,status:'deferred'},{...c,satisfaction:'0'},{...c,payment:'paid'},{...c,satisfaction:11},{...c,satisfaction:null,functionStatus:null},{...c,status:'sent'}])assert.throws(()=>cmd(x,E),e=>e.status===400);
 assert.deepEqual(cmd({kind:'worker',targetId:id,revision:1,status:'not_applicable'},E),{kind:'worker',targetId:id,revision:1,status:'not_applicable'});
});
test('read limited to real pending or exact target, default customer due only',()=>{
 assert.deepEqual(read({kind:'customer',operation:'pending'},E),{kind:'customer',operation:'pending',query:'',dueOnly:true});
 assert.deepEqual(read({kind:'worker',operation:'item',targetId:id},E),{kind:'worker',operation:'item',targetId:id});
 for(const x of [{kind:'worker',operation:'all'},{kind:'worker',operation:'pending',dueOnly:true},{kind:'customer',operation:'item',query:'name'},{kind:'customer',operation:'item',targetId:id,extra:'x'}])assert.throws(()=>read(x,E),e=>e.status===400);
});
