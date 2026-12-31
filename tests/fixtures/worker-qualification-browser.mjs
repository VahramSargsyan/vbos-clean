import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyQualificationBrowser({base,cookie,workerId,emptyWorkerId}){
 const browser=await chromium.launch({executablePath:process.env.VBOS_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 try{for(const width of [375,390]){
  const ctx=await browser.newContext({viewport:{width,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
  const pair=cookie.split(';')[0],sep=pair.indexOf('=');await ctx.addCookies([{name:pair.slice(0,sep),value:pair.slice(sep+1),url:base}]);
  const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(base);await p.locator('#menuToggle').click();await p.getByText('Исполнение и история',{exact:true}).click();await p.locator('[data-tab=workers]').click();
  for(const [id,expected] of [[workerId,'H2'],[emptyWorkerId,width===375?'Не назначено':'H0']]){
   const btn=p.locator('[data-worker-qualification-load="'+id+'"]');await btn.waitFor({state:'attached'});
   const headline=btn.locator('xpath=ancestor::article[1]').locator('.worker-qualification-headline');assert.ok((await headline.innerText()).includes(id===workerId?'H2 — Помощник II':width===375?'Не назначен':'H0 — Кандидат'));
   const panel=btn.locator('xpath=ancestor::details[1]');if(await panel.getAttribute('open')===null)await panel.locator('summary').first().click();await btn.click();
   await panel.locator('form[data-act="worker_qualification_save"]').waitFor();
   assert.ok((await panel.innerText()).includes(expected));assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.equal(await panel.locator('select[name="rankCode"]').inputValue(),id===workerId?'H2':width===375?'':'H0');
   assert.equal(await panel.locator('select[name="coachingStage"]').inputValue(),id===workerId?'3':width===375?'':'1');
   if(id===emptyWorkerId&&width===375){
    const f=panel.locator('form[data-act="worker_qualification_save"]');
    await f.locator('select[name="rankCode"]').selectOption('H0');
    await f.locator('select[name="coachingStage"]').selectOption('1');
    await f.locator('textarea[name="changeNote"]').fill('Synthetic browser owner decision');
    const response=p.waitForResponse(r=>r.url().endsWith('/api/action')&&r.request().postDataJSON()?.type==='worker_qualification_save');
    await f.getByRole('button',{name:'Сохранить решение руководителя'}).click();
    const reply=await response;assert.equal(reply.status(),200);assert.equal((await reply.json()).item.rank_code,'H0');
    await panel.locator('summary').first().getByText(/H0/).waitFor({timeout:10000}).catch(async()=>{await panel.locator('form[data-act="worker_qualification_save"]').waitFor();assert.equal(await panel.locator('select[name="rankCode"]').inputValue(),'H0')});
    assert.ok((await headline.innerText()).includes('H0 — Кандидат'));
   }
  }
  assert.deepEqual(errors,[]);await ctx.close();
 }}finally{await browser.close();}
 console.log('WORKER_QUALIFICATION_V1_MOBILE_375_390_AUTH_HTTP_VIEW_AND_ROSTER_RANK_PASS');
}
