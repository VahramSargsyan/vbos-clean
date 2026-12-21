import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {
 calculatePlumbingEstimateBatch,plumbingQuoteRows,plumbingApplyQuotePrices,
 summarizePlumbingEstimateBatch
} from '../public/estimate-plumbing.mjs';

import {plumbingResultEditorMarkup} from '../public/estimate-material-pricing.mjs';
const ui=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const quantityHelper=ui.slice(ui.indexOf('function plumbingDisplayQuantity('),ui.indexOf('function plumbingCalculatorView(){'));
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const escape=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const demo=()=>calculatePlumbingEstimateBatch({
 tariff:'STANDARD_PLUS',cards:[
  {cardKey:'WC',quantity:2,water:true,sewer:true,install:true},
  {cardKey:'WASH',quantity:1,water:true,sewer:true,install:true}
 ],includeMaterials:true,applyFixedReferencePrices:false
});
const scaled=x=>{
 const [whole,frac='']=String(x).split('.');
 return BigInt(whole)*1000n+BigInt(frac.padEnd(3,'0')||'0');
};
const moneyScaled=x=>(x/1000n).toString()+'.'+(x%1000n).toString().padStart(3,'0');

test('read-only material identity is name+unit and repeats are aggregated without inventing brand/supplier',()=>{
 const src=demo(),rows=plumbingQuoteRows(src);
 assert.ok(rows.works.length>=6);
 const materialRows=src.lines.filter(x=>x.kind==='MATERIAL');
 assert.ok(rows.materials.length<materialRows.length,'two cards share recipe materials');
 const count=rows.materials.find(x=>x.name==='Тройник Ø20-20-20');
 assert.ok(count&&count.key.startsWith('M:'));
 assert.equal(count.quantity,'4.000');
 assert.ok(rows.works.every(x=>x.currentUnitPriceAMD===''));
 assert.equal(summarizePlumbingEstimateBatch(src).hasCurrentVerifiedPricing,false);
});
test('owner can price all actions and all shared materials once; exact 3-decimal AMD totals and source unchanged',()=>{
 const src=demo(),snap=JSON.stringify(src),rows=plumbingQuoteRows(src);
 const price={};
 rows.works.forEach((r,i)=>{price[r.key]=String(1000+i*250);});
 rows.materials.forEach((r,i)=>{price[r.key]=String(400+i*10);});
 const out=plumbingApplyQuotePrices(src,price);
 assert.equal(out.totals.pricingComplete,true);
 assert.equal(out.totals.unpricedCount,0);
 assert.equal(out.totals.pricedCount,src.lines.length);
 assert.equal(out.groups.length,src.groups.length);
 assert.equal(JSON.stringify(src),snap,'no mutation of legacy quote preview');
 assert.ok(out.lines.every(x=>/^\d+$/.test(x.unitPriceAMD)));
 let labor=0n,material=0n;
 for(const [i,r] of src.lines.entries()){
  const k=r.kind==='WORK'?'W:'+i:
   'M:'+r.description.slice(r.description.indexOf(' · ')+3)+'|'+r.unit;
  const sum=scaled(r.quantity)*BigInt(price[k]);
  if(r.kind==='WORK')labor+=sum;else material+=sum;
 }
 assert.equal(out.totals.laborKnownAMD,moneyScaled(labor));
 assert.equal(out.totals.materialsKnownAMD,moneyScaled(material));
 assert.equal(out.totals.knownTotalAMD,moneyScaled(labor+material));
 assert.equal(out.ownerQuoteOnly,true);
 assert.equal(out.catalogPriceFactsAvailable,false);
});
test('material quantity 0.500 and unit price 1001 produce 500.500 AMD, no monetary rounding loss',()=>{
 const r=calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[
  {cardKey:'WC',quantity:1,water:false,sewer:false,install:true}
 ],includeMaterials:true,applyFixedReferencePrices:false});
 const mat=r.lines.find(x=>x.kind==='MATERIAL'&&x.quantity==='0.500');
 assert.ok(mat);
 const key='M:'+mat.description.slice(mat.description.indexOf(' · ')+3)+'|'+mat.unit;
 const out=plumbingApplyQuotePrices(r,{[key]:'1001'});
 assert.equal(out.lines.find(x=>x.description===mat.description).unitPriceAMD,'1001');
 assert.equal(out.totals.materialsKnownAMD,'500.500');
 assert.equal(out.totals.pricingComplete,false);
 assert.ok(out.totals.unpricedCount>0);
});
test('legacy FROM installation price stays unpriced until explicit owner price; missing != zero',()=>{
 const src=demo(),wc=src.lines.find(x=>x.sourceAction==='FIXTURE_INSTALL'&&x.cardKey==='WC');
 assert.equal(wc.priceMode,'FROM');
 assert.equal(wc.unitPriceAMD,'');
 const init=plumbingApplyQuotePrices(src,{});
 assert.equal(init.totals.materialsKnownAMD,'0.000');
 assert.equal(init.totals.laborKnownAMD,'0.000');
 assert.ok(init.totals.unpricedCount>0);
 const x=plumbingQuoteRows(src).works.find(r=>r.name===wc.description);
 const zero=plumbingApplyQuotePrices(src,{[x.key]:'0'});
 assert.equal(zero.lines[x.index].unitPriceAMD,'0');
 assert.equal(zero.totals.pricedCount,1);
 assert.equal(zero.totals.pricingComplete,false);
});
test('invalid/suspicious unit price and foreign quote key fail closed without changing source',()=>{
 const src=demo(),before=JSON.stringify(src),key=plumbingQuoteRows(src).materials[0].key;
 for(const invalid of ['-1','1.25',' 1 000 ','1000000001','1e3','NaN','abc']){
  assert.throws(()=>plumbingApplyQuotePrices(src,{[key]:invalid}),/QUOTE_OWNER_PRICE_INVALID/);
 }
 assert.throws(()=>plumbingApplyQuotePrices(src,{'M:unknown|шт':'1'}),/QUOTE_UNEXPECTED_PRICE_KEY/);
 assert.throws(()=>plumbingApplyQuotePrices(src,[]),/QUOTE_PRICES_INVALID/);
 assert.equal(JSON.stringify(src),before);
});
test('actual price editor markup uses four collapsed sections and original input names, no automatic source-price writes',()=>{
 const start=ui.indexOf('function plumbingPriceEditorMarkup(result){');
 const end=ui.indexOf('function plumbingCaptureQuotePrices(){',start);
 assert.ok(start>=0&&end>start);
 const result=demo(),mod={plumbingQuoteRows,plumbingApplyQuotePrices,plumbingResultEditorMarkup};
 const html=runInNewContext(quantityHelper+ui.slice(start,end)+'\nplumbingPriceEditorMarkup(result);',{
  result,plumbingWizard:{quotePrices:{},pricedResult:null},
  plumbingUI:{module:mod},esc:escape,estimateAMD:x=>String(x)+' AMD'
 });
 assert.deepEqual([...html.matchAll(/data-combined-result-section="([^"]+)"/g)].map(x=>x[1]),['works','sewer','plumbing','heating']);
 assert.doesNotMatch(html,/data-combined-result-section="[^"]+" open|plumbing-price-editor/);
 assert.match(html,/name="pwMaterialPrice_0"/);
 assert.match(html,/name="pwWorkPrice_0"/);
 assert.match(html,/Пересчитать по моим ценам/);
 assert.match(html,/пустая цена не равна нулю/);
 assert.match(css,/\.combined-result-section>summary/);
});
test('price capture applies only owner quote inputs; result transfer uses verified lines and existing guarded Save',()=>{
 const start=ui.indexOf('function plumbingCaptureQuotePrices(){');
 const end=ui.indexOf('function plumbingPriceError(error){',start);
 assert.ok(start>=0&&end>start);
 const src=demo(),rows=plumbingQuoteRows(src),fields=new Map();
 rows.works.forEach((r,i)=>fields.set('pwWorkPrice_'+i,{value:String(3000+i)}));
 rows.materials.forEach((r,i)=>fields.set('pwMaterialPrice_'+i,{value:String(150+i)}));
 const ctx={
  $:selector=>selector==='#pwPriceEditor'?{elements:{namedItem:key=>fields.get(key)||null},querySelectorAll:()=>[{dataset:{combinedResultSection:'sewer'}}]}:null,
  plumbingUI:{module:{plumbingQuoteRows,plumbingApplyQuotePrices}},
  plumbingWizard:{preview:src,quotePrices:{},pricedResult:null}
 };
 const capture=ui.slice(ui.indexOf('function captureCombinedResultOpen('),ui.indexOf('function estimatorSaveVisibleWizard('));
 const priced=runInNewContext(capture+ui.slice(start,end)+'\nplumbingCaptureQuotePrices();',ctx);
 assert.equal(ctx.plumbingWizard.combinedResultOpen.join(','),'sewer');
 assert.equal(priced.totals.pricingComplete,true);
 assert.ok(ctx.plumbingWizard.pricedResult?.ownerQuoteOnly);
 assert.match(ui,/const verified=plumbingCaptureQuotePrices\(\);/);
 assert.match(ui,/estimateAppendCalculated\(editor,verified\.lines,result,'BATCH'/);
 // Execute the actual transfer adapter, not its old inline implementation.
 const a=ui.indexOf('function estimateAppendCalculated('),b=ui.indexOf('function estimateUsedBatches(',a);
 assert.ok(a>=0&&b>a);
 const editor={lines:[]},input={tariff:src.tariff,cards:{WC:{quantity:2},WASH:{quantity:1}},config:{WC:{install:true,water:true,sewer:true},WASH:{install:true,water:true,sewer:true}}};
 const inputBefore=JSON.stringify(input),pricedBefore=JSON.stringify(priced);
 let sequence=0;
 runInNewContext(ui.slice(a,b)+"\nestimateAppendCalculated(editor,priced.lines,src,'BATCH',input);",{editor,priced,src,input,crypto:{randomUUID:()=>String(++sequence)}});
 assert.equal(editor.lines.length,priced.lines.length);
 assert.equal(editor.calculationBatches.length,1);
 const batch=editor.calculationBatches[0];
 assert.equal(batch.sourcePackageSha256,src.sourcePackageSha256);
 assert.equal(batch.mode,'BATCH');
 assert.equal(JSON.stringify(batch.inputSnapshot),inputBefore);
 assert.notEqual(batch.inputSnapshot,input);
 assert.equal(new Set(editor.lines.map(x=>x.lineKey)).size,priced.lines.length);
 for(const [i,x] of editor.lines.entries()){
  const original=priced.lines[i];
  for(const k of ['kind','description','quantity','unit','unitPriceAMD'])assert.equal(x[k],original[k]);
  assert.equal(x.calculation.batchId,batch.id);
  assert.equal(x.calculation.cardKey,original.cardKey);
  assert.equal(x.calculation.sourceAction,original.sourceAction);
  assert.equal(x.calculation.original.unitPriceAMD,original.unitPriceAMD);
  assert.equal(x.calculation.original.priceMode,original.priceMode);
 }
 assert.equal(JSON.stringify(priced),pricedBefore);
 assert.equal(JSON.stringify(input),inputBefore);
 assert.match(ui,/estimateCaptureForm\(\)/);
 assert.match(ui,/estimate_save/);
 assert.doesNotMatch(ui.slice(start,end),/fetch\(|sendAction\(|pool\.query\(/);
});


test('new linked material reference prices populate estimates, manual override wins, missing remains blank',async()=>{
 const {calculatePlumbingEstimateBatch,plumbingQuoteRows,plumbingApplyQuotePrices,summarizePlumbingEstimateBatch}=await import('../public/estimate-material-pricing.mjs');
 const input={tariff:'ECONOM',cards:[{cardKey:'WC',quantity:2,install:true}],includeMaterials:true};
 const unpriced=calculatePlumbingEstimateBatch(input),m=unpriced.lines.find(x=>x.kind==='MATERIAL');
 const name=m.description.split(' · ').slice(1).join(' · '),id='MAT-2099-0001';
 const catalog=[{cardKey:'WC',status:'active',sourceType:'SYSTEM',recipeMode:'SOURCE',supportsInstall:true,materials:[{name,unit:m.unit,quantity:String(Number(m.quantity)/2),canonicalMaterialId:id}]}];
 const result=calculatePlumbingEstimateBatch({...input,cardCatalog:catalog,materialQuotePrices:{[id]:{unit:m.unit,priceAMD:'600',revision:1}}});
 const row=result.lines.find(x=>x.materialId===id);assert.equal(row.unitPriceAMD,'600');assert.equal(row.priceMode,'MATERIAL_REFERENCE_PRICE');
 assert.ok(result.lines.some(x=>x.kind==='MATERIAL'&&x.unitPriceAMD===''));
 const summary=summarizePlumbingEstimateBatch(result);assert.equal(Number(summary.materialsKnownAMD),Number(row.quantity)*600);
 const key=plumbingQuoteRows(result).materials.find(x=>x.key.includes(id)).key;
 const overridden=plumbingApplyQuotePrices(result,{[key]:'700'});assert.equal(overridden.lines.find(x=>x.materialId===id).unitPriceAMD,'700');assert.equal(row.unitPriceAMD,'600');
 const newer=calculatePlumbingEstimateBatch({...input,cardCatalog:catalog,materialQuotePrices:{[id]:{unit:m.unit,priceAMD:'800',revision:2}}});assert.equal(newer.lines.find(x=>x.materialId===id).unitPriceAMD,'800');assert.equal(row.unitPriceAMD,'600');
 const wrong=calculatePlumbingEstimateBatch({...input,cardCatalog:catalog,materialQuotePrices:{[id]:{unit:'wrong',priceAMD:'800'}}});assert.equal(wrong.lines.find(x=>x.materialId===id).unitPriceAMD,'');
});

test('plumbing-only grouped editor uses source references and catalog IDs, retaining exact native pricing keys',()=>{
 const line=(name,id,quantity='1.000',price='',cardKey='WC',sourceAction='NODE_CARD_MATERIAL')=>({kind:'MATERIAL',description:name,materialId:id,quantity,unit:'шт',unitPriceAMD:price,cardKey,sourceAction});
 const works=[{kind:'WORK',description:'Монтаж',quantity:'1.000',unit:'шт',unitPriceAMD:'',suggestedUnitPriceAMD:'100',priceMode:'FROM'},{kind:'WORK',description:'Вода',quantity:'2.000',unit:'шт',unitPriceAMD:'0',suggestedUnitPriceAMD:'0',priceMode:'OWNER_ENTERED'}];
 const lines=[...works,line('WC · Фитинг','MAT-2026-0001','1.000','40'),line('WC · Фитинг','MAT-2026-0002','2.000','20'),
  line('WC · Труба канализационная?',null),line('WC · Неизвестный отвод',null),
  line('Доп. материалы',null,'1.000','10','SPECIAL:EXTRA_MATERIALS','EXTRA_MATERIALS')];
 const result={materialReferencePricing:true,groups:[{cardKey:'WC',quantity:1,lines:lines.slice(0,-1)},{cardKey:'SPECIAL:EXTRA_MATERIALS',quantity:1,lines:lines.slice(-1)}],lines};
 const snapshot={items:[{material_id:'MAT-2026-0001',name:'Фитинг',base_unit:'шт',status:'active'},
  {material_id:'MAT-2026-0002',name:'Фитинг',base_unit:'шт',status:'active',system_code:'WATER'}]};
 const cardCatalog=[{cardKey:'WC',materials:[{name:'Фитинг',unit:'шт',quantity:'1',canonicalMaterialId:'MAT-2026-0001',section:'Канализация Ø50'},
  {name:'Фитинг',unit:'шт',quantity:'2',canonicalMaterialId:'MAT-2026-0002'}, {name:'Неизвестный отвод',unit:'шт',quantity:'1',section:'Канализация'}]}];
 return import('../public/estimate-material-pricing.mjs').then(mod=>{
  const original=structuredClone(result),rows=mod.plumbingQuoteRows(result);
  const edits={'W:0':'111','W:1':'0','M:ID:MAT-2026-0001|шт':'50','M:ID:MAT-2026-0002|шт':'0'};
  const priced=mod.plumbingApplyQuotePrices(result,edits);
  const markup=mod.plumbingResultEditorMarkup(result,edits,{snapshot,cardCatalog,priced,openSections:['sewer']});
  const sections=Object.fromEntries([...markup.matchAll(/data-combined-result-section="([^"]+)"([^>]*)>(.*?)<\/details>/gs)].map(([,key,attrs,body])=>[key,{attrs,body}]));
  const indices=(key,kind)=>[...sections[key].body.matchAll(new RegExp('name="pw'+kind+'Price_(\\d+)"','g'))].map(x=>Number(x[1]));
  assert.deepEqual(indices('works','Work'),[0,1]);
  assert.deepEqual(indices('sewer','Material'),[0,3]);assert.match(sections.sewer.body,/Неизвестный отвод.*ID не подтверждён/);
  assert.deepEqual(indices('plumbing','Material'),[1,2,4]);assert.match(sections.plumbing.body,/Труба канализационная\?.*Назначение не подтверждено/);
  assert.match(sections.plumbing.body,/Доп. материалы.*Назначение не подтверждено/);
  assert.match(sections.heating.body,/Нет позиций/);
  assert.match(sections.sewer.attrs,/open/);assert.doesNotMatch(sections.plumbing.attrs,/open/);
  assert.deepEqual(Object.keys(sections).flatMap(k=>indices(k,'Material')).sort((a,b)=>a-b),rows.materials.map((_,i)=>i));
  assert.equal(priced.totals.knownTotalAMD,'171.000');assert.equal(priced.lines[3].unitPriceAMD,'0');assert.equal(priced.lines[4].unitPriceAMD,'');
  assert.deepEqual(result,original);
 });
});
