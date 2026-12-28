// Compact owner acceptance UI: room → system → work, with separate screens.
// This view consumes the isolated daily-preview adapter; it is never a live C1 writer.
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(action,id,title,cls='',disabled=false)=>'<button type="button" class="'+cls+'" data-execution-action="'+esc(action)+'" data-execution-id="'+esc(id)+'"'+(disabled?' disabled':'')+'>'+esc(title)+'</button>';
const cb=(action,id,checked,disabled=false,label='')=>'<input type="checkbox" aria-label="'+esc(label)+'" data-execution-action="'+esc(action)+'" data-execution-id="'+esc(id)+'"'+(checked?' checked':'')+(disabled?' disabled':'')+'>';
const ready=s=>['READY','RECHECK_READY'].includes(s.state);
const sectionNames={prep:'Подготовка',water:'Вода',sewer:'Канализация',heating:'Отопление',other:'Прочие работы',finish:'Установка приборов'};
const screenNames={prep:'Подготовка',agreement:'Согласование',works:'Работы',handover:'Сдача'};

const q=x=>Number(x).toLocaleString('ru-RU',{maximumFractionDigits:3});
const workName=t=>t.title.split(' · ')[0]+(t.approvalIds?.length>1?' × '+t.approvalIds.length:'');
const row=(left,right,extra='')=>'<div class="c1-line">'+left+right+'</div>'+extra;
const titleCheck=(title,input,sub='')=>'<label class="c1-row-label">'+input+'<span>'+esc(title)+(sub?'<small>'+esc(sub)+'</small>':'')+'</span></label>';
function materials(a){return '<details class="c1-box" data-keep="materials:'+esc(a.id)+'"><summary>Материалы <small>'+a.materials.length+' поз.</small></summary>'+a.materials.map(m=>'<div class="c1-material"><span>'+esc(m.name)+'</span><b>'+esc(q(m.quantity))+' '+esc(m.unit)+'</b></div>').join('')+'</details>';}
function agreementCard(a,live=false){
 const v=a.decision?.value??{},sp=a.kind==='SCOPE',sop=!live&&(!a.decision||v.mode==='SOP');
 const input=(k,label)=>'<label>'+label+'<input name="'+k+'" type="number" min="0" max="10000" step="0.1" value="'+esc(v[k]??'')+'"></label>';
 return '<form class="c1-box c1-form" data-execution-agreement="'+esc(a.id)+'"><h3>'+esc(a.title)+'</h3>'+
 (sp?'<label>Согласованная трасса / объём<textarea name="note" maxlength="240">'+esc(v.note??'')+'</textarea></label>':
 (live?'<p class="c1-note">Подтверди фактическую привязку; автоматическая норма не проверена.</p>':'<label class="c1-row-label"><input type="checkbox" name="sop"'+(sop?' checked':'')+'><span>Оставить по SOP <small>Тестовый стандарт</small></span></label>')+'<div data-custom-dimensions'+(sop?' hidden':'')+'>'+
 '<label>От какой стены?<select name="side"><option value="">Выбери сторону</option><option value="left"'+(v.side==='left'?' selected':'')+'>Слева</option><option value="right"'+(v.side==='right'?' selected':'')+'>Справа</option></select></label>'+
 input('offsetCm','Расстояние, см')+(a.requiredFields.water?input('waterHeightCm','Высота воды, см'):'')+(a.requiredFields.sewer?input('sewerHeightCm','Высота канализации, см'):'')+'<p class="c1-note">Высоты от чистового пола. Смотрим на стену монтажа.</p></div>')+
 '<button type="submit" class="primary c1-wide">Согласовать</button></form>';
}
export function mountEstimateChecklist(root,api,{dailyTaskState,dailyMaterials,live=false,manual=false,onWorkLog=null}){
 const base='/api/checklist-c1/'+(manual?'order-works/'+root.dataset.c1ManualOrder:'estimate-orders/'+root.dataset.c1EstimateOrder);
 const defaultArea=root.dataset.c1OrderArea||'Весь заказ';
 const newRow=()=>({serviceId:'',area:defaultArea,areaMode:'order',quantity:''});
 let catalog=[],draft=[newRow()];
 const displayWork=t=>manual?t.title+' · '+q(t.quantity)+' '+t.unit:live?t.title:workName(t);
 let result=null,busy=false,error='',screen='prep',room=null,phase='rough',detail=null,pending=null,selectOpen=true;
 const selected=run=>run.areas.find(a=>a.id===room)??run.areas[0];
 const phasesHtml=()=>manual?'':'<div class="c1-phase">'+btn('phase','rough','Черновой монтаж',phase==='rough'?'c1-active':'')+btn('phase','finish','Установка приборов',phase==='finish'?'c1-active':'')+'</div>';
 const section=(name,content)=>'<section class="c1-box"><h3>'+esc(name)+'</h3>'+content+'</section>';
 const dateLabel=date=>date.split('-').reverse().join('.');
 const dailyList=run=>{
  if(manual)return '<p class="c1-note">Сметы нет: материалы не рассчитаны. Собери и проверь их вручную.</p>';
  const m=dailyMaterials(run);
  return '<details class="c1-box" data-keep="daily-materials"><summary>Материалы на сегодня <small>'+m.rows.length+' поз.</small></summary>'+
   (m.rows.length?m.rows.map(x=>'<div class="c1-material"><span>'+esc(x.name)+'</span><b>'+esc(q(x.quantity))+' '+esc(x.unit)+'</b></div>').join(''):'<p class="c1-note">Выбери работу или помещение.</p>')+
   (m.partial.length?'<p class="c1-note">Для части системы показан общий объём сметы. Уточни фактическую потребность.</p>':'')+'</details>';
 };
 const draw=()=>{
  if(!root.isConnected)return;const open=new Set([...root.querySelectorAll('details[data-keep][open]')].map(x=>x.dataset.keep));
  if(!result&&manual){
   const unit=s=>({job:'работа',item:'шт.',point:'точка',meter:'м',square_meter:'м²',hour:'ч',day:'дн.',visit:'выезд',other:'ед.'})[s]??'';
   root.innerHTML='<section class="c1-compact"><h2>Чек-лист · без сметы</h2>'+
     (error?'<p role="alert" class="c1-error">'+esc(error)+'</p>':'')+
     '<p class="c1-note">Выбери услуги из каталога, участок и согласованный объём. Смета и финансовые операции не создаются.</p>'+
     (!catalog.length?'<p class="c1-note">'+(busy?'Загрузка каталога…':'Каталог недоступен. Открой заказ повторно.')+'</p>':
      '<form data-order-work-selection>'+draft.map((r,i)=>'<div class="c1-box c1-form"><label>Работа<select name="serviceId" data-row="'+i+'" required><option value="">Выбери работу</option>'+catalog.map(s=>'<option value="'+esc(s.serviceId)+'"'+(r.serviceId===s.serviceId?' selected':'')+'>'+esc(s.category+' · '+s.serviceName+' ('+unit(s.defaultUnit)+')')+'</option>').join('')+'</select></label>'+
       '<label>Участок / адрес<select name="areaMode" data-row="'+i+'"><option value="order"'+(r.areaMode==='order'?' selected':'')+'>'+esc(defaultArea)+'</option><option value="custom"'+(r.areaMode==='custom'?' selected':'')+'>Другой адрес / участок</option></select></label>'+
       '<label data-custom-area'+(r.areaMode==='custom'?'':' hidden')+'>Вписать адрес<input name="area" data-row="'+i+'" maxlength="120" '+(r.areaMode==='custom'?'required':'disabled')+' value="'+esc(r.areaMode==='custom'?r.area:'')+'" placeholder="Улица, дом, подъезд"></label><label>Объём<input type="number" name="quantity" data-row="'+i+'" step="0.001" min="0.001" max="100000" required value="'+esc(r.quantity)+'"></label>'+
       (draft.length>1?btn('remove-row',i,'Удалить строку','c1-wide'):'')+'</div>').join('')+
       btn('add-row','','+ Ещё работа','c1-wide',draft.length>=50||busy)+'<button type="submit" class="primary c1-wide"'+(busy?' disabled':'')+'>Создать чек-лист</button></form>')+'</section>';
   if(busy)root.querySelectorAll('input,button,select').forEach(x=>x.disabled=true);
   return;
  }
  if(!result){root.innerHTML='<section class="c1-compact"><h2>Чек-лист '+(live?'· пилот':'TEST')+'</h2>'+(error?'<p role="alert" class="c1-error">'+esc(error)+'</p>':'')+btn('generate','','Создать из сметы','primary',busy)+'</section>';return;}
  const run=result.run,a=selected(run);room=a.id;
  const works=run.tasks.filter(t=>t.kind==='WORK'),day=run.day;
  const roomTasks=run.tasks.filter(t=>t.pointId===room&&t.phase===phase);
  const count=works.filter(t=>t.status==='DONE').length;
  const allApprovals=Object.values(run.approvals),fixtureApprovals=allApprovals.filter(x=>x.kind==='FIXTURE'),pendingApprovals=allApprovals.filter(x=>!x.decision).length;
  const pendingSelected=[...new Set(works.filter(t=>day.taskIds.includes(t.id)).flatMap(t=>t.approvalIds))].filter(id=>!run.approvals[id].decision).length;
  const nav='<nav class="c1-tabs" aria-label="Этапы">'+Object.entries(screenNames).map(([key,name])=>btn('screen',key,name,screen===key?'c1-active':'')).join('')+'</nav>';
  const rooms='<div class="c1-room-tabs">'+run.areas.map(a=>btn('room',a.id,a.name,room===a.id?'c1-active':'')).join('')+'</div>';
  const makeWork=t=>{const s=dailyTaskState(run,t);return '<div data-execution-task="'+esc(t.id)+'" data-execution-status="'+esc(s.state)+'">'+row(titleCheck(displayWork(t),cb('complete',t.id,s.state==='DONE',!ready(s),'Выполнено: '+displayWork(t))),btn('task',t.id,s.state==='DONE'?'Открыть':'Начать','c1-start'))+'</div>';};
  let content='';
  if(detail?.kind==='task'){
   const t=run.tasks.find(x=>x.id===detail.id),s=dailyTaskState(run,t);
   content=btn('back','','← К списку','c1-back')+section(t.title,
    '<p class="c1-note">'+(t.quantity?esc(q(t.quantity))+' '+esc(t.unit)+' · ':'')+esc(a.name)+'</p>'+
    (s.state==='DONE'?'<p class="c1-success">✓ Выполнено</p>':s.blockers.length?'<p class="c1-note">'+esc(s.blockers[0])+'</p>':'<p class="c1-success">Готово к выполнению</p>')+
    (t.kind==='WORK'&&!day.taskIds.includes(t.id)&&t.status!=='DONE'?btn('add-task',t.id,'Добавить на сегодня','c1-wide'):'')+
    (t.code==='evidence'?(live?'<label>Ссылка или идентификатор фактического подтверждения<input name="taskEvidence" maxlength="500" placeholder="Фото/видео, акт или запись"></label>':'<label>Тестовая фотофиксация<input name="taskEvidence" placeholder="Тестовая ссылка"></label>'):'')+
    (live&&onWorkLog&&t.kind==='WORK'&&t.status!=='CANCELLED'?btn('record-work',t.id,'Записать фактическую работу','c1-wide'):'')+
    (ready(s)?btn('complete-button',t.id,'Отметить выполнено','primary c1-wide'):'')+
    (s.state==='BLOCKED'&&t.kind==='WORK'?btn('screen','prep','К подготовке','c1-wide'):''));
  }else if(detail?.kind==='agreement'){
   content=btn('back','','← К согласованию','c1-back')+agreementCard(run.approvals[detail.id],live);
  }else if(screen==='works'){
   content='<div class="c1-context"><button type="button" data-execution-action="screen" data-execution-id="prep" class="c1-link">Сегодня: '+day.taskIds.length+' работ · '+(day.checks.arrival?'готово':'подготовка')+'</button></div>'+
    phasesHtml()+(live&&onWorkLog&&roomTasks.some(t=>t.kind==='WORK'&&t.status!=='CANCELLED')?btn('record-area',a.id,'Записать работу по участку','c1-wide'):'')+Object.keys(sectionNames).map(k=>{const ts=roomTasks.filter(t=>t.kind==='WORK'&&t.stage===k);return ts.length?section(sectionNames[k],ts.map(makeWork).join('')):'';}).join('')+
    (!roomTasks.some(t=>t.kind==='WORK')?'<p class="c1-note">Для этой фазы работ нет.</p>':'')+(manual?'':materials(a));
  }else if(screen==='agreement'&&live){
   content=section('Согласование · '+(allApprovals.length-pendingApprovals)+'/'+allApprovals.length,
    (manual?'<p class="c1-note">Подтверди объём по каждому участку. Каталог не изменяется.</p>':'<p class="c1-note">Подтверди привязки приборов и объём отдельных работ. Смета и каталог не изменяются.</p>')+
    run.areas.map(a=>'<h4 class="c1-sublabel">'+esc(a.name)+'</h4>'+a.approvalIds.map(i=>run.approvals[i]).map(x=>row(titleCheck(x.title,cb('open-agreement',x.id,!!x.decision,false,'Согласовано: '+x.title)),btn('agree',x.id,x.decision?'Изменить':'Согласовать','c1-start'))).join('')).join(''));
  }else if(screen==='agreement'){
   content=section('Приборы · '+fixtureApprovals.filter(x=>x.decision).length+'/'+fixtureApprovals.length,
    btn('bulk','',pendingApprovals?'Всё по SOP / по смете':'✓ Всё согласовано','primary c1-wide',pendingApprovals===0)+
    '<p class="c1-note">Одно подтверждение для приборов и объёма сметы. Свои размеры сохраняются. TEST.</p>'+
    run.areas.map(a=>'<h4 class="c1-sublabel">'+esc(a.name)+'</h4>'+a.approvalIds.map(i=>run.approvals[i]).filter(x=>x.kind==='FIXTURE').map(x=>row(titleCheck(x.title,cb('open-agreement',x.id,!!x.decision,false,'Согласовано: '+x.title)),btn('agree',x.id,'Изменить','c1-start'))).join('')).join(''));
  }else if(screen==='prep'){
   const groups=run.areas.map(a=>'<div class="c1-room-plan"><b>'+esc(a.name)+'</b>'+['rough','finish'].map(p=>{
    const ts=works.filter(t=>t.pointId===a.id&&t.phase===p&&t.status!=='DONE');if(!ts.length)return '';
    const n=ts.filter(t=>day.taskIds.includes(t.id)).length,all=n===ts.length;
    return row('<span>'+esc(manual?'Работы':p==='rough'?'Черновой монтаж':'Установка')+' <small>'+n+'/'+ts.length+'</small></span>',btn('group',a.id+'|'+p,all?'✓ Выбрано':'Выбрать',all?'c1-active c1-start':'c1-start'))+
      '<details class="c1-more" data-keep="select:'+esc(a.id+'|'+p)+'"><summary>Отдельные работы</summary>'+ts.map(t=>row(titleCheck((sectionNames[t.stage]??'')+' · '+displayWork(t),cb('plan-task',t.id,day.taskIds.includes(t.id),false,'На сегодня: '+t.title)),'' )).join('')+'</details>';
   }).join('')+'</div>').join('');
   const checked=day.taskIds.length>0,prepLabels={front:'Фронт и доступ готовы',materials:'Материалы собраны',tools:'Инструмент собран'};
   content=section('На сегодня · '+dateLabel(day.date),
    '<details class="c1-plan-select" data-keep="dayplan"'+(selectOpen?' open':'')+'><summary>Выбрать работы <small>'+day.taskIds.length+' выбрано</small></summary>'+groups+'</details>'+
    (manual?'<p class="c1-note">Выбери участки на сегодня. Подготовка общая на выбранный объём.</p>':'<p class="c1-note">Выбирай нужные помещения и работы один раз. Подготовка общая на весь выбранный объём.</p>'))+dailyList(run)+
    section('Подготовка дня',Object.entries(prepLabels).map(([k,label])=>row(titleCheck(label,cb('prep',k,day.checks[k],!checked,label)),
      '' )).join('')+
    '<details class="c1-more"><summary>Что входит в готовность фронта</summary><p class="c1-note">Конкретный участок и достаточный объём работы; доступ, готовое место, отсутствие помех, освещение, вода при необходимости, безопасность и подтверждение ответственного. Проверь актуальную письменную договорённость/фото по объёму, срок выхода и перед выездом повторно подтверди готовность. На месте перепроверь условия. Подтверждай только фактически проверенное.</p></details>'+
    row('<span>Согласование <small>'+(!checked?'Выбери работы':pendingSelected?'Нужно согласовать: '+pendingSelected:'Готово для выбранных работ')+'</small></span>',btn('screen','agreement','Открыть','c1-start'))+
    btn('arrival','arrival',day.checks.arrival?'✓ На месте, можно начинать':'На месте, можно начинать','primary c1-wide',!checked||!day.checks.front||!day.checks.materials||!day.checks.tools)+
    (day.checks.arrival?'<p class="c1-success">Подготовка действует для всех выбранных работ.</p>':'')+
    (day.checks.arrival?btn('screen','works','Перейти к работам','c1-wide'):'')+
    '<details class="c1-more" data-keep="newday"><summary>Другой рабочий день</summary><label>Дата<input name="newDay" type="date" value="'+esc(day.date)+'"></label>'+btn('newday','','Начать новый план','c1-wide')+'</details>');
  }else if(screen==='handover'){
   content=phasesHtml()+section(manual?'Проверка и сдача':phase==='rough'?'Проверка и черновая сдача':'Окончательная сдача',roomTasks.filter(t=>t.kind==='CHECK').map(t=>{
    const s=dailyTaskState(run,t);return row(titleCheck(t.title,cb('complete',t.id,s.state==='DONE',!ready(s)||t.code==='evidence','Выполнено: '+t.title)),btn('task',t.id,'Открыть','c1-start'));
   }).join('')||'<p class="c1-note">Нет проверок.</p>');
  }
  root.innerHTML='<section class="c1-compact" data-execution-panel><div class="c1-heading"><h2>Чек-лист <small>'+ (manual?'Без сметы':live?'Пилот':'TEST') +'</small></h2><span>Работы: '+count+' / '+works.length+'</span></div>'+
   nav+(screen==='works'||screen==='handover'?rooms:'')+(error?'<p role="alert" class="c1-error">'+esc(error)+'</p>':'')+content+
   (run.omitted.length?'<p class="c1-error">Уточни назначение '+run.omitted.length+' работ до сдачи.</p>':'')+'</section>';
  for(const d of root.querySelectorAll('details[data-keep]'))if(d.dataset.keep!=='dayplan')d.open=open.has(d.dataset.keep);
  const plan=root.querySelector('[data-keep=dayplan]');if(plan)plan.addEventListener('toggle',()=>{selectOpen=plan.open;});
  if(screen==='prep'&&day.taskIds.length&&!open.has('daily-materials'))root.querySelector('[data-keep=daily-materials]')?.setAttribute('open','');
  if(busy)root.querySelectorAll('input,button,select,textarea').forEach(x=>x.disabled=true);
 };
 const request=async(path,payload)=>{
  const signature=JSON.stringify({path,payload}),key=pending?.signature===signature?pending.key:crypto.randomUUID();
  pending={signature,key};const out=await api(base+path,{key,...payload});pending=null;result=out.result;
 };
 const send=async(event,onSuccess)=>{
  if(busy||!result)return;busy=true;error='';
  try{await request('/command',{runId:result.runId,event:{...event,expectedRevision:result.revision}});onSuccess?.();}
  catch(err){error=String(err.message||err);}
  finally{busy=false;draw();}
 };
 const navigate=(kind,id)=>{error='';if(kind==='screen'){screen=id;detail=null;}else if(kind==='room'){room=id;detail=null;}else if(kind==='phase'){phase=id;detail=null;}else if(kind==='back'){detail=null;}else detail={kind,id};draw();};
 const toggle=(ids,add)=>{const current=new Set(result.run.day.taskIds);for(const id of ids)add?current.add(id):current.delete(id);void send({type:'plan',ids:[...current]});};
 root.addEventListener('click',async ev=>{
  const x=ev.target.closest('button[data-execution-action]');if(!x||busy)return;const {executionAction:k,executionId:id}=x.dataset;
  if(manual&&!result&&k==='add-row'&&draft.length<50){draft.push(newRow());draw();return;}
  if(manual&&!result&&k==='remove-row'&&draft.length>1){draft.splice(Number(id),1);draw();return;}
  if(k==='generate'){busy=true;try{await request('/generate',{});}catch(err){error=err.message;}finally{busy=false;draw();}return;}
  if(!result)return;
  if(['record-work','record-area'].includes(k)&&live&&typeof onWorkLog==='function'){
   const run=result.run,area=run.areas.find(a=>a.id===(k==='record-area'?id:run.tasks.find(t=>t.id===id)?.pointId));
   const tasks=run.tasks.filter(t=>t.kind==='WORK'&&t.pointId===area?.id&&t.phase===phase&&(k==='record-area'||t.id===id)&&t.status!=='CANCELLED');
   if(area&&tasks.length)await onWorkLog({orderId:run.orderId,area:area.name,serviceIds:tasks.map(t=>t.serviceId??null),trigger:x});
   return;
  }
  if(k==='agree'){navigate('agreement',id);return;}
  if(['screen','room','phase','back','task'].includes(k)){navigate(k,id);return;}
  if(k==='group'){const [a,p]=id.split('|'),ts=result.run.tasks.filter(t=>t.kind==='WORK'&&t.pointId===a&&t.phase===p&&t.status!=='DONE').map(t=>t.id);toggle(ts,ts.some(id=>!result.run.day.taskIds.includes(id)));return;}
  if(k==='add-task'){toggle([id],true);return;}
  if(k==='bulk'){void send({type:'bulkAgreement',confirm:true});return;}
  if(k==='arrival'){void send({type:'prepare',key:'arrival',value:!result.run.day.checks.arrival});return;}
  if(k==='newday'){void send({type:'newDay',date:root.querySelector('[name=newDay]').value},()=>{selectOpen=true;});return;}
  if(k==='complete-button'){const proof=root.querySelector('[name=taskEvidence]')?.value.trim();void send({type:'complete',taskId:id,...(proof?{evidenceRef:live?proof:'synthetic:'+proof}:{})});}
 });
 root.addEventListener('submit',ev=>{
  if(manual&&ev.target.matches('[data-order-work-selection]')){
   ev.preventDefault();if(busy||result)return;
   busy=true;error='';
   void request('/generate',{selection:draft.map(r=>({serviceId:r.serviceId,area:r.area,quantity:Number(r.quantity)}))}).catch(err=>{error=err.message;}).finally(()=>{busy=false;draw();});return;
  }
  const form=ev.target.closest('[data-execution-agreement]');if(!form)return;ev.preventDefault();if(busy||!result)return;
  const v=Object.fromEntries(new FormData(form)),a=result.run.approvals[form.dataset.executionAgreement];
  const agreement=a.kind==='SCOPE'?{mode:'SCOPE',note:v.note}:!live&&v.sop?{mode:'SOP'}:{mode:'CUSTOM',side:v.side,...Object.fromEntries(['offsetCm','waterHeightCm','sewerHeightCm'].filter(k=>v[k]!==undefined&&v[k]!=='').map(k=>[k,Number(v[k])]))};
  void send({type:'revisePoint',pointId:a.id,agreement},()=>{detail=null;});
 });
 root.addEventListener('input',ev=>{const x=ev.target;if(manual&&!result&&x.dataset.row!==undefined&&draft[x.dataset.row]&&['area','quantity','serviceId'].includes(x.name))draft[x.dataset.row][x.name]=x.value;});
 root.addEventListener('change',ev=>{
  const x=ev.target;
  if(manual&&!result&&x.name==='areaMode'&&draft[x.dataset.row]){
   const r=draft[x.dataset.row];r.areaMode=x.value;r.area=x.value==='order'?defaultArea:'';
   const field=x.closest('.c1-form').querySelector('[data-custom-area]'),input=field.querySelector('input');
   field.hidden=r.areaMode!=='custom';input.required=r.areaMode==='custom';input.disabled=r.areaMode!=='custom';
   input.value=r.areaMode==='custom'?r.area:'';if(r.areaMode==='custom')input.focus();return;
  }
  if(manual&&!result&&x.dataset.row!==undefined&&draft[x.dataset.row]&&x.name==='serviceId'){draft[x.dataset.row].serviceId=x.value;return;}if(x.name==='sop'){x.closest('form').querySelector('[data-custom-dimensions]').hidden=x.checked;return;}
  const {executionAction:k,executionId:id}=x.dataset;if(!k||busy||!result)return;
  if(k==='open-agreement'){navigate('agreement',id);return;}
  if(k==='plan-task'){toggle([id],x.checked);return;}
  if(k==='prep'){void send({type:'prepare',key:id,value:x.checked});return;}
  if(k==='complete'){void send({type:'complete',taskId:id});return;}
 });
 busy=true;draw();void api(base).then(o=>{result=o.result;catalog=o.catalog??[];}).catch(err=>{error=err.message;}).finally(()=>{busy=false;draw();});
}
