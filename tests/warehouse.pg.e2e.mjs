// MAT-01 real localhost HTTP with disposable PG17 only; no hosted secrets.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {Client} from 'pg';
const u=new URL(process.env.MAT01_TEST_DATABASE_URL||'');
if(u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_material_ci'||u.protocol!=='postgresql:')throw Error('DISPOSABLE_ONLY');
const db=new Client({connectionString:u.toString(),ssl:false});
const base='http://127.0.0.1:34726',claim='MAT01-SYNTHETIC-ACTIVATION-CODE';
let server,cookie='';
async function req(path,data,auth=true,origin=base){
 const response=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...(auth&&cookie?{Cookie:cookie}:{}),...(data===undefined?{}:{'Content-Type':'application/json',Origin:origin})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 const body=await response.json();
 return {status:response.status,body,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
try{
 await db.connect();
 const boundary=(await db.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS n")).rows[0];
 assert.equal(boundary.db,'vbos_material_ci');assert.equal(boundary.n,0);assert.ok(boundary.version>=170000&&boundary.version<180000);
 await db.query(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 for(const name of [
  '0008_v10_legacy_provenance.sql',
  '0001_daily_a1.sql',
  '0002_object_presence.sql',
  '0003_owner_activity.sql',
  '0004_schedule_manual.sql',
  '0005_schedule_order_sync.sql',
  '0006_worker_assignments.sql',
  '0007_worker_days.sql',
  '0009_worker_tasks.sql',
  'worker_qualification_v1_CANDIDATE_TEST_ONLY.sql',
  '0010_benchmark_approvals.sql',
  '0012_services_masterprices_REFERENCE_TEST_ONLY.sql',
  '0013_native_order_close_MANUAL_FINANCE_TEST_ONLY.sql',
  '0014_crm_lead_conversion_TEST_ONLY.sql',
  '0015_crm_existing_client_intake_TEST_ONLY.sql',
  '0023_crm15a_client_profile_TEST_ONLY.sql',
  '0016_crm05a_manual_estimate_drafts_TEST_ONLY.sql',
  '0024_crm16a_estimate_handoff_TEST_ONLY.sql',
  '0019_crm06a_interactions_TEST_ONLY.sql',
  '0020_crm08a_next_action_calendar_TEST_ONLY.sql',
  '0021_crm10a_lead_signals_TEST_ONLY.sql',
  '0022_crm12a_score_history_TEST_ONLY.sql',
  '0025_crm22a_lead_transfer_TEST_ONLY.sql',
  '0029_crm26a_legacy_transfer_archive_CANDIDATE.sql',
  '0028_crm25a_master_directory_CANDIDATE.sql',
  '0032_object_card_legacy_parity_CANDIDATE.sql',
  '0033_order_contacts_CANDIDATE.sql',
  '0034_full_worklog_parity_CANDIDATE.sql',
  'feedback_pilot_v1_CANDIDATE_TEST_ONLY.sql'
 ])await db.query(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 await db.query(readFileSync(new URL('../migrations/0035_estimator_card_editor_TEST_ONLY.sql',import.meta.url),'utf8'));
 server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:u.toString(),COOKIE_KEY:'MAT01-ONLY-SYNTHETIC-LOCAL-KEY-'+randomUUID(),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34726',ALLOWED_ORIGIN:base},stdio:['ignore','pipe','pipe']});
 let ready=false;
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('SERVER_EXIT');try{if((await req('/health')).status===200){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal(ready,true);
 assert.equal((await req('/api/estimator/materials',undefined,false)).status,401);
 const setup=await req('/api/setup',{claimCode:claim,login:'mat01-ci-owner',password:'synthetic-strong-pass-12345'},false);
 assert.equal(setup.status,201);cookie=setup.cookie;assert.ok(cookie);
 assert.equal((await req('/api/estimator/materials')).status,503);
 await db.query("SET vbos.mat01_rehearsal='on'");
 await db.query(readFileSync(new URL('../migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql',import.meta.url),'utf8'));
 const action=(type,payload,key=randomUUID(),auth=true,origin=base)=>req('/api/estimator/materials/action',{type,requestKey:key,payload:{evidenceRef:'synthetic evidence',...payload}},auth,origin);
 assert.equal((await req('/api/estimator/materials')).body.authority,'BLOCKED');
 const material={name:'Синтетический образец',baseUnit:'м'};
 assert.equal((await action('material_create',material)).status,409);
 assert.equal((await action('material_create',material,randomUUID(),false)).status,401);
 assert.equal((await action('material_create',material,randomUUID(),true,'https://example.invalid')).status,403);
 await db.query("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('a',64),fence_receipt_sha256=repeat('b',64) WHERE id=1");
 const key=randomUUID(),created=await action('material_create',material,key);
 assert.equal(created.status,200,created.body.error);assert.equal(created.body.saved,true);
 const mid=created.body.materialId;
 assert.equal((await action('material_create',material,key)).body.materialId,mid);
 await db.query(readFileSync(new URL('../migrations/0036_estimator_pricebook_TEST_ONLY.sql',import.meta.url),'utf8'));
 const refBatch='SERVICES_MASTERPRICES_V12_TEST_20261105_R1';
 await db.query("INSERT INTO public.mvp_service_reference_batches(batch_id,source_system,source_modified_at,services_count,prices_count,manifest_sha256,verified_at,status) VALUES ($1,'LEGACY_GOOGLE_VBOS','2026-11-03T19:06:09.263Z',37,1,$2,now(),'VERIFIED')",[refBatch,'fc85e0e51751b50c689fceaba8d6c273706a25e577e798df3e886deef3a8d674']);
 await db.query(`INSERT INTO public.mvp_services_reference(batch_id,service_id,created_at,updated_at,status,category,service_name,default_unit,notes,action_code)
  SELECT $1,'SRV-2026-'||lpad(n::text,4,'0'), '2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','Сантехника',
  'Пробная услуга '||CASE WHEN n IN (3,5,7) THEN n-1 ELSE n END,CASE WHEN n IN (35,36) THEN 'point' ELSE 'item' END,'',CASE WHEN n=37 THEN NULL WHEN n IN (35,36) THEN 'CONNECT' ELSE 'INSTALL' END
  FROM generate_series(1,37) n`,[refBatch]);
 await db.query("INSERT INTO public.mvp_master_prices_reference(batch_id,master_price_id,created_at,updated_at,status,master_id,service_id,price_type,price_from,price_to,currency,unit,valid_from) VALUES ($1,'MPR-2026-0001','2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','MST-2026-0001','SRV-2026-0001','range',3000,5000,'AMD','item','2026-08-16')",[refBatch]);
 for(const name of ['ms1_masters_services_authority_CANDIDATE_TEST_ONLY.sql','ms2_services_catalog_CANDIDATE_TEST_ONLY.sql','estimator_saved_estimate_service_link_CANDIDATE_TEST_ONLY.sql','estimator_heating_v1_CANDIDATE_TEST_ONLY.sql','material_reference_prices_v1_CANDIDATE.sql'])await db.query(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 const create=async(type,payload)=>{
  const r=await req('/api/action',{type,payload:{...payload,requestKey:randomUUID()}});
  assert.equal(r.status,200,r.body.error);
  return r.body.item;
 };
 const lead=await create('lead_create',{title:'Warehouse synthetic',contactName:'Synthetic'});
 const draft=await create('estimate_create',{leadId:lead.id,title:'Synthetic estimate'});
 const {prepareCatalogMaterialAppend}=await import('../public/estimate-combined-projection.mjs');
 const {batch,lines}=await prepareCatalogMaterialAppend({materialId:mid,quantity:'2.125',snapshot:{authority:'CLEAN',items:[{material_id:mid,status:'active',base_unit:'м',name:material.name}]}});
 lines.push({lineKey:randomUUID(),kind:'MATERIAL',description:'Old manual material',quantity:'1.000',unit:'м',unitPriceAMD:null});
 const saved=await req('/api/estimates/save',{type:'estimate_save',payload:{estimateId:draft.id,revision:1,title:'Synthetic estimate',notes:'',lines,calculationBatches:[batch],requestKey:randomUUID()}});
 assert.equal(saved.status,200,saved.body.error);
 const before=(await req('/api/estimates?leadId='+lead.id)).body;
 await db.query("SET vbos.r4_rehearsal='on'");
 await db.query(readFileSync(new URL('../migrations/warehouse_R4_TEST_ONLY.sql',import.meta.url),'utf8'));
 const make=async name=>{
  const maker=await action('manufacturer_create',{name});
  assert.equal(maker.status,200,maker.body.error);
  const v=await action('variant_create',{materialId:mid,name:'Труба',manufacturerId:maker.body.manufacturerId});
  assert.equal(v.status,200,v.body.error);
  return v.body.variantId;
 };
 const variant=await make('Alpha'),other=await make('Beta'),unknown=await make('Gamma');
 const url='/api/estimator/warehouse';
 const start={variant,material:mid,unit:'м',requestKey:randomUUID(),previous:null,kind:'count',quantity:'2.75',note:'TEST'};
 const post=opts=>req(url,{...start,requestKey:randomUUID(),...opts});
 assert.equal((await req(url,undefined,false)).status,401);
 assert.equal((await req(url,start,false)).status,401);
 assert.equal((await req(url,start,true,'https://example.invalid')).status,403);
 assert.equal((await post({kind:'out'})).status,409);
 assert.equal((await post({unit:'шт'})).status,409);
 assert.equal((await post({quantity:'1.0000000000001'})).status,400);
 const [a,b]=await Promise.all([post(start),post(start)]);
 assert.equal(a.status,200,JSON.stringify(a.body));
 assert.equal(a.body.id,b.body.id);
 assert.equal((await post({...start,quantity:'1'})).status,409);
 const race=await Promise.all([1,2].map(()=>post({kind:'out',quantity:'2.5',previous:a.body.id})));
 assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);
 const previous=race.find(x=>x.status===200).body.id;
 assert.equal((await post({kind:'out',quantity:'1',previous})).status,409);
 const ret=await post({kind:'return',quantity:'0.125',previous});
 const receipt=await post({kind:'in',quantity:'0.625',previous:ret.body.id});
 assert.equal(receipt.body.balance,'1.000000000000');
 assert.equal((await req(url)).body.items.find(v=>v.variant_id===other).balance,null);
 for(const sql of ['DELETE FROM public.mvp_stock_events','UPDATE public.mvp_stock_events SET note=note','TRUNCATE public.mvp_stock_events'])
  await assert.rejects(db.query(sql),/APPEND_ONLY/);
 assert.deepEqual((await req('/api/estimates?leadId='+lead.id)).body,before);
 console.log('R4 PG17 HTTP PASS');
 if(process.env.R4_BROWSER){
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try{
   const page=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
   page.setDefaultTimeout(3000);
   page.on('pageerror',e=>console.log(e.message));
   await page.context().addCookies([{name:'vbos_sid',value:cookie.split('=')[1],url:base}]);
   page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url())});
   await page.goto(base);

   await page.click('#menuToggle');
   await page.getByText('Инструменты',{exact:true}).click();
   await page.click('[data-tab=estimator]');
   await page.click('[data-estimator-subtab=materials]');
   await page.click('[data-stock=stock]');
   const panel=page.locator('[data-stock=stock] + div');
   await panel.locator('select').first().selectOption(other);
   await panel.locator('select').last().selectOption('count');
   await panel.locator('input').first().fill('0,5');
   await panel.locator('input').last().fill('Synthetic');
   page.once('dialog',d=>d.accept());
   await panel.getByText('Подтвердить движение').click();
   await panel.getByText(/Записано №/).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.click('#menuToggle');
   await page.click('[data-tab=crm]');
   await page.click('[data-crm-lead-open="'+lead.id+'"]');
   await page.click('[data-estimate-view]');
   await page.click('[data-stock=plan]');
   const plan=page.locator('[data-stock=plan] + div');
   await plan.getByText(/Нет точной связи/).waitFor();
   await plan.locator('input').last().fill('0');
   await plan.locator('select').first().selectOption(unknown);
   await plan.getByText(/докупить неизвестно/).waitFor();
   await plan.locator('select').first().selectOption(variant);
   await plan.getByText(/докупить 1.125 м/).waitFor();
   await plan.locator('input').first().fill('0,75');
   await plan.getByText(/докупить 0 м/).waitFor();
   await plan.locator('select').first().selectOption(other);
   await plan.getByText(/докупить 0.25 м/).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.deepEqual((await req('/api/estimates?leadId='+lead.id)).body,before);
   assert.equal((await req(url+'?history='+variant)).body.events.length,4);
   console.log('R4 MOBILE PASS');
  }finally{await browser.close();}
 }
}finally{if(server)server.kill();await db.end();}
