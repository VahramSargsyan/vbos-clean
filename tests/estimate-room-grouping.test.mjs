import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRoomPlan,roomQuoteDetails,roomDetailsMarkup,validateRooms } from '../public/estimate-room-grouping.mjs';
import { calculatePlumbingEstimateBatch,plumbingQuoteRows,plumbingApplyQuotePrices } from '../public/estimate-material-pricing.mjs';
import { combinedQuoteRows,applyCombinedQuotePrices,calculateCombinedHeating,emptyHeatingProjection } from '../public/estimate-heating-view.mjs';
import { magistralAccessories } from '../public/estimate-magistrals.mjs';
const c=(id,name,unit,extra={})=>({material_id:'MAT-2026-'+id,name,base_unit:unit,status:'active',...extra});
const pipe=c('0005','Труба Ø20','м',{water_pipe_reference:true}),elbow=c('0019','Угольник Ø20 90°','шт'),clip=c('0078','Клипса 20','шт'),dowel=c('0081','Дюбель-гвоздь 6×37','шт');
const snapshot={authority:'CLEAN',items:[pipe,elbow,clip,dowel],prices:Object.fromEntries([pipe,elbow,clip,dowel].map(x=>[x.material_id,{unit:x.base_unit,priceAMD:'100'}]))};
const route=(length,system='COLD_WATER')=>({system,materialId:pipe.material_id,length,installPrice:'700',mount:'external',corners90:'1',corners45:'0',beams:'0'});
const opts={tariff:'ECONOM',includeMaterials:true,materialQuotePrices:snapshot.prices,materialSnapshot:snapshot,applyFixedReferencePrices:true};
const fixture=(qty=1)=>({cards:{WASH:{quantity:String(qty)}},config:{WASH:{water:true,sewer:true,install:true,installPrice:'10000'}}});
const zone=(id,input)=>({id,name:id==='shared'?'Общие магистрали':id,input});
const row=(qty)=>({cardKey:'WASH',quantity:qty,water:true,sewer:true,install:true,installPrice:'10000'});
const qtyMap=rows=>{const m=new Map();for(const r of rows){const key=r.name+'|'+r.unit; m.set(key,Math.round(((m.get(key)||0)+Number(r.quantity))*1000)/1000);}return [...m].sort();};
test('two wash fixtures: same aggregate quantities and quote, separate room origins',()=>{
 const grouped=calculateRoomPlan([zone('kitchen',fixture()),zone('bath',fixture())],opts);
 const flat=calculatePlumbingEstimateBatch({...opts,cards:[row(2)]});
 assert.deepEqual(qtyMap(plumbingQuoteRows(grouped.plumbing).materials),qtyMap(plumbingQuoteRows(flat).materials));
 assert.equal(plumbingApplyQuotePrices(grouped.plumbing).totals.knownTotalAMD,plumbingApplyQuotePrices(flat).totals.knownTotalAMD);
 const detail=roomQuoteDetails(grouped);assert.equal(detail.length,2);
 assert.deepEqual(detail.map(x=>x.entries.filter(e=>e.kind==='WORK').length),[3,3]);
 assert.equal(detail[0].totalAMD,detail[1].totalAMD);
 assert.match(roomDetailsMarkup(grouped),/kitchen.*bath/s);
});
test('pooled fixings and pipe rows are counted once even across multiple rooms',()=>{
 const mains=[route('0.2'),route('0.2','HOT_WATER'),route('0.1','HEATING')];
 const grouped=calculateRoomPlan([zone('kitchen',{magistrals:[mains[0]]}),zone('bath',{magistrals:[mains[1]]}),zone('shared',{magistrals:[mains[2]]})],opts);
 const flat=calculatePlumbingEstimateBatch({...opts,cards:[],magistrals:mains});
 const quote=x=>applyCombinedQuotePrices(combinedQuoteRows(emptyHeatingProjection('ECONOM'),x.lines,snapshot));
 assert.deepEqual(qtyMap(quote(grouped.plumbing).materials),qtyMap(quote(flat).materials));
 assert.equal(quote(grouped.plumbing).knownTotalAMD,quote(flat).knownTotalAMD);
 assert.equal(quote(grouped.plumbing).materials.find(x=>x.materialId===clip.material_id).quantity,'2.000');
 const details=roomQuoteDetails(grouped);
 assert.equal(details.find(x=>x.id==='shared').entries.filter(e=>e.materialId===clip.material_id).length,1);
 assert.equal(details.find(x=>x.id==='kitchen').entries.filter(e=>e.materialId===elbow.material_id).length,1);
 assert.equal(details.find(x=>x.id==='bath').entries.filter(e=>e.materialId===elbow.material_id).length,1);
 assert.deepEqual(magistralAccessories(mains,snapshot.items,{provenance:true}).map(({sourceIndex,...r})=>r),magistralAccessories(mains,snapshot.items));
});
test('independent actions and unit prices do not mix, old price keys still apply',()=>{
 const kitchen=fixture(),bath=fixture();bath.config.WASH={water:false,sewer:true,install:true,installPrice:'20000'};
 const plan=calculateRoomPlan([zone('kitchen',kitchen),zone('bath',bath)],opts);
 const details=roomQuoteDetails(plan);
 assert.equal(details[0].entries.filter(x=>x.sourceAction==='WATER').length,1);
 assert.equal(details[1].entries.filter(x=>x.sourceAction==='WATER').length,0);
 const quoted=plumbingQuoteRows(plan.plumbing);const first=quoted.works[0].key;
 assert.notEqual(roomQuoteDetails(plan,{[first]:'7777'})[0].totalAMD,details[0].totalAMD);
 assert.equal(roomQuoteDetails(plan,{[first]:'7777'})[1].totalAMD,details[1].totalAMD);
});
test('room names and source IDs are bounded; absent zones are not invented',()=>{
 assert.throws(()=>validateRooms([zone('kitchen',{}),zone('kitchen',{})]));
 assert.throws(()=>validateRooms([{id:'a',name:'Общие магистрали',input:{}}]));
 assert.throws(()=>calculateRoomPlan([zone('kitchen',{})],opts),/Выбери работы/);
});
test('heating groups reuse canonical rates and material identity; room quote sums match',()=>{
 const routes=Object.fromEntries([20,25,32].flatMap(d=>['external','hidden'].map(m=>[d+'_'+m,{meters:'0',corners90:'0',corners45:'0',beams:'0'}])));
 const config=(n)=>({heatSelection:{counts:{SEC:n},floorMeters:'0',risers:0,collectors:0,routes:false},heatConfig:{devices:Object.fromEntries(Array.from({length:n},(_,i)=>['SEC_'+i,{valves:'ppr',mount:'external'}])),routes,collectors:[]}});
 const r=calculateRoomPlan([zone('kitchen',config(1)),zone('bath',config(1))],opts);
 const x=config(2),flat=calculateCombinedHeating(x.heatSelection,x.heatConfig,'ECONOM',true);
 const q=heat=>applyCombinedQuotePrices(combinedQuoteRows(heat,[],snapshot));
 assert.equal(q(r.heat).knownTotalAMD,q(flat).knownTotalAMD);
 assert.deepEqual(qtyMap(q(r.heat).materials),qtyMap(q(flat).materials));
 assert.equal(roomQuoteDetails(r).length,2);
});

