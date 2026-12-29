import assert from 'node:assert/strict';import {chromium} from 'playwright';
export async function checkCalendarMobile({base,owner,password,orderId,date}){
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{for(const width of [375,390]){
  const c=await b.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  const auth=await c.request.post(base+'/api/login',{headers:{Origin:base},data:{login:owner,password}});assert.equal(auth.status(),200);
  const state=await c.request.get(base+'/api/state');assert.equal(state.status(),200,await state.text());
  const p=await c.newPage();p.setDefaultTimeout(10000);const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(base);await p.click('#menuToggle');
  const button=p.locator('[data-tab="orders"]');const group=button.locator('xpath=ancestor::details[1]');if(await group.count()&&!await group.evaluate(e=>e.open))await group.locator('summary').click();await button.click();
  await p.getByText('AI TEST Runtime order',{exact:true}).first().click();
  const panel=p.locator('section[aria-label="График заказа"]');await panel.locator('[data-calendar-form="set_days"]').waitFor();
  const n=width===375?16:17;await panel.locator('input[name="plannedDays"]').fill(String(n));await panel.locator('[data-calendar-form="set_days"] button').click();await panel.getByText('График сохранён.',{exact:true}).waitFor();
  assert.equal(await panel.locator('input[name="plannedDays"]').inputValue(),String(n));
  const add=panel.locator('[data-calendar-form="add_dates"]');await add.locator('input[name="date"]').fill(date(width===375?14:20));await add.locator('[data-calendar-add-date]').click();await add.locator('input[name="date"]').nth(1).fill(date(width===375?16:22));await add.getByRole('button',{name:'Назначить выбранные дни'}).click();await panel.getByText('График сохранён.',{exact:true}).waitFor();
  const actual=await c.request.get(base+'/api/orders/calendar-plan?orderId='+orderId);assert.equal(actual.status(),200);const data=await actual.json();assert.equal(data.plannedDays,n);assert.ok(data.items.some(x=>x.date===date(width===375?14:20)));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
  await p.reload();await p.click('#menuToggle');const group2=p.locator('[data-tab="orders"]').locator('xpath=ancestor::details[1]');if(await group2.count()&&!await group2.evaluate(e=>e.open))await group2.locator('summary').click();await p.locator('[data-tab="orders"]').click();await p.getByText('AI TEST Runtime order',{exact:true}).first().click();await panel.locator('input[name="plannedDays"]').waitFor();assert.equal(await panel.locator('input[name="plannedDays"]').inputValue(),String(n));
  console.log('ORDER_CALENDAR_MOBILE_'+width+'_DISCONTIGUOUS_DATES_PERSIST_REOPEN_PASS');await c.close();
 }}finally{await b.close();}
}
