// Owner-authenticated TEST UI for the estimate-backed C1 adapter.
import {C1E_TEMPLATE,C1E_CONDITIONS,frontStatus,taskState} from '/checklist-c1-model.mjs';
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(action,id,label,disabled=false)=>'<button type="button" data-execution-action="'+e(action)+'" data-execution-id="'+e(id)+'" '+(disabled?'disabled':'')+'>'+e(label)+'</button>';
const check=(action,id,label,checked,disabled=false)=>'<label class="plumbing-choice" style="min-height:44px"><input type="checkbox" data-execution-action="'+e(action)+'" data-execution-id="'+e(id)+'"'+(checked?' checked':'')+(disabled?' disabled':'')+'> '+e(label)+'</label>';
const asC1=run=>({...run,template:C1E_TEMPLATE});
const label={prep:'Подготовка',sewer:'Канализация',water:'Вода',heating:'Отопление',other:'Прочие работы',evidence:'Контроль до скрытия',rough:'Черновая сдача',finish:'Установка приборов',final:'Окончательная сдача'};
function agreementHtml(a){
 const v=a.decision?.value??{},sp=a.kind==='SCOPE',sop=!a.decision||v.mode==='SOP';
 const input=(k,title)=>'<label>'+title+'<input name="'+k+'" type="number" min="0" max="10000" step="0.1" value="'+e(v[k]??'')+'"></label>';
 return '<details data-execution-open="agreement:'+e(a.id)+'"><summary>'+e(a.title)+' · '+(a.decision?'Согласовано':'Не согласовано')+'</summary><form data-execution-agreement="'+e(a.id)+'">'+
 (sp?'<label>Согласованная трасса / объём работ<textarea name="note" maxlength="240">'+e(v.note??'')+'</textarea></label>':
 '<label class="plumbing-choice"><input type="checkbox" name="sop"'+(sop?' checked':'')+'> Оставить по SOP (TEST)</label><div data-custom-dimensions'+(sop?' hidden':'')+'>'+
 '<label>Отсчёт от стены<select name="side"><option value="">Выбери сторону</option><option value="left"'+(v.side==='left'?' selected':'')+'>Слева</option><option value="right"'+(v.side==='right'?' selected':'')+'>Справа</option></select></label>'+
 '<p class="muted small">Слева/справа, глядя на стену монтажа. Высоты от чистового пола.</p>'+input('offsetCm','Расстояние от стены, см')+
 (a.requiredFields.water?input('waterHeightCm','Высота воды, см'):'')+(a.requiredFields.sewer?input('sewerHeightCm','Высота канализации, см'):'')+'</div>')+
 '<button type="submit" class="primary">Согласовать</button></form></details>';
}
function fieldHtml(f,key){
 if(key==='scope')return '<label>Участок<input name="section" value="'+e(f.conditions.scope.scope?.section??'')+'"></label><label>Длительность<input name="duration"></label><label>Масштаб<select name="scale"><option value="SMALL">Малый</option><option value="MEDIUM">Средний</option><option value="LARGE">Большой</option></select></label><label class="plumbing-choice"><input type="checkbox" name="enough"> Достаточный фронт</label><label>Полные дни (средний масштаб)<input type="number" name="days" min="0"></label><label class="plumbing-choice"><input type="checkbox" name="week"> Полная рабочая неделя (большой)</label>';
 if(key==='evidence')return '<label>Ссылка на тестовое подтверждение<input name="evidence"></label><label class="plumbing-choice"><input type="checkbox" name="written"> Письменное подтверждение</label><label class="plumbing-choice"><input type="checkbox" name="current"> Актуальный участок</label>';
 if(key==='schedule')return '<label>Дата старта<input name="startDate" type="date"></label>';
 return '';
}
function frontHtml(run,f){
 const status=frontStatus(asC1(run),f.id);
 return '<details data-execution-open="front:'+e(f.id)+'"><summary>'+(f.phase==='rough'?'Готовность · черновые':'Готовность · чистовые')+' · '+(status.state==='READY'?'Готов':status.blockers.length+' не подтверждено')+'</summary>'+
 Object.entries(f.conditions).map(([key,c])=>'<div class="record" data-front-fields="'+e(f.id+'|'+key)+'">'+fieldHtml(f,key)+
 check('front',f.id+'|'+key,C1E_CONDITIONS[key],c.state==='READY')+'</div>').join('')+'</details>';
}
function taskHtml(run,t){
 const base=taskState(asC1(run),t.id),s=run.omitted.length&&['roughHandover','finalHandover'].includes(t.code)&&!['DONE','CANCELLED'].includes(base.state)?{state:'BLOCKED',blockers:[...base.blockers,'Есть работы без подтверждённого назначения']}:base,done=t.status==='DONE',ready=['READY','RECHECK_READY'].includes(s.state);
 return '<article class="record" data-execution-task="'+e(t.id)+'" data-execution-status="'+e(s.state)+'">'+
 check('complete',t.id,t.title+(t.quantity?' · '+t.quantity+' '+t.unit:''),done,!ready)+
 '<details data-execution-open="task:'+e(t.id)+'"><summary>Начать / карточка работы</summary><p>'+e(t.title)+'</p>'+
 (s.blockers.length?'<p class="error">'+e(s.blockers[0])+'</p>':'<p>'+ (done?'Выполнено':'Готово к выполнению')+'</p>')+
 (t.code==='evidence'?'<label>Тестовое доказательство до скрытия<input name="taskEvidence"></label>':'')+
 (t.fact?'<p class="muted small">'+e(t.fact.actor+' · '+t.fact.at)+'</p>':'')+'</details></article>';
}
export function renderEstimateChecklist(result){
 if(!result)return button('generate','','Создать чек-лист из согласованной сметы');
 const run=result.run,works=run.tasks.filter(t=>t.kind==='WORK'),count=works.filter(t=>t.status==='DONE').length;
 return '<p>Работы: '+count+' / '+works.length+' · ревизия '+result.revision+'</p><label>Примечание подтверждения (TEST)<input data-execution-reason maxlength="300" value="Проверено в TEST"></label>'+
 run.areas.map(a=>'<details class="card" data-execution-open="area:'+e(a.id)+'" open><summary><strong>'+e(a.name)+'</strong></summary>'+
 '<details data-execution-open="agreements:'+e(a.id)+'"><summary>Согласование · '+a.approvalIds.filter(id=>run.approvals[id].decision).length+'/'+a.approvalIds.length+'</summary>'+a.approvalIds.map(id=>agreementHtml(run.approvals[id])).join('')+'</details>'+
 Object.values(run.fronts).filter(f=>f.pointId===a.id).map(f=>frontHtml(run,f)).join('')+
 run.stages.map(stage=>{const tasks=run.tasks.filter(t=>t.pointId===a.id&&t.stage===stage.id);return tasks.length?'<h4>'+e(label[stage.id]||stage.title)+'</h4>'+tasks.map(t=>taskHtml(run,t)).join(''):'';}).join('')+
 '<details data-execution-open="materials:'+e(a.id)+'"><summary>Материалы</summary>'+a.materials.map(m=>'<div class="record">'+e(m.name)+' · '+e(m.quantity)+' '+e(m.unit)+'</div>').join('')+'</details></details>').join('')+
 (run.omitted.length?'<p class="error">Есть нераспределённые работы: '+run.omitted.length+'. Сдача заблокирована.</p>':'')+
 '<p class="muted small">Отметки сохраняются только в изолированном TEST. WorkLog, финансы и статус заказа не меняются.</p>';
}
export function mountEstimateChecklist(root,api){
 const orderId=root.dataset.c1EstimateOrder,base='/api/checklist-c1/estimate-orders/'+orderId;
 let result=null,busy=false,error='',pending=null;
 const draw=()=>{
  if(!root.isConnected)return;
  const opened=new Set([...root.querySelectorAll('details[data-execution-open][open]')].map(x=>x.dataset.executionOpen));
  const had=root.querySelector('details[data-execution-open]')!==null;
  root.innerHTML='<section class="card" data-execution-panel><h2>Чек-лист работ (TEST)</h2>'+
   (error?'<p role="alert" class="error">'+e(error)+'</p>':'')+(busy?'<p role="status">Сохраняю…</p>':'')+renderEstimateChecklist(result)+'</section>';
  if(had)root.querySelectorAll('details[data-execution-open]').forEach(x=>x.open=opened.has(x.dataset.executionOpen));
  if(busy)root.querySelectorAll('button,input,select,textarea').forEach(x=>x.disabled=true);
 };
 const reason=()=>root.querySelector('[data-execution-reason]')?.value.trim()||'Подтверждено владельцем в TEST';
 const run=async(path,payload)=>{
  if(busy)return;busy=true;error='';
  const signature=JSON.stringify({path,payload});const key=pending?.signature===signature?pending.key:crypto.randomUUID();pending={signature,key};draw();
  try{const out=await api(base+path,{key,...payload});result=out.result;pending=null;}
  catch(err){error=String(err.message||err);try{const out=await api(base);if(out.result)result=out.result;}catch{}}
  finally{busy=false;draw();}
 };
 const command=event=>run('/command',{runId:result.runId,event:{...event,reason:reason(),expectedRevision:result.revision}});
 const field=(container,name)=>container.querySelector('[name="'+name+'"]');
 root.addEventListener('submit',ev=>{
  const form=ev.target.closest('[data-execution-agreement]');if(!form)return;ev.preventDefault();if(busy||!result)return;
  const v=Object.fromEntries(new FormData(form)),a=result.run.approvals[form.dataset.executionAgreement];
  const agreement=a.kind==='SCOPE'?{mode:'SCOPE',note:v.note}:v.sop?{mode:'SOP'}:{mode:'CUSTOM',side:v.side,
    ...Object.fromEntries(['offsetCm','waterHeightCm','sewerHeightCm'].filter(k=>v[k]!==undefined&&v[k]!=='').map(k=>[k,Number(v[k])]))};
  void command({type:'revisePoint',pointId:a.id,agreement});
 });
 root.addEventListener('change',ev=>{
  const x=ev.target;if(x.name==='sop'){x.closest('form').querySelector('[data-custom-dimensions]').hidden=x.checked;return;}
  if(!x.dataset.executionAction||busy||!result)return;
  if(x.dataset.executionAction==='complete'){
   const task=result.run.tasks.find(t=>t.id===x.dataset.executionId),proof=x.closest('article').querySelector('[name=taskEvidence]')?.value.trim();
   void command({type:'complete',taskId:task.id,...(proof?{evidenceRef:'synthetic:'+proof}:{})});
  }else if(x.dataset.executionAction==='front'){
   const [frontId,condition]=x.dataset.executionId.split('|'),container=x.closest('[data-front-fields]');
   let extra={};if(x.checked&&condition==='scope')extra={scope:{scale:field(container,'scale').value,section:field(container,'section').value,expectedDuration:field(container,'duration').value,sufficient:field(container,'enough').checked,fullDays:Number(field(container,'days').value||0),workWeek:field(container,'week').checked}};
   if(x.checked&&condition==='evidence')extra={evidenceRef:'synthetic:'+field(container,'evidence').value,written:field(container,'written').checked,currentArea:field(container,'current').checked};
   if(x.checked&&condition==='schedule')extra={startDate:field(container,'startDate').value};
   void command({type:'front',frontId,condition,state:x.checked?'READY':'UNKNOWN',...extra});
  }
 });
 root.addEventListener('click',ev=>{if(ev.target.closest('[data-execution-action="generate"]'))void run('/generate',{});});
 busy=true;draw();void api(base).then(r=>{result=r.result;}).catch(err=>{error=err.message;}).finally(()=>{busy=false;draw();});
}
