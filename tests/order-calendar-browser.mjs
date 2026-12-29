import assert from 'node:assert/strict';import {chromium} from 'playwright';
export async function checkCalendarMobile({base,owner,password,orderId,date,completedLead}){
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
  console.log('ORDER_CALENDAR_MOBILE_'+width+'_DISCONTIGUOUS_DATES_PERSIST_REOPEN_PASS');
  await p.click('#menuToggle');const sb=p.locator('[data-tab="schedule"]'),sg=sb.locator('xpath=ancestor::details[1]');if(await sg.count()&&!await sg.evaluate(e=>e.open))await sg.locator('summary').click();await sb.click();
  const toolbar=p.locator('.schedule-period-toolbar');await toolbar.waitFor();await p.locator('[data-schedule-day]').first().waitFor();await toolbar.locator('[data-schedule-mode="month"]').click();await p.locator('[data-schedule-day]').first().waitFor();
  const anchor=p.locator('#scheduleAnchor');await anchor.locator('input[name="anchorDate"]').fill('2026-12-29');await anchor.locator('button[type="submit"]').click();
  await p.locator('[data-schedule-day="2026-12-01"]').waitFor();
  assert.match(await p.locator('.schedule-period-heading').innerText(),/декабрь 2026/i);
  const progress=p.locator('.schedule-progress-summary');await progress.first().waitFor();assert.equal(await progress.count(),2);assert.match(await progress.first().innerText(),/Выполнение за месяц/);assert.match(await progress.last().innerText(),/Выполнение за день/);
  assert.match(await progress.first().innerText(),/отменено.*переносов/);
  assert.ok(await progress.first().evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  console.log('CALENDAR_PROGRESS_MOBILE_'+width+'_MONTH_DAY_LAYOUT_PASS');
  await toolbar.getByRole('button',{name:'Следующий месяц'}).click();await p.locator('[data-schedule-day="2027-01-04"]').waitFor();assert.match(await p.locator('.schedule-period-heading').innerText(),/январь 2027/i);
  await toolbar.getByRole('button',{name:'Предыдущий месяц'}).click();await p.locator('[data-schedule-day="2026-12-01"]').waitFor();
  await toolbar.locator('[data-schedule-mode="week"]').click();await p.locator('[data-schedule-day]').first().waitFor();assert.equal(await toolbar.locator('[data-schedule-mode="week"]').getAttribute('aria-pressed'),'true');
  const before=await anchor.locator('input[name="anchorDate"]').inputValue();await toolbar.getByRole('button',{name:'Следующая неделя'}).click();await p.locator('[data-schedule-day]').first().waitFor();assert.notEqual(await anchor.locator('input[name="anchorDate"]').inputValue(),before);
  await toolbar.getByRole('button',{name:'Вернуться к сегодняшней дате'}).click();await p.locator('[data-schedule-day]').first().waitFor();
  const geom=await toolbar.evaluate(e=>{const b=[...e.querySelectorAll('button')].map(x=>({text:x.textContent,w:x.clientWidth,scroll:x.scrollWidth,y:x.getBoundingClientRect().y}));return {b,inside:e.scrollWidth<=e.clientWidth+1};});assert.equal(geom.inside,true,JSON.stringify(geom));assert.ok(geom.b.every(x=>x.scroll<=x.w+1),JSON.stringify(geom));assert.ok(geom.b.every(x=>Math.abs(x.y-geom.b[0].y)<2),JSON.stringify(geom));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
  console.log('CALENDAR_NAV_MOBILE_'+width+'_MONTH_WEEK_TODAY_SINGLE_ROW_PASS');
  await p.click('#menuToggle');const crm=p.locator('[data-tab="crm"]'),cg=crm.locator('xpath=ancestor::details[1]');if(await cg.count()&&!await cg.evaluate(e=>e.open))await cg.locator('summary').click();await crm.click();
  const pending=p.locator('[data-lead-order-recovery]');await pending.locator('summary').click();await pending.getByText('Synthetic historical handoff',{exact:false}).first().click();
  const complete=p.locator('[data-legacy-lead-complete="'+completedLead+'"]');await complete.waitFor();p.once('dialog',d=>d.accept());await complete.click();await p.locator('[data-legacy-lead-reopen="'+completedLead+'"]').waitFor();assert.equal(await p.locator('[data-crm-won-order-open="'+completedLead+'"]').count(),0);
  await p.locator('[data-crm-back]').first().click();const done=p.locator('[data-legacy-lead-history]');await done.locator('summary').click();await done.getByText('Synthetic historical handoff',{exact:false}).first().click();p.once('dialog',d=>d.accept());await p.locator('[data-legacy-lead-reopen="'+completedLead+'"]').click();await complete.waitFor();
  console.log('LEGACY_LEAD_COMPLETION_MOBILE_'+width+'_MARK_HISTORY_RESTORE_PASS');await c.close();
 }}finally{await b.close();}
}
