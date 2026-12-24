import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectEstimatePlan,estimatePlanMarkup} from '../public/checklist-estimate-plan.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const E=id(1),O=id(2),B=id(3);
const inputRow=(key,kind,description,quantity,unit,materialId)=>({quoteKey:key,kind,description,quantity,unit,materialId});
const sourceRows=[inputRow('P:0','WORK','Мойка · Монтаж воды','2.000','точка'),inputRow('M:ID:MAT-2099-0001','MATERIAL','Труба','3.000','м','MAT-2099-0001')];
const line=(r,i)=>({lineKey:id(10+i),kind:r.kind,description:r.description,quantity:r.quantity,unit:r.unit,calculation:{batchId:B,quoteKey:r.quoteKey,cardKey:r.kind==='WORK'?'KIT':'SPECIAL:COMBINED_MATERIAL',sourceAction:r.kind==='WORK'?'WATER':'COMBINED_MATERIAL',original:{description:r.description,quantity:r.quantity,unit:r.unit}}});
const entry=(r,qty,system)=>({quoteKey:r.quoteKey,kind:r.kind,name:r.description,quantity:qty,unit:r.unit,materialId:r.materialId??null,source:r.kind==='WORK'?'KIT':'SPECIAL:MAGISTRAL',sourceAction:r.kind==='WORK'?'WATER':'MAGISTRAL_MATERIAL',system});
const fixture=()=>({estimate:{id:E,revision:2,status:'accepted',acceptedRevision:2,workOrderId:O},lines:sourceRows.map(line),
 calculationBatches:[{id:B,mode:'COMBINED_V1',inputSnapshot:{rows:sourceRows,roomGrouping:{version:1,details:[
 {id:'kitchen',name:'Кухня',entries:[entry(sourceRows[0],'2.000','Вода'),entry(sourceRows[1],'1.000','Вода')]},
 {id:'shared',name:'Общие магистрали',entries:[entry(sourceRows[1],'2.000','Общие крепления')]}]}}}]});
test('accepted plan exact source and material quantities by room, no simulated completion or duplication',()=>{
 const f=fixture(),before=JSON.stringify(f),p=projectEstimatePlan(f,{orderId:O});
 assert.equal(p.executionEnabled,false);assert.equal(p.areas.length,2);assert.equal(p.areas[0].work[0].lineKey,id(10));
 assert.deepEqual(p.areas.map(a=>a.materials[0].quantity),['1.000','2.000']);
 assert.equal(p.warnings.length,0);assert.equal(JSON.stringify(f),before);
 assert.match(estimatePlanMarkup(p),/Кухня/);assert.match(estimatePlanMarkup(p),/Общие магистрали/);
 assert.doesNotMatch(estimatePlanMarkup(p),/<input|Начать работу/);
 assert.throws(()=>projectEstimatePlan(f,{orderId:id(99)}),/нет подтверждённой/);
});
test('modified quantity and missing provenance keep current line once in unassigned; draft cannot act as order',()=>{
 const f=fixture();f.lines[1].quantity='4.000';f.estimate.status='draft';
 const p=projectEstimatePlan(f);
 assert.equal(p.warnings.length,1);assert.equal(p.areas.find(a=>a.id==='unassigned').materials[0].quantity,'4.000');
 assert.equal(p.areas.flatMap(a=>a.materials).length,1);
 assert.throws(()=>projectEstimatePlan(f,{orderId:O}),/нет подтверждённой/);
});
test('deleted source line not regenerated; unlinked manual material remains with correct quantity',()=>{
 const f=fixture();f.lines.pop();f.lines.push({lineKey:id(50),kind:'MATERIAL',description:'Доп. крепление',unit:'шт',quantity:'2'});
 const p=projectEstimatePlan(f,{orderId:O});assert.equal(p.areas.flatMap(a=>a.materials).length,1);
 assert.equal(p.areas.find(a=>a.id==='unassigned').materials[0].name,'Доп. крепление');
});
test('plain room allocation uses exact unambiguous source action and normalized custom card key',()=>{
 const f=fixture();const row=f.lines[0];row.calculation.cardKey='USR:aabb0000-0000-4000-8000-000000000123';delete row.calculation.quoteKey;f.lines=[row];
 const e=entry(sourceRows[0],'2.000','Вода');e.source=row.calculation.cardKey.toUpperCase();
 f.calculationBatches=[{id:B,mode:'BATCH',inputSnapshot:{roomAllocation:{version:1,roomId:'bath',name:'Ванная',entries:[e]}}}];
 assert.equal(projectEstimatePlan(f).areas[0].id,'bath');
 f.calculationBatches[0].inputSnapshot.roomAllocation.entries.push(e);
 assert.equal(projectEstimatePlan(f).areas[0].id,'unassigned');
});
