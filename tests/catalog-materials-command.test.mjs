import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeCatalogCandidate as c,normalizeCatalogRead as r,normalizeCatalogCommand as w} from '../catalog-materials-command-contract.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status}}
const m={action:'material_create',name:'  Pipe 32  ',baseUnit:'м',brandFree:true,evidenceRef:'Owner stated'};
test('material requires actual unit, explicitly brand-free and no price or bulk fields',()=>{
 assert.equal(c(m,E).name,'Pipe 32');for(const patch of [{brandFree:false},{baseUnit:''},{price:0},{quantity:7},{name:'bad\ntext'},{distinctReason:'override'}])assert.throws(()=>c({...m,...patch},E));
});
test('variant requires exact revision, unit, selected manufacturer or explicit null',()=>{
 const v={action:'variant_create',name:'V1',evidenceRef:'Owner',materialId:'MAT-2026-0015',revision:1,baseUnit:'шт',manufacturerId:null};
 assert.equal(c(v,E).manufacturerId,null);const {manufacturerId,...missing}=v;assert.throws(()=>c(missing,E));assert.throws(()=>c({...v,revision:0},E));assert.throws(()=>c({...v,manufacturerId:'guess'},E));
});
test('bounded search and confirmed exact preview digest only',()=>{
 assert.throws(()=>r({operation:'search',kind:'materials',query:''},E));assert.throws(()=>r({operation:'search',kind:'prices',query:'foo'},E));
 const p={candidate:m,previewDigest:'a'.repeat(64),confirmed:true};assert.equal(w(p,E).confirmed,true);assert.throws(()=>w({...p,confirmed:false},E));assert.throws(()=>w({...p,previewDigest:'x'},E));
});
