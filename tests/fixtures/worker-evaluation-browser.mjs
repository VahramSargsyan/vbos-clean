import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// Optional local test against the existing authenticated, disposable E2E server.
export async function verifyWorkerEvaluationBrowser({base,cookie,workerId,emptyWorkerId}){
 assert.equal(new URL(base).hostname,'127.0.0.1');
 const browser=await chromium.launch({executablePath:process.env.VBOS_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 try{
  for(const width of [375,390]){
   const ctx=await browser.newContext({viewport:{width,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
   const pair=cookie.split(';')[0],sep=pair.indexOf('=');await ctx.addCookies([{name:pair.slice(0,sep),value:pair.slice(sep+1),url:base}]);
   const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));
   // Pin fixture dates, not response contents. The browser still uses the genuine
   // owner-authenticated evaluation API and disposable PostgreSQL data.
   await p.route('**/api/worker-benchmarks?*',route=>{
    const url=new URL(route.request().url());url.searchParams.set('from','2026-11-04');url.searchParams.set('to','2026-11-04');return route.continue({url:url.href});
   });
   await p.goto(base);await p.locator('#menuToggle').click();
   await p.getByText('Исполнение и история',{exact:true}).click();await p.locator('[data-tab=workers]').click();
   const check=async(id,expected)=>{
    const btn=p.locator('[data-worker-benchmark-load="'+id+'"]');await btn.waitFor({state:'attached'});
    const details=btn.locator('xpath=ancestor::details[1]');if(await details.getAttribute('open')===null)await details.locator('summary').click();
    await btn.click();const result=details.locator('.worker-evaluation');await result.waitFor();
    assert.ok((await result.innerText()).includes(expected));
    assert.equal(await result.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   };
   await check(workerId,'93/100');await check(emptyWorkerId,'Нет достаточных данных');assert.deepEqual(errors,[]);await ctx.close();
  }
  console.log('WORKER_EVALUATION_V1_MOBILE_375_390_AUTH_HTTP_RENDER_PASS');
 }finally{await browser.close();}
}
