// Native controls and textContent: imported values are never HTML.
export function mountBulkImport(root,{save,onImported,isAllowed,domain='services',initialPacket=null,onBusy=()=>{}}){
 if(domain==='receipts')return mountReceipt(root,{save,onImported,isAllowed,initialPacket,onBusy});
 const creating=domain==='cards',recipes=domain==='recipes'||creating,material=domain==='materials',prices=domain==='prices';const endpoint=recipes?'/api/estimator/cards/recipes/import':prices?'/api/estimator/material-prices/import':material?'/api/estimator/materials/import':'/api/masters/services/import',kind=creating?'cards_bulk_v1':recipes?'card_recipes_bulk_v1':prices?'material_prices_bulk_v1':material?'materials_bulk_v1':'services_bulk_v1';
 const el=(tag,text,parent=root)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;parent.append(x);return x;};
 const box=el(initialPacket?'section':'details');if(prices)box.className='material-price-import';el(initialPacket?'h3':'summary',creating?'Массовый импорт карточек (JSON)':recipes?'Материалы карточек (JSON)':prices?'Загрузить цены материалов (JSON)':material?'Массовый импорт материалов (JSON)':'Массовый импорт услуг (JSON)',box);
 const file=initialPacket?null:el('input',undefined,box);if(file){file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label',creating?'Файл новых карточек':recipes?'Файл рецептов карточек':prices?'Файл цен материалов':material?'Файл импорта материалов':'Файл импорта услуг');}
 const check=el('button','Проверить файл / результат',box);check.type='button';
 const status=el('p',creating?'Создаются только выбранные новые карточки с материалами. Старые карточки не изменяются.':recipes?'Добавляются только выбранные новые позиции. Старые нормы сохраняются.':prices?'Проверь новые и изменённые цены. Запись только после подтверждения.':material?'Только новые материалы. Действующие записи не изменяются.':'Только новые услуги.',box);status.setAttribute('role','status');
 if(prices){const help=el('details',undefined,box);help.className='material-price-format';el('summary','Формат файла JSON',help);el('p','До 100 строк за раз. Название + единица определяют запись; цена в AMD. Повтор файла не создаёт дублей.',help);el('pre',JSON.stringify({version:1,operation:'material_prices.upsert',rows:[{name:'Труба PEX 16',unit:'м',priceAMD:'500'}]},null,2),help);}
 const output=el('div',undefined,box);
 const confirm=el('button',creating?'Создать выбранные карточки':recipes?'Добавить материалы в выбранные карточки':prices?'Сохранить выбранные цены':material?'Подтвердить выбранные новые материалы':'Подтвердить выбранные новые услуги',box);confirm.type='button';confirm.className='primary';
 let packet=initialPacket,preview=null,busy=false,dead=false,allowed=false,uncertain=false,checks=[];
 function buttons(){onBusy(busy);if(file)file.disabled=busy||!allowed;check.disabled=busy||!allowed;confirm.disabled=busy||!allowed||uncertain||!preview||!checks.some(x=>x.checked);}
 function render(data){
  output.replaceChildren();checks=[];preview=null;
  if(data?.state==='imported'&&data.receipt?.kind===kind){
   uncertain=false;el('p','Сохранено: '+data.receipt.count,output);
   for(const x of data.receipt.inserted)el('p',x.entityId+' — '+(creating?x.data.name+' · создано, материалов: '+x.data.added:recipes?x.data.name+' · добавлено '+x.data.added:prices?x.data.name+' · '+x.data.unit+' · '+(x.beforeAMD===null?'новая':x.beforeAMD+' →')+' '+x.data.priceAMD+' AMD':material?x.data.name+' · алиасы: '+x.data.aliases+' · характеристики: '+x.data.attributes:x.data.serviceName),output);
   el('small','Receipt: '+data.receipt.packageDigest,output);status.textContent='Запись подтверждена сервером.';return;
  }
  if(data?.state!=='preview'||!Array.isArray(data.rows)||!data.counts)throw Error('Ответ проверки не распознан.');
  preview=data;uncertain=false;const c=data.counts;
  el('p','Всего '+c.total+' · Новые '+c.new+(prices?' · Изменены '+c.update:'')+' · Существуют '+c.existing+' · Похожие '+c.possible_duplicate+' · Конфликты '+c.conflict+' · Ошибки '+c.invalid,output);
  for(const row of data.rows){
   const card=el('div',undefined,output);card.className='ref-service-card';
   const label=el('label',undefined,card);label.className='bulk-import-choice';
   if(row.status==='new'||prices&&row.status==='update'){const x=el('input',undefined,label);x.type='checkbox';x.checked=row.status==='new';x.value=String(row.index);x.addEventListener('change',buttons);checks.push(x);}
   el('strong',(row.index+1)+'. '+(row.name||'Некорректная строка'),label);
   el('p',prices?[row.unit,row.priceAMD!==undefined?(row.beforeAMD==null?'':row.beforeAMD+' → ')+row.priceAMD+' AMD':''].filter(Boolean).join(' · '):[row.category,row.unit,row.actionCode,row.notes].filter(Boolean).join(' · '),card);
   if(recipes)for(const m of row.materials||[])el('p',m.name+' · '+m.quantity+' '+m.unit+' · '+(m.status==='new'?'добавить':'уже есть'),card);
   if(material){
    for(const [k,v] of Object.entries(row.classification||{}))if(v)el('p',k+': '+v,card);
    for(const a of row.aliases||[])el('p','Алиас: '+a.name+(a.languageCode?' ('+a.languageCode+')':''),card);
    for(const a of row.attributes||[])el('p',a.key+' #'+a.ordinal+': '+String(a.value??'неизвестно')+' '+a.unit+' · '+a.confidence+(a.evidenceRef?' · '+a.evidenceRef:''),card);
    if(row.evidenceRef)el('p','Источник: '+row.evidenceRef,card);
   }
   el('p',row.message+(row.matches?.length?' — '+row.matches.join(', '):''),card);
  }
  status.textContent=creating?'Проверь новые карточки, работы и нормы. Выбери нужные карточки для создания.':recipes?'Проверь каждую карточку и нормы. Существующие позиции не изменяются.':prices?'Новые цены выбраны. Изменения существующих цен отметь отдельно.':material?'Проверь материалы, характеристики и алиасы. Исключи ненужные строки.':'Проверь группу и исключи ненужные строки. Изменений существующих услуг нет.';
 }
 async function verify(){
  if(busy||dead||!allowed||!isAllowed())return;busy=true;buttons();
  try{
   if(!packet){const f=file.files?.[0];if(!f||f.size>131072)throw Error('Выбери JSON-файл не больше 128 КиБ.');packet=JSON.parse(await f.text());}
   const data=await save(endpoint+'/preview',{packet});
   if(dead)return;render(data);if(data.state==='imported')void onImported();
  }catch(e){if(!dead){preview=null;status.textContent=e.message||'Проверка не выполнена.';}}
  finally{busy=false;if(!dead)buttons();}
 }
 file?.addEventListener('change',()=>{packet=null;preview=null;checks=[];uncertain=false;output.replaceChildren();status.textContent='Файл выбран. Нажми «Проверить файл / результат».';buttons();});
 check.addEventListener('click',()=>void verify());
 confirm.addEventListener('click',async()=>{
  if(busy||dead||!allowed||!isAllowed()||uncertain||!preview)return;
  const selected=checks.filter(x=>x.checked).map(x=>Number(x.value));if(!selected.length)return;
  const previewDigest=preview.previewDigest;busy=true;uncertain=true;buttons();
  try{const data=await save(endpoint+'/confirm',{packet,selected,previewDigest});if(dead)return;if(data?.state!=='imported')throw Error('Результат не подтверждён.');render(data);void onImported();}
  catch(e){if(!dead){preview=null;status.textContent=(e.message||'Результат неизвестен.')+' Нажми «Проверить файл / результат» перед новым подтверждением.';}}
  finally{busy=false;if(!dead)buttons();}
 });
 buttons();return {setAllowed(v){allowed=v===true;buttons();},unmount(){dead=true;}};
}

