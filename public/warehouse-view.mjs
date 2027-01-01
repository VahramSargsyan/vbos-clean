import {estimateCatalogMaterialId} from './estimate-combined-projection.mjs';
const url='/api/estimator/warehouse';
const kinds={count:'Инвентаризация',in:'Приход',out:'Расход',return:'Возврат'};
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
export async function openStock(root,api,estimate){
 const {items}=await api(url);
 root.replaceChildren();
 if(estimate)return plan(root,items,estimate);
 add(root,'p','Учитывайте только пригодный материал. Сначала пересчитайте остаток. Исправления — новой инвентаризацией.');
 if(!items.length)return add(root,'p','Создайте вариант в карточке материала.');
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
  const note=field(box,'Основание / заказ');
  note.inputMode='text';note.maxLength=200;
  const save=add(box,'button','Подтвердить движение');
  save.type='button';
  const status=add(box,'p');
  let pending;
  save.onclick=async()=>{
   const quantity=qty.value.trim().replace(',','.');
   if(!kind.value||!note.value.trim()||!/^\d{1,18}(?:\.\d{1,12})?$/.test(quantity))return void(status.textContent='Заполните операцию, количество и основание.');
   if(!pending&&!confirm(kinds[kind.value]+' · '+label(v)+' · '+quantity+' '+v.base_unit+'?'))return;
   pending??={requestKey:crypto.randomUUID(),variant:v.variant_id,material:v.material_id,unit:v.base_unit,previous:v.id,kind:kind.value,quantity,note:note.value.trim()};
   const controls=[select,save,kind,qty,note,root.previousElementSibling];
   controls.forEach(x=>x.disabled=true);
   try{
    const event=await api(url,pending);
    box.replaceChildren();
    add(box,'p','Записано №'+event.id+' · после операции: '+balance(event)+' '+v.base_unit+'. Обновите остатки.');
    root.previousElementSibling.disabled=false;
   }catch(err){
    if(err.status>=400&&err.status<500){pending=null;controls.forEach(x=>x.disabled=false);}
    else{save.disabled=false;save.textContent='Повторить тот же запрос';root.previousElementSibling.disabled=false;}
    status.textContent=err.message;
   }
  };
  add(box,'h4','Последние 30 движений');
  try{
   const {events}=await api(url+'?history='+encodeURIComponent(v.variant_id));
   for(const e of events)add(box,'p',new Date(e.recorded_at).toLocaleString('ru-RU')+' · '+e.actor+' · '+kinds[e.kind]+' '+show(amount(e.quantity))+' → '+balance(e)+' '+e.base_unit+' · '+e.note);
  }catch(err){add(box,'p',err.message);}
 };
}
function plan(root,items,estimate){
 add(root,'p','Сохранённая смета · '+(estimate.estimate.workOrderId||estimate.estimate.id)+'. На следующий день оставьте нужные количества, остальные обнулите. Без резерва и списания. Уже выданное укажите вручную, уменьшив потребность.');
 const rows=[];
 for(const line of estimate.lines.filter(l=>l.kind==='MATERIAL')){
  const id=estimateCatalogMaterialId(line,estimate.calculationBatches);
  const options=items.filter(v=>v.material_id===id&&v.base_unit===line.unit);
  const box=add(root,'section');
  add(box,'p',line.description+' · '+line.quantity+' '+line.unit);
  const qty=field(box,'Нужно, '+line.unit,String(line.quantity));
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
  if(incomplete)return void add(summary,'strong','Неполный расчёт. Уточните варианты или исключите позиции из плана.');
  if(!totals.size)add(summary,'p','Нет материалов в плане.');
  for(const [v,n] of totals){
   const diff=v.balance==null?null:n-amount(v.balance);
   add(summary,'p',label(v)+' · нужно '+show(n)+' · есть '+balance(v)+' · докупить '+(diff===null?'неизвестно':show(diff>0n?diff:0n))+' '+v.base_unit);
  }
 }
 calculate();
}
