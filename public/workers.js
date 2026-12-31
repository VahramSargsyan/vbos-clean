'use strict';
/* V9E: roster, attendance and independent WorkerTasks; never infer WorkLog or payroll. */
const workerStatusLabel={active:'Работает',inactive:'Неактивен',archived:'Архив'};

let workerBenchmarkCache={};
async function loadWorkerBenchmarks(workerId){
 if(workerBenchmarkCache[workerId]?.loading)return;
 workerBenchmarkCache[workerId]={loading:true};render();
 try{
  const payload=await api('/api/worker-benchmarks?workerId='+encodeURIComponent(workerId)+'&compare=previous&evaluation=1');
  workerBenchmarkCache[workerId]={loaded:true,payload};
 }catch(e){workerBenchmarkCache[workerId]={error:String(e.message||e)};}
 render();
}
function workerBenchmarkPanel(worker){
 const snapshot=workerBenchmarkCache[worker.id],result=snapshot?.payload;
 let html='<details class="worker-benchmarks"'+(snapshot?' open':'')+'><summary>Оценка выполнения задач · темп</summary>'+
  '<p class="muted small">Темп: только завершённые задачи с измеримым результатом. Это не утверждённый норматив и не основание для зарплаты. Старая история Google не импортирована.</p>'+
  '<button type="button" class="compact" data-worker-benchmark-load="'+esc(worker.id)+'"'+(snapshot?.loading?' disabled':'')+'>90 дней · сравнить с предыдущими · обновить</button>';
 if(snapshot?.loading)html+='<p class="muted">Считаю по сохранённым задачам…</p>';
 if(snapshot?.error)html+='<p class="muted">Не удалось рассчитать: '+esc(snapshot.error)+'</p>';
 if(result){
  html+='<p class="muted small">Период '+esc(result.from)+' — '+esc(result.to)+
   ' · подходящих задач: '+fmt(result.sampleCount)+'</p>';
  if(result.evaluation)html+=workerEvaluationView(result.evaluation);
  if(result.compareMode==='previous')
   html+='<p class="muted small">Предыдущий период: '+esc(result.previousFrom)+' — '+esc(result.previousTo)+
    ' · измеримых задач: '+fmt(result.previousSampleCount)+'. Сравнение наблюдений, не норматив.</p>';
  if(!result.items.length)html+='<p class="muted">Пока нет задач с измеримым результатом. Это не означает нулевую производительность.</p>';
  for(const b of result.items){
   html+='<article class="record"><strong>'+esc(b.taskType)+' · '+esc(b.resultUnit)+'</strong>'+
    '<p>Средний наблюдаемый темп: '+fmt(b.observedPerHour)+' '+esc(b.resultUnit)+'/час</p>'+
    '<p class="muted small">Лучший зафиксированный темп: '+fmt(b.bestPerHour)+' '+esc(b.resultUnit)+
    '/час · задач: '+fmt(b.sampleCount)+' · результат: '+fmt(b.totalResult)+' '+esc(b.resultUnit)+
    ' · время: '+fmt(b.totalMinutes)+' мин</p>';
   if(result.compareMode==='previous'){
    if(b.previousSampleCount){
     const change=Number(b.observedChangePct),sign=change>0?'+':'';
     html+='<p class="muted small">В предыдущем периоде: '+fmt(b.previousObservedPerHour)+' '+
      esc(b.resultUnit)+'/час · задач: '+fmt(b.previousSampleCount)+
      ' · изменение наблюдаемого темпа: '+sign+fmt(change)+'%.</p>';
     if(b.previousSampleCount<3||b.sampleCount<3)
      html+='<p class="muted small">Мало замеров: динамика пока ненадёжна.</p>';
    }else html+='<p class="muted small">Нет сопоставимых задач в предыдущем периоде — изменение не рассчитывается.</p>';
   }
   html+='</article>';
  }
 }
 return html+'</details>';
}


function workerEvaluationView(e){
 const score=v=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':fmt(v)+'/100';
 const dims=e.dimensions||{},coverage=e.coverage||{};
 const labels=[['quality','Качество'],['independence','Самостоятельность'],['reliability','Надёжность'],['speed','Скорость']];
 let html='<article class="record worker-evaluation"><div class="row"><strong>Индекс выполнения задач</strong><span class="tag">'+esc(score(e.score))+'</span></div>'+
 '<p class="muted small">'+(e.score==null?'Нет достаточных данных.':e.preliminary?'Предварительная оценка; не оценка личности.':'Наблюдения за период; не оценка личности.')+' Оценено '+fmt(e.scoredTasks)+' из '+fmt(e.totalTasks)+' отдельных задач. Совместная работа владельца и бригады не учитывается.</p>';
 for(const [k,label] of labels)html+='<div class="row"><span>'+label+'</span><strong>'+esc(score(dims[k]))+'</strong></div><p class="muted small">Учтено задач: '+fmt(coverage[k])+'</p>';
 html+='<p class="muted small">Выполнено: '+fmt(e.completedTasks)+' · проблемы: '+fmt(e.problemTasks)+' · переделки: '+fmt(e.reworkTasks)+' · помощь: '+fmt(e.managementMinutes)+' мин.</p>';
 if(e.excludedTasks)html+='<p class="muted small">Не оценены: '+fmt(e.excludedTasks)+' (причина проблемы не установлена: '+fmt(e.excludedReasons?.unattributedProblem||0)+'; недостаточно фактов: '+fmt(e.excludedReasons?.missingFacts||0)+'). Не считаем проблему виной работника.</p>';
 html+='<p class="muted small">Скорость: цель 80% единственного утверждённого сопоставимого эталона, по текущему состоянию. Без эталона скорость не штрафует. Индекс не является допуском или основанием оплаты.</p></article>';
 return html;
}


