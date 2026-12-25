import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyGoalsBrowser({base,cookie}){
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const browser=await chromium.launch({executablePath:process.env.VBOS_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 try{
  for(const width of [375,390]){
   const ctx=await browser.newContext({viewport:{width,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
   const pair=cookie.split(';')[0],sep=pair.indexOf('=');
   await ctx.addCookies([{name:pair.slice(0,sep),value:pair.slice(sep+1),url:base}]);
   const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(base);
   await p.locator('#menuToggle').click();await p.locator('[data-tab=goals]').click();
   await p.locator('[data-year="2027"]').waitFor();assert.equal(await p.locator('[data-year]').count(),6);
   const y=p.locator('[data-year="2027"]');if(!(await y.getAttribute('open')!==null))await y.locator('summary').click();
   await y.locator('[data-open-goal]').click();assert.equal(await y.locator('[data-step]').isChecked(),true);
   assert.equal(await y.locator('progress').getAttribute('value'),'100');
   await y.locator('[data-step]').uncheck();await p.getByText('Сохранено.',{exact:true}).waitFor();
   assert.equal(await y.locator('progress').getAttribute('value'),'0');
   await y.locator('[data-step]').check();await p.getByText('Сохранено.',{exact:true}).waitFor();
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
   await ctx.close();
  }
  console.log('GOALS_V1_MOBILE_375_390_REOPEN_CHECKBOX_PASS');
 }finally{await browser.close();}
}
