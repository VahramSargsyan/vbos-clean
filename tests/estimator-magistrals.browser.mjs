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
   const work=p.locator('.plumbing-price-line').filter({hasText:'Монтаж магистрали'});
   assert.equal(await work.count(),6);assert.deepEqual(await work.locator('input').evaluateAll(xs=>xs.map(x=>x.value)),['1200','0','100','400','0','250']);
   const material=p.locator('.plumbing-price-line').filter({has:p.locator('strong').getByText('Труба Ø20',{exact:true})});
   assert.equal(await material.count(),1);assert.match(await material.innerText(),/4[,.]25/);
   assert.equal(await material.locator('input').inputValue(),'500');
   assert.equal(await p.locator('.plumbing-price-line').filter({has:p.locator('strong').getByText('Труба канализационная Ø110',{exact:true})}).locator('input').inputValue(),'');
  }
  await p.selectOption('#estimatorLeadId',String(lead));await p.click('[data-estimator-bind]');await p.click('[data-act="estimate_create"] button');
  await p.click('[data-combined-add]');await p.locator('#combinedQuoteEditor').waitFor({state:'detached'});
  const response=p.waitForResponse(r=>r.url().endsWith('/api/estimates/save'));await p.click('#estimateDraftEditor button[type=submit]');const result=await response;
  assert.equal(result.status(),200,(await result.json()).error);assert.equal(result.request().postDataJSON().type,'estimate_save');
  const newId=result.request().postDataJSON().payload.estimateId;
  const historic=await q('SELECT * FROM public.mvp_estimate_versions WHERE estimate_id=$1 ORDER BY revision',[newId]);
  const snap=historic.at(-1).snapshot;const source=snap.calculationBatches[0].inputSnapshot;
  assert.equal(source.plumbingInputs.magistrals.length,6);assert.deepEqual(source.plumbingInputs.magistrals.map(r=>[r.system,r.mount,r.beams]),[['COLD_WATER','external','1'],['HOT_WATER','hidden','1'],['SEWER','hidden','1'],['HEATING','external','1'],['HEATING','external','1'],['HEATING','hidden','0']]);assert.equal(source.heatingSelection.collectors,1);assert.ok(Object.values(source.heatingConfig.routes).every(r=>Object.values(r).every(v=>Number(v)===0)));
  assert.equal(source.rows.filter(x=>x.sourceAction==='MAGISTRAL_INSTALL').reduce((n,x)=>n+Number(x.totalAMD),0),4600);
  assert.equal(source.rows.find(x=>x.materialId===hot).quantity,'4.250');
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
  assert.equal(reopened.find(x=>x.description==='Труба Ø20').price,'500');
  assert.equal(reopened.filter(x=>x.description.includes('Монтаж магистрали')).length,6);
  await p2.click('[data-estimate-back]');
  await p2.click('[data-template-action="list"]');
  const apply='[data-template-action="apply"][data-template-id="'+item.id+'"]';
  await p2.locator(apply).waitFor();await dialog(p2,apply,[true]);await p2.locator('#pwConfig').waitFor();
  assert.equal(await p2.locator('[data-mag-remove]').count(),6);assert.equal(await p2.locator('[data-magistrals] article').filter({hasText:'0 AMD/м'}).count(),6);
  await p2.click('[data-pw-calculate]');await p2.locator('#combinedQuoteEditor').waitFor();
  assert.equal(await p2.locator('.plumbing-price-line').filter({has:p2.locator('strong').getByText('Труба Ø20',{exact:true})}).locator('input').inputValue(),'700');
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
