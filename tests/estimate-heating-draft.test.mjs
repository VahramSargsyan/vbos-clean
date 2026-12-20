import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateHeatingDraft,collectorDraftMaterials,heatingRouteGroups,pprRouteBends} from '../public/estimate-heating-draft.mjs';
const calc=(x={})=>calculateHeatingDraft({tariff:'ECONOM',...x});
const device=(cardKey,valves='ppr',mount='external',extra={})=>({cardKey,valves,mount,quantity:1,...extra});
const quantity=(r,name)=>r.materials.find(x=>x.name===name)?.quantity??0;
test('BAXI 4 variants, identity and exact fixed mounting norms',()=>{
 for(const [valves,mount,count] of [['metal','external',24],['metal','hidden',21],['ppr','external',20],['ppr','hidden',17]]){
  const r=calc({devices:[device('BAXI',valves,mount)]});
  assert.equal(r.materials.length,count);assert.equal(r.laborAMD,30000);
  assert.equal(quantity(r,'Фильтр 20'),1);assert.equal(quantity(r,'Труба 25'),4);
  assert.equal(quantity(r,'Дюбель-гвоздь 6×37'),mount==='external'?20:0);
 }
});
test('SEC/SECL, multiplicity, valve and chase differences',()=>{
 const r=calc({devices:[device('SEC','metal','hidden',{quantity:2}),device('SECL')]});
 assert.equal(r.laborAMD,30000);assert.equal(quantity(r,'Угольник 20×20 90°'),12);
 assert.equal(quantity(r,'Угольник 20×20 45°'),4);assert.equal(quantity(r,'Тройник 25×20×25'),4);
 assert.equal(quantity(r,'Переход 25×20'),2);assert.equal(quantity(r,'Труба 20'),3.6);
 assert.equal(quantity(r,'Переход 20×20 ППР–НР'),4);
});
test('PS all 8 variants, fixed clips and last/middle branch',()=>{
 for(const valves of ['metal','ppr'])for(const mount of ['external','hidden'])for(const position of ['last','middle']){
  const r=calc({devices:[device('PS',valves,mount,{position})]});
  assert.equal(r.laborAMD,10000);assert.equal(quantity(r,'Труба 20'),6);
  assert.equal(quantity(r,'Клипса 20'),mount==='external'?10:0);
  assert.equal(quantity(r,'Переход 25×20'),position==='last'?2:0);
  assert.equal(quantity(r,'Тройник 25×20×25'),position==='middle'?2:0);
 }
});
test('mixed 3 diameters and installations; exact half-meter and hidden pooled rules',()=>{
 const r=calc({routes:[{diameter:20,mount:'external',meters:'0,501',beams:2,corners90:3,corners45:2},{diameter:20,mount:'external',meters:'0.499'},{diameter:25,mount:'hidden',meters:20},{diameter:32,mount:'hidden',meters:10}]});
 assert.equal(r.laborAMD,0);assert.equal(quantity(r,'Клипса 20'),4);assert.equal(quantity(r,'Угольник 20×20 90°'),11);
 assert.equal(quantity(r,'Угольник 20×20 45°'),2);assert.equal(quantity(r,'Перфолента'),1);
 assert.equal(quantity(r,'Дюбель-гвоздь 6×37'),104);
 assert.equal(quantity(r,'Труба 20'),1);assert.equal(quantity(r,'Труба 32'),10);
});
test('floor fractional metres, collector thresholds and risers, tariff scaling',()=>{
 for(const [tariff,mul] of [['ECONOM',1],['STANDARD',1.25],['PREMIUM',1.5]]){
  const r=calc({tariff,floorMeters:'75.5',risers:2,collectors:[{outlets:1},{outlets:5},{outlets:8}]});
  assert.equal(r.laborAMD,(45300+40000+25000+25000+40000)*mul);
  assert.equal(r.materials.length,6);assert.equal(r.transferAllowed,false);
  assert.equal(r.status,'DRAFT_ONLY');
  for(const x of collectorDraftMaterials())assert.equal(quantity(r,x.name),x.quantity*3);
 }
 assert.equal(collectorDraftMaterials().length,6);
});
test('invalid input fails closed; no unsupported cards, implicit variants or lengths',()=>{
 for(const x of [{tariff:'UNKNOWN'},{devices:[device('FUN')]},{devices:[{cardKey:'BAXI',quantity:1}]},{devices:[device('PS')]},{floorMeters:-1},{floorMeters:'1.2345'},{risers:0.5},{collectors:[{outlets:0}]},{routes:[{diameter:20,mount:'external',meters:0,beams:1}]}])assert.throws(()=>calc(x),/HEATING_V1_/);
});

