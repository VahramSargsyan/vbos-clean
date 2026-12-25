// Actual isolated HTTP + Chromium; never use the working app.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyRealPilotBrowser({base,cookie,orderId,mainId,mainTitle}){
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const exe=process.env.VBOS_CHROMIUM_PATH;
 const browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote']});
 try{
  for(const width of [375,390]){
   const ctx=await browser.newContext({viewport:{width,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
   const pair=cookie.split(';')[0],sep=pair.indexOf('=');
   await ctx.addCookies([{name:pair.slice(0,sep),value:pair.slice(sep+1),url:base}]);
   const p=await ctx.newPage();p.setDefaultTimeout(15000);
   const errors=[];p.on('pageerror',e=>errors.push(String(e)));
   await p.goto(base,{waitUntil:'domcontentloaded'});
   await p.locator('#menuToggle').click();
   await p.locator('[data-tab="orders"]').click();
   await p.locator('[data-record-open="orders"][data-record-id="'+orderId+'"]').click();
   const root=p.locator('[data-c1-estimate-order="'+orderId+'"]');
   await root.locator('[data-execution-panel]').waitFor();
   // Wait for ordinary order history/finance reads to stop replacing the root.
   await p.waitForTimeout(300);
   assert.match(await root.locator('.c1-heading').innerText(),/Пилот/);
   await root.locator('[data-execution-action=screen][data-execution-id=works]').click();
   await root.getByRole('button',{name:'Общие магистрали',exact:true}).click();
   const main=root.locator('[data-execution-task="'+mainId+'"]');
   await main.waitFor();assert.match(await main.innerText(),new RegExp(mainTitle));
   assert.equal(await main.getAttribute('data-execution-status'),'DONE');
   await root.locator('[data-execution-action=screen][data-execution-id=agreement]').click();
   assert.ok(await root.getByText(mainTitle,{exact:true}).count());
   assert.equal(await root.getByRole('button',{name:'Всё по SOP / по смете'}).count(),0);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(errors,[]);
   await ctx.close();
  }
  console.log('C1_REAL_PILOT_MOBILE_HTTP_ORDER_REOPEN_MANUAL_SCOPE_VISIBLE_375_390_PASS');
 }finally{await browser.close();}
}
