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


test('price importer separates the action and keeps format help collapsed behind its own native summary',async()=>{
 const {mountBulkImport}=await import('../public/services-bulk-import-view.mjs');
 const previous=globalThis.document;
 class Node {constructor(tag){this.tagName=tag;this.children=[];this.open=false;this.listeners={};}append(x){this.children.push(x);}setAttribute(k,v){this[k]=v;}addEventListener(k,fn){this.listeners[k]=fn;}}
 globalThis.document={createElement:tag=>new Node(tag)};
 try{
  const root=new Node('div');let writes=0;
  const panel=mountBulkImport(root,{domain:'prices',save:async()=>{writes++;},onImported:()=>{},isAllowed:()=>true});
  panel.setAllowed(true);
  const box=root.children[0];assert.equal(box.className,'material-price-import');assert.equal(box.open,false);
  assert.equal(box.children[0].textContent,'Загрузить цены материалов (JSON)');
  assert.equal(box.children[1].type,'file');assert.equal(box.children[1].disabled,false);
  assert.equal(box.children[2].textContent,'Проверить файл / результат');
  const help=box.children.find(x=>x.className==='material-price-format');assert.ok(help);assert.equal(help.open,false);
  assert.equal(help.children[0].textContent,'Формат файла JSON');assert.equal(JSON.parse(help.children.find(x=>x.tagName==='pre').textContent).operation,'material_prices.upsert');
  assert.ok(!box.children.some(x=>x.tagName==='pre'));assert.equal(box.children.at(-1).disabled,true);assert.equal(writes,0);
 }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});


test('universal import dispatches only three exact operations and rejects unrecognized drafts',async()=>{
 const {materialImportDomain}=await import('../public/services-bulk-import-view.mjs');
 for(const [operation,domain] of [['materials.create','materials'],['material_prices.upsert','prices'],['receipts.import','receipts']])assert.equal(materialImportDomain({version:1,operation,rows:[{}]}),domain);
 for(const p of [{rows:[{}]}, {version:1,operation:'services.create',rows:[{}]}, {version:2,operation:'materials.create',rows:[{}]}, {version:1,operation:'material_prices.upsert',rows:[]}])assert.throws(()=>materialImportDomain(p));
});
