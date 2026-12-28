import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCombinedEstimateCandidate,inspectCombinedEstimateCandidate} from '../estimate-combined-contract.mjs';
const services=[
 {service_id:'SRV-2026-0009',service_name:'Установка газового котла',action_code:'INSTALL',default_unit:'item',status:'active'},
 {service_id:'SRV-2026-0063',service_name:'Монтаж радиатора отопления',action_code:'MOUNT',default_unit:'item',status:'active'},
 {service_id:'SRV-2026-0081',service_name:'Установка полотенцесушителя',action_code:'INSTALL',default_unit:'item',status:'active'},
 {service_id:'SRV-2026-0084',service_name:'Монтаж коллектора отопления',action_code:'MOUNT',default_unit:'item',status:'active'},
 {service_id:'SRV-2026-0083',service_name:'Монтаж тёплого пола',action_code:'MOUNT',default_unit:'square_meter',status:'active'}
];
function fixture(counts={SEC:5,SECL:1,PS:1},floorMeters='0',risers=0){
 const selection={counts,floorMeters,risers,collectors:0,routes:false},devices={},routes={};
 for(const [code,n] of Object.entries(counts))for(let i=0;i<n;i++)devices[code+'_'+i]={valves:'ppr',mount:'external',position:'last'};
 for(const d of [20,25,32])for(const m of ['external','hidden'])routes[d+'_'+m]={meters:'0',corners90:'0',corners45:'0',beams:'0'};
 return {tariff:'ECONOM',heatingSelection:selection,heatingConfig:{devices,routes,collectors:[]},includeMaterials:false,services};
}
test('owner example: six radiators and a towel rail, exact service candidates and immutable detached snapshot',()=>{
 const input=fixture(),p=prepareCombinedEstimateCandidate(input);
 assert.equal(p.snapshot.totals.totalAMD,'70000.000');
 assert.equal(p.snapshot.rows.length,3);
 assert.equal(p.snapshot.rows.filter(x=>x.serviceId==='SRV-2026-0063').length,2);
 assert.equal(p.snapshot.rows.find(x=>x.cardKey==='PS').serviceId,'SRV-2026-0081');
 assert.equal(p.blockers.length,0);assert.equal(p.transferAllowed,false);
 const reloaded=JSON.parse(JSON.stringify(p));
 assert.equal(inspectCombinedEstimateCandidate(reloaded).status,'SNAPSHOT_CHECKED');
 assert.equal(prepareCombinedEstimateCandidate(input).digest,p.digest);
 reloaded.snapshot.rows[0].unitPriceAMD='1';
 assert.throws(()=>inspectCombinedEstimateCandidate(reloaded),/SNAPSHOT_DIGEST/);
});
test('floor metre cannot reuse historical square metre service; riser requires explicit identity',()=>{
 const input=fixture({},'75.5',1),p=prepareCombinedEstimateCandidate(input);
 assert.equal(p.snapshot.totals.laborAMD,'65300.000');
 assert.ok(p.blockers.includes('HEATING_SERVICE_REQUIRED'));
 assert.ok(p.snapshot.rows.every(x=>x.serviceId===null));
 assert.throws(()=>prepareCombinedEstimateCandidate({...input,newServiceBindings:{UNDERFLOOR:'SRV-2026-0083'}}),/SERVICE_ID/);
 const wrong={service_id:'SRV-2099-9999',service_name:'Монтаж тёплого пола (пог. м)',action_code:'MOUNT',default_unit:'square_meter',status:'active'};
 const candidate=prepareCombinedEstimateCandidate({...input,services:[...services,wrong],newServiceBindings:{UNDERFLOOR:wrong.service_id}});
 assert.equal(candidate.snapshot.rows.find(x=>x.cardKey==='UNDERFLOOR').linkStatus,'SERVICE_MISMATCH');
});
test('mixed rows, material identity and price override, old price snapshot survives new inputs',()=>{
 const input={...fixture({SEC:1}),includeMaterials:true,materialSnapshot:{items:[{material_id:'MAT-2026-0005',name:'Труба Ø20',base_unit:'м',status:'active'}],prices:{'MAT-2026-0005':{unit:'м',priceAMD:'500'}}},
 plumbingInput:{tariff:'ECONOM',cards:[{cardKey:'WC',quantity:1,water:false,sewer:false,install:true,installPrice:'10000'}],includeMaterials:true}};
 const first=prepareCombinedEstimateCandidate(input);
 assert.ok(first.snapshot.rows.some(x=>x.domain==='plumbing'));
 const pipe=first.snapshot.rows.find(x=>x.materialId==='MAT-2026-0005');
 assert.ok(pipe);assert.ok(Number(pipe.heatingQuantity)>0);
 assert.ok(first.blockers.includes('MATERIAL_ID_REQUIRED'));
 const edited=prepareCombinedEstimateCandidate({...input,quotePrices:{[pipe.quoteKey]:'600'},existingLineCount:500});
 assert.equal(edited.snapshot.rows.find(x=>x.materialId===pipe.materialId).unitPriceAMD,'600');
 assert.ok(edited.blockers.includes('ESTIMATE_LINE_LIMIT'));
 assert.equal(first.snapshot.rows.find(x=>x.materialId===pipe.materialId).unitPriceAMD,'500');
 assert.equal(inspectCombinedEstimateCandidate(JSON.parse(JSON.stringify(first))).totals.totalAMD,first.snapshot.totals.totalAMD);
 assert.notEqual(edited.digest,first.digest);
});
test('archive and mismatched unit never produce a validated heating link',()=>{
 const input=fixture({SEC:1});
 for(const change of [{status:'archived'},{default_unit:'meter'},{action_code:'INSTALL'}]){
  const p=prepareCombinedEstimateCandidate({...input,services:services.map(x=>x.service_id==='SRV-2026-0063'?{...x,...change}:x)});
  assert.equal(p.snapshot.rows[0].serviceId,null);assert.ok(p.blockers.includes('HEATING_SERVICE_REQUIRED'));
 }
});

