import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyGoalsBrowser({base,cookie,lotusPackage}){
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
   for(const theme of ['dark','light']){
    await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    const geometry=await y.locator('.goals-check').evaluate(el=>{
     const row=el.getBoundingClientRect(), box=el.querySelector('input').getBoundingClientRect(), text=el.querySelector('span').getBoundingClientRect();
     return {rowWidth:row.width,boxWidth:box.width,boxHeight:box.height,textWidth:text.width,textLeft:text.left,textRight:text.right,rowRight:row.right,boxRight:box.right,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth};
    });
    assert.ok(geometry.boxWidth>=18&&geometry.boxWidth<=24&&geometry.boxHeight<=24,JSON.stringify(geometry));
    assert.ok(geometry.textWidth>=geometry.rowWidth-40&&geometry.textLeft>=geometry.boxRight&&geometry.textRight<=geometry.rowRight+1&&geometry.scrollWidth<=geometry.clientWidth+1,JSON.stringify(geometry));
   }
   await y.locator('[data-step]').uncheck();await p.getByText('Сохранено.',{exact:true}).waitFor();
   assert.equal(await y.locator('progress').getAttribute('value'),'0');
   await y.locator('[data-step]').check();await p.getByText('Сохранено.',{exact:true}).waitFor();
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
   const l=p.locator('[data-year="2026"]');if(await l.getAttribute('open')===null)await l.locator('summary').click();
   await l.locator('[data-open-goal]').click();
   if(width===375){
    await l.locator('[data-lotus-toggle]').click();await l.locator('[data-lotus-text]').fill(JSON.stringify(lotusPackage));await l.locator('[data-lotus-preview]').click();await l.locator('[data-lotus-confirm]').click();
    await l.locator('.lotus-petal').first().waitFor();assert.equal(await l.locator('.lotus-petal').count(),8);
   }
   await l.locator('[data-lotus-select="4"]').click();assert.equal(await l.locator('[data-lotus-task]').count(),8);assert.equal(await l.locator('.lotus-petal').count(),0);assert.equal(await l.locator('.lotus-grid').count(),1);assert.ok((await l.locator('[data-lotus-back]').innerText()).includes('Назад'));
   for(const theme of ['dark','light']){
    await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    const geometry=await l.locator('.lotus-task').first().evaluate(el=>({box:el.querySelector('input').getBoundingClientRect().width,w:el.clientWidth,sw:el.scrollWidth}));
    assert.ok(geometry.box>=18&&geometry.box<=24&&geometry.sw<=geometry.w+1,JSON.stringify(geometry));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   }
   const t=l.locator('[data-lotus-task]').first();
   if(width===375){await t.check();await l.locator('.goals-card-open progress[value="1.6"]').waitFor({state:'attached'});}
   assert.equal(await t.isChecked(),true);
   assert.equal(await l.locator('.goals-card-open progress').getAttribute('value'),width===375?'1.6':'2.3');
   await l.locator('[data-lotus-enter-task]').nth(1).click();assert.equal(await l.locator('[data-lotus-task]').count(),0);assert.equal(await l.locator('.lotus-grid').count(),1);
   if(width===375){
    await l.locator('[data-lotus-child-add] textarea').fill('Первая вложенная\nВторая вложенная');await l.locator('[data-lotus-child-add] button').click();
    await l.locator('[data-lotus-child]').first().waitFor();assert.equal(await l.locator('[data-lotus-child]').count(),2);
    await l.locator('[data-lotus-child]').first().check();
    await l.locator('.goals-lotus progress[value="50"]').waitFor({state:'attached'});
    assert.equal(await l.locator('.goals-card-open progress').getAttribute('value'),'2.3');
    await l.locator('[data-lotus-child]').nth(1).check();
    await l.locator('.goals-card-open progress[value="3.1"]').waitFor({state:'attached'});
    await l.locator('[data-lotus-child]').first().uncheck();
    await l.locator('.goals-card-open progress[value="2.3"]').waitFor({state:'attached'});
   }
   assert.equal(await l.locator('[data-lotus-child]').count(),2);assert.equal(await l.locator('[data-lotus-child]').first().isChecked(),false);assert.equal(await l.locator('[data-lotus-child]').nth(1).isChecked(),true);
   await l.locator('[data-lotus-back]').click();assert.equal(await l.locator('[data-lotus-task]').count(),8);assert.equal(await l.locator('[data-lotus-task]').nth(1).isDisabled(),true);
   await l.locator('[data-lotus-back]').click();assert.equal(await l.locator('.lotus-petal').count(),8);assert.equal(await l.locator('[data-lotus-task]').count(),0);
   await l.locator('[data-lotus-select="4"]').click();
   await l.locator('[data-lotus-mode="list"]').click();assert.equal(await l.locator('.lotus-list [data-lotus-task]').count(),8);assert.equal(await l.locator('.lotus-list [data-lotus-task]').first().isChecked(),true);
   await l.locator('.goals-original summary').click();assert.equal(await l.locator('[data-step]').count(),1);assert.equal(await l.locator('[data-step]').isChecked(),false);
   if(width===390){
    const batch={format:'vbos.business-goal-lotus.batch.v1',lotuses:[lotusPackage,{...lotusPackage,year:2027,goal:'Synthetic goal'}]};
    await p.locator('[data-batch-toggle]').click();await p.locator('[data-batch-file]').setInputFiles({name:'synthetic-batch.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(batch))});await p.locator('[data-batch-confirm]').waitFor();
    assert.equal(await p.getByText('2026 · Synthetic launch — уже есть, сохранится',{exact:true}).count(),1);
    assert.equal(await p.getByText('2027 · Synthetic goal — добавится 64 подзадачи',{exact:true}).count(),1);
    await p.locator('[data-batch-confirm]').click();
    await y.locator('.lotus-petal').first().waitFor();assert.equal(await y.locator('.lotus-petal').count(),8);
    await y.locator('.goals-original summary').click();assert.equal(await y.locator('[data-step]').isChecked(),true);
    assert.equal(await l.locator('.goals-card-open progress').getAttribute('value'),'2.3');
    const group=lotusPackage.groups[4],entry=(j)=>({year:2026,goal:lotusPackage.goal,group:group.title,task:group.tasks[j],titles:['Imported A','Imported B']});
    await p.locator('[data-batch-toggle]').click();await p.locator('[data-batch-file]').setInputFiles({name:'synthetic-children.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'vbos.business-goal-lotus.children.v1',entries:[entry(0),entry(1),entry(2)]}))});
    await p.locator('[data-batch-confirm]').waitFor();assert.ok((await p.locator('.goals-batch').innerText()).includes('1 задач получат 2 дополнительных подзадач'));
    await p.locator('[data-batch-confirm]').click();await p.locator('[data-batch-file]').waitFor({state:'detached'});
    await l.locator('[data-lotus-enter-task]').nth(2).click();await l.locator('[data-lotus-child]').first().waitFor();assert.equal(await l.locator('[data-lotus-child]').count(),2);
    assert.ok((await l.locator('.goals-lotus').innerText()).includes('Imported A'));
    assert.equal(await l.locator('.goals-card-open progress').getAttribute('value'),'2.3');
    await l.locator('[data-lotus-back]').click();
    const rename={year:2026,goal:lotusPackage.goal,group:group.title,task:group.tasks[0],rename:'Short title'};
    await p.locator('[data-batch-toggle]').click();
    await p.locator('[data-batch-file]').setInputFiles({name:'synthetic-review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'vbos.business-goal-lotus.review.v1',entries:[rename,entry(3)]}))});
    await p.getByText('2026 · '+group.title+' · '+group.tasks[0]+' — переименовать в «Short title»',{exact:true}).waitFor();
    await p.locator('[data-batch-confirm]').click();await p.locator('[data-batch-file]').waitFor({state:'detached'});
    assert.ok(await l.locator('[data-lotus-task]').first().isChecked());
    assert.ok((await l.locator('[data-lotus-enter-task]').first().innerText()).includes('Short title'));
    assert.equal(await p.locator('[data-goals-horizon]').getAttribute('value'),'1.2');
   }
   assert.deepEqual(errors,[]);
   await ctx.close();
  }
  console.log('GOALS_V1_AND_LOTUS_MOBILE_375_390_REOPEN_CHECKBOX_PASS');
 }finally{await browser.close();}
}
