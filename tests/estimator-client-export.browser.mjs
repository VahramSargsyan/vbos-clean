// Real Chrome downloads from the accepted isolated PG17 Estimator fixture.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {normalizeMaterialLookup} from '../material-catalog-contract.mjs';
import {readClientCsv,csvNumber} from './client-estimate-csv-reader.mjs';
const labels={works:'Работы',sewer:'Материалы канализации',plumbing:'Материалы сантехники',heating:'Материалы отопления'};
const milli=s=>{const [w,f='']=String(s).replace(',','.').split('.');return BigInt(w)*1000n+BigInt(f.padEnd(3,'0'));};
export async function qualifyClientExcelExport({db,q,base,migration,sewerPipes}){
 await db.query(migration('material_reference_prices_v1_CANDIDATE.sql'));
 await db.query("INSERT INTO public.mvp_estimator_material_reference_prices(name,unit,name_key,unit_key,price_amd) VALUES($1,'м',$2,$3,500)",['Труба Ø20',normalizeMaterialLookup('Труба Ø20'),normalizeMaterialLookup('м')]);
 const fingerprint=async()=>{const out=[];for(const t of ['mvp_estimates','mvp_estimate_lines','mvp_estimate_versions','mvp_estimate_mutation_requests'])out.push(await q('SELECT to_jsonb(x)::text AS row FROM public.'+t+' x ORDER BY to_jsonb(x)::text'));return out;};
 const before=await fingerprint(),browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'}),errors=[],writes=[];
 const section=(p,key)=>p.locator('[data-combined-result-section="'+key+'"]');
 const openSection=async(p,key)=>{const el=section(p,key);if(!await el.evaluate(x=>x.open))await el.locator('summary').click();};
 const open=async(viewport,isMobile=false)=>{
  const c=await browser.newContext({viewport,isMobile,hasTouch:isMobile,acceptDownloads:true});
  const auth=await c.request.post(base+'/api/login',{headers:{Origin:base},data:{login:'recovery-ci-owner',password:'synthetic-recovery-ci-password-123'}});assert.equal(auth.status(),200);
  const p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));
  p.on('request',r=>{if(r.url().startsWith(base+'/api/')&&!['GET','HEAD'].includes(r.method()))writes.push([r.method(),r.url()]);});
  await p.goto(base);await p.click('#menuToggle');const group=p.locator('details.nav-group').filter({has:p.locator('summary').getByText('Инструменты',{exact:true})});if(!await group.evaluate(x=>x.open))await group.locator('summary').click();await p.click('[data-tab="estimator"]'); // navigation remains in existing app
  const asset=await c.request.get(base+'/estimate-client-export.mjs');assert.equal(asset.status(),200);assert.match(await asset.body().then(b=>b.toString()),/serializeClientEstimateCsv/);
  await p.locator('[data-pw-pick="WC"]').waitFor();return {c,p};
 };
 const addRoute=async(p,system,id,length,rate)=>{
  await p.selectOption('[data-mag-system]',system);await p.selectOption('[data-mag-material]',id);
  await p.fill('[data-mag-length]',length);await p.fill('[data-mag-price]',rate);await p.click('[data-mag-add]');
  assert.equal(await p.locator('[data-mag-error]').isVisible(),false,await p.locator('[data-mag-error]').innerText());
 };
 const readRows=async p=>p.locator('.combined-result-row').evaluateAll(xs=>xs.map(x=>{
  const qty=x.querySelector('.combined-result-quantity').textContent.match(/^([\d,\u00a0\u202f]+) (.+)$/u);
  if(!qty)throw Error('Unparsed quantity '+x.textContent);
  const input=x.querySelector('input');
  return {section:x.closest('[data-combined-result-section]').dataset.combinedResultSection,
   name:x.querySelector('strong').textContent,qty:qty[1].replace(/[\u00a0\u202f]/g,''),unit:qty[2],
   input:input.name,price:input.value,placeholder:input.placeholder,disabled:input.disabled};
 }));
 const calc=async(p,mode)=>{
  await p.selectOption('[name="pwTariff"]','ECONOM');
  if(['plumbing','mixed'].includes(mode))await p.check('[data-pw-pick="WC"]');
  if(['heating','mixed'].includes(mode)){
   await p.click('[data-pw-domain="heating"]');await p.check('[data-heat-row-pick="COLLECTOR"] [data-heat-pick]');
   if(mode==='heating'){await p.check('[data-heat-row-pick="FLOOR"] [data-heat-pick]');await p.fill('[name="heatFloorMeters"]','2,125');}
  }
  if(['mains','mixed'].includes(mode)){
   await p.click('[data-magistrals] summary');await p.click('[data-mag-load]');await p.locator('[data-mag-material]').waitFor();
   if(mode==='mains'){
    await addRoute(p,'SEWER',sewerPipes.find(x=>x.name.endsWith('Ø110')).material_id,'3.125','712345');
    await addRoute(p,'COLD_WATER','MAT-2026-0005','2.25','823456');
   }else await addRoute(p,'HEATING','MAT-2026-0005','2.125','712345');
  }
  await p.click('[data-pw-next]');await p.locator('#pwConfig').waitFor();
  if(['plumbing','mixed'].includes(mode))for(const name of ['pwWater_WC','pwSewer_WC','pwInstall_WC'])await p.check('[name="'+name+'"]');
  await p.check('[name="pwMaterials"]');await p.check('[name="pwFixed"]');
  await p.click('[data-pw-calculate]');
  await p.locator(mode==='plumbing'?'#pwPriceEditor':'#combinedQuoteEditor').waitFor();
  assert.equal(await p.locator('[data-est-client-export]').count(),1);
  for(const key of Object.keys(labels))await openSection(p,key);
 };
 const checks=p=>p.locator('[data-est-client-section]');
 const selected=async p=>checks(p).evaluateAll(xs=>xs.filter(x=>x.checked).map(x=>x.dataset.estClientSection));
 const select=async(p,keys)=>{
  for(const key of Object.keys(labels))await p.locator('[data-est-client-section="'+key+'"]').setChecked(keys.includes(key));
  assert.deepEqual(await selected(p),keys);
 };
 const compare=async(p,mode,scenario='default',confirmed=false)=>{
  const all=await readRows(p),selection=await selected(p),model=all.filter(r=>selection.includes(r.section));
  assert.equal(await p.locator('[data-combined-result-section][open]').count(),0,'all groups folded at export');
  const event=p.waitForEvent('download');await p.click('[data-est-client-export]');const download=await event;
  assert.equal(download.suggestedFilename(),'smeta-dlya-klienta.csv');assert.equal(await download.failure(),null);
  const csv=readFileSync(await download.path(),'utf8'),records=readClientCsv(csv);
  if(process.env.CLIENT_EXPORT_ARTIFACT_DIR)writeFileSync(process.env.CLIENT_EXPORT_ARTIFACT_DIR+'/client-estimate-'+mode+'-'+scenario+'.csv',csv);
  const out=records.filter(r=>!['Итого','Примечание'].includes(r[0]));
  assert.equal(out.length,model.length);let labor=0n,materials=0n,missingWorks=0,missingMaterials=0,fullLabor=0n,fullMaterials=0n;
  const forbidden=new Set(),priceFor=r=>!r.price&&confirmed&&r.section==='works'&&r.placeholder.startsWith('от ')?r.placeholder.slice(3):r.price;
  for(const r of all){
   const price=priceFor(r),amount=price===''?null:milli(r.qty)*BigInt(price);
   if(r.section==='works'){
    if(amount!==null)fullLabor+=amount;
    if(['918273','438721','712345','823456'].includes(price)){forbidden.add(price);forbidden.add(String(Number(amount)/1000).replace('.',','));}
   }else if(amount!==null)fullMaterials+=amount;
  }
  for(const [i,r] of model.entries()){
   const cells=out[i];assert.equal(cells[0],labels[r.section]);assert.ok(cells[1].startsWith(r.name),cells[1]+' / '+r.name);
   assert.equal(csvNumber(cells[2]),csvNumber(r.qty));assert.equal(cells[3],r.unit);
   const price=priceFor(r),amount=price===''?null:milli(r.qty)*BigInt(price);
   if(r.section==='works'){
    assert.deepEqual(cells.slice(4),['','']);if(amount!==null)labor+=amount;else missingWorks++;
   }else{
    assert.equal(csvNumber(cells[4]),price===''?null:Number(price));assert.equal(csvNumber(cells[5]),amount===null?null:Number(amount)/1000);
    if(amount!==null)materials+=amount;else missingMaterials++;
   }
  }
  const hasWorks=model.some(r=>r.section==='works'),hasMaterials=model.some(r=>r.section!=='works');
  const summaries=records.filter(x=>x[0]==='Итого'),summaryNames=[],summaryAmounts=[];
  if(hasMaterials){summaryNames.push('Материалы — известная сумма выбранных разделов');summaryAmounts.push(materials);}
  if(hasWorks){summaryNames.push('Работы — общая известная сумма');summaryAmounts.push(labor);}
  if(hasWorks&&hasMaterials){summaryNames.push('Известный итог выбранных разделов');summaryAmounts.push(labor+materials);}
  assert.deepEqual(summaries.map(x=>x[1]),summaryNames);
  assert.deepEqual(summaries.map(x=>csvNumber(x[5])),summaryAmounts.map(n=>Number(n)/1000));
  const warnings=records.filter(x=>x[0]==='Примечание').map(x=>x[1]).join(' ');
  assert.equal(warnings.includes('выбранные работы'),missingWorks>0);
  assert.equal(warnings.includes('выбранные материалы'),missingMaterials>0);
  if(!hasWorks){
   assert.doesNotMatch(csv,/«от»|Работы — общая|Известный итог выбранных/);
   for(const amount of [fullLabor,fullLabor+fullMaterials]){
    const n=String(Number(amount)/1000).replace('.',',');
    assert.ok(!records.some(row=>row.includes(n)),mode+' aggregate privacy sentinel '+n);
   }
  }
  for(const n of forbidden)assert.ok(!records.some(row=>row.includes(n)),mode+' privacy sentinel '+n);
  assert.doesNotMatch(csv,/MAT-\d{4}-\d{4,12}|SRV-\d{4}-\d{4,12}|STANDARD_PLUS|ECONOM|combinedPrice_|pwWorkPrice_|quoteKey|calculationBatches/);
  assert.deepEqual(await readRows(p),all);assert.deepEqual(await selected(p),selection);assert.equal(await p.locator('[data-combined-result-section][open]').count(),0);
  console.log('CLIENT_EXPORT_'+mode.toUpperCase()+'_'+scenario.toUpperCase()+'_PASS',JSON.stringify({rows:out.length,materials:Number(materials)/1000,labor:Number(labor)/1000,missingWorks,missingMaterials}));
  return {records,out,labor,materials};
 };
 try{
  for(const mode of ['plumbing','heating','mixed','mains']){
   const mobile=['plumbing','mains'].includes(mode),{c,p}=await open(mobile?{width:390,height:844}:{width:1280,height:800},mobile);
   try{
    await calc(p,mode);
    const original=await readRows(p);
    assert.equal(await checks(p).count(),4);
    assert.deepEqual(await selected(p),['sewer','plumbing',...(original.some(r=>r.section==='heating')?['heating']:[])]);
    const overflow=await p.locator('[data-est-client-options]').evaluate(x=>x.scrollWidth>x.clientWidth+1);
    assert.equal(overflow,false,'export controls do not overflow viewport');
    const exists=original.filter(r=>r.section==='works'&&!r.placeholder.startsWith('от '));
    assert.ok(exists.length>=2,mode+' two independent works');
    await p.locator('[name="'+exists[0].input+'"]').fill('918273');await p.locator('[name="'+exists[1].input+'"]').fill('438721');
    const mats=original.filter(r=>r.section!=='works'&&!r.disabled);
    assert.ok(mats.length>=2,mode+' editable materials');
    await p.locator('[name="'+mats[0].input+'"]').fill('550');await p.locator('[name="'+mats[1].input+'"]').fill('0');
    if(mats.length>=3)await p.locator('[name="'+mats[2].input+'"]').fill('');
    if(mode==='plumbing'){
     // Invalid pending price rejects export rather than writing/downloading stale data.
     const rate=p.locator('[name="'+exists[0].input+'"]');await rate.fill('=1');
     let invalidDownload=false;const listener=()=>{invalidDownload=true;};p.on('download',listener);
     await p.click('[data-est-client-export]');await p.locator('[data-pw-price-error]').waitFor({state:'visible'});
     assert.match(await p.locator('[data-pw-price-error]').innerText(),/Экспорт не выполнен/);assert.equal(invalidDownload,false);
     p.off('download',listener);await rate.fill('918273');
     // Reprice once; edit again without repricing to exercise both paths.
     await p.click('[data-pw-reprice]');await p.locator('[name="'+mats[0].input+'"]').fill('551');
    }
    for(const key of Object.keys(labels))if(await section(p,key).evaluate(x=>x.open))await section(p,key).locator('summary').click();
    const result=await compare(p,mode);
    if(mode==='plumbing'){
     await select(p,['sewer']);await compare(p,mode,'sewer-only');
     await p.click('[data-pw-reprice]');assert.deepEqual(await selected(p),['sewer']);
     await select(p,['works']);await compare(p,mode,'works-only');
     await select(p,Object.keys(labels));await compare(p,mode,'all');
     await select(p,[]);assert.equal(await p.locator('[data-est-client-export]').isDisabled(),true);
     assert.equal(await p.locator('[data-est-client-selection-empty]').isVisible(),true);
     let attempted=false;const listener=()=>{attempted=true;};p.on('download',listener);
     await p.locator('[data-est-client-export]').evaluate(x=>x.click());await p.waitForTimeout(300);
     assert.equal(attempted,false);p.off('download',listener);
     await select(p,['heating']);assert.equal(await p.locator('[data-est-client-export]').isDisabled(),true);
     console.log('CLIENT_EXPORT_NONE_AND_EMPTY_GROUP_DISABLED_PASS');
    }
    if(mode==='mixed'){
     await select(p,['plumbing','heating']);const scoped=await compare(p,mode,'plumbing-heating');
     const shared=scoped.out.filter(x=>x[1].startsWith('Труба Ø20'));assert.equal(shared.length,1);
     assert.equal(shared[0][0],labels.plumbing);assert.match(shared[0][1],/Общее для сантехники и отопления/);assert.equal(csvNumber(shared[0][2]),2.625);
     const confirm=p.locator('[name="confirmFromPrices"]');assert.equal(await confirm.count(),1);
     await select(p,Object.keys(labels));const all=await compare(p,mode,'all');
     await confirm.check();const next=await compare(p,mode,'all-confirmed',true);assert.ok(next.labor>all.labor);assert.equal(next.materials,all.materials);
    }
   }finally{await c.close();}
  }
  assert.deepEqual(await fingerprint(),before);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('CLIENT_EXPORT_ZERO_API_WRITES_AND_PG_FINGERPRINT_PASS');
 }finally{await browser.close();}
}