let benchmarkProposalState={loaded:false,loading:false,error:'',payload:null};
async function loadBenchmarkProposals(){
 if(benchmarkProposalState.loading)return;
 benchmarkProposalState.loading=true;benchmarkProposalState.error='';render();
 try{
  benchmarkProposalState.payload=await api('/api/benchmark-proposals');
  benchmarkProposalState.loaded=true;
 }catch(err){benchmarkProposalState.error=String(err.message||err);}
 benchmarkProposalState.loading=false;render();
}
function benchmarkProposalsPanel(){
 const s=benchmarkProposalState,r=s.payload;
 let html='<details class="card benchmark-proposals"'+(s.loaded||s.loading||s.error?' open':'')+'>'+
  '<summary>Исторические скорости · ручное утверждение</summary>'+
  '<p class="muted small">История владельца из проверенного legacy PostgreSQL. Исходные значения предварительные (PROVISIONAL), не становятся нормативами автоматически. Не влияют на оценку сотрудников и зарплату.</p>'+
  '<button class="compact" type="button" data-benchmark-proposals-load'+(s.loading?' disabled':'')+'>Загрузить / обновить предложения</button>';
 if(s.loading)html+='<p class="muted">Загружаю данные из TEST PostgreSQL…</p>';
 if(s.error)html+='<p class="muted">Ошибка: '+esc(s.error)+'</p>';
 if(r){
  html+='<p class="muted small">Исторических предложений: '+fmt(r.items.length)+'. Каждое решение утверждается отдельно владельцем.</p>';
  if(!r.items.length)html+='<p class="muted">Предложения ещё не импортированы. Утверждённых нормативов нет.</p>';
  for(const x of r.items){
   const approved=x.approval_status==='APPROVED',revision=x.approval_revision??0;
   html+='<article class="record"><div class="row"><strong>'+esc(x.work_type)+' · '+esc(x.result_unit)+'</strong>'+
    '<span class="tag">'+(approved?'Утверждён':x.approval_status==='REVOKED'?'Отменён':'Предложение')+'</span></div>'+
    '<p>Наблюдаемая скорость: '+fmt(x.observed_rate)+' '+esc(x.result_unit)+'/час</p>'+
    '<p class="muted small">Замеров: '+fmt(x.sample_count)+' · результат '+fmt(x.total_result)+' '+esc(x.result_unit)+
    ' · '+fmt(x.total_minutes)+' мин · лучший темп '+fmt(x.best_observed)+' '+esc(x.result_unit)+'/час</p>';
   if(Number(x.sample_count)<3)html+='<p class="muted small">Мало замеров: предварительная скорость может быть ненадёжной.</p>';
   if(x.source_updated_at)html+='<p class="muted small">Источник: обновление '+esc(String(x.source_updated_at).slice(0,10))+'</p>';
   if(approved)html+='<p>Твой утверждённый норматив: <strong>'+fmt(x.approved_rate)+' '+esc(x.result_unit)+'/час</strong></p>';
   if(x.approval_status)html+='<p class="muted small">Решение №'+fmt(revision)+' · '+esc(x.approval_reason||'—')+'</p>';
   html+='<details class="edit-panel"><summary>'+(approved?'Изменить утверждённое значение':'Утвердить вручную')+'</summary>'+
    '<form class="grid" data-act="benchmark_approve">'+
    '<input type="hidden" name="benchmarkId" value="'+esc(x.benchmark_id)+'">'+
    '<input type="hidden" name="revision" value="'+esc(revision)+'">'+
    editText('approvedRate','Выбранный норматив, '+x.result_unit+'/час',approved?x.approved_rate:x.observed_rate,'text','required inputmode="decimal" maxlength="14"')+
    editText('reason','Обоснование решения','','textarea','required minlength="3" maxlength="1000"')+
    '<label class="small"><input type="checkbox" name="confirmed" value="yes" required> Лично подтверждаю выбранное значение. Без расчёта зарплаты.</label>'+
    '<button type="submit" class="primary wide">Утвердить норматив</button></form></details>';
   if(approved)html+='<details class="edit-panel"><summary>Отменить утверждение</summary>'+
    '<form class="grid" data-act="benchmark_revoke">'+
    '<input type="hidden" name="benchmarkId" value="'+esc(x.benchmark_id)+'">'+
    '<input type="hidden" name="revision" value="'+esc(revision)+'">'+
    editText('reason','Почему отменяю','','textarea','required minlength="3" maxlength="1000"')+
    '<label class="small"><input type="checkbox" name="confirmed" value="yes" required> Подтверждаю отмену</label>'+
    '<button type="submit" class="compact">Отменить норматив</button></form></details>';
   html+='</article>';
  }
  if(r.events?.length){
   html+='<details class="edit-panel"><summary>История решений · последние '+fmt(r.events.length)+'</summary>';
   for(const ev of r.events)html+='<p class="muted small">'+
    esc(ev.action==='benchmark_approve'?'Утверждение':'Отмена')+' · '+esc(ev.benchmark_id)+
    ' · версия '+fmt(ev.revision)+' · '+esc(ev.reason)+'</p>';
   if(r.eventsHasMore)html+='<p class="muted small">Показаны последние 30 решений. Все сохранены в PostgreSQL/экспорте.</p>';
   html+='</details>';
  }
 }
 return html+'</details>';
}

