import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {
  calculatePlumbingEstimateBatch, listPlumbingItems, plumbingStandardForCard
} from '../public/estimate-material-pricing.mjs';

const ui=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');

test('CRM17C Android screenshot case BATH x1 + chasing 1.000 + checked installation/materials calculates preview',()=>{
 const out=calculatePlumbingEstimateBatch({
  tariff:'STANDARD_PLUS',
  cards:[{cardKey:'BATH',quantity:'1',water:true,sewer:true,install:true}],
  chasing:true,chasingMeters:'1.000',includeMaterials:true,applyFixedReferencePrices:true
 });
 assert.equal(out.groups[0].displayName,'Ванна');
 assert.equal(out.groups[0].lines.find(x=>x.sourceAction==='WATER').quantity,'2.000');
 assert.equal(out.groups[0].lines.find(x=>x.sourceAction==='SEWER').quantity,'1.000');
 assert.equal(out.groups.at(-1).displayName,'Штробление');
 assert.equal(out.groups.at(-1).lines[0].quantity,'1.000');
 assert.equal(out.groups.at(-1).lines[0].unitPriceAMD,'');
 assert.equal(out.pricingComplete,false);
});

test('CRM17C all legacy READY cards produce preview above the former 50-line limit without blocking',()=>{
 const cards=listPlumbingItems().map(item=>{
  const standard=plumbingStandardForCard(item.cardKey);
  return {cardKey:item.cardKey,quantity:'1',water:standard.supportsWater,
   sewer:standard.supportsSewer,install:true};
 });
 const result=calculatePlumbingEstimateBatch({
  tariff:'ECONOM',cards,includeMaterials:true,applyFixedReferencePrices:false
 });
 assert.equal(result.cards,12);
 assert.equal(result.groups.length,12);
 assert.ok(result.lines.length>50,'A multi-card job must exceed 50 rows in this test');
 assert.ok(result.lines.length<=500);
 assert.equal(result.previewLineLimitExceeded,false);
 assert.equal(result.estimateMaxLines,500);
 assert.ok(!result.warnings.some(x=>x.includes('сократить количество строк')));
 assert.equal(result.committed,false);
});

test('CRM17C actual wizard focus and inline error helpers scroll to visible stage rather than hidden global notice',()=>{
 const start=ui.indexOf('function plumbingScrollToActiveStep(){');
 const end=ui.indexOf('function plumbingWizardMarkup(){',start);
 assert.ok(start>=0&&end>start);
 const calls=[],heading={
  setAttribute:(name,value)=>calls.push(['attribute',name,value]),
  focus:options=>calls.push(['focus',options.preventScroll])
 };
 const wizard={querySelector:selector=>selector==='h2'?heading:null,
  scrollIntoView:options=>calls.push(['wizardScroll',options.block,options.behavior])};
 const alert={hidden:true,textContent:'',scrollIntoView:options=>calls.push(['errorScroll',options.block,options.behavior])};
 const ctx={
  $:selector=>selector==='[data-plumbing-wizard]'?wizard:selector==='[data-pw-error]'?alert:null,
  message:value=>calls.push(['globalNotice',value]),
 };
 runInNewContext(ui.slice(start,end)+"\nplumbingScrollToActiveStep();plumbingShowStepError(new Error('TEST_VALIDATION'));",ctx);
 assert.ok(calls.some(x=>x[0]==='wizardScroll'&&x[1]==='start'));
 assert.ok(calls.some(x=>x[0]==='errorScroll'&&x[1]==='center'));
 assert.equal(alert.hidden,false);
 assert.match(alert.textContent,/TEST_VALIDATION/);
 assert.equal(calls.some(x=>x[0]==='globalNotice'),false);
});

test('CRM17C calculate action scrolls to result, errors adjacent, preview transfer blocked only when storage cap exceeded',()=>{
 assert.match(ui,/message\(''\);plumbingScrollToActiveStep\(\);/);
 assert.match(ui,/catch\(err\)\{plumbingShowStepError\(err\);\}/);
 assert.match(ui,/data-pw-error hidden/);
 assert.match(ui,/const transferBlocked=existingLines\+result\.lines\.length>500;/);
 assert.match(ui,/data-pw-add'\+\(transferBlocked\|\|heat\|\|requiresDraft\?' disabled/);
 assert.match(ui,/data-pw-calculate/);
 assert.match(css,/\[data-plumbing-wizard\]\{scroll-margin-top:96px\}/);
});

test('all selectable plumbing cards including owner-created cards calculate together',()=>{
 const custom=Array.from({length:3},(_,i)=>({cardKey:'USR:00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),sourceType:'USER',status:'active',displayName:'Synthetic card '+i,category:'SANITARY',supportsWater:false,supportsSewer:false,supportsInstall:true,waterPoints:0,sewerPoints:0,recipeMode:'OWNER_OVERRIDE',materials:[]}));
 const cards=listPlumbingItems(custom).map(item=>{const s=plumbingStandardForCard(item.cardKey,custom);return {cardKey:item.cardKey,quantity:'1',water:s.supportsWater,sewer:s.supportsSewer,install:s.supportsInstall};});
 const input={tariff:'STANDARD_PLUS',cards,cardCatalog:custom,includeMaterials:true,applyFixedReferencePrices:true};
 const result=calculatePlumbingEstimateBatch(input);
 assert.equal(cards.length,15);assert.equal(result.groups.length,cards.length);
 assert.deepEqual(result.groups.map(x=>x.cardKey),cards.map(x=>x.cardKey));
 assert.deepEqual(result.lines,cards.flatMap(card=>calculatePlumbingEstimateBatch({...input,cards:[card]}).lines));
 assert.equal(result.previewLineLimitExceeded,false);assert.equal(result.estimateMaxLines,500);
 const extras=calculatePlumbingEstimateBatch({...input,chasing:true,chasingMeters:'1',extraMaterials:true,extraMaterialsAmount:'500'});
 assert.equal(extras.groups.filter(g=>g.cardKey==='SPECIAL:CHASING').length,1);
 assert.equal(extras.groups.filter(g=>g.cardKey==='SPECIAL:EXTRA_MATERIALS').length,1);
 assert.deepEqual(extras.lines.slice(0,result.lines.length),result.lines);
});

test('expanded batch remains bounded and rejects duplicate, unknown and excessive fixture quantities',()=>{
 const custom=Array.from({length:101},(_,i)=>({cardKey:'USR:00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),sourceType:'USER',status:'active',displayName:'Synthetic '+i,category:'SANITARY',supportsInstall:true,recipeMode:'OWNER_OVERRIDE',materials:[]}));
 const cards=custom.map(c=>({cardKey:c.cardKey,quantity:1,install:true}));
 const input={tariff:'ECONOM',cards:cards.slice(0,100),cardCatalog:custom,includeMaterials:false};
 assert.equal(calculatePlumbingEstimateBatch(input).groups.length,100);
 assert.throws(()=>calculatePlumbingEstimateBatch({...input,cards}),/BATCH_TOO_MANY_CARDS/);
 assert.throws(()=>calculatePlumbingEstimateBatch({...input,cards:[cards[0],cards[0]]}),/BATCH_DUPLICATE_CARD/);
 assert.throws(()=>calculatePlumbingEstimateBatch({...input,cards:[{...cards[0],quantity:51}]}),/FIXTURE_QUANTITY_TOO_LARGE/);
});

test('expanded calculator preserves the byte-pinned material recipe source',async()=>{
 const {sourceRecipeRows}=await import('../material-catalog-import.mjs');assert.equal(sourceRecipeRows().length,84);
});