import {webcrypto} from 'node:crypto';
import {calculateCombinedHeating} from '../public/estimate-heating-view.mjs';
import {calculatePlumbingEstimateBatch} from '../public/estimate-material-pricing.mjs';
import {prepareCombinedDraftAppend,readCombinedServices} from '../public/estimate-combined-projection.mjs';
import {combinedSnapshotDigest,validateCombinedSnapshot} from '../estimate-combined-contract.mjs';
test('browser transfer shares exact server snapshot digest and preserves displayed quote',async()=>{
 const input=fixture(),heat=calculateCombinedHeating(input.heatingSelection,input.heatingConfig,input.tariff,false);
 const plumbingInput={tariff:'ECONOM',cards:[{cardKey:'WC',quantity:1,water:false,sewer:false,install:true,installPrice:'10000'}],includeMaterials:false};
 const plumbing=calculatePlumbingEstimateBatch(plumbingInput);
 const combined={...input,heat,plumbing,plumbingInput,quotePrices:{'P:0':'12000'}};
 const out=await prepareCombinedDraftAppend(combined,[],webcrypto);
 const expected=prepareCombinedEstimateCandidate({...input,plumbingInput,quotePrices:combined.quotePrices});
 assert.equal(out.batch.snapshotSha256,expected.digest);
 assert.equal(out.batch.snapshotSha256,combinedSnapshotDigest(out.batch.inputSnapshot));
 assert.equal(out.batch.inputSnapshot.totals.totalAMD,'82000.000');
 assert.equal(out.lines.length,4);
 assert.equal(out.lines.filter(l=>l.serviceId==='SRV-2026-0063').length,2);
 assert.equal(out.lines[0].calculation.quoteKey,'P:0');
 validateCombinedSnapshot(out.batch.inputSnapshot,out.batch.snapshotSha256);
 assert.equal(plumbing.lines[0].unitPriceAMD,'10000');
 await assert.rejects(()=>prepareCombinedDraftAppend({...combined,services:[]},[],webcrypto),/HEATING_SERVICE_REQUIRED/);
 await assert.rejects(()=>prepareCombinedDraftAppend({...combined,existingLineCount:500},[],webcrypto),/ESTIMATE_LINE_LIMIT/);
});
test('service reads require CLEAN authority and bounded nonrepeating pages',async()=>{
 const row={serviceId:'SRV-2026-0063',serviceName:'Монтаж радиатора отопления',defaultUnit:'item',actionCode:'MOUNT',status:'active'};
 const result=await readCombinedServices(async()=>({authority:'CLEAN',writeEnabled:true,items:[row],hasMore:false,nextCursor:null}));
 assert.equal(result[0].service_id,row.serviceId);
 await assert.rejects(()=>readCombinedServices(async()=>({authority:'LEGACY',writeEnabled:false,items:[row],hasMore:false,nextCursor:null})),/SERVICE_AUTHORITY/);
 await assert.rejects(()=>readCombinedServices(async()=>({authority:'CLEAN',writeEnabled:true,items:[row],hasMore:true,nextCursor:'same'})),/SERVICE_PAGE/);
});