function workerSelectOptions(workers,exclude=[]){
 return '<option value="">Выбери сотрудника</option>'+
  workers.filter(w=>w.status==='active'&&!exclude.includes(w.id))
   .map(w=>'<option value="'+esc(w.id)+'">'+esc(w.name+(w.role_title?' · '+w.role_title:''))+'</option>').join('');
}
function workerOrderPanel(order){
 const archived=(data?.archivedLegacyOrderIds||[]).includes(order.id);
 const rows=(data.workerOrderAssignments||[]).filter(x=>x.order_id===order.id&&x.status==='active');
 const roster=data.workers||[],assigned=rows.map(x=>x.worker_id);
 const existing=rows.map(a=>{
  const w=roster.find(x=>x.id===a.worker_id);
  return '<div class="record"><div class="row"><strong>'+esc(w?.name||'Сотрудник вне текущего списка')+'</strong><span class="tag">'+esc(w?workerStatusLabel[w.status]||w.status:'Связь сохранена')+'</span></div>'+
   (!archived?'<button type="button" class="compact" data-act="worker_remove_order" data-worker-id="'+esc(a.worker_id)+'" data-order-id="'+esc(order.id)+'">Снять с заказа</button>':'')+'</div>';
 }).join('');
 const choices=workerSelectOptions(roster,assigned);
 let result='<h2>Исполнители заказа</h2>'+(rows.length?existing:'<p class="muted">Исполнители ещё не назначены.</p>');
 if(archived)result+='<p class="muted small">Заказ в архиве: назначения сохранены. Для изменений верни заказ из архива.</p>';
 else if(['open','active'].includes(order.status)&&roster.some(w=>w.status==='active'&&!assigned.includes(w.id)))
  result+='<form data-act="worker_assign_order" class="grid order-worker-assign">'+
   '<input type="hidden" name="orderId" value="'+esc(order.id)+'">'+
   select('workerId','Назначить исполнителя',choices)+
   '<button type="submit" class="wide wide-button">Назначить на заказ</button></form>';
 else if(!['open','active'].includes(order.status))
  result+='<p class="muted small">Заказ закрыт: новые назначения заблокированы, история сохранена.</p>';
 return result;
}
// Legacy Worker rank/allowance guide, restored without pay recommendations.
const qualificationRanks={
 H0:['Кандидат','Учебная операция','Базовая безопасность, назначение инструмента, системы и диаметры; разметка, организация места.','Учебные операции рядом с мастером. Самостоятельный монтаж запрещён; остановиться и спросить при сомнении.'],
 H1:['Помощник I','Подготовительная операция','Материалы, фитинги, уклоны; готовит инструмент, трубы, штробы по разметке и крепёж.','Подготовка самостоятельно, простые соединения только под контролем. Не менять трассу и не закрывать скрытое.'],
 H2:['Помощник II','Простая монтажная операция','Читает простую схему, переносит размеры; открытые типовые участки, самопроверка и фото.','Участок от А до Б с проверкой критических точек мастером. Не принимать неизвестные инженерные решения.'],
 H3:['Старший помощник / стажёр мастера','Законченный участок','Чертёж, последовательность, точки контроля. Планирует небольшой участок, выполняет разрешённые испытания и готовит паспорт.','Небольшой завершённый участок воды/канализации с проверкой ключевых точек. Сложные решения остаются у мастера.'],
 M1:['Младший мастер','Типовой санузел / небольшая зона','Проверяет чертёж и размеры, рассчитывает базовые материалы, организует помощника, выполняет монтаж и испытания.','Типовая небольшая зона в пределах допусков; остановка и эскалация вне компетенции.'],
 M2:['Мастер','Типовой объект','Планирует, распределяет работу, проверяет качество, проводит испытания, формирует фото и паспорт, сдаёт объект.','Типовой объект в пределах допусков. Владелец проверяет контрольные точки и исключения; мастер отвечает за качество команды.'],
 M3:['Ведущий мастер','Сложный объект и бригада','Сложная диагностика и нестандартные узлы, ревизия работы других, риск, обучение и руководство.','Сложный объект и техническое руководство только в пределах допусков; отвечает за качество и безопасность команды.']
};
const qualificationAllowances=[
 ['W','wLevel','w_level','Водоснабжение','Подготовка и простые соединения','Типовая вода по чертежу и СОП','Сложные узлы, проверка и аттестация'],
 ['S','sLevel','s_level','Канализация','Подготовка и простые D50/D110','Типовые участки, уклоны, крепёж и пролив','Сложные узлы и контроль'],
 ['H','hLevel','h_level','Отопление','Радиаторы, трубы, арматура с проверкой','Типовой монтаж и разрешённая регулировка','Сложные гидравлические узлы и контроль'],
 ['C','cLevel','c_level','Скрытые системы','Участие; закрытие после проверки','Типовой скрытый монтаж; закрытие по разряду и QA','Проверка чужих узлов; закрытие в пределах полномочий'],
 ['D','dLevel','d_level','Диагностика','Симптомы и проверки по указанию','Типовые неисправности и безопасный ремонт','Сложная диагностика и контроль выводов'],
 ['QA','qaLevel','qa_level','Контроль и сдача','Самопроверка и испытания с подтверждением','Типовые испытания, паспорт, подготовка к сдаче','Приёмка чужой работы и участие в аттестации'],
 ['L','lLevel','l_level','Руководство бригадой','Координация помощника по готовому плану','Небольшая бригада на типовом объекте','Планирование, обучение, распределение по допускам']
];
// Leading Simple, Grundl Leadership Institut work module "Menschen fördern", lessons 1,4–7.
// Local management prompts, not classifications of personality or technical credentials.
const coachingStages={
 1:['Ориентация','Навык пока мал, интерес к новой задаче высокий.','Дай чёткое задание, покажи ожидаемый результат и контрольные точки; похвали прогресс.','Человек объясняет задачу своими словами и воспроизводит безопасную операцию.'],
 2:['Разочарование','Уже появился опыт, но столкновение с трудностями снизило вовлечённость.','Тренируй конкретные операции, слушай препятствия, дели результат на промежуточные цели и давай обратную связь.','Стабильнее выполняет операции и сообщает о проблемах без сокрытия.'],
 3:['Решение','Высокая компетентность, вовлечённость пока нестабильна.','Согласуй измеримый результат, передай часть планирования и поддержи самостоятельные решения в пределах допуска.','Сам планирует и регулярно достигает согласованного результата; эскалирует исключения.'],
 4:['Продуктивность','Навык и готовность отвечать за согласованный результат устойчивы.','Делегируй результат и полномочия в пределах допуска, проверяй качество по контрольным точкам.','Подтверждай стабильность фактами; при новой задаче поддержку можно временно усилить.']
};
let workerQualificationCache={};
async function loadWorkerQualification(workerId){
 if(workerQualificationCache[workerId]?.loading)return;
 workerQualificationCache[workerId]={loading:true};render();
 try{const x=await api('/api/worker-qualification?workerId='+encodeURIComponent(workerId));if(x.workerId!==workerId)throw Error('Не совпал исполнитель.');workerQualificationCache[workerId]={payload:x};}
 catch(e){workerQualificationCache[workerId]={error:String(e.message||e)};}render();
}
function qualificationOptions(values,current,empty='Не назначено'){
 return '<option value=""'+(current==null||current===''?' selected':'')+'>'+esc(empty)+'</option>'+values.map(([v,label])=>'<option value="'+esc(v)+'"'+(String(current??'')===String(v)?' selected':'')+'>'+esc(label)+'</option>').join('');
}
function qualificationSummary(x){
 if(!x)return 'Не назначено';
 return [x.rank_code,...qualificationAllowances.filter(a=>x[a[2]]!=null).map(a=>a[0]+x[a[2]]),x.coaching_stage?'Стадия '+x.coaching_stage:null].filter(Boolean).join(' · ')||'Не назначено';
}
function workerQualificationHeadline(w){
 const cached=workerQualificationCache[w.id]?.payload;
 const recent=cached&&cached.revision>=(w.qualification_revision??0)?cached.current:null;
 const rank=recent?.rank_code??(cached&&cached.revision>=(w.qualification_revision??0)?null:w.qualification_rank_code);
 const stage=recent?.coaching_stage??(cached&&cached.revision>=(w.qualification_revision??0)?null:w.qualification_coaching_stage);
 if(!cached&&w.qualification_revision===undefined)return '';
 const r=qualificationRanks[rank],c=coachingStages[stage];
 return '<p class="small worker-qualification-headline"><strong>Разряд: '+esc(r?rank+' — '+r[0]:'Не назначен')+'</strong>'+(c?' <span class="muted">· Стадия '+esc(stage)+' — '+esc(c[0])+'</span>':'')+'</p>';
}
function workerQualificationPanel(w){
 const cache=workerQualificationCache[w.id],x=cache?.payload,q=x?.current;
 let html='<details class="worker-qualification"'+(cache?' open':'')+'><summary>Разряд, допуски и развитие'+(x?' · '+esc(qualificationSummary(q)):'')+'</summary>'+
 '<p class="muted small">Разряд определяет масштаб ответственности. Допуски относятся к видам работ. Стадия развития подсказывает способ наставничества; ни балл, ни стадия не выдают технический допуск.</p>'+
 '<button type="button" class="compact" data-worker-qualification-load="'+esc(w.id)+'"'+(cache?.loading?' disabled':'')+'>Открыть / обновить квалификацию</button>';
 if(cache?.loading)html+='<p>Загрузка…</p>';
 if(cache?.error)html+='<p class="muted">'+esc(cache.error)+'</p>';
 if(!x)return html+'</details>';
 html+='<p><strong>'+esc(qualificationSummary(q))+'</strong></p>';
 if(w.status==='active')html+='<form data-act="worker_qualification_save" class="grid">'+
 '<input type="hidden" name="workerId" value="'+esc(w.id)+'"><input type="hidden" name="revision" value="'+esc(x.revision)+'">'+
 '<label>Разряд<select name="rankCode">'+qualificationOptions(Object.entries(qualificationRanks).map(([k,v])=>[k,k+' — '+v[0]]),q?.rank_code)+'</select></label>'+
 qualificationAllowances.map(a=>'<label>'+esc(a[0]+' — '+a[3])+'<select name="'+a[1]+'">'+qualificationOptions([[0,'0 — нет допуска'],[1,'1 — под контролем'],[2,'2 — самостоятельно'],[3,'3 — эксперт']],q?.[a[2]])+'</select></label>').join('')+
 '<label>Стадия развития (ориентир)<select name="coachingStage">'+qualificationOptions(Object.entries(coachingStages).map(([k,v])=>[k,k+' — '+v[0]]),q?.coaching_stage)+'</select></label>'+
 '<label class="wide">Основание / наблюдаемый факт и контекст работы<textarea name="changeNote" maxlength="2000" required></textarea></label><button class="primary wide" type="submit">Сохранить решение руководителя</button></form>';
 html+='<details><summary>Шпаргалка разрядов H0–M3</summary>'+Object.entries(qualificationRanks).map(([k,v])=>'<article class="record"><strong>'+esc(k+' — '+v[0])+'</strong><p>'+esc(v[1]+' · '+v[2])+'</p><p>'+esc(v[3])+'</p></article>').join('')+'</details>';
 html+='<details><summary>Что означают технические допуски W/S/H/C/D/QA/L</summary><p>Не назначено — неизвестно; 0 — допуск отсутствует. 1 — под надзором; 2 — только типовые работы по СОП в пределах разряда; 3 — эксперт в пределах полномочий.</p>'+qualificationAllowances.map(a=>'<article class="record"><strong>'+esc(a[0]+' — '+a[3])+'</strong><p>'+esc('1: '+a[4]+'; 2: '+a[5]+'; 3: '+a[6])+'</p></article>').join('')+'</details>';
 html+='<details'+(q?.coaching_stage?' open':'')+'><summary>Четыре карточки развития Шефера и Грундля</summary>'+Object.entries(coachingStages).map(([k,v])=>'<article class="record"><strong>'+esc(k+' — '+v[0])+'</strong><p>'+esc(v[1])+'</p><p><strong>Как руководить:</strong> '+esc(v[2])+'</p><p><strong>На что смотреть:</strong> '+esc(v[3])+'</p></article>').join('')+'<p class="muted small">Это ориентиры для конкретной работы, не оценка характера и не норматив допуска. Источник: Leading Simple, Menschen fördern, Grundl Leadership Institut.</p></details>';
 html+='<details><summary>История решений · '+fmt(x.history.length)+(x.hasMore?'+':'')+'</summary>'+(x.history.length?x.history.map(h=>'<article class="record"><strong>'+esc('Версия '+h.revision+' · '+qualificationSummary(h))+'</strong><p>'+esc(h.change_note)+'</p><small>'+esc(when(h.created_at))+'</small></article>').join(''):'<p class="muted">История пока пуста.</p>')+'</details>';
 return html+'</details>';
}

