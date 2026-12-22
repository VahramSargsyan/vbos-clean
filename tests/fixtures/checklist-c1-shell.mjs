import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {pilotInput} from './checklist-c1-pilot.mjs';
const source=readFileSync(new URL('../../public/app.js',import.meta.url),'utf8');
const start=source.indexOf('function orderDetails(x){'),end=source.indexOf('function objectsView(){',start);
if(start<0||end<0)throw Error('ORDER_CARD_CONTRACT_CHANGED');
const order=pilotInput().order;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ctx={data:{legacyGoogleOrderIds:[],today:'2026-12-22'},order,
 ids:(kind,id)=>kind==='objects'&&id===order.object_id?{name:'Тестовая квартира'}:null,
 orderLogs:{},objectReturnId:null,clientReturn:null,esc,label:{open:'Открыт'},short:x=>x,
 statusButtons:()=>'',orderEdit:()=>'',workerOrderPanel:()=>'<div id="checklist-pilot"></div>',
 orderFinanceView:()=>'',orderWorklogsView:()=>'',orderContactsView:()=>'',closePreviewState:{},closePreviewModule:null,
 nativeCloseView:null,nativeCloseReceipt:{}};
vm.createContext(ctx);
export function shellHtml(){
 const card=vm.runInContext(source.slice(start,end)+'\norderDetails(order)',ctx);
 // The extracted real shell has live controls; make those inaccessible in the TEST
 // fixture, without rewriting app.js or running the application.
 // Put the fixture immediately after the existing order status, before unrelated capacity/actions.
 const marker='<div id="checklist-pilot"></div>';
 const statusLine='<p class="entity-detail-meta">Статус: Открыт</p>';
 if(!card.includes(marker)||!card.includes(statusLine))throw Error('ORDER_CARD_INSERTION_POINT_CHANGED');
 const safeCard=card.replace(marker,'').replace(statusLine,statusLine+marker).replace(/<button\b/g,'<button disabled').replace(/<h2>Редактирование заказа<\/h2>/,'')
  .replace(/<h2>Статус заказа<\/h2>/,'');
 return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; connect-src \'none\'; img-src \'none\'; form-action \'none\'">'+
 '<title>C1-A · TEST</title><link rel="stylesheet" href="/public/style.css">'+
 '<style>.c1-panel{min-width:0;overflow-wrap:anywhere}.c1-a1 strong{font-size:16px}.c1-metrics strong{font-size:15px}.c1-panel .c1-a1{padding:10px;margin:6px 0}.c1-panel .c1-metrics .card{padding:9px}.c1-section{border-top:1px solid #e2e8f0;padding:8px 0}.c1-section>summary,.c1-front>summary{min-height:44px;line-height:1.5}.c1-state{white-space:normal;text-align:center}.c1-state[data-state=NOT_READY],.c1-state[data-state=BLOCKED]{background:#fae7e5;color:#8b2520}.c1-state[data-state=READY],.c1-state[data-state=DONE]{background:#ddf3e6;color:#165b35}.c1-state[data-state=UNKNOWN]{background:#fff1cf;color:#76530a}.c1-blocked{font-size:13px;color:#8b2520}.c1-panel button{min-height:44px}.c1-panel .record .row strong{min-width:0;overflow-wrap:anywhere}.c1-panel .summary .card{min-width:0}.c1-panel .summary strong{font-size:15px}.c1-panel details{min-width:0}</style></head>'+
 '<body><header><div class="brand"><strong>VBOS</strong><small>TEST · изолированный пилот</small></div></header><main>'+safeCard+
 '</main><script type="module" src="/tests/fixtures/checklist-c1-browser-page.mjs"></script></body></html>';
}
