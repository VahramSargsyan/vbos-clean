'use strict';
/* V8 OwnerActivity: business time is not physical presence, A1 or performed work. */
const ownerClassTitle={ORGANIZATION:'Организация',BUSINESS_SYSTEM:'Компания / система'};
function ownerLocalTime(iso){
 if(!iso)return '';
 try{return new Date(new Date(iso).getTime()+4*3600000).toISOString().slice(0,16);}catch{return '';}
}
function ownerNow(){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Yerevan',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
}
function ownerRelationOptions(){
 let s='<option value="">Без привязки</option>';
 for(const [type,items,getLabel] of [
  ['Lead',data.leads,x=>x.title],
  ['Client',data.clients,x=>x.name],
  ['Object',data.objects,x=>x.name],
  ['WorkOrder',data.orders,x=>x.title]
 ]){
  for(const item of items)s+='<option value="'+esc(type+'|'+item.id)+'">'+esc(ownerClassTitle[type]||({Lead:'Лид',Client:'Клиент',Object:'Объект',WorkOrder:'Заказ'})[type])+': '+esc(getLabel(item))+'</option>';
 }
 return s;
}
function ownerLeadCorrectionField(x){
 if(x.related_entity_type&&x.related_entity_type!=='Lead')return '';
 const list=data?.leads||[];
 if(x.related_entity_type==='Lead'&&!list.some(l=>l.id===x.related_entity_id))return '<p class="muted small">Связь с лидом сохранена. Для изменения выбери его через поиск ассистентом.</p>';
 return '<label>Лид (необязательно)<select name="leadId"><option value="">Без лида</option>'+list.map(l=>'<option value="'+esc(l.id)+'" '+(l.id===x.related_entity_id?'selected':'')+'>'+esc(l.title)+'</option>').join('')+'</select></label>';
}
function ownerActivityPane({quick=false}={}){
 const a=ownerActivity;
 let s='<section class="card owner-activity-card"><h2>⏱ Бизнес-время владельца</h2>'+
  '<p class="muted small">Организация или развитие компании. Этот таймер не отмечает присутствие на объекте и не добавляет выполненные работы.</p>';
 if(!a.loaded||quick&&a.date!==data.today)return s+'<p class="muted">Загружаю бизнес-время из PostgreSQL.</p></section>';
 s+='<div class="summary"><div class="card"><span>Организация · завершено</span><strong>'+fmt(a.totals?.ORGANIZATION||0)+' мин</strong></div>'+
    '<div class="card"><span>Компания / система · завершено</span><strong>'+fmt(a.totals?.BUSINESS_SYSTEM||0)+' мин</strong></div></div>'+
    '<p class="muted small">Сумма записанных минут за '+esc(a.date)+'. Пересечения с WorkLog или присутствием здесь не вычитаются.</p>';
 if(a.active){
  const x=a.active;
  s+='<div class="presence-active"><strong>Сейчас: '+esc(ownerClassTitle[x.activity_class]||x.activity_class)+'</strong>'+
   (x.summary?'<p>'+esc(x.summary)+'</p>':'')+
   (x.related_entity_type==='Lead'?'<p class="muted small">Лид: '+esc(ids('leads',x.related_entity_id)?.title||'Связанный лид')+'</p>':'')+
   '<p class="muted">Начало: '+esc(ownerLocalTime(x.start_at).replace('T',' '))+' · <strong data-owner-elapsed="'+esc(x.start_at)+'">'+esc(ownerElapsed(x.start_at))+'</strong></p>'+
   '<p class="muted small">Можно завершить после полуночи: сервер разделит время по календарным датам Еревана.</p></div>';
  s+='<form data-act="owner_activity_stop" '+(quick?'data-owner-now="endTime" ':'')+'class="grid">'+
   '<input type="hidden" name="id" value="'+esc(x.id)+'"><input type="hidden" name="revision" value="'+esc(x.revision)+'">'+
   (quick?'<input type="hidden" name="endTime" value="'+esc(ownerNow())+'">':editText('endTime','Время окончания',ownerNow(),'datetime-local','required'))+
   (quick?'':editText('summary','Чем занимался',x.summary||'','text','maxlength="1000"')+editText('notes','Примечание',x.notes||'','textarea','maxlength="5000"'))+
   '<button type="submit" class="primary wide">Стоп · сохранить бизнес-время</button></form>';
  if(!quick)s+='<details class="edit-panel"><summary>Исправить начало активного таймера</summary><form data-act="owner_activity_update" class="grid">'+
   '<input type="hidden" name="id" value="'+esc(x.id)+'"><input type="hidden" name="revision" value="'+esc(x.revision)+'">'+
   '<label>Тип<select name="activityClass" required>'+['ORGANIZATION','BUSINESS_SYSTEM'].map(t=>'<option value="'+t+'" '+(t===x.activity_class?'selected':'')+'>'+esc(ownerClassTitle[t])+'</option>').join('')+'</select></label>'+
   editText('startTime','Начало',ownerLocalTime(x.start_at),'datetime-local','required')+ownerLeadCorrectionField(x)+
   editText('summary','Что делал',x.summary||'','text','maxlength="1000"')+editText('notes','Примечание',x.notes||'','textarea','maxlength="5000"')+
   '<button type="submit" class="primary wide">Сохранить исправление</button></form></details>';
 }else{
  s+=(quick?'':'<details class="edit-panel"><summary>+ Начать бизнес-время</summary>')+'<form data-act="owner_activity_start" '+(quick?'data-owner-now="startTime" ':'')+'class="grid">'+
   '<label>Тип<select name="activityClass" required><option value="ORGANIZATION">Организация</option><option value="BUSINESS_SYSTEM">Компания / система</option></select></label>'+
   (quick?'<input type="hidden" name="startTime" value="'+esc(ownerNow())+'">':editText('startTime','Начало',ownerNow(),'datetime-local','required'))+
   editText('summary','Чем занимаюсь','','text','maxlength="1000"')+
   (quick?'':'<label>Связь с CRM / объектом / заказом (необязательно)<select name="relation">'+ownerRelationOptions()+'</select></label>')+
   (quick?'':editText('notes','Примечание','','textarea','maxlength="5000"'))+
   '<button type="submit" class="primary wide">Начать отсчёт</button></form>'+(quick?'':'</details>');
 }
 if(quick)return s+'<button type="button" class="compact" data-today-route="myWork" data-today-intent="ownerActivity">История и исправления</button></section>';
 s+='</section><details class="card" open><summary>История бизнес-времени и исправления</summary>'+
  '<form id="ownerActivityFilters" class="grid">'+editText('date','Дата',a.date||data.today,'date','required')+
  '<button type="submit" class="wide-button">Показать дату</button></form>';
 if(!a.items.length)s+='<p class="muted">За эту дату записей нет.</p>';
 else{
  s+=a.items.filter(x=>x.status==='completed').map(x=>{
   let form='<details class="edit-panel"><summary>Исправить запись</summary><form data-act="owner_activity_update" class="grid">'+
    '<input type="hidden" name="id" value="'+esc(x.id)+'"><input type="hidden" name="revision" value="'+esc(x.revision)+'">'+
    '<label>Тип<select name="activityClass" required>'+
    ['ORGANIZATION','BUSINESS_SYSTEM'].map(t=>'<option value="'+t+'" '+(t===x.activity_class?'selected':'')+'>'+esc(ownerClassTitle[t])+'</option>').join('')+'</select></label>'+
    editText('startTime','Начало',ownerLocalTime(x.start_at),'datetime-local','required')+
    editText('endTime','Окончание',ownerLocalTime(x.end_at),'datetime-local','required')+ownerLeadCorrectionField(x)+
    editText('summary','Что делал',x.summary||'','text','maxlength="1000"')+
    editText('notes','Примечание',x.notes||'','textarea','maxlength="5000"')+
    '<button type="submit" class="primary wide">Сохранить исправление</button></form></details>'+
    '<button type="button" class="compact" data-act="owner_activity_archive" data-id="'+esc(x.id)+'" data-revision="'+esc(x.revision)+'">В архив</button>';
   return record(ownerClassTitle[x.activity_class]||x.activity_class,
     ownerLocalTime(x.start_at).replace('T',' ')+' — '+ownerLocalTime(x.end_at).replace('T',' ')+' · '+fmt(x.duration_minutes)+' мин',
     (x.summary?'<p>'+esc(x.summary)+'</p>':'')+
     (x.related_entity_type==='Lead'?'<p class="muted small">Лид: '+esc(ids('leads',x.related_entity_id)?.title||'Связанный лид')+'</p>':'')+
     (x.notes?'<p class="muted small">'+esc(x.notes)+'</p>':'')+form);
  }).join('');
  if(a.active && a.items.some(x=>x.id===a.active.id))s+='<p class="muted small">Активная запись показана выше.</p>';
 }
 if(a.hasMore)s+='<button type="button" class="wide-button" data-owner-more>Показать ещё 25</button>';
 s+='<p class="muted small">История до начала учёта ('+esc(a.trackingSince||'ещё нет записей')+') не означает нулевую занятость.</p></details>';
 return s;
}
async function loadOwnerActivity(append=false,date){
 if(ownerActivity.loading)return;
 ownerActivity.loading=true;
 const requestData=data;
 try{
  const params=new URLSearchParams({date:date||ownerActivity.date||data.today});
  if(append&&ownerActivity.nextCursor)params.set('cursor',ownerActivity.nextCursor);
  const response=await api('/api/owner-activity?'+params.toString());
  if(!data||data!==requestData||response?.date!==params.get('date')||!Array.isArray(response.items))return;
  ownerActivity.date=response.date;ownerActivity.active=response.active;
  ownerActivity.items=append?ownerActivity.items.concat(response.items):response.items;
  ownerActivity.hasMore=response.hasMore;ownerActivity.nextCursor=response.nextCursor;
  ownerActivity.totals=response.totals;ownerActivity.trackingSince=response.trackingSince;
  ownerActivity.loaded=true;
  if(tab==='myWork'||tab==='today')render();
 }catch(e){message(e.message,true);}
 finally{ownerActivity.loading=false;}
}

