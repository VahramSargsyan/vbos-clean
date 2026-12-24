import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {
 listPlumbingItems,plumbingStandardForCard,calculatePlumbingEstimate,
 calculatePlumbingEstimateBatch,summarizePlumbingEstimateBatch,plumbingQuoteRows
} from '../public/estimate-plumbing.mjs';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const legacy=readFileSync(new URL('./fixtures/legacy/EstimatorUi_v1_5_0.snippets.txt',import.meta.url),'utf8');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const moduleRef={listPlumbingItems,plumbingStandardForCard,calculatePlumbingEstimate,
 calculatePlumbingEstimateBatch,summarizePlumbingEstimateBatch,plumbingQuoteRows};
const lead={id:'00000000-0000-4000-8000-000000000001',title:'Объект: сантехника',status:'qualified'};
const picker={leads:[lead]};
function extract(first,last){
 const a=app.indexOf(first),b=app.indexOf(last,a+first.length);
 assert.ok(a>=0&&b>a,'missing '+first+' -> '+last);
 return app.slice(a,b);
}
function renderEstimator(subtab='calculator',state={}){
 const script=extract('function templateMarkup(){','async function templateRefresh(){')+extract('function estimatorView(){','function estimateAMD(x){');
 const context={templateUI:{items:[],open:false,selected:null},estimatorSubtab:subtab,data:picker,estimateUI:{leadId:null},plumbingUI:{module:moduleRef},
  plumbingWorkspace:l=>'<section data-bound-lead="'+esc(l.id)+'"></section>',
  plumbingWizardMarkup:()=>'<section data-plumbing-wizard>Мастер</section>',
  estimateAMD:x=>String(x)+' AMD',esc,label:{qualified:'В работе'},estimatorBridgeMarkup:()=>'',...state};
 return runInNewContext(script+';estimatorView()',context);
}
function resultPreview(bound){
 const wizard=extract('function plumbingWizardMarkup(){','function plumbingCaptureSelection(){');
 const preview=calculatePlumbingEstimateBatch({tariff:'STANDARD_PLUS',
  cards:[{cardKey:'WC',quantity:1,water:true,sewer:true,install:true,waterPrice:'1700',sewerPrice:'600',installPrice:'8000'}],
  extraMaterials:true,extraMaterialsAmount:'2500',extraMaterialsNote:'крепёж',
  includeMaterials:false,applyFixedReferencePrices:false});
 const context={plumbingUI:{module:moduleRef},plumbingWizard:{step:3,preview,pricedResult:null,quotePrices:{}},
  estimateUI:{result:bound?{estimate:{status:'draft'}}:null,editor:bound?{lines:[]}:null},
  estimateAMD:x=>String(x)+' AMD',esc,plumbingPriceEditorMarkup:()=>'<div>editor</div>'};
 return runInNewContext(extract('function plumbingDisplayQuantity(','function plumbingCalculatorView(){')+wizard+';plumbingWizardMarkup()',context);
}

test('legacy estimator tabs remain accessible under grouped Tools navigation',()=>{
 for(const item of ['data-tab="calculator"','data-tab="prices"','data-tab="cards"'])
  assert.ok(legacy.includes(item),item);
 const menu=html.indexOf('<button data-tab="estimator">Калькуляция</button>');
 assert.ok(menu>0);
 assert.ok(menu>html.indexOf('data-tab="crm"'));
 assert.ok(menu>html.indexOf('<div class="nav-section-label">'));
 assert.ok(menu>html.indexOf('Инструменты'));
 assert.equal((html.match(/data-tab="estimator"/g)||[]).length,1);
 assert.match(app,/tab==='estimator'\?estimatorView\(\)/);
 assert.match(app,/if\(tab==='estimator'\)\{estimatorSubtab='calculator';void ensurePlumbingCalculator\(\);/);
 assert.match(app,/tab==='estimator'\)render\(\)/);
});

