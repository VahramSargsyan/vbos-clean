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
   await p.goto(base,{waitUntil:'domcontentloaded'});await p.locator('#menuToggle').click();await p.locator('[data-tab="orders"]').click();
   await p.locator('[data-record-open="orders"][data-record-id="'+orderId+'"]').click();
   const root=p.locator('[data-c1-manual-order="'+orderId+'"]');await root.waitFor();await p.waitForTimeout(500);
   if(generate){
    await root.locator('[data-order-work-selection]').waitFor();
    for(const [i,r] of selection.entries()){
     if(i)await root.getByRole('button',{name:'+ Ещё работа',exact:true}).click();
     await root.locator('select[data-row="'+i+'"]').selectOption(serviceId);
     await root.locator('input[name=area][data-row="'+i+'"]').fill(r.area);
     await root.locator('input[name=quantity][data-row="'+i+'"]').fill(String(r.quantity));
    }
    await root.getByRole('button',{name:'Создать чек-лист',exact:true}).click();
   }
   await root.locator('[data-execution-panel]').waitFor();
   assert.match(await root.locator('.c1-heading').innerText(),/Без сметы/);
   assert.match(await root.innerText(),/материалы не рассчитаны/i);
   await root.locator('.c1-tabs [data-execution-action=screen][data-execution-id=works]').click();
   await root.getByRole('button',{name:selection[0].area,exact:true}).click();
   assert.match(await root.innerText(),/TEST roof works · 9 шт\./);
   if(!generate)assert.equal(await root.locator('[data-execution-task]').first().getAttribute('data-execution-status'),'DONE');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(errors,[]);await ctx.close();
  }
  console.log('C1_ORDER_SOURCE_ANDROID_WIDTH_'+(generate?'GENERATE_375':'REOPEN_375_390')+'_PASS');
 }finally{await browser.close();}
}
