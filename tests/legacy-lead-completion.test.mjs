import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {readLegacyLeadCompletion,legacyLeadCompletionAction,assertLegacyLeadNotCompleted} from '../legacy-lead-completion.mjs';
const id='11111111-1111-4111-8111-111111111111';
class E extends Error{constructor(status,m){super(m);this.status=status;}}
function fixture({status='won',revision=2,linked=true,has_order=false}={}){
 let value;const calls=[]; const db={async query(sql,args=[]){calls.push(sql);
  if(sql.includes('FROM public.mvp_leads WHERE'))return {rows:[{id,status,revision}]};
  if(sql.startsWith('SELECT EXISTS'))return {rows:[{linked,has_order}]};
  if(sql.startsWith('INSERT INTO public.mvp_settings')){value=args[1];return {rowCount:1};}
  if(sql.startsWith('SELECT setting_value'))return {rows:value?[{setting_value:value}]:[]};
  return {rows:[]};},release(){}};
 const doIt=(type,rev=2)=>legacyLeadCompletionAction({pool:{connect:async()=>db},type,p:{leadId:id,revision:rev},uuid:x=>x,safeRevision:x=>x,AppError:E});
 return {db,calls,doIt,get value(){return value;}};
}
test('owner disposition is idempotent and reversible; no status or financial writes',async()=>{
 const f=fixture();assert.equal((await f.doIt('legacy_lead_complete')).completed,true);
 assert.equal((await f.doIt('legacy_lead_complete')).completed,true);
 await assert.rejects(assertLegacyLeadNotCompleted(f.db,id,E),e=>e.status===409);
 assert.equal((await f.doIt('legacy_lead_reopen')).completed,false);
 await assertLegacyLeadNotCompleted(f.db,id,E);
 assert.equal(f.value,'reopened');assert.ok(f.calls.filter(s=>/^(INSERT|UPDATE|DELETE)/.test(s)).every(s=>s.includes('public.mvp_settings')));
});
test('reject new/lost, stale revision, no linked client or existing order',async()=>{
 for(const opts of [{status:'new'},{status:'lost'},{revision:3},{linked:false},{has_order:true}]){
  const f=fixture(opts);await assert.rejects(f.doIt('legacy_lead_complete'),e=>e.status===409);assert.ok(!f.calls.some(s=>s.startsWith('INSERT')));
 }
});
test('eligible handoffs are bounded by visible leads and require no real order',async()=>{
 const result=await readLegacyLeadCompletion({query:async(q,a)=>{assert.deepEqual(a[0],[id]);assert.match(q,/l.status='won'/);assert.match(q,/NOT EXISTS\(SELECT 1 FROM public.mvp_orders/);return{rows:[{id,completed:true}]};}},[id]);assert.deepEqual(result,{eligibleIds:[id],completedIds:[id]});
});
test('completed queue is separated from won lead status and retains restore action',()=>{
 const s=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(s,/!completedLegacyLeads.has\(lead.id\)/);assert.match(s,/data-legacy-lead-history/);assert.match(s,/data-legacy-lead-reopen/);
});