import {combinedRoomInputs,roomSnapshot} from '../public/estimate-room-grouping.mjs';
import {buildCombinedSnapshot,prepareCombinedDraftAppend} from '../public/estimate-combined-projection.mjs';
import {combinedSnapshotDigest,validateCombinedSnapshot} from '../estimate-combined-contract.mjs';
import {normalizeCalculationBatches} from '../estimate-service-links.mjs';
import {randomUUID,webcrypto} from 'node:crypto';
test('room allocation immutable snapshot uses existing combined writer; totals and contributions verified',async()=>{
 const plan=calculateRoomPlan([zone('kitchen',{magistrals:[route('0.3')]}),zone('bath',{magistrals:[route('0.1')]}),zone('shared',{magistrals:[route('0.1','HOT_WATER')]})],opts);
 const input={...combinedRoomInputs(plan,{tariff:'ECONOM',includeMaterials:true,useFixedPrices:true}),heat:plan.heat,plumbing:plan.plumbing,materialSnapshot:snapshot,tariff:'ECONOM',includeMaterials:true,roomGrouping:roomSnapshot(plan,randomUUID())};
 const {snapshot:result}=buildCombinedSnapshot(input);
 assert.equal(validateCombinedSnapshot(result,combinedSnapshotDigest(result)),result);
 const saved=await prepareCombinedDraftAppend(input,[],webcrypto);
 const E=class extends Error{constructor(status,message){super(message);this.status=status;}};
 const normalize=batches=>normalizeCalculationBatches(batches,{uuid:x=>x,AppError:E});
 assert.deepEqual(normalize([saved.batch])[0],JSON.parse(JSON.stringify(saved.batch)));
 const corrupt=structuredClone(result);corrupt.roomGrouping.details[0].entries[0].quantity='99';
 assert.throws(()=>validateCombinedSnapshot(corrupt,combinedSnapshotDigest(corrupt)),/ROOM_QUANTITY/);
});
test('pure plumbing per-room snapshot metadata is accepted by existing BATCH normalizer',()=>{
 const plan=calculateRoomPlan([zone('kitchen',fixture()),zone('bath',fixture())],opts);
 const groupId=randomUUID(),details=roomQuoteDetails(plan);
 const batches=plan.rooms.map(r=>({id:randomUUID(),mode:'BATCH',sourcePackageSha256:plan.plumbing.sourcePackageSha256,inputSnapshot:{tariff:'ECONOM',...r.input,includeMaterials:true,useFixedPrices:true,roomAllocation:{version:1,groupId,roomId:r.id,name:r.name,entries:details.find(x=>x.id===r.id).entries}}}));
 const E=class extends Error{constructor(status,message){super(message);this.status=status;}};
 const normalized=normalizeCalculationBatches(batches,{uuid:x=>x,AppError:E});
 assert.deepEqual(normalized.map(x=>x.inputSnapshot.roomAllocation.roomId),['kitchen','bath']);
});

