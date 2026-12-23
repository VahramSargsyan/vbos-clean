// Test-only UI; the normal app never imports this module.
import {FRONT_CONDITIONS,frontStatus,taskState,nextAction} from '../../checklist-c1-model.mjs';
import {demoSession,finishRough,submit,parameter} from './checklist-c1-pilot.mjs';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={READY:'Можно начать',NOT_READY:'Не готово',UNKNOWN:'Не подтверждено',BLOCKED:'Заблокировано',
 DONE:'Выполнено',RECHECK_READY:'Повторная проверка',RECHECK_REQUIRED:'Требует повторной проверки',CANCELLED:'Отменено'};
const stateLabel=state=>labels[state]||state;
const tag=(state,front=false)=>'<span class="tag c1-state" data-state="'+esc(state)+'">'+esc(front&&state==='READY'?'Готов':stateLabel(state))+'</span>';
const button=(name,id,text,disabled=false)=>'<button type="button" class="compact" data-c1-action="'+esc(name)+'" data-id="'+esc(id)+'"'+(disabled?' disabled':'')+'>'+esc(text)+'</button>';
const showPoint=p=>p.room+' · '+p.id;
function frontHtml(run,f){
 const state=frontStatus(run,f.id);
 return '<details class="record c1-front" data-front="'+esc(f.id)+'"><summary><span>'+esc(showPoint(run.points[f.pointId]))+'</span> '+tag(state.state,true)+(state.blockers.length?'<span class="muted small c1-front-reason"> · '+esc(state.blockers[0].label+': '+state.blockers[0].reason)+'</span>':'')+'</summary>'+
 '<p class="muted small">SOP 2.4 · '+esc(f.sop.version)+' · рев. точки '+f.pointRevision+'</p>'+
 Object.entries(f.conditions).map(([key,c])=>'<div class="record c1-condition" data-condition="'+key+'"><div class="row"><strong>'+esc(FRONT_CONDITIONS[key])+'</strong>'+tag(c.state,true)+'</div>'+
 '<p class="muted small">'+esc(c.reason)+(c.confirmation?' · '+esc(c.confirmation.actor)+' · '+esc(c.confirmation.at):'')+'</p>'+
 (c.state==='READY'?'':button('confirm',f.id+'|'+key,'Подтвердить (TEST)'))+'</div>').join('')+'</details>';
}
function taskHtml(run,t){
 const s=taskState(run,t.id);const ready=['READY','RECHECK_READY'].includes(s.state);
 return '<article class="record c1-task" data-task="'+esc(t.id)+'" data-point="'+esc(t.pointId)+'" data-code="'+esc(t.code||t.stage)+'" data-status="'+s.state+'">'+
 '<div class="row"><strong>'+esc(t.pointId==='ORDER'?'Весь заказ':showPoint(run.points[t.pointId]))+'</strong>'+tag(s.state)+'</div>'+
 '<p>'+esc(t.title)+' <span class="muted small">· '+(t.kind==='WORK'?'Работа':'Контроль')+'</span></p>'+
 (t.status==='RECHECK_REQUIRED'?'<p class="muted small">Предыдущий факт сохранён; требуется повторная проверка.</p>':'')+
 (s.blockers.length?'<p class="c1-blocked">'+s.blockers.map(esc).join('; ')+'</p>':'')+
 (ready?button('complete',t.id,t.kind==='WORK'?'Отметить работу (TEST)':'Подтвердить контроль (TEST)'):'')+
 '</article>';
}
export function renderPilot(run){
 const a=nextAction(run);
 const rough=run.tasks.find(t=>t.code==='roughHandover');
 const finished=rough?.status==='DONE';
 const pointDetails=Object.values(run.points).map(p=>'<div class="record"><strong>'+esc(showPoint(p))+'</strong><p>'+
 esc(p.fixture)+' · Высота: '+(p.parameter.value===null?'Не согласовано':esc(p.parameter.value+' '+p.parameter.unit))+
 ' · рев. '+p.revision+'</p><p class="muted small">'+esc(p.parameter.basis||'Нет подтверждения')+
 (p.parameter.actor?' · '+esc(p.parameter.actor)+' · '+esc(p.parameter.at):'')+'</p>'+
 (p.id==='WASH-02'&&p.parameter.value===570?button('revise',p.id,'Изменить на 620 мм (TEST)'):'')+'</div>').join('');
 return '<section aria-label="Ход работ" class="card c1-panel"><h2>Ход работ</h2>'+
 '<p class="muted small">Синтетический пилот · смета рев. '+run.estimateRevision+' · данные только в памяти</p>'+
 '<div class="card c1-a1" data-next="'+esc(a?.id||'')+'" data-next-point="'+esc(a?.pointId||'')+'"><p class="muted small">Ближайшее действие / А1</p><strong>'+
 esc(a?(a.pointId==='ORDER'?'':showPoint(run.points[a.pointId])+' · ')+a.title:'Нет готовых действий')+'</strong></div>'+
 '<div class="summary c1-metrics"><div class="card"><span>Прогресс</span><strong>Не оценено</strong></div>'+
 '<div class="card"><span>План / факт, чел.-ч</span><strong>Не оценено</strong></div></div>'+
 '<p class="muted small">'+esc(run.metrics.source)+'</p>'+
 '<details class="c1-section"><summary>Согласованные точки</summary>'+pointDetails+'</details>'+
 '<details class="c1-section" open><summary>Готовность фронта · черновой монтаж</summary>'+
 Object.values(run.fronts).filter(f=>f.phase==='rough').map(f=>frontHtml(run,f)).join('')+'</details>'+
 run.stages.map(stage=>'<details class="c1-section" data-stage="'+stage.id+'"'+(['sewer','rough'].includes(stage.id)?' open':'')+'><summary>'+esc(stage.title)+
 (stage.id==='rough'&&finished?' · Принято (TEST)':'')+'</summary>'+
 (stage.stageOnly?'<p class="muted">Только условный этап · процедуры вне пилота</p>':'')+
 (stage.id==='finish'?'<p class="muted small">Отдельный фронт после отделки</p>'+Object.values(run.fronts).filter(f=>f.phase==='finish').map(f=>frontHtml(run,f)).join(''):'')+
 run.tasks.filter(t=>t.stage===stage.id).map(t=>taskHtml(run,t)).join('')+'</details>').join('')+
 (run.omitted.length?'<p role="alert">Есть строки работ без явного маппинга: '+run.omitted.map(o=>esc(o.lineKey)).join(', ')+'</p>':'')+
 '<details class="c1-section"><summary>История подтверждений · '+run.history.length+'</summary>'+
 run.history.slice().reverse().map(h=>'<p class="record muted small">'+esc(h.at+' · '+h.actor+' · '+h.reason)+
 (h.diff.pointId?' · '+esc(h.diff.before.parameter.value+' → '+h.diff.after.parameter.value+' мм'):
 h.diff.condition?' · '+esc(FRONT_CONDITIONS[h.diff.condition]+': '+h.diff.before.state+' → '+h.diff.after.state):'')+'</p>').join('')+'</details>'+
 '<p class="muted small">Тестовая сдача не закрывает заказ и не создаёт WorkLog.</p></section>';
}
export function mountPilot(root,scenario){
 const session=demoSession();
 if(scenario==='rough-accepted')finishRough(session);
 const render=()=>{
  // Keep expanded sections after a local interaction (fewer taps).
  const open=[...root.querySelectorAll('details[open]')].map(d=>d.dataset.front?'front:'+d.dataset.front:d.dataset.stage?'stage:'+d.dataset.stage:d.querySelector('summary').textContent);
  root.innerHTML=renderPilot(session.run);
  for(const d of root.querySelectorAll('details')){
   const key=d.dataset.front?'front:'+d.dataset.front:d.dataset.stage?'stage:'+d.dataset.stage:d.querySelector('summary').textContent;
   if(open.includes(key))d.open=true;
  }
 };
 root.addEventListener('click',event=>{
  const b=event.target.closest('[data-c1-action]');if(!b)return;
  const {c1Action,id}=b.dataset;
  if(c1Action==='confirm'){
   const [frontId,condition]=id.split('|');
   submit(session,{type:'front',frontId,condition,state:'READY'},'Явное подтверждение в TEST');
  }else if(c1Action==='complete'){
   const task=session.run.tasks.find(t=>t.id===id);
   submit(session,{type:'complete',taskId:id,...(task.code==='evidence'?{evidenceRef:'synthetic:before-cover-'+task.pointId}:{})});
  }else if(c1Action==='revise')submit(session,{type:'revisePoint',pointId:id,parameter:parameter(620,'Повторное синтетическое согласование')},'Изменена отметка от чистого пола');
  render();
 });
 render();
 return session;
}
