import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {calculatePlumbingEstimateBatch,plumbingStandardForCard,listPlumbingItems} from '../public/estimate-plumbing.mjs';
const ui=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const oldWizard='EstimatorCalculationFlowPatch_v1_5_0.html';

test('legacy standard points preserved, no invented BAXI or INSTALL pipe quantities',()=>{
 assert.deepEqual([plumbingStandardForCard('WC').waterPoints,plumbingStandardForCard('WC').sewerPoints],[1,1]);
 assert.deepEqual([plumbingStandardForCard('WASH').waterPoints,plumbingStandardForCard('WASH').sewerPoints],[2,1]);
 assert.equal(plumbingStandardForCard('BAXI').pointStatus,'NOT_DECLARED');
 assert.equal(plumbingStandardForCard('BAXI').supportsWater,false);
 assert.equal(plumbingStandardForCard('INSTALL').supportsSewer,false);
 assert.equal(listPlumbingItems().length,12);
});
test('multi-card mixed installation/water/sewer preserving per-card readable names and scaled quantities',()=>{
 const r=calculatePlumbingEstimateBatch({tariff:'STANDARD_PLUS',cards:[
  {cardKey:'WC',quantity:2,water:true,sewer:true,install:true},
  {cardKey:'WASH',quantity:3,water:true,sewer:true,install:true}
 ],includeMaterials:true,applyFixedReferencePrices:true});
 assert.equal(r.groups.length,2);
 const wc=r.groups[0];
 assert.equal(wc.displayName,'Унитаз');
 assert.equal(wc.lines.find(x=>x.sourceAction==='WATER').quantity,'2.000');
 assert.equal(wc.lines.find(x=>x.sourceAction==='SEWER').quantity,'2.000');
 assert.equal(wc.lines.find(x=>x.description.includes('Труба Ø20')).quantity,'1.000');
 const wash=r.groups[1];
 assert.equal(wash.lines.find(x=>x.sourceAction==='WATER').quantity,'6.000');
 assert.equal(wash.lines.find(x=>x.sourceAction==='SEWER').quantity,'3.000');
 const install=wc.lines.find(x=>x.sourceAction==='FIXTURE_INSTALL');
 assert.equal(install.priceMode,'FROM');
 assert.equal(install.suggestedUnitPriceAMD,'18750');
 assert.equal(install.unitPriceAMD,'');
 assert.equal(r.lines.every(x=>x.description.includes(' · ')),true);
 assert.equal(r.pricingComplete,false);
});
test('mixed FIXED price consent, no invented routes, separate chasing remain blank',()=>{
 const r=calculatePlumbingEstimateBatch({tariff:'VIP',cards:[
  {cardKey:'WM',quantity:2,water:false,sewer:false,install:true},
  {cardKey:'BAXI',quantity:1,water:false,sewer:false,install:true}
 ],chasing:true,chasingMeters:'1.250',includeMaterials:true,applyFixedReferencePrices:true});
 assert.equal(r.groups.length,3);
 assert.equal(r.groups[0].lines.find(x=>x.sourceAction==='FIXTURE_INSTALL').unitPriceAMD,'15000');
 assert.equal(r.groups[1].materialsStatus,'REQUIRES_VARIANT');
 assert.equal(r.groups[1].lines.some(x=>x.kind==='MATERIAL'),false);
 assert.equal(r.lines.at(-1).quantity,'1.250');
 assert.equal(r.lines.at(-1).unitPriceAMD,'');
});
test('batch rejects ambiguous/duplicated/unsupported/empty work selection',()=>{
 assert.throws(()=>calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:'BID',quantity:1,install:true}]}),/CARD_NOT_READY/);
 assert.throws(()=>calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:'BAXI',quantity:1,water:true,install:true}]}),/WATER_NOT_SUPPORTED/);
 assert.throws(()=>calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:'WC',quantity:1,install:false}]}),/WORK_ACTION_REQUIRED/);
 assert.throws(()=>calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:'WC',quantity:1,install:true},{cardKey:'WC',quantity:1,install:true}]}),/DUPLICATE_CARD/);
 assert.throws(()=>calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[]}),/BATCH_EMPTY/);
 assert.throws(()=>calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[],chasing:true,chasingMeters:'-1'}),/CHASING_METERS_INVALID/);
});
test('independent in-app Estimator workspace with 3 stages; draft is saved by existing owner action only',()=>{
 assert.match(ui,/let estimateWorkspaceOpen=false/);
 assert.match(ui,/function plumbingWorkspace\(lead\)/);
 assert.match(ui,/function crmView\(\)\{\s*if\(estimateWorkspaceOpen\)/);
 assert.match(ui,/Выбери все услуги и количество/);
 assert.match(ui,/Подтвердить выбор → Действия/);
 assert.match(ui,/Рассчитать → Итог/);
 assert.match(ui,/Добавить все позиции в черновик/);
 assert.match(ui,/data-pw-pick/);
 assert.match(ui,/data-pw-qty/);
 assert.match(ui,/data-estimate-back/);
 assert.match(ui,/calculatePlumbingEstimateBatch/);
 assert.match(ui,/estimateCaptureForm\(\)/);
 assert.match(ui,/estimate_save/);
});


test('compact stage one retains selectable fixture and bounded editable quantity with accessible stepper',()=>{
 const a=ui.indexOf('function plumbingWizardMarkup(){'),b=ui.indexOf('function plumbingSyncQuantity(',a);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const html=runInNewContext(ui.slice(a,b)+'\nplumbingWizardMarkup();',{plumbingUI:{module:{listPlumbingItems}},plumbingWizard:{step:1,cards:{WM:{quantity:'3'}},tariff:'ECONOMY'},esc});
 assert.match(html,/data-pw-pick="WM" checked/);assert.match(html,/data-pw-qty="WM" min="1" max="50" step="1" value="3"/);
 assert.match(html,/data-pw-qty="BAXI" min="1" max="50" step="1" value="1" disabled/);
 assert.match(html,/data-pw-delta="-1" aria-label="Уменьшить количество:/);assert.match(html,/data-pw-delta="1" aria-label="Увеличить количество:/);
 assert.match(html,/Материалы зависят от комплектации/);assert.doesNotMatch(html,/Рецепт:|REQUIRES_VARIANT|READY/);
 const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');assert.match(css,/#pwSelect \.plumbing-qty-stepper button\{width:44px/);
});
test('stepper bounds, disabled unchecked controls and manual input preserve original selection capture',()=>{
 const pick={checked:true},input={value:'1'},minus={},plus={};
 const nodes={'[data-pw-pick]':pick,'[data-pw-qty]':input,'[data-pw-delta="-1"]':minus,'[data-pw-delta="1"]':plus};
 const card={querySelector:key=>nodes[key]};
 const a=ui.indexOf('function plumbingSyncQuantity('),b=ui.indexOf('function plumbingCaptureSelection(){',a);
 const sync=runInNewContext(ui.slice(a,b)+'\nplumbingSyncQuantity;');
 sync(card);assert.equal(minus.disabled,true);assert.equal(plus.disabled,false);
 sync(card,1);assert.equal(input.value,'2');sync(card,-1);sync(card,-1);assert.equal(input.value,'1');
 input.value='49';sync(card,1);sync(card,1);assert.equal(input.value,'50');assert.equal(plus.disabled,true);
 pick.checked=false;sync(card, -1);assert.equal(input.value,'50');assert.equal(input.disabled,true);assert.equal(minus.disabled,true);assert.equal(plus.disabled,true);
 pick.checked=true;sync(card);assert.equal(input.disabled,false);sync(card,-1);assert.equal(input.value,'49');
 input.value='0';sync(card);assert.equal(input.value,'0','manual invalid value is not silently rewritten');
 assert.match(ui,/if\(!\/\^\\d\{1,2\}\$\/\.test\(qty\)\|\|\+qty<1\|\|\+qty>50\)/);
});


test('chasing appears once in compact selection, exact meters move to actions with existing local rate only',()=>{
 const a=ui.indexOf('function plumbingWizardMarkup(){'),b=ui.indexOf('function plumbingSyncQuantity(',a);
 const helper=ui.slice(ui.indexOf('function plumbingDisplayQuantity('),ui.indexOf('function plumbingCalculatorView(){'));
 const w={step:1,cards:{},config:{},tariff:'ECONOM',chasing:true,chasingMeters:'12.375',chasingPrice:'900'};
 const render=runInNewContext(helper+ui.slice(a,b)+'\nplumbingWizardMarkup;',{plumbingUI:{module:{listPlumbingItems,plumbingStandardForCard}},plumbingWizard:w,esc:String});
 let html=render();assert.equal((html.match(/name="pwChasing"/g)||[]).length,1);assert.match(html,/data-pw-item="SPECIAL:CHASING"/);assert.match(html,/name="pwChasingMeters"[^>]*value="12,375"/);assert.doesNotMatch(html,/Отдельно добавить штробление/);
 w.step=2;html=render();assert.match(html,/Штробление · ≈12,4 м/);assert.match(html,/name="pwChasingPrice"[^>]*value="900"/);assert.doesNotMatch(html,/name="pwChasingMeters"/);
});
test('meter stepper accepts decimals, preserves precision, and chasing-only selection uses existing calculation',()=>{
 const pick={checked:true,dataset:{pwPick:'SPECIAL:CHASING'}},input={value:'12,375',dataset:{pwQty:'SPECIAL:CHASING'}},minus={},plus={};
 const nodes={'[data-pw-pick]':pick,'[data-pw-qty]':input,'[data-pw-delta="-1"]':minus,'[data-pw-delta="1"]':plus};
 const card={querySelector:key=>nodes[key]},wizard={};
 const selection={querySelectorAll:()=>[pick],querySelector:key=>({'[name=pwChasing]':pick,'[name=pwChasingMeters]':input,'[name=pwTariff]':{value:'ECONOM'}}[key])};
 const a=ui.indexOf('function plumbingSyncQuantity('),b=ui.indexOf('function plumbingWorkspace(',a);
 const f=runInNewContext(ui.slice(a,b)+'\n({plumbingSyncQuantity,plumbingCaptureSelection,plumbingCaptureConfig});',{$:()=>selection,plumbingWizard:wizard,plumbingUI:{module:{listPlumbingItems,plumbingStandardForCard}}});
 f.plumbingSyncQuantity(card,1);assert.equal(input.value,'13,375');f.plumbingSyncQuantity(card,-1);assert.equal(input.value,'12,375');
 f.plumbingCaptureSelection();assert.equal(Object.keys(wizard.cards).length,0);assert.equal(wizard.chasing,true);assert.equal(wizard.chasingMeters,'12.375');
 f.plumbingCaptureConfig();assert.equal(wizard.chasingMeters,'12.375');
 const result=calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[],chasing:true,chasingMeters:wizard.chasingMeters,chasingPrice:'900'});
 assert.equal(result.lines.length,1);assert.equal(result.lines[0].quantity,'12.375');assert.equal(result.lines[0].unitPriceAMD,'900');
 input.value='10000';f.plumbingSyncQuantity(card,1);assert.equal(input.value,'10000');assert.equal(plus.disabled,true);
 input.value='0,001';f.plumbingSyncQuantity(card,-1);assert.equal(input.value,'0,001');assert.equal(minus.disabled,true);
 for(const bad of ['0','10001','1,2345']){input.value=bad;assert.throws(()=>f.plumbingCaptureSelection(),/Штробление/);}
});
