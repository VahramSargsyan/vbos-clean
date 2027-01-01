// MAT-01 compact owner forms. No direct network or authority activation.
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const input=(name,label,value='',attrs='')=>'<label>'+esc(label)+'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>';
const select=(name,label,choices,value='')=>'<label>'+esc(label)+'<select name="'+name+'">'+choices.map(([k,t])=>'<option value="'+esc(k)+'"'+(String(k)===String(value)?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
const check=(name,label)=>'<label class="catalog-confirm"><input type="checkbox" name="'+name+'" required> '+esc(label)+'</label>';
const money=(name,label,required=false)=>input(name,label,'','inputmode="decimal" '+(required?'required':''));
const modes=[['material_create','Новый материал'],['material_update','Редактировать материал'],['alias_add','Новое название'],['spec_add','Характеристика'],['supplier_create','Поставщик'],['manufacturer_create','Производитель'],['variant_create','Вариант изделия'],['offer_create','Артикул поставщика'],['pack_add','Упаковка'],['purchase','Закупка'],['duplicate','Предложить объединение ID'],['proposals','Предложения AI']];
const labels={systemCode:'Система',categoryCode:'Категория',productType:'Тип',manufacturingMaterial:'Материал изготовления'};
const columns={systemCode:'system_code',categoryCode:'category_code',productType:'product_type',manufacturingMaterial:'manufacturing_material'};
const optional=v=>v==null||String(v).trim()===''?null:String(v).trim();
function classification(m){return Object.keys(labels).map(k=>input(k,labels[k],m?.[columns[k]]??'','maxlength="120"')).join('');}
function picker(kind,label,name,value,options=[]){
 return input(name,label,value,'required maxlength="120"')+'<button type="button" data-mat-picker="'+kind+'" data-mat-field="'+name+'">Найти ID</button>'+
 (options.length?'<p class="muted small">Выбери из результатов поиска ниже.</p>':'');
}
function purchaseLine(i,m={}){
 return '<article class="estimator-source-card" data-mat-purchase-line="'+i+'"><h3>Позиция '+(i+1)+'</h3>'+
 picker('materials','ID материала','materialId_'+i,m.materialId)+input('originalName_'+i,'Название в документе',m.originalName,'required maxlength="500"')+
 input('purchaseUnit_'+i,'Единица закупки',m.purchaseUnit,'required maxlength="30"')+money('quantity_'+i,'Количество',true)+
 input('offerId_'+i,'ID предложения (для упаковки)',m.offerId,'maxlength="120"')+ '<button type="button" data-mat-picker="offers" data-mat-field="offerId_'+i+'">Найти артикул</button>'+
 input('packRevision_'+i,'Версия упаковки',m.packRevision,'inputmode="numeric"')+
 money('unitPrice_'+i,'Цена за единицу')+money('discount_'+i,'Скидка строки')+money('tax_'+i,'Налог строки')+
 select('taxTreatment_'+i,'Учет налога',[['UNKNOWN','Не указано'],['NONE','Без налога'],['INCLUDED','Включён'],['ADDED','Добавлен']],'UNKNOWN')+
 money('lineTotal_'+i,'Итог строки',true)+'</article>';
}
export function ownerFormsMarkup(state){
 const editor=state.editor;
 if(!editor)return '';
 const m=editor.material||{},mode=editor.mode,v=editor.values||{},busy=state.saving?' disabled':'';
 if(mode==='proposals'){
  const rows=editor.proposals||[];
  return '<section class="card"><h2>Предложения к рассмотрению</h2><p class="muted">Запись только после проверки точного содержания. Нормы требуют доказательств выполненной работы.</p>'+
   rows.map(p=>'<article class="estimator-source-card"><strong>'+esc(p.label)+'</strong><p>'+esc(p.evidence_ref)+'</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(p.payload,null,2))+'</pre>'+
   '<button type="button" data-mat-review="proposal_apply" data-mat-proposal="'+esc(p.proposal_id)+'"'+busy+'>Подтвердить и применить</button>'+
   '<button type="button" data-mat-review="proposal_reject" data-mat-proposal="'+esc(p.proposal_id)+'"'+busy+'>Отклонить</button></article>').join('')+
   (!rows.length?'<p>Нет открытых предложений.</p>':'')+(editor.nextCursor?'<button type="button" data-mat-proposal-more'+busy+'>Ещё</button>':'')+
   '<button type="button" data-mat-editor-close'+busy+'>Назад</button></section>';
 }
 let body='';
 if(mode==='material_create')body=input('name','Название','','required maxlength="500"')+input('baseUnit','Базовая единица','','required maxlength="30"')+classification(null)+input('distinctReason','Причина, если похожий материал отличается');
 if(mode==='material_update')body=input('name','Название',m.name,'required maxlength="500"')+classification(m)+input('distinctReason','Причина отличия при совпадении названия');
 if(mode==='alias_add')body=input('name','Альтернативное название','','required maxlength="500"')+select('languageCode','Язык',[['','Не указан'],['ru','Русский'],['hy','Հայերեն'],['en','English']]);
 if(mode==='spec_add')body=input('attributeKey','Код характеристики','','required placeholder="DIAMETER"')+select('attributeType','Тип',[['number','Число'],['text','Текст'],['boolean','Да / нет']])+input('attributeUnit','Единица')+select('confidence','Достоверность',[['confirmed','Подтверждено'],['proposed','Предложение'],['unknown','Неизвестно']])+input('attributeValue','Значение (для Да/нет: true/false)')+input('attributeEvidence','Источник характеристики');
 if(mode==='supplier_create'||mode==='manufacturer_create')body=input('name','Название','','required maxlength="500"')+(mode==='supplier_create'?input('externalIdentity','Внешний идентификатор'):'')+input('distinctReason','Причина отличия при совпадении названия');
 if(mode==='variant_create')body=input('name','Название варианта','','required')+input('manufacturerId','ID производителя')+'<button type="button" data-mat-picker="manufacturers" data-mat-field="manufacturerId">Найти производителя</button>'+input('manufacturerCode','Код производителя')+input('barcode','Штрихкод');
 if(mode==='offer_create')body=picker('variants','ID варианта','variantId')+picker('suppliers','ID поставщика','supplierId')+input('sku','Артикул')+input('originalName','Название поставщика','','required')+input('barcode','Штрихкод');
 if(mode==='pack_add')body=picker('offers','ID предложения','offerId')+input('expectedRevision','Текущая версия (0 для первой)','0','required inputmode="numeric"')+input('purchaseUnit','Единица упаковки','','required')+money('factor','Количество базовых единиц',true)+input('effectiveFrom','Действует с','','required type="date"');
 if(mode==='duplicate')body=picker('materials','Канонический ID назначения','otherMaterialId')+input('targetRevision','Версия назначения','','required inputmode="numeric"')+input('reason','Почему это тот же материал','','required maxlength="500"');
 if(mode==='purchase')body=picker('suppliers','ID поставщика','supplierId')+input('date','Дата','','required type="date"')+input('number','Номер документа')+input('currency','Валюта','AMD','required maxlength="3"')+money('total','Итог документа',true)+
  '<label>Документ для SHA-256 (файл не отправляется)<input name="evidenceFile" type="file"></label>'+input('evidenceSha256','SHA-256 оригинала','','pattern="[a-f0-9]{64}"')+
  Array.from({length:editor.lineCount||1},(_,i)=>purchaseLine(i,i===0&&m.material_id?{materialId:m.material_id,originalName:m.name,purchaseUnit:m.base_unit}:{})).join('')+
  '<button type="button" data-mat-purchase-add>+ Строка</button>'+check('confirmed','Проверены документ, материалы, упаковки и итог. Зарегистрировать только закупку, без финансов и склада.');
 const title=modes.find(x=>x[0]===mode)?.[1]||mode;
 const pickerMarkup=editor.picker?'<section class="card"><h3>Поиск ID</h3><label>Запрос<input id="matPickerQuery" value="'+esc(editor.picker.q||'')+'"></label><button type="button" data-mat-picker-search>Найти</button>'+
  (editor.picker.items||[]).map(x=>'<button type="button" data-mat-picker-choice="'+esc(x.id)+'">'+esc(x.label)+' · '+esc(x.id)+'</button>').join('')+
  (editor.picker.nextCursor?'<button type="button" data-mat-picker-more>Ещё</button>':'')+'<button type="button" data-mat-picker-close>Закрыть поиск</button></section>':'';
 return '<section class="card" aria-label="'+esc(title)+'"><h2>'+esc(title)+'</h2>'+(m.material_id?'<p>'+esc(m.name)+' · '+esc(m.material_id)+'</p>':'')+
  (state.error?'<p role="alert" class="error">'+esc(state.error)+'</p>':'')+
  '<form id="materialOwnerForm">'+body+(mode==='purchase'?'':input('evidenceRef','Основание / источник','','required maxlength="500"')+check('confirmed','Подтверждаю изменение каталога'))+
  '<div class="actions"><button type="submit" class="primary"'+busy+'>Проверить и сохранить</button><button type="button" data-mat-editor-close'+busy+'>Отмена</button></div></form>'+pickerMarkup+'</section>';
}
export function ownerToolbarMarkup(state){
 if(state.authority!=='CLEAN'||state.editor)return '';
 const m=state.detail?.material;
 const available=m?['material_update','alias_add','spec_add','variant_create','offer_create','pack_add','purchase','duplicate','proposals']:['material_create','supplier_create','manufacturer_create','offer_create','pack_add','purchase','proposals'];
 return '<section class="card"><div class="actions">'+modes.filter(([k])=>available.includes(k)).map(([k,t])=>'<button type="button" data-mat-editor="'+k+'">'+esc(t)+'</button>').join('')+'</div></section>';
}
export function ownerFormPayload(mode,v,m,lineCount=1){
 if(v.confirmed!=='on')throw Error('Требуется подтверждение владельца.');
 const p={evidenceRef:v.evidenceRef};
 if(m?.material_id){p.materialId=m.material_id;p.revision=m.revision;}
 if(['material_create','material_update'].includes(mode)){
  p.name=v.name;for(const k of Object.keys(labels))p[k]=optional(v[k]);p.distinctReason=optional(v.distinctReason);
  if(mode==='material_create')p.baseUnit=v.baseUnit;
 }else if(mode==='alias_add'){p.name=v.name;p.languageCode=optional(v.languageCode);}
 else if(mode==='spec_add'){
  const confidence=v.confidence,type=v.attributeType;
  let value=confidence==='unknown'?null:v.attributeValue;
  if(type==='boolean'&&value!==null){if(!['true','false'].includes(value))throw Error('Введите true или false.');value=value==='true';}
  p.attributes=[{key:v.attributeKey,type,unit:v.attributeUnit||'',confidence,value,evidenceRef:confidence==='unknown'?null:v.attributeEvidence}];
 }else if(mode==='supplier_create'||mode==='manufacturer_create'){p.name=v.name;p.externalIdentity=optional(v.externalIdentity);p.distinctReason=optional(v.distinctReason);}
 else if(mode==='variant_create'){p.name=v.name;p.manufacturerId=optional(v.manufacturerId);p.manufacturerCode=optional(v.manufacturerCode);p.barcode=optional(v.barcode);}
 else if(mode==='offer_create'){p.variantId=v.variantId;p.supplierId=v.supplierId;p.sku=optional(v.sku);p.originalName=v.originalName;p.barcode=optional(v.barcode);}
 else if(mode==='pack_add'){p.offerId=v.offerId;p.expectedRevision=Number(v.expectedRevision);p.purchaseUnit=v.purchaseUnit;p.factor=v.factor;p.effectiveFrom=v.effectiveFrom;}
 else if(mode==='duplicate'){return {proposalType:'DUPLICATE',materialId:m.material_id,baseRevision:m.revision,payload:{otherMaterialId:v.otherMaterialId,targetRevision:Number(v.targetRevision),reason:v.reason},evidenceRef:v.evidenceRef};}
 else if(mode==='purchase'){
  const lines=Array.from({length:lineCount},(_,i)=>({position:i+1,materialId:v['materialId_'+i],originalName:v['originalName_'+i],purchaseUnit:v['purchaseUnit_'+i],quantity:v['quantity_'+i],unitPrice:optional(v['unitPrice_'+i]),discount:optional(v['discount_'+i]),tax:optional(v['tax_'+i]),taxTreatment:v['taxTreatment_'+i],lineTotal:v['lineTotal_'+i],offerId:optional(v['offerId_'+i]),packRevision:optional(v['packRevision_'+i])===null?null:Number(v['packRevision_'+i])}));
  return {supplierId:v.supplierId,date:v.date,number:optional(v.number),currency:v.currency,total:v.total,evidenceSha256:v.evidenceSha256,lines};
 }else throw Error('Неизвестная операция.');
 return p;
}
