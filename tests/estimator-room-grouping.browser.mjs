// Reuses the authenticated, disposable PostgreSQL Estimator fixture.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';
export async function qualifyRoomGrouping({db,q,request,base,migration}){
 await db.query(migration('estimator_templates_v1_CANDIDATE.sql'));
 await db.query(migration('material_reference_prices_v1_CANDIDATE.sql'));
 const lead=(await q("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Rooms synthetic') RETURNING id",[randomUUID()]))[0].id;
 const mixedLead=(await q("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Room mains synthetic') RETURNING id",[randomUUID()]))[0].id;
 const old={type:'create',id:randomUUID(),requestKey:randomUUID(),name:'Legacy roomless',configuration:{tariff:'ECONOM',cards:{WC:{quantity:'1'}},config:{WC:{water:true,sewer:true,install:true}},includeMaterials:true,useFixedPrices:true}};
 const oldResp=await request('/api/estimator/templates',old);assert.equal(oldResp.status,200,oldResp.body.error);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const errors=[];
 const open=async width=>{
  const c=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  const auth=await c.request.post(base+'/api/login',{headers:{Origin:base},data:{login:'recovery-ci-owner',password:'synthetic-recovery-ci-password-123'}});assert.equal(auth.status(),200);
  const p=await c.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(base);await p.click('#menuToggle');const group=p.locator('details.nav-group').filter({has:p.locator('summary').getByText('Инструменты',{exact:true})});if(!await group.evaluate(x=>x.open))await group.locator('summary').click();await p.click('[data-tab="estimator"]');await p.locator('[data-pw-pick="WASH"]').waitFor();assert.equal(await p.locator('[data-room-start],[data-room-assign]').count(),0);return {c,p};
 };
 const choose=async(p,which,qty)=>{
  await p.check('[data-pw-pick="WASH"]');await p.fill('[data-pw-qty="WASH"]',String(qty));await p.click('[data-pw-next]');await p.locator('#pwConfig').waitFor();await p.locator('[data-pw-actions="WASH"] details summary').click();await p.fill('[name="pwInstallPrice_WASH"]','10000');
 };
 const selectLabel=async(p,label)=>{const select=p.locator('[data-room-select]');const value=await select.locator('option').evaluateAll((xs,n)=>xs.find(x=>x.textContent.trim().startsWith(n))?.value,label);assert.ok(value,label);await select.selectOption(value);};
 const layout=async p=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 try{
  const {c,p}=await open(375);
  await choose(p,'',3);
  assert.equal(await p.locator('[data-room-assign^="fixture:WASH:"]').count(),3);
  await p.selectOption('[data-room-assign="fixture:WASH:0"]','room-kitchen');
  await p.selectOption('[data-room-assign="fixture:WASH:1"]','room-bath');
  await p.selectOption('[data-room-assign="fixture:WASH:2"]','room-bath');
  await p.click('[data-pw-prev]');assert.equal(await p.locator('[data-room-assign]').count(),0);await p.click('[data-pw-next]');
  assert.equal(await p.locator('[data-room-assign="fixture:WASH:0"]').inputValue(),'room-kitchen');
  assert.equal(await p.locator('[data-room-assign="fixture:WASH:2"]').inputValue(),'room-bath');
  assert.match(await p.locator('[data-pw-actions="WASH"] h3').innerText(),/× 3/);
  await layout(p);
  const savedTemplate=p.waitForResponse(r=>r.url().endsWith('/api/estimator/templates')&&r.request().method()==='POST');p.once('dialog',d=>d.accept('Room template'));await p.click('[data-template-action="create"]');
  const tr=await savedTemplate;assert.equal(tr.status(),200,(await tr.json()).error);
  const item=(await tr.json()).item;assert.equal(item.configuration.roomPlan.rooms.length,2);assert.equal(item.configuration.roomPlan.rooms.find(r=>r.name==='Ванная').configuration.cards.WASH.quantity,'2');
  const oldAfter=(await request('/api/estimator/templates')).body.items.find(x=>x.id===old.id);assert.deepEqual(oldAfter,oldResp.body.item);
  await p.click('[data-pw-calculate]');await p.locator('#pwPriceEditor').waitFor();
  assert.equal(await p.locator('[data-room-result]').count(),2);await layout(p);
  const totals=await p.evaluate(()=>plumbingUI.roomModule.roomQuoteDetails(plumbingWizard.roomResult).map(x=>({name:x.name,total:x.totalAMD})));
  assert.equal(totals.length,2);assert.notEqual(totals[0].total,totals[1].total);
  await p.selectOption('#estimatorLeadId',String(lead));await p.click('[data-estimator-bind]');await p.click('[data-act="estimate_create"] button');
  await p.click('[data-pw-add]');await p.locator('#pwPriceEditor').waitFor({state:'detached'});
  const relink=p.locator('#estimateDraftEditor .estimate-relink-choice input').first();
  const size=await relink.boundingBox();assert.equal(size.width,20);assert.equal(size.height,20);
  const saveRoute='**/api/estimates/save';
  await p.route(saveRoute,route=>route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'Проверка ошибки сохранения'})}));
  const draftsBefore=await p.locator('#estimateDraftEditor input[name^="estDescription_"]').count();
  await p.click('#estimateDraftEditor button[type=submit]');
  await p.locator('[data-estimate-save-feedback]').filter({hasText:'Не сохранено:'}).waitFor();
  assert.match(await p.locator('[data-estimate-save-feedback]').innerText(),/Проверка ошибки сохранения/);
  assert.equal(await p.locator('#estimateDraftEditor input[name^="estDescription_"]').count(),draftsBefore);
  await p.unroute(saveRoute);
  const sr=p.waitForResponse(r=>r.url().endsWith('/api/estimates/save'));await p.click('#estimateDraftEditor button[type=submit]');const response=await sr;assert.equal(response.status(),200,(await response.json()).error);
  await p.locator('[data-estimate-save-feedback]').filter({hasText:'Смета сохранена:'}).waitFor();
  console.log('ESTIMATE_SAVE_INLINE_FAILURE_RETRY_AND_CHECKBOX_PASS');
  const read=(await request('/api/estimates?leadId='+lead)).body;
  assert.equal(read.calculationBatches.length,2);assert.deepEqual(read.calculationBatches.map(b=>b.inputSnapshot.roomAllocation.name),['Кухня','Ванная']);
  assert.equal(read.calculationBatches[1].inputSnapshot.cards.WASH.quantity,'2');
  await c.close();
  const second=await open(390),p2=second.p;
  await p2.click('.estimator-lead-chooser summary');await p2.selectOption('#estimatorLeadId',String(lead));await p2.click('[data-estimator-bind]');await p2.locator('#estimateDraftEditor').waitFor({state:'attached'});
  const draft=p2.locator('.plumbing-draft-expander');if(!await draft.evaluate(x=>x.open))await draft.locator('summary').first().click();
  const restore=p2.locator('[data-estimate-restore-input]').first();await restore.locator('..').locator('summary').click();p2.once('dialog',d=>d.accept());await restore.click();
  await p2.locator('[data-room-assign="fixture:WASH:2"]').waitFor();assert.equal(await p2.locator('[data-room-assign="fixture:WASH:2"]').inputValue(),'room-bath');
  await layout(p2);
  await p2.click('[data-template-action="list"]');const apply=p2.locator('[data-template-action="apply"][data-template-id="'+item.id+'"]');p2.once('dialog',d=>d.accept());await apply.click();await p2.locator('[data-room-assign="fixture:WASH:2"]').waitFor();assert.equal(await p2.locator('[data-room-assign="fixture:WASH:2"]').inputValue(),'room-bath');
  await layout(p2);await second.c.close();
  console.log('ROOM_GROUPING_BROWSER_375_390_TEMPLATE_AND_NATIVE_ESTIMATE_SAVE_REOPEN_PASS');
  // The same mobile path now uses the existing COMBINED_V1 writer for mains.
  const third=await open(390),p3=third.p;
  const addPipe=async(system,length)=>{
   const section=p3.locator('[data-magistrals]');if(!await section.evaluate(x=>x.open))await section.locator('summary').click();
   const load=p3.locator('[data-mag-load]');if(!await p3.locator('[data-mag-material]').count())await load.click();
   await p3.locator('[data-mag-material]').waitFor();await p3.selectOption('[data-mag-system]',system);
   await p3.selectOption('[data-mag-material]','MAT-2026-0005');await p3.fill('[data-mag-length]',length);await p3.fill('[data-mag-price]','700');
   await p3.click('[data-mag-add]');assert.equal(await p3.locator('[data-mag-error]').isVisible(),false,await p3.locator('[data-mag-error]').innerText());
  };
  await addPipe('COLD_WATER','0.3');await addPipe('HOT_WATER','0.2');
  await p3.click('[data-pw-next]');await p3.locator('#pwConfig').waitFor();
  await p3.selectOption('[data-room-assign="mains:0"]','room-kitchen');
  await p3.selectOption('[data-room-assign="mains:1"]','room-bath');
  await p3.click('[data-pw-calculate]');await p3.locator('#combinedQuoteEditor').waitFor();
  assert.equal(await p3.locator('[data-room-result]').count(),3);
  const detail=await p3.evaluate(()=>plumbingUI.roomModule.roomQuoteDetails(plumbingWizard.roomResult));
  assert.equal(detail.find(a=>a.id==='shared').entries.find(e=>e.name==='Клипса 20').quantity,'2.000');
  await layout(p3);
  await p3.selectOption('#estimatorLeadId',String(mixedLead));await p3.click('[data-estimator-bind]');await p3.click('[data-act="estimate_create"] button');
  await p3.click('[data-combined-add]');await p3.locator('#combinedQuoteEditor').waitFor({state:'detached'});
  const mr=p3.waitForResponse(r=>r.url().endsWith('/api/estimates/save'));await p3.click('#estimateDraftEditor button[type=submit]');const mresponse=await mr;assert.equal(mresponse.status(),200,(await mresponse.json()).error);
  const mixed=(await request('/api/estimates?leadId='+mixedLead)).body;
  assert.equal(mixed.calculationBatches.length,1);assert.equal(mixed.calculationBatches[0].mode,'COMBINED_V1');
  const stored=mixed.calculationBatches[0].inputSnapshot;assert.equal(stored.plumbingInputs.magistrals.length,2);assert.equal(stored.roomGrouping.rooms.length,2);assert.equal(stored.roomGrouping.details.length,3);
  assert.equal(stored.rows.find(r=>r.description==='Клипса 20').quantity,'2.000');
  await third.c.close();
  // Stale legacy template input cannot overwrite a new grouped configuration.
  const stale=await request('/api/estimator/templates',{type:'update',id:item.id,revision:item.revision,requestKey:randomUUID(),name:item.name,configuration:old.configuration});assert.equal(stale.status,409);
  const still=(await request('/api/estimator/templates')).body.items.find(x=>x.id===item.id);assert.deepEqual(still,item);
  // Real browser -> existing writer, four systems and selected canonical material.
  await db.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,status,origin,system_code,product_type) VALUES ('MAT-2099-9701','Труба канализационная Ø110','м','active','SYNTHETIC_CI','SEWER','PIPE'),('MAT-2099-9702','Теплоизоляция 22/4 синяя','м','active','SYNTHETIC_CI',NULL,'INSULATION')");
  const insLead=(await q("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Insulation synthetic') RETURNING id",[randomUUID()]))[0].id;
  const materialRows=['Муфта 110 синтетическая','Патрубок 110 синтетический','Тройник 110 синтетический','Угольник 110 синтетический'].map((name,i)=>({material_id:'MAT-2099-'+(9710+i),name,base_unit:'шт'}));
  for(const m of materialRows)await db.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,status,origin,system_code,product_type) VALUES($1,$2,$3,'active','SYNTHETIC_CI','SEWER','FITTING')",[m.material_id,m.name,m.base_unit]);
  const packet={version:1,operation:'cards.create',rows:[{displayName:'Synthetic riser tap',category:'SANITARY',unit:'шт',supportsInstall:true,supportsWater:false,supportsSewer:false,waterPoints:0,sewerPoints:0,materials:materialRows.map(x=>({materialId:x.material_id,name:x.name,unit:x.base_unit,quantity:'1',section:'Канализация'}))}]};
  const preview=await request('/api/estimator/cards/recipes/import/preview',{packet});assert.equal(preview.status,200,preview.body.error);assert.equal(preview.body.counts.new,1);
  const imported=await request('/api/estimator/cards/recipes/import/confirm',{packet,selected:[0],previewDigest:preview.body.previewDigest});assert.equal(imported.status,200,imported.body.error);
  const customKey=imported.body.receipt.inserted[0].entityId,customPick=customKey.toUpperCase();
  assert.notEqual(customKey,customPick);
  const fourth=await open(375),p4=fourth.p;
  await p4.click('[data-pw-domain="heating"]');
  assert.equal(await p4.evaluate(()=>Boolean(document.querySelector('[data-pw-domain-panel="heating"]').compareDocumentPosition(document.querySelector('[data-magistrals]'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
  await p4.click('[data-pw-domain="plumbing"]');await p4.selectOption('[name="pwTariff"]','STANDARD_PLUS');
  await p4.check('[data-pw-pick="'+customPick+'"]');await p4.check('[data-pw-pick="WC"]');
  const section=p4.locator('[data-magistrals]');if(!await section.evaluate(x=>x.open))await section.locator('summary').click();
  await p4.locator('[data-mag-load]').click();await p4.locator('[data-mag-material]').waitFor();
  for(const [system,materialId,length,price,mode,insLength,insMaterial] of [
   ['SEWER','MAT-2099-9701','12','3000','after','',''],
   ['COLD_WATER','MAT-2026-0005','2','500','during','1','MAT-2099-9702'],
   ['HOT_WATER','MAT-2026-0005','2','500','after','',''],
   ['HEATING','MAT-2026-0005','2','500','during','','']
  ]){
   await p4.selectOption('[data-mag-system]',system);await p4.selectOption('[data-mag-material]',materialId);
   await p4.selectOption('[data-mag-mount]','suspended');
   await p4.fill('[data-mag-length]',length);await p4.fill('[data-mag-price]',price);await p4.check('[data-mag-insulate]');
   await p4.selectOption('[data-mag-ins-mode]',mode);await p4.fill('[data-mag-ins-length]',insLength);
   if(insMaterial)await p4.selectOption('[data-mag-ins-material]',insMaterial);
   await p4.click('[data-mag-add]');assert.equal(await p4.locator('[data-mag-error]').isVisible(),false,await p4.locator('[data-mag-error]').innerText());
  }
  await p4.click('[data-pw-next]');await p4.locator('#pwConfig').waitFor();await layout(p4);
  await p4.locator('[data-pw-actions="'+customPick+'"] details summary').click();await p4.fill('[name="pwInstallPrice_'+customPick+'"]','20000');
  await p4.selectOption('[data-room-assign="fixture:'+customPick+':0"]','room-bath');
  await p4.selectOption('[data-room-assign="fixture:WC:0"]','room-bath');
  await p4.selectOption('[data-room-assign="mains:0"]','shared');
  await p4.selectOption('[data-room-assign="mains:1"]','room-kitchen');
  await p4.selectOption('[data-room-assign="mains:2"]','room-bath');
  await p4.selectOption('[data-room-assign="mains:3"]','room-bath');
  const insTr=p4.waitForResponse(r=>r.url().endsWith('/api/estimator/templates')&&r.request().method()==='POST');p4.once('dialog',d=>d.accept('Insulation template'));await p4.click('[data-template-action="create"]');
  const insTResponse=await insTr;assert.equal(insTResponse.status(),200,(await insTResponse.json()).error);const insTemplate=(await insTResponse.json()).item;assert.equal(insTemplate.configuration.roomPlan.version,2);
  await p4.click('[data-pw-calculate]');await p4.locator('#combinedQuoteEditor').waitFor();
  const insDetails=await p4.evaluate(()=>plumbingUI.roomModule.roomQuoteDetails(plumbingWizard.roomResult));
  const sewerWork=insDetails.find(a=>a.id==='shared').entries.find(r=>r.name.includes('Изоляция магистрали'));assert.equal(sewerWork.quantity,'12.000');assert.equal(sewerWork.price,'1000');
  assert.match(await p4.locator('[data-plumbing-wizard]').innerText(),/Материал изоляции не выбран/);
  assert.match(await p4.locator('[data-plumbing-wizard]').innerText(),/Крепления подвесного монтажа не рассчитаны/);
  await layout(p4);
  await p4.selectOption('#estimatorLeadId',String(insLead));await p4.click('[data-estimator-bind]');await p4.click('[data-act="estimate_create"] button');
  await p4.click('[data-combined-add]');await p4.locator('#combinedQuoteEditor').waitFor({state:'detached'});
  const isr=p4.waitForResponse(r=>r.url().endsWith('/api/estimates/save'));await p4.click('#estimateDraftEditor button[type=submit]');const insSave=await isr;assert.equal(insSave.status(),200,(await insSave.json()).error);
  const resultIns=(await request('/api/estimates?leadId='+insLead)).body;
  const insStored=resultIns.calculationBatches[0].inputSnapshot;
  const savedCustom=resultIns.lines.find(l=>l.calculation?.cardKey===customKey);
  assert.equal(savedCustom.unitPriceAMD,'20000');assert.equal(savedCustom.quantity,'1.000');
  assert.ok(insStored.rows.some(r=>r.cardKey===customPick&&r.sourceAction==='FIXTURE_INSTALL'));
  assert.ok(materialRows.every(m=>insStored.rows.some(r=>r.materialId===m.material_id)));
  console.log('CUSTOM_CARD_CANONICAL_RECIPE_MIXED_MAGISTRALS_PG_SAVE_PASS');
  assert.ok(insStored.plumbingInputs.magistrals.every(r=>r.mount==='suspended'));
  assert.equal(insStored.rows.filter(r=>r.sourceAction==='MAGISTRAL_INSTALL'&&r.description.endsWith(' · подвесной')).length,4);
  const insRows=insStored.rows.filter(r=>r.sourceAction==='MAGISTRAL_INSULATION');
  assert.equal(insRows.length,4);assert.equal(insRows.find(r=>r.description.includes('Канализация')).totalAMD,'12000.000');
  assert.equal(insStored.rows.find(r=>r.materialId==='MAT-2099-9702').quantity,'1.000');
  await p4.click('[data-template-action="list"]');p4.once('dialog',d=>d.accept());await p4.click('[data-template-action="apply"][data-template-id="'+insTemplate.id+'"]');
  await p4.locator('[data-room-assign="mains:0"]').waitFor();
  assert.equal(await p4.evaluate(()=>plumbingWizard.magistrals.filter(m=>m.insulationMode).length),4);
  await p4.locator('[data-mag-edit="0"]').click();assert.equal(await p4.locator('[data-mag-insulate]').isChecked(),true);
  assert.equal(await p4.locator('[data-mag-mount]').inputValue(),'suspended');
  await fourth.c.close();
  console.log('MAGISTRAL_INSULATION_FOUR_SYSTEMS_BROWSER_POSTGRES_SAVE_TEMPLATE_REOPEN_PASS');
  assert.deepEqual(errors,[]);
  console.log('ROOM_GROUPING_COMBINED_MAINS_POOLED_PG_SAVE_AND_STALE_TEMPLATE_DENY_PASS');
 }finally{await browser.close();}
}
