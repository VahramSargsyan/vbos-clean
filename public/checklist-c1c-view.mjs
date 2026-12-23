// Actual TEST order card; all state-changing commands go through owner-authenticated HTTP.
import {FRONT_CONDITIONS,conditionsFor,C1E_TEMPLATE,frontStatus,taskState,nextAction} from '../checklist-c1-model.mjs';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={READY:'Готов',NOT_READY:'Не готов',UNKNOWN:'Не подтверждено',BLOCKED:'Заблокировано',
 DONE:'Выполнено',RECHECK_READY:'Повторная проверка',RECHECK_REQUIRED:'Требуется повторная проверка',CANCELLED:'Отменено'};
const tag=(state,label=labels[state]||state)=>'<span class="tag c1-state" data-state="'+esc(state)+'">'+esc(label)+'</span>';
const btn=(action,id,name,extra='')=>'<button type="button" class="compact" data-c1-action="'+esc(action)+'" data-id="'+esc(id)+'" '+extra+'>'+esc(name)+'</button>';
const pointLabel=p=>p.room+' · '+p.id;
const errors={STALE_RUN_REVISION:'План изменился в другой сессии. Загружена актуальная версия; действие не сохранено.',
 C1B_PILOT_BOUND:'Достигнут предел истории тестового плана (160 событий / 512 КиБ). Изменение не сохранено.',
 C1D_RESOURCE_BOUND:'Достигнут предел размера записи или номера ревизии. Изменение не сохранено.',
 C1B_SNAPSHOT_CONSTRAINT:'Снимок не прошёл ограничение размера (512 КиБ) или целостности PostgreSQL. Изменение не сохранено.',
 C1B_REQUEST_KEY_CONFLICT:'Ключ запроса уже связан с другим действием. Изменение не сохранено.',
 C1B_CANONICAL_LINES_MISMATCH:'Строки принятой сметы не совпадают. План не создан.',
 C1B_CANONICAL_ACCEPTED_REVISION_REQUIRED:'Не подтверждена принятая версия сметы.',
 TASK_NOT_READY:'Работа ещё не готова. Изменение не сохранено.'};
