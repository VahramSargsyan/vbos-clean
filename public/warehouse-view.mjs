import {estimateCatalogMaterialId} from './estimate-combined-projection.mjs';
const url='/api/estimator/warehouse';
const kinds={count:'Инвентаризация',in:'Приход',out:'Выдача',return:'Возврат'};
const scale=10n**12n;
function amount(value){
 const [whole,fraction='']=value.split('.');
 return BigInt(whole)*scale+BigInt(fraction.padEnd(12,'0'));
}
function show(n){
 return String(n/scale)+('.'+String(n%scale).padStart(12,'0')).replace(/0+$/,'').replace(/\.$/,'');
}
const balance=v=>v.balance==null?'неизвестно':show(amount(v.balance));
const label=v=>[v.name,v.brand||'Бренд не указан',v.variant,v.base_unit].filter(Boolean).join(' · ');
function add(parent,tag,text=''){
 const el=document.createElement(tag);
 el.textContent=text;
 parent.append(el);
 return el;
}
function choose(root,title,options){
 const select=add(add(root,'label',title),'select');
 select.style.maxWidth='100%';
 select.add(new Option('Выберите…',''));
 const seen=new Map();
 for(const [id,name] of options){
  const index=(seen.get(name)||0)+1;seen.set(name,index);
  select.add(new Option(index===1?name:name+' ('+index+')',id));
 }
 return select;
}
function field(root,title,value=''){
 const input=add(add(root,'label',title),'input');
 input.inputMode='decimal';
 input.value=value;
 return input;
}
const pendingKey='vbos.r4.pending.v1';
const orderName=o=>[o.title,o.object_name,new Date(o.created_at).toLocaleDateString('ru-RU')].filter(Boolean).join(' · ');
function technical(root,key){
 const info=add(root,'details');
 add(info,'summary','Детали квитанции');
 add(info,'small',key);
}
async function receipt(root,pending,event,api){
 sessionStorage.removeItem(pendingKey);
 const line='Записано · '+kinds[pending.kind]+' '+pending.quantity+' '+pending.unit+' · после операции: '+balance(event)+' '+pending.unit;
 const reload=async()=>{
  root.textContent='Загрузка остатков…';
  try{await openStock(root,api,null,pending);}
  catch{root.replaceChildren();button(root,'Повторить загрузку',reload);}
  const notice=document.createElement('div');
  add(notice,'p',line);
  technical(notice,'№'+event.id+' · '+pending.requestKey);
  root.prepend(notice);
 };
 await reload();
}
async function submit(root,api,pending){
 root.replaceChildren();
 add(root,'p','Проверка движения…');
 try{
  const event=await api(url,pending);
  return receipt(root,pending,event,api);
 }catch(err){
  if([400,404,409].includes(err.status)){
   sessionStorage.removeItem(pendingKey);
   root.textContent=err.message;
   button(root,'Повторить загрузку',async()=>{
    try{await openStock(root,api,null,pending);}catch{root.previousElementSibling.hidden=false;}
   });
  }else{
   root.textContent='Исход неизвестен. Не создавайте новое движение.';
   technical(root,pending.requestKey);
   button(root,'Проверить движение',async()=>{
    try{await recover(root,api,pending);}catch{root.textContent='Проверка недоступна.';root.previousElementSibling.hidden=false;}
   });
  }
 }
}
async function recover(root,api,pending){
 const {event}=await api(url+'?receipt='+pending.requestKey);
 root.replaceChildren();
 if(event){
  if(event.request_key!==pending.requestKey||event.order_id!==pending.orderId||event.variant_id!==pending.variant||event.kind!==pending.kind||event.base_unit!==pending.unit||amount(event.quantity)!==amount(pending.quantity)){
   add(root,'p','Данные квитанции отличаются. Сверьте журнал до новой операции.');technical(root,pending.requestKey);
   return;
  }
  return receipt(root,pending,event,api);
 }
 add(root,'p','Подтверждение пока не найдено. Не создавайте новую операцию. '+kinds[pending.kind]+' '+pending.quantity+' '+pending.unit+' · '+(pending.description||'Проверьте движение'));technical(root,pending.requestKey);
 const retry=add(root,'button','Повторить тот же запрос');
 retry.type='button';
 retry.onclick=async()=>{
  const refresh=root.previousElementSibling;
  refresh.disabled=true;
  try{await submit(root,api,pending);}finally{refresh.disabled=false;}
 };
}
function net(v){return amount(v.issued??'0')-amount(v.returned??'0');}
function flow(v){
 return 'выдано '+show(amount(v.issued??'0'))+' · возвращено '+show(amount(v.returned??'0'))+' · чистая выдача '+show(net(v))+' '+v.base_unit;
}
async function coverage(root,api,orderId,estimate){
 const {items,orders}=await api(url+'?order='+orderId);
 const order=orders[0];
 add(root,'h4',orderName(order));
 add(root,'p','По журналу склада. Чистая выдача не подтверждает расход на объекте. Остаток на объекте неизвестен.');
 if(!estimate&&order.estimate_id)estimate=await api('/api/estimates?leadId='+order.source_lead_id);
 const linked=estimate?.estimate?.workOrderId===orderId&&estimate.estimate.id===order.estimate_id;
 if(!linked)add(root,'strong','Нет проверенной связи со сметой. Потребность и закупка неизвестны.');
 for(const v of items.filter(x=>x.issued!=null))add(root,'p',label(v)+' · '+flow(v));
 if(linked)plan(root,items,estimate,true);
}
export async function openStock(root,api,estimate,context=null){
 root.textContent='Загрузка склада…';
 const pending=JSON.parse(sessionStorage.getItem(pendingKey)||'null');
 if(pending)return recover(root,api,pending);
 if(estimate?.estimate.workOrderId){root.replaceChildren();return coverage(root,api,estimate.estimate.workOrderId,estimate);}
 const {items,orders}=await api(url);
 root.replaceChildren();
 if(estimate)return plan(root,items,estimate,false);
 add(root,'p','Учитывайте только пригодный материал. Сначала пересчитайте остаток. Исправления — новой инвентаризацией.');
 const order=choose(root,'Заказ для сверки и движения',[['none','Без заказа'],...orders.map(o=>[o.id,orderName(o)])]);
 const report=add(root,'div');
 order.onchange=async()=>{
  report.replaceChildren();
  if(!order.value||order.value==='none')return;
  const view=add(report,'section');
  try{await coverage(view,api,order.value);}catch(err){view.textContent=err.message;}
 };
 const intake=add(root,'details');
 intake.open=!items.length;
 add(intake,'summary','Инвентаризация · добавить фактический вариант');
 add(root,'h4','Движение по выбранному заказу или без заказа');
 const select=choose(root,'Материал и вариант',items.map(v=>[v.variant_id,label(v)]));
 const detail=add(root,'div');
 const useVariant=async id=>{
  const fresh=(await api(url)).items;
  if(!fresh.some(v=>v.variant_id===id))throw Error('Вариант не найден. Проверьте каталог.');
  items.splice(0,items.length,...fresh);
  select.length=1;
  for(const v of items)select.add(new Option(label(v),v.variant_id));
  select.value=id;
  if(!order.value)order.value='none';intake.open=false;
  await select.onchange();
  detail.scrollIntoView({block:'nearest'});
 };
 const init=()=>inventory(intake,api,useVariant,items).catch(err=>{
  intake.replaceChildren(intake.firstElementChild);
  add(intake,'p',err.message);
  button(intake,'Повторить загрузку',()=>{intake.replaceChildren(intake.firstElementChild);init();});
 });
 intake.ontoggle=()=>{if(intake.open&&intake.childElementCount===1)init();};
 if(intake.open||sessionStorage.getItem(catalogKey)){intake.open=true;init();}
 select.onchange=async()=>{
  detail.replaceChildren();
  const v=items.find(x=>x.variant_id===select.value);
  if(!v)return;
  const box=add(detail,'div');
  add(box,'p',label(v));
  add(box,'strong','В наличии: '+balance(v)+' '+v.base_unit);
  const kind=choose(box,'Операция',Object.entries(kinds).filter(([key])=>v.id||key==='count'));
  if(!v.id)kind.value='count';
  const qty=field(box,'Количество ('+v.base_unit+'), для инвентаризации — весь остаток');
  const note=field(box,'Причина / примечание (необязательно)');
  note.inputMode='text';note.maxLength=200;
  const save=add(box,'button','Подтвердить движение');
  save.type='button';
  const status=add(box,'p');
  save.onclick=async()=>{
   const quantity=qty.value.trim().replace(',','.');
   const orderId=order.value==='none'?null:order.value||null;
   if(kind.value==='count'&&orderId)return void(status.textContent='Для инвентаризации выберите «Без заказа».');

   if(!order.value&&kind.value!=='count')return void(status.textContent='Выберите заказ или «Без заказа».');
   if(!kind.value||!/^\d{1,18}(?:\.\d{1,12})?$/.test(quantity))return void(status.textContent='Укажите операцию и количество.');
   if(!confirm(kinds[kind.value]+' · '+label(v)+' · '+quantity+' '+v.base_unit+' · '+(orderId?order.selectedOptions[0].text:'без заказа')+'?'))return;
   const pending={requestKey:crypto.randomUUID(),variant:v.variant_id,material:v.material_id,unit:v.base_unit,previous:v.id,kind:kind.value,quantity,note:note.value.trim(),description:label(v)+' · '+(orderId?order.selectedOptions[0].text:'без заказа'),selectedOrder:order.value,orderId};
   try{
    if(sessionStorage.getItem(pendingKey))return void(status.textContent='Сначала проверьте предыдущее движение.');
    sessionStorage.setItem(pendingKey,JSON.stringify(pending));
   }catch{status.textContent='Не удалось сохранить ключ. Запрос не отправлен.';return;}
   const refresh=root.previousElementSibling;
   refresh.disabled=true;
   try{await submit(root,api,pending);}finally{refresh.disabled=false;}
  };
  const history=add(box,'details');add(history,'summary','Последние движения');
  try{
   const {events}=await api(url+'?history='+encodeURIComponent(v.variant_id));
   for(const e of events){const linked=orders.find(o=>o.id===e.order_id);add(history,'p',new Date(e.recorded_at).toLocaleString('ru-RU')+' · '+kinds[e.kind]+' '+show(amount(e.quantity))+' → '+balance(e)+' '+e.base_unit+' · '+(linked?orderName(linked):'без заказа')+' · '+e.note );technical(history,e.request_key);}
  }catch(err){add(box,'p',err.message);}
 };
 if(context){
  order.value=context.selectedOrder||context.orderId||'none';
  select.value=context.variant;
  await Promise.all([order.onchange(),select.onchange()]);
 }
}
function plan(root,items,estimate,linked){
 add(root,'p',linked?'К закупке = цель − чистая выдача − склад, минимум 0. Для плана на завтра укажите общую потребность к концу дня, включая уже выданное.':'Смета без заказа. Предварительная закупка только по складу, выдачи не привязаны.');
 add(root,'p','Изменения временные. Без резерва и списания.');
 const rows=[];
 for(const line of estimate.lines.filter(l=>l.kind==='MATERIAL')){
  const id=estimateCatalogMaterialId(line,estimate.calculationBatches);
  const options=items.filter(v=>v.status==='active'&&v.material_id===id&&v.base_unit===line.unit);
  const box=add(root,'section');
  add(box,'p',line.description+' · по смете '+line.quantity+' '+line.unit);
  const qty=field(box,'Цель, '+line.unit,String(line.quantity));
  const select=choose(box,'Вариант',options.map(v=>[v.variant_id,label(v)]));
  if(!options.length){select.disabled=true;add(box,'p','Нет точной связи с вариантом и единицей. Остаток и закупка неизвестны.');}
  qty.oninput=select.onchange=calculate;
  rows.push({qty,select,line});
 }
 const summary=add(root,'div');
 function calculate(){
  summary.replaceChildren();
  const totals=new Map();
  let incomplete=false;
  for(const {qty,select,line} of rows){
   const value=qty.value.trim().replace(',','.');
   if(!/^\d{1,18}(?:\.\d{1,12})?$/.test(value)){summary.textContent='Проверьте количество.';return;}
   const n=amount(value);
   if(!n)continue;
   const v=items.find(x=>x.variant_id===select.value);
   if(!v){incomplete=true;add(summary,'p',line.description+' · вариант не определён');continue;}
   totals.set(v,(totals.get(v)||0n)+n);
  }
  if(incomplete)add(summary,'strong','Неполный расчёт. Уточните варианты или исключите позиции из плана.');
  for(const v of items.filter(x=>x.issued!=null&&!totals.has(x)))add(summary,'p','Не сопоставлено с планом: '+label(v)+' · '+flow(v));
  if(!totals.size&&!incomplete)add(summary,'p','Нет материалов в плане.');
  for(const [v,n] of totals){
   const diff=v.balance==null?null:n-amount(v.balance)-net(v);
   add(summary,'p',label(v)+(linked?' · '+flow(v):'')+' · цель '+show(n)+' · есть '+balance(v)+' · докупить '+(diff===null?'неизвестно':show(diff>0n?diff:0n))+' '+v.base_unit);
  }
 }
 calculate();
}

