import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMagistrals,magistralOptions,unavailableMagistrals,magistralGroups} from '../public/estimate-magistrals.mjs';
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
