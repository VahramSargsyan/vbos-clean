// Invoked by the existing isolated PG17 Estimator fixture with MAGISTRALS_ONLY=1.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';
import {normalizeMaterialLookup} from '../material-catalog-contract.mjs';
export async function qualifyMagistrals({db,q,request,base,migration,estimateId,sewerPipes,otherPipes,v2Materials,materials}){
 const hot='MAT-2026-0005',sewer=sewerPipes.find(x=>x.name.endsWith('Ø110')).material_id,sewer50=sewerPipes.find(x=>x.name.endsWith('Ø50')).material_id,future='MAT-2099-9991';
 const h32=materials.find(x=>x.name==='Труба 32').material_id,h40=v2Materials.find(x=>x.name==='Труба отопления Ø40').material_id,h50=v2Materials.find(x=>x.name==='Труба отопления Ø50').material_id;
 const byName=name=>[...materials,...v2Materials,...otherPipes,...sewerPipes].find(x=>x.name===name)?.material_id;

 await db.query(migration('estimator_templates_v1_CANDIDATE.sql'));
 await db.query(migration('material_reference_prices_v1_CANDIDATE.sql'));
 const insert=async(id,name,system)=>db.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,system_code,product_type,status,origin) VALUES($1,$2,'м',$3,'PIPE','active','SYNTHETIC_CI')",[id,name,system]);
 await insert(future,'Труба Ø42','COLD_WATER');
 const price=async(name,amt)=>db.query("INSERT INTO public.mvp_estimator_material_reference_prices(name,unit,name_key,unit_key,price_amd) VALUES($1,'м',$2,$3,$4) ON CONFLICT(name_key,unit_key) DO UPDATE SET price_amd=excluded.price_amd,revision=mvp_estimator_material_reference_prices.revision+1",[name,normalizeMaterialLookup(name),normalizeMaterialLookup('м'),amt]);
 await price('Труба Ø20',500);
 const originalHistory=await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[estimateId]);
 const originalLines=await q('SELECT * FROM public.mvp_estimate_lines WHERE estimate_id=$1 ORDER BY position',[estimateId]);
 const old={id:randomUUID(),type:'create',requestKey:randomUUID(),name:'Old template',configuration:{cards:{WC:{quantity:'1'}},config:{WC:{water:true,sewer:true,install:true}},tariff:'ECONOM',includeMaterials:true,useFixedPrices:true}};
 const oldSaved=await request('/api/estimator/templates',old);assert.equal(oldSaved.status,200,oldSaved.body.error);
 assert.equal(oldSaved.body.item.configuration.magistrals,undefined);
 const oldHeat={id:randomUUID(),type:'create',requestKey:randomUUID(),name:'Old heating routes',configuration:{cards:{},config:{},tariff:'ECONOM',includeMaterials:true,useFixedPrices:true,heatSelection:{routes:true},heatConfig:{routes:{'20_external':{meters:'1.5',corners90:'1',corners45:'0',beams:'1'},'32_hidden':{meters:'0.75',corners90:'0',corners45:'0',beams:'0'}}}}};
 const oldHeatSaved=await request('/api/estimator/templates',oldHeat);assert.equal(oldHeatSaved.status,200,oldHeatSaved.body.error);
 const lead=(await q("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Magistrals synthetic') RETURNING id",[randomUUID()]))[0].id;
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 const errors=[];
 const open=async(viewport,isMobile=false)=>{
  const c=await browser.newContext({viewport,isMobile,hasTouch:isMobile});
  const auth=await c.request.post(base+'/api/login',{headers:{Origin:base},data:{login:'recovery-ci-owner',password:'synthetic-recovery-ci-password-123'}});assert.equal(auth.status(),200);
  const p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(base);await p.click('#menuToggle');const group=p.locator('details.nav-group').filter({has:p.locator('summary').getByText('Инструменты',{exact:true})});if(!await group.evaluate(x=>x.open))await group.locator('summary').click();await p.click('[data-tab="estimator"]');await p.locator('[data-pw-pick="WC"]').waitFor();return {c,p};
 };
 const add=async(p,system,id,length,rate,mount='external',c90='0',c45='0',beams='0')=>{
  await p.selectOption('[data-mag-system]',system);await p.selectOption('[data-mag-material]',id);await p.fill('[data-mag-length]',length);await p.fill('[data-mag-price]',rate);await p.selectOption('[data-mag-mount]',mount);await p.fill('[data-mag-90]',c90);await p.fill('[data-mag-45]',c45);await p.fill('[data-mag-beams]',beams);await p.click('[data-mag-add]');assert.equal(await p.locator('[data-mag-error]').isVisible(),false,await p.locator('[data-mag-error]').innerText());
 };
 const section=(p,key)=>p.locator('[data-combined-result-section="'+key+'"]');
 const openSection=async(p,key)=>{const el=section(p,key);if(!await el.evaluate(x=>x.open))await el.locator('summary').click();};
 const resultLayout=async p=>{
  const keys=['works','sewer','plumbing','heating'];
  assert.deepEqual(await p.locator('[data-combined-result-section]').evaluateAll(xs=>xs.map(x=>x.dataset.combinedResultSection)),keys);
  for(const key of keys)await openSection(p,key);
  const names=await p.locator('#combinedQuoteEditor input[name^="combinedPrice_"]').evaluateAll(xs=>xs.map(x=>Number(x.name.slice('combinedPrice_'.length))));
  assert.deepEqual(names.sort((a,b)=>a-b),names.map((_,i)=>i));
  assert.equal(await section(p,'works').locator('.combined-result-row').filter({hasText:'Монтаж магистрали'}).count(),6);
  for(const key of ['sewer','plumbing','heating'])assert.equal(await section(p,key).locator('.combined-result-row').filter({hasText:'Монтаж магистрали'}).count(),0);
  const exact=(key,name)=>section(p,key).locator('.combined-result-row').filter({has:p.locator('strong').getByText(name,{exact:true})});
  for(const name of ['Труба канализационная Ø110','Угольник Ø110 45°','Угольник 110 110 90°'])assert.equal(await exact('sewer',name).count(),1,name);
  for(const name of ['Труба Ø20','Дюбель-гвоздь 6×37','Перфолента'])assert.equal(await exact('plumbing',name).count(),1,name);
  for(const name of ['Труба 32','Труба отопления Ø40','Труба отопления Ø50','Клипса 32'])assert.equal(await exact('heating',name).count(),1,name);
  assert.match(await exact('plumbing','Дюбель-гвоздь 6×37').innerText(),/Общее для сантехники и отопления/);
  assert.equal(await exact('sewer','Гофра Ø110').count(),1,'legacy recipe provenance');
  assert.equal(await exact('plumbing','Шланг 45 см').count(),1,'legacy recipe provenance');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('.combined-result-row')].every(r=>r.scrollWidth<=r.clientWidth+1)));
  const totals=await p.evaluate(()=>{
   const n=s=>Number(s.replace(/[^\d,.-]/g,'').replace(',','.'))||0;
   const sum=key=>[...document.querySelectorAll('[data-combined-result-section="'+key+'"] .combined-result-total')].reduce((a,x)=>a+n(x.textContent),0);
   return {global:[...document.querySelectorAll('.combined-result .plumbing-summary-box strong')].map(x=>n(x.textContent)),work:sum('works'),material:sum('sewer')+sum('plumbing')+sum('heating')};
  });
  assert.ok(Math.abs(totals.global[0]-totals.work)<0.0001);assert.ok(Math.abs(totals.global[1]-totals.material)<0.0001);assert.ok(Math.abs(totals.global[2]-totals.work-totals.material)<0.0001);
  return totals.global;
 };
 const dialog=async(p,selector,answers)=>{
  let i=0;const handle=async d=>{const a=answers[i++];if(a===false)await d.dismiss();else await d.accept(typeof a==='string'?a:undefined);};
  p.on('dialog',handle);try{await p.click(selector);await p.waitForTimeout(400);}finally{p.off('dialog',handle);}assert.equal(i,answers.length);
 };
 try{
  const {c,p}=await open({width:390,height:844},true);
  await p.check('[data-pw-pick="WC"]');
  await p.click('[data-magistrals] summary');await p.click('[data-mag-load]');await p.locator('[data-mag-material]').waitFor();
  assert.ok(await p.locator('[data-mag-material] option[value="'+sewer+'"]').count());
  assert.ok(await p.locator('[data-mag-material] option[value="'+sewer50+'"]').count());
  assert.equal(await p.locator('[data-mag-material] option[value="'+hot+'"]').count(),0);
  await p.selectOption('[data-mag-system]','COLD_WATER');
  assert.equal(await p.locator('[data-mag-material] option[value="'+future+'"]').count(),0);
  assert.equal(await p.locator('[data-mag-material] option[value="'+sewer+'"]').count(),0);
  assert.equal(await p.locator('[data-mag-material] option[value="'+sewer50+'"]').count(),0);
  await p.selectOption('[data-mag-system]','HOT_WATER');assert.equal(await p.locator('[data-mag-material] option[value="'+sewer+'"]').count(),0);assert.equal(await p.locator('[data-mag-material] option[value="'+sewer50+'"]').count(),0);assert.equal(await p.locator('[data-mag-material] option[value="'+future+'"]').count(),0);
  const labels=async system=>{await p.selectOption('[data-mag-system]',system);return p.locator('[data-mag-material] option').evaluateAll(xs=>xs.slice(1).map(x=>Number(x.textContent.match(/Ø(\d+)/)?.[1])));};
  for(const system of ['COLD_WATER','HOT_WATER','HEATING'])assert.deepEqual(await labels(system),[20,25,32,40,50]);
  assert.deepEqual(await labels('SEWER'),[32,40,50,110]);
  await add(p,'COLD_WATER',hot,'2.5','1200','external','1','0','1');
  await add(p,'HOT_WATER',hot,'1.25','0','hidden','0','1','1');
  await add(p,'SEWER',sewer,'4','100','hidden','1','2','1');
  await p.click('[data-mag-edit="2"]');await p.fill('[data-mag-length]','3');await p.click('[data-mag-add]');
  await add(p,'HEATING',h32,'2','400','external','2','1','1');
  await add(p,'HEATING',h40,'1','0','external','1','0','1');
  await add(p,'HEATING',h50,'2','250','hidden','0','2','0');
  await add(p,'SEWER',sewer50,'1','50');await p.click('[data-mag-remove="6"]');
  for(const [idx,finalLength] of [[0,'2.5'],[1,'1.25'],[3,'2']]){
   await p.click('[data-mag-edit="'+idx+'"]');await p.fill('[data-mag-length]','5');await p.click('[data-mag-add]');
   assert.match(await p.locator('[data-magistrals] article').nth(idx).innerText(),/5 м/);
   await p.click('[data-mag-edit="'+idx+'"]');await p.fill('[data-mag-length]',finalLength);await p.click('[data-mag-add]');
  }
  for(const [system,id] of [['COLD_WATER',hot],['HOT_WATER',hot],['HEATING',h40]]){
   await add(p,system,id,'0.5','0');assert.equal(await p.locator('[data-mag-remove]').count(),7);
   await p.click('[data-mag-remove="6"]');assert.equal(await p.locator('[data-mag-remove]').count(),6);
  }
  assert.equal(await p.locator('[data-mag-edit]').count(),6);
  await p.click('[data-pw-domain="heating"]');
  assert.equal(await p.locator('[data-magistrals]').isVisible(),true);
  await p.check('[data-heat-row-pick="COLLECTOR"] [data-heat-pick]');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.click('[data-pw-next]');await p.locator('#pwConfig').waitFor();
  assert.equal(await p.locator('[data-heating-diameter]').count(),0);assert.equal(await p.locator('[data-magistrals]').count(),1);
  const saved=p.waitForResponse(r=>r.url().endsWith('/api/estimator/templates')&&r.request().method()==='POST');await dialog(p,'[data-template-action="create"]',['Magistrals template']);assert.equal((await saved).status(),200);
  let templates=(await request('/api/estimator/templates')).body.items;
  const item=templates.find(x=>x.name==='Magistrals template');assert.equal(item.configuration.magistrals.length,6);assert.ok(item.configuration.magistrals.every(x=>!Object.hasOwn(x,'installPrice')));
  // Verify all tariffs with the same wizard inputs rather than a recreated draft.
  for(const [i,tariff] of ['STANDARD_PLUS','VIP','ECONOM'].entries()){
   if(i){await p.click('[data-pw-edit]');await p.click('[data-pw-prev]');await p.selectOption('[name="pwTariff"]',tariff);await p.click('[data-pw-next]');}
   await p.click('[data-pw-calculate]');await p.locator('#combinedQuoteEditor').waitFor();
   const totals=await resultLayout(p);assert.equal(totals[2],{ECONOM:58725,STANDARD_PLUS:71725,VIP:84725}[tariff]);console.log('COMPACT_RESULT_'+tariff+'_TOTALS',JSON.stringify(totals));
   const work=p.locator('.plumbing-price-line').filter({hasText:'Монтаж магистрали'});
   assert.equal(await work.count(),6);assert.deepEqual(await work.locator('input').evaluateAll(xs=>xs.map(x=>x.value)),['1200','0','100','400','0','250']);
   const material=p.locator('.plumbing-price-line').filter({has:p.locator('strong').getByText('Труба Ø20',{exact:true})});
   assert.equal(await material.count(),1);assert.match(await material.innerText(),/4[,.]25/);
   assert.equal(await material.locator('input').inputValue(),'500');
   assert.equal(await p.locator('.plumbing-price-line').filter({has:p.locator('strong').getByText('Труба канализационная Ø110',{exact:true})}).locator('input').inputValue(),'');
  }
  const heatingRoute=section(p,'works').locator('.combined-result-row').filter({hasText:'Монтаж магистрали · Отопление'}).first().locator('input');
  const sharedPrice=section(p,'plumbing').locator('.combined-result-row').filter({has:p.locator('strong').getByText('Труба Ø20',{exact:true})}).locator('input');
  const pending=section(p,'works').locator('input[placeholder^="от "]');
  assert.equal(await pending.count(),1);assert.equal(await pending.inputValue(),'');const minimum=(await pending.getAttribute('placeholder')).slice(3),pendingName=await pending.getAttribute('name');
  await heatingRoute.fill('401');await sharedPrice.fill('550');
  await section(p,'works').locator('summary').click();await section(p,'plumbing').locator('summary').click();
  assert.equal(await heatingRoute.inputValue(),'401');assert.equal(await sharedPrice.inputValue(),'550');
  assert.equal(await section(p,'sewer').evaluate(x=>x.open),true);assert.equal(await section(p,'heating').evaluate(x=>x.open),true);
  await p.check('[name="confirmFromPrices"]');await p.click('[data-combined-reprice]');
  assert.equal(await section(p,'works').evaluate(x=>x.open),false);assert.equal(await section(p,'plumbing').evaluate(x=>x.open),false);
  assert.equal(await section(p,'sewer').evaluate(x=>x.open),true);assert.equal(await section(p,'heating').evaluate(x=>x.open),true);
  assert.equal(await heatingRoute.inputValue(),'401');assert.equal(await sharedPrice.inputValue(),'550');
  assert.equal(await section(p,'works').locator('[name="'+pendingName+'"]').inputValue(),minimum);
  await openSection(p,'works');await openSection(p,'plumbing');const repriced=await resultLayout(p);assert.equal(repriced[2],58939.5);console.log('COMPACT_RESULT_REPRICED_TOTALS',JSON.stringify(repriced));
  if(process.env.COMPACT_RESULT_SCREENSHOT_DIR)await p.locator('.combined-result').screenshot({path:process.env.COMPACT_RESULT_SCREENSHOT_DIR+'/compact-mobile.png'});
  // Leave edited rows collapsed during transfer: native details must not disable/omit their fields.
  await section(p,'works').locator('summary').click();await section(p,'plumbing').locator('summary').click();
  console.log('COMPACT_RESULT_MOBILE_COLLAPSE_REPRICE_FROM_SHARED_MATERIAL_PASS');
  await p.selectOption('#estimatorLeadId',String(lead));await p.click('[data-estimator-bind]');await p.click('[data-act="estimate_create"] button');
  await p.click('[data-combined-add]');await p.locator('#combinedQuoteEditor').waitFor({state:'detached'});
  const response=p.waitForResponse(r=>r.url().endsWith('/api/estimates/save'));await p.click('#estimateDraftEditor button[type=submit]');const result=await response;
  assert.equal(result.status(),200,(await result.json()).error);assert.equal(result.request().postDataJSON().type,'estimate_save');
  const newId=result.request().postDataJSON().payload.estimateId;
  const historic=await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[newId]);
  const snap=historic.at(-1).snapshot;const source=snap.calculationBatches[0].inputSnapshot;
  assert.equal(source.plumbingInputs.magistrals.length,6);assert.deepEqual(source.plumbingInputs.magistrals.map(r=>[r.system,r.mount,r.beams]),[['COLD_WATER','external','1'],['HOT_WATER','hidden','1'],['SEWER','hidden','1'],['HEATING','external','1'],['HEATING','external','1'],['HEATING','hidden','0']]);assert.equal(source.heatingSelection.collectors,1);assert.ok(Object.values(source.heatingConfig.routes).every(r=>Object.values(r).every(v=>Number(v)===0)));
  assert.equal(source.rows.filter(x=>x.sourceAction==='MAGISTRAL_INSTALL').reduce((n,x)=>n+Number(x.totalAMD),0),4602);
  assert.equal(source.rows.find(x=>x.materialId===hot).quantity,'4.250');
  assert.equal(String(source.rows.find(x=>x.materialId===hot).unitPriceAMD),'550');
  assert.equal(String(source.rows.find(x=>x.sourceAction==='MAGISTRAL_INSTALL'&&x.magistralIndex===3).unitPriceAMD),'401');
  assert.equal(String(source.rows.find(x=>x.sourceAction==='FIXTURE_INSTALL'&&x.cardKey==='WC').unitPriceAMD),minimum);
  assert.equal(source.rows.find(x=>x.materialId===sewer).unitPriceAMD,null);
  const qty=id=>source.rows.find(x=>x.materialId===id)?.quantity;
  assert.equal(qty(h32),'8.000');assert.equal(qty(h40),'1.000');assert.equal(qty(h50),'2.000');
  assert.equal(qty('MAT-2026-0028'),'10.000');assert.equal(qty('MAT-2026-0062'),'1.000');
  assert.equal(qty(byName('Угольник 32×32 90°')),'17.000');
  assert.equal(qty(byName('Угольник 40×40 90°')),'5.000');
  assert.equal(qty(byName('Угольник 50×50 45°')),'2.000');
  assert.equal(qty(byName('Клипса 32')),'8.000');assert.equal(qty(byName('Клипса 40')),'4.000');

  const back=await request('/api/estimates?leadId='+lead);assert.equal(back.status,200);assert.ok(back.body.lines.some(x=>x.description.includes('Монтаж магистрали')));
  await c.close();
  console.log('MAGISTRALS_BROWSER_MOBILE_ALL_TARIFFS_EDIT_DELETE_REAL_ESTIMATE_SAVE_PASS');
  await price('Труба Ø20',700);
  const second=await open({width:1280,height:800}),p2=second.p;
  // Reopen the actual saved draft in a second logged-in browser after catalog repricing.
  await p2.click('.estimator-lead-chooser summary');await p2.selectOption('#estimatorLeadId',String(lead));await p2.click('[data-estimator-bind]');
  await p2.locator('#estimateDraftEditor').waitFor({state:'attached'});
  const expander=p2.locator('.plumbing-draft-expander');if(!await expander.evaluate(x=>x.open))await expander.locator(':scope > summary').click();
  const reopened=await p2.locator('#estimateDraftEditor input[name^="estDescription_"]').evaluateAll(inputs=>inputs.map(x=>({description:x.value,price:x.form.elements.namedItem(x.name.replace('estDescription_','estPrice_')).value})));
  assert.equal(reopened.find(x=>x.description==='Труба Ø20').price,'550');
  assert.equal(reopened.filter(x=>x.description.includes('Монтаж магистрали')).length,6);
  await p2.click('[data-estimate-back]');
  await p2.click('[data-template-action="list"]');
  const apply='[data-template-action="apply"][data-template-id="'+item.id+'"]';
  await p2.locator(apply).waitFor();await dialog(p2,apply,[true]);await p2.locator('#pwConfig').waitFor();
  assert.equal(await p2.locator('[data-mag-remove]').count(),6);assert.equal(await p2.locator('[data-magistrals] article').filter({hasText:'0 AMD/м'}).count(),6);
  await p2.click('[data-pw-calculate]');await p2.locator('#combinedQuoteEditor').waitFor();
  assert.equal(await p2.locator('.plumbing-price-line').filter({has:p2.locator('strong').getByText('Труба Ø20',{exact:true})}).locator('input').inputValue(),'700');
  console.log('COMPACT_RESULT_DESKTOP_TOTALS',JSON.stringify(await resultLayout(p2)));
  if(process.env.COMPACT_RESULT_SCREENSHOT_DIR)await p2.locator('.combined-result').screenshot({path:process.env.COMPACT_RESULT_SCREENSHOT_DIR+'/compact-desktop.png'});
  const desktopPrice=section(p2,'plumbing').locator('.combined-result-row').filter({has:p2.locator('strong').getByText('Труба Ø20',{exact:true})}).locator('input');
  await desktopPrice.fill('701');await section(p2,'plumbing').locator('summary').click();await p2.click('[data-combined-reprice]');
  assert.equal(await section(p2,'plumbing').evaluate(x=>x.open),false);assert.equal(await desktopPrice.inputValue(),'701');
  assert.equal(await section(p2,'sewer').evaluate(x=>x.open),true);assert.equal(await section(p2,'heating').evaluate(x=>x.open),true);
  console.log('COMPACT_RESULT_DESKTOP_FOLDED_REPRICE_PASS');
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[newId]),historic);
  const archivedElbow=byName('Угольник 40×40 90°');
  await db.query("UPDATE public.mvp_material_identities SET status='archived' WHERE material_id=$1",[archivedElbow]);
  const badAccessory=await request('/api/estimator/templates',{type:'create',id:randomUUID(),requestKey:randomUUID(),name:'Archived accessory rejected',configuration:item.configuration});
  assert.equal(badAccessory.status,409,badAccessory.body.error);
  await p2.click('[data-template-action="list"]');
  await dialog(p2,apply,[true,true]);await p2.locator('#pwSelect').waitFor();
  assert.equal(await p2.locator('[data-mag-remove]').count(),5);
  assert.equal(await p2.locator('[data-magistrals] article').filter({hasText:'Труба отопления Ø40'}).count(),0);
  assert.deepEqual((await request('/api/estimator/templates')).body.items.find(x=>x.id===item.id),item);
  await db.query("UPDATE public.mvp_material_identities SET status='active' WHERE material_id=$1",[archivedElbow]);
  await p2.click('[data-template-action="list"]');await dialog(p2,apply,[true]);await p2.locator('#pwConfig').waitFor();await p2.click('[data-pw-calculate]');await p2.locator('#combinedQuoteEditor').waitFor();
  await db.query("UPDATE public.mvp_material_identities SET status='archived' WHERE material_id=$1",[sewer]);
  const forbidden=await request('/api/estimator/templates',{type:'create',id:randomUUID(),requestKey:randomUUID(),name:'Archived rejected',configuration:item.configuration});
  assert.equal(forbidden.status,409,forbidden.body.error);
  await p2.click('[data-template-action="list"]');
  await dialog(p2,apply,[true,false]);assert.ok(await p2.locator('#combinedQuoteEditor').count());
  await dialog(p2,apply,[true,true]);await p2.locator('#pwSelect').waitFor();
  assert.equal(await p2.locator('[data-mag-remove]').count(),5);
  assert.deepEqual((await request('/api/estimator/templates')).body.items.find(x=>x.id===item.id),item);
  const oldApply='[data-template-action="apply"][data-template-id="'+old.id+'"]';
  await p2.click('[data-template-action="list"]');await dialog(p2,oldApply,[true]);await p2.locator('#pwConfig').waitFor();
  assert.equal(await p2.locator('[data-mag-remove]').count(),0);
  const oldHeatApply='[data-template-action="apply"][data-template-id="'+oldHeat.id+'"]';
  await p2.click('[data-template-action="list"]');await dialog(p2,oldHeatApply,[true]);await p2.locator('#pwConfig').waitFor();
  assert.equal(await p2.locator('[data-mag-remove]').count(),2);assert.equal(await p2.locator('[data-heating-diameter]').count(),0);
  await p2.click('[data-pw-calculate]');await p2.locator('#combinedQuoteEditor').waitFor();
  assert.equal(await p2.locator('.plumbing-price-line').filter({has:p2.locator('strong').getByText('Труба Ø20',{exact:true})}).locator('input').inputValue(),'700');
  assert.deepEqual((await request('/api/estimator/templates')).body.items.find(x=>x.id===oldHeat.id),oldHeatSaved.body.item);
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[estimateId]),originalHistory);
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_lines WHERE estimate_id=$1 ORDER BY position',[estimateId]),originalLines);
  assert.deepEqual(errors,[]);
  await second.c.close();
  console.log('MAGISTRALS_BROWSER_DESKTOP_TEMPLATE_CURRENT_PRICE_ZERO_RATE_ARCHIVE_CONFIRM_HISTORY_PASS');
  return {lead,newId,item,originalHistory,historic};
 }finally{await browser.close();}
}

