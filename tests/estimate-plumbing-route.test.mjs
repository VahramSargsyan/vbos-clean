import test from 'node:test';
import assert from 'node:assert/strict';
import {sewerPurchase,routeSewerSections,magistralMaterialLength,routeFixtures,reconcileRoute,moveRoute,routeLengths,routeTransferTarget,magistralGroups,normalizeMagistrals,plumbingRouteMarkup} from '../public/estimate-magistrals.mjs';
import {listPlumbingItems} from '../public/estimate-plumbing.mjs';
const cards={WC:{quantity:'1'},WASH:{quantity:'2'}};
const fixtures=routeFixtures(cards,listPlumbingItems());
const route=()=>reconcileRoute(fixtures);
const set=(edge,len,systems,overrides={})=>{edge.length=len;for(const s of systems){edge.systems[s].on=true;edge.systems[s].length=overrides[s]??'';}};
test('each selected instance has distinct identity, not just one card per type',()=>{assert.equal(fixtures.length,3);assert.equal(new Set(fixtures.map(x=>x.id)).size,3);assert.match(fixtures[1].name,/№1/);assert.match(fixtures[2].name,/№2/);assert.equal(routeFixtures({WC:{quantity:'101'}},listPlumbingItems()).length,0);});
test('one measured route, independent absolute lengths, zero and comma support, no heating',()=>{const r=route();set(r.edges[0],'2',['COLD_WATER','HOT_WATER','SEWER']);set(r.edges[1],'1,5',['COLD_WATER','HOT_WATER','SEWER'],{HOT_WATER:'2',SEWER:'1.25'});set(r.edges[2],'2',['COLD_WATER','HOT_WATER'],{HOT_WATER:'0'});assert.deepEqual(routeLengths(r),{COLD_WATER:'5.5',HOT_WATER:'4',SEWER:'3.25'});});
test('new ordering preserves exact unchanged edges and clears repositioned distances',()=>{const r=route();r.edges.forEach(e=>set(e,'2',['SEWER']));const moved=moveRoute(fixtures,r,r.order[2],-1);assert.deepEqual(moved.order,[r.order[0],r.order[2],r.order[1]]);assert.equal(moved.edges[0].length,'2');assert.equal(moved.edges[1].length,'');assert.equal(moved.edges[2].length,'');assert.equal(routeLengths(moved).SEWER,'2');});
test('rejects unassigned nonempty, invalid or excessive distances',()=>{let r=route();r.edges[0].length='2';assert.throws(()=>routeLengths(r),/систему/);set(r.edges[0],'-2',['SEWER']);assert.throws(()=>routeLengths(r),/длину/);set(r.edges[0],'10000',['SEWER']);set(r.edges[1],'1',['SEWER']);assert.throws(()=>routeLengths(r),/превышает/);});
test('open existing canonical editor without duplicate and reject ambiguous same-system rows',()=>{const rows=[{system:'HEATING',length:'2'},{system:'SEWER',length:'5'}];assert.deepEqual(routeTransferTarget(rows,'SEWER','3.25'),{edit:1,system:'SEWER',length:'3.25'});assert.deepEqual(routeTransferTarget(rows,'COLD_WATER','2'),{edit:null,system:'COLD_WATER',length:'2'});assert.throws(()=>routeTransferTarget([...rows,rows[1]],'SEWER','3'),/несколько/);assert.throws(()=>routeTransferTarget(rows,'HEATING','2'));assert.throws(()=>routeTransferTarget(rows,'SEWER','0'));});
test('derived canonical row calculation matches identical manual row, no format change',()=>{const r=route();set(r.edges[0],'2.25',['SEWER']);const x=routeTransferTarget([],'SEWER',routeLengths(r).SEWER);const item={material_id:'MAT-2099-0001',name:'Труба Ø110',base_unit:'м',status:'active',system_code:'SEWER',product_type:'PIPE'};const row={system:x.system,materialId:item.material_id,length:x.length,mount:'external',corners90:'0',corners45:'0',beams:'0',installPrice:'1000'};const snap={authority:'CLEAN',items:[item],prices:{}};assert.deepEqual(magistralGroups([row],snap,true),magistralGroups([{...row,length:'2.250'}],snap,true));assert.equal(normalizeMagistrals([row])[0].length,'2.25');});
test('route UI optional, no plumbing cards means no route panel or heating controls',()=>{assert.equal(plumbingRouteMarkup({cards:{}},listPlumbingItems()),'');const html=plumbingRouteMarkup({cards},listPlumbingItems());assert.match(html,/Стояк \/ начало/);assert.match(html,/Общая длина/);assert.doesNotMatch(html,/data-route-system="HEATING"/);});

