import {randomUUID} from 'node:crypto';
const KEY='business_goals_v1';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status,goalsError:true});};
const check=(x,max,required=true)=>{
 if(typeof x!=='string'||x.length>max||required&&!x.trim())fail(400,'Проверь текст цели или этапа.');
 return x.trim();
};
const year=x=>{if(!Number.isInteger(x)||x<2026||x>2031)fail(400,'Год вне горизонта 2026–2031.');return x;};
const due=(x,y)=>{if(x==='')return '';if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||Number(x.slice(0,4))!==y||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x)fail(400,'Укажи корректный срок в выбранном году.');return x;};
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Yerevan',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function goal(input){
 if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'Неверная карточка.');
 const y=year(input.year);
 const fields={year:y,title:check(input.title,140),description:check(input.description??'',600,false),deadline:due(input.deadline??'',y)};
 return fields;
}
function initialGoal(input){
 const fields=goal(input);
 if(!Array.isArray(input.steps)||input.steps.length>30)fail(400,'Не более 30 этапов на цель.');
 const steps=input.steps.map(t=>({id:randomUUID(),title:check(t,220),done:false,completedOn:null}));
 if(new Set(steps.map(s=>s.title.toLowerCase())).size!==steps.length)fail(400,'Повторяющиеся этапы.');
 return {id:randomUUID(),...fields,steps};
}
function initialLotus(pkg,g){
 if(pkg?.format!=='vbos.business-goal-lotus.v1'||pkg.year!==g.year||pkg.goal!==g.title||!Array.isArray(pkg.groups)||pkg.groups.length!==8)fail(400,'Пакет лотоса не соответствует выбранной цели или содержит не восемь направлений.');
 const groups=pkg.groups.map(x=>{
  if(!x||typeof x!=='object'||!Array.isArray(x.tasks)||x.tasks.length!==8)fail(400,'В каждом лепестке должно быть восемь подзадач.');
  const title=check(x.title,80),tasks=x.tasks.map(t=>({id:randomUUID(),title:check(t,220),done:false,completedOn:null}));
  if(new Set(tasks.map(t=>t.title.toLowerCase())).size!==8)fail(400,'Подзадачи в лепестке повторяются.');
  return {id:randomUUID(),title,tasks};
 });
 if(new Set(groups.map(x=>x.title.toLowerCase())).size!==8)fail(400,'Названия лепестков повторяются.');
 return {groups};
}
export function applyGoalAction(state,body,today=day()){
 if(!body||!Number.isInteger(body.revision)||body.revision!==state.revision)fail(409,'План изменился. Обнови экран перед повтором.');
 let goals=structuredClone(state.goals);
 if(body.action==='import'){
  if(goals.length)fail(409,'Импорт возможен только в пустой план. Существующие цели не заменяются.');
  if(body.package?.format!=='vbos.business-goals.v1'||!Array.isArray(body.package.goals)||!body.package.goals.length||body.package.goals.length>60)fail(400,'Неверный формат пакета целей.');
  goals=body.package.goals.map(initialGoal);
  if(new Set(goals.map(g=>g.year+'|'+g.title.toLowerCase())).size!==goals.length)fail(400,'Повторяющиеся цели.');
 }else if(body.action==='lotus-review-batch'){
  const pkg=body.package;
  if(pkg?.format!=='vbos.business-goal-lotus.review.v1'||!Array.isArray(pkg.entries)||!pkg.entries.length||pkg.entries.length>128)fail(400,'Неверный пакет изменений лотоса.');
  const seen=new Set();
  for(const x of pkg.entries){
   const g=goals.find(g=>g.year===x?.year&&g.title===x.goal),group=g?.lotus?.groups.find(gr=>gr.title===x.group),t=group?.tasks.find(t=>t.title===x.task);
   if(!t||seen.has(t.id))fail(400,'Задача пакета отсутствует или повторяется.');
   seen.add(t.id);
   if(x.rename!==undefined){
    if(x.titles!==undefined)fail(400,'Укажи одно изменение на задачу.');
    const title=check(x.rename,220);
    if(group.tasks.some(other=>other.id!==t.id&&other.title.toLowerCase()===title.toLowerCase()))fail(409,'Такое название уже существует.');
    if(t.title===title)fail(409,'Название уже установлено.');
    t.title=title;
   }else{
    if(t.done||t.children?.length)fail(409,'Выполненная задача или существующие подзадачи не изменяются.');
    if(!Array.isArray(x.titles)||!x.titles.length||x.titles.length>8)fail(400,'Неверное число вложенных подзадач.');
    const titles=x.titles.map(title=>check(title,220));
    if(new Set(titles.map(title=>title.toLowerCase())).size!==titles.length)fail(400,'Вложенные подзадачи повторяются.');
    t.children=titles.map(title=>({id:randomUUID(),title,done:false,completedOn:null}));
   }
  }
 }else if(body.action==='lotus-child-batch'){
  const pkg=body.package;
  if(pkg?.format!=='vbos.business-goal-lotus.children.v1'||!Array.isArray(pkg.entries)||pkg.entries.length<1||pkg.entries.length>128)fail(400,'Неверный пакет вложенных подзадач.');
  const seen=new Set();let added=0;
  for(const item of pkg.entries){
   const g=goals.find(x=>x.year===item?.year&&x.title===item.goal),group=g?.lotus?.groups.find(x=>x.title===item.group),task=group?.tasks.find(x=>x.title===item.task);
   if(!task||seen.has(task.id))fail(400,'Задача пакета отсутствует или повторяется.');
   seen.add(task.id);
   if(!Array.isArray(item.titles)||item.titles.length<1||item.titles.length>8)fail(400,'Неверное число вложенных подзадач.');
   const titles=item.titles.map(x=>check(x,220));
   if(new Set(titles.map(x=>x.toLowerCase())).size!==titles.length)fail(400,'Вложенные подзадачи повторяются.');
   if(!task.done&&!task.children?.length){task.children=titles.map(title=>({id:randomUUID(),title,done:false,completedOn:null}));added++;}
  }
  if(!added)fail(409,'Все задачи пакета уже выполнены или имеют вложенные подзадачи. Изменений нет.');
 }else if(body.action==='lotus-batch'){
  const pkg=body.package;
  if(pkg?.format!=='vbos.business-goal-lotus.batch.v1'||!Array.isArray(pkg.lotuses)||pkg.lotuses.length<1||pkg.lotuses.length>6)fail(400,'Неверный пакет лотосов.');
  const seen=new Set();let added=0;
  for(const item of pkg.lotuses){
   const g=goals.find(g=>g.year===item?.year&&g.title===item.goal);
   if(!g||seen.has(g.id))fail(400,'Цель пакета отсутствует или повторяется.');
   seen.add(g.id);
   const lotus=initialLotus({...item,format:'vbos.business-goal-lotus.v1'},g);
   if(!g.lotus){g.lotus=lotus;added++;}
  }
  if(!added)fail(409,'Все лотосы пакета уже существуют. Изменений нет.');
 }else if(body.action==='add'){
  if(goals.length>=60)fail(400,'Достигнут предел 60 целей.');
  const g=initialGoal({...body.goal,steps:body.goal?.steps??[]});
  if(goals.some(x=>x.year===g.year&&x.title.toLowerCase()===g.title.toLowerCase()))fail(409,'Такая цель уже есть.');
  goals.push(g);
 }else{
  const g=goals.find(x=>x.id===body.goalId);
  if(!g)fail(404,'Цель не найдена.');
  if(body.action==='edit'){
   const patch=goal({...body.goal,year:g.year});
   if(goals.some(x=>x.id!==g.id&&x.year===g.year&&x.title.toLowerCase()===patch.title.toLowerCase()))fail(409,'Такая цель уже есть.');
   Object.assign(g,patch);
  }else if(body.action==='lotus-add'){
   if(g.lotus)fail(409,'Лотос уже существует. Его данные не заменяются.');
   g.lotus=initialLotus(body.package,g);
  }else if(body.action==='lotus-mark'){
   const t=g.lotus?.groups.find(x=>x.id===body.groupId)?.tasks.find(x=>x.id===body.taskId);
   if(!t||typeof body.done!=='boolean')fail(400,'Неверная подзадача лотоса.');
   if(t.children?.length)fail(409,'Отмечай подзадачи внутри лепестка.');
   if(t.done!==body.done){t.done=body.done;t.completedOn=body.done?today:null;}
  }else if(body.action==='lotus-child-add'||body.action==='lotus-child-mark'){
   const t=g.lotus?.groups.find(x=>x.id===body.groupId)?.tasks.find(x=>x.id===body.taskId);
   if(!t)fail(400,'Неверная подзадача лотоса.');
   if(body.action==='lotus-child-add'){
    if(t.done)fail(409,'Сначала сними отметку выполненной задачи.');
    const existing=t.children??[];
    if(!Array.isArray(body.titles)||body.titles.length<1||existing.length+body.titles.length>8)fail(400,'Разрешено от одной до восьми вложенных подзадач.');
    const titles=body.titles.map(x=>check(x,220));
    const all=[...existing.map(x=>x.title),...titles].map(x=>x.toLowerCase());
    if(new Set(all).size!==all.length)fail(400,'Вложенные подзадачи повторяются.');
    t.children=[...existing,...titles.map(title=>({id:randomUUID(),title,done:false,completedOn:null}))];
   }else{
    const c=t.children?.find(x=>x.id===body.childId);
    if(!c||typeof body.done!=='boolean')fail(400,'Неверная вложенная подзадача.');
    if(c.done!==body.done){c.done=body.done;c.completedOn=body.done?today:null;}
    const done=t.children.every(x=>x.done);
    if(t.done!==done){t.done=done;t.completedOn=done?today:null;}
   }
  }else if(body.action==='step-add'){
   if(g.steps.length>=30)fail(400,'Достигнут предел 30 этапов.');
   const title=check(body.title,220);
   if(g.steps.some(s=>s.title.toLowerCase()===title.toLowerCase()))fail(409,'Такой этап уже есть.');
   g.steps.push({id:randomUUID(),title,done:false,completedOn:null});
  }else if(body.action==='step-mark'){
   const s=g.steps.find(s=>s.id===body.stepId);
   if(!s||typeof body.done!=='boolean')fail(400,'Неверный этап.');
   if(s.done!==body.done){s.done=body.done;s.completedOn=body.done?today:null;}
  }else fail(400,'Неизвестное действие.');
 }
 return {revision:state.revision+1,goals};
}
export async function readGoals(db){
 const q=await db.query('SELECT setting_value FROM public.mvp_settings WHERE setting_key=$1',[KEY]);
 if(!q.rowCount)return {revision:0,goals:[]};
 let s;try{s=JSON.parse(q.rows[0].setting_value);}catch{fail(503,'План недоступен. Записи не изменены.');}
 if(!Number.isInteger(s?.revision)||s.revision<1||!Array.isArray(s.goals))fail(503,'План недоступен. Записи не изменены.');
 return s;
}
export async function writeGoals(pool,body){
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query('SELECT pg_advisory_xact_lock(151106,203101)');
  const result=applyGoalAction(await readGoals(c),body);
  await c.query('INSERT INTO public.mvp_settings(setting_key,setting_value) VALUES($1,$2) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,changed_at=now()',[KEY,JSON.stringify(result)]);
  await c.query('COMMIT');return result;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
 finally{c.release();}
}