function workerCard(w){
 const status=workerStatusLabel[w.status]||w.status;
 let fields=editText('name','Имя',w.name,'text','maxlength="160" required')+
  editText('phone','Телефон',w.phone,'tel','maxlength="60"')+
  editText('roleTitle','Специализация',w.role_title,'text','maxlength="160"')+
  editText('notes','Примечание',w.notes,'textarea','maxlength="5000"')+
  select('status','Статус',Object.entries(workerStatusLabel)
   .map(([value,label])=>'<option value="'+esc(value)+'" '+(value===w.status?'selected':'')+'>'+esc(label)+'</option>').join(''));
 return '<article class="record"><div class="row"><strong>'+esc(w.name)+'</strong><span class="tag">'+esc(status)+'</span></div>'+
  workerQualificationHeadline(w)+(w.role_title?'<p class="muted small">'+esc(w.role_title)+'</p>':'')+
  (w.phone?'<p class="muted small">Тел.: '+esc(w.phone)+'</p>':'')+
  (w.notes?'<p class="muted small">'+esc(w.notes)+'</p>':'')+
  editRecord('worker_update',w,fields)+workerQualificationPanel(w)+workerBenchmarkPanel(w)+workerDayPanel(w)+'</article>';
}
function workersView(){
 const workers=data.workers||[];
 let html='<h1>Исполнители</h1>'+
  '<p class="muted">Сотрудники, назначения и фактический приход/уход. Присутствие не является выполненной работой и не создаёт начисления зарплаты.</p>'+
  '<section class="card"><p>Сотрудников: '+fmt(workers.length)+', действующих: '+fmt(workers.filter(w=>w.status==='active').length)+'</p></section>';
 html+=benchmarkProposalsPanel();
 html+=form('worker_create','+ Добавить сотрудника',
  editText('name','Имя сотрудника','','text','required maxlength="160"')+
  editText('phone','Телефон (необязательно)','','tel','maxlength="60"')+
  editText('roleTitle','Специализация','','text','maxlength="160"')+
  editText('notes','Примечание','','textarea','maxlength="5000"'));
 html+='<section class="card"><h2>Сотрудники</h2>'+
  (workers.length?workers.map(workerCard).join(''):'<p class="muted">Сотрудников пока нет. Добавь первого исполнителя.</p>')+
  '</section>';
 return html;
}

