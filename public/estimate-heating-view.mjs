// Heating V1: independent read-only preview; no network requests or estimate writer.
import {calculateHeatingDraft} from './estimate-heating-draft.mjs';
const cards=[['BAXI','BAXI'],['SEC','Радиатор промежуточный'],['SECL','Радиатор последний'],['PS','Полотенцесушитель']];
const option=(v,t)=>'<option value="'+v+'">'+t+'</option>';
const select=(name,label,opts)=>'<label>'+label+'<select name="'+name+'">'+opts.map(x=>option(...x)).join('')+'</select></label>';
const input=(name,label,value,decimal=false)=>'<label>'+label+'<input name="'+name+'" type="text" inputmode="'+(decimal?'decimal':'numeric')+'" value="'+value+'" maxlength="12"></label>';
const mounts=[['external','Наружный'],['hidden','Скрытый']];
const valves=[['ppr','ППР'],['metal','Металл']];
const remove='<button type="button" data-heat-remove>Удалить строку</button>';
export function heatingRowMarkup(kind){
 if(kind==='device')return '<div class="grid">'+select('cardKey','Прибор',cards)+input('quantity','Количество','1')+select('valves','Вентили',valves)+select('mount','Монтаж',mounts)+select('position','Положение полотенцесушителя',[['last','Последний'],['middle','Промежуточный']])+remove+'</div>';
 if(kind==='route')return '<div class="grid">'+select('diameter','Диаметр',[['20','Ø20'],['25','Ø25'],['32','Ø32']])+select('mount','Монтаж',mounts)+input('meters','Фактическая длина труб, м','0',true)+input('corners90','Повороты 90° на трубах','0')+input('corners45','Повороты 45° на трубах','0')+input('beams','Обходы балок на трубах','0')+remove+'</div>';
 if(kind==='collector')return '<div class="grid">'+input('outlets','Количество выходов','5')+remove+'</div>';
 throw Error('HEATING_ROW_KIND');
}
export function heatingDraftMarkup(){
 return '<details class="card"><summary><strong>Отопление — предварительный расчёт</strong></summary>'+
 '<p class="muted small">Черновой расчёт работ и количеств. Цены материалов, перенос и сохранение смет ещё недоступны.</p>'+
 '<form data-heat-form>'+select('tariff','Тариф',[['ECONOM','Эконом'],['STANDARD','Стандарт'],['PREMIUM','Премиум']])+
 '<h3>Приборы</h3><div data-heat-list="device"></div><button type="button" data-heat-add="device">+ Прибор</button>'+
 '<h3>Магистрали</h3><p class="muted small">Сумма фактических длин отдельных труб без длин из рецептов приборов. Обход пары труб = 2 обхода. Повороты обхода повторно не вводить.</p>'+
 '<div data-heat-list="route"></div><button type="button" data-heat-add="route">+ Участок</button>'+
 '<h3>Тёплый пол и стояки</h3><div class="grid">'+input('floorMeters','Тёплый пол, пог. м','0',true)+input('risers','Стояки, пар труб на этаж','0')+'</div>'+
 '<h3>Коллекторы</h3><div data-heat-list="collector"></div><button type="button" data-heat-add="collector">+ Коллектор</button>'+
 '<p class="muted small">Для коллектора пока рассчитываются только работы.</p>'+
 '<button type="submit" class="primary wide">Рассчитать отопление</button></form><div data-heat-result aria-live="polite"></div></details>';
}
function value(root,name){
 const node=root.querySelector('[name="'+name+'"]');
 if(!node)throw Error('HEATING_FIELD_MISSING');
 return String(node.value).trim();
}
function count(root,name){
 const v=value(root,name);
 if(!/^\d+$/.test(v))throw Error('HEATING_COUNT_INVALID');
 return Number(v);
}
export function readHeatingDraftForm(form){
 const rows=kind=>Array.from(form.querySelectorAll('[data-heat-row="'+kind+'"]'));
 return {tariff:value(form,'tariff'),
  devices:rows('device').map(r=>({cardKey:value(r,'cardKey'),quantity:count(r,'quantity'),valves:value(r,'valves'),mount:value(r,'mount'),position:value(r,'position')})),
  routes:rows('route').map(r=>({diameter:count(r,'diameter'),mount:value(r,'mount'),meters:value(r,'meters'),corners90:count(r,'corners90'),corners45:count(r,'corners45'),beams:count(r,'beams')})),
  collectors:rows('collector').map(r=>({outlets:count(r,'outlets')})),
  floorMeters:value(form,'floorMeters'),risers:count(form,'risers')};
}
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const num=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3}).format(n);
const workName=key=>cards.find(x=>x[0]===key)?.[1]??({UNDERFLOOR:'Тёплый пол',RISER:'Стояк',COLLECTOR:'Коллектор'})[key]??key;
export function heatingResultMarkup(result){
 if(result?.status!=='DRAFT_ONLY'||result.transferAllowed!==false)throw Error('HEATING_RESULT_INVALID');
 const works=result.groups.flatMap(g=>g.works);
 const rows=(data,render)=>data.length?data.map(render).join(''):'<p class="muted small">Нет позиций.</p>';
 return '<h3>Работы: '+num(result.laborAMD)+' AMD</h3>'+
 rows(works,x=>'<p>'+esc(workName(x.key))+' · '+num(x.quantity)+' '+esc(x.unit)+' × '+num(x.rateAMD)+' = '+num(x.totalAMD)+' AMD</p>')+
 '<h3>Материалы — '+result.materials.length+' позиций</h3>'+
 rows(result.materials,x=>'<p>'+esc(x.name)+' · '+num(x.quantity)+' '+esc(x.unit)+'</p>')+
 '<p class="muted small">Стоимость материалов не рассчитана. Не является готовой сметой; перенос недоступен.</p>';
}
export function mountHeatingDraft(root){
 root.innerHTML=heatingDraftMarkup();
 const form=root.querySelector('[data-heat-form]'),result=root.querySelector('[data-heat-result]');
 const clear=()=>{result.textContent='';};
 form.addEventListener('input',clear);form.addEventListener('change',clear);
 form.addEventListener('click',e=>{
  const add=e.target.closest('[data-heat-add]'),del=e.target.closest('[data-heat-remove]');
  if(add){
   const kind=add.dataset.heatAdd,list=form.querySelector('[data-heat-list="'+kind+'"]');
   if(list.children.length>=100){result.textContent='Не более 100 строк одного типа.';return;}
   const row=root.ownerDocument.createElement('article');row.className='plumbing-pick';row.dataset.heatRow=kind;row.innerHTML=heatingRowMarkup(kind);list.append(row);clear();
  }else if(del){del.closest('[data-heat-row]')?.remove();clear();}
 });
 form.addEventListener('submit',e=>{
  e.preventDefault();e.stopPropagation();clear();
  try{result.innerHTML=heatingResultMarkup(calculateHeatingDraft(readHeatingDraftForm(form)));}
  catch(error){result.textContent='Расчёт не выполнен. Проверь количество, метраж и выбранные варианты.';}
 });
}
