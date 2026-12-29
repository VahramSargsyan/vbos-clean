import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';
export async function checkLeadOwnerActivityMobile({base,owner,password,leadId}){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{for(const width of [375,390]){
  const ctx=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  assert.equal((await ctx.request.post(base+'/api/login',{headers:{Origin:base},data:{login:owner,password}})).status(),200);
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await page.goto(base);await page.click('#menuToggle');const crm=page.locator('[data-tab="crm"]'),grp=crm.locator('xpath=ancestor::details[1]');if(await grp.count()&&!await grp.evaluate(e=>e.open))await grp.locator('summary').click();await crm.click();
  const tile=page.locator('[data-crm-lead-open="'+leadId+'"]').first();await tile.waitFor({state:'attached'});const detail=tile.locator('xpath=ancestor::details[1]');if(await detail.count()&&!await detail.evaluate(e=>e.open))await detail.locator('summary').click();await tile.click();
  const card=page.locator('[data-lead-owner-activity]');await card.getByRole('button',{name:'Начать время лида'}).waitFor();
  const before=(await (await ctx.request.get(base+'/api/owner-activity?leadId='+leadId)).json()).leadSummary;
  await card.locator('select[name="summary"]').selectOption({label:'Смета и предложение'});await card.getByRole('button',{name:'Начать время лида'}).click();
  await card.getByRole('button',{name:'Стоп · сохранить время лида'}).waitFor();
  const active=(await (await ctx.request.get(base+'/api/owner-activity?leadId='+leadId)).json()).active;assert.equal(active.related_entity_id,leadId);assert.equal(active.summary,'Смета и предложение');
  const startTime=new Date(Date.now()+14400000-120000).toISOString().slice(0,16);
  const edit=await ctx.request.post(base+'/api/action',{headers:{Origin:base},data:{type:'owner_activity_update',payload:{id:active.id,revision:active.revision,activityClass:active.activity_class,summary:active.summary,notes:active.notes,startTime,requestKey:randomUUID(),leadId}}});assert.equal(edit.status(),200,await edit.text());
  await page.reload();await page.click('#menuToggle');const btn=page.locator('[data-tab="crm"]'),group=btn.locator('xpath=ancestor::details[1]');if(await group.count()&&!await group.evaluate(e=>e.open))await group.locator('summary').click();await btn.click();
  const tile2=page.locator('[data-crm-lead-open="'+leadId+'"]').first();await tile2.waitFor({state:'attached'});const det2=tile2.locator('xpath=ancestor::details[1]');if(await det2.count()&&!await det2.evaluate(e=>e.open))await det2.locator('summary').click();await tile2.click();
  await card.getByRole('button',{name:'Стоп · сохранить время лида'}).click();await card.getByRole('button',{name:'Начать время лида'}).waitFor();
  const after=await (await ctx.request.get(base+'/api/owner-activity?leadId='+leadId)).json();assert.equal(after.active,null);assert.equal(after.leadSummary.records,before.records+1);assert.ok(after.leadSummary.minutes>=before.minutes+2);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
  await ctx.close();console.log('LEAD_OWNER_ACTIVITY_MOBILE_'+width+'_CARD_START_STOP_TOTAL_PASS');
 }}finally{await browser.close();}
}