import {normalizeTemplate,instantiateTemplate,templateMagistrals} from '../public/estimate-template-contract.mjs';
test('room template preserves heterogeneous actions, independent room counts and strips quote prices',()=>{
 const first=fixture(),second=fixture(2);second.config.WASH.water=false;first.magistrals=[route('1')];
 const raw={tariff:'ECONOM',includeMaterials:true,useFixedPrices:true,roomPlan:{version:1,rooms:[zone('kitchen',first),zone('bath',second)]}};
 const saved=normalizeTemplate(raw);
 assert.equal(saved.version,1);assert.deepEqual(saved.cards,{});assert.deepEqual(saved.config,{});
 assert.deepEqual(normalizeTemplate(saved),saved);
 assert.equal(saved.roomPlan.rooms[1].configuration.config.WASH.water,false);
 assert.equal(saved.roomPlan.rooms[0].configuration.config.WASH.installPrice,undefined);
 assert.equal(templateMagistrals(saved)[0].installPrice,undefined);
 const opened=instantiateTemplate(saved);
 assert.deepEqual(opened.roomPlan.rooms.slice(0,2).map(r=>r.input.cards.WASH.quantity),['1','2']);
 assert.equal(opened.roomPlan.rooms[1].input.config.WASH.water,false);
 assert.equal(opened.roomPlan.rooms[0].input.magistrals[0].installPrice,'0');
});

