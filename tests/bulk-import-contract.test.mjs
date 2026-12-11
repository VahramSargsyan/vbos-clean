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


test('universal import dispatches exact operations including new cards and rejects unrecognized drafts',async()=>{
 const {materialImportDomain}=await import('../public/services-bulk-import-view.mjs');
 for(const [operation,domain] of [['materials.create','materials'],['material_prices.upsert','prices'],['receipts.import','receipts'],['card_recipes.append','recipes'],['cards.create','cards']])assert.equal(materialImportDomain({version:1,operation,rows:[{}]}),domain);
 for(const p of [{rows:[{}]}, {version:1,operation:'services.create',rows:[{}]}, {version:2,operation:'materials.create',rows:[{}]}, {version:1,operation:'material_prices.upsert',rows:[]}])assert.throws(()=>materialImportDomain(p));
});


test('universal picker invokes only matching preview and never confirms automatically',async()=>{
 const {mountUniversalMaterialImport}=await import('../public/services-bulk-import-view.mjs');
 const previous=globalThis.document;
 class Node {constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.hidden=false;}append(x){this.children.push(x);}replaceChildren(){this.children=[];}setAttribute(k,v){this[k]=v;}addEventListener(k,fn){this.listeners[k]=fn;}querySelectorAll(){return [];}}
 globalThis.document={createElement:tag=>new Node(tag)};
 try{
  const root=new Node('div'),calls=[];const panel=mountUniversalMaterialImport(root,{save:async(path,body)=>{calls.push({path,body});throw Error('synthetic preview stop');},onImported:()=>assert.fail('unexpected write'),isAllowed:()=>true});
  const [toggle,body]=root.children;assert.equal(toggle.textContent,'Загрузить JSON');assert.equal(body.hidden,true);toggle.listeners.click();assert.equal(body.hidden,false);
  const [file,status,target]=body.children;
  for(const [operation,path] of [['materials.create','/api/estimator/materials/import/preview'],['material_prices.upsert','/api/estimator/material-prices/import/preview'],['receipts.import','/api/estimator/materials/receipts/import/preview'],['card_recipes.append','/api/estimator/cards/recipes/import/preview'],['cards.create','/api/estimator/cards/recipes/import/preview']]){
   const packet={version:1,operation,rows:[{}]};file.files=[{size:100,text:async()=>JSON.stringify(packet)}];await file.listeners.change();assert.equal(target.children.length,1);assert.equal(target.children[0].children.filter(x=>x.type==='file').length,0);
   const check=target.children[0].children.find(x=>x.textContent==='Проверить файл / результат');assert.ok(check);check.listeners.click();await Promise.resolve();await Promise.resolve();assert.equal(calls.at(-1).path,path);assert.deepEqual(calls.at(-1).body.packet,packet);assert.equal(file.disabled,false);
  }
  file.files=[{size:10,text:async()=>JSON.stringify({operation:'finance.write'})}];await file.listeners.change();assert.equal(target.children.length,0);assert.equal(calls.length,5);panel.unmount();
 }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});

test('create-only card packet reuses exact material bindings and never overwrites a card',async()=>{
 const {planCardRecipes}=await import('../card-recipe-bulk-import.mjs');
 const id='MAT-2026-0001';
 const snapshot={cards:[{cardKey:'WC',displayName:'Existing fixture',category:'SANITARY',status:'active'}],materials:[{material_id:id,name:'Synthetic fitting',base_unit:'шт',status:'active',redirect_to:null}],aliases:[],storedCount:0};
 const m={name:'Synthetic fitting',unit:'шт',quantity:'2',materialId:id};
 const card=(displayName,extra={})=>({displayName,category:'SANITARY',unit:'шт',supportsInstall:true,materials:[m],...extra});
 const pack=rows=>({version:1,operation:'cards.create',rows});
 const good=planCardRecipes(pack([card('New fixture A'),card('New fixture B')]),snapshot,E);
 assert.equal(good.counts.new,2);assert.equal(good.plans[0].cardKey,undefined);assert.equal(good.plans[0].recipeMode,'OWNER_OVERRIDE');assert.equal(good.plans[0].materials[0].materialId,id);assert.equal(good.plans[0].materials[0].quantity,'2.000');
 assert.equal(planCardRecipes(pack([card('Existing fixture')]),snapshot,E).rows[0].status,'conflict');
 assert.equal(planCardRecipes(pack([card('New fixture A'),card(' new  fixture a ')]),snapshot,E).counts.conflict,2);
 assert.equal(planCardRecipes(pack([card('New fixture A',{cardKey:'WC'})]),snapshot,E).rows[0].status,'invalid');
 assert.equal(planCardRecipes(pack([card('New fixture A',{materials:[{...m,unit:'м'}]})]),snapshot,E).rows[0].status,'conflict');
 assert.equal(planCardRecipes(pack([card('New fixture A')]),{...snapshot,storedCount:500},E).rows[0].status,'conflict');
});