import {resolveNewHeatingServiceBindings} from '../public/estimate-combined-projection.mjs';
import {verifyCombinedNewLineTx} from '../estimate-combined-contract.mjs';
test('new floor and riser services bind only after exact unique catalog creation, never historical m2',async()=>{
 const input=fixture({},'75.5',1);
 const floor={service_id:'SRV-2099-9001',service_name:'Монтаж тёплого пола (пог. м)',category:'Сантехника',action_code:'MOUNT',default_unit:'meter',status:'active'};
 const riser={service_id:'SRV-2099-9002',service_name:'Монтаж стояка отопления (пара труб на этаж)',category:'Сантехника',action_code:'MOUNT',default_unit:'item',status:'active'};
 const all=[...services,floor,riser];
 assert.deepEqual(resolveNewHeatingServiceBindings(services),{});
 const newServiceBindings=resolveNewHeatingServiceBindings(all);
 assert.deepEqual(newServiceBindings,{UNDERFLOOR:floor.service_id,RISER:riser.service_id});
 const moved=[...services,{...floor,category:'Отопление'},{...riser,category:'Отопление'}];
 assert.deepEqual(resolveNewHeatingServiceBindings(moved),newServiceBindings);
 assert.equal(resolveNewHeatingServiceBindings([...moved,floor]).UNDERFLOOR,undefined,'duplicate exact name across old/new categories stays ambiguous');
 for(const change of [{default_unit:'square_meter'},{status:'archived'},{category:'Другая'},{action_code:'INSTALL'},{service_id:'SRV-2026-0083'}]){
  assert.equal(resolveNewHeatingServiceBindings([...services,{...floor,...change},riser]).UNDERFLOOR,undefined);
 }
 assert.equal(resolveNewHeatingServiceBindings([...all,{...floor,service_id:'SRV-2099-9003'}]).UNDERFLOOR,undefined);
 const heat=calculateCombinedHeating(input.heatingSelection,input.heatingConfig,input.tariff,false);
 const out=await prepareCombinedDraftAppend({...input,heat,services:all,newServiceBindings},[],webcrypto);
 assert.equal(out.batch.inputSnapshot.totals.totalAMD,'65300.000');
 assert.deepEqual(out.lines.map(x=>x.serviceId),[floor.service_id,riser.service_id]);
 validateCombinedSnapshot(out.batch.inputSnapshot,out.batch.snapshotSha256);
 class E extends Error{constructor(status,message){super(message);this.status=status;}}
 const row=out.batch.inputSnapshot.rows[0],line=out.lines[0];
 let matches=[{service_id:floor.service_id}],activeFloor=floor;
 const db={query:async (sql,args)=>{if(sql.includes('WHERE service_id=$1'))return {rows:[activeFloor]};assert.deepEqual(args[0],['Сантехника','Отопление']);return {rows:matches};}};
 assert.equal((await verifyCombinedNewLineTx(db,row,line,E,async()=>'CLEAN')).serviceId,floor.service_id);
 activeFloor={...floor,category:'Отопление'};assert.equal((await verifyCombinedNewLineTx(db,row,line,E,async()=>'CLEAN')).serviceSnapshot.category,'Отопление');
 matches.push({service_id:'SRV-2099-9003'});
 await assert.rejects(()=>verifyCombinedNewLineTx(db,row,line,E,async()=>'CLEAN'),e=>e.status===409);
});

import {readFileSync} from 'node:fs';
import {servicePayload} from '../services-catalog.mjs';
import {packageDigest} from '../bulk-import-contract.mjs';
test('candidate catalog packets are create-only, distinct, with exact expected units',()=>{
 class E extends Error{constructor(status,message){super(message);this.status=status;}}
 const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
 const s=read('docs/product/heating-v1/services-create-candidate.json'),m=read('docs/product/heating-v1/materials-create-candidate.json');
 assert.match(packageDigest(s,E),/^[a-f0-9]{64}$/);
 assert.match(packageDigest(m,E,'materials.create'),/^[a-f0-9]{64}$/);
 assert.equal(s.rows.length,2);assert.equal(m.rows.length,22);
 for(const x of s.rows){const r=servicePayload(x,E);assert.equal(r.serviceId,'');assert.equal(r.revision,null);}
 assert.deepEqual(s.rows.map(x=>x.defaultUnit),['meter','item']);
 assert.equal(new Set(m.rows.map(x=>JSON.stringify([x.name,x.baseUnit]))).size,22);
 assert.ok(m.rows.every(x=>x.evidenceRef&&!Object.hasOwn(x,'materialId')));
});

