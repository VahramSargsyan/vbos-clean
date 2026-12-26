import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyOrderPaymentPlanBrowser({base,cookie,order}){
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const browser=await chromium.launch({headless:true,...(process.env.VBOS_CHROMIUM_PATH?{executablePath:process.env.VBOS_CHROMIUM_PATH}:{})});
 try{
  const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  const pair=cookie.split(';')[0],sep=pair.indexOf('=');
  await context.addCookies([{name:pair.slice(0,sep),value:pair.slice(sep+1),url:base}]);
  const page=await context.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  async function open(){
   await page.goto(base,{waitUntil:'domcontentloaded'});
   await page.locator('#menuToggle').waitFor({state:'visible'});
   await page.locator('#menuToggle').click();
   const group=page.locator('details.nav-group').filter({has:page.locator('[data-tab="orders"]')});
   if(await group.count()&&!await group.evaluate(el=>el.open))await group.locator('summary').click();
   await page.locator('[data-tab="orders"]').click();
   await page.locator('[data-record-open="orders"][data-record-id="'+order.id+'"]').click();
   await page.locator('[data-order-payment-plan-form]').waitFor({state:'visible'});
  }
  await open();
  const form=page.locator('[data-order-payment-plan-form]');
  assert.equal(await form.locator('[name="amountAMD"]').inputValue(),'240000');
  for(const width of [375,390]){
   await page.setViewportSize({width,height:812});
   for(const theme of ['light','dark']){
    if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('#themeToggle').click();
    const b=await page.locator('.order-work-actions button').evaluateAll(es=>es.map(e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y,w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height,primary:e.classList.contains('primary')})));
    assert.equal(b.length,2);assert.equal(b[0].primary,true);assert.equal(b[1].primary,false);
    assert.ok(Math.abs(b[0].w-b[1].w)<1&&b[1].y-(b[0].y+b[0].h)>=8);
    const assign=await page.locator('.order-worker-assign button').boundingBox();assert.ok(assign&&Math.abs(assign.width-b[0].w)<2);
    assert.ok(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
   }
  }
  await form.locator('[name="amountAMD"]').fill('250000');
  await form.locator('[name="dueDate"]').fill('2026-12-30');
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/orders/payment-plan')&&r.request().method()==='POST');
  await form.locator('button[type="submit"]').click();
  const res=await saved,body=await res.json();assert.equal(res.status(),200,body.error);assert.equal(body.plan.amountAMD,'250000');
  await page.locator('.order-payment-plan').getByText('План сохранён. Финансовые операции не созданы.').waitFor({state:'visible'});
  await open();assert.equal(await form.locator('[name="amountAMD"]').inputValue(),'250000');assert.equal(await form.locator('[name="dueDate"]').inputValue(),'2026-12-30');
  const timeForm=page.locator('[data-order-time-plan-form]');
  await timeForm.waitFor({state:'visible'});
  assert.equal(await timeForm.locator('[name="hours"]').inputValue(),'16');
  for(const width of [375,390]){await page.setViewportSize({width,height:812});assert.ok(await timeForm.evaluate(f=>f.scrollWidth<=f.clientWidth+1));}
  await timeForm.locator('[name="hours"]').fill('15');
  await timeForm.locator('[name="minutes"]').fill('30');
  const timeSaved=page.waitForResponse(r=>r.url().endsWith('/api/orders/time-plan')&&r.request().method()==='POST');
  await timeForm.locator('button[type="submit"]').click();
  const timeRes=await timeSaved,timeBody=await timeRes.json();assert.equal(timeRes.status(),200,timeBody.error);assert.equal(timeBody.plan.plannedMinutes,930);
  await page.locator('.order-time-plan').getByText('План времени сохранён.').waitFor({state:'visible'});
  await open();await timeForm.waitFor({state:'visible'});assert.equal(await timeForm.locator('[name="hours"]').inputValue(),'15');assert.equal(await timeForm.locator('[name="minutes"]').inputValue(),'30');
  assert.equal(await form.locator('[name="amountAMD"]').inputValue(),'250000');
  console.log('ORDER_TIME_PLAN_CHROMIUM_375_390_SAVE_REOPEN_PAYMENT_UNCHANGED_PASS');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('ORDER_PAYMENT_PLAN_CHROMIUM_375_390_LIGHT_DARK_SAVE_REOPEN_PASS');
 }finally{await browser.close();}
}
