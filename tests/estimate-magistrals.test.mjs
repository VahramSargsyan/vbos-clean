import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMagistrals,magistralOptions,unavailableMagistrals,magistralGroups,magistralDisplayOptions,magistralsMarkup,refreshMagistralOptions} from '../public/estimate-magistrals.mjs';
import {calculatePlumbingEstimateBatch} from '../public/estimate-material-pricing.mjs';
import {emptyHeatingProjection,combinedQuoteRows,applyCombinedQuotePrices,combinedQuoteEditorMarkup} from '../public/estimate-heating-view.mjs';
import {prepareCombinedDraftAppend,buildCombinedSnapshot} from '../public/estimate-combined-projection.mjs';
import {combinedSnapshotDigest,validateCombinedSnapshot} from '../estimate-combined-contract.mjs';
import {normalizeTemplate,instantiateTemplate} from '../public/estimate-template-contract.mjs';
const tube=(i,name,system,extra={})=>({material_id:'MAT-2099-'+i,name,base_unit:'м',status:'active',system_code:system,product_type:'PIPE',...extra});
const water=tube('0001','Труба Ø20','WATER');
const sewer=tube('0002','Труба Ø110','SEWER');
const cold=tube('0003','Труба Ø42','COLD_WATER');
const dead=tube('0004','Труба Ø25','WATER',{status:'archived'});
const fitting=tube('0005','Муфта Ø20','WATER',{product_type:'COUPLING',base_unit:'шт'});
const unknown=tube('0006','Труба Ø32',null);
const snapshot={authority:'CLEAN',items:[water,sewer,cold,dead,fitting,unknown],prices:{[water.material_id]:{unit:'м',priceAMD:'500'}}};
const m=(system,materialId,length,installPrice='0')=>({system,materialId,length,installPrice});
const mains=[m('COLD_WATER',water.material_id,'2.500','1200'),m('HOT_WATER',water.material_id,'1.25'),m('SEWER',sewer.material_id,'3','100')];
test('dynamic system-specific active metre pipes including future diameter; no guessing',()=>{
 assert.deepEqual(magistralOptions(snapshot.items,'SEWER'),[sewer]);
 assert.deepEqual(magistralOptions(snapshot.items,'COLD_WATER'),[water,cold]);
 assert.deepEqual(magistralOptions(snapshot.items,'HOT_WATER'),[water]);
 assert.equal(magistralOptions([...snapshot.items,tube('0007','Труба Ø200','SEWER')],'SEWER').length,2);
 assert.equal(magistralOptions([tube('0008','Труба Ø20',null,{water_pipe_reference:true})],'HOT_WATER').length,1);
 assert.equal(unavailableMagistrals([m('COLD_WATER',dead.material_id,'1')],snapshot.items).length,1);
});
test('validate numeric bounds, identities, permissions; no missing-price substitution',()=>{
 assert.throws(()=>normalizeMagistrals([m('SEWER','fake','1')]));
 assert.throws(()=>normalizeMagistrals([m('SEWER',sewer.material_id,'0')]));
 assert.throws(()=>normalizeMagistrals([m('SEWER',sewer.material_id,'1','-1')]));
 assert.throws(()=>magistralGroups([m('SEWER',water.material_id,'1')],snapshot,true));
 assert.throws(()=>magistralGroups(mains,{...snapshot,authority:'LEGACY'},true));
 assert.equal(magistralGroups(mains,snapshot,true)[2].lines[1].unitPriceAMD,null);
});
test('all tariffs: same manual labour and combined material quantities; decimal precision',async()=>{
 for(const tariff of ['ECONOM','STANDARD_PLUS','VIP']){
  const input={tariff,includeMaterials:true,cards:[],magistrals:mains,materialSnapshot:snapshot,materialQuotePrices:snapshot.prices};
  const p=calculatePlumbingEstimateBatch(input),heat=emptyHeatingProjection(tariff,null);
  const cardLine={kind:'MATERIAL',materialId:water.material_id,description:'WC · '+water.name,quantity:'0.500',unit:'м',unitPriceAMD:'500'};
  p.lines.unshift(cardLine);
  const active={...snapshot,items:snapshot.items.filter(x=>x.status==='active')};
  const rows=combinedQuoteRows(heat,p.lines,active),q=applyCombinedQuotePrices(rows);
  assert.equal(q.knownLaborAMD,'3300.000');assert.equal(q.knownMaterialsAMD,'2125.000');assert.equal(q.unpriced,1);
  assert.equal(q.materials.find(x=>x.materialId===water.material_id).quantity,'4.250');
  const args={heat,plumbing:p,plumbingInput:input,tariff,heatingSelection:{},heatingConfig:{},includeMaterials:true,materialSnapshot:active};
  const {snapshot:s}=buildCombinedSnapshot(args);validateCombinedSnapshot(s,combinedSnapshotDigest(s));
  const appended=await prepareCombinedDraftAppend(args);assert.equal(appended.lines.length,5);
  assert.equal(appended.batch.inputSnapshot.plumbingInputs.magistrals.length,3);
  const broken=structuredClone(s);broken.rows.find(x=>x.sourceAction==='MAGISTRAL_INSTALL').magistralIndex=1;
  assert.throws(()=>validateCombinedSnapshot(broken,combinedSnapshotDigest(broken)),/MAGISTRAL_ORIGIN/);
 }
});
test('old templates omit new key, new templates retain only reusable inputs and apply zero installation',()=>{
 const base={cards:{},config:{},tariff:'ECONOM',includeMaterials:true,chasing:true,chasingMeters:'1'};
 assert.equal(Object.hasOwn(normalizeTemplate(base),'magistrals'),false);
 const template=normalizeTemplate({...base,chasing:false,magistrals:mains});
 assert.deepEqual(template.magistrals,normalizeMagistrals(mains,{template:true}));
 assert.ok(instantiateTemplate(template).magistrals.every(r=>r.installPrice==='0'));
});

