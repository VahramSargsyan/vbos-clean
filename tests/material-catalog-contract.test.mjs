import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMaterialIndex,resolveMaterialId,exactAliasCandidates,validateInitialImport,purchaseUnitPrice,receiptFingerprint,compareReceiptFingerprints} from '../material-catalog-contract.mjs';
const a='MAT-2099-0001',b='MAT-2099-0002',c='MAT-2099-0003';
const rows=[{id:a,name:'Образец',unit:'шт'},{id:b,name:'Հին անուն',unit:'шт',redirectTo:a},{id:c,name:'Образец',unit:'м'}];
test('historical identity resolves, ambiguity is retained, Armenian alias matches',()=>{
 const i=buildMaterialIndex(rows);assert.equal(i.size,3);assert.equal(resolveMaterialId(i,b),a);
 assert.deepEqual(exactAliasCandidates(i,[],'ՀԻՆ ԱՆՈՒՆ'),[a]);
 assert.deepEqual(exactAliasCandidates(i,[],'ОБРАЗЕЦ'),[a,c]);
 assert.deepEqual(exactAliasCandidates(i,[],'образец','м'),[c]);
});
test('cycles, chains, dangling and incompatible redirects fail closed',()=>{
 for(const invalid of [[{...rows[0],redirectTo:b},rows[1]],[rows[0],rows[1],{...rows[2],unit:'шт',redirectTo:b}],[rows[1]],[rows[0],{...rows[1],unit:'м'}],[rows[0],rows[0]]])assert.throws(()=>buildMaterialIndex(invalid));
});
test('initial snapshot count and original links are checked, not rewritten',()=>{
 const input={materials:rows,aliases:[{id:'A',materialId:b}],specs:[{id:'S',materialId:a}],refs:[{id:'R',materialId:b,cardKey:'WC',sourceLineId:'L'}],expected:{historical:3,canonical:2,aliases:1,specs:1,refs:1}};
 assert.deepEqual(validateInitialImport(input),input.expected);assert.equal(input.refs[0].materialId,b);
 assert.throws(()=>validateInitialImport({...input,refs:[...input.refs,...input.refs]}));
 assert.throws(()=>validateInitialImport({...input,refs:[{...input.refs[0],materialId:'MAT-2099-9999'}]}));
});
test('decimal unit price is an exact rational, no float coercion',()=>{
 assert.deepEqual(purchaseUnitPrice({netLineTotal:'1.20',quantity:'3',baseUnitsPerPurchaseUnit:'0.5'}),{numerator:'4',denominator:'5'});
 assert.deepEqual(purchaseUnitPrice({netLineTotal:'1',quantity:'3',baseUnitsPerPurchaseUnit:'1'}),{numerator:'1',denominator:'3'});
 assert.throws(()=>purchaseUnitPrice({netLineTotal:'1',quantity:'0',baseUnitsPerPurchaseUnit:'1'}));
 assert.throws(()=>purchaseUnitPrice({netLineTotal:1,quantity:'3',baseUnitsPerPurchaseUnit:'1'}));
});
const receipt={supplierId:'synthetic-supplier',date:'2099-01-01',number:'T1',currency:'AMD',total:'5.00',lines:[{position:1,originalName:'Sample',purchaseUnit:'шт',quantity:'2',lineTotal:'5'}]};
test('repeated receipt, different document same amount, same price new purchase, conflicting receipt',()=>{
 const f=receiptFingerprint(receipt),g=x=>receiptFingerprint({...receipt,...x});
 assert.equal(compareReceiptFingerprints(f,g({total:'5'})),'DUPLICATE');
 assert.equal(compareReceiptFingerprints(f,g({number:'T2'})),'DISTINCT');
 assert.equal(compareReceiptFingerprints(f,g({date:'2099-01-02'})),'DISTINCT');
 assert.equal(compareReceiptFingerprints(f,g({total:'6'})),'CONFLICT_REVIEW');
 assert.equal(compareReceiptFingerprints(g({number:null}),g({number:null})),'POTENTIAL_DUPLICATE_REVIEW');
 assert.equal(compareReceiptFingerprints(g({number:null,evidenceSha256:'a'.repeat(64)}),g({number:null,evidenceSha256:'a'.repeat(64)})),'DUPLICATE');
 assert.throws(()=>g({date:'2099-02-31'}));
});
