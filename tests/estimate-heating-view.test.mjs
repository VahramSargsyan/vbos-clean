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
 assert.doesNotMatch(render(),/data-combined-direct|data-combined-add/);
 assert.match(render(),/Перенос и сохранение комбинированного расчёта ещё недоступны/);
 state.heatPreview=null;est.editor.lines=Array.from({length:499},()=>({}));
 assert.match(render(),/data-pw-add>/);
 est.editor.lines.push({});
 assert.match(render(),/data-pw-add disabled aria-disabled="true"/);
 assert.match(render(),/лимит 500/);
 est.editor=null;est.result=null;
 assert.match(render(),/data-pw-add disabled aria-disabled="true"/);
 state.preview=null;state.heatPreview=heat;
 assert.doesNotMatch(render(),/data-pw-add/);
 assert.match(render(),/Перенос и сохранение комбинированного расчёта ещё недоступны/);
});

import {consolidateCombinedMaterials,loadCombinedMaterialSnapshot} from '../public/estimate-heating-view.mjs';
test('combined materials merge only verified canonical ID and unit; unknown and ambiguous remain separate',()=>{
 const mat=(id,name,unit)=>({material_id:'MAT-2026-'+id,name,base_unit:unit,status:'active'});
 const items=[mat('0005','Труба Ø20','м'),mat('0019','Угольник Ø20 90°','шт'),mat('0020','Вентиль Ø25','шт')];
 const prices={'MAT-2026-0005':{unit:'м',priceAMD:'500'},'MAT-2026-0019':{unit:'шт',priceAMD:'50'}};
 const heat={materials:[{name:'Труба 20',unit:'м',quantity:13.2},{name:'Угольник 20×20 90°',unit:'шт',quantity:18},{name:'Вентиль ППР 25',unit:'шт',quantity:2}]};
 const plumbing=[{kind:'MATERIAL',sourceAction:'NODE_CARD_MATERIAL',description:'Унитаз · Труба Ø20',materialId:'MAT-2026-0005',unit:'м',quantity:'0.500',unitPriceAMD:'500'},{kind:'MATERIAL',sourceAction:'NODE_CARD_MATERIAL',description:'Труба Ø20',unit:'м',quantity:'1.000',unitPriceAMD:''}];
 const r=consolidateCombinedMaterials(heat,plumbing,{items,prices});
 const pipe=r.items.find(x=>x.materialId==='MAT-2026-0005');
 assert.equal(pipe.quantity,'13.700');assert.equal(pipe.totalAMD,'6850.000');assert.equal(r.knownAMD,'7750.000');
 assert.equal(r.unresolved,2);assert.equal(r.unpriced,2);assert.equal(r.transferAllowed,false);
 const changed=consolidateCombinedMaterials(heat,plumbing,{items:[{...items[0],name:'Труба Ø20 другая'},...items.slice(1)],prices});
 assert.equal(changed.items.find(x=>x.materialId==='MAT-2026-0005').quantity,'0.500');
 const collision=consolidateCombinedMaterials(heat,[],{items:[...items,mat('0099','Труба Ø20','м')],prices});
 assert.equal(collision.items.find(x=>x.name==='Труба 20').materialId,null);
});
test('shared price follows explicit plumbing override, absent price is not zero',()=>{
 const items=[{material_id:'MAT-2026-0005',name:'Труба Ø20',base_unit:'м',status:'active'}],prices={'MAT-2026-0005':{unit:'м',priceAMD:'500'}};
 const h={materials:[{name:'Труба 20',unit:'м',quantity:2}]};
 const l={kind:'MATERIAL',materialId:'MAT-2026-0005',description:'Труба Ø20',unit:'м',quantity:'1.000',unitPriceAMD:'600'};
 assert.equal(consolidateCombinedMaterials(h,[l],{items,prices}).knownAMD,'1800.000');
 assert.equal(consolidateCombinedMaterials(h,[{...l,unitPriceAMD:''}],{items,prices}).items[0].totalAMD,null);
 const conflict=consolidateCombinedMaterials(h,[l,{...l,unitPriceAMD:'700'}],{items,prices});
 assert.equal(conflict.items[0].priceConflict,true);assert.equal(conflict.items[0].totalAMD,null);
});
test('read-only catalog pagination, stale and repeated cursor fail closed',async()=>{
 const x={material_id:'MAT-2026-0005',name:'Труба Ø20',base_unit:'м',status:'active'};
 const y={...x,material_id:'MAT-2026-0019'};
 const calls=[];
 const snapshot=await loadCombinedMaterialSnapshot(async url=>{calls.push(url);return calls.length===1?{ready:true,authority:'CLEAN',items:[x],nextCursor:x.material_id}:{ready:true,authority:'CLEAN',items:[y],nextCursor:null};},{});
 assert.equal(snapshot.items.length,2);assert.match(calls[1],/cursor=MAT-2026-0005/);
 await assert.rejects(()=>loadCombinedMaterialSnapshot(async()=>({ready:true,authority:'CLEAN',items:[x],nextCursor:x.material_id}),{}));
});

