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
 const edited=prepareCombinedEstimateCandidate({...input,quotePrices:{[pipe.quoteKey]:'600'},existingLineCount:50});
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
