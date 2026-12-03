import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerFormsMarkup,ownerToolbarMarkup,ownerFormPayload} from '../public/material-catalog-owner-view.mjs';
test('owner mutations are hidden until authority is CLEAN',()=>{
 assert.equal(ownerToolbarMarkup({authority:'BLOCKED'}),'');
 assert.match(ownerToolbarMarkup({authority:'CLEAN'}),/data-mat-editor="purchase"/);
 assert.match(ownerToolbarMarkup({authority:'CLEAN',detail:{material:{material_id:'MAT-2099-0001'}}}),/data-mat-editor="spec_add"/);
});
test('purchase preserves decimals, nulls and explicit per-line mapping',()=>{
 const markup=ownerFormsMarkup({editor:{mode:'purchase',lineCount:2,material:{material_id:'MAT-2099-0001',name:'<script>',base_unit:'шт'}}});
 assert.match(markup,/materialId_1/);assert.match(markup,/evidenceSha256/);assert.ok(!markup.includes('<script>'));
 const raw={confirmed:'on',supplierId:'S1',date:'2099-01-01',number:'',currency:'AMD',total:'12.00',evidenceSha256:'a'.repeat(64),materialId_0:'MAT-2099-0001',originalName_0:'A',purchaseUnit_0:'шт',quantity_0:'3.0',lineTotal_0:'12.00',taxTreatment_0:'UNKNOWN'};
 const p=ownerFormPayload('purchase',raw,null,1);
 assert.equal(p.total,'12.00');assert.equal(p.lines[0].quantity,'3.0');assert.equal(p.lines[0].tax,null);assert.equal(p.lines[0].packRevision,null);
 assert.throws(()=>ownerFormPayload('purchase',{...raw,confirmed:undefined},null,1),/подтверждение/);
});
test('proposal review escapes exact payload and requires explicit button',()=>{
 const markup=ownerFormsMarkup({editor:{mode:'proposals',proposals:[{proposal_id:'x',label:'<script>',payload:{name:'<img src=x>'},evidence_ref:'test'}]}});
 assert.match(markup,/data-mat-review="proposal_apply"/);assert.ok(!markup.includes('<script>'));assert.ok(!markup.includes('<img src=x>'));
});