import {allocateWizardRooms,restoreRoomAssignments,roomAssignmentSelect,DEFAULT_ROOMS} from '../public/estimate-room-grouping.mjs';
test('stage 2 assigns identical fixtures independently, keeps global quantity and changes no formula',()=>{
 const w={...fixture(3),roomAssignments:{'fixture:WASH:0':'room-kitchen','fixture:WASH:1':'room-bath','fixture:WASH:2':'room-bath'},roomDirectory:DEFAULT_ROOMS};
 const rooms=allocateWizardRooms(w);
 assert.deepEqual(rooms.map(r=>[r.name,r.input.cards.WASH.quantity]),[['Кухня','1'],['Ванная','2']]);
 const plan=calculateRoomPlan(rooms,opts),flat=calculatePlumbingEstimateBatch({...opts,cards:[row(3)]});
 assert.equal(plumbingApplyQuotePrices(plan.plumbing).totals.knownTotalAMD,plumbingApplyQuotePrices(flat).totals.knownTotalAMD);
 assert.deepEqual(qtyMap(plumbingQuoteRows(plan.plumbing).materials),qtyMap(plumbingQuoteRows(flat).materials));
 const restored=restoreRoomAssignments(rooms);
 assert.deepEqual(restored.cards,w.cards);assert.deepEqual(restored.roomAssignments,w.roomAssignments);
 assert.match(roomAssignmentSelect(restored,'fixture:WASH:1'),/value="room-bath" selected/);
 assert.equal(allocateWizardRooms({...w,roomAssignments:{}}),null);
});
test('partial assignment remains explicitly undistributed; each route remains exact after reopen',()=>{
 const w={...fixture(2),magistrals:[route('0.3'),route('0.2','HOT_WATER')],roomAssignments:{'fixture:WASH:0':'room-kitchen','mains:0':'room-bath','mains:1':'shared'}};
 const rooms=allocateWizardRooms(w);
 assert.deepEqual(rooms.map(r=>r.id),['room-kitchen','unassigned','room-bath','shared']);
 const restored=restoreRoomAssignments(rooms);assert.deepEqual(restored.magistrals,w.magistrals);
 assert.equal(restored.roomAssignments['fixture:WASH:1'],'');assert.equal(restored.roomAssignments['mains:1'],'shared');
 const plan=calculateRoomPlan(rooms,opts);assert.equal(plan.magistrals.length,2);
});
test('old room-specific action choices are never silently flattened; new templates reopen assignment',()=>{
 const a=fixture(),b=fixture();b.config.WASH.water=false;
 assert.equal(restoreRoomAssignments([zone('kitchen',a),zone('bath',b)]),null);
 const w={...fixture(2),roomAssignments:{'fixture:WASH:0':'room-kitchen','fixture:WASH:1':'room-bath'}};
 const rooms=allocateWizardRooms(w);
 const config=normalizeTemplate({tariff:'ECONOM',includeMaterials:true,useFixedPrices:true,roomPlan:{version:1,rooms}});
 const opened=instantiateTemplate(config);
 const restored=restoreRoomAssignments(opened.roomPlan.rooms);
 assert.equal(restored.cards.WASH.quantity,'2');assert.equal(restored.roomAssignments['fixture:WASH:1'],'room-bath');
});
test('step 2 heating device and shared collector assignments restore their original configurations',()=>{
 const routes=Object.fromEntries([20,25,32].flatMap(d=>['external','hidden'].map(m=>[d+'_'+m,{meters:'0',corners90:'0',corners45:'0',beams:'0'}])));
 const w={cards:{},config:{},heatSelection:{counts:{SEC:2,BAXI:0,SECL:0,PS:0},floorMeters:'0',risers:0,collectors:1,routes:false},heatConfig:{devices:{SEC_0:{valves:'ppr',mount:'external'},SEC_1:{valves:'metal',mount:'hidden'}},routes,collectors:['5']},roomAssignments:{'heat:SEC_0':'room-kitchen','heat:SEC_1':'room-bedroom','collector:0':'shared'}};
 const rooms=allocateWizardRooms(w),restored=restoreRoomAssignments(rooms);
 assert.deepEqual(restored.heatSelection,w.heatSelection);
 assert.deepEqual(restored.heatConfig,w.heatConfig);
 assert.deepEqual(restored.roomAssignments,w.roomAssignments);
});
