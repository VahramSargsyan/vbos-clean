// Native controls and textContent: imported values are never HTML.
export function mountBulkImport(root,{save,onImported,isAllowed,domain='services'}){
 const material=domain==='materials';const endpoint=material?'/api/estimator/materials/import':'/api/masters/services/import',kind=material?'materials_bulk_v1':'services_bulk_v1';
 const el=(tag,text,parent=root)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;parent.append(x);return x;};
 const box=el('details');el('summary',material?'Массовый импорт материалов (JSON)':'Массовый импорт услуг (JSON)',box);
 const file=el('input',undefined,box);file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label',material?'Файл импорта материалов':'Файл импорта услуг');
 const check=el('button','Проверить файл / результат',box);check.type='button';
 const status=el('p',material?'Только новые материалы. Действующие записи не изменяются.':'Только новые услуги. Материалы пока заблокированы.',box);status.setAttribute('role','status');
 const output=el('div',undefined,box);
 const confirm=el('button',material?'Подтвердить выбранные новые материалы':'Подтвердить выбранные новые услуги',box);confirm.type='button';confirm.className='primary';
 let packet=null,preview=null,busy=false,dead=false,allowed=false,uncertain=false,checks=[];
 function buttons(){file.disabled=busy||!allowed;check.disabled=busy||!allowed;confirm.disabled=busy||!allowed||uncertain||!preview||!checks.some(x=>x.checked);}
 function render(data){
  output.replaceChildren();checks=[];preview=null;
  if(data?.state==='imported'&&data.receipt?.kind===kind){
   uncertain=false;el('p','Сохранено: '+data.receipt.count,output);
   for(const x of data.receipt.inserted)el('p',x.entityId+' — '+(material?x.data.name+' · алиасы: '+x.data.aliases+' · характеристики: '+x.data.attributes:x.data.serviceName),output);
   el('small','Receipt: '+data.receipt.packageDigest,output);status.textContent='Запись подтверждена сервером.';return;
  }
  if(data?.state!=='preview'||!Array.isArray(data.rows)||!data.counts)throw Error('Ответ проверки не распознан.');
  preview=data;uncertain=false;const c=data.counts;
  el('p','Всего '+c.total+' · Новые '+c.new+' · Существуют '+c.existing+' · Похожие '+c.possible_duplicate+' · Конфликты '+c.conflict+' · Ошибки '+c.invalid,output);
  for(const row of data.rows){
   const card=el('div',undefined,output);card.className='ref-service-card';
   const label=el('label',undefined,card);
   if(row.status==='new'){const x=el('input',undefined,label);x.type='checkbox';x.checked=true;x.value=String(row.index);x.addEventListener('change',buttons);checks.push(x);}
   el('strong',(row.index+1)+'. '+(row.name||'Некорректная строка'),label);
   el('p',[row.category,row.unit,row.actionCode,row.notes].filter(Boolean).join(' · '),card);
   if(material){
    for(const [k,v] of Object.entries(row.classification||{}))if(v)el('p',k+': '+v,card);
    for(const a of row.aliases||[])el('p','Алиас: '+a.name+(a.languageCode?' ('+a.languageCode+')':''),card);
    for(const a of row.attributes||[])el('p',a.key+' #'+a.ordinal+': '+String(a.value??'неизвестно')+' '+a.unit+' · '+a.confidence+(a.evidenceRef?' · '+a.evidenceRef:''),card);
    if(row.evidenceRef)el('p','Источник: '+row.evidenceRef,card);
   }
   el('p',row.message+(row.matches?.length?' — '+row.matches.join(', '):''),card);
  }
  status.textContent=material?'Проверь материалы, характеристики и алиасы. Исключи ненужные строки.':'Проверь группу и исключи ненужные строки. Изменений существующих услуг нет.';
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
 file.addEventListener('change',()=>{packet=null;preview=null;checks=[];uncertain=false;output.replaceChildren();status.textContent='Файл выбран. Нажми «Проверить файл / результат».';buttons();});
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