function mountReceipt(root,{save,onImported,isAllowed,initialPacket=null,onBusy=()=>{}}){
 const add=(parent,tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;parent.append(e);return e;};
 const box=add(root,initialPacket?'section':'details');add(box,initialPacket?'h3':'summary','Импорт закупочного чека (JSON)');
 const file=initialPacket?null:add(box,'input');if(file){file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','JSON закупочного чека');file.style.maxWidth='100%';}
 const check=add(box,'button','Проверить файл / результат');check.type='button';
 const status=add(box,'p','Одна закупка целиком. Финансовый расход не создаётся.');status.setAttribute('role','status');
 const out=add(box,'div');const confirm=add(box,'button','Подтвердить закупку без финансовой проводки');confirm.type='button';confirm.className='primary';
 let packet=initialPacket,preview=null,choices={mappings:[]},busy=false,dead=false,allowed=false,uncertain=false;
 function buttons(){onBusy(busy);if(file)file.disabled=busy||!allowed;check.disabled=busy||!allowed;confirm.disabled=busy||!allowed||uncertain||!preview?.ready;for(const x of out.querySelectorAll('select'))x.disabled=busy||!allowed;}
 function invalidate(){preview=null;status.textContent='Сопоставление изменено. Проверь файл ещё раз.';buttons();}
 function render(x){
  out.replaceChildren();preview=null;
  if(x?.state==='imported'&&x.receipt?.receiptImport?.kind==='receipt_import_v1'){
   uncertain=false;add(out,'p','Закупка подтверждена: '+x.receipt.purchaseId);
   const digest=add(out,'small','Receipt: '+x.receipt.receiptImport.packageDigest);digest.style.overflowWrap='anywhere';
   status.textContent='Закупка сохранена. Финансовая проводка не создавалась.';return;
  }
  if(x?.state!=='preview')throw Error('Ответ проверки не распознан.');
  preview=x;uncertain=false;
  const s=x.summary;
  add(out,'p',[s.date,s.supplierName,s.number,s.total,s.currency].filter(v=>v!=null).join(' · '));
  add(out,'p','Скидка: '+(s.discountTotal??'не указана')+' · Налог: '+(s.taxTotal??'не указан'));
  add(out,'p','Оплата: '+(s.paymentMethod??'не указана')+' · Объект: '+(s.objectId??'не указан'));
  add(out,'p','Finance: '+s.financeReview+' · запись выключена');
  if(x.supplierCandidates.length){
   const label=add(out,'label','Поставщик');const select=add(label,'select');add(select,'option','Выбери поставщика').value='';
   for(const a of x.supplierCandidates)add(select,'option',a.label).value=a.id;select.value=x.supplierId??'';
   select.addEventListener('change',()=>{choices.supplierId=select.value||null;choices.mappings=[];invalidate();});
  }
  for(const r of x.rows){
   const card=add(out,'div');card.className='ref-service-card';add(card,'strong',r.position+'. '+(r.name??'Нет названия'));
   add(card,'p',[r.quantity,r.unit,'×',r.unitPrice??'?', '=',r.lineTotal??'?'].join(' '));
   add(card,'p','Скидка: '+(r.discount??'?')+' · Налог: '+(r.tax??'?')+' · '+r.taxTreatment);
   for(const a of r.attributes??[])add(card,'p',a.key+': '+String(a.value)+' '+a.unit);
   add(card,'p',r.message);
   if(r.options.length){
    const label=add(card,'label','Материал / упаковка');const sel=add(label,'select');add(sel,'option','Выбрать').value='';
    for(const [i,o] of r.options.entries())add(sel,'option',o.label+' · '+o.materialId).value=String(i);
    const at=r.options.findIndex(o=>r.mapping&&o.materialId===r.mapping.materialId&&o.offerId===r.mapping.offerId&&o.packRevision===r.mapping.packRevision);sel.value=at<0?'':String(at);
    sel.addEventListener('change',()=>{choices.mappings=choices.mappings.filter(m=>m.position!==r.position);if(sel.value!==''){const {label,...m}=r.options[Number(sel.value)];choices.mappings.push({position:r.position,...m});}invalidate();});
   }
  }
  for(const issue of x.issues)add(out,'p',issue);
  status.textContent=x.ready?'Проверь все позиции и итог. Подтверждается весь чек.':'Сначала устрани замечания; частичная закупка запрещена.';
 }
 async function verify(){if(busy||dead||!allowed||!isAllowed())return;busy=true;buttons();
  try{if(!packet){const f=file.files?.[0];if(!f||f.size>131072)throw Error('JSON до 128 КиБ.');packet=JSON.parse(await f.text());}const x=await save('/api/estimator/materials/receipts/import/preview',{packet,choices});if(!dead){render(x);if(x.state==='imported')void onImported();}}
  catch(e){if(!dead){preview=null;status.textContent=e.message||'Проверка не выполнена.';}}finally{busy=false;if(!dead)buttons();}
 }
 file?.addEventListener('change',()=>{packet=null;preview=null;choices={mappings:[]};uncertain=false;out.replaceChildren();buttons();});
 check.addEventListener('click',()=>void verify());
 confirm.addEventListener('click',async()=>{if(busy||dead||!allowed||!isAllowed()||uncertain||!preview?.ready)return;
  busy=true;uncertain=true;buttons();try{const x=await save('/api/estimator/materials/receipts/import/confirm',{packet,choices,previewDigest:preview.previewDigest});if(!dead){if(x.state!=='imported')throw Error('Результат неизвестен.');render(x);void onImported();}}
  catch(e){if(!dead){preview=null;status.textContent=(e.message||'Результат неизвестен.')+' Проверь тот же файл перед повтором.';}}finally{busy=false;if(!dead)buttons();}
 });
 buttons();return {setAllowed(v){allowed=v===true;buttons();},unmount(){dead=true;}};
}

// Reference prices are independent of the old MAT catalog authority and calculator.
export function mountMaterialPriceList(root,{load,save,isAllowed,externalImport=false,onReady=()=>{}}){
 const el=(tag,text,parent=root)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;parent.append(x);return x;};
 el('h2','Прайс материалов');
 el('p','Справочные цены AMD за единицу для новых расчётов. Сохранённые сметы, закупки и финансы не изменяются.');
 const bulk=el('div'),status=el('p','Загрузка прайса…');status.setAttribute('role','status');
 const search=el('input');search.type='search';search.placeholder='Название материала';search.setAttribute('aria-label','Поиск материала');
 const refresh=el('button','Найти / обновить');refresh.type='button';
 const list=el('div'),more=el('button','Ещё');more.type='button';more.hidden=true;
 let next=null,query='',busy=false,dead=false,ready=false;
 const panel=externalImport?null:mountBulkImport(bulk,{domain:'prices',save,isAllowed:()=>!dead&&ready&&isAllowed(),onImported:()=>read(false)});
 async function read(append){
  if(dead||busy||!isAllowed())return;
  busy=true;refresh.disabled=true;more.disabled=true;
  if(!append){query=search.value.trim();next=null;list.replaceChildren();}
  try{
   const p=new URLSearchParams({q:query,offset:String(append?next:0)});
   const result=await load('/api/estimator/material-prices?'+p);
   if(dead)return;
   if(result?.ready!==true||!Array.isArray(result.items))throw Error('Прайс не готов.');
   ready=true;panel?.setAllowed(true);onReady();next=result.nextOffset;
   for(const row of result.items){const card=el('div',undefined,list);card.className='ref-service-card';el('strong',row.name,card);el('p',row.priceAMD+' AMD / '+row.unit,card);}
   status.textContent=list.childElementCount?'Справочный прайс · показано '+list.childElementCount:'Прайс пока пуст.';
  }catch(e){if(!dead){ready=false;panel?.setAllowed(false);onReady();next=null;status.textContent=e.message||'Прайс недоступен.';}}
  finally{busy=false;if(!dead){refresh.disabled=false;more.disabled=false;more.hidden=next===null;}}
 }
 refresh.addEventListener('click',()=>void read(false));more.addEventListener('click',()=>void read(true));
 search.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void read(false);}});
 void read(false);return {isReady:()=>ready,refresh:()=>read(false),unmount(){dead=true;panel?.unmount();}};
}