test('heating shares canonical profile rounding and existing BAXI owner price rule',()=>{
 const s=readCombinedHeatingSelection(selectionForm({heatQty_BAXI:'1',heatQty_SEC:'1',heatQty_SECL:'0',heatQty_PS:'0',heatFloorMeters:'10',heatCollectors:'1'}));
 const c=readCombinedHeatingConfig(cfgForm(s),s);
 const book={profiles:[{tariffCode:'STANDARD_PLUS',multiplier:1.3,roundingStep:100,revision:7}],rules:[{scopeType:'CARD_ACTION',actionType:'FIXTURE_INSTALL',cardKey:'BAXI',economyBaseAMD:'32000',standardFloorAMD:'45000',vipFloorAMD:null}]};
 const result=calculateCombinedHeating(s,c,'STANDARD_PLUS',true,book);
 const works=result.groups.flatMap(g=>g.works);
 assert.equal(result.sharedTariff,'STANDARD_PLUS');
 assert.equal(result.tariffProfile.revision,7);
 assert.equal(works.find(w=>w.key==='BAXI').rateAMD,45000);
 assert.equal(works.find(w=>w.key==='BAXI').priceOrigin,'OWNER_PRICEBOOK');
 assert.equal(works.find(w=>w.key==='SEC').rateAMD,13000);
 assert.equal(works.find(w=>w.key==='UNDERFLOOR').rateAMD,800);
 assert.equal(works.find(w=>w.key==='COLLECTOR').rateAMD,32500);
 assert.equal(result.laborAMD,98500);
 assert.equal(result.transferAllowed,false);
 assert.throws(()=>calculateCombinedHeating(s,c,'VIP',true,{profiles:[{tariffCode:'VIP',multiplier:0,roundingStep:1}]}),/EST_PRICE_PROFILE_INVALID/);
});