const workerDayReasonLabel={
 work_done_early:'Работа завершена раньше',no_work_front:'Нет фронта работ',
 no_materials:'Нет материалов',site_problem:'Проблема на объекте',personal_reason:'Личная причина',
 manager_decision:'Решение руководителя',unwell:'Плохое самочувствие',
 activity_not_recorded:'Задачи работника пока не учтены',other:'Другое'
};
function workerDayReasonSelect(value=''){
 return '<label>Причина окончания смены (обязательна)<select name="closeReasonCode" required>'+
 '<option value="">Выбери причину</option>'+Object.entries(workerDayReasonLabel).map(([k,name])=>
 '<option value="'+esc(k)+'" '+(k===value?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>';
}
function workerTaskPanel(day,links){
 const records=(data.workerTasks||[]).filter(t=>t.worker_day_id===day.id&&t.status!=='archived')
  .sort((a,b)=>String(b.start_at).localeCompare(String(a.start_at)));
 const active=records.find(t=>t.status==='active');
 const linkedOrders=links.map(l=>(data.orders||[]).find(o=>o.id===l.work_order_id))
  .filter(o=>o&&['open','active'].includes(o.status));
 let html='<details class="worker-day-panel"><summary>Задачи смены · '+fmt(records.length)+
  (active?' · Идёт задача':'')+'</summary>'+
  '<p class="muted small">Задачи отражают фактически выполняемую работу сотрудника. Не создают WorkLog и не рассчитывают зарплату.</p>';
 if(day.status==='open'&&!active&&linkedOrders.length){
  html+='<form data-act="worker_task_start" class="grid">'+
   '<input type="hidden" name="workerDayId" value="'+esc(day.id)+'">'+
   '<input type="hidden" name="workerId" value="'+esc(day.worker_id)+'">'+
   select('orderId','Заказ задачи',linkedOrders.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.title)+'</option>').join(''))+
   editText('startAt','Начало задачи',day.day_date+'T'+day.arrival_at.slice(11),'datetime-local','required')+
   editText('notes','Примечание','','textarea','maxlength="5000"')+
   '<button type="submit" class="primary wide">Начать задачу</button></form>';
 }
 if(!records.length)html+='<p class="muted">Задачи ещё не записаны.</p>';
 for(const task of records){
  html+='<article class="record"><div class="row"><strong>'+esc(task.status==='active'?'Задача в работе':task.task_type)+'</strong>'+
   '<span class="tag">'+esc(task.status==='active'?'Выполняется':'Завершена')+'</span></div>'+
   '<p>'+esc(task.start_at.slice(11))+' — '+esc(task.end_at?task.end_at.slice(11):'в работе')+
   (task.duration_minutes?' · '+fmt(task.duration_minutes)+' мин':'')+'</p>';
  if(task.status==='completed'){
   html+='<p class="muted small">Результат: '+esc(task.outcome)+
    (task.result_qty!==null?' · '+esc(task.result_qty)+' '+esc(task.result_unit):'')+
    ' · вмешательство '+fmt(task.management_minutes)+' мин'+
    (task.problem?' · была проблема':'')+(task.rework?' · переделка':'')+'</p>';
  }else if(day.status==='open'){
   html+='<form data-act="worker_task_finish" class="grid">'+
    '<input type="hidden" name="id" value="'+esc(task.id)+'">'+
    '<input type="hidden" name="revision" value="'+esc(task.revision)+'">'+
    editText('endAt','Конец задачи','','datetime-local','required')+
    editText('taskType','Вид выполненной работы','','text','required maxlength="200"')+
    editText('resultQty','Количество (если есть)','','number','min="0" step="0.001"')+
    editText('resultUnit','Единица измерения','','text','maxlength="100"')+
    editText('managementMinutes','Моё вмешательство, мин','0','number','min="0" max="1440" required')+
    select('outcome','Результат',[
     ['COMPLETED','Выполнено'],['PARTIAL','Частично'],['NOT_COMPLETED','Не выполнено'],['WITH_ERROR','С ошибкой']
    ].map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join(''))+
    select('problem','Была проблема?', '<option value="no">Нет</option><option value="yes">Да</option>')+
    editText('problemType','Какая проблема','','text','maxlength="500"')+
    select('rework','Была переделка?', '<option value="no">Нет</option><option value="yes">Да</option>')+
    editText('reworkMinutes','Минуты переделки','0','number','min="0" max="1440"')+
    editText('notes','Примечание',task.notes,'textarea','maxlength="5000"')+
    '<button type="submit" class="primary wide">Завершить задачу</button></form>';
  }
  html+='</article>';
 }
 return html+'</details>';
}

