import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';
export async function checkOwnerActivityMobile({base,owner,password}){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  for(const width of [375,390]){
   const ctx=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   assert.equal((await ctx.request.post(base+'/api/login',{headers:{Origin:base},data:{login:owner,password}})).status(),200);
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.locator('form[data-act="owner_activity_start"][data-owner-now]').waitFor();
   const start=page.locator('form[data-act="owner_activity_start"][data-owner-now]');
   await start.locator('input[name="summary"]').fill('Synthetic mobile timer '+width);
   await start.getByRole('button',{name:'Начать отсчёт'}).click();
   await page.locator('form[data-act="owner_activity_stop"][data-owner-now]').waitFor();
   assert.match(await page.locator('.owner-activity-card').innerText(),/Synthetic mobile timer/);
   assert.equal(await page.locator('[data-owner-elapsed]').count(),1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const snapshot=await (await ctx.request.get(base+'/api/owner-activity')).json();
   const active=snapshot.active;assert.equal(active.status,'active');
   let minus=new Date(Date.now()+14400000-120000).toISOString().slice(0,16);
   // Fixture only: simulated elapsed time without waiting in the test.
   const update=await ctx.request.post(base+'/api/action',{headers:{Origin:base},data:{type:'owner_activity_update',payload:{id:active.id,revision:active.revision,activityClass:active.activity_class,summary:active.summary,notes:active.notes,startTime:minus,requestKey:randomUUID()}}});
   assert.equal(update.status(),200,await update.text());
   await page.reload();await page.locator('form[data-act="owner_activity_stop"][data-owner-now]').waitFor();
   await page.locator('form[data-act="owner_activity_stop"][data-owner-now]').getByRole('button',{name:/Стоп/}).click();
   await page.locator('form[data-act="owner_activity_start"][data-owner-now]').waitFor();
   const saved=await (await ctx.request.get(base+'/api/owner-activity')).json();
   assert.equal(saved.active,null);assert.ok(saved.items.some(x=>x.id===active.id&&x.status==='completed'&&x.duration_minutes>=2));
   await page.getByRole('button',{name:'История и исправления'}).click();await page.locator('#ownerActivitySection').waitFor();
   assert.match(await page.locator('#ownerActivitySection').innerText(),/Synthetic mobile timer/);assert.equal(errors.length,0,errors.join('\n'));
   await ctx.close();console.log('OWNER_ACTIVITY_MOBILE_'+width+'_DASHBOARD_START_STOP_HISTORY_PASS');
  }
 }finally{await browser.close();}
}