const errorText=e=>errors[e.message]||e.message||'Не удалось получить подтверждение сервера.';
const canonicalHints={
 agreement:'Утверждены точки, трассы и критические технические решения.',
 access:'Доступ во все необходимые помещения, шахты, технические зоны и места отключения.',
 place:'Демонтаж завершён, стены, полы и проёмы подготовлены; мусор и лишние материалы убраны.',
 materials:'Материалы, комплектующие и расходники достаточны для непрерывной работы.',
 tools:'Необходимый инструмент доступен для всего подтверждённого фронта.',
 conflicts:'Другие работы не блокируют участок; обещание другой бригады не считается фактической готовностью.',
 scope:'Средний объект: не менее 2–3 полных рабочих дней; большой: не менее рабочей недели или двух этажей. Исключение требует зафиксированных последствий.',
 utilities:'Подтверждены электричество, освещение, вода при необходимости, безопасное отключение и рабочее место.',
 responsible:'Клиент определил лицо, уполномоченное принимать решения.',
 evidence:'Актуальные фото или видео именно этого участка и письменное подтверждение. Устного сообщения недостаточно.',
 schedule:'Старт назначается после подтверждения; выход в течение трёх дней, не обязательно на следующий день.',
 departure:'Перед фактическим выездом повторно подтверждено неизменное состояние.',
 onsite:'До монтажа сверено фактическое состояние и записано итоговое решение. При расхождении работа не начинается.'
};
function conditionFields(run,key){
 if(run.template.id!==C1E_TEMPLATE.id)return '';
 if(key==='scope')return '<label>Участок<input data-scope-section maxlength="120"></label><label>Ожидаемая длительность<input data-scope-duration maxlength="100"></label>'+
  '<label>Масштаб<select data-scope-scale><option value="">Выбрать</option><option value="SMALL">Малый</option><option value="MEDIUM">Средний</option><option value="LARGE">Большой</option></select></label>'+
  '<label>Полные рабочие дни (средний)<input data-scope-days type="number" min="0" max="365"></label><label>Этажи (большой)<input data-scope-floors type="number" min="0" max="100"></label>'+
  '<label><input type="checkbox" data-scope-week>Подтверждена полная рабочая неделя</label><label><input type="checkbox" data-scope-enough>Фронт достаточен</label>'+
  '<label><input type="checkbox" data-scope-exception>Осознанное исключение</label><label>Последствия исключения<input data-scope-consequences maxlength="300"></label>';
 if(key==='evidence')return '<label>Ссылка на подтверждение и фото/видео (TEST)<input data-front-evidence maxlength="160"></label><label><input type="checkbox" data-front-written>Письменное подтверждение</label><label><input type="checkbox" data-front-current>Актуально и относится к этому участку</label>';
 if(key==='schedule')return '<label>Назначенный старт<input data-front-start type="date"></label>';
 return '';
}
function frontHtml(run,f){
 const status=frontStatus(run,f.id);
 return '<details class="record c1-front" data-open="front:'+esc(f.id)+'" data-front="'+esc(f.id)+'"><summary>'+esc(pointLabel(run.points[f.pointId]))+' '+tag(status.state)+(status.blockers.length?' · '+esc(status.blockers[0].label+': '+status.blockers[0].reason):'')+'</summary>'+
 '<p class="muted small">SOP 2.4 · '+esc(f.sop.version)+' · рев. точки '+f.pointRevision+'</p>'+
 Object.entries(f.conditions).map(([key,c])=>'<div class="record c1-condition" data-condition="'+key+'"><div class="row"><strong>'+esc(conditionsFor(run.template)[key])+'</strong>'+tag(c.state)+'</div>'+
 '<p class="muted small">'+esc(c.reason)+(c.confirmation?' · '+esc(c.confirmation.actor)+' · '+esc(c.confirmation.at):'')+'</p>'+(run.template.id===C1E_TEMPLATE.id?'<p class="muted small">'+esc(canonicalHints[key])+'</p>':'')+conditionFields(run,key)+'<div class="c1-actions">'+
 [['READY','Подтвердить'],['NOT_READY','Не готово'],['UNKNOWN','Неизвестно']].filter(([v])=>v!==c.state).map(([v,label])=>btn('front',f.id+'|'+key+'|'+v,label)).join('')+'</div></div>').join('')+'</details>';
}
function taskHtml(run,t){
 const s=taskState(run,t.id);
 return '<article class="record c1-task" data-task="'+esc(t.id)+'" data-point="'+esc(t.pointId)+'" data-code="'+esc(t.code||t.stage)+'" data-status="'+s.state+'">'+
 '<div class="row"><strong>'+esc(t.pointId==='ORDER'?'Весь заказ':pointLabel(run.points[t.pointId]))+'</strong>'+tag(s.state,s.state==='READY'?'Можно начать':undefined)+'</div>'+
 '<p>'+esc(t.title)+(t.quantity!==undefined?' · '+esc(t.quantity)+' '+esc(t.unit):'')+' <span class="muted small">· '+(t.kind==='WORK'?'Работа':'Контроль')+'</span></p>'+
 (t.status==='RECHECK_REQUIRED'?'<p class="muted small">Предыдущий факт сохранён; нужна повторная проверка.</p>':'')+
 (t.fact?'<p class="muted small">'+esc(t.fact.actor+' · '+t.fact.at+' · '+t.fact.reason)+'</p>':'')+
 (s.blockers.length?'<p class="c1-blocked">'+[...new Set(s.blockers)].map(esc).join('; ')+'</p>':'')+
 (['READY','RECHECK_READY'].includes(s.state)?btn('complete',t.id,t.kind==='WORK'?'Отметить работу':'Подтвердить контроль'):'')+'</article>';
}
function historyHtml(h){
 const d=h.diff;
 let detail='';
 if(d.pointId)detail= d.before.parameter.value+' → '+d.after.parameter.value+' мм; затронуто '+d.invalidated.length+' подтверждений/фактов';
 else if(d.condition)detail=(FRONT_CONDITIONS[d.condition]||d.condition)+': '+d.before.state+' → '+d.after.state;
 else if(d.taskId)detail=d.taskId.split('/').slice(-2).join(' · ')+': '+d.before.status+' → '+d.after.status;
 return '<div class="record"><p class="small">'+esc('Рев. '+h.revision+' · '+h.actor+' · '+h.at+' · '+h.reason+' · '+detail)+'</p>'+
  btn('history',h.revision,'Снимок рев. '+h.revision)+'</div>';
}
function planHtml(result,page=result){
 const run=result.run,a=nextAction(run);
 return '<p class="muted small">Смета рев. '+run.estimateRevision+' · план рев. <strong data-c1-revision>'+result.revision+'</strong> · '+run.tasks.filter(t=>t.kind==='WORK').length+' монтажных работ</p>'+
 '<div class="card c1-a1" data-next-point="'+esc(a?.pointId||'')+'"><p class="muted small">Ближайшее действие / А1</p><strong>'+esc(a?(a.pointId==='ORDER'?'':pointLabel(run.points[a.pointId])+' · ')+a.title:'Нет готовых действий')+'</strong></div>'+
 '<div class="summary c1-metrics"><div class="card"><span>Прогресс</span><strong>Не оценено</strong></div><div class="card"><span>План / факт, чел.-ч</span><strong>Не оценено</strong></div></div>'+
 '<p class="muted small">'+esc(run.metrics.source)+'</p>'+
 '<label class="c1-reason">Причина / подтверждение (TEST)<input data-c1-reason maxlength="300" value="Проверено в TEST"></label>'+
 '<details data-open="points"><summary>Согласованные точки</summary>'+Object.values(run.points).map(p=>'<div class="record"><strong>'+esc(pointLabel(p))+'</strong><p>'+esc(p.fixture)+' · Высота: '+esc(p.parameter.value??'Не согласовано')+' '+esc(p.parameter.unit)+' · рев. '+p.revision+'</p><p class="muted small">'+esc(p.parameter.basis)+' '+esc(p.parameter.actor)+' '+esc(p.parameter.at)+'</p>'+
 (p.parameter.value===570?btn('revise',p.id,'Изменить на 620 мм (TEST)'):'')+'</div>').join('')+'</details>'+
 '<details data-open="roughFront" open><summary>Готовность фронта · черновая</summary>'+Object.values(run.fronts).filter(f=>f.phase==='rough').map(f=>frontHtml(run,f)).join('')+'</details>'+
 run.stages.map(stage=>'<details data-open="stage:'+stage.id+'" data-stage="'+stage.id+'"'+(['sewer','rough'].includes(stage.id)?' open':'')+'><summary>'+esc(stage.title)+(stage.id==='rough'&&run.tasks.find(t=>t.code==='roughHandover')?.status==='DONE'?' · Принято (TEST)':'')+'</summary>'+
 (stage.stageOnly?'<p class="muted">Только условный этап · процедуры вне пилота</p>':'')+
 (stage.id==='finish'?'<p class="muted small">Отдельный фронт после отделки</p>'+Object.values(run.fronts).filter(f=>f.phase==='finish').map(f=>frontHtml(run,f)).join(''):'')+
 run.tasks.filter(t=>t.stage===stage.id).map(t=>taskHtml(run,t)).join('')+'</details>').join('')+
 (run.omitted.length?'<p role="alert">Есть строки без явной связи: '+run.omitted.map(o=>esc(o.lineKey)).join(', ')+'</p>':'')+
 '<details data-open="history"><summary>История подтверждений · '+(result.historyTotal??run.history.length)+'</summary>'+btn('history',0,'Исходный снимок')+
 (page.formatVersion===2?'<p class="muted small">Ревизии '+(page.run.history[0]?.revision??0)+'–'+(page.run.history.at(-1)?.revision??0)+' из '+page.historyTotal+'</p>':'')+
 page.run.history.slice().reverse().map(historyHtml).join('')+
 (page.historyBefore?btn('older',page.historyBefore,'Более ранние события'):'')+
 (page!==result?btn('latestHistory','','К последним событиям'):'')+'</details>'+
 '<p class="muted small">Тестовая сдача не закрывает заказ и не создаёт WorkLog.</p>';
}
const sessions=new Map();
function paint(s){
 const root=s.root;if(!root?.isConnected)return;
 const open=new Map([...root.querySelectorAll('details[data-open]')].map(d=>[d.dataset.open,d.open]));
 const reason=root.querySelector('[data-c1-reason]')?.value;
 root.innerHTML='<section class="card c1-panel" aria-label="Ход работ"><h2>Ход работ</h2><p class="muted small">'+(s.preview?'Демонстрация в памяти браузера · ':'Изолированный TEST · ')+(s.result?.run.template.id===C1E_TEMPLATE.id?'SOP 2.4 · '+esc(C1E_TEMPLATE.sop.knowledgeId)+' · '+esc(C1E_TEMPLATE.sop.version):'синтетический SOP 2.4')+'</p>'+
 (s.note?'<p role="'+(s.error?'alert':'status')+'" class="c1-alert" data-c1-message>'+esc(s.note)+'</p>':'')+
 (s.busy?'<p role="status" data-c1-loading>'+(s.preview?'Проверка действия…':'Подтверждение сервера…')+'</p>':'')+
 (s.loaded?(s.result?planHtml(s.result,s.historyPage||s.result):'<p data-c1-empty>План ещё не создан.</p>'+btn('generate','','Сформировать план')):(s.busy?'':'<p>План не загружен.</p>'))+
 (s.pending&&!s.busy?btn('retry','','Повторить тот же запрос'):'')+
 (!s.busy?btn('reload','',s.preview?'Обновить экран':'Обновить с сервера'):'')+
 (s.historical?'<details open data-open="historical"><summary>Исторический снимок · рев. '+s.historical.revision+'</summary><p>Только чтение · '+esc(s.historical.run.template.sop.version)+'</p>'+
 Object.values(s.historical.run.points).map(p=>'<p>'+esc(pointLabel(p)+': '+p.parameter.value+' '+p.parameter.unit)+'</p>').join('')+
 s.historical.run.tasks.filter(t=>t.fact).map(t=>'<p>'+esc(t.title+' · '+t.status+' · '+t.fact.actor+' · '+t.fact.reason)+'</p>').join('')+'</details>':'')+'</section>';
 for(const d of root.querySelectorAll('details[data-open]'))if(open.has(d.dataset.open))d.open=open.get(d.dataset.open);
 if(reason!==undefined&&root.querySelector('[data-c1-reason]'))root.querySelector('[data-c1-reason]').value=reason;
 for(const b of root.querySelectorAll('button[data-c1-action]'))b.disabled=!!s.busy||(!!s.pending&&!['retry','reload'].includes(b.dataset.c1Action));
}
const endpoint=s=>'/api/checklist-c1/orders/'+encodeURIComponent(s.order);
async function load(s,keepNote=false){
 s.busy=true;if(!keepNote){s.note='';s.error=false;}paint(s);
 try{const a=await s.api(endpoint(s));s.result=a.result;s.historyPage=null;s.loaded=true;}
 catch(e){s.note=errorText(e);s.error=true;}
 finally{s.busy=false;paint(s);}
}
async function write(s){
 if(s.busy||!s.pending)return;
 s.busy=true;s.note='';s.error=false;paint(s);
 const p=s.pending;
 try{
  const a=await s.api(endpoint(s)+p.path,p.body);
  if(!a?.result||!Number.isInteger(a.result.revision))throw Error('Ответ о записи не подтверждён');
  s.pending=null;s.note=(s.preview?'Подтверждено в демонстрации · рев. ':'Подтверждено сервером · рев. ')+a.result.revision;
  // Replay may return an older immutable receipt. Always display the actual latest canonical state.
  await load(s,true);
 }catch(e){
  s.note=errorText(e);s.error=true;
  if(e.status>=400&&e.status<500){s.pending=null;await load(s,true);}
  // Transport/5xx is unknown outcome: retain exact key + body for explicit retry.
 }finally{s.busy=false;paint(s);}
}
async function click(s,b){
 if(s.busy)return;
 const a=b.dataset.c1Action,id=b.dataset.id;
 if(a==='reload'){await load(s);return;}
 if(a==='retry'){await write(s);return;}
 if(s.pending)return;
 if(a==='latestHistory'){s.historyPage=null;paint(s);return;}
 if(a==='older'){
  s.busy=true;paint(s);
  try{s.historyPage=(await s.api(endpoint(s)+'?revision='+s.result.revision+'&before='+encodeURIComponent(id))).result;}
  catch(e){s.note=errorText(e);s.error=true;}
  finally{s.busy=false;paint(s);}return;
 }
 if(a==='history'){
  s.busy=true;paint(s);
  try{s.historical=(await s.api(endpoint(s)+'?revision='+encodeURIComponent(id))).result;}
  catch(e){s.note=errorText(e);s.error=true;}
  finally{s.busy=false;paint(s);}return;
 }
 if(a==='generate'){s.pending={path:'/generate',body:{key:crypto.randomUUID()}};await write(s);return;}
 if(!s.result)return;
 const reason=s.root.querySelector('[data-c1-reason]')?.value.trim();
 if(!reason){s.note='Укажи причину подтверждения.';s.error=true;paint(s);return;}
 let event={expectedRevision:s.result.revision,reason};
 if(a==='front'){const [frontId,condition,state]=id.split('|');event={...event,type:'front',frontId,condition,state};
  if(state==='READY'&&s.result.run.template.id===C1E_TEMPLATE.id){
   const r=b.closest('[data-condition]'),v=k=>r.querySelector(k)?.value.trim(),checked=k=>r.querySelector(k)?.checked===true;
   if(condition==='scope'){
    event.scope={scale:v('[data-scope-scale]'),section:v('[data-scope-section]'),expectedDuration:v('[data-scope-duration]'),sufficient:checked('[data-scope-enough]'),
     ...(v('[data-scope-days]')?{fullDays:Number(v('[data-scope-days]'))}:{}),...(v('[data-scope-floors]')?{floors:Number(v('[data-scope-floors]'))}:{}),
     workWeek:checked('[data-scope-week]'),exception:checked('[data-scope-exception]'),...(v('[data-scope-consequences]')?{consequences:v('[data-scope-consequences]')}:{})};
   }
   if(condition==='evidence')Object.assign(event,{evidenceRef:v('[data-front-evidence]')?'synthetic:'+v('[data-front-evidence]'):'',written:checked('[data-front-written]'),currentArea:checked('[data-front-current]')});
   if(condition==='schedule')event.startDate=v('[data-front-start]');
  }
 }
 else if(a==='complete'){const task=s.result.run.tasks.find(t=>t.id===id);if(!task)return;
  event={...event,type:'complete',taskId:id,...(task.code==='evidence'?{evidenceRef:'synthetic:before-cover-'+task.pointId}:{})};}
 else if(a==='revise')event={...event,type:'revisePoint',pointId:id,parameter:{value:620,unit:'мм',basis:reason}};
 else return;
 s.pending={path:'/command',body:{key:crypto.randomUUID(),runId:s.result.runId,event}};
 await write(s);
}
export function mount(root,api,{preview=false}={}){
 if(!root||root.dataset.c1Mounted)return;
 root.dataset.c1Mounted='true';
 if(!document.querySelector('link[data-c1-css]')){const l=document.createElement('link');l.rel='stylesheet';l.href='/checklist-c1c.css';l.dataset.c1Css='1';document.head.append(l);}
 const order=root.dataset.c1Order;
 let s=sessions.get(order);
 if(!s){s={order,api,root,preview,loaded:false,busy:false,result:null,pending:null,note:'',error:false};sessions.set(order,s);}
 else{s.root=root;s.api=api;}
 root.addEventListener('click',e=>{const b=e.target.closest('[data-c1-action]');if(!b)return;e.stopPropagation();void click(s,b);});
 paint(s);
 // On re-mount read server; preserve pending transport retry. No synchronous cached plan is treated as saved.
 if(!s.busy&&!s.pending)void load(s,!!s.note);
}
export function reset(){sessions.clear();}