import {combinedQuoteRows,applyCombinedQuotePrices,readCombinedQuotePrices,combinedQuoteEditorMarkup} from '../public/estimate-heating-view.mjs';
test('one quote editor covers both domains and shared materials, exact decimals and no persistent transfer',()=>{
 const s=readCombinedHeatingSelection(selectionForm({heatQty_SEC:'0',heatQty_SECL:'0',heatQty_PS:'0',heatFloorMeters:'1.125'}));
 const heat=calculateCombinedHeating(s,readCombinedHeatingConfig(cfgForm(s),s),'ECONOM');
 const h={...heat,materials:[{name:'Труба 20',unit:'м',quantity:2.125}]};
 const snapshot={items:[{material_id:'MAT-2026-0005',name:'Труба Ø20',base_unit:'м',status:'active'}],prices:{'MAT-2026-0005':{unit:'м',priceAMD:'500'}}};
 const lines=[{kind:'WORK',description:'Сантехника · монтаж',unit:'шт',quantity:'2.000',unitPriceAMD:'10000',suggestedUnitPriceAMD:'10000'},
 {kind:'MATERIAL',description:'Труба Ø20',unit:'м',quantity:'0.500',unitPriceAMD:'500',materialId:'MAT-2026-0005'}];
 const rows=combinedQuoteRows(h,lines,snapshot);
 assert.equal(rows.works.length,2);assert.equal(rows.materials.length,1);assert.equal(rows.materials[0].quantity,'2.625');
 const edits={[rows.works[1].key]:'601',[rows.materials[0].key]:'600'};
 const q=applyCombinedQuotePrices(rows,edits);
 assert.equal(q.knownLaborAMD,'20676.125');assert.equal(q.knownMaterialsAMD,'1575.000');assert.equal(q.knownTotalAMD,'22251.125');
 assert.equal(q.transferAllowed,false);
 assert.equal(h.laborAMD,675);assert.equal(lines[1].unitPriceAMD,'500');
 const blank=applyCombinedQuotePrices(rows,{[rows.materials[0].key]:''});
 assert.equal(blank.unpriced,1);assert.equal(blank.materials[0].totalAMD,null);assert.equal(blank.pricingComplete,false);
 const zero=applyCombinedQuotePrices(rows,{[rows.materials[0].key]:'0'});
 assert.equal(zero.materials[0].totalAMD,'0.000');assert.equal(zero.unpriced,0);
 assert.throws(()=>applyCombinedQuotePrices(rows,{bad:'1'}),/KEY_INVALID/);
 for(const invalid of ['-1','1.2','1000000001'])assert.throws(()=>applyCombinedQuotePrices(rows,{[rows.works[0].key]:invalid}),/Цена:/);
 const all=[...rows.works,...rows.materials],form={elements:{namedItem:name=>({value:all[Number(name.split('_').at(-1))].key===rows.materials[0].key?'600':String(all[Number(name.split('_').at(-1))].unitPriceAMD??'')})}};
 assert.deepEqual(readCombinedQuotePrices(form,rows),{[rows.materials[0].key]:'600'});
 const markup=combinedQuoteEditorMarkup(h,lines,snapshot,edits);
 assert.match(markup,/data-combined-result-section="plumbing"/);assert.match(markup,/data-combined-reprice/);assert.match(markup,/Перенос и сохранение комбинированного расчёта ещё недоступны/);
 assert.doesNotMatch(markup,/data-pw-add|estimate_save/);
});

