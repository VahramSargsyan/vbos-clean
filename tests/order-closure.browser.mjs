/* Synthetic local HTTP + Chromium. Called by the existing PostgreSQL E2E. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyOrderClosureBrowser({base,cookie,native,imported,closePayload}){
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const browser=await chromium.launch({headless:true,...(process.env.VBOS_CHROMIUM_PATH?{executablePath:process.env.VBOS_CHROMIUM_PATH}:{})});
 try{
  const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  const pair=cookie.split(';')[0],sep=pair.indexOf('=');
  await context.addCookies([{name:pair.slice(0,sep),value:pair.slice(sep+1),url:base}]);
  const page=await context.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  async function open(id){
   await page.goto(base,{waitUntil:'domcontentloaded'});
   await page.locator('#menuToggle').waitFor({state:'visible'});
   await page.locator('#menuToggle').click();
   const group=page.locator('details.nav-group').filter({has:page.locator('[data-tab="orders"]')});
   if(await group.count()&&!await group.evaluate(el=>el.open))await group.locator('summary').click();
   await page.locator('[data-tab="orders"]').click();
   await page.locator('[data-record-open="orders"][data-record-id="'+id+'"]').click();
   await page.locator('[data-close-preview="'+id+'"]').click();
   await page.locator('.order-close-preview-result').waitFor({state:'visible'});
  }
  await open(imported.id);
  assert.match(await page.locator('.order-close-preview-result').innerText(),/Google VBOS/);
  assert.equal(await page.locator('form[data-act="close_work_order"]').count(),0);
  await open(native.id);
  assert.match(await page.locator('.order-close-preview-result').innerText(),/Можно заполнить форму/);
  await page.locator('.native-close-form-panel summary').click();
  const form=page.locator('form[data-act="close_work_order"]');
  await form.waitFor({state:'visible'});
  for(const width of [375,390]){
   await page.setViewportSize({width,height:812});
   assert.ok(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
   const size=await form.locator('[name="financeChecked"]').boundingBox();
   assert.ok(size.width>=18&&size.width<=24&&size.height>=18&&size.height<=24,JSON.stringify(size));
  }
  assert.equal(await form.evaluate(f=>f.checkValidity()),false);
  assert.equal(await form.locator('input:checked').count(),0);
  await form.locator('[name="completionDate"]').fill(closePayload.completionDate);
  await form.locator('[name="financeSource"]').selectOption('OTHER');
  await form.locator('[name="financeDetail"]').fill(closePayload.financeReference);
  await form.locator('[name="financeChecked"]').check();
  await form.locator('[name="unfinishedObligationsStatus"]').check();
  for(const [key,value] of Object.entries(closePayload.clientAssessment)){
   if(key==='comment')await form.locator('[name="assessmentComment"]').fill(value);
   else await form.locator('[name="a_'+key+'"][value="'+value+'"]').check();
  }
  await form.locator('[name="closeNote"]').fill(closePayload.closeNote);
  assert.equal(await form.evaluate(f=>f.checkValidity()),true);
  // Same idempotency key as the existing rolled-back fixture.
  await form.evaluate((f,key)=>{f.dataset.requestKey=key;},closePayload.requestKey);
  page.once('dialog',d=>d.accept());
  const response=page.waitForResponse(r=>r.url().endsWith('/api/action')&&r.request().postDataJSON()?.type==='close_work_order');
  await form.locator('button[type="submit"]').click();
  const result=await response,body=await result.json();
  assert.equal(result.status(),200,body.error);
  const sent=result.request().postDataJSON().payload;
  assert.deepEqual({...sent,revision:Number(sent.revision)},closePayload);
  assert.deepEqual(errors,[]);
  console.log('ORDER_CLOSURE_CHROMIUM_375_390_NATIVE_FORM_LEGACY_DENY_EXACT_WRITER_PAYLOAD_PASS');
  await context.close();
  return {status:result.status(),body};
 }finally{await browser.close();}
}
