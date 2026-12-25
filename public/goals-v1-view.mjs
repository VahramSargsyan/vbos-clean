const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const years=[2026,2027,2028,2029,2030,2031];
const icons=['↗','★','◇','⚙','▤','◎'];
const currentYear=()=>Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Yerevan'}).format(new Date()));
export const progress=g=>({done:g.steps.filter(s=>s.done).length,total:g.steps.length,percent:g.steps.length?Math.round(100*g.steps.filter(s=>s.done).length/g.steps.length):null});
const date=d=>d?d.split('-').reverse().join('.'):'Не задан';
export function mount(root,api){
 let state=null,busy=false,notice='',form=null,importPackage=null;
 const openYears=new Set([Math.min(2031,Math.max(2026,currentYear()))]),opened=new Set();
 const field=(name,label,value='',max=140)=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" maxlength="'+max+'" required></label>';
 function draw(){
  if(!root.isConnected)return;
  const groups=years.map((y,i)=>{
   const gs=state.goals.filter(g=>g.year===y);
   const complete=gs.filter(g=>progress(g).percent===100).length;
   return '<details class="goals-year" data-year="'+y+'" '+(openYears.has(y)?'open':'')+'><summary><span><b>'+y+'</b></span><small>'+complete+' / '+gs.length+' целей</small></summary><div class="goals-grid">'+gs.map(g=>{
    const p=progress(g),expanded=opened.has(g.id);
    const status=p.percent===100?'Достигнуто':p.done?'В работе':'В плане';
    return '<article class="goals-card"><button type="button" class="goals-card-open" data-open-goal="'+g.id+'" aria-expanded="'+expanded+'"><span class="goals-cover tone-'+i+'"><span class="goals-symbol" aria-hidden="true">'+icons[i]+'</span><span class="goals-status">'+status+'</span></span><span class="goals-card-body"><strong>'+esc(g.title)+'</strong><span class="goals-desc">'+esc(g.description)+'</span><span class="goals-progress-label"><span>Этапы</span><b>'+(p.percent===null?'—':p.percent+'%')+'</b></span><progress max="100" value="'+(p.percent??0)+'" aria-label="Выполнено этапов"></progress><span class="goals-meta"><span>☑ '+p.done+' из '+p.total+'</span><span>Срок: '+date(g.deadline)+'</span></span></span></button>'+
    (expanded?'<section class="goals-detail"><h3>Этапы</h3>'+ (g.steps.length?g.steps.map(s=>'<label class="goals-check"><input type="checkbox" data-step="'+s.id+'" data-goal="'+g.id+'" '+(s.done?'checked':'')+(busy?' disabled':'')+'><span>'+esc(s.title)+(s.completedOn?'<small>Выполнено '+date(s.completedOn)+'</small>':'')+'</span></label>').join(''):'<p class="muted">Добавь этапы для оценки прогресса.</p>')+
    '<form data-step-add="'+g.id+'"><label>Новый этап<input name="title" required maxlength="220"></label><button '+(busy?'disabled':'')+'>Добавить этап</button></form><button type="button" data-edit="'+g.id+'">Изменить цель</button></section>':'')+'</article>';
   }).join('')+'</div><button type="button" data-add="'+y+'">+ Цель на '+y+' год</button></details>';
  }).join('');
  const g=form?.id?state.goals.find(x=>x.id===form.id):null;
  root.innerHTML='<h1>Цели до 2031 года</h1><p class="muted">Дорожная карта бизнеса. Прогресс отражает только отмеченные этапы.</p>'+
   '<p class="goals-notice" role="status">'+esc(notice)+'</p>'+
   (form?'<section class="card"><h2>'+(g?'Изменить цель':'Новая цель')+' · '+form.year+'</h2><form data-goal-form>'+field('title','Название',g?.title)+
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
  try{state=await api('/api/business-goals',{...body,revision:state.revision});notice='Сохранено.';form=null;importPackage=null;}
  catch(e){notice=e.message;form=oldForm;if(e.status===409)try{state=await api('/api/business-goals');}catch{}}
  finally{busy=false;draw();}
 }
 root.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||busy||!state)return;
  capture();
  if(b.hasAttribute('data-open-goal')){const id=b.dataset.openGoal;opened.has(id)?opened.delete(id):opened.add(id);draw();}
  else if(b.hasAttribute('data-add')){form={year:Number(b.dataset.add)};draw();root.querySelector('[data-goal-form] input')?.focus();}
  else if(b.hasAttribute('data-edit')){const g=state.goals.find(x=>x.id===b.dataset.edit);form={year:g.year,id:g.id};draw();root.querySelector('[data-goal-form] input')?.focus();}
  else if(b.hasAttribute('data-cancel')){form=null;draw();}
  else if(b.hasAttribute('data-preview')){
   try{const p=JSON.parse(root.querySelector('[data-import-text]').value);if(p?.format!=='vbos.business-goals.v1'||!Array.isArray(p.goals)||p.goals.length<1||p.goals.length>60||p.goals.some(g=>!years.includes(g?.year)||typeof g.title!=='string'||!g.title.trim()||!Array.isArray(g.steps)))throw Error();importPackage=p;notice='Проверь содержимое.';}
   catch{importPackage=null;notice='Неверный пакет JSON.';}draw();
  }else if(b.hasAttribute('data-import-confirm')&&importPackage)void save({action:'import',package:importPackage});
 });
 root.addEventListener('change',async e=>{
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
