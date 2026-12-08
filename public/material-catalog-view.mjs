// MAT-01 owner-facing compact read view; no hidden writes.
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const val=x=>x===null||x===undefined||x===''?'Не указано':esc(x);
const sections=[['identities','ID и история'],['aliases','Названия'],['specs','Характеристики'],['references','Карточки'],['offers','Поставщики'],['prices','Закупочные цены'],['proposals','Предложения']];
const fields=[['system_code','Система'],['category_code','Категория'],['manufacturing_material','Материал изготовления'],['product_type','Тип']];
function info(label,value){return '<p class="muted small">'+esc(label)+': '+val(value)+'</p>';}
function row(section,x){
 if(section==='identities')return '<strong>'+esc(x.name)+'</strong>'+info('ID',x.material_id)+info('Статус',x.status)+(x.redirect_to?info('Перенаправление',x.redirect_to):'');
 if(section==='aliases')return '<strong>'+esc(x.original_name)+'</strong>'+info('Язык',x.language_code)+info('Исторический ID',x.material_id)+info('Статус',x.status);
 if(section==='specs')return '<strong>'+esc(x.attribute_key||'Спецификация без уточнённых параметров')+'</strong>'+info('Значение',x.number_value??x.text_value??x.boolean_value)+info('Единица',x.unit)+info('Подтверждение',x.confidence)+info('Версия',x.revision)+info('Исторический ID',x.material_id);
 if(section==='references')return '<strong>'+esc(x.card_key)+' · '+esc(x.original_name)+'</strong>'+info('Норма',x.quantity+' '+x.base_unit)+info('Раздел',x.section)+info('Исходная связь',x.ref_id)+info('Исторический ID',x.material_id)+(x.link_kind?info('Тип связи',x.link_kind):'');
 if(section==='offers')return '<strong>'+esc(x.supplier_name)+' · '+esc(x.variant_name)+'</strong>'+info('Артикул',x.supplier_sku)+info('Название поставщика',x.original_name)+info('Упаковка',x.factor?x.factor+' баз. ед. / '+x.purchase_unit:null)+info('Действует с',x.effective_from);
 if(section==='prices')return '<strong>'+esc(x.document_date)+' · '+esc(x.supplier_name)+'</strong>'+info('Цена за базовую единицу',x.price_numerator+' / '+x.price_denominator+' '+x.currency+' / '+x.base_unit)+info('Закупка',x.purchase_id);
 if(section==='proposals')return '<strong>'+esc(x.proposal_type)+'</strong>'+info('Статус',x.status)+info('Карточка',x.card_key)+info('Версия основания',x.base_revision);
 return '';
}
export function materialCatalogMarkup(state){
 const f=state.filters||{},busy=Boolean(state.loading),items=state.items||[],detail=state.detail;
 const disabled=busy?' disabled':'';
 const error=state.error?'<p class="error" role="alert">'+esc(state.error)+'</p>':'';
 if(detail){
  const m=detail.material;
  return '<section class="card" aria-label="Карточка материала"><div class="actions"><button type="button" data-mat-back>Назад к материалам</button></div>'+
   '<h2>'+esc(m.name)+'</h2>'+info('Канонический ID',m.material_id)+info('Базовая единица',m.base_unit)+fields.map(([k,t])=>info(t,m[k])).join('')+
   (detail.requestedId!==m.material_id?info('Запрошенный исторический ID',detail.requestedId):'')+
   '<p class="muted">Закупочные цены — история фактов, не актуальный рыночный прайс.</p>'+error+
   '<div class="actions" aria-label="Разделы материала">'+sections.map(([k,t])=>'<button type="button" data-mat-section="'+k+'" aria-pressed="'+String(detail.section===k)+'"'+disabled+'>'+t+'</button>').join('')+'</div>'+
   (busy?'<p role="status">Загрузка…</p>':'')+
   (detail.items.length?detail.items.map(x=>'<article class="estimator-source-card">'+row(detail.section,x)+'</article>').join(''):'<p class="muted">Нет записей в этом разделе.</p>')+
   (detail.nextCursor?'<button type="button" data-mat-detail-more'+disabled+'>Показать ещё</button>':'')+'</section>';
 }
 const field=(name,label)=>'<label>'+label+'<input name="'+name+'" value="'+esc(f[name]||'')+'" autocomplete="off" maxlength="120"></label>';
 return '<section class="card" aria-label="Каталог материалов"><h2>Материалы</h2>'+
  '<p class="muted">'+(state.authority==='CLEAN'?'Каталог: authority Clean.':'Каталог доступен для просмотра; запись закрыта до подтверждения authority.')+'</p>'+
  '<form id="materialCatalogSearch"><label>Название, альтернативное название или артикул<input name="q" value="'+esc(f.q||'')+'" maxlength="500" autocomplete="off" placeholder="Поиск материала"></label>'+
  '<details><summary>Фильтры</summary>'+field('system','Код системы')+field('category','Код категории')+field('manufacturing','Материал изготовления')+field('type','Тип изделия')+
  '<label>Статус<select name="status">'+[['active','Активные'],['archived','Архивные'],['all','Все']].map(([k,t])=>'<option value="'+k+'"'+((f.status||'active')===k?' selected':'')+'>'+t+'</option>').join('')+'</select></label></details>'+
  '<div class="actions"><button type="submit" class="primary"'+disabled+'>Найти</button><button type="button" data-mat-reload'+disabled+'>Обновить</button></div></form>'+
  error+(busy?'<p role="status">Загрузка…</p>':'')+
  (items.length?'<div class="estimator-card-grid">'+items.map(m=>'<button type="button" class="material-catalog-item" data-mat-open="'+esc(m.material_id)+'"'+disabled+'><span class="material-catalog-item-info"><strong>'+esc(m.name)+'</strong><span class="muted small">ID: '+val(m.material_id)+' · Единица: '+val(m.base_unit)+'</span>'+fields.filter(([k])=>m[k]).map(([k,t])=>'<span class="muted small">'+esc(t)+': '+val(m[k])+'</span>').join('')+'</span><span class="material-catalog-chevron" aria-hidden="true">›</span></button>').join('')+'</div>':
   (!busy&&state.loaded?'<p class="muted">Материалы не найдены.</p>':''))+
  (state.nextCursor?'<button type="button" data-mat-more'+disabled+'>Показать ещё</button>':'')+'</section>';
}
