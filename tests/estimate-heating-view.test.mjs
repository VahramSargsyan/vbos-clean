import test from 'node:test';
import assert from 'node:assert/strict';
import {heatingRowMarkup,heatingDraftMarkup,readHeatingDraftForm,heatingResultMarkup} from '../public/estimate-heating-view.mjs';
import {calculateHeatingDraft} from '../public/estimate-heating-draft.mjs';
const fields=values=>({querySelector(sel){const name=/name="([^"]+)"/.exec(sel)?.[1];return Object.hasOwn(values,name)?{value:values[name]}:null;}});
const form=(values,lists)=>({...fields(values),querySelectorAll(sel){return (lists[/data-heat-row="([^"]+)"/.exec(sel)?.[1]]||[]).map(fields);}});
test('heating preview captures separate device variants, mixed routes and two collectors',()=>{
 const f=form({tariff:'ECONOM',floorMeters:'75,5',risers:'1'},{device:[{cardKey:'BAXI',quantity:'1',valves:'metal',mount:'external',position:'last'},{cardKey:'SEC',quantity:'2',valves:'ppr',mount:'hidden',position:'last'},{cardKey:'PS',quantity:'1',valves:'ppr',mount:'external',position:'middle'}],route:[{diameter:'20',mount:'external',meters:'10',corners90:'2',corners45:'1',beams:'2'},{diameter:'32',mount:'hidden',meters:'30',corners90:'0',corners45:'0',beams:'0'}],collector:[{outlets:'5'},{outlets:'8'}]});
 const data=readHeatingDraftForm(f),result=calculateHeatingDraft(data);
 assert.equal(data.devices.length,3);assert.equal(data.routes.length,2);assert.equal(data.collectors.length,2);
 assert.equal(result.laborAMD,190300);assert.equal(result.transferAllowed,false);
 assert.match(heatingResultMarkup(result),/190\s300 AMD/);
 assert.match(heatingResultMarkup(result),/Стоимость материалов не рассчитана/);
});
test('zero values accepted, bad counts rejected, preview never creates a transfer control',()=>{
 const f=form({tariff:'STANDARD',floorMeters:'0',risers:'0'},{});
 assert.equal(calculateHeatingDraft(readHeatingDraftForm(f)).laborAMD,0);
 assert.throws(()=>readHeatingDraftForm(form({tariff:'ECONOM',floorMeters:'0',risers:''},{})),/HEATING_COUNT_INVALID/);
 assert.throws(()=>readHeatingDraftForm(form({tariff:'ECONOM',floorMeters:'0',risers:'1.5'},{})),/HEATING_COUNT_INVALID/);
 assert.doesNotMatch(heatingDraftMarkup(),/data-pw-add|estimate_save/);
 assert.throws(()=>heatingResultMarkup({status:'DRAFT_ONLY',transferAllowed:true}),/HEATING_RESULT_INVALID/);
});
test('all agreed input selectors are present and unknown row kinds fail closed',()=>{
 assert.match(heatingRowMarkup('device'),/SECL/);
 assert.match(heatingRowMarkup('route'),/Ø32/);
 assert.match(heatingRowMarkup('route'),/corners45/);
 assert.match(heatingRowMarkup('collector'),/outlets/);
 assert.throws(()=>heatingRowMarkup('other'),/HEATING_ROW_KIND/);
});

import {combinedHeatingSelectionMarkup,readCombinedHeatingSelection,hasCombinedHeating,combinedHeatingConfigMarkup,readCombinedHeatingConfig,calculateCombinedHeating,combinedHeatingResultMarkup} from '../public/estimate-heating-view.mjs';
import {calculatePlumbingEstimateBatch,summarizePlumbingEstimateBatch} from '../public/estimate-plumbing.mjs';
const selectionForm=(extra={})=>fields({heatQty_BAXI:'0',heatQty_SEC:'5',heatQty_SECL:'1',heatQty_PS:'1',heatFloorMeters:'0',heatRisers:'0',heatCollectors:'0',...extra});
function cfgForm(s){
 const v={};
 for(const [code,n] of Object.entries(s.counts))for(let i=0;i<n;i++){v['hv_'+code+'_'+i]=i===1?'metal':'ppr';v['hm_'+code+'_'+i]=i===1?'hidden':'external';v['hp_'+code+'_'+i]='last';}
 for(const d of [20,25,32])for(const m of ['external','hidden'])for(const k of ['hl_','h90_','h45_','hb_'])v[k+d+'_'+m]='0';
 for(let i=0;i<s.collectors;i++)v['hc_'+i]='5';
 return fields(v);
}
test('combined wizard: six radiators and one towel rail with independent variants and shared tariff',()=>{
 const s=readCombinedHeatingSelection(selectionForm()),c=readCombinedHeatingConfig(cfgForm(s),s);
 assert.equal(hasCombinedHeating(s),true);
 assert.match(combinedHeatingSelectionMarkup(s),/name="heatQty_SEC"[^>]*value="5"/);
 assert.match(combinedHeatingConfigMarkup(s,c),/Радиатор промежуточный · 5/);
 for(const [tariff,labor] of [['ECONOM',70000],['STANDARD_PLUS',87500],['VIP',105000]]){
  const heat=calculateCombinedHeating(s,c,tariff);
  assert.equal(heat.laborAMD,labor);assert.equal(heat.transferAllowed,false);
  assert.equal(heat.materials.find(x=>x.name==='Вентиль металлический 20 (тип резьбы уточнить)').quantity,2);
  const p=calculatePlumbingEstimateBatch({tariff,cards:[{cardKey:'WC',quantity:1,water:false,sewer:false,install:true,installPrice:'10000'}],includeMaterials:false});
  const markup=combinedHeatingResultMarkup(heat,summarizePlumbingEstimateBatch(p));
  assert.ok(markup.includes(new Intl.NumberFormat('ru-RU').format(labor+10000)));
  assert.match(markup,/Перенос и сохранение комбинированного расчёта ещё недоступны/);
 }
});
test('empty, invalid count and floor-only are distinct',()=>{
 const e=readCombinedHeatingSelection(selectionForm({heatQty_SEC:'0',heatQty_SECL:'0',heatQty_PS:'0'}));
 assert.equal(hasCombinedHeating(e),false);assert.equal(calculateCombinedHeating(e,{},'ECONOM'),null);
 assert.throws(()=>readCombinedHeatingSelection(selectionForm({heatQty_SEC:'51'})));
 const s=readCombinedHeatingSelection(selectionForm({heatQty_SEC:'0',heatQty_SECL:'0',heatQty_PS:'0',heatFloorMeters:'75,5'}));
 const r=calculateCombinedHeating(s,readCombinedHeatingConfig(cfgForm(s),s),'VIP',false);
 assert.equal(r.laborAMD,67950);assert.equal(r.materials.length,0);
});

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as combinedModule from '../public/estimate-material-pricing.mjs';
test('actual shared wizard markup keeps both domains, moves BAXI to heating and captures mixed selection',()=>{
 const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const a=src.indexOf('function plumbingWizardMarkup(){'),b=src.indexOf('function plumbingWorkspace(',a);
 assert.ok(a>=0&&b>a);
 const state={step:1,cards:{WC:{quantity:'2'}},config:{},tariff:'ECONOM',domain:'heating',heatSelection:readCombinedHeatingSelection(selectionForm())};
 const pick={checked:true,dataset:{pwPick:'WC'}};
 const f=selectionForm();
 const sel={querySelectorAll:()=>[pick],querySelector:k=>k==='[data-pw-qty="WC"]'?{value:'2'}:k==='[name=pwTariff]'?{value:'ECONOM'}:f.querySelector(k)};
 const ctx={plumbingUI:{module:combinedModule},plumbingWizard:state,esc:String,$:()=>sel};
 const run=runInNewContext(src.slice(a,b)+';({plumbingWizardMarkup,plumbingCaptureSelection})',ctx);
 const h=run.plumbingWizardMarkup();
 assert.match(h,/data-pw-domain-panel="plumbing" hidden/);
 assert.match(h,/data-pw-qty="WC"[^>]*value="2"/);
 assert.doesNotMatch(h,/data-pw-pick="BAXI"/);
 assert.match(h,/name="heatQty_BAXI"/);
 assert.match(h,/name="heatQty_SEC"[^>]*value="5"/);
 run.plumbingCaptureSelection();
 assert.equal(state.cards.WC.quantity,'2');
 assert.equal(state.heatSelection.counts.SEC,5);
 assert.equal(state.heatSelection.counts.SECL,1);
 assert.equal(state.heatSelection.counts.PS,1);
});

test('actual result markup permits ordinary draft transfer but blocks combined, cap-exceeded and unbound previews',()=>{
 const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const a=src.indexOf('function plumbingWizardMarkup(){'),b=src.indexOf('function plumbingCaptureSelection(){',a);
 const q=src.indexOf('function plumbingDisplayQuantity('),qe=src.indexOf('function plumbingCalculatorView(){',q);
 assert.ok(a>=0&&b>a&&q>=0&&qe>q);
 const p=calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:'WC',quantity:1,water:false,sewer:false,install:true,installPrice:'10000'}],includeMaterials:false});
 const selection=readCombinedHeatingSelection(selectionForm());
 const heat=calculateCombinedHeating(selection,readCombinedHeatingConfig(cfgForm(selection),selection),'ECONOM');
 const state={step:3,preview:p,heatPreview:null,pricedResult:null,quotePrices:{}};
 const est={editor:{lines:[]},result:{estimate:{status:'draft'}}};
 const ctx={plumbingUI:{module:combinedModule},plumbingWizard:state,estimateUI:est,esc:String,estimateAMD:String,plumbingPriceEditorMarkup:()=>''};
 const render=runInNewContext(src.slice(q,qe)+src.slice(a,b)+';plumbingWizardMarkup',ctx);
 assert.match(render(),/data-pw-add>/);
 state.heatPreview=heat;
 assert.match(render(),/data-pw-add disabled aria-disabled="true"/);
 assert.match(render(),/Перенос и сохранение комбинированного расчёта ещё недоступны/);
 state.heatPreview=null;est.editor.lines=Array.from({length:50},()=>({}));
 assert.match(render(),/data-pw-add disabled aria-disabled="true"/);
 assert.match(render(),/лимит 50/);
 est.editor=null;est.result=null;
 assert.match(render(),/data-pw-add disabled aria-disabled="true"/);
 state.preview=null;state.heatPreview=heat;
 assert.doesNotMatch(render(),/data-pw-add/);
 assert.match(render(),/Перенос и сохранение комбинированного расчёта ещё недоступны/);
});
