// Compact owner acceptance UI: room → system → work, with separate screens.
import {C1E_TEMPLATE,C1E_CONDITIONS,frontStatus,taskState} from '/checklist-c1-model.mjs';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(action,id,title,cls='',disabled=false)=>'<button type="button" class="'+cls+'" data-execution-action="'+esc(action)+'" data-execution-id="'+esc(id)+'"'+(disabled?' disabled':'')+'>'+esc(title)+'</button>';
const cb=(action,id,checked,disabled=false,label='')=>'<input type="checkbox" aria-label="'+esc(label)+'" data-execution-action="'+esc(action)+'" data-execution-id="'+esc(id)+'"'+(checked?' checked':'')+(disabled?' disabled':'')+'>';
const asC1=run=>({...run,template:C1E_TEMPLATE});
const stateOf=(run,t)=>{const s=taskState(asC1(run),t.id);return run.omitted.length&&['roughHandover','finalHandover'].includes(t.code)&&!['DONE','CANCELLED'].includes(s.state)?{state:'BLOCKED',blockers:[...s.blockers,'Есть работы без подтверждённого назначения']}:s;};
const ready=s=>['READY','RECHECK_READY'].includes(s.state);
const sectionNames={prep:'Подготовка',water:'Вода',sewer:'Канализация',heating:'Отопление',other:'Прочие работы',finish:'Установка приборов'};
const screenNames={prep:'Подготовка',agreement:'Согласование',works:'Работы',handover:'Сдача'};
const conditionNames={scope:'Рабочий участок',agreement:'Согласование',access:'Доступ',place:'Место готово',materials:'Материалы',tools:'Инструмент',conflicts:'Другие исполнители',utilities:'Свет, вода, отключение',responsible:'Ответственное лицо',evidence:'Подтверждение фронта',schedule:'Дата старта',departure:'Перед выездом',onsite:'На месте'};
const checks=['scope','agreement','access','place','materials','tools','conflicts','utilities','responsible','evidence','schedule','departure','onsite'];
const q=x=>Number(x).toLocaleString('ru-RU',{maximumFractionDigits:3});
const workName=t=>t.title.split(' · ')[0]+(t.approvalIds?.length>1?' × '+t.approvalIds.length:'');
const row=(left,right,extra='')=>'<div class="c1-line">'+left+right+'</div>'+extra;
const titleCheck=(title,input,sub='')=>'<label class="c1-row-label">'+input+'<span>'+esc(title)+(sub?'<small>'+esc(sub)+'</small>':'')+'</span></label>';
function materials(a){return '<details class="c1-box" data-keep="materials:'+esc(a.id)+'"><summary>Материалы <small>'+a.materials.length+' поз.</small></summary>'+a.materials.map(m=>'<div class="c1-material"><span>'+esc(m.name)+'</span><b>'+esc(q(m.quantity))+' '+esc(m.unit)+'</b></div>').join('')+'</details>';}
function agreementCard(a){
 const v=a.decision?.value??{},sp=a.kind==='SCOPE',sop=!a.decision||v.mode==='SOP';
 const input=(k,label)=>'<label>'+label+'<input name="'+k+'" type="number" min="0" max="10000" step="0.1" value="'+esc(v[k]??'')+'"></label>';
 return '<form class="c1-box c1-form" data-execution-agreement="'+esc(a.id)+'"><h3>'+esc(a.title)+'</h3>'+
 (sp?'<label>Согласованная трасса / объём<textarea name="note" maxlength="240">'+esc(v.note??'')+'</textarea></label>':
 '<label class="c1-row-label"><input type="checkbox" name="sop"'+(sop?' checked':'')+'><span>Оставить по SOP <small>Тестовый стандарт</small></span></label><div data-custom-dimensions'+(sop?' hidden':'')+'>'+
 '<label>От какой стены?<select name="side"><option value="">Выбери сторону</option><option value="left"'+(v.side==='left'?' selected':'')+'>Слева</option><option value="right"'+(v.side==='right'?' selected':'')+'>Справа</option></select></label>'+
 input('offsetCm','Расстояние, см')+(a.requiredFields.water?input('waterHeightCm','Высота воды, см'):'')+(a.requiredFields.sewer?input('sewerHeightCm','Высота канализации, см'):'')+'<p class="c1-note">Высоты от чистового пола. Смотрим на стену монтажа.</p></div>')+
 '<button type="submit" class="primary c1-wide">Согласовать</button></form>';
}
const frontFields=(f,key)=>{
 const s=f.conditions[key]??{};
 if(key==='scope')return '<label>Участок<input name="section" value="'+esc(s.scope?.section??'')+'"></label><label>Длительность<input name="duration" value="'+esc(s.scope?.expectedDuration??'')+'"></label><label>Масштаб<select name="scale"><option value="SMALL">Малый</option><option value="MEDIUM"'+(s.scope?.scale==='MEDIUM'?' selected':'')+'>Средний</option><option value="LARGE"'+(s.scope?.scale==='LARGE'?' selected':'')+'>Большой</option></select></label><label class="c1-row-label"><input type="checkbox" name="enough"'+(s.scope?.sufficient?' checked':'')+'><span>Фронта достаточно</span></label><div data-scale="MEDIUM"'+(s.scope?.scale==='MEDIUM'?'':' hidden')+'><label>Полных дней<input type="number" name="days" min="0" value="'+esc(s.scope?.fullDays??'')+'"></label></div><div data-scale="LARGE"'+(s.scope?.scale==='LARGE'?'':' hidden')+'><label class="c1-row-label"><input type="checkbox" name="week"'+(s.scope?.workWeek?' checked':'')+'><span>Полная рабочая неделя</span></label></div>';
 if(key==='evidence')return '<label>Тестовая ссылка / подтверждение<input name="evidence" value="'+esc((s.evidenceRef??'').replace(/^synthetic:/,''))+'"></label><label class="c1-row-label"><input type="checkbox" name="written"'+(s.written?' checked':'')+'><span>Письменно подтверждено</span></label><label class="c1-row-label"><input type="checkbox" name="current"'+(s.currentArea?' checked':'')+'><span>Актуальный участок</span></label>';
 if(key==='schedule')return '<label>Дата старта<input name="startDate" type="date" value="'+esc(s.startDate??'')+'"></label>';
 return '';
};
export function mountEstimateChecklist(root,api){
 const base='/api/checklist-c1/estimate-orders/'+root.dataset.c1EstimateOrder;
 let result=null,busy=false,error='',screen='works',room=null,phase='rough',detail=null,pending=null;
 const selected=run=>run.areas.find(a=>a.id===room)??run.areas[0];
 const draw=()=>{
  if(!root.isConnected)return;
  const open=new Set([...root.querySelectorAll('details[data-keep][open]')].map(x=>x.dataset.keep));
  if(!result){root.innerHTML='<section class="c1-compact"><h2>Чек-лист (TEST)</h2>'+btn('generate','','Создать из согласованной сметы','primary',busy)+(error?'<p role="alert">'+esc(error)+'</p>':'')+'</section>';return;}
  const run=result.run,a=selected(run);room=a.id;
  const works=run.tasks.filter(t=>t.kind==='WORK');
  const roomTasks=run.tasks.filter(t=>t.pointId===room&&t.phase===phase);
  const count=works.filter(t=>t.status==='DONE').length;
  const approvals=a.approvalIds.map(id=>run.approvals[id]);
  const agreeCount=approvals.filter(x=>x.decision).length;
  const front=run.fronts[room+'/'+phase];
  const frontState=front?frontStatus(asC1(run),front.id):null;
  const nav='<nav class="c1-tabs" aria-label="Этапы">'+Object.entries(screenNames).map(([key,name])=>btn('screen',key,name,screen===key?'c1-active':'')).join('')+'</nav>';
  const rooms='<div class="c1-room-tabs">'+run.areas.map(a=>btn('room',a.id,a.name,room===a.id?'c1-active':'')).join('')+'</div>';
  const phases='<div class="c1-phase">'+btn('phase','rough','Черновой монтаж',phase==='rough'?'c1-active':'')+btn('phase','finish','Установка приборов',phase==='finish'?'c1-active':'')+'</div>';
  const section=(name,content)=>'<section class="c1-box"><h3>'+esc(name)+'</h3>'+content+'</section>';
  const makeWork=t=>{const s=stateOf(run,t);return '<div data-execution-task="'+esc(t.id)+'" data-execution-status="'+esc(s.state)+'">'+row(titleCheck(workName(t),cb('complete',t.id,s.state==='DONE',!ready(s),'Выполнено: '+workName(t))),btn('task',t.id,s.state==='DONE'?'Открыть':'Начать','c1-start'))+'</div>';};
  let content='';
  if(detail?.kind==='task'||detail?.kind==='check'){
   const t=run.tasks.find(x=>x.id===detail.id),s=stateOf(run,t);
   content=btn('back','','← К списку','c1-back')+section(t.title,
    '<p class="c1-note">'+(t.quantity?esc(q(t.quantity))+' '+esc(t.unit)+' · ':'')+esc(a.name)+'</p>'+
    (s.state==='DONE'?'<p class="c1-success">✓ Выполнено</p>':s.blockers.length?'<p class="c1-note">Не готово: '+esc(s.blockers[0])+'</p>':'<p class="c1-success">Готово к выполнению</p>')+
    (t.code==='evidence'?'<label>Тестовая фотофиксация<input name="taskEvidence" placeholder="Тестовая ссылка"></label>':'')+
    (ready(s)?btn('complete-button',t.id,'Отметить выполнено','primary c1-wide'):'')+
    (s.state==='BLOCKED'&&t.frontId?btn('screen','prep','К подготовке','c1-wide'):''));
  }else if(detail?.kind==='agreement'){
   content=btn('back','','← К согласованию','c1-back')+agreementCard(run.approvals[detail.id]);
  }else if(screen==='works'){
   content='<div class="c1-context"><button type="button" data-execution-action="screen" data-execution-id="prep" class="c1-link">Подготовка: '+(frontState?.state==='READY'?'готово':'проверить')+'</button></div>'+
    phases+Object.keys(sectionNames).map(k=>{const ts=roomTasks.filter(t=>t.kind==='WORK'&&t.stage===k);return ts.length?section(sectionNames[k],ts.map(makeWork).join('')):'';}).join('')+
    (!roomTasks.some(t=>t.kind==='WORK')?'<p class="c1-note">Для этой фазы работ нет.</p>':'')+materials(a);
  }else if(screen==='agreement'){
   content=section('Согласование · '+agreeCount+'/'+approvals.length,approvals.map(x=>row(titleCheck(x.title,cb('open-agreement',x.id,!!x.decision,false,'Согласовано: '+x.title)),btn('agree',x.id,x.decision?'Открыть':'Согласовать','c1-start'))).join(''));
  }else if(screen==='prep'){
   content=phases+(front?section('Готовность фронта · '+(frontState.state==='READY'?'готово':(checks.length-frontState.blockers.length)+'/'+checks.length),checks.map(key=>{
    const f=front.conditions[key];const hasForm=['scope','evidence','schedule'].includes(key);
    if(key==='agreement')return row('<span class="c1-row-label"><span class="c1-status">'+(f.state==='READY'?'✓':'○')+'</span><span>Согласование приборов<small>'+agreeCount+'/'+approvals.length+'</small></span></span>',btn('screen','agreement','Открыть','c1-start'));
    const input=cb('front',front.id+'|'+key,f.state==='READY',false,conditionNames[key]);
    const fields=hasForm?'<details class="c1-more" data-keep="front:'+esc(front.id+'|'+key)+'"><summary>'+esc(f.state==='READY'?'Посмотреть':'Заполнить')+'</summary>'+frontFields(front,key)+'</details>':'';
    return '<div data-front-fields="'+esc(front.id+'|'+key)+'">'+row(titleCheck(conditionNames[key],input),'',fields)+'</div>';
   }).join('')+materials(a)):'<p class="c1-note">Для этой фазы подготовка не требуется.</p>');
  }else if(screen==='handover'){
   content=phases+section(phase==='rough'?'Проверка и черновая сдача':'Окончательная сдача',roomTasks.filter(t=>t.kind==='CHECK').map(t=>{
    const s=stateOf(run,t);return row(titleCheck(t.title,cb('complete',t.id,s.state==='DONE',!ready(s)||t.code==='evidence','Выполнено: '+t.title)),btn('task',t.id,'Открыть','c1-start'));
   }).join('')||'<p class="c1-note">Нет проверок.</p>');
  }
  root.innerHTML='<section class="c1-compact" data-execution-panel><div class="c1-heading"><h2>Чек-лист <small>TEST</small></h2><span>Работы: '+count+' / '+works.length+'</span></div>'+nav+rooms+
   (error?'<p role="alert" class="c1-error">'+esc(error)+'</p>':'')+(busy?'<p class="c1-note" role="status">Сохраняю…</p>':'')+content+
   (run.omitted.length?'<p class="c1-error">Уточни назначение '+run.omitted.length+' работ до сдачи.</p>':'')+'</section>';
  for(const d of root.querySelectorAll('details[data-keep]'))d.open=open.has(d.dataset.keep);
  if(busy)root.querySelectorAll('input,button,select,textarea').forEach(x=>x.disabled=true);
 };
 const reason='Подтверждено владельцем в TEST';
 const request=async(path,payload)=>{
  const signature=JSON.stringify({path,payload}),key=pending?.signature===signature?pending.key:crypto.randomUUID();
  pending={signature,key};const out=await api(base+path,{key,...payload});pending=null;result=out.result;
 };
 const send=async(event,afterAgreement=false)=>{
  if(busy||!result)return;busy=true;error='';
  try{
   await request('/command',{runId:result.runId,event:{...event,reason,expectedRevision:result.revision}});
   if(afterAgreement){
    const run=result.run,a=selected(run);
    if(a.approvalIds.every(id=>run.approvals[id].decision!==null)){
     for(const f of Object.values(run.fronts).filter(f=>f.pointId===room&&f.conditions.agreement.state!=='READY')){
      await request('/command',{runId:result.runId,event:{type:'front',frontId:f.id,condition:'agreement',state:'READY',reason,expectedRevision:result.revision}});
     }
    }
    detail=null;
   }
  }catch(err){error=String(err.message||err);}
  finally{busy=false;draw();}
 };
 const navigate=(kind,id)=>{error='';if(kind==='screen'){screen=id;detail=null;}else if(kind==='room'){room=id;detail=null;}else if(kind==='phase'){phase=id;detail=null;}else if(kind==='back'){detail=null;}else detail={kind,id};draw();};
 root.addEventListener('click',async ev=>{
  const x=ev.target.closest('button[data-execution-action]');if(!x||busy)return;const {executionAction:k,executionId:id}=x.dataset;
  if(k==='generate'){busy=true;try{await request('/generate',{});}catch(err){error=err.message;}finally{busy=false;draw();}return;}
  if(!result)return;
  if(k==='agree'){navigate('agreement',id);return;}
  if(['screen','room','phase','back','task'].includes(k)){navigate(k,id);return;}
  if(k==='complete-button'){const proof=root.querySelector('[name=taskEvidence]')?.value.trim();void send({type:'complete',taskId:id,...(proof?{evidenceRef:'synthetic:'+proof}:{})});}
 });
 root.addEventListener('submit',ev=>{
  const form=ev.target.closest('[data-execution-agreement]');if(!form)return;ev.preventDefault();if(busy||!result)return;
  const v=Object.fromEntries(new FormData(form)),a=result.run.approvals[form.dataset.executionAgreement];
  const agreement=a.kind==='SCOPE'?{mode:'SCOPE',note:v.note}:v.sop?{mode:'SOP'}:{mode:'CUSTOM',side:v.side,...Object.fromEntries(['offsetCm','waterHeightCm','sewerHeightCm'].filter(k=>v[k]!==undefined&&v[k]!=='').map(k=>[k,Number(v[k])]))};
  void send({type:'revisePoint',pointId:a.id,agreement},true);
 });
 root.addEventListener('change',ev=>{
  const x=ev.target;if(x.name==='sop'){x.closest('form').querySelector('[data-custom-dimensions]').hidden=x.checked;return;}
  if(x.name==='scale'){for(const d of x.closest('[data-front-fields]').querySelectorAll('[data-scale]'))d.hidden=d.dataset.scale!==x.value;return;}
  const {executionAction:k,executionId:id}=x.dataset;if(!k||busy||!result)return;
  if(k==='open-agreement'){navigate('agreement',id);return;}
  if(k==='complete'){void send({type:'complete',taskId:id});return;}
  if(k==='front'){
   const [frontId,condition]=id.split('|'),box=x.closest('[data-front-fields]'),f=name=>box.querySelector('[name="'+name+'"]');
   let extra={};
   if(x.checked&&condition==='scope')extra={scope:{scale:f('scale').value,section:f('section').value,expectedDuration:f('duration').value,sufficient:f('enough').checked,fullDays:Number(f('days').value||0),workWeek:f('week').checked}};
   if(x.checked&&condition==='evidence')extra={evidenceRef:'synthetic:'+f('evidence').value,written:f('written').checked,currentArea:f('current').checked};
   if(x.checked&&condition==='schedule')extra={startDate:f('startDate').value};
   void send({type:'front',frontId,condition,state:x.checked?'READY':'UNKNOWN',...extra});
  }
 });
 busy=true;draw();void api(base).then(o=>{result=o.result;}).catch(err=>{error=err.message;}).finally(()=>{busy=false;draw();});
}