test('collector standard BOM is fixed per node, not per outlet; BAXI and extra route quantities remain independent',()=>{
 const one=calc({collectors:[{outlets:8}]});
 assert.equal(one.laborAMD,40000);
 assert.deepEqual(one.materials,collectorDraftMaterials());
 const mixed=calc({devices:[device('BAXI')],collectors:[{outlets:5},{outlets:8}],routes:[{diameter:32,mount:'hidden',meters:'3.5',corners90:1}]});
 assert.equal(mixed.laborAMD,95000);
 assert.equal(quantity(mixed,'Труба 25'),4);
 assert.equal(quantity(mixed,'Труба 32'),15.5);
 assert.equal(quantity(mixed,'Угольник 32×32 90°'),23);
 assert.equal(quantity(mixed,'Тройник 32×32×32'),4);
 assert.equal(quantity(mixed,'Американка 32×32 ППР–ВР гайковая'),4);
 assert.equal(quantity(mixed,'Бачок 32'),4);
 assert.equal(quantity(mixed,'Вентиль ППР 32'),4);
});

import {heatingRecipeDefinitions,heatingRecipeKey} from '../public/estimate-heating-draft.mjs';
test('21 independent immutable heating recipe identities, owner override does not mutate another variant',()=>{
 const defs=heatingRecipeDefinitions();
 assert.equal(defs.length,21);assert.equal(new Set(defs.map(x=>x.cardKey)).size,21);
 const key=heatingRecipeKey(device('SEC','ppr','external'));
 const base=defs.find(x=>x.cardKey===key);
 const override={...base,revision:1,recipeMode:'OWNER_OVERRIDE',materials:[{name:'Труба Ø20',unit:'м',quantity:'2.500',materialId:'MAT-2026-0005'}]};
 const r=calc({devices:[device('SEC','ppr','external',{quantity:2}),device('SEC','ppr','hidden')],heatingRecipes:[override]});
 assert.equal(r.materials.find(x=>x.materialId==='MAT-2026-0005').quantity,5);
 assert.equal(quantity(r,'Труба 20'),1.2);
 assert.equal(r.laborAMD,30000);
 assert.equal(r.recipeRevisions.find(x=>x.cardKey===key).revision,1);
 assert.equal(calc({devices:[device('SEC')]}).materials.find(x=>x.name==='Труба 20').quantity,1.2);
 const empty=calc({collectors:[{outlets:8}],heatingRecipes:[{...defs.find(x=>x.cardKey==='HEAT_COLLECTOR'),recipeMode:'OWNER_OVERRIDE',revision:1,materials:[]}]});
 assert.equal(empty.materials.length,0);assert.equal(empty.laborAMD,40000);
 assert.throws(()=>calc({heatingRecipes:[{...override,cardKey:'WC'}]}),/RECIPE_INVALID/);
});

test('shared approved beam conversion; actual pipe length unchanged and new heating sizes use original fixing norms',()=>{
 assert.deepEqual(pprRouteBends({corners90:2,corners45:3,beams:2}),{corners90:10,corners45:3});
 assert.throws(()=>pprRouteBends({beams:1.1}),/COUNT_INVALID/);
 const routes=[{diameter:40,mount:'external',meters:'0.501',beams:1},{diameter:40,mount:'external',meters:'0.499',corners90:1},{diameter:50,mount:'hidden',meters:'30.001',corners45:2}];
 assert.throws(()=>heatingRouteGroups(routes),/OPTION_REQUIRED/);
 const materials=heatingRouteGroups(routes,{extended:true}).flatMap(g=>g.materials);
 const sum=name=>materials.filter(x=>x.name===name).reduce((n,x)=>n+x.quantity,0);
 assert.equal(sum('Труба 40'),1);
 assert.equal(sum('Труба 50'),30.001);
 assert.equal(sum('Угольник 40×40 90°'),5);
 assert.equal(sum('Угольник 50×50 45°'),2);
 assert.equal(sum('Клипса 40'),4);
 assert.equal(sum('Клипса 50'),0);
 assert.equal(sum('Перфолента'),2);
 assert.equal(sum('Дюбель-гвоздь 6×37'),105);
});
