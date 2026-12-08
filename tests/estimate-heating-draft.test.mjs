import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateHeatingDraft,collectorDraftMaterials} from '../public/estimate-heating-draft.mjs';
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
  assert.equal(r.materials.length,0);assert.equal(r.transferAllowed,false);
  assert.equal(r.status,'DRAFT_ONLY');assert.ok(r.unresolved.includes('COLLECTOR_D32_RECIPE_OWNERSHIP_AND_COMBINED_SYSTEM'));
 }
 assert.equal(collectorDraftMaterials().length,6);
});
test('invalid input fails closed; no unsupported cards, implicit variants or lengths',()=>{
 for(const x of [{tariff:'UNKNOWN'},{devices:[device('FUN')]},{devices:[{cardKey:'BAXI',quantity:1}]},{devices:[device('PS')]},{floorMeters:-1},{floorMeters:'1.2345'},{risers:0.5},{collectors:[{outlets:0}]},{routes:[{diameter:20,mount:'external',meters:0,beams:1}]}])assert.throws(()=>calc(x),/HEATING_V1_/);
});
