import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyPackage,packageDigest,selection,packageKey} from '../bulk-import-contract.mjs';
import {servicePayload,servicesBulkImport} from '../services-catalog.mjs';
class E extends Error{constructor(status,msg){super(msg);this.status=status;}}
const row=(name,extra={})=>({category:'Test',serviceName:name,defaultUnit:'item',actionCode:'INSTALL',...extra});
const packet=rows=>({version:1,operation:'services.create',rows});
const existing=[{service_id:'SRV-2026-0001',status:'active',category:'Test',service_name:'Install synthetic pump',default_unit:'item',action_code:'INSTALL',notes:'',revision:1}];
test('mixed preview, create only, no IDs',()=>{
 const p=packet([row('New alpha'),row('Install synthetic pump'),row('Install synthetic pump',{defaultUnit:'hour'}),row('Other',{price:50}),row('Other',{serviceId:'SRV-2026-0001'}),row('Unrelated',{category:'Unknown'})]);
 assert.deepEqual(classifyPackage(p,existing,servicePayload,E).rows.map(x=>x.status),['new','possible_duplicate','possible_duplicate','invalid','invalid','invalid']);
 assert.equal(classifyPackage(packet([row('Install synthetic pump')]),existing,servicePayload,E).rows[0].status,'existing');
 assert.equal(classifyPackage(packet([row('Install synthetic pump',{defaultUnit:'hour'})]),existing,servicePayload,E).rows[0].status,'conflict');
 assert.equal(classifyPackage(packet([row('Install synthetic pump')]),[{...existing[0],category:'Other'}],servicePayload,E).rows[0].status,'possible_duplicate');
});
test('digest, limits and selection',()=>{
 const p=packet([row('New alpha')]);assert.equal(packageDigest(p,E),packageDigest({rows:p.rows,operation:'services.create',version:1},E));
 assert.notEqual(classifyPackage(p,existing,servicePayload,E).previewDigest,classifyPackage(p,[{...existing[0],revision:2}],servicePayload,E).previewDigest);
 for(const bad of [{...p,operation:'materials.create'},packet(Array(101).fill(row('x'))),packet([])])assert.throws(()=>packageDigest(bad,E),e=>e.status===400);
 assert.throws(()=>selection([0,0],1,E),e=>e.status===400);assert.deepEqual(selection([2,0],3,E),[0,2]);
 assert.match(packageKey('x'),/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
});
test('owner denial before database',async()=>{await assert.rejects(servicesBulkImport({pool:null,mode:'preview',authorizeOwner:()=>false,AppError:E}),e=>e.status===403);});