function workerDayPanel(worker){
 const days=(data.workerDays||[]).filter(d=>d.worker_id===worker.id&&d.status!=='archived')
  .sort((a,b)=>String(b.day_date).localeCompare(String(a.day_date))).slice(0,6);
 const open=days.find(d=>d.status==='open');
 const links=data.workerDayOrders||[];
 const assignedIds=(data.workerOrderAssignments||[]).filter(a=>a.worker_id===worker.id&&a.status==='active').map(a=>a.order_id);
 const orders=(data.orders||[]).filter(o=>assignedIds.includes(o.id)&&!(data?.archivedLegacyOrderIds||[]).includes(o.id)&&['open','active'].includes(o.status));
 const feedback=(data.feedback?.worker||[]).filter(r=>r.worker_id===worker.id);
 const pending=feedback.filter(r=>r.status==='deferred');
 let html='<details class="worker-day-panel"'+(pending.length?' open':'')+'><summary>Приход и уход · смены: '+fmt(days.length)+(pending.length?' · Обсудить позже: '+fmt(pending.length):'')+'</summary>'+
 '<p class="muted small">Это фактическое присутствие исполнителя, отдельно от WorkLog, задач, зарплаты и рабочего дня владельца.</p>';
 if(worker.status==='active'&&orders.length){
  const available=open?orders.filter(o=>!links.some(l=>l.worker_day_id===open.id&&l.work_order_id===o.id)):orders;
  if(available.length){
   html+='<form data-act="worker_day_arrive" class="grid">'+
    '<input type="hidden" name="workerId" value="'+esc(worker.id)+'">'+
    select('orderId',open?'Добавить заказ в открытую смену':'Заказ присутствия',
      available.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.title)+'</option>').join(''))+
    (open?'<input type="hidden" name="date" value="'+esc(open.day_date)+'">'+
            '<input type="hidden" name="arrivalAt" value="'+esc(open.arrival_at)+'">'
          :editText('date','Дата прихода',data.today,'date','required')+
           editText('arrivalAt','Время прихода (дата и время)','','datetime-local','required')+
           editText('notes','Примечание','','textarea','maxlength="5000"'))+
    '<button class="primary wide" type="submit">'+(open?'Добавить заказ к смене':'Зафиксировать приход')+'</button></form>';
  }
 }else if(worker.status!=='active')html+='<p class="muted small">Новый приход недоступен неактивному исполнителю.</p>';
 else html+='<p class="muted small">Для прихода сначала назначь сотрудника на действующий заказ.</p>';
 if(!days.length)html+='<p class="muted">Смен пока нет.</p>';
 // Carry deferred feedback even when the original shift is outside the latest six.
 if(pending.some(r=>!days.some(d=>d.id===r.worker_day_id)))html+='<p class="muted small">Есть отложенные разговоры за предыдущие смены.</p>'+pending.filter(r=>!days.some(d=>d.id===r.worker_day_id)).map(r=>workerFeedbackEditor(r,{showDay:true,expanded:false})).join('');
 for(const day of days){
  const linked=links.filter(l=>l.worker_day_id===day.id&&l.status==='active');
  const orderNames=linked.map(l=>(data.orders||[]).find(o=>o.id===l.work_order_id)?.title||'Заказ вне текущего списка');
  html+='<article class="record"><strong>'+esc(day.day_date)+' · '+esc(day.status==='open'?'На объекте':'Завершена')+'</strong>'+
   '<p>'+esc(day.arrival_at.slice(11))+' — '+esc(day.departure_at?day.departure_at.slice(11):'ещё не ушёл')+'</p>'+
   '<p class="muted small">Заказы: '+esc(orderNames.join(', ')||'Нет связи в текущем списке')+'</p>'+
   workerTaskPanel(day,linked)+
   (day.close_reason_code?'<p class="muted small">Причина: '+esc(workerDayReasonLabel[day.close_reason_code]||day.close_reason_code)+(day.close_reason_note?' · '+esc(day.close_reason_note):'')+'</p>':'')+
   (day.status==='open'
    ?'<form data-act="worker_day_depart" class="grid">'+
     '<input type="hidden" name="id" value="'+esc(day.id)+'">'+
     '<input type="hidden" name="revision" value="'+esc(day.revision)+'">'+
     editText('departureAt','Уход (дата и время)','','datetime-local','required')+
     workerDayReasonSelect()+
     editText('closeReasonNote','Пояснение','','textarea','maxlength="2000"')+
     (data.feedback?.available?'<p class="muted small">После отметки ухода спроси: что получилось, что было трудно, о чём договорились. Можно обсудить позже; это не блокирует уход.</p>':'')+
     '<button type="submit" class="primary wide">Отметить уход</button></form>'
    :'')+
   workerFeedbackEditor(feedback.find(r=>r.worker_day_id===day.id),{expanded:pending[0]?.worker_day_id===day.id})+
   '<details><summary>Исправить время или примечание</summary><form data-act="worker_day_correct" class="grid">'+
   '<input type="hidden" name="id" value="'+esc(day.id)+'">'+
   '<input type="hidden" name="revision" value="'+esc(day.revision)+'">'+
   editText('arrivalAt','Приход',day.arrival_at,'datetime-local','required')+
   (day.status==='closed'?editText('departureAt','Уход',day.departure_at,'datetime-local','required')+
     workerDayReasonSelect(day.close_reason_code)+editText('closeReasonNote','Пояснение причины',day.close_reason_note,'textarea','maxlength="2000"'):'')+
   editText('notes','Примечание',day.notes,'textarea','maxlength="5000"')+
   '<button type="submit" class="primary wide">Сохранить исправление</button></form></details></article>';
 }
 return html+'</details>';
}

