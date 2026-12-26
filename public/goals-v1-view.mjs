const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const years=[2026,2027,2028,2029,2030,2031];
const icons=['↗','★','◇','⚙','▤','◎'];
const currentYear=()=>Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Yerevan'}).format(new Date()));
const stats=steps=>({done:steps.filter(s=>s.done).length,total:steps.length,percent:steps.length?Math.round(100*steps.filter(s=>s.done).length/steps.length):null});
export const progress=g=>stats(g.lotus?g.lotus.groups.flatMap(x=>x.tasks):g.steps);
const slots=[0,1,2,3,-1,4,5,6,7];
const lotusIcons=['★','◎','▤','☑','▧','◇','▣','▥'];
const validLotus=(p,g)=>p?.format==='vbos.business-goal-lotus.v1'&&p.year===g.year&&p.goal===g.title&&Array.isArray(p.groups)&&p.groups.length===8&&p.groups.every(x=>typeof x?.title==='string'&&x.title.trim()&&Array.isArray(x.tasks)&&x.tasks.length===8&&x.tasks.every(t=>typeof t==='string'&&t.trim()));
const date=d=>d?d.split('-').reverse().join('.'):'Не задан';
export function mount(root,api){
 let state=null,busy=false,notice='',form=null,importPackage=null,batchOpen=false,batchPackage=null;
 const lots=new Map(), lotusDraft=new Map(), importOpen=new Set(), listMode=new Set();
 const openYears=new Set([Math.min(2031,Math.max(2026,currentYear()))]),opened=new Set();
 const field=(name,label,value='',max=140)=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" maxlength="'+max+'" required></label>';
 function lotusView(g){
  if(!g.lotus){
   const draft=lotusDraft.get(g.id);
   return '<section class="goals-lotus-setup"><button type="button" data-lotus-toggle="'+g.id+'" aria-expanded="'+importOpen.has(g.id)+'">'+(importOpen.has(g.id)?'Скрыть импорт лотоса':'+ Добавить лотос 3×3')+'</button>'+
    (importOpen.has(g.id)?'<p class="muted">Импорт добавляет 8 направлений по 8 подзадач. Исходные этапы сохраняются отдельно.</p><input type="file" accept=".json,.txt,application/json,text/plain" data-lotus-file="'+g.id+'" aria-label="Файл лотоса"><label>JSON<textarea data-lotus-text="'+g.id+'" maxlength="120000"></textarea></label><button type="button" data-lotus-preview="'+g.id+'">Проверить лотос</button>'+
    (draft?'<p>8 направлений · 64 подзадачи:</p><ul>'+draft.groups.map(x=>'<li>'+esc(x.title)+'</li>').join('')+'</ul><button type="button" class="primary" data-lotus-confirm="'+g.id+'">Добавить к цели</button>':''):'')+'</section>';
  }
  const groups=g.lotus.groups,sel=lots.get(g.id)??0,active=groups[sel],p=stats(active.tasks),isList=listMode.has(g.id);
  const grid=slots.map(i=>{
   if(i===-1)return '<div class="lotus-core"><strong>'+esc(g.title)+'</strong><small>'+g.year+'</small></div>';
   const x=groups[i],q=stats(x.tasks);
   return '<button type="button" class="lotus-petal'+(q.done===8?' lotus-done':'')+'" data-lotus-select="'+i+'" data-lotus-goal="'+g.id+'" aria-pressed="'+(sel===i)+'"><span aria-hidden="true">'+lotusIcons[i]+'</span><strong>'+esc(x.title)+'</strong><small>'+q.done+' / 8</small></button>';
  }).join('');
  const task=t=>'<label class="lotus-task'+(t.done?' lotus-done':'')+'"><input type="checkbox" data-lotus-task="'+t.id+'" data-lotus-goal="'+g.id+'" data-lotus-group="'+active.id+'" '+(t.done?'checked':'')+(busy?' disabled':'')+'><span>'+esc(t.title)+'</span></label>';
  return '<section class="goals-lotus"><div class="lotus-head"><h3>Карта цели</h3><small>8 направлений</small></div><div class="lotus-layout"><div class="lotus-grid">'+grid+'</div><div class="lotus-detail"><div class="lotus-head"><h3>'+esc(active.title)+'</h3><b>'+p.percent+'%</b></div><progress max="100" value="'+p.percent+'" aria-label="Прогресс лепестка"></progress><small>'+p.done+' из 8 выполнено</small><div class="lotus-seg"><button type="button" data-lotus-mode="grid" data-lotus-goal="'+g.id+'" aria-pressed="'+!isList+'">Лотос 3×3</button><button type="button" data-lotus-mode="list" data-lotus-goal="'+g.id+'" aria-pressed="'+isList+'">Список</button></div><div class="'+(isList?'lotus-list':'lotus-grid lotus-subgrid')+'">'+(isList?active.tasks.map(task).join(''):slots.map(i=>i===-1?'<div class="lotus-core lotus-subcore"><strong>'+esc(active.title)+'</strong><small>8 подзадач</small></div>':task(active.tasks[i])).join(''))+'</div></div></div></section>';
 }
 function previewBatch(text){
  capture();
  try{const p=JSON.parse(text);
   if(p?.format!=='vbos.business-goal-lotus.batch.v1'||!Array.isArray(p.lotuses)||p.lotuses.length<1||p.lotuses.length>6||new Set(p.lotuses.map(x=>x?.year+'|'+x?.goal)).size!==p.lotuses.length||p.lotuses.some(x=>{const g=state.goals.find(y=>y.year===x?.year&&y.title===x?.goal);return !g||!validLotus({...x,format:'vbos.business-goal-lotus.v1'},g)}))throw Error();
   batchPackage=p;notice='Проверь годы перед сохранением.';
  }catch{batchPackage=null;notice='Неверный пакет или в плане отсутствует указанная цель.';}draw();
 }
 function batchView(){
  if(!state.goals.length)return '';
  return '<section class="card goals-batch"><button type="button" data-batch-toggle aria-expanded="'+batchOpen+'">'+(batchOpen?'Скрыть импорт плана':'Импорт плана 2026–2031')+'</button>'+
   (batchOpen?'<p class="muted">Один пакет добавит лотосы к существующим целям. Отмеченные задачи и прежние этапы не меняются.</p><input type="file" accept=".json,.txt,application/json,text/plain" data-batch-file aria-label="Файл всех лотосов"><details><summary>Вставить JSON вручную</summary><label>JSON<textarea data-batch-text maxlength="120000"></textarea></label><button type="button" data-batch-preview>Проверить пакет</button></details>'+
    (batchPackage?'<ul>'+batchPackage.lotuses.map(p=>{const g=state.goals.find(g=>g.year===p.year&&g.title===p.goal);return '<li>'+esc(p.year)+' · '+esc(p.goal)+' — '+(g?.lotus?'уже есть, сохранится':'добавится 64 подзадачи')+'</li>'}).join('')+'</ul><button type="button" class="primary" data-batch-confirm '+(batchPackage.lotuses.every(p=>state.goals.find(g=>g.year===p.year&&g.title===p.goal)?.lotus)?'disabled':'')+'>Добавить недостающие лотосы</button>':''):'')+'</section>';
 }
 function draw(){
  if(!root.isConnected)return;
  const groups=years.map((y,i)=>{
   const gs=state.goals.filter(g=>g.year===y);
   const complete=gs.filter(g=>progress(g).percent===100).length;
   return '<details class="goals-year" data-year="'+y+'" '+(openYears.has(y)?'open':'')+'><summary><span><b>'+y+'</b></span><small>'+complete+' / '+gs.length+' целей</small></summary><div class="goals-grid">'+gs.map(g=>{
    const p=progress(g),expanded=opened.has(g.id);
    const status=p.percent===100?'Достигнуто':p.done?'В работе':'В плане';
    return '<article class="goals-card"><button type="button" class="goals-card-open" data-open-goal="'+g.id+'" aria-expanded="'+expanded+'"><span class="goals-cover tone-'+i+'"><span class="goals-symbol" aria-hidden="true">'+icons[i]+'</span><span class="goals-status">'+status+'</span></span><span class="goals-card-body"><strong>'+esc(g.title)+'</strong><span class="goals-desc">'+esc(g.description)+'</span><span class="goals-progress-label"><span>'+(g.lotus?'Подзадачи лотоса':'Этапы')+'</span><b>'+(p.percent===null?'—':p.percent+'%')+'</b></span><progress max="100" value="'+(p.percent??0)+'" aria-label="Выполнено этапов"></progress><span class="goals-meta"><span>☑ '+p.done+' из '+p.total+'</span><span>Срок: '+date(g.deadline)+'</span></span></span></button>'+
    (expanded?'<section class="goals-detail">'+lotusView(g)+(g.lotus?'<details class="goals-original"><summary>Исходные этапы · отдельно от лотоса</summary>':'<h3>Этапы</h3>')+ (g.steps.length?g.steps.map(s=>'<label class="goals-check"><input type="checkbox" data-step="'+s.id+'" data-goal="'+g.id+'" '+(s.done?'checked':'')+(busy?' disabled':'')+'><span>'+esc(s.title)+(s.completedOn?'<small>Выполнено '+date(s.completedOn)+'</small>':'')+'</span></label>').join(''):'<p class="muted">Добавь этапы для оценки прогресса.</p>')+
    '<form data-step-add="'+g.id+'"><label>Новый этап<input name="title" required maxlength="220"></label><button '+(busy?'disabled':'')+'>Добавить этап</button></form>'+(g.lotus?'</details>':'')+'<button type="button" data-edit="'+g.id+'">Изменить цель</button></section>':'')+'</article>';
   }).join('')+'</div><button type="button" data-add="'+y+'">+ Цель на '+y+' год</button></details>';
  }).join('');
  const g=form?.id?state.goals.find(x=>x.id===form.id):null;
  root.innerHTML='<h1>Цели до 2031 года</h1><p class="muted">Дорожная карта бизнеса. Прогресс отражает отмеченные этапы или подзадачи лотоса.</p>'+
   '<p class="goals-notice" role="status">'+esc(notice)+'</p>'+
   batchView()+(form?'<section class="card"><h2>'+(g?'Изменить цель':'Новая цель')+' · '+form.year+'</h2><form data-goal-form>'+field('title','Название',g?.title)+
    '<label>Описание<textarea name="description" maxlength="600">'+esc(g?.description)+'</textarea></label><label>Срок (необязательно)<input type="date" name="deadline" min="'+form.year+'-01-01" max="'+form.year+'-12-31" value="'+esc(g?.deadline)+'"></label>'+
    '<div class="actions"><button class="primary" '+(busy?'disabled':'')+'>Сохранить</button><button type="button" data-cancel>Отмена</button></div></form></section>':'')+
   (!state.goals.length?'<section class="card"><h2>Загрузить существующий план</h2><p class="muted">Выбери JSON или вставь его текст. Импорт не заменяет существующие цели.</p><input type="file" accept=".json,.txt,application/json,text/plain" data-import-file aria-label="Файл целей"><label>JSON<textarea data-import-text maxlength="120000" placeholder="Вставь пакет целей"></textarea></label><button type="button" data-preview>Проверить пакет</button>'+
    (importPackage?'<p>'+importPackage.goals.length+' целей. Проверь названия перед сохранением.</p><ul>'+importPackage.goals.map(g=>'<li>'+esc(g.year)+' · '+esc(g.title)+'</li>').join('')+'</ul><button type="button" class="primary" data-import-confirm '+(busy?'disabled':'')+'>Сохранить план</button>':'')+'</section>':'')+groups;
 }
 const capture=()=>{root.querySelectorAll('[data-year]').forEach(d=>d.open?openYears.add(Number(d.dataset.year)):openYears.delete(Number(d.dataset.year)));};
 async function save(body){
  if(busy||!state)return;
  capture();busy=true;notice='Сохраняю…';
  const oldForm=form;
  // Leave current inputs visible until the result is known.
  root.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=true);
  try{state=await api('/api/business-goals',{...body,revision:state.revision});notice='Сохранено.';form=null;importPackage=null;if(body.action==='lotus-batch'){batchPackage=null;batchOpen=false;}}
  catch(e){notice=e.message;form=oldForm;if(e.status===409)try{state=await api('/api/business-goals');}catch{}}
  finally{busy=false;draw();}
 }
 root.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||busy||!state)return;
  capture();
  if(b.hasAttribute('data-open-goal')){const id=b.dataset.openGoal;opened.has(id)?opened.delete(id):opened.add(id);draw();}
  else if(b.hasAttribute('data-batch-toggle')){batchOpen=!batchOpen;draw();}
  else if(b.hasAttribute('data-batch-preview'))previewBatch(root.querySelector('[data-batch-text]').value);
  else if(b.hasAttribute('data-batch-confirm')&&batchPackage)void save({action:'lotus-batch',package:batchPackage});
  else if(b.hasAttribute('data-lotus-select')){lots.set(b.dataset.lotusGoal,Number(b.dataset.lotusSelect));draw();}
  else if(b.hasAttribute('data-lotus-mode')){const id=b.dataset.lotusGoal;b.dataset.lotusMode==='list'?listMode.add(id):listMode.delete(id);draw();}
  else if(b.hasAttribute('data-lotus-toggle')){const id=b.dataset.lotusToggle;importOpen.has(id)?importOpen.delete(id):importOpen.add(id);draw();}
  else if(b.hasAttribute('data-lotus-preview')){
   const id=b.dataset.lotusPreview,g=state.goals.find(x=>x.id===id);
   try{const p=JSON.parse(root.querySelector('[data-lotus-text="'+id+'"]').value);if(!validLotus(p,g))throw Error();lotusDraft.set(id,p);notice='Проверь направления перед добавлением.';}
   catch{lotusDraft.delete(id);notice='Неверный пакет лотоса или выбрана другая цель.';}
   draw();
  }
  else if(b.hasAttribute('data-lotus-confirm')){const id=b.dataset.lotusConfirm,p=lotusDraft.get(id);if(p)void save({action:'lotus-add',goalId:id,package:p});}
  else if(b.hasAttribute('data-add')){form={year:Number(b.dataset.add)};draw();root.querySelector('[data-goal-form] input')?.focus();}
  else if(b.hasAttribute('data-edit')){const g=state.goals.find(x=>x.id===b.dataset.edit);form={year:g.year,id:g.id};draw();root.querySelector('[data-goal-form] input')?.focus();}
  else if(b.hasAttribute('data-cancel')){form=null;draw();}
  else if(b.hasAttribute('data-preview')){
   try{const p=JSON.parse(root.querySelector('[data-import-text]').value);if(p?.format!=='vbos.business-goals.v1'||!Array.isArray(p.goals)||p.goals.length<1||p.goals.length>60||p.goals.some(g=>!years.includes(g?.year)||typeof g.title!=='string'||!g.title.trim()||!Array.isArray(g.steps)))throw Error();importPackage=p;notice='Проверь содержимое.';}
   catch{importPackage=null;notice='Неверный пакет JSON.';}draw();
  }else if(b.hasAttribute('data-import-confirm')&&importPackage)void save({action:'import',package:importPackage});
 });
 root.addEventListener('change',async e=>{
  if(e.target.matches('[data-lotus-task]'))void save({action:'lotus-mark',goalId:e.target.dataset.lotusGoal,groupId:e.target.dataset.lotusGroup,taskId:e.target.dataset.lotusTask,done:e.target.checked});
  if(e.target.matches('[data-batch-file]')){const file=e.target.files[0];if(!file)return;if(file.size>120000){notice='Файл слишком большой.';draw();return;}const content=await file.text();if(root.isConnected&&batchOpen)previewBatch(content);}
  if(e.target.matches('[data-lotus-file]')){const file=e.target.files[0],id=e.target.dataset.lotusFile;if(!file)return;if(file.size>120000){notice='Файл слишком большой.';draw();return;}const content=await file.text(),target=root.querySelector('[data-lotus-text="'+id+'"]');if(target)target.value=content;}
  if(e.target.matches('[data-step]'))void save({action:'step-mark',goalId:e.target.dataset.goal,stepId:e.target.dataset.step,done:e.target.checked});
  if(e.target.matches('[data-import-file]')){const file=e.target.files[0];if(!file)return;if(file.size>120000){notice='Файл слишком большой.';draw();return;}root.querySelector('[data-import-text]').value=await file.text();}
 });
 root.addEventListener('submit',e=>{
  e.preventDefault();if(busy)return;
  const values=Object.fromEntries(new FormData(e.target));
  if(e.target.matches('[data-goal-form]'))void save({action:form.id?'edit':'add',goalId:form.id,goal:{...values,year:form.year}});
  if(e.target.matches('[data-step-add]'))void save({action:'step-add',goalId:e.target.dataset.stepAdd,title:values.title});
 });
 async function load(){try{state=await api('/api/business-goals');draw();}catch(e){if(root.isConnected)root.textContent='Не удалось открыть цели: '+e.message;}}
 void load();
}