// A single entry point; exact operation routing only. The original preview and confirmation remain the only write path.
export function materialImportDomain(packet){
 if(!packet||typeof packet!=='object'||Array.isArray(packet)||packet.version!==1||!Array.isArray(packet.rows)||!packet.rows.length||packet.rows.length>100||Object.keys(packet).some(k=>!['version','operation','rows'].includes(k)))throw Error('Неверный формат пакета JSON.');
 switch(packet.operation){case 'materials.create':return 'materials';case 'material_prices.upsert':return 'prices';case 'receipts.import':return 'receipts';case 'card_recipes.append':return 'recipes';case 'cards.create':return 'cards';default:throw Error('Неизвестный тип операции JSON.');}
}
export function mountUniversalMaterialImport(root,{save,onImported,isAllowed}){
 const add=(tag,t,parent=root)=>{const x=document.createElement(tag);if(t!==undefined)x.textContent=t;parent.append(x);return x;};
 const button=add('button','Загрузить JSON');button.type='button';button.className='primary wide material-universal-upload';button.setAttribute('aria-expanded','false');
 const body=add('section');body.hidden=true;body.className='material-universal-body';
 const file=add('input',undefined,body);file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','Файл материалов, цен, рецептов или закупки');
 const status=add('p','Выбери файл материалов, цен, рецептов карточек или закупочного чека.',body);status.setAttribute('role','status');
 const target=add('div',undefined,body);let panel=null,domain=null,dead=false,generation=0,busy=false;
 const refresh=()=>{panel?.setAllowed(!dead&&isAllowed(domain));};
 button.addEventListener('click',()=>{body.hidden=!body.hidden;button.setAttribute('aria-expanded',String(!body.hidden));});
 file.addEventListener('change',async()=>{
  if(dead||busy)return;const ticket=++generation;panel?.unmount();panel=null;domain=null;target.replaceChildren();
  try{const f=file.files?.[0];if(!f||f.size>131072)throw Error('Выбери JSON до 128 КиБ.');const packet=JSON.parse(await f.text());if(dead||ticket!==generation)return;domain=materialImportDomain(packet);
   const label={materials:'Новые материалы',prices:'Цены материалов',receipts:'Закупочный чек',recipes:'Материалы карточек',cards:'Новые карточки приборов'}[domain];status.textContent='Распознано: '+label+'. Проверь файл перед сохранением.';
   panel=mountBulkImport(target,{domain,initialPacket:packet,save,isAllowed:()=>!dead&&isAllowed(domain),onImported:()=>onImported(domain),onBusy:v=>{busy=v;file.disabled=v;}});refresh();
  }catch(e){if(!dead&&ticket===generation)status.textContent=String(e.message||e);}
 });
 return {setAllowed:refresh,unmount(){dead=true;generation++;panel?.unmount();}};
}
