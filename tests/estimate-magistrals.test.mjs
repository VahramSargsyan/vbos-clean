import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMagistrals,magistralOptions,unavailableMagistrals,magistralGroups,magistralDisplayOptions,magistralsMarkup,refreshMagistralOptions} from '../public/estimate-magistrals.mjs';
import {calculatePlumbingEstimateBatch} from '../public/estimate-material-pricing.mjs';
import {emptyHeatingProjection,combinedQuoteRows,applyCombinedQuotePrices} from '../public/estimate-heating-view.mjs';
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