test('collector quote includes all six confirmed starting materials and resolves exact catalog IDs only',async()=>{
 const input=fixture({});
 input.heatingSelection.collectors=2;input.heatingConfig.collectors=['5','8'];input.includeMaterials=true;
 const heat=calculateCombinedHeating(input.heatingSelection,input.heatingConfig,'ECONOM',true);
 assert.equal(heat.laborAMD,65000);
 assert.equal(heat.materials.length,6);
 const svc={service_id:'SRV-2026-0084',service_name:'Монтаж коллектора отопления',action_code:'MOUNT',default_unit:'item',status:'active'};
 // Synthetic IDs and prices exclusively for the isolated test.
 const items=heat.materials.map((m,i)=>({material_id:'MAT-2099-900'+i,name:m.name,base_unit:m.unit,status:'active'}));
 const prices=Object.fromEntries(items.map(m=>[m.material_id,{unit:m.base_unit,priceAMD:'100'}]));
 const quote=await prepareCombinedDraftAppend({...input,heat,services:[svc],materialSnapshot:{items,prices}},[],webcrypto);
 const materials=quote.batch.inputSnapshot.rows.filter(r=>r.kind==='MATERIAL');
 assert.equal(materials.length,6);
 assert.equal(materials.find(r=>r.description==='Труба 32').quantity,'12.000');
 assert.equal(materials.find(r=>r.description==='Угольник 32×32 90°').quantity,'22.000');
 assert.equal(quote.batch.inputSnapshot.totals.materialsAMD,'5000.000');
 validateCombinedSnapshot(quote.batch.inputSnapshot,quote.batch.snapshotSha256);
 await assert.rejects(()=>prepareCombinedDraftAppend({...input,heat,services:[svc],materialSnapshot:{items:items.slice(1),prices}},[],webcrypto),/MATERIAL_ID_REQUIRED/);
});

import {prepareCatalogMaterialAppend,estimateCatalogMaterialId} from '../public/estimate-combined-projection.mjs';
test('catalog addition has independent origin, blank price, exact canonical ID and no fake heating quantities',async()=>{
 const materialId='MAT-2099-9021',snapshot={authority:'CLEAN',items:[{material_id:materialId,name:'Синтетический фитинг',base_unit:'шт',status:'active'}]};
 const args={materialId,quantity:'2,125',snapshot};
 const {batch,lines}=await prepareCatalogMaterialAppend(args,webcrypto);
 const row=batch.inputSnapshot.rows[0];
 assert.equal(batch.inputSnapshot.origin,'CATALOG_ADDITION');
 assert.equal(batch.inputSnapshot.tariff,null);assert.equal(row.catalogQuantity,'2.125');
 assert.equal(row.heatingQuantity,'0.000');assert.equal(row.plumbingQuantity,'0.000');
 assert.equal(lines[0].unitPriceAMD,null);assert.equal(estimateCatalogMaterialId(lines[0],[batch]),materialId);
 assert.equal(batch.snapshotSha256,combinedSnapshotDigest(batch.inputSnapshot));
 validateCombinedSnapshot(batch.inputSnapshot,batch.snapshotSha256);
 await assert.rejects(()=>prepareCatalogMaterialAppend({...args,existingLines:lines,usedBatches:[batch]},webcrypto),/MATERIAL_ALREADY_PRESENT/);
 await assert.rejects(()=>prepareCatalogMaterialAppend({...args,snapshot:{...snapshot,authority:'BLOCKED'}},webcrypto),/CATALOG_AUTHORITY/);
 await assert.rejects(()=>prepareCatalogMaterialAppend({...args,snapshot:{...snapshot,items:[]}},webcrypto),/MATERIAL_ID_REQUIRED/);
 await assert.rejects(()=>prepareCatalogMaterialAppend({...args,quantity:'0'},webcrypto),/QUANTITY_LIMIT/);
 const forged=structuredClone(batch.inputSnapshot);forged.rows[0].heatingQuantity='2.125';forged.rows[0].catalogQuantity='0.000';
 assert.throws(()=>validateCombinedSnapshot(forged,combinedSnapshotDigest(forged)),/CATALOG_ADDITION/);
});