const catalogKey='vbos.r4.catalog.v1';
async function pages(api,path){
 const rows=[];
 let cursor='';
 do{
  const page=await api('/api/estimator/materials'+path+'limit=100&cursor='+encodeURIComponent(cursor));
  if(page.authority!=='CLEAN')throw Error('Каталог недоступен.');
  rows.push(...page.items);
  cursor=page.nextCursor;
 }while(cursor);
 return rows;
}
function button(root,title,click){
 const el=add(root,'button',title);
 el.type='button';el.onclick=click;
 return el;
}
async function inventory(root,api,useVariant,items){
 const panel=add(root,'div');
 const status=add(root,'p');
 status.textContent='Загрузка каталога…';
 const saved=JSON.parse(sessionStorage.getItem(catalogKey)||'null');
 async function send(request){
  panel.replaceChildren();
  status.textContent='Проверка каталога…';
  try{
   sessionStorage.setItem(catalogKey,JSON.stringify(request));
   const result=await api('/api/estimator/materials/action',request);
   if(request.type==='variant_create'){
    await useVariant(result.variantId);
    sessionStorage.removeItem(catalogKey);
    root.replaceChildren(root.firstElementChild);
   }else{
    await fill(request.payload.name,result.manufacturerId,request.context);
    sessionStorage.removeItem(catalogKey);
   }
  }catch(err){
   if([400,404,409].includes(err.status)){
    sessionStorage.removeItem(catalogKey);
    status.textContent=err.status===409?'Возможный дубль или карточка изменилась. Обновите склад и выберите существующий вариант.':err.message;
   }else{
    status.textContent='Исход не подтверждён. '+request.payload.name;technical(panel,request.requestKey);
    button(panel,'Проверить тем же ключом',()=>send(request));
   }
  }
 }
 if(saved){
  status.textContent='Не подтверждено: '+saved.payload.name;technical(panel,saved.requestKey);
  button(panel,'Проверить тем же ключом',()=>send(saved));
  return;
 }
 async function fill(created='',makerId='',context={}){
  const [cards,brands]=await Promise.all([pages(api,'?status=active&'),pages(api,'/lookup?kind=manufacturers&')]);
  panel.replaceChildren();
  status.textContent=created?'Производитель добавлен: '+created:'';
  const card=choose(panel,'Карточка материала',cards.map(m=>[m.material_id,[m.name,m.base_unit].join(' · ')]));
  button(panel,'Нет материала? Новый материал').dataset.stockCreate='true';
  const body=add(panel,'div');
  card.onchange=()=>{
   body.replaceChildren();
   const m=cards.find(x=>x.material_id===card.value);
   if(!m)return;
   for(const v of items.filter(x=>x.material_id===m.material_id)){
    button(body,'Выбрать существующий · '+label(v),()=>useVariant(v.variant_id).catch(err=>status.textContent=err.message));
   }
   const name=field(body,'Фактический вариант',context.materialId===m.material_id?context.name:'');
   name.inputMode='text';name.maxLength=500;
   const brand=choose(body,'Производитель',[['none','Без бренда / не указан'],...brands.map(b=>[b.id,b.label]),['new','Новый производитель']]);
   brand.value=context.materialId===m.material_id?makerId:'';
   const extra=add(body,'div');
   const save=button(body,'Создать вариант и перейти к пересчёту',()=>{
    if(!name.value.trim()||!brand.value||brand.value==='new'){status.textContent='Укажите вариант и выберите производителя или «Без бренда».';return;}
    const manufacturerId=brand.value==='none'?null:brand.value;
    if(confirm([m.name,m.base_unit,name.value,brand.selectedOptions[0].text,'Создать вариант без остатка?'].join(' · ')))
     send({type:'variant_create',requestKey:crypto.randomUUID(),payload:{materialId:m.material_id,inventoryRevision:m.revision,name:name.value.trim(),manufacturerId,evidenceRef:'Warehouse inventory'}});
   });
   brand.onchange=()=>{
    extra.replaceChildren();
    save.hidden=brand.value==='new';
    if(!save.hidden)return;
    const maker=field(extra,'Название производителя');
    maker.inputMode='text';
    button(extra,'Добавить производителя',()=>{
     if(maker.value.trim()&&confirm('Добавить производителя '+maker.value.trim()+'?'))
      send({type:'manufacturer_create',requestKey:crypto.randomUUID(),payload:{name:maker.value.trim(),evidenceRef:'Warehouse inventory'},context:{materialId:m.material_id,name:name.value}});
    });
   };
  };
  if(context.materialId){card.value=context.materialId;card.onchange();}
 }
 await fill();
}
