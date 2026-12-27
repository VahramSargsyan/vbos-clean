// Actual local server; mobile viewport acceptance proof, not a real owner action.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyOrderChecklistBrowser({base,cookie,orderId,serviceId,selection,generate}){
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const browser=await chromium.launch({headless:true,...(process.env.VBOS_CHROMIUM_PATH?{executablePath:process.env.VBOS_CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote']});
 try{
  for(const width of generate?[375]:[375,390]){
   const ctx=await browser.newContext({viewport:{width,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
   const pair=cookie.split(';')[0],sep=pair.indexOf('=');await ctx.addCookies([{name:pair.slice(0,sep),value:pair.slice(sep+1),url:base}]);
   const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));
   await p.addInitScript(theme=>localStorage.setItem('vbos_theme',theme),width===375?'dark':'light');
   // Force a slow order panel to finish while the user is editing the checklist.
   let releaseSlow;const waitSlow=new Promise(resolve=>{releaseSlow=resolve;});
   if(generate)await p.route('**/api/orders/worklogs?**',async route=>{await waitSlow;await route.continue();});
   await p.goto(base,{waitUntil:'domcontentloaded'});await p.locator('#menuToggle').click();await p.locator('[data-tab="orders"]').click();
   await p.locator('[data-record-open="orders"][data-record-id="'+orderId+'"]').click();
   const root=p.locator('[data-c1-manual-order="'+orderId+'"]');await root.waitFor();await p.waitForTimeout(500);
   if(generate){
    await root.locator('[data-order-work-selection]').waitFor();
    const formCard=root.locator('.c1-box').first();
    assert.equal(await formCard.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(23, 27, 32)');
    assert.equal(await root.locator('select[name=areaMode]').first().inputValue(),'order');
    assert.ok(await root.locator('select[name=areaMode] option[value=order]').first().innerText());
    for(const [i,r] of selection.entries()){
     if(i)await root.getByRole('button',{name:'+ Ещё работа',exact:true}).click();
     await root.locator('select[name=serviceId][data-row="'+i+'"]').selectOption(serviceId);
     await root.locator('select[name=areaMode][data-row="'+i+'"]').selectOption('custom');
     const address=root.locator('input[name=area][data-row="'+i+'"]');
     await address.fill(r.area);
     if(i===0){
      const stable=await address.elementHandle();assert.ok(stable);
      const slowResponse=p.waitForResponse(res=>res.url().includes('/api/orders/worklogs?'));
      releaseSlow();await slowResponse;await p.waitForTimeout(250);
      assert.equal(await stable.evaluate(el=>el.isConnected&&document.activeElement===el),true);
      assert.equal(await address.inputValue(),r.area);
     }
     await root.locator('input[name=quantity][data-row="'+i+'"]').fill(String(r.quantity));
    }
    await root.getByRole('button',{name:'Создать чек-лист',exact:true}).click();
   }
   await root.locator('[data-execution-panel]').waitFor();
   assert.match(await root.locator('.c1-heading').innerText(),/Без сметы/);
   assert.equal(await root.locator('.c1-box').first().evaluate(el=>getComputedStyle(el).backgroundColor),width===375?'rgb(23, 27, 32)':'rgb(241, 238, 231)');
   assert.match(await root.innerText(),/материалы не рассчитаны/i);
   await root.locator('.c1-tabs [data-execution-action=screen][data-execution-id=works]').click();
   await root.getByRole('button',{name:selection[0].area,exact:true}).click();
   assert.match(await root.innerText(),/TEST roof works · 9 шт\./);
   if(!generate)assert.equal(await root.locator('[data-execution-task]').first().getAttribute('data-execution-status'),'DONE');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(errors,[]);await ctx.close();
  }
  console.log('C1_ORDER_SOURCE_THEME_FOCUS_ANDROID_WIDTH_'+(generate?'GENERATE_375':'REOPEN_375_390')+'_PASS');
 }finally{await browser.close();}
}
