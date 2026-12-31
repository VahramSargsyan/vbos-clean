import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyFeedbackBrowser({base,cookie,workerDayId,orderId}){
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 let workerCompleted=false;
 try{
  for(const width of [375,390]){
   const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   const [name,...value]=cookie.split('=');await context.addCookies([{name,value:value.join('='),url:base}]);
   const page=await context.newPage();page.setDefaultTimeout(18000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.locator('#menuToggle').waitFor({state:'visible'});
   // Wait for initial async Today reads before beginning edits.
   await page.locator('[data-today-refresh]').waitFor();await page.waitForFunction(()=>!document.querySelector('[data-today-refresh]')?.disabled);
   const feedback=page.locator('[aria-label="Обратная связь на сегодня"]');
   const wf=feedback.locator('form[data-act=worker_feedback_save]').filter({has:page.locator('input[name=workerDayId][value="'+workerDayId+'"]')});
   const cf=feedback.locator('form[data-act=customer_feedback_save]').filter({has:page.locator('input[name=orderId][value="'+orderId+'"]')});
   await wf.waitFor({state:"attached"});await cf.waitFor({state:"attached"});
   await wf.locator("..").locator(":scope > summary").click();await cf.locator("..").locator(":scope > summary").click();
   assert.equal(await wf.locator('[name=status]').inputValue(),'deferred');
   assert.equal(await cf.locator('[name=satisfaction]').inputValue(),'');
   assert.ok(await wf.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
   assert.ok(await cf.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await cf.locator('..').locator(':scope > details > summary').click();
   assert.match(await cf.locator('..').locator('textarea[readonly]').inputValue(),/от 0 до 10/);
   if(width===375){
    await cf.locator('[name=status]').selectOption('sent');
    const saved=page.waitForResponse(r=>r.url().endsWith('/api/action')&&r.request().postDataJSON()?.type==='customer_feedback_save');
    await cf.locator('button[type=submit]').click();
    assert.equal((await saved).status(),200);
    await page.waitForFunction(()=>!document.querySelector('[data-today-refresh]')?.disabled);
   }else{
    await cf.locator('[name=status]').selectOption('answered');
    await cf.locator('[name=functionStatus]').selectOption('not_checked');
    await cf.locator('[name=satisfaction]').fill('0');
    const saved=page.waitForResponse(r=>r.url().endsWith('/api/action')&&r.request().postDataJSON()?.type==='customer_feedback_save');
    await cf.locator('button[type=submit]').click();
    assert.equal((await saved).status(),200);
    await cf.waitFor({state:'detached'});
    await page.waitForFunction(()=>!document.querySelector('[data-today-refresh]')?.disabled);
    if(!await wf.isVisible())await wf.locator('..').locator(':scope > summary').click();
    await wf.locator('[name=status]').selectOption('discussed');
    await wf.locator('[name=wentWell]').fill('Синтетический факт сотрудника');
    await wf.locator('[name=difficulties]').fill('Синтетическая трудность');
    await wf.locator('[name=nextStep]').fill('Согласованный следующий шаг');
    const savedW=page.waitForResponse(r=>r.url().endsWith('/api/action')&&r.request().postDataJSON()?.type==='worker_feedback_save');
    await wf.locator('button[type=submit]').click();
    assert.equal((await savedW).status(),200);
    await wf.waitFor({state:'detached'});
    workerCompleted=true;
    await page.reload();await page.locator('#menuToggle').waitFor({state:'visible'});
    await page.locator('#menuToggle').click();await page.locator('[data-tab=orders]').click();
    await page.locator('details[data-order-status-group=done]>summary').click();
    await page.locator('[data-record-open="orders"][data-record-id="'+orderId+'"]').click();
    const panel=page.locator('.customer-feedback');await panel.locator('summary').first().click();
    assert.match(await panel.innerText(),/довольство: 0\/10/);
   }
   assert.deepEqual(errors,[]);
   await context.close();
  }
  assert.ok(workerCompleted);
  console.log('FEEDBACK_CHROMIUM_375_390_SHIFT_DEFERRED_CUSTOMER_SENT_ANSWERED_ZERO_RELOAD_PASS');
 }finally{await browser.close();}
}