test('standalone first screen works without preexisting Lead Estimate and explains saving',()=>{
 const out=renderEstimator();
 for(const text of ['Калькуляция','Расчёт','Цены','Карточки','data-estimator-bind',
  'data-estimator-create-lead','estimatorLeadId','data-plumbing-wizard','data-template-action="list"','data-template-action="create"'])
  assert.ok(out.includes(text),text);
 assert.ok(out.includes('рассчитать сразу'));
 assert.ok(out.includes('Объект: сантехника'));
 assert.ok(!out.includes('data-bound-lead'));
});

test('historical Prices panel renders source-backed prices, without claiming global mutation',()=>{
 const out=renderEstimator('prices');
 assert.match(out,/Цены и тарифы/);
 assert.match(out,/Economy/);
 assert.match(out,/Standard\+/);
 assert.match(out,/VIP/);
 assert.match(out,/30.08.2026/);
 assert.match(out,/нет сохранения глобальных цен/);
 assert.ok(out.includes('Унитаз'));
 assert.ok(out.includes('от'));
 assert.ok(out.includes('<table>'));
});

test('system Cards panel shows known item counts and a route back to calculate',()=>{
 const out=renderEstimator('cards');
 assert.match(out,/Карточки приборов/);
 assert.ok(out.includes('data-estimator-use-card="WC"'));
 assert.equal((out.match(/data-estimator-use-card=/g)||[]).length,listPlumbingItems().length);
 assert.match(out,/Системные карточки старого Estimator/);
});

test('Lead bound screen uses old 3-stage wizard and create/save existing PostgreSQL draft',()=>{
 const bound=renderEstimator('calculator',{estimateUI:{leadId:lead.id}});
 assert.ok(bound.includes('data-bound-lead="'+lead.id+'"'));
 const source=extract('function plumbingWorkspace(lead){','// EST-PARITY-NAV:');
 const state={tab:'estimator',estimateUI:{loaded:true,result:{estimate:null}},
  plumbingDraftPanelOpen:false,plumbingWizardMarkup:()=>'<section data-plumbing-wizard>Мастер</section>',
  estimateView:()=>'<form data-act="estimate_create"></form>',esc};
 const view=runInNewContext(source+';plumbingWorkspace('+JSON.stringify(lead)+')',state);
 assert.match(view,/data-plumbing-wizard/);
 assert.match(view,/data-act="estimate_create"/);
 assert.match(view,/К выбору лида/);
 state.estimateUI={loaded:true,result:{estimate:{status:'draft'}}};
 state.estimateView=()=>'<form data-act="estimate_save"></form>';
 const draft=runInNewContext(source+';plumbingWorkspace('+JSON.stringify(lead)+')',state);
 assert.match(draft,/data-plumbing-wizard/);
 assert.match(draft,/data-act="estimate_save"/);
 state.estimateUI={loaded:true,result:{estimate:{status:'accepted'}}};
 const accepted=runInNewContext(source+';plumbingWorkspace('+JSON.stringify(lead)+')',state);
 assert.doesNotMatch(accepted,/data-plumbing-wizard/);
});

test('preview cannot be transferred without an owner-bound draft; can transfer after draft exists',()=>{
 const free=resultPreview(false);
 assert.match(free,/data-pw-add disabled aria-disabled="true"/);
 assert.match(free,/Выбери лид. Кнопка сохранения создаст черновик автоматически/);
 assert.match(free,/Доп. материалы/);
 const bound=resultPreview(true);
 assert.match(bound,/data-pw-add>/);
 assert.doesNotMatch(bound,/data-pw-add disabled/);
 assert.match(app,/editor\.lines\.length\+verified\.lines\.length>50/);
 assert.match(app,/estimate\.status!=='draft'/);
});