// V1 feedback: distinct from task scoring, employment and financial/acceptance records.
const workerFeedbackLabels={deferred:'Обсудить позже',discussed:'Обсудили',not_applicable:'Не было подходящей работы'};
const customerFeedbackLabels={prepared:'Подготовлен',sent:'Отправлен',answered:'Ответил'};
const feedbackChoices=(items,value,blank=false)=> (blank?'<option value="">Нет ответа</option>':'')+Object.entries(items).map(([v,t])=>'<option value="'+esc(v)+'"'+(v===String(value)?' selected':'')+'>'+esc(t)+'</option>').join('');
function workerFeedbackEditor(record,{showDay=false,expanded}={}){
 if(!record)return '';
 const pending=record.status==='deferred';
 return '<details class="record worker-feedback"'+((expanded??pending)?' open':'')+'><summary>Обратная связь · '+esc(workerFeedbackLabels[record.status]||record.status)+(showDay?' · '+esc(record.day_date):'')+'</summary>'+
 '<p class="muted small">Со слов сотрудника. Если он уже ушёл, оставь «Обсудить позже». Смена уже закрыта. На оценку задач и оплату не влияет.</p>'+
 (record.status==='discussed'?'<p><strong>Получилось:</strong> '+esc(record.went_well||'—')+'</p><p><strong>Трудности:</strong> '+esc(record.difficulties||'—')+'</p><p><strong>Договорились:</strong> '+esc(record.next_step||'—')+'</p>':'')+
 '<form class="grid" data-act="worker_feedback_save">'+
 '<input type="hidden" name="workerDayId" value="'+esc(record.worker_day_id)+'"><input type="hidden" name="revision" value="'+esc(record.revision)+'">'+
 select('status','Состояние разговора',feedbackChoices(record.status==='discussed'?{discussed:'Обсудили'}:workerFeedbackLabels,record.status))+
 editText('wentWell','Что получилось хорошо?',record.went_well,'textarea','maxlength="2000"')+
 editText('difficulties','Что было трудно / что улучшить?',record.difficulties,'textarea','maxlength="2000"')+
 editText('nextStep','О чём договорились?',record.next_step,'textarea','maxlength="2000"')+
 '<button type="submit">Сохранить обратную связь сотрудника</button></form></details>';
}
const surveyText='Короткая обратная связь Fluviera Systems:\n1. Всё ли работает как ожидалось? Да / Нет / Не проверяли.\n2. Насколько довольны работой, от 0 до 10?\n3. Были ли понятны сроки, стоимость и ход работы? Да / Частично / Нет.\n4. Что можно улучшить? (по желанию)\nСпасибо за ваше мнение!';
function customerFeedbackEditor(record,{queue=false}={}){
 if(!record)return '';
 const functionLabels={yes:'Да',no:'Нет',not_checked:'Не проверяли'};
 const clarityLabels={yes:'Да',partial:'Частично',no:'Нет'};
 const options=record.status==='answered'?{answered:'Ответил'}:record.status==='sent'?{sent:'Отправлен',answered:'Ответил'}:customerFeedbackLabels;
 return '<details class="record customer-feedback"'+(!queue&&record.status!=='answered'?' open':'')+'><summary>Обратная связь клиента · '+esc(customerFeedbackLabels[record.status]||record.status)+'</summary>'+
 '<p class="muted small">Связаться примерно '+esc(record.due_date)+' · один опрос на заказ. Только ручная запись. Не является приёмкой, гарантией или подтверждением оплаты.</p>'+
 '<details><summary>Текст для копирования или печати</summary><textarea rows="6" readonly aria-label="Текст опроса">'+esc(surveyText)+'</textarea><p class="muted small">Скопируй или распечатай текст; VBOS ничего не отправляет.</p></details>'+
 (record.status==='answered'?'<p>Функция: '+esc(functionLabels[record.function_status]||'Нет ответа')+' · довольство: '+esc(record.satisfaction===null?'Нет ответа':record.satisfaction+'/10')+' · ясность: '+esc(clarityLabels[record.clarity]||'Нет ответа')+'</p><p>'+esc(record.improvement||'')+'</p><p>'+esc(record.next_step||'')+'</p>':'')+
 '<form class="grid" data-act="customer_feedback_save">'+
 '<input type="hidden" name="orderId" value="'+esc(record.order_id)+'"><input type="hidden" name="revision" value="'+esc(record.revision)+'">'+
 select('status','Состояние опроса',feedbackChoices(options,record.status))+
 select('functionStatus','Всё ли работает?',feedbackChoices(functionLabels,record.function_status,true),false)+
 editText('satisfaction','Довольство клиента (0–10, необязательно)',record.satisfaction??'','number','min="0" max="10" step="1" inputmode="numeric"')+
 select('clarity','Понятны ли сроки, стоимость и ход работ?',feedbackChoices(clarityLabels,record.clarity,true),false)+
 editText('improvement','Что можно улучшить?',record.improvement,'textarea','maxlength="2000"')+
 editText('nextStep','Договорённый следующий шаг (если есть)',record.next_step,'textarea','maxlength="2000"')+
 '<button type="submit">Сохранить обратную связь клиента</button></form></details>';
}
function feedbackTodayView(){
 const f=data?.feedback;if(!f?.available)return '';
 const employee=f.worker.filter(r=>r.status==='deferred');
 const outstanding=f.customer.filter(r=>r.status!=='answered');
 const due=outstanding.filter(r=>r.due_date<=data.today);
 if(!employee.length&&!outstanding.length)return '';
 return '<section class="card" aria-label="Обратная связь на сегодня"><h2>Обратная связь</h2>'+
 (employee.length?'<p class="muted small">Отложено разговоров с сотрудниками: '+fmt(employee.length)+'</p>'+employee.slice(0,4).map(r=>'<article><strong>'+esc(r.worker_name)+'</strong>'+workerFeedbackEditor(r,{showDay:true,expanded:false})+'</article>').join(''):'')+
 (due.length?'<p class="muted small">Опросы клиентов на сегодня / просрочено: '+fmt(due.length)+'</p>'+due.slice(0,4).map(r=>'<article><strong>'+esc(r.order_title)+'</strong>'+customerFeedbackEditor(r,{queue:true})+'</article>').join(''):'')+
 (outstanding.length>due.length?'<p class="muted small">Будущие опросы: '+fmt(outstanding.length-due.length)+' · ближайший '+esc(outstanding.filter(r=>r.due_date>data.today)[0]?.due_date||'')+'</p>':'')+
 (employee.length>4||due.length>4||f.truncated?'<p class="muted small">Показаны первые записи; остальные появятся по мере обработки. Ответы доступны также в карточках.</p>':'')+'</section>';
}
