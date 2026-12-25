import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {readLegacyOrderArchive,legacyOrderArchiveAction} from '../legacy-order-archive.mjs';
class E extends Error{constructor(status,m){super(m);this.status=status;}}
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
const native='55555555-5555-4555-8555-555555555555';
const prefix='legacy_order_archive_v1:';
function fixture({blocked=false}={}){
 const settings=new Set(),calls=[];
 const rows=ids.map((id,i)=>({id,status:i%2?'active':'open',legacy:true,has_session:blocked&&i===0,has_task:false,has_presence:false})).concat({id:native,status:'open',legacy:false});
 const client={async query(sql,args){calls.push(sql);if(sql.includes('FOR UPDATE'))return {rows:rows.filter(r=>args[0].includes(r.id))};
  if(sql.startsWith('INSERT INTO public.mvp_settings')){for(const k of args[0])settings.add(k);return {rowCount:args[0].length};}
  if(sql.startsWith('DELETE FROM public.mvp_settings')){for(const k of args[0])settings.delete(k);return {rowCount:args[0].length};}
  if(sql.includes('SELECT setting_key'))return{rows:args[0].filter(k=>settings.has(k)).map(setting_key=>({setting_key}))};
  return{rows:[]};},release(){}};
 return {settings,calls,action:(type,orderIds)=>legacyOrderArchiveAction({pool:{connect:async()=>client},type,p:{orderIds},uuid:x=>x,AppError:E})};
}
test('archive four legacy orders, replay and restore without mutating their status',async()=>{
 const x=fixture();
 assert.equal((await x.action('legacy_orders_archive',ids)).count,4);
 assert.deepEqual([...x.settings],ids.map(id=>prefix+id));
 await x.action('legacy_orders_archive',ids);
 assert.equal(x.settings.size,4);
 await x.action('legacy_orders_restore',[ids[0]]);assert.equal(x.settings.size,3);
 assert.ok(x.calls.filter(s=>/^(INSERT|UPDATE|DELETE)/.test(s)).every(s=>/public\.mvp_settings/.test(s)));
});
test('reject mixed native/legacy, duplicate IDs, active task/session or presence before archive write',async()=>{
 for(const [x,selection] of [[fixture(),[ids[0],native]],[fixture(),[ids[0],ids[0]]],[fixture({blocked:true}),ids]]){
  await assert.rejects(x.action('legacy_orders_archive',selection),e=>[400,409].includes(e.status));
  assert.equal(x.settings.size,0);assert.ok(!x.calls.some(s=>s.startsWith('INSERT')));
 }
});
test('archive read uses verified provenance and bounded settings key without reading authentication settings',async()=>{
 const result=await readLegacyOrderArchive({query:async(sql,args)=>{assert.match(sql,/mvp_legacy_import_map/);assert.equal(args[0],prefix);assert.match(sql,/LIMIT 501/);return {rows:ids.map(id=>({id}))};}});
 assert.deepEqual(result,ids);
});
test('main list contains only non-archived records, archive remains expandable, canonical status unchanged',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const extract=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)));
 const data={today:'2026-12-25',objects:[],leads:[],orders:[...ids.map((id,i)=>({id,title:'LEGACY-'+i,status:i%2?'active':'open'})),{id:native,title:'NATIVE',status:'active'}],legacyGoogleOrderIds:ids,archivedLegacyOrderIds:ids,listsTruncated:false};
 const ctx=vm.createContext({data,orderDetailId:null,objectOrdersCard:{items:[]},esc:x=>String(x??''),ids:()=>null,label:{open:'Открыт',active:'В работе'},short:x=>String(x).slice(0,10),entityListCard:(_kind,x,title,sub,extra)=>'<article>'+title+' '+extra+'</article>',select:()=>'',option:()=>'',formField:()=>'',form:()=>''});
 vm.runInContext(extract('function isLegacyOrderArchived','async function loadObjectCardOrders')+'\n'+extract('function ordersView','function historyView'),ctx);
 const html=vm.runInContext('ordersView()',ctx);
 const [visible,archive]=html.split('<details class="card"><summary>Архив старых заказов');
 assert.match(visible,/Активных: 1/);assert.match(visible,/NATIVE/);assert.doesNotMatch(visible,/LEGACY-/);
 assert.match(archive,/\(4\)/);for(let i=0;i<4;i++)assert.match(archive,new RegExp('LEGACY-'+i));
 assert.deepEqual(data.orders.slice(0,4).map(o=>o.status),['open','active','open','active']);
 data.archivedLegacyOrderIds=[];
 const before=vm.runInContext('ordersView()',ctx);assert.match(before,/Архивировать старые заказы \(4\)/);
});
