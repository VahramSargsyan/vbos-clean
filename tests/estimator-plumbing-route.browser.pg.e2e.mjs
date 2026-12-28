import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {chromium} from 'playwright';
const url=new URL(process.env.ROUTE_TEST_DATABASE_URL||'');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/vbos_material_ci');
const db=new Client({connectionString:url.toString(),ssl:false});const base='http://127.0.0.1:35443',owner='route-fixture-owner',password='synthetic-route-password-123',claim='SYNTHETIC-ROUTE-CLAIM';let server,browser;
const migration=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
try{
 await db.connect();const ident=(await db.query("SELECT current_setting('server_version_num')::int version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') n")).rows[0];assert.equal(ident.n,0);assert.ok(ident.version>=170000&&ident.version<180000);
 for(const f of ['schema.sql','migrations/0001_daily_a1.sql','migrations/0004_schedule_manual.sql','migrations/0005_schedule_order_sync.sql','migrations/0006_worker_assignments.sql','migrations/0007_worker_days.sql','migrations/0008_v10_legacy_provenance.sql','migrations/0009_worker_tasks.sql','migrations/0012_services_masterprices_REFERENCE_TEST_ONLY.sql','migrations/0014_crm_lead_conversion_TEST_ONLY.sql','migrations/0015_crm_existing_client_intake_TEST_ONLY.sql','migrations/0016_crm05a_manual_estimate_drafts_TEST_ONLY.sql','migrations/0025_crm22a_lead_transfer_TEST_ONLY.sql','migrations/0028_crm25a_master_directory_CANDIDATE.sql','migrations/0034_full_worklog_parity_CANDIDATE.sql','migrations/0035_estimator_card_editor_TEST_ONLY.sql','migrations/0036_estimator_pricebook_TEST_ONLY.sql','migrations/material_reference_prices_v1_CANDIDATE.sql'])await db.query(migration(f));
 await db.query("SET vbos.mat01_rehearsal='on'");await db.query(migration('migrations/material_catalog_v1_CANDIDATE_TEST_ONLY.sql'));
 await db.query("UPDATE public.mvp_material_authority SET phase='CLEAN',snapshot_sha256=repeat('a',64),fence_receipt_sha256=repeat('b',64) WHERE id=1");
 await db.query("INSERT INTO public.mvp_material_identities(material_id,name,base_unit,system_code,product_type,status,origin) VALUES('MAT-2099-0001','Труба Ø20','м','WATER','PIPE','active','SYNTHETIC_CI'),('MAT-2099-0002','Труба канализационная Ø110','м','SEWER','PIPE','active','SYNTHETIC_CI')");
 server=spawn(process.execPath,['server.mjs'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:url.toString(),COOKIE_KEY:'SYNTHETIC-ROUTE-KEY-'+randomUUID(),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'35443',ALLOWED_ORIGIN:base},stdio:['ignore','ignore','pipe']});let logs='';server.stderr.on('data',d=>logs+=d);
 for(let i=0;i<75;i++){if(server.exitCode!==null)throw Error(logs);try{if((await fetch(base+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const setup=await fetch(base+'/api/setup',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({claimCode:claim,login:owner,password})});assert.equal(setup.status,201,await setup.text());
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 for(const width of [375,390]){
  const c=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});const auth=await c.request.post(base+'/api/login',{headers:{Origin:base},data:{login:owner,password}});assert.equal(auth.status(),200);for(const endpoint of ['/api/state','/api/a1']){const response=await c.request.get(base+endpoint);assert.equal(response.status(),200,endpoint+' '+await response.text()+' '+logs);}
  const p=await c.newPage();p.setDefaultTimeout(10000);const errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(base);await p.click('#menuToggle');const group=p.locator('details.nav-group').filter({has:p.locator('summary').getByText('Инструменты',{exact:true})});if(!await group.evaluate(x=>x.open))await group.locator('summary').click();await p.click('[data-tab="estimator"]');await p.locator('[data-pw-pick="WC"]').waitFor();
  await p.check('[data-pw-pick="WC"]');await p.check('[data-pw-pick="WASH"]');await p.fill('[data-pw-qty="WASH"]','2');await p.click('[data-pw-next]');const route=p.locator('[data-plumbing-route]');await route.locator('summary').first().click();assert.equal(await route.locator('[data-route-edge]').count(),3);
  const first=route.locator('[data-route-edge="0"]');await first.locator('[data-route-length]').fill('2');for(const s of ['COLD_WATER','HOT_WATER','SEWER'])await first.locator('[data-route-system="'+s+'"]').check();
  const second=route.locator('[data-route-edge="1"]');await second.locator('[data-route-length]').fill('1,5');for(const s of ['COLD_WATER','HOT_WATER','SEWER'])await second.locator('[data-route-system="'+s+'"]').check();await second.locator('summary').click();await second.locator('[data-route-override="SEWER"]').fill('1.25');await second.locator('[data-route-override="HOT_WATER"]').fill('2');
  await route.locator('[data-route-total]').click();assert.match(await route.locator('[data-route-result]').innerText(),/Холодная вода: 3.5 м/);assert.match(await route.locator('[data-route-result]').innerText(),/Горячая вода: 4 м/);assert.match(await route.locator('[data-route-result]').innerText(),/Канализация: 3.25 м/);
  if(process.env.ROUTE_SCREENSHOT&&width===390){await route.screenshot({path:process.env.ROUTE_SCREENSHOT,style:'header{visibility:hidden!important}'});}
  for(const [system,length,pipe,mount] of [['SEWER','3.25','MAT-2099-0002','external'],['COLD_WATER','3.5','MAT-2099-0001','suspended'],['HOT_WATER','4','MAT-2099-0001','suspended']]){
   await route.locator('[data-route-transfer="'+system+'"]').click();await p.locator('[data-mag-material]').waitFor();assert.equal(await p.locator('[data-mag-system]').inputValue(),system);assert.equal(await p.locator('[data-mag-length]').inputValue(),length);assert.ok(await p.locator('[data-mag-system]').isDisabled());await p.selectOption('[data-mag-material]',pipe);await p.selectOption('[data-mag-mount]',mount);await p.fill('[data-mag-price]','1000');await p.click('[data-mag-add]');assert.equal(await p.locator('[data-mag-error]').isVisible(),false,await p.locator('[data-mag-error]').innerText());
  }
  assert.equal(await p.locator('[data-mag-edit]').count(),3);
  await p.locator('[data-plumbing-route] [data-route-edge="0"] [data-route-length]').fill('3');await route.locator('[data-route-total]').click();p.once('dialog',d=>d.accept());await route.locator('[data-route-transfer="SEWER"]').click();assert.equal(await p.locator('[data-mag-length]').inputValue(),'4.25');await p.click('[data-mag-add]');assert.equal(await p.locator('[data-mag-edit]').count(),3,'update not append');
  // Reordering clears only changed segments; it does not alter already confirmed rows.
  await route.locator('[data-route-move="2"][data-route-delta="-1"]').click();assert.equal(await route.locator('[data-route-edge="0"] [data-route-length]').inputValue(),'3');assert.equal(await route.locator('[data-route-edge="1"] [data-route-length]').inputValue(),'');
  assert.equal(await p.locator('[data-mag-edit]').count(),3);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
  // Existing calculator entrypoint uses confirmed canonical rows (not a separate calculator).
  await p.uncheck('[name=pwMaterials]');await p.click('[data-pw-calculate]');await p.getByRole('heading',{name:'Результат расчёта'}).waitFor();assert.match(await p.locator('[data-plumbing-wizard]').innerText(),/Результат расчёта/);assert.deepEqual(errors,[]);
  console.log('ROUTE_MOBILE_'+width+'_CANONICAL_TRANSFER_REPLACE_AND_CALCULATE_PASS');await c.close();
 }
 assert.equal((await db.query('SELECT count(*)::int n FROM public.mvp_estimates')).rows[0].n,0,'preview alone does not write business data');
}finally{if(browser)await browser.close();if(server&&server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r));}await db.end();}