// Owner-acceptance correction: targeted UI regression on the same disposable
// fixture. No repeat of template/archive/full combined writer qualification.
export async function qualifyCompactAllModes({db,q,request,base,migration,sewerPipes,estimateId}){
 const {calculatePlumbingEstimateBatch,plumbingQuoteRows,plumbingApplyQuotePrices,summarizePlumbingEstimateBatch}=await import('../public/estimate-material-pricing.mjs');
 await db.query(migration('material_reference_prices_v1_CANDIDATE.sql'));
 await db.query("INSERT INTO public.mvp_estimator_material_reference_prices(name,unit,name_key,unit_key,price_amd) VALUES($1,'м',$2,$3,500)",['Труба Ø20',normalizeMaterialLookup('Труба Ø20'),normalizeMaterialLookup('м')]);
 const lead=(await q("INSERT INTO public.mvp_leads(request_key,title) VALUES($1,'Compact grouping synthetic') RETURNING id",[randomUUID()]))[0].id;
 const oldHistory=await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[estimateId]);
 const catalog=(await request('/api/estimator/cards?materialPrices=1')).body,pricebook=(await request('/api/estimator/pricebook')).body;
 assert.equal(catalog.ready,true);
 const source=calculatePlumbingEstimateBatch({tariff:'ECONOM',cards:[{cardKey:'WC',quantity:1,water:true,sewer:true,install:true}],cardCatalog:catalog.items,materialQuotePrices:catalog.materialQuotePrices,pricebook:{profiles:pricebook.profiles,rules:pricebook.rules},includeMaterials:true,applyFixedReferencePrices:true});
 const rows=plumbingQuoteRows(source),summary=summarizePlumbingEstimateBatch(source);
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'}),errors=[];
 const section=(p,key)=>p.locator('[data-combined-result-section="'+key+'"]');
 const exact=(p,key,name)=>section(p,key).locator('.combined-result-row').filter({has:p.locator('strong').getByText(name,{exact:true})});
 const openSection=async(p,key)=>{const el=section(p,key);if(!await el.evaluate(x=>x.open))await el.locator('summary').click();};
 const layout=async(p,formId)=>{
  await p.locator('#'+formId).waitFor();
  assert.deepEqual(await p.locator('[data-combined-result-section]').evaluateAll(xs=>xs.map(x=>x.dataset.combinedResultSection)),['works','sewer','plumbing','heating']);
  assert.equal(await p.getByText('Материалы из карточек',{exact:true}).count(),0);
  for(const key of ['works','sewer','plumbing','heating'])await openSection(p,key);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('.combined-result-row')].every(r=>r.scrollWidth<=r.clientWidth+1)));
 };
 const open=async(viewport,isMobile=false)=>{
  const c=await browser.newContext({viewport,isMobile,hasTouch:isMobile});
  const auth=await c.request.post(base+'/api/login',{headers:{Origin:base},data:{login:'recovery-ci-owner',password:'synthetic-recovery-ci-password-123'}});assert.equal(auth.status(),200);
  const p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(base);await p.click('#menuToggle');const group=p.locator('details.nav-group').filter({has:p.locator('summary').getByText('Инструменты',{exact:true})});if(!await group.evaluate(x=>x.open))await group.locator('summary').click();await p.click('[data-tab="estimator"]');await p.locator('[data-pw-pick="WC"]').waitFor();return {c,p};
 };
 const fixture=async p=>{
  await p.selectOption('[name="pwTariff"]','ECONOM');await p.check('[data-pw-pick="WC"]');await p.click('[data-pw-next]');await p.locator('#pwConfig').waitFor();
  for(const name of ['pwWater_WC','pwSewer_WC','pwInstall_WC','pwMaterials','pwFixed'])await p.check('[name="'+name+'"]');
  await p.click('[data-pw-calculate]');await p.locator('#pwPriceEditor').waitFor();
 };
 const totals=async p=>p.locator('.combined-result .plumbing-summary-box strong').evaluateAll(xs=>xs.map(x=>Number(x.textContent.replace(/[^\d,.-]/g,'').replace(',','.'))));
 const readPrices=async p=>{
  const prices={};
  for(const [i,r] of rows.works.entries())prices[r.key]=await p.locator('[name="pwWorkPrice_'+i+'"]').inputValue();
  for(const [i,r] of rows.materials.entries())prices[r.key]=await p.locator('[name="pwMaterialPrice_'+i+'"]').inputValue();
  return prices;
 };
 let savedId, savedHistory;
 try{
  const {c,p}=await open({width:390,height:844},true);
  await fixture(p);
  assert.equal(await p.locator('#combinedQuoteEditor').count(),0);
  assert.equal(await p.locator('[data-combined-result-section][open]').count(),0);
  await layout(p,'pwPriceEditor');
  assert.equal(await section(p,'works').locator('.combined-result-row').count(),rows.works.length);
  assert.equal(await section(p,'sewer').locator('.combined-result-row').count(),3);
  assert.equal(await section(p,'plumbing').locator('.combined-result-row').count(),6);
  assert.equal(await section(p,'heating').locator('.combined-result-row').count(),0);
  for(const name of ['Гофра Ø110','Тройник Ø110-110-110 45°','Переход Ø110-50'])assert.equal(await exact(p,'sewer',name).count(),1,name);
  for(const name of ['Труба Ø20','Шланг 45 см','Вентиль Ø20'])assert.equal(await exact(p,'plumbing',name).count(),1,name);
  assert.equal(await p.locator('#pwPriceEditor input[name^="pwWorkPrice_"]').count(),rows.works.length);
  assert.equal(await p.locator('#pwPriceEditor input[name^="pwMaterialPrice_"]').count(),rows.materials.length);
  const originalPrices=await readPrices(p);
  assert.deepEqual(originalPrices,Object.fromEntries([...rows.works,...rows.materials].map(r=>[r.key,String(r.currentUnitPriceAMD??'')])));
  assert.deepEqual(await totals(p),[summary.laborReferenceAMD,Number(summary.materialsKnownAMD),Number(summary.referenceTotalWithMaterialsAMD)]);
  const from=section(p,'works').locator('input[placeholder^="от "]');assert.equal(await from.count(),1);assert.equal(await from.inputValue(),'');
  const pipe=exact(p,'plumbing','Труба Ø20').locator('input');assert.equal(await pipe.inputValue(),'500');await pipe.fill('550');
  const sewer=exact(p,'sewer','Гофра Ø110').locator('input');assert.equal(await sewer.inputValue(),'');await sewer.fill('0');
  const work=section(p,'works').locator('input').first();await work.fill('6100');
  const edited=await readPrices(p),expected=plumbingApplyQuotePrices(source,edited);
  await section(p,'plumbing').locator('summary').click();await section(p,'works').locator('summary').click();
  await p.click('[data-pw-reprice]');
  assert.equal(await section(p,'plumbing').evaluate(x=>x.open),false);assert.equal(await section(p,'works').evaluate(x=>x.open),false);
  assert.equal(await section(p,'sewer').evaluate(x=>x.open),true);assert.equal(await section(p,'heating').evaluate(x=>x.open),true);
  assert.deepEqual(await readPrices(p),edited);
  assert.deepEqual(await totals(p),['laborKnownAMD','materialsKnownAMD','knownTotalAMD'].map(k=>Number(expected.totals[k])));
  console.log('COMPACT_ALL_MODES_PLUMBING_MOBILE_TOTALS',JSON.stringify({before:[summary.laborReferenceAMD,summary.materialsKnownAMD,summary.referenceTotalWithMaterialsAMD],after:expected.totals}));
  if(process.env.COMPACT_RESULT_SCREENSHOT_DIR){await openSection(p,'works');await openSection(p,'plumbing');await p.locator('.combined-result').screenshot({path:process.env.COMPACT_RESULT_SCREENSHOT_DIR+'/compact-unified-mobile.png'});await section(p,'works').locator('summary').click();await section(p,'plumbing').locator('summary').click();}
  await p.selectOption('#estimatorLeadId',String(lead));await p.click('[data-estimator-bind]');await p.click('[data-act="estimate_create"] button');
  assert.equal(await p.locator('[data-combined-add]').count(),0);
  await p.click('[data-pw-add]');await p.locator('#pwPriceEditor').waitFor({state:'detached'});
  const response=p.waitForResponse(r=>r.url().endsWith('/api/estimates/save'));
  await p.click('#estimateDraftEditor button[type=submit]');const saved=await response;assert.equal(saved.status(),200,(await saved.json()).error);
  savedId=saved.request().postDataJSON().payload.estimateId;
  savedHistory=await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[savedId]);
  const snap=savedHistory.at(-1).snapshot;
  assert.equal(snap.calculationBatches.length,1);assert.equal(snap.calculationBatches[0].mode,'BATCH');
  assert.deepEqual(snap.calculationBatches[0].inputSnapshot.quotePrices,edited);
  const comparable=l=>({kind:l.kind,description:l.description,quantity:String(l.quantity),unit:l.unit,unitPriceAMD:l.unitPriceAMD===''||l.unitPriceAMD===null?null:String(l.unitPriceAMD),sourceAction:l.sourceAction??l.calculation?.sourceAction});
  assert.deepEqual(snap.lines.map(comparable),expected.lines.map(comparable));
  const read=await request('/api/estimates?leadId='+lead);assert.equal(read.status,200);assert.deepEqual(read.body.lines.map(comparable),expected.lines.map(comparable));
  await c.close();
  console.log('COMPACT_ALL_MODES_PLUMBING_NATIVE_BATCH_WRITER_READBACK_PASS');
  const desktop=await open({width:1280,height:800}),p2=desktop.p;
  await fixture(p2);await layout(p2,'pwPriceEditor');
  assert.deepEqual(await totals(p2),[summary.laborReferenceAMD,Number(summary.materialsKnownAMD),Number(summary.referenceTotalWithMaterialsAMD)]);
  const rate=exact(p2,'plumbing','Труба Ø20').locator('input');await rate.fill('600');await section(p2,'plumbing').locator('summary').click();await p2.click('[data-pw-reprice]');
  assert.equal(await section(p2,'plumbing').evaluate(x=>x.open),false);assert.equal(await rate.inputValue(),'600');
  assert.equal(await section(p2,'heating').evaluate(x=>x.open),true);
  if(process.env.COMPACT_RESULT_SCREENSHOT_DIR){await openSection(p2,'plumbing');await p2.locator('.combined-result').screenshot({path:process.env.COMPACT_RESULT_SCREENSHOT_DIR+'/compact-unified-desktop.png'});}
  console.log('COMPACT_ALL_MODES_PLUMBING_DESKTOP_FOLDED_REPRICE_PASS');
  // Minimal smoke of the other actual paths after extracting shared renderer.
  const newQuote=async()=>{p2.once('dialog',dialog=>dialog.accept());await p2.click('[data-pw-new]');await p2.locator('#pwSelect').waitFor();};
  await newQuote();await p2.click('[data-pw-domain="heating"]');await p2.check('[data-heat-row-pick="COLLECTOR"] [data-heat-pick]');await p2.click('[data-pw-next]');await p2.click('[data-pw-calculate]');
  await layout(p2,'combinedQuoteEditor');assert.ok(await section(p2,'works').locator('.combined-result-row').count()>0);assert.ok(await section(p2,'heating').locator('.combined-result-row').count()>0);assert.equal(await section(p2,'sewer').locator('.combined-result-row').count(),0);assert.equal(await section(p2,'plumbing').locator('.combined-result-row').count(),0);
  console.log('COMPACT_ALL_MODES_HEATING_ONLY_PASS');
  await newQuote();await p2.check('[data-pw-pick="WC"]');await p2.click('[data-pw-domain="heating"]');await p2.check('[data-heat-row-pick="COLLECTOR"] [data-heat-pick]');await p2.click('[data-pw-next]');await p2.click('[data-pw-calculate]');await layout(p2,'combinedQuoteEditor');
  for(const key of ['works','sewer','plumbing','heating'])assert.ok(await section(p2,key).locator('.combined-result-row').count()>0,key);
  console.log('COMPACT_ALL_MODES_MIXED_PASS');
  await newQuote();await p2.click('[data-magistrals] summary');await p2.click('[data-mag-load]');await p2.locator('[data-mag-material]').waitFor();
  await p2.selectOption('[data-mag-system]','SEWER');await p2.selectOption('[data-mag-material]',sewerPipes.find(x=>x.name.endsWith('Ø110')).material_id);await p2.fill('[data-mag-length]','3');await p2.fill('[data-mag-price]','100');await p2.click('[data-mag-add]');await p2.click('[data-pw-next]');await p2.click('[data-pw-calculate]');await layout(p2,'combinedQuoteEditor');
  assert.equal(await section(p2,'works').locator('.combined-result-row').count(),1);assert.equal(await exact(p2,'sewer','Труба канализационная Ø110').count(),1);assert.equal(await section(p2,'plumbing').locator('.combined-result-row').count(),0);assert.equal(await section(p2,'heating').locator('.combined-result-row').count(),0);
  console.log('COMPACT_ALL_MODES_MAINS_ONLY_PASS');
  await desktop.c.close();
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[estimateId]),oldHistory);
  assert.deepEqual(await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[savedId]),savedHistory);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