test('sewer stock rule uses exact threshold lengths, complete 2m segments plus remainder',()=>{
 for(const [actual,buy] of [['0.001','0.3'],['0.3','0.3'],['0.301','0.5'],['0.5','0.5'],['0.501','1'],['1','1'],['1.001','2'],['2','2'],['2.001','2.3'],['2.4','2.5'],['4','4'],['4.001','4.3']])assert.equal(sewerPurchase([actual]).purchaseMeters,buy,actual);
 assert.deepEqual(sewerPurchase(['2.4','0.22','0.42','0.75','1.2']),{actualMeters:'4.99',purchaseMeters:'6.3',pieces:[{meters:0.3,count:1},{meters:0.5,count:2},{meters:1,count:1},{meters:2,count:2}]});
 assert.equal(sewerPurchase(['0.2','0.2']).purchaseMeters,'0.6');assert.equal(sewerPurchase(['0.4']).purchaseMeters,'0.5');
 assert.throws(()=>sewerPurchase(['0']));assert.throws(()=>sewerPurchase(['-0.2']));assert.throws(()=>sewerPurchase([]));assert.throws(()=>sewerPurchase(['10000','0.001']));
});
test('route net lengths remain work quantities, stock pieces are based on each selected section with corrections',()=>{
 const r=route();set(r.edges[0],'0.42',['SEWER','COLD_WATER'],{SEWER:'0.3'});set(r.edges[1],'2.4',['SEWER','COLD_WATER']);set(r.edges[2],'0',['SEWER']);
 const target=routeTransferTarget([],'SEWER',routeLengths(r).SEWER,r);assert.deepEqual(target.sewerSections,['0.3','2.4']);assert.equal(target.length,'2.7');assert.equal(routeSewerSections(r).length,2);
 const item={material_id:'MAT-2099-0001',name:'Труба канализационная Ø110',base_unit:'м',status:'active',system_code:'SEWER',product_type:'PIPE'};
 const row={system:'SEWER',materialId:item.material_id,length:target.length,sewerSections:target.sewerSections,mount:'external',corners90:'0',corners45:'0',beams:'0',installPrice:'1000'};
 const snap={authority:'CLEAN',items:[item],prices:{[item.material_id]:{unit:'м',priceAMD:'100'}}};
 const lines=magistralGroups([row],snap,true)[0].lines;
 assert.equal(lines[0].quantity,'2.700');assert.equal(lines[1].quantity,'2.800');assert.equal(lines[1].unitPriceAMD,'100');assert.equal(magistralMaterialLength(normalizeMagistrals([row])[0]),'2.8');
 const json=JSON.parse(JSON.stringify(normalizeMagistrals([row])));assert.deepEqual(json[0].sewerSections,['0.3','2.4']);assert.deepEqual(normalizeMagistrals(json,{template:true})[0].sewerSections,['0.3','2.4']);
 const {sewerSections,...old}=row;assert.equal(magistralGroups([old],snap,true)[0].lines[1].quantity,'2.700');assert.throws(()=>normalizeMagistrals([{...row,length:'2.8'}]),/не совпадает/);assert.throws(()=>normalizeMagistrals([{...row,system:'COLD_WATER'}]),/только для канализации/);
 assert.equal(routeTransferTarget([],'COLD_WATER',routeLengths(r).COLD_WATER,r).sewerSections,undefined);
});