test('stored heating rules govern radiators, floor and collector components without changing the quote-local contract',()=>{
 const s=readCombinedHeatingSelection(selectionForm({heatQty_BAXI:'0',heatQty_SEC:'1',heatQty_SECL:'1',heatQty_PS:'0',heatFloorMeters:'10',heatCollectors:'1'}));
 const c=readCombinedHeatingConfig(cfgForm(s),s);c.collectors[0]='8';
 const rule=(actionType,economyBaseAMD,standardFloorAMD=null)=>({scopeType:'GLOBAL_ACTION',actionType,cardKey:'',economyBaseAMD,standardFloorAMD,vipFloorAMD:null,revision:1});
 const book={rules:[rule('HEATING_RADIATOR','12000'),rule('HEATING_FLOOR','800','1100'),rule('HEATING_COLLECTOR_BASE','26000'),rule('HEATING_COLLECTOR_EXTRA','6000')]};
 const heat=calculateCombinedHeating(s,c,'STANDARD_PLUS',false,book),works=heat.groups.flatMap(g=>g.works);
 assert.equal(works.find(w=>w.key==='SEC').rateAMD,15000);
 assert.equal(works.find(w=>w.key==='SECL').rateAMD,15000);
 assert.equal(works.find(w=>w.key==='UNDERFLOOR').rateAMD,1100);
 assert.equal(works.find(w=>w.key==='COLLECTOR').rateAMD,55000);
 assert.equal(heat.laborAMD,96000);assert.equal(heat.transferAllowed,false);
});

 test('separate owner-approved PPR valves bind only exact unique catalog name and unit',()=>{
 const item=(id,name,base_unit='шт')=>({material_id:'MAT-2099-'+id,name,base_unit,status:'active'});
 const h={materials:[{name:'Вентиль ППР 20',unit:'шт',quantity:2},{name:'Вентиль ППР 25',unit:'шт',quantity:3}]};
 const generic=[item('9001','Вентиль Ø20'),item('9002','Вентиль Ø25')];
 const exact=[item('9003','Вентиль ППР 20'),item('9004','Вентиль ППР 25')];
 assert.equal(consolidateCombinedMaterials(h,[],{items:generic,prices:{}}).unresolved,2);
 const result=consolidateCombinedMaterials(h,[],{items:[...generic,...exact],prices:{}});
 assert.equal(result.unresolved,0);assert.equal(result.unpriced,2);
 assert.equal(result.items.find(x=>x.materialId==='MAT-2099-9003').quantity,'2.000');
 assert.equal(result.items.find(x=>x.materialId==='MAT-2099-9004').quantity,'3.000');
 assert.equal(consolidateCombinedMaterials(h,[],{items:[...exact,item('9005','Вентиль ППР 25')],prices:{}}).unresolved,1);
 assert.equal(consolidateCombinedMaterials(h,[],{items:[exact[0],item('9004','Вентиль ППР 25','м')],prices:{}}).unresolved,1);
});

 test('owner-confirmed heating bindings preserve exact identities, connection distinctions and unresolved labels',()=>{
 const mapped=[["Труба 25","0052","Труба 25 ППР Henco с фольгой","м"],["Фильтр 25","0057","Фильтр 25 25 ВР ВР","шт"],["Вентиль 20×20 ВР–ВР","0023","Вентиль Ø20 ВР","шт"],["Вентиль 25×25 ВР–ВР","0056","Вентиль джакомини 25 25 ВР ВР","шт"],["Комплект радиатора","0068","Комплект крепления радиаторов 20","шт"],["Американка 20×20 ППР–ВР гайковая","0027","Американка Ø20","шт"],["Американка 25×25 ППР–ВР гайковая","0030","Американка 25 25 ППР ВР","шт"]];
 const create=["Вентиль 20×20 ВР–НР","Вентиль 25×25 ВР–НР","Американка 20×20 ВР–НР","Американка 25×25 ВР–НР"];
 const held=['Адаптер (уточнить)','Вилка для котла','Вентиль металлический 20 (тип резьбы уточнить)'];
 const h={materials:[...mapped.map(([name,,,unit])=>({name,unit,quantity:1})),...create.concat(held).map(name=>({name,unit:'шт',quantity:1}))]};
 const items=[...mapped.map(([,id,name,base_unit])=>({material_id:'MAT-2026-'+id,name,base_unit,status:'active'})),...create.map((name,i)=>({material_id:'MAT-2099-901'+i,name,base_unit:'шт',status:'active'})),{material_id:'MAT-2026-0031',name:'Американка водомерка 20 НР',base_unit:'шт',status:'active'},{material_id:'MAT-2026-0055',name:'Американка водомерка 25 НР',base_unit:'шт',status:'active'}];
 const result=consolidateCombinedMaterials(h,[],{items,prices:{}});
 assert.equal(result.unresolved,3);assert.equal(result.items.filter(x=>x.materialId).length,11);
 for(const [,id,name] of mapped)assert.equal(result.items.find(x=>x.materialId==='MAT-2026-'+id).name,name);
 for(const [i,name] of create.entries())assert.equal(result.items.find(x=>x.materialId==='MAT-2099-901'+i).name,name);
 for(const name of held)assert.equal(result.items.find(x=>x.name===name).materialId,null);
 const missing=consolidateCombinedMaterials(h,[],{items:items.filter(x=>!x.material_id.startsWith('MAT-2099-')),prices:{}});
 assert.equal(missing.unresolved,7);
 const changed=consolidateCombinedMaterials(h,[],{items:items.map(x=>x.material_id==='MAT-2026-0027'?{...x,name:'Американка с другой резьбой'}:x),prices:{}});
 assert.equal(changed.unresolved,4);
 });