test('display sorts numeric pipe diameter, uses consistent labels and preserves actual identities',()=>{
 const p20=tube('0010','Труба Ø20',null,{water_pipe_reference:true});
 const p25=tube('0011','Труба 25 ППР Henco с фольгой',null);
 const p32=tube('0012','Труба водопроводная Ø32','WATER'),p40=tube('0013','Труба водопроводная Ø40','WATER'),p50=tube('0014','Труба водопроводная Ø50','WATER');
 const s32=tube('0015','Труба канализационная Ø32','SEWER'),s40=tube('0016','Труба канализационная Ø40','SEWER'),s50=tube('0017','Труба канализационная Ø50','SEWER'),s110=tube('0018','Труба канализационная Ø110','SEWER');
 const items=[s50,s110,s32,s40,p20,p25,p32,p40,p50,dead,unknown],before=structuredClone(items);
 const labels=(system)=>magistralDisplayOptions(items,system).map(x=>[x.material_id,x.label]);
 assert.deepEqual(labels('SEWER'),[s32,s40,s50,s110].map(x=>[x.material_id,x.name]));
 const expected=[p20,p25,p32,p40,p50].map((x,i)=>[x.material_id,'Труба водопроводная Ø'+[20,25,32,40,50][i]]);
 assert.deepEqual(labels('COLD_WATER'),expected);assert.deepEqual(labels('HOT_WATER'),expected);
 assert.deepEqual(items,before);
 const w={magistralCatalog:{authority:'CLEAN',items},magistrals:[m('COLD_WATER',p25.material_id,'3')],magistralEdit:0};
 const markup=magistralsMarkup(w);
 assert.ok(markup.includes('value="'+p25.material_id+'" selected>Труба водопроводная Ø25</option>'));
 assert.ok(markup.includes('Холодная вода · Труба водопроводная Ø25'));
 const select={innerHTML:''},hidden={hidden:false},root={querySelector:q=>({'[data-mag-system]':{value:'SEWER'},'[data-mag-material]':select,'[data-mag-empty]':hidden}[q])};
 refreshMagistralOptions(root,w.magistralCatalog);
 assert.deepEqual([...select.innerHTML.matchAll(/<option value="(MAT-[^"]+)"/g)].map(x=>x[1]),[s32,s40,s50,s110].map(x=>x.material_id));
 assert.equal(magistralGroups([m('COLD_WATER',p25.material_id,'3')],w.magistralCatalog,true)[0].lines[1].description,p25.name);
 const another25=tube('0019','Труба 25 ППР другой марки','WATER');
 assert.deepEqual(new Set(magistralDisplayOptions([p25,another25],'COLD_WATER').map(x=>x.label)),new Set([p25.name,another25.name]));
 const unmeasured=tube('0020','Труба специальная','WATER');
 assert.equal(magistralDisplayOptions([unmeasured,p20],'HOT_WATER').at(-1).label,unmeasured.name);
});

import {adaptLegacyHeatingRoutes,magistralAccessories,magistralSystems} from '../public/estimate-magistrals.mjs';
import {verifyMagistralAccessoriesTx} from '../estimate-combined-contract.mjs';
const canonical=(i,name,unit,extras={})=>({material_id:'MAT-2026-'+i,name,base_unit:unit,status:'active',...extras});
const p20=canonical('0005','Труба Ø20','м',{water_pipe_reference:true});
const p32=canonical('0084','Труба 32','м');
const h40=canonical('0200','Труба отопления Ø40','м',{system_code:'HEATING',product_type:'PIPE'});
const h50=canonical('0201','Труба отопления Ø50','м',{system_code:'HEATING',product_type:'PIPE'});
const s50=canonical('0098','Труба канализационная Ø50','м',{system_code:'SEWER',product_type:'PIPE'});
const v2items=[p20,p32,h40,h50,s50,
 canonical('0019','Угольник Ø20 90°','шт'),canonical('0047','Угольник 20 20 45°','шт'),
 canonical('0012','Угольник Ø50 90°','шт'),canonical('0013','Угольник Ø50 45°','шт'),
 canonical('0078','Клипса 20','шт'),canonical('0080','Клипса 32','шт'),canonical('0081','Дюбель-гвоздь 6×37','шт'),canonical('0087','Перфолента','рул'),
 canonical('0202','Угольник 40×40 90°','шт'),canonical('0203','Угольник 50×50 45°','шт'),canonical('0204','Клипса 40','шт')];
const v2=(system,x,length,installPrice='0',mount='external',corners90='0',corners45='0',beams='0')=>({system,materialId:x.material_id,length,installPrice,mount,corners90,corners45,beams});
const v2rows=[v2('COLD_WATER',p20,'2.5','1200','external','1','2','1'),v2('HOT_WATER',p20,'1.25','0','hidden','0','1','1'),v2('HEATING',p20,'0.5','0','external','1'),v2('HEATING',h40,'3','100','external','2','0','1'),v2('HEATING',h50,'30.001','0','hidden','0','2'),v2('SEWER',s50,'3','100','hidden','2','1','2')];
const v2snap={authority:'CLEAN',items:v2items,prices:{[p20.material_id]:{unit:'м',priceAMD:'500'}}};
test('V2 four systems: actual length, 8 sewer 45 vs 4 PPR 90, pooled open and hidden fixings, all tariffs and stable price',()=>{
 assert.deepEqual(magistralSystems(p20),['COLD_WATER','HOT_WATER','HEATING']);
 assert.deepEqual(magistralSystems(p32),['HEATING']);
 assert.deepEqual(magistralSystems(h40),['HEATING']);
 assert.equal(magistralDisplayOptions([h50,h40,p32,p20],'HEATING',{unified:true}).map(x=>x.label).join('|'),'Труба отопления Ø20|Труба отопления Ø32|Труба отопления Ø40|Труба отопления Ø50');
 for(const tariff of ['ECONOM','STANDARD_PLUS','VIP']){
  const input={tariff,includeMaterials:true,cards:[],magistrals:v2rows,materialSnapshot:v2snap,materialQuotePrices:v2snap.prices};
  const p=calculatePlumbingEstimateBatch(input),heat=emptyHeatingProjection(tariff,null);
  // Simulate exact recipe line; material consolidation must sum by canonical ID, not label.
  p.lines.unshift({kind:'MATERIAL',materialId:p20.material_id,description:'WC · '+p20.name,quantity:'0.500',unit:'м',unitPriceAMD:'500'});
  const q=applyCombinedQuotePrices(combinedQuoteRows(heat,p.lines,v2snap)),amount=id=>q.materials.find(r=>r.materialId==='MAT-2026-'+id)?.quantity;
  assert.equal(q.knownLaborAMD,'3600.000');assert.equal(amount('0005'),'4.750');assert.equal(amount('0019'),'10.000');assert.equal(amount('0047'),'3.000');
  assert.equal(amount('0012'),'2.000');assert.equal(amount('0013'),'17.000');assert.equal(amount('0098'),'3.000');
  assert.equal(amount('0078'),'12.000');assert.equal(amount('0204'),'12.000');assert.equal(amount('0087'),'2.000');assert.equal(amount('0081'),'129.000');
  assert.equal(amount('0200'),'3.000');assert.equal(amount('0201'),'30.001');
  assert.equal(amount('0202'),'6.000');assert.equal(amount('0203'),'2.000');
  assert.equal(q.materials.find(r=>r.materialId===s50.material_id).unitPriceAMD,null);
  const {snapshot:s}=buildCombinedSnapshot({heat,plumbing:p,plumbingInput:input,tariff,heatingSelection:{},heatingConfig:{},includeMaterials:true,materialSnapshot:v2snap});
  validateCombinedSnapshot(s,combinedSnapshotDigest(s));
 }
 const old=m('COLD_WATER',p20.material_id,'1','0');assert.equal(magistralGroups([old],v2snap,true)[0].lines.length,2);
 assert.throws(()=>normalizeMagistrals([{...v2rows[0],beams:'-1'}]));
 assert.throws(()=>normalizeMagistrals([{...v2rows[0],mount:'invalid'}]));
 assert.throws(()=>magistralGroups([v2rows[0]],{...v2snap,items:v2items.filter(x=>x.material_id!=='MAT-2026-0019')},true),/недоступен/);
 assert.equal(unavailableMagistrals([v2rows[0]],v2items.filter(x=>x.material_id!=='MAT-2026-0019')).length,1);
 assert.equal(magistralGroups(v2rows,v2snap,false).flatMap(x=>x.lines).length,v2rows.length);
});
test('V2 template conversion of historical heating routes clears only the applied copy; V1 pipe-only unchanged',()=>{
 const legacy=normalizeTemplate({cards:{},config:{},tariff:'ECONOM',includeMaterials:true,useFixedPrices:true,heatSelection:{routes:true},heatConfig:{routes:{'20_external':{meters:'1.5',corners90:'1',beams:'1'},'32_hidden':{meters:'2.5'}}}});
 const baseline=structuredClone(legacy),a=adaptLegacyHeatingRoutes(legacy,v2items);
 assert.deepEqual(legacy,baseline);assert.deepEqual(a.missing,[]);
 assert.equal(a.configuration.magistrals.length,2);assert.equal(a.configuration.heatSelection.routes,false);
 assert.ok(Object.values(a.configuration.heatConfig.routes).every(r=>Object.values(r).every(v=>v==='0')));
 const applied=instantiateTemplate(a.configuration);
 assert.ok(applied.magistrals.every(x=>x.installPrice==='0'));
 assert.equal(applied.magistrals[0].mount,'external');assert.equal(applied.magistrals[0].beams,'1');assert.equal(applied.magistrals[1].mount,'hidden');
 const template=normalizeTemplate({cards:{},config:{},tariff:'VIP',includeMaterials:true,magistrals:v2rows});
 assert.ok(template.magistrals.every(x=>!Object.hasOwn(x,'installPrice')&&x.mount));
 assert.ok(instantiateTemplate(template).magistrals.every(x=>x.installPrice==='0'));
 assert.equal(adaptLegacyHeatingRoutes(legacy,v2items.filter(x=>x!==p32)).missing.length,1);
});
test('new writer rechecks accessory identities and rejects missing quantities while legacy-only bypasses new guard',async()=>{
 class E extends Error{constructor(status,message){super(message);this.status=status;}}
 const db={query:async()=>({rows:v2items})};
 const required=magistralAccessories(normalizeMagistrals(v2rows),v2items);
 const totals=new Map();for(const r of required)totals.set(r.item.material_id,(totals.get(r.item.material_id)??0)+r.quantity);
 const rows=[...totals].map(([materialId,quantity])=>({materialId,kind:'MATERIAL',plumbingQuantity:String(quantity)}));
 await verifyMagistralAccessoriesTx(db,v2rows,E,{includeMaterials:true,rows});
 await assert.rejects(()=>verifyMagistralAccessoriesTx(db,v2rows,E,{includeMaterials:true,rows:rows.filter(x=>x.materialId!=='MAT-2026-0013')}),e=>e.status===409);
 await assert.rejects(()=>verifyMagistralAccessoriesTx({query:async()=>({rows:v2items.filter(x=>x.material_id!=='MAT-2026-0013')})},v2rows,E),e=>e.status===409);
 await verifyMagistralAccessoriesTx({query:()=>{throw Error('historical V1 should not read');}},[m('COLD_WATER',p20.material_id,'1')],E);
});

test('compact V1.1 projects actual shared magistral usage and all sewer diameters without duplicate quantities',()=>{
 const items=[...v2items];
 const routes=[...v2rows];
 for(const [d,n] of [[32,300],[40,303],[110,306]]){
  const pipe=canonical(String(n).padStart(4,'0'),'Труба канализационная Ø'+d,'м',{system_code:'SEWER',product_type:'PIPE'});
  items.push(pipe);routes.push(v2('SEWER',pipe,'1','0','hidden','1','1','1'));
  for(const [angle,i] of [[90,1],[45,2]])items.push(d===110?
    canonical(angle===90?'0062':'0028',angle===90?'Угольник 110 110 90°':'Угольник Ø110 45°','шт'):
    canonical(String(n+i).padStart(4,'0'),'Угольник канализационный Ø'+d+' '+angle+'°','шт',{system_code:'SEWER',product_type:'ELBOW'}));
 }
 const fresh={...v2snap,items};
 for(const tariff of ['ECONOM','STANDARD_PLUS','VIP']){
  const p=calculatePlumbingEstimateBatch({tariff,cards:[],includeMaterials:true,magistrals:routes,materialSnapshot:fresh,materialQuotePrices:fresh.prices});
  const heat=emptyHeatingProjection(tariff,null),rows=combinedQuoteRows(heat,p.lines,fresh),before=structuredClone(rows);
  const html=combinedQuoteEditorMarkup(heat,p.lines,fresh,{},true,{magistrals:routes});
  const sections=Object.fromEntries([...html.matchAll(/data-combined-result-section="([^"]+)"[^>]*>(.*?)<\/details>/gs)].map(([,key,body])=>[key,body]));
  const indices=key=>[...sections[key].matchAll(/name="combinedPrice_(\d+)"/g)].map(m=>Number(m[1]));
  const all=[...rows.works,...rows.materials];
  assert.deepEqual(Object.keys(sections),['works','sewer','plumbing','heating']);
  assert.deepEqual(indices('works'),rows.works.map((_,i)=>i));
  assert.deepEqual(Object.keys(sections).flatMap(indices).sort((a,b)=>a-b),all.map((_,i)=>i));
  for(const i of indices('sewer'))assert.match(all[i].name,/канализационн|Угольник (?:Ø50|110|Ø110)/);
  assert.equal(indices('sewer').length,12);
  for(const id of [p20.material_id,'MAT-2026-0019','MAT-2026-0078','MAT-2026-0081','MAT-2026-0087'])assert.ok(indices('plumbing').some(i=>all[i].materialId===id),id);
  for(const id of [h40.material_id,h50.material_id,'MAT-2026-0202','MAT-2026-0203','MAT-2026-0204'])assert.ok(indices('heating').some(i=>all[i].materialId===id),id);
  assert.match(sections.plumbing,/Труба Ø20<\/strong><small[^>]*>Общее для сантехники и отопления/);
  assert.equal(rows.materials.find(x=>x.materialId===p20.material_id).quantity,'4.250');
  assert.deepEqual(rows,before);
 }
});

test('optional insulation on four systems is separate labour with explicit, independent material',()=>{
 const heatPipe=canonical('0800','Труба отопления Ø20','м',{system_code:'HEATING',product_type:'PIPE'});
 const ins=canonical('0801','Теплоизоляция 22/4 синяя','м');
 const snap={authority:'CLEAN',items:[...v2items,sewer,heatPipe,ins],prices:{[ins.material_id]:{unit:'м',priceAMD:'200'}}};
 const mains=[
  {...v2('COLD_WATER',p20,'5','400'),insulationMode:'during',insulationLength:'4',insulationMaterialId:ins.material_id},
  {...v2('HOT_WATER',p20,'5','400'),insulationMode:'after',insulationLength:'3',insulationMaterialId:ins.material_id},
  {...v2('HEATING',heatPipe,'4','600'),insulationMode:'during',insulationLength:'4'},
  {...v2('SEWER',sewer,'12','3000'),insulationMode:'after',insulationLength:'12',insulationPrice:'1000'}
 ];
 const want={ECONOM:[500,1000,500,1000],STANDARD_PLUS:[625,1250,625,1000],VIP:[750,1500,750,1000]};
 for(const tariff of Object.keys(want)){
  const input={tariff,includeMaterials:true,cards:[],magistrals:mains,materialSnapshot:snap,materialQuotePrices:snap.prices};
  const p=calculatePlumbingEstimateBatch(input),heat=emptyHeatingProjection(tariff,null);
  const isolated=p.lines.filter(l=>l.sourceAction==='MAGISTRAL_INSULATION');
  assert.deepEqual(isolated.map(r=>Number(r.unitPriceAMD)),want[tariff]);
  assert.deepEqual(isolated.map(r=>r.quantity),['4.000','3.000','4.000','12.000']);
  assert.equal(p.lines.filter(l=>l.sourceAction==='MAGISTRAL_INSTALL').length,4);
  assert.equal(p.lines.filter(l=>l.materialId===ins.material_id).reduce((n,r)=>n+Number(r.quantity),0),7);
  const args={heat,plumbing:p,plumbingInput:input,tariff,heatingSelection:{},heatingConfig:{},includeMaterials:true,materialSnapshot:snap};
  const {snapshot:s}=buildCombinedSnapshot(args);validateCombinedSnapshot(s,combinedSnapshotDigest(s));
  assert.equal(s.rows.find(r=>r.sourceAction==='MAGISTRAL_INSULATION'&&r.magistralIndex===3).totalAMD,'12000.000');
  assert.ok(s.rows.find(r=>r.materialId===ins.material_id&&r.plumbingQuantity==='7.000'));
  // Changing a source index or quantity is rejected (keep the monetary row valid).
  const bad=structuredClone(s);const target=bad.rows.find(r=>r.sourceAction==='MAGISTRAL_INSULATION'&&r.magistralIndex===3);target.magistralIndex=0;
  assert.throws(()=>validateCombinedSnapshot(bad,combinedSnapshotDigest(bad)),/MAGISTRAL_ORIGIN/);
 }
 assert.throws(()=>normalizeMagistrals([{...mains[3],insulationPrice:'900'}]),/Цена изоляции/);
 assert.throws(()=>normalizeMagistrals([{...mains[3],insulationLength:'13'}]),/Длина изоляции/);
 assert.equal(unavailableMagistrals([{...mains[0],insulationMaterialId:p20.material_id}],snap.items).length,1);
 const config=normalizeTemplate({tariff:'STANDARD_PLUS',cards:{},config:{},includeMaterials:true,magistrals:mains});
 assert.equal(config.roomPlan.version,2);
 const restored=instantiateTemplate(config).roomPlan.rooms[0].input.magistrals;
 assert.equal(restored[0].insulationMode,'during');assert.equal(restored[0].insulationMaterialId,ins.material_id);assert.equal(restored[3].insulationPrice,'');
 assert.equal(restored[3].insulationLength,'12');assert.equal(normalizeTemplate(config).roomPlan.version,2);
});

test('suspended magistrals retain route type, pipe, bends and price; hangers are not guessed',()=>{
 const rows=[
  v2('COLD_WATER',p20,'2','3000','suspended','1'),
  v2('HOT_WATER',p20,'2','3000','suspended','1'),
  v2('HEATING',p20,'2','3000','suspended','1'),
  v2('SEWER',s50,'2','3000','suspended','1')
 ];
 const normalized=normalizeMagistrals(rows);
 assert.ok(normalized.every(r=>r.mount==='suspended'));
 const materials=magistralAccessories(normalized,v2items);
 assert.deepEqual(materials.map(x=>x.item.material_id).sort(),['MAT-2026-0012','MAT-2026-0019','MAT-2026-0019','MAT-2026-0019']);
 const groups=magistralGroups(rows,v2snap,true);
 assert.equal(groups.flatMap(g=>g.lines).filter(x=>x.kind==='WORK'&&x.description.endsWith(' · подвесной')&&x.unitPriceAMD==='3000').length,4);
 const form=magistralsMarkup({magistralCatalog:v2snap,magistrals:rows,magistralEdit:0});
 assert.match(form,/<option value="suspended" selected>Подвесной<\/option>/);
 assert.match(form,/подвесного монтажа автоматически не рассчитываются/);
 const c=normalizeTemplate({cards:{},config:{},tariff:'ECONOM',includeMaterials:true,magistrals:rows});
 assert.deepEqual(instantiateTemplate(c).magistrals.map(r=>r.mount),rows.map(r=>r.mount));
 const input={tariff:'ECONOM',includeMaterials:true,cards:[],magistrals:rows,materialSnapshot:v2snap,materialQuotePrices:v2snap.prices};
 const p=calculatePlumbingEstimateBatch(input),heat=emptyHeatingProjection('ECONOM',null);
 const {snapshot:s}=buildCombinedSnapshot({heat,plumbing:p,plumbingInput:input,tariff:'ECONOM',heatingSelection:{},heatingConfig:{},includeMaterials:true,materialSnapshot:v2snap});
 validateCombinedSnapshot(s,combinedSnapshotDigest(s));
 assert.ok(s.plumbingInputs.magistrals.every(r=>r.mount==='suspended'));
});

test('saved combined quote validates purchase quantity separately from installation and keeps section inputs',()=>{
 const tariff='ECONOM',sewerSections=['0.22','0.42','2.4'],magistrals=[{...m('SEWER',sewer.material_id,'3.04','100'),sewerSections}];
 const input={tariff,includeMaterials:true,cards:[],magistrals,materialSnapshot:snapshot,materialQuotePrices:snapshot.prices};
 const p=calculatePlumbingEstimateBatch(input),heat=emptyHeatingProjection(tariff,null);
 const {snapshot:s}=buildCombinedSnapshot({heat,plumbing:p,plumbingInput:input,tariff,heatingSelection:{},heatingConfig:{},includeMaterials:true,materialSnapshot:{...snapshot,items:snapshot.items.filter(x=>x.status==='active')}});
 assert.deepEqual(s.plumbingInputs.magistrals[0].sewerSections,sewerSections);
 const work=s.rows.find(x=>x.sourceAction==='MAGISTRAL_INSTALL'),material=s.rows.find(x=>x.materialId===sewer.material_id);
 assert.equal(work.quantity,'3.040');assert.equal(material.quantity,'3.300');assert.equal(material.unitPriceAMD,null);
 validateCombinedSnapshot(s,combinedSnapshotDigest(s));
 const bad=structuredClone(s),r=bad.rows.find(x=>x.materialId===sewer.material_id);r.quantity=r.plumbingQuantity='3.040';
 assert.throws(()=>validateCombinedSnapshot(bad,combinedSnapshotDigest(bad)),/MAGISTRAL_MATERIAL/);
 const template=normalizeTemplate({cards:{},config:{},tariff,includeMaterials:true,magistrals});
 assert.deepEqual(instantiateTemplate(template).magistrals[0].sewerSections,sewerSections);
});
