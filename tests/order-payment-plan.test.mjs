import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {orderPaymentPlanRead,orderPaymentPlanSave} from '../order-payment-plan.mjs';
const id='11111111-1111-4111-8111-111111111111',key='22222222-2222-4222-8222-222222222222',key2='33333333-3333-4333-8333-333333333333';
class E extends Error{constructor(status,m){super(m);this.status=status;}}
const uuid=v=>{if(!/^[0-9a-f-]{36}$/.test(v||''))throw new E(400,'uuid');return v;};
const safeDate=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||new Date(v).toISOString().slice(0,10)!==v)throw new E(400,'date');return v;};
function fixture({status='open',legacy=false,estimate_total=null,exists=true,raw=null}={}){
 const calls=[];let releases=0,commits=0;
 const db={async query(sql,args=[]){calls.push({sql,args});
  if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rows:[]};
  if(sql==='COMMIT'){commits++;return {rows:[]};}
  if(sql.includes('FROM public.mvp_orders'))return {rows:exists?[{id,status,legacy,estimate_total}]:[]};
  if(sql.startsWith('SELECT setting_value'))return {rows:raw===null?[]:[{setting_value:raw}]};
  if(sql.startsWith('INSERT INTO public.mvp_settings')){assert.equal(args[0],'order_payment_plan_v1:'+id);raw=args[1];return {rows:[]};}
  throw Error('Unexpected query: '+sql);
 },release(){releases++;}};
 const opts={pool:{async connect(){return db;}},uuid,safeDate,AppError:E};
 return {calls,read:()=>orderPaymentPlanRead({...opts,orderId:id}),save:p=>orderPaymentPlanSave({...opts,p}),get raw(){return raw;},get releases(){return releases;},get commits(){return commits;}};
}
const p={orderId:id,amountAMD:'240000',dueDate:'2026-12-29',revision:0,requestKey:key};
test('unknown and accepted estimate are distinct; GET never writes',async()=>{
 const x=fixture(),y=fixture({estimate_total:'240000.000'});
 assert.deepEqual(await x.read(),{version:'ORDER_PAYMENT_PLAN_V1',orderId:id,source:'NONE',revision:0,amountAMD:null,dueDate:null,editable:true});
 assert.equal((await y.read()).source,'ACCEPTED_ESTIMATE');assert.equal((await y.read()).amountAMD,'240000');
 assert.ok(![...x.calls,...y.calls].some(q=>q.sql.startsWith('INSERT')));
});
test('save, normalize, reload, exact retry and revision conflict, no ledger writes',async()=>{
 const x=fixture();
 const saved=await x.save({...p,amountAMD:'240000,000'});assert.equal(saved.plan.amountAMD,'240000');assert.equal(saved.plan.revision,1);
 assert.equal(saved.plan.dueDate,p.dueDate);assert.equal((await x.read()).source,'MANUAL');
 assert.equal((await x.save(p)).deduplicated,true);
 await assert.rejects(x.save({...p,amountAMD:'1'}),e=>e.status===409);
 await assert.rejects(x.save({...p,requestKey:key2}),e=>e.status===409);
 assert.equal((await x.save({...p,revision:'1',amountAMD:'0',dueDate:'',requestKey:key2})).plan.amountAMD,'0');
 assert.equal((await x.read()).dueDate,null);
 await assert.rejects(x.save(p),e=>e.status===409);
 const writes=x.calls.filter(q=>q.sql.startsWith('INSERT')||q.sql.startsWith('UPDATE')||q.sql.startsWith('DELETE'));
 assert.equal(writes.length,2);assert.ok(writes.every(q=>q.sql.startsWith('INSERT INTO public.mvp_settings')));
 assert.ok(x.calls.some(q=>q.sql.includes('FOR UPDATE OF o')));
});
test('invalid dates, amounts, extra fields, missing order and closed or legacy orders refused',async()=>{
 for(const bad of ['-1','NaN','Infinity','1e3','','1.1234','100000000000000000']){
  const x=fixture();await assert.rejects(x.save({...p,amountAMD:bad}),e=>e.status===400);assert.equal(x.raw,null);
 }
 for(const extra of [{dueDate:'2026-02-30'},{revision:-1},{operationType:'INCOME'}]){
  const x=fixture();await assert.rejects(x.save({...p,...extra}),e=>e.status===400);assert.equal(x.raw,null);
 }
 for(const status of ['done','cancelled']){const x=fixture({status});assert.equal((await x.read()).editable,false);await assert.rejects(x.save(p),e=>e.status===409);}
 const l=fixture({legacy:true});await assert.rejects(l.save(p),e=>e.status===409);
 const missing=fixture({exists:false});await assert.rejects(missing.save(p),e=>e.status===404);
 const corrupt=fixture({raw:'not-json'});await assert.rejects(corrupt.save(p),e=>e.status===503);assert.equal(corrupt.raw,'not-json');
});
test('UI outstanding uses exact decimals, avoids unknown and never negative, and order buttons remain distinct',()=>{
 const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf('function orderPlanRemainingAMD'),src.indexOf('function orderPaymentPlanView'));
 const context={};runInNewContext(fn,context);
 assert.equal(context.orderPlanRemainingAMD('240000','100000.000000'),'140000.000000');
 assert.equal(context.orderPlanRemainingAMD('1.001','0.000001'),'1.000999');
 assert.equal(context.orderPlanRemainingAMD('240000','250000'),'0.000000');
 assert.equal(context.orderPlanRemainingAMD('240000',null),null);
 assert.equal(context.orderPlanRemainingAMD(null,'5'),null);
 assert.match(src,/class="order-work-actions"><button type="button" class="primary wide-button"/);
 assert.match(src,/class="wide-button" data-workflow-open="log"/);
 assert.match(src,/data-order-payment-plan-form/);
});
