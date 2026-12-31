import assert from 'node:assert/strict';
import {chromium} from 'playwright';
export async function verifyMethodsBrowser({base,cookie}){
 if(new URL(base).hostname!=='127.0.0.1')throw Error('LOCAL_DISPOSABLE_ONLY');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  for(const width of [375,390]){
   const ctx=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   const [name,...value]=cookie.split('=');
   await ctx.addCookies([{name,value:value.join('='),url:base}]);
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const nav=async tab=>{
    await page.locator('#menuToggle').click();
    await page.locator('summary').filter({hasText:'Инструменты'}).click().catch(()=>{});
    const target=page.locator('[data-tab="'+tab+'"]');
    if(!await target.isVisible())await page.locator('summary').filter({hasText:'Инструменты'}).click();
    await target.click();
   };
   await page.goto(base);await page.locator('#menuToggle').waitFor({state:'visible'});
   await nav('methods');
   await page.getByRole('button',{name:'+ Метод'}).waitFor();
   await page.locator('.method-category').first().waitFor();
   assert.equal(await page.locator('.method-category').count(),10);
   assert.equal(await page.locator('.method-category[open]').count(),0);
   assert.equal(await page.locator('.method-filters[open]').count(),0);
   assert.equal(await page.getByText('Синтетическое делегирование',{exact:true}).isVisible(),false);
   const leadership=page.locator('.method-category').filter({has:page.locator('summary b',{hasText:'Лидерство и развитие сотрудников'})});
   await leadership.locator(':scope > summary').click();
   await leadership.locator('.method-subcategory').filter({hasText:'Делегирование'}).locator('summary').click();
   await page.getByText('Синтетическое делегирование',{exact:true}).waitFor();
   await leadership.locator('.method-subcategory').filter({hasText:'Обратная связь'}).locator('summary').click();
   await page.getByText('Синтетическая похвала',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.locator('.method-filters > summary').click();
   await page.locator('#methodCategoryFilter').selectOption('Финансы и капитал');
   assert.doesNotMatch(await page.locator('#knowledgeList').innerText(),/Синтетическое делегирование/);
   await page.getByRole('button',{name:'+ Метод'}).click();
   const dialog=page.getByRole('dialog');
   assert.equal(await dialog.locator('[name=methodCategory]').inputValue(),'Финансы и капитал');
   assert.equal(await dialog.locator('[name=status]').inputValue(),'draft');
   await dialog.locator('[name=title]').fill('Синтетический резерв '+width);
   await dialog.locator('[name=methodSubcategory]').fill('Риски');
   await dialog.locator('[name=sourceName]').fill('Локальная тестовая книга');
   await dialog.locator('[name=summary]').fill('Пример только для TEST');
   await dialog.getByRole('button',{name:'Создать'}).click();
   await page.getByText('Синтетический резерв '+width,{exact:true}).waitFor();
   await page.getByText('Синтетический резерв '+width,{exact:true}).click();
   assert.match(await page.getByRole('dialog').innerText(),/Финансы и капитал \/ Риски/);
   assert.match(await page.getByRole('dialog').innerText(),/Локальная тестовая книга/);
   await page.getByRole('button',{name:'Закрыть окно'}).click();
   await page.reload();await page.locator('#menuToggle').waitFor({state:'visible'});await nav('methods');
   const finance=page.locator('.method-category').filter({has:page.locator('summary b',{hasText:'Финансы и капитал'})});
   await finance.locator(':scope > summary').click();
   await finance.locator('.method-subcategory > summary').click();
   await page.getByText('Синтетический резерв '+width,{exact:true}).waitFor();
   await page.locator('.method-filters > summary').click();
   await page.locator('#knowledgeSearchInput').fill('Синтетическая похвала');
   await page.getByText('Синтетическая похвала',{exact:true}).waitFor();
   assert.equal(await page.getByText('Синтетический резерв '+width,{exact:true}).count(),0);
   await nav('knowledge'); await page.locator('#knowledgeStatusFilter').selectOption('ALL');
   assert.equal(await page.getByText('Синтетический резерв '+width,{exact:true}).count(),0);
   await page.getByText('Синтетическое делегирование',{exact:true}).waitFor();
   assert.equal(errors.length,0,errors.join('\n'));
   await ctx.close();
   console.log('METHODS_MOBILE_'+width+'_CATEGORY_SAVE_RELOAD_SHARED_SOP_PASS');
  }
 }finally{await browser.close();}
}