test('quote prices survive tab navigation; owner save/refresh/reopen stays on canonical API',()=>{
 const source=extract('function captureCombinedResultOpen(','function estimatorView(){');
 const rows={works:[{key:'W:0'}],materials:[{key:'M:труба|м'}]};
 const wizard={step:3,preview:{lines:[]},quotePrices:{},pricedResult:{previous:true}};
 const form={elements:{namedItem:n=>({value:n==='pwWorkPrice_0'?'1200':'800'})},querySelectorAll:()=>[{dataset:{combinedResultSection:'works'}},{dataset:{combinedResultSection:'plumbing'}}]};
 let saved=0;
 runInNewContext(source+';estimatorSaveVisibleWizard()',{
  plumbingWizard:wizard,plumbingUI:{module:{plumbingQuoteRows:()=>rows}},
  $:name=>name==='#pwPriceEditor'?form:null,
  estimateCaptureForm:()=>{saved++;},
 });
 assert.equal(wizard.quotePrices['W:0'],'1200');
 assert.equal(wizard.quotePrices['M:труба|м'],'800');
 assert.equal(wizard.pricedResult,null);
 assert.equal(wizard.combinedResultOpen.join(','),'works,plumbing');
 assert.equal(saved,1);
 assert.match(app,/if\(\(tab==='crm'\|\|tab==='estimator'\)&&\['estimate_create','estimate_save','estimate_accept_handoff'\]/);
 assert.match(app,/await loadLeadEstimate\(\)/);
 assert.match(app,/\/api\/estimates\?leadId=/);
 assert.match(app,/data-act="estimate_save"/);
});

test('mobile UX has large touch targets and retained lead picker, no schema/API change',()=>{
 assert.match(css,/\.estimator-legacy-tabs button\{min-height:48px/);
 assert.match(css,/\.estimator-lead-chooser button\{min-height:48px/);
 assert.match(css,/@media\(max-width:520px\)\{\.estimator-legacy-tabs/);
 assert.match(html,/class="drawer-nav"/);
 assert.match(app,/data-estimator-back|data-estimate-back/);
 assert.match(app,/data-act="estimate_create"/);
 assert.match(app,/data-act="estimate_save"/);
});

test('compact card disclosure preserves actions and separate bridge dialog',()=>{
 const source=extract('var estimatorBridgePanel=null;','async function submitEstimatorBridge');
 const view=extract('function estimatorView(){','function estimateAMD(x){');
 const items=listPlumbingItems().map(x=>({...x,sourceType:'SYSTEM',status:'active'}));
 items[0].hasOverride=true;
 const context={estimatorSubtab:'cards',tab:'estimator',data:picker,estimateUI:{leadId:null},
  plumbingUI:{module:moduleRef},esc,estimatorCardState:{loaded:true,items,editor:null}};
 const closed=runInNewContext(source+view+';estimatorView()',context);
 assert.equal((closed.match(/<details class="est-card-menu"/g)||[]).length,items.length);
 assert.equal((closed.match(/data-estimator-use-card=/g)||[]).length,items.length);
 assert.match(closed,/data-estimator-card-reset=/);
 assert.doesNotMatch(closed,/<details[^>]* open|<dialog/);
 const out=runInNewContext(source+view+`;estimatorBridgePanel={cardKey:"BATH",displayName:"Ванна",result:{writeEnabled:false,items:[{action_type:"FIXTURE_INSTALL",service_id:"SRV-2026-0013"},{action_type:"WATER",service_id:"SRV-2026-0024"},{action_type:"SEWER",service_id:"SRV-2026-0025"}],candidates:[]}};estimatorView()`,context);
 const panel=out.indexOf('<dialog id="estimatorBridgePanel"');
 assert.ok(panel>out.lastIndexOf('</article>'));
 assert.equal((out.match(/id="estimatorBridgePanel"/g)||[]).length,1);
 assert.match(out,/aria-labelledby="estimatorBridgeHeading"/);
 for(const id of ['SRV-2026-0013','SRV-2026-0024','SRV-2026-0025'])assert.ok(out.includes(id));
 assert.doesNotMatch(out,/data-est-bridge-save=|data-est-bridge-archive=/);
 assert.match(css,/\.est-bridge-dialog\{position:fixed;inset:auto 0 0/);
 assert.match(css,/\.est-card-actions\{position:absolute/);
});
test('bridge dialog opens with loading, updates in place, closes and ignores stale response',async()=>{
 const source=extract('var estimatorBridgePanel=null;','async function submitEstimatorBridge');
 let html='',focused=0,triggerFocused=0,renders=0,resolve,reject,handlers={};
 const heading={focus:()=>focused++};
 const body={innerHTML:''};
 const root={open:false,showModal(){this.open=true;},close(){this.open=false;},remove(){html='';},
  querySelector:()=>heading,addEventListener:(type,fn)=>handlers[type]=fn};
 const menu={dataset:{estCardMenu:'BATH'},querySelector:()=>({focus:()=>triggerFocused++})};
 const context={tab:'estimator',estimatorSubtab:'cards',esc,estimatorCardState:{items:[{cardKey:'BATH',displayName:'Ванна'}]},
  $:selector=>selector==='#estimatorBridgePanel'?root:selector==='#estimatorBridgeBody'?body:selector==='#content'?{querySelectorAll:()=>[menu]}:null,
  render:()=>{renders++;html=controller.markup();root.open=false;controller.mount()},api:path=>{assert.equal(path,'/api/estimator/service-bridges?cardKey=BATH');return new Promise((yes,no)=>{resolve=yes;reject=no;});}};
 const controller=runInNewContext(source+';({open:openEstimatorBridges,close:closeEstimatorBridges,markup:estimatorBridgeMarkup,mount:mountEstimatorBridgeDialog})',context);
 const pending=controller.open('BATH');
 assert.match(html,/role="status">Загружаю/);assert.equal(focused,1);assert.equal(root.open,true);
 resolve({writeEnabled:false,items:[],candidates:[]});await pending;
 assert.match(body.innerHTML,/Только чтение/);assert.equal(renders,1);
 handlers.cancel({preventDefault(){}});assert.equal(html,'');assert.equal(triggerFocused,1);assert.equal(root.open,false);
 const failed=controller.open('BATH');reject(Error('test API error'));await failed;
 assert.match(body.innerHTML,/role="alert">test API error/);
 const stale=controller.open('BATH');const previous=body.innerHTML;handlers.click({target:root});resolve({writeEnabled:false,items:[],candidates:[]});await stale;
 assert.equal(html,'');assert.equal(body.innerHTML,previous);
});
test('CLEAN service dialog retains all three action controls and LEGACY has none',()=>{
 const source=extract('var estimatorBridgePanel=null;','async function submitEstimatorBridge');
 const r={writeEnabled:true,items:[{action_type:'WATER',service_id:'SRV-2026-0024'}],candidates:[{action_code:'CONNECT',default_unit:'point',service_id:'SRV-2026-0024',service_name:'Вода'}]};
 const ctx={esc,p:{result:r}};
 const out=runInNewContext(source+';estimatorBridgeBody(p)',ctx);
 assert.equal((out.match(/data-est-bridge-save=/g)||[]).length,3);
 assert.match(out,/data-est-bridge-archive="WATER"/);
 assert.match(out,/name="serviceId"/);
 r.writeEnabled=false;const ro=runInNewContext(source+';estimatorBridgeBody(p)',ctx);
 assert.doesNotMatch(ro,/data-est-bridge-save=|data-est-bridge-archive=|name="serviceId"/);
});

test('only one dropdown stays open and bottom actions are revealed without moving a visible menu',()=>{
 const source=extract('var estimatorBridgePanel=null;','async function submitEstimatorBridge');
 let scrolled=0;const other={open:true};
 const actions={getBoundingClientRect:()=>({bottom:650}),scrollIntoView:()=>scrolled++};
 const menu={open:true,querySelector:()=>actions};
 const context={document:{querySelectorAll:()=>[menu,other]},window:{innerHeight:600}};
 const controller=runInNewContext(source+';({reveal:revealEstimatorCardMenu,close:closeEstimatorCardMenus})',context);
 controller.reveal(menu);assert.equal(other.open,false);assert.equal(menu.open,true);assert.equal(scrolled,1);
 actions.getBoundingClientRect=()=>({bottom:500});
 controller.reveal(menu);assert.equal(scrolled,1);
 controller.close();assert.equal(menu.open,false);
 assert.match(css,/html\[data-theme\] \.est-card-menu\[open\]>summary[^{}]*\{margin:0;padding:0/);
});

test('MAT01 fourth tab and accepted compact cards coexist',()=>{
 const out=renderEstimator('materials',{materialEstimatorMarkup:()=>'<section data-material-catalog>Материалы</section>'});
 for(const code of ['calculator','prices','cards','materials'])assert.ok(out.includes('data-estimator-subtab="'+code+'"'));
 assert.match(out,/data-material-catalog/);assert.doesNotMatch(out,/data-estimator-use-card|estimatorBridgePanel/);
 assert.match(app,/estimatorBridgePanel=null;estimatorSubtab=choice;render\(\);/);
 assert.match(app,/if\(estimatorSubtab==='materials'&&materialCatalogUI.editor\)materialCaptureOwnerForm\(\)/);
});
test('material session reset detaches old catalog data and pending forms',()=>{
 const source=extract('function materialCatalogInitial(){','function materialRenderIfOpen(){');
 const reset=extract('function ms1ResetSession(){','let crmTransferOpenLeadId');
 const ctx={ms3Panel:null,ms1Initial:()=>({}),crmMastersInitial:()=>({}),ms1:{},crmMasters:{},estimatorBridgePanel:{}};
 const result=runInNewContext(source+reset+";const old=materialCatalogUI;old.items=[{private:true}];old.editor={pendingSignature:'x'};old.authority='CLEAN';ms1ResetSession();({cleared:materialCatalogUI.items.length===0&&materialCatalogUI.editor===null&&materialCatalogUI.authority===null&&materialCatalogUI!==old,bridge:estimatorBridgePanel===null})",ctx);
 assert.equal(result.cleared,true);assert.equal(result.bridge,true);
 assert.match(app,/if\(s!==materialCatalogUI\)return;/);
});

test('quick card reuses owner editor and returns selected read-back card without losing existing selections',async()=>{
 const source=extract('var estimatorCardState=','function estimatorCaptureCardEditor(){');
 const submit=extract('async function estimatorSubmitCard(type,payload){','var estimatorPriceState=');
 const key='USR:deac0000-0000-4000-8000-000000000123';
 const item={cardKey:key,sourceType:'USER',status:'active',displayName:'Новый прибор',category:'OTHER',revision:1,materials:[]};
 const systems=listPlumbingItems().map(x=>({...x,sourceType:'SYSTEM',status:'active'}));
 let calls=[],saved=0,rendered=0,scrolled=0,failRead=false;
 const wizard={step:1,cards:{WC:{quantity:'3'}},config:{WC:{install:true}},preview:{old:true},pricedResult:{old:true},quotePrices:{'W:0':'9000'}};
 const ctx={tab:'estimator',estimatorSubtab:'calculator',estimatorBridgePanel:null,plumbingWizard:wizard,plumbingUI:{module:moduleRef},estimateUI:{result:{estimate:{status:'draft'}}},
  crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000001'},
  $:()=>null,render:()=>rendered++,message:(...x)=>calls.push(x),plumbingScrollToActiveStep:()=>scrolled++,estimatorSaveVisibleWizard:()=>saved++,
  api:async(path,body)=>{calls.push([path,body]);if(path==='/api/action')return {saved:true,cardKey:key};if(failRead)throw Error('read failed');return {ready:true,items:systems.concat(item)};}};
 const ctrl=runInNewContext(source+submit+';({state:estimatorCardState,load:loadEstimatorCards,open:estimatorOpenQuickCard,cancel:estimatorCancelCardEditor,submit:estimatorSubmitCard})',ctx);
 await ctrl.load();assert.equal(ctrl.state.loaded,true);assert.ok(rendered>0);
 await ctrl.open();assert.equal(ctx.estimatorSubtab,'cards');assert.equal(ctrl.state.editor.sourceType,'USER');assert.equal(ctrl.state.returnToCalculator,true);
 ctrl.cancel();assert.equal(ctx.estimatorSubtab,'calculator');assert.equal(wizard.cards.WC.quantity,'3');assert.equal(wizard.quotePrices['W:0'],'9000');
 await ctrl.open();await ctrl.submit('estimator_card_save',{cardKey:'',displayName:item.displayName});
 assert.equal(ctx.estimatorSubtab,'calculator');assert.equal(wizard.cards[key.toUpperCase()].quantity,'1');assert.equal(wizard.cards.WC.quantity,'3');assert.equal(wizard.config.WC.install,true);assert.equal(wizard.preview,null);assert.equal(Object.keys(wizard.quotePrices).length,0);assert.equal(ctrl.state.editor,null);
 assert.ok(calls.some(x=>x[0]==='/api/action'&&x[1].type==='estimator_card_save'));assert.ok(saved>=3&&scrolled>=2);
 await ctrl.open();failRead=true;await ctrl.submit('estimator_card_save',{cardKey:'',displayName:'Second'});
 assert.equal(ctrl.state.loaded,false);assert.equal(ctx.estimatorSubtab,'cards');assert.equal(ctrl.state.editor,null);
 assert.ok(calls.some(x=>String(x[0]).includes('Карточка сохранена. Не удалось обновить')));
});
test('quick card control is on estimator step one; draft transfer does not require CRM workspace flag',()=>{
 const source=extract('function plumbingWizardMarkup(){','function plumbingCaptureSelection(){');
 const state={step:1,cards:{},config:{},tariff:'ECONOM',includeMaterials:true,chasing:false,chasingMeters:'1',extraMaterials:false};
 const ctx={tab:'estimator',plumbingUI:{module:moduleRef},plumbingWizard:state,estimatorCardState:{loaded:true,loading:false,saving:false},esc};
 assert.match(runInNewContext(source+';plumbingWizardMarkup()',ctx),/data-estimator-quick-card[^>]*>\+ Добавить прибор/);
 ctx.tab='crm';assert.doesNotMatch(runInNewContext(source+';plumbingWizardMarkup()',ctx),/data-estimator-quick-card/);
 assert.match(app,/\(tab!=='estimator'&&!estimateWorkspaceOpen\)\|\|!estimate\|\|estimate\.status!=='draft'\|\|!editor/);
 assert.match(app,/Object\.hasOwn\(w\.cards,c\.cardKey\.toUpperCase\(\)\)/);
});

test('heating BAXI and ordinary card quick selection preserve both domains and the accepted guard',()=>{
 const source=extract('function estimatorUseCardInCalculator(cardKey){','function estimatorCancelCardEditor(){');
 const key='USR:deac0000-0000-4000-8000-000000000123';
 const catalog=listPlumbingItems().map(x=>({...x,sourceType:'SYSTEM',status:'active'})).concat([{cardKey:key,sourceType:'USER',status:'active',displayName:'New fixture',category:'OTHER',materials:[]}]);
 const heat={counts:{SEC:5},floorMeters:'75',risers:1,collectors:1,routes:true};
 const wizard={step:1,cards:{WC:{quantity:'3'}},config:{WC:{install:true}},heatSelection:heat,preview:{},heatPreview:{},quotePrices:{old:'1'},combinedQuotePrices:{old:'2'}};
 const ctx={plumbingWizard:wizard,plumbingUI:{module:{...moduleRef,combinedHeatingSelectionMarkup:()=>''}},estimatorCardCatalog:()=>catalog,estimateUI:{result:{estimate:{status:'draft'}}},estimatorSubtab:'cards',message:()=>{},render:()=>{},plumbingScrollToActiveStep:()=>{}};
 const select=runInNewContext(source+';estimatorUseCardInCalculator',ctx);
 assert.equal(select('BAXI'),true);assert.equal(wizard.domain,'heating');assert.equal(wizard.heatSelection.counts.BAXI,1);assert.equal(wizard.heatSelection.counts.SEC,5);assert.equal(wizard.cards.WC.quantity,'3');assert.equal(wizard.heatSelection.floorMeters,'75');
 assert.equal(select(key),true);assert.equal(wizard.domain,'plumbing');assert.equal(wizard.cards[key.toUpperCase()].quantity,'1');assert.equal(wizard.heatSelection.counts.BAXI,1);assert.equal(wizard.heatPreview,null);
 ctx.estimateUI.result.estimate.status='accepted';const before=JSON.stringify(wizard);assert.equal(select('WC'),false);assert.equal(JSON.stringify(wizard),before);
});

test('compact estimator hides the lead form until needed and preserves existing lead controls',()=>{
 const first=renderEstimator('calculator',{plumbingWizard:{step:1}});
 assert.match(first,/<details class="card estimator-lead-chooser" aria-label="Лид для сохранения">/);
 assert.match(first,/data-estimator-bind/);
 const final=renderEstimator('calculator',{plumbingWizard:{step:3}});
 assert.match(final,/<details class="card estimator-lead-chooser" aria-label="Лид для сохранения" open>/);
 assert.match(app,/estimator-domain-tabs/);
 assert.match(app,/data-heat-pick/);
 assert.match(css,/#pwSelect \.estimator-domain-tabs button\[aria-pressed=true\]/);
});

test('template contract accepts every canonical card and isolates mutable configurations',async()=>{
 const {normalizeTemplate,instantiateTemplate,unavailableTemplateCards}=await import('../public/estimate-template-contract.mjs');
 const keys=listPlumbingItems().map(x=>x.cardKey);
 const user='USR:DEAC0000-0000-4000-8000-000000000123';
 const cards=Object.fromEntries([...keys,user].map(k=>[k,{quantity:'2'}]));
 const config=Object.fromEntries([...keys,user].map(k=>[k,{install:true,installPrice:'12345'}]));
 const raw={cards,config,tariff:'ECONOM',includeMaterials:true,useFixedPrices:true};
 const saved=normalizeTemplate(raw);
 assert.deepEqual(Object.keys(saved.cards).sort(),[...keys,user].sort());
 assert.ok(Object.hasOwn(saved.cards,'SH+'));assert.ok(Object.hasOwn(saved.cards,'I-HG'));
 assert.deepEqual(unavailableTemplateCards(saved,keys),[user]);
 assert.deepEqual(unavailableTemplateCards(saved,[...keys,user]),[]);
 const reopened=instantiateTemplate(saved);reopened.cards.WC.quantity='5';delete reopened.cards[user];
 assert.equal(saved.cards.WC.quantity,'2');assert.ok(Object.hasOwn(saved.cards,user));
 assert.equal(saved.config.WC.installPrice,undefined);
 assert.throws(()=>normalizeTemplate({...raw,cards:{UNKNOWN:{quantity:'1'}},config:{UNKNOWN:{install:true}}}));
});

test('template recalculation uses changed canonical rates and all three tariffs',async()=>{
 const {normalizeTemplate,instantiateTemplate}=await import('../public/estimate-template-contract.mjs');
 const {resolveEstimatorUnitPrice}=await import('../public/estimate-pricebook.mjs');
 const profiles=[{tariffCode:'ECONOM',multiplier:1,roundingStep:1},{tariffCode:'STANDARD_PLUS',multiplier:1.25,roundingStep:1},{tariffCode:'VIP',multiplier:1.5,roundingStep:1}];
 for(const tariff of profiles.map(x=>x.tariffCode)){
  const saved=normalizeTemplate({cards:{WC:{quantity:'2'}},config:{WC:{install:true,installPrice:'999'}},tariff,includeMaterials:false,useFixedPrices:true});
  const w=instantiateTemplate(saved);
  const pricebook=amount=>({profiles,rules:[{scopeType:'CARD_ACTION',actionType:'FIXTURE_INSTALL',cardKey:'WC',economyBaseAMD:amount,standardFloorAMD:null,vipFloorAMD:null}]});
  const before=resolveEstimatorUnitPrice(pricebook(12000),{actionType:'FIXTURE_INSTALL',cardKey:'WC',tariff:w.tariff,legacyEconomy:1000});
  const after=resolveEstimatorUnitPrice(pricebook(24000),{actionType:'FIXTURE_INSTALL',cardKey:'WC',tariff:w.tariff,legacyEconomy:1000});
  assert.equal(before.configured,true);assert.equal(after.configured,true);
  const multiplier=profiles.find(x=>x.tariffCode===tariff).multiplier;
  assert.equal(before.price,String(12000*multiplier));assert.equal(after.price,String(24000*multiplier));
  assert.equal(w.config.WC.installPrice,undefined);
  assert.equal(w.tariff,tariff);
 }
});