test('compact selection preserves seven equipment positions, original quantity names and linear-meter value',()=>{
 const s=readCombinedHeatingSelection(selectionForm({heatQty_BAXI:'1',heatFloorMeters:'75,5',heatRisers:'2',heatCollectors:'1'}));
 const html=combinedHeatingSelectionMarkup(s);
 assert.equal((html.match(/data-heat-row-pick=/g)||[]).length,7);
 assert.equal((html.match(/data-heat-pick /g)||[]).length,7);
 for(const field of ['heatQty_BAXI','heatQty_SEC','heatQty_SECL','heatQty_PS','heatCollectors','heatFloorMeters','heatRisers'])assert.ok(html.includes('name="'+field+'"'),field);
 assert.match(html,/name="heatFloorMeters"[^>]*value="75.5"/);
 assert.doesNotMatch(html,/Трубы отопления|name="heatRoutes"/);
 assert.match(html,/Радиатор — последняя точка/);
 assert.match(html,/data-heat-code="COLLECTOR"/);
 assert.match(html,/data-heat-code="FLOOR"/);
});

test('common heating form preserves canonical device/route schema, three diameters and decimal lengths',()=>{
 const s=readCombinedHeatingSelection(selectionForm({heatQty_BAXI:'1',heatQty_SEC:'2',heatQty_SECL:'1',heatQty_PS:'2',heatFloorMeters:'75,5',heatCollectors:'1'}));
 const values={heatSystemValves:'metal',heatSystemMount:'hidden',hp_PS_0:'last',hp_PS_1:'middle',hc_0:'7'};
 for(const d of [20,25,32])Object.assign(values,{['hl_'+d]:'12,5',['h90_'+d]:'2',['h45_'+d]:'3',['hb_'+d]:'1'});
 const c=readCombinedHeatingConfig(fields(values),s);
 assert.equal(Object.keys(c.routes).length,6);
 assert.ok(Object.values(c.devices).every(x=>x.valves==='metal'&&x.mount==='hidden'));
 assert.equal(c.devices.PS_1.position,'middle');
 assert.equal(c.collectors[0],'7');
 for(const d of [20,25,32]){assert.equal(c.routes[d+'_hidden'].meters,'12.5');assert.equal(c.routes[d+'_external'].meters,'0');}
 const html=combinedHeatingConfigMarkup(s,c);
 assert.equal((html.match(/data-heating-diameter=/g)||[]).length,3);
 assert.equal((html.match(/name="heatSystemMount"/g)||[]).length,1);
 assert.equal((html.match(/name="heatSystemValves"/g)||[]).length,1);
 assert.doesNotMatch(html,/name="h[vm]_/);
 assert.ok(calculateCombinedHeating(s,c,'ECONOM').materials.length>0);
});
test('historical mixed mount and individual valves retain their exact independent input keys',()=>{
 const s=readCombinedHeatingSelection(selectionForm()),c=readCombinedHeatingConfig(cfgForm(s),s);
 c.routes['20_external']={meters:'4',corners90:'2',corners45:'1',beams:'0'};
 c.routes['20_hidden']={meters:'3',corners90:'0',corners45:'1',beams:'1'};
 const html=combinedHeatingConfigMarkup(s,c);
 assert.match(html,/data-heating-legacy/);
 assert.equal((html.match(/data-heating-diameter=/g)||[]).length,3);
 assert.match(html,/name="hl_20_external"[^>]*value="4"/);
 assert.match(html,/name="hl_20_hidden"[^>]*value="3"/);
 assert.match(html,/name="hv_SEC_1"[^>]*><option value="ppr">ППР<\/option><option value="metal" selected/);
 const v={};for(const [k,x] of Object.entries(c.devices)){v['hv_'+k]=x.valves;v['hm_'+k]=x.mount;v['hp_'+k]=x.position??'last';}
 for(const [k,x] of Object.entries(c.routes))Object.assign(v,{['hl_'+k]:x.meters,['h90_'+k]:x.corners90,['h45_'+k]:x.corners45,['hb_'+k]:x.beams});
 assert.deepEqual(readCombinedHeatingConfig(fields(v),s),c);
});

test('combined minimum reference is preview-only until explicit confirmation or manual price',()=>{
 const heat={status:'DRAFT_ONLY',transferAllowed:false,groups:[],materials:[]};
 const lines=[{kind:'WORK',description:'Minimum',quantity:'2.000',unit:'шт',unitPriceAMD:'',suggestedUnitPriceAMD:'100',priceMode:'FROM'},{kind:'WORK',description:'Missing',quantity:'1.000',unit:'шт',unitPriceAMD:'',suggestedUnitPriceAMD:null,priceMode:'NOT_CONFIGURED'}];
 const rows=combinedQuoteRows(heat,lines);
 assert.equal(applyCombinedQuotePrices(rows).knownLaborAMD,'0.000');
 assert.equal(applyCombinedQuotePrices(rows).unpriced,2);
 const html=combinedQuoteEditorMarkup(heat,lines);
 assert.match(html,/<span>Работы<\/span><strong>200 AMD/);assert.match(html,/минимальных цен требуют подтверждения: 1/);assert.match(html,/от 200 AMD/);assert.match(html,/Требует подтверждения/);
 const f={elements:{namedItem:()=>({value:''})},querySelector:()=>({checked:false})};
 assert.deepEqual(readCombinedQuotePrices(f,rows),{});
 f.querySelector=()=>({checked:true});
 assert.deepEqual(readCombinedQuotePrices(f,rows),{'P:0':'100'});
 const q=applyCombinedQuotePrices(rows,readCombinedQuotePrices(f,rows));assert.equal(q.knownLaborAMD,'200.000');assert.equal(q.unpriced,1);
 f.elements.namedItem=n=>({value:n==='combinedPrice_0'?'123':''});
 assert.deepEqual(readCombinedQuotePrices(f,rows),{'P:0':'123'});
});


test('compact V1.1 groups all work and three material purposes; every original quote input survives',()=>{
 const heat={status:'DRAFT_ONLY',transferAllowed:false,groups:[{works:[{key:'UNDERFLOOR',unit:'м',rateAMD:100,quantity:2}]}],materials:[{name:'Труба 20',unit:'м',quantity:2},{name:'Адаптер (уточнить)',unit:'шт',quantity:1},{name:'Вилка для котла',unit:'шт',quantity:1}]};
 const snapshot={items:[{material_id:'MAT-2026-0005',name:'Труба Ø20',base_unit:'м',status:'active',system_code:'WATER'},{material_id:'MAT-2026-0999',name:'Крепление',base_unit:'м',status:'active',system_code:'HEATING'},{material_id:'MAT-2026-0998',name:'Крепление',base_unit:'м',status:'active'},{material_id:'MAT-2026-0012',name:'Угольник Ø50 90°',base_unit:'шт',status:'active'}],prices:{}};
 const w=(description,sourceAction,magistralIndex,price='100')=>({kind:'WORK',description,sourceAction,magistralIndex,quantity:'1.000',unit:'м',unitPriceAMD:price,suggestedUnitPriceAMD:price});
 const m=(materialId,quantity)=>({kind:'MATERIAL',description:materialId==='MAT-2026-0005'?'Труба Ø20':'Крепление',materialId,quantity,unit:'м',unitPriceAMD:'500'});
 const legacy=(name,materialId)=>({kind:'MATERIAL',sourceAction:'NODE_CARD_MATERIAL',cardKey:'WASH',description:'Раковина · '+name,materialId,quantity:'1.000',unit:'шт',unitPriceAMD:null});
 const lines=[w('Heating route','MAGISTRAL_INSTALL',0),m('MAT-2026-0005','1.000'),w('Fixture','FIXTURE_INSTALL'),w('Hot route','MAGISTRAL_INSTALL',1,'0'),w('Unknown route','MAGISTRAL_INSTALL',99,''),w('Sewer route','MAGISTRAL_INSTALL',2),w('Cold route','MAGISTRAL_INSTALL',3),m('MAT-2026-0999','1.000'),m('MAT-2026-0998','2.000'),legacy('Угольник Ø50 90°','MAT-2026-0012'),legacy('Неизвестный отвод'),{kind:'MATERIAL',sourceAction:'EXTRA_MATERIALS',description:'Доп. материалы',quantity:'1.000',unit:'шт',unitPriceAMD:'123'},legacy('Труба канализационная (не подтверждена)')];
 const cardCatalog=[{cardKey:'WASH',materials:[{name:'Угольник Ø50 90°',unit:'шт',quantity:'1',canonicalMaterialId:'MAT-2026-0012',section:'Канализация Ø50'},{name:'Неизвестный отвод',unit:'шт',quantity:'1',section:'Канализация'}]}];
 const opts={cardCatalog,plumbingGroups:[{cardKey:'WASH',quantity:1}],openSections:['works','heating']};
 const rows=combinedQuoteRows(heat,lines,snapshot),original=structuredClone(rows);
 const html=combinedQuoteEditorMarkup(heat,lines,snapshot,{},true,opts);
 const sections=Object.fromEntries([...html.matchAll(/data-combined-result-section="([^"]+)"([^>]*)>(.*?)<\/details>/gs)].map(([,key,attrs,body])=>[key,{attrs,body,indices:[...body.matchAll(/name="combinedPrice_(\d+)"/g)].map(m=>Number(m[1]))}]));
 assert.deepEqual(Object.keys(sections),['works','sewer','plumbing','heating']);
 assert.deepEqual(sections.works.indices,[0,1,2,3,4,5,6]);
 assert.deepEqual(sections.sewer.indices,[10,11]);assert.match(sections.sewer.body,/Неизвестный отвод.*ID не подтверждён/);
 assert.deepEqual(sections.plumbing.indices,[7,9,12,13]);assert.match(sections.plumbing.body,/Общее для сантехники и отопления/);assert.match(sections.plumbing.body,/Назначение не подтверждено/);
 assert.deepEqual(sections.heating.indices,[8,14,15]);assert.equal([...sections.heating.body.matchAll(/disabled/g)].length,2);assert.match(sections.heating.body,/BAXI: без цены/);
 assert.match(sections.works.attrs,/open/);assert.match(sections.heating.attrs,/open/);assert.doesNotMatch(sections.plumbing.attrs,/open/);assert.doesNotMatch(sections.sewer.attrs,/open/);
 assert.equal(rows.materials.find(x=>x.materialId==='MAT-2026-0005').quantity,'3.000');
 assert.equal(rows.materials.find(x=>x.materialId==='MAT-2026-0999').quantity,'1.000');
 assert.equal(rows.materials.find(x=>x.materialId==='MAT-2026-0998').quantity,'2.000');
 assert.doesNotMatch(html,/MAT-2026-0005|MAT-2026-0999|справочно/);
 const all=[...rows.works,...rows.materials],indices=Object.values(sections).flatMap(x=>x.indices).sort((a,b)=>a-b);
 assert.deepEqual(indices,all.map((_,i)=>i));
 const f={elements:{namedItem:name=>({value:({0:'321',2:'',7:'0'})[Number(name.split('_').pop())]??String(all[Number(name.split('_').pop())].unitPriceAMD??'')})},querySelector:()=>({checked:false})};
 const edits=readCombinedQuotePrices(f,rows);assert.deepEqual(edits,{'P:0':'321','P:3':'','M:ID:MAT-2026-0005':'0'});
 const priced=applyCombinedQuotePrices(rows,edits);assert.equal(priced.works[0].totalAMD,'321.000');assert.equal(priced.works[2].totalAMD,null);assert.equal(priced.materials[0].totalAMD,'0.000');
 assert.deepEqual(rows,original);
});
