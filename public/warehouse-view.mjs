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
const label=v=>[v.name,v.brand,v.variant,v.base_unit,v.variant_id].filter(Boolean).join(' · ');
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
 for(const [id,name] of options)select.add(new Option(name,id));
 return select;
}
function field(root,title,value=''){
 const input=add(add(root,'label',title),'input');
 input.inputMode='decimal';
 input.value=value;
 return input;
}
const pendingKey='vbos.r4.pending.v1';
function receipt(root,pending,event){
 root.replaceChildren();
 add(root,'p','Записано №'+event.id+' · '+kinds[pending.kind]+' '+pending.quantity+' '+pending.unit+' · '+(pending.orderId||'без заказа')+' · после операции: '+balance(event)+' '+pending.unit+'. Обновите остатки.');
 add(root,'small','Ключ '+pending.requestKey);
 sessionStorage.removeItem(pendingKey);
}
async function submit(root,api,pending){
 root.replaceChildren();
 add(root,'p','Проверка движения…');
 try{
  const event=await api(url,pending);
  receipt(root,pending,event);
 }catch(err){
  if([400,404,409].includes(err.status)){
   sessionStorage.removeItem(pendingKey);
   root.textContent=err.message+' Обновите склад и проверьте историю.';
  }else{
   root.textContent='Исход неизвестен. Не создавайте новое движение. Нажмите «Обновить остатки» для проверки ключа '+pending.requestKey;
  }
 }
}
async function recover(root,api,pending){
 const {event}=await api(url+'?receipt='+pending.requestKey);
 if(event){
  if(event.request_key!==pending.requestKey||event.order_id!==pending.orderId||event.variant_id!==pending.variant||event.kind!==pending.kind||event.base_unit!==pending.unit||amount(event.quantity)!==amount(pending.quantity)){
   add(root,'p','Данные квитанции отличаются. Сверьте журнал до новой операции. Ключ '+pending.requestKey);
   return;
  }
  return receipt(root,pending,event);
 }
 add(root,'p','Подтверждение пока не найдено. Не создавайте новую операцию. '+kinds[pending.kind]+' '+pending.quantity+' '+pending.unit+' · '+pending.variant+' · '+(pending.orderId||'без заказа')+' · ключ '+pending.requestKey);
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
 add(root,'h4',order.title+' · '+order.id);
 add(root,'p','По журналу склада. Чистая выдача не подтверждает расход на объекте. Остаток на объекте неизвестен.');
 if(!estimate&&order.estimate_id)estimate=await api('/api/estimates?leadId='+order.source_lead_id);
 const linked=estimate?.estimate?.workOrderId===orderId&&estimate.estimate.id===order.estimate_id;
 if(!linked)add(root,'strong','Нет проверенной связи со сметой. Потребность и закупка неизвестны.');
 for(const v of items.filter(x=>x.issued!=null))add(root,'p',label(v)+' · '+flow(v));
 if(linked)plan(root,items,estimate,true);
}
export async function openStock(root,api,estimate){
 root.replaceChildren();
 const pending=JSON.parse(sessionStorage.getItem(pendingKey)||'null');
 if(pending)return recover(root,api,pending);
 if(estimate?.estimate.workOrderId)return coverage(root,api,estimate.estimate.workOrderId,estimate);
 const {items,orders}=await api(url);
 if(estimate)return plan(root,items,estimate,false);
 add(root,'p','Учитывайте только пригодный материал. Сначала пересчитайте остаток. Исправления — новой инвентаризацией.');
 const order=choose(root,'Заказ для сверки и движения',[['none','Без заказа'],...orders.map(o=>[o.id,o.title+' · '+o.id])]);
 const report=add(root,'div');
 order.onchange=async()=>{
  report.replaceChildren();
  if(!order.value||order.value==='none')return;
  const view=add(report,'section');
  try{await coverage(view,api,order.value);}catch(err){view.textContent=err.message;}
 };
 if(!items.length)return add(root,'p','Создайте вариант в карточке материала.');
 add(root,'h4','Движение по выбранному заказу или без заказа');
 const select=choose(root,'Материал и вариант',items.map(v=>[v.variant_id,label(v)]));
 const detail=add(root,'div');
 select.onchange=async()=>{
  detail.replaceChildren();
  const v=items.find(x=>x.variant_id===select.value);
  if(!v)return;
  const box=add(detail,'div');
  add(box,'p',label(v));
  add(box,'strong','В наличии: '+balance(v)+' '+v.base_unit);
  const kind=choose(box,'Операция',Object.entries(kinds).filter(([key])=>v.id||key==='count'));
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
   const pending={requestKey:crypto.randomUUID(),variant:v.variant_id,material:v.material_id,unit:v.base_unit,previous:v.id,kind:kind.value,quantity,note:note.value.trim(),orderId};
   try{
    if(sessionStorage.getItem(pendingKey))return void(status.textContent='Сначала проверьте предыдущее движение.');
    sessionStorage.setItem(pendingKey,JSON.stringify(pending));
   }catch{status.textContent='Не удалось сохранить ключ. Запрос не отправлен.';return;}
   const refresh=root.previousElementSibling;
   refresh.disabled=true;
   try{await submit(root,api,pending);}finally{refresh.disabled=false;}
  };
  add(box,'h4','Последние 30 движений');
  try{
   const {events}=await api(url+'?history='+encodeURIComponent(v.variant_id));
   for(const e of events)add(box,'p',new Date(e.recorded_at).toLocaleString('ru-RU')+' · '+e.actor+' · '+kinds[e.kind]+' '+show(amount(e.quantity))+' → '+balance(e)+' '+e.base_unit+' · '+(e.order_id||'без заказа')+' · '+e.note+' · №'+e.id+' · '+e.request_key);
  }catch(err){add(box,'p',err.message);}
 };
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
