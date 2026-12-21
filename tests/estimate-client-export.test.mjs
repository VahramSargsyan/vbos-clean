import test from 'node:test';
import assert from 'node:assert/strict';
import {serializeClientEstimateCsv} from '../public/estimate-client-export.mjs';
import {plumbingClientEstimateCsv,plumbingQuoteRows,plumbingApplyQuotePrices,combinedClientEstimateCsv,combinedQuoteRows,applyCombinedQuotePrices,readCombinedQuotePrices} from '../public/estimate-material-pricing.mjs';
import {readClientCsv,csvNumber} from './client-estimate-csv-reader.mjs';
const sums=records=>records.filter(r=>r[0]==='Итого').map(r=>csvNumber(r[5]));
const details=records=>records.filter(r=>!['Итого','Примечание'].includes(r[0]));
test('client CSV six allowlisted columns, BOM, decimal comma, escaping and spreadsheet injection defence',()=>{
 const labels=['=1+1',' +SUM(1;2)','\t@SUM(1)','\r\n-1','\uFEFF=2','＝1','Имя; "кавычки"\nстрока MAT-2026-1234'];
 const csv=serializeClientEstimateCsv({works:labels.map(name=>({name,quantity:'1.125',unit:'@опасно',unitPriceAMD:'87654321',totalAMD:'98765432',key:'PRIVATE_KEY',clientPhone:'PRIVATE_PHONE'})),
  materials:[{section:'sewer',name:'Труба; "Ø50"\nППР',quantity:'0.500',unit:'м',unitPriceAMD:'0',totalAMD:'0.000',materialId:'MAT-2026-9900'}],
  knownMaterialsAMD:'0.000',knownLaborAMD:'100.250',knownTotalAMD:'100.250',incomplete:true,unresolved:false});
 const records=readClientCsv(csv),rows=details(records);
 for(const [i,r] of rows.slice(0,-1).entries()){
  assert.equal(r[1],i===6?'Имя; "кавычки"\nстрока [код скрыт]':"'"+labels[i]);
  assert.deepEqual(r.slice(2),['1,125',"'@опасно",'','']);
 }
 assert.deepEqual(rows.at(-1),['Материалы канализации','Труба; "Ø50"\nППР','0,5','м','0','0']);
 assert.deepEqual(sums(records),[0,100.25,100.25]);assert.match(records.at(-1)[1],/не включены/);
 for(const bad of ['87654321','98765432','PRIVATE_KEY','PRIVATE_PHONE','MAT-2026-'])assert.ok(!csv.includes(bad),bad);
 assert.throws(()=>serializeClientEstimateCsv({works:[{name:'x',quantity:'=1',unit:'м'}],materials:[],knownMaterialsAMD:'0',knownLaborAMD:'0',knownTotalAMD:'0'}),/Некорректное число/);
});
const work=(description,quantity,price,reference=price,priceMode='OWNER_ENTERED')=>({kind:'WORK',description,quantity,unit:'шт',unitPriceAMD:price,suggestedUnitPriceAMD:reference,priceMode,sourceAction:'FIXTURE_INSTALL',cardKey:'WC'});
const material=(description,materialId,quantity,unitPriceAMD,unit='м',sourceAction='NODE_CARD_MATERIAL')=>({kind:'MATERIAL',description,materialId,quantity,unit,unitPriceAMD,cardKey:'WC',sourceAction});
const pipe='MAT-2026-0005',sewer='MAT-2026-0012';
const snapshot={items:[{material_id:pipe,name:'Труба Ø20',base_unit:'м',status:'active',system_code:'WATER'},{material_id:sewer,name:'Угольник Ø50 90°',base_unit:'шт',status:'active',system_code:'SEWER'}],prices:{[pipe]:{priceAMD:'500',unit:'м'}}};
const cardCatalog=[{cardKey:'WC',materials:[{name:'Труба Ø20',unit:'м',quantity:'0.500',canonicalMaterialId:pipe,section:'Вода'},{name:'Угольник Ø50 90°',unit:'шт',quantity:'1',canonicalMaterialId:sewer,section:'Канализация'}]}];
test('plumbing export consumes existing native prices, consolidates existing quote rows and withholds FROM and work rates',()=>{
 const lines=[work('Монтаж A','2.000','918273'),work('Монтаж B','3.000','438721'),work('Монтаж C','1.000','','778899','FROM'),
  material('WC · Труба Ø20',pipe,'0.500','500'),material('WC · Труба Ø20',pipe,'1.125','500'),material('WC · Угольник Ø50 90°',sewer,'1.000','0','шт'),
  material('WC · Неизвестный материал',null,'1.000','','шт'),material('Доп. материалы (PRIVATE_NOTE)',null,'1.000','17','шт','EXTRA_MATERIALS')];
 const result={materialReferencePricing:true,lines,groups:[{cardKey:'WC',quantity:1,lines}]},original=structuredClone(result);
 const rows=plumbingQuoteRows(result),prices=Object.fromEntries([...rows.works,...rows.materials].map(r=>[r.key,String(r.currentUnitPriceAMD??'')]));
 prices['M:ID:'+pipe+'|м']='550';
 const expected=plumbingApplyQuotePrices(result,prices),csv=plumbingClientEstimateCsv(result,prices,{snapshot,cardCatalog}),records=readClientCsv(csv),out=details(records);
 assert.deepEqual(result,original);
 assert.equal(out.length,rows.works.length+rows.materials.length);
 assert.deepEqual(out.filter(x=>x[0]==='Работы').map(x=>x.slice(1)),[['Монтаж A','2','шт','',''],['Монтаж B','3','шт','',''],['Монтаж C','1','шт','','']]);
 assert.deepEqual(out.find(x=>x[1]==='Труба Ø20'),['Материалы сантехники','Труба Ø20','1,625','м','550','893,75']);
 assert.deepEqual(out.find(x=>x[1]==='Угольник Ø50 90°'),['Материалы канализации','Угольник Ø50 90°','1','шт','0','0']);
 assert.deepEqual(out.find(x=>x[1].startsWith('Неизвестный материал')).slice(4),['','']);
 assert.match(out.find(x=>x[1].startsWith('Неизвестный материал'))[1],/требует уточнения/);
 assert.deepEqual(sums(records),['materialsKnownAMD','laborKnownAMD','knownTotalAMD'].map(k=>Number(expected.totals[k])));
 for(const bad of ['918273','1836546','438721','1316163','778899','PRIVATE_NOTE','MAT-2026-','W:0','M:ID:'])assert.ok(!csv.includes(bad),bad);
 assert.match(records.at(-1)[1],/не включены/);
 assert.throws(()=>plumbingClientEstimateCsv(result,{'W:0':'=1'},{snapshot,cardCatalog}),/QUOTE_OWNER_PRICE_INVALID/);
});
test('combined export reuses actual shared identity once, BAXI unpriced, pending explicit FROM only, no service prices',()=>{
 const heat={status:'DRAFT_ONLY',transferAllowed:false,groups:[{works:[{key:'UNDERFLOOR',unit:'м',rateAMD:456789,quantity:2}]}],materials:[{name:'Труба 20',unit:'м',quantity:2.125},{name:'Адаптер (уточнить)',unit:'шт',quantity:1}]};
 const lines=[work('Установка','2.000','918273'),work('Минимальная работа','1.000','','778899','FROM'),material('WC · Труба Ø20',pipe,'0.500','500'),material('WC · Угольник Ø50 90°',sewer,'1.000','0','шт')],before=structuredClone({heat,lines,snapshot});
 const rows=combinedQuoteRows(heat,lines,snapshot),all=[...rows.works,...rows.materials],materialIndex=all.findIndex(r=>r.materialId===pipe);
 const form=confirmed=>({elements:{namedItem:n=>({value:Number(n.split('_').at(-1))===materialIndex?'550':String(all[Number(n.split('_').at(-1))].unitPriceAMD??'')})},querySelector:()=>({checked:confirmed})});
 for(const confirmed of [false,true]){
  const prices=readCombinedQuotePrices(form(confirmed),rows),q=applyCombinedQuotePrices(rows,prices);
  // The confirmed FROM is included only in the single labor total, not a line.
  const csv=combinedClientEstimateCsv(heat,lines,snapshot,prices,{cardCatalog,plumbingGroups:[{cardKey:'WC',quantity:1}]}),records=readClientCsv(csv),out=details(records);
  assert.equal(out.length,q.works.length+q.materials.length);assert.ok(out.filter(x=>x[0]==='Работы').every(x=>x[4]===''&&x[5]===''));
  const shared=out.filter(x=>x[1].startsWith('Труба Ø20'));assert.equal(shared.length,1);assert.match(shared[0][1],/Общее для сантехники и отопления/);assert.deepEqual(shared[0].slice(2),['2,625','м','550','1443,75']);
  assert.deepEqual(out.find(x=>x[1].startsWith('Адаптер (уточнить)')).slice(4),['','']);
  assert.deepEqual(sums(records),['knownMaterialsAMD','knownLaborAMD','knownTotalAMD'].map(k=>Number(q[k])));
  assert.equal(q.works[1].unitPriceAMD,confirmed?'778899':null);
  for(const bad of ['918273','1836546','456789','913578','778899','MAT-2026-','HEATING_APPROVED_DRAFT_BASE','UNRESOLVED'])assert.ok(!csv.includes(bad),bad);
 }
 assert.deepEqual({heat,lines,snapshot},before);
});
