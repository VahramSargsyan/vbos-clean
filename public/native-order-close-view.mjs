const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fields=[
 ['satisfaction','Клиент доволен?',[['YES','Да'],['PARTIAL','Частично'],['NO','Нет'],['UNKNOWN','Неизвестно']]],
 ['acceptance','Приёмка',[['NO_REMARKS','Без замечаний'],['MINOR_REMARKS','Есть замечания'],['NOT_ACCEPTED_REWORK','Переделка'],['UNKNOWN','Неизвестно']]],
 ['paymentBehavior','Оплата',[['ON_TIME','В срок'],['DELAYED','Позже срока'],['PROBLEM','Проблема'],['UNKNOWN','Неизвестно']]],
 ['communicationQuality','Общение',[['EASY','Легко'],['NORMAL','Нормально'],['DIFFICULT','Сложно'],['CONFLICT','Конфликт'],['UNKNOWN','Неизвестно']]],
 ['scopeChanges','Изменения работ',[['NONE','Нет'],['FEW','Немного'],['MANY','Много'],['UNKNOWN','Неизвестно']]],
 ['workAgain','Работать снова?',[['YES','Да'],['YES_WITH_CONDITIONS','С условиями'],['NO','Нет'],['UNKNOWN','Неизвестно']]]
];
// Existing financeReference remains a plain, owner-attested text field in the writer.
const financeSources=Object.freeze(['Личный учёт','Excel / Google Sheets','Банковская выписка']);
export function nativeCloseFinanceReference(source,detail){
 const extra=String(detail??'').trim();
 if(source==='OTHER'&&extra.length>=8&&extra.length<=500)return extra;
 if(financeSources.includes(source)){
  const value=source+(extra?' — '+extra:'');
  if(value.length<=500)return value;
 }
 return null;
}
export function canPrepareNativeClose(order,preview){
 return Boolean(order&&['open','active'].includes(order.status)&&preview?.readonly===true&&
  preview.previewOnly===true&&preview.canClose===false&&preview.canPrepareClose===true&&
  preview.source==='CLEAN_ORDER_WITH_LEGACY_AUTHORITY_GATE'&&preview.finance?.status==='UNVERIFIED_IN_CLEAN'&&
  preview.order?.id===order.id&&preview.order.revision===order.revision&&
  preview.order.status===order.status&&preview.order.googleOwned===false&&
  Array.isArray(preview.blockers)&&preview.blockers.length===0);
}
export function renderNativeCloseForm(order,today){
 if(!order||!['open','active'].includes(order.status))throw Error('NATIVE_CLOSE_FORM_INVALID');
 const selectors=fields.map(([id,label,options])=>'<fieldset class="close-assessment"><legend>'+esc(label)+'</legend><div class="close-options">'+options.map(([v,t])=>'<label><input type="radio" name="a_'+id+'" value="'+v+'" required><span>'+esc(t)+'</span></label>').join('')+'</div></fieldset>').join('');
 return '<details class="native-close-form-panel"><summary>Заполнить форму закрытия</summary>'
  +'<p>Закрытие требует ручной проверки расчётов. Clean не подтверждает полную оплату.</p>'
  +'<form data-act="close_work_order" class="native-close-form">'
  +'<input name="orderId" type="hidden" value="'+esc(order.id)+'"><input name="revision" type="hidden" value="'+esc(order.revision)+'">'
  +'<label>Дата завершения<input type="date" name="completionDate" required value="'+esc(today)+'"></label>'
  +'<label>Где проверены расчёты с клиентом?<select name="financeSource" required><option value="">Выбери источник</option>'+financeSources.map(s=>'<option value="'+esc(s)+'">'+esc(s)+'</option>').join('')+'<option value="OTHER">Другой источник</option></select></label>'
  +'<label>Уточнение источника <small>(для другого источника — обязательно, от 8 символов)</small><input name="financeDetail" maxlength="500" placeholder="Например, выписка за декабрь"></label>'
  +'<label class="close-check"><input type="checkbox" name="financeChecked" value="yes" required><span>Расчёты с клиентом проверены вне Clean</span></label>'
  +'<label class="close-check"><input type="checkbox" name="unfinishedObligationsStatus" value="NONE" required><span>Незавершённых обязательств нет</span></label>'
  +'<h3>Оценка взаимодействия с клиентом</h3>'+selectors
  +'<label>Комментарий о клиенте (необязательно)<textarea name="assessmentComment" maxlength="5000"></textarea></label>'
  +'<label>Примечание по заказу (необязательно)<textarea name="closeNote" maxlength="5000"></textarea></label>'
  +'<button type="submit" class="primary wide">Подтвердить закрытие</button></form></details>';
}
export function renderNativeCloseReceipt(data){
 if(!data||data.readonly!==true||data.source!=='CLEAN_NATIVE_MANUAL_FINANCE_ATTESTATION'||data.financeIsSettled!==false||!data.fact)throw Error('INVALID_NATIVE_CLOSE_RECEIPT');
 const f=data.fact;
 const fmt=x=>{const d=new Date(x);return Number.isFinite(d.getTime())?d.toLocaleString('ru-RU',{timeZone:'Asia/Yerevan',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'Дата не подтверждена';};
 return '<section class="native-close-receipt"><h3>Сохранённое закрытие</h3>'
 +'<p>Дата: '+esc(f.completionDate)+'</p>'
 +'<p>Проверил: '+esc(f.closedByLogin)+'</p>'
 +'<p>Финансовая проверка: '+esc(fmt(f.financeCheckedAt))+'</p>'
 +'<p>Закрыто: '+esc(fmt(f.closedAt))+'</p>'
 +'<p>Источник финансовой проверки: '+esc(f.financeReference)+'</p>'
 +'<p><strong>Статус оплаты не подтверждён в Clean.</strong></p>'
 +'<p>Снято назначений: '+esc(f.removedWorkerAssignments)+'</p></section>';
}