function ownerElapsed(iso){const mins=Math.max(0,Math.floor((Date.now()-Date.parse(iso))/60000));return Number.isFinite(mins)?Math.floor(mins/60)+' ч '+String(mins%60).padStart(2,'0')+' мин':'—';}
if(typeof setInterval==='function')setInterval(()=>{document.querySelectorAll('[data-owner-elapsed]').forEach(x=>{x.textContent=ownerElapsed(x.dataset.ownerElapsed);});},1000);


// Lead acquisition time is the same business timer, never a second counter.
let leadOwnerActivityView={leadId:null,snapshot:null,loading:false,error:''};
function leadOwnerActivityPane(lead){
 const a=leadOwnerActivityView.leadId===lead.id?leadOwnerActivityView:null;
 let html='<section class="card" data-lead-owner-activity><h2>⏱ Время привлечения заказа</h2><p class="muted small">Часть бизнес-времени, не выполненная работа. Сохраняется независимо от результата лида.</p>';
 if(!a?.snapshot)return html+'<p class="muted">'+esc(a?.error||'Загружаю время лида…')+'</p></section>';
 const x=a.snapshot,summary=x.leadSummary;
 html+='<p><strong>'+fmt(summary.minutes)+' мин</strong> · '+fmt(summary.records)+' завершённых записей за всё время.</p>';
 if(x.active){
  const t=x.active;
  if(t.related_entity_type==='Lead'&&t.related_entity_id===lead.id){
   html+='<p>Сейчас: '+esc(t.summary||'Время лида')+' · <strong data-owner-elapsed="'+esc(t.start_at)+'">'+esc(ownerElapsed(t.start_at))+'</strong></p>'+
    '<form data-act="owner_activity_stop" data-owner-now="endTime" class="grid"><input type="hidden" name="id" value="'+esc(t.id)+'"><input type="hidden" name="revision" value="'+esc(t.revision)+'"><input type="hidden" name="endTime" value="'+esc(ownerNow())+'"><button type="submit" class="primary wide">Стоп · сохранить время лида</button></form>';
  }else html+='<p class="muted">Уже идёт другой бизнес-таймер. Останови его перед запуском нового.</p>';
 }else{
  html+='<form data-act="owner_activity_start" data-owner-now="startTime" class="grid"><input type="hidden" name="activityClass" value="ORGANIZATION"><input type="hidden" name="relation" value="'+esc('Lead|'+lead.id)+'"><input type="hidden" name="startTime" value="'+esc(ownerNow())+'"><label>Действие<select name="summary" required><option>Выезд и осмотр</option><option>Замеры</option><option>Смета и предложение</option><option>Переговоры</option><option>Другое</option></select></label><button type="submit" class="primary wide">Начать время лида</button></form>';
 }
 if(summary.items?.length)html+='<details><summary>Последние интервалы</summary>'+summary.items.map(t=>'<p>'+esc(ownerLocalTime(t.start_at).replace('T',' '))+' · '+esc(t.summary||'Время лида')+' · '+fmt(t.duration_minutes)+' мин</p>').join('')+'</details>';
 return html+'</section>';
}
async function loadLeadOwnerActivity(leadId){
 const requestData=data;const state={leadId,snapshot:null,loading:true,error:''};leadOwnerActivityView=state;
 try{
  const response=await api('/api/owner-activity?'+new URLSearchParams({leadId}));
  if(data!==requestData||tab!=='crm'||crmDetailId!==leadId||leadOwnerActivityView!==state)return;
  if(response?.leadSummary?.leadId!==leadId)throw Error('Время лида не подтверждено.');
  state.snapshot=response;
 }catch(e){state.error=e.message||'Не удалось загрузить время лида.';}
 finally{state.loading=false;if(data===requestData&&tab==='crm'&&crmDetailId===leadId&&leadOwnerActivityView===state)render();}
}
