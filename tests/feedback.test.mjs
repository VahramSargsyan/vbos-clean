import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFeedback} from '../feedback.mjs';
import {readFileSync} from 'node:fs';
class E extends Error{constructor(status,message){super(message);this.status=status;}}
const id='11111111-1111-4111-8111-111111111111',uuid=x=>{if(x!==id)throw new E(400,'ID');return x;};
const w=(x={})=>normalizeFeedback('worker',{workerDayId:id,revision:1,status:'deferred',...x},uuid,E);
const c=(x={})=>normalizeFeedback('customer',{orderId:id,revision:1,status:'prepared',...x},uuid,E);
test('feedback pilot never invents worker discussion or customer score',()=>{
 assert.deepEqual(w().values,['','','']);
 assert.deepEqual(c().values,[null,null,null,'','']);
 assert.equal(c({status:'answered',satisfaction:0}).values[1],0);
 assert.equal(c({status:'answered',functionStatus:'not_checked'}).values[1],null);
 for(const p of [{status:'discussed'},{wentWell:'not discussed'},{status:'not_applicable',difficulties:'unconfirmed'},{score:100}])assert.throws(()=>w(p),e=>e.status===400);
 for(const p of [{status:'answered'},{status:'answered',satisfaction:11},{status:'answered',satisfaction:-1},{status:'answered',satisfaction:'2.5'},{status:'sent',satisfaction:0},{status:'answered',functionStatus:'yes',payment:'paid'}])assert.throws(()=>c(p),e=>e.status===400);
 assert.deepEqual(w({status:'discussed',wentWell:'  actual  ',revision:'2'}),{id,rev:2,status:'discussed',values:['actual','','']});
});
test('SQL inserts only on new status transitions; source boundaries and immutable history',()=>{
 const sql=readFileSync(new URL('../migrations/feedback_pilot_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8');
 assert.match(sql,/OLD.status='open' AND NEW.status='closed'/);
 assert.match(sql,/OLD.status IN \('open','active'\) AND NEW.status='done'/);
 assert.match(sql,/completion_date\+7/);
 assert.match(sql,/BEFORE UPDATE OR DELETE/);
 const ui=readFileSync(new URL('../public/workers.js',import.meta.url),'utf8');
 assert.match(ui,/Нет ответа/);
 assert.match(ui,/record.satisfaction\?\?''/);
 assert.match(ui,/VBOS ничего не отправляет/);
});
