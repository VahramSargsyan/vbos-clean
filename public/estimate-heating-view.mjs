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

/* Combined wizard: UI-only, existing calculator and explicit draft boundary. */
const heatRoutes=[20,25,32].flatMap(diameter=>['external','hidden'].map(mount=>({diameter,mount,key:diameter+'_'+mount})));
const heatTariffs={ECONOM:'ECONOM',STANDARD_PLUS:'STANDARD',VIP:'PREMIUM'};
const defaultHeat=()=>({counts:{},floorMeters:'0',risers:0,collectors:0,routes:false});
const field=(n,l,v,decimal=false)=>input(n,l,esc(v??'0'),decimal);
const choice=(n,l,options,current)=>'<label>'+esc(l)+'<select name="'+n+'">'+options.map(([v,t])=>'<option value="'+esc(v)+'"'+(v===current?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
export function combinedHeatingSelectionMarkup(s=defaultHeat()){
 const rows=cards.map(([code,name])=>'<article class="plumbing-pick plumbing-pick-compact"><div class="plumbing-pick-row"><label for="heatQty_'+code+'"><strong>'+esc(name)+'</strong></label><div class="plumbing-qty-stepper"><button type="button" data-heat-step="-1" data-heat-code="'+code+'">−</button><input id="heatQty_'+code+'" name="heatQty_'+code+'" aria-label="Количество: '+esc(name)+'" type="number" min="0" max="50" step="1" inputmode="numeric" value="'+esc(s.counts?.[code]??0)+'"><button type="button" data-heat-step="1" data-heat-code="'+code+'">+</button></div></div></article>').join('');
 return '<div class="plumbing-pick-grid">'+rows+'</div><div class="grid">'+field('heatFloorMeters','Тёплый пол, пог. м',s.floorMeters,true)+field('heatRisers','Стояки, пары труб на этаж',s.risers)+field('heatCollectors','Коллекторы, шт.',s.collectors)+'</div><label class="plumbing-choice"><input type="checkbox" name="heatRoutes"'+(s.routes?' checked':'')+'> Добавить магистрали / только трассы</label>';
}
function heatCount(root,n,max){
 const v=value(root,n);
 if(!/^\d{1,5}$/.test(v)||Number(v)>max)throw Error('Неверное количество: '+n);
 return Number(v);
}
export function readCombinedHeatingSelection(form){
 const counts=Object.fromEntries(cards.map(([code])=>[code,heatCount(form,'heatQty_'+code,50)]));
 if(Object.values(counts).reduce((a,b)=>a+b,0)>100)throw Error('Не более 100 приборов отопления.');
 const floorMeters=value(form,'heatFloorMeters').replace(',','.');
 if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(floorMeters)||Number(floorMeters)>10000)throw Error('Тёплый пол: метраж от 0 до 10 000 м.');
 return {counts,floorMeters,risers:heatCount(form,'heatRisers',100),collectors:heatCount(form,'heatCollectors',100),routes:form.querySelector('[name="heatRoutes"]')?.checked===true};
}
export function hasCombinedHeating(s){return !!s&&(Object.values(s.counts??{}).some(n=>Number(n)>0)||Number(s.floorMeters)>0||Number(s.risers)>0||Number(s.collectors)>0||s.routes===true);}
export function combinedSelectionCount(s){return Object.values(s?.counts??{}).reduce((a,b)=>a+(Number(b)||0),0)+(Number(s?.collectors)||0);}
function deviceKeys(s){return cards.flatMap(([code,name])=>Array.from({length:Number(s.counts?.[code]??0)},(_,i)=>({code,name,index:i,key:code+'_'+i})));}
export function combinedHeatingConfigMarkup(s,c={}){
 const devices=deviceKeys(s).map(({code,name,index,key})=>{
  const p=c.devices?.[key]??{};
  return '<article class="plumbing-pick"><h3>'+esc(name)+' · '+(index+1)+'</h3><div class="grid">'+choice('hv_'+key,'Вентили',valves,p.valves??'ppr')+choice('hm_'+key,'Монтаж',mounts,p.mount??'external')+(code==='PS'?choice('hp_'+key,'Положение',[['last','Последний'],['middle','Промежуточный']],p.position??'last'):'')+'</div></article>';
 }).join('');
 const routes=heatRoutes.map(({diameter,mount,key})=>{
  const p=c.routes?.[key]??{};
  return '<article class="plumbing-pick"><h3>Ø'+diameter+' · '+(mount==='external'?'наружный':'скрытый')+'</h3><div class="grid">'+field('hl_'+key,'Фактическая длина труб, м',p.meters,true)+field('h90_'+key,'Повороты 90°',p.corners90)+field('h45_'+key,'Повороты 45°',p.corners45)+field('hb_'+key,'Обходы балок на трубах',p.beams)+'</div></article>';
 }).join('');
 const collectors=Array.from({length:Number(s.collectors??0)},(_,i)=>'<article class="plumbing-pick"><h3>Коллектор '+(i+1)+'</h3>'+field('hc_'+i,'Количество выходов',c.collectors?.[i]??'5')+'</article>').join('');
 return '<h3>Отопление · комплектация</h3><div class="plumbing-pick-grid">'+devices+'</div>'+collectors+'<details'+(s.routes||heatRoutes.some(({key})=>Number(c.routes?.[key]?.meters)>0)?' open':'')+'><summary><strong>Магистрали по диаметрам</strong></summary><p class="muted small">Фактические длины каждой трубы без длин из рецептов приборов. Обход пары труб — 2 обхода, его повороты повторно не вводить.</p><div class="plumbing-pick-grid">'+routes+'</div></details><p class="muted small">Тёплый пол: '+esc(s.floorMeters)+' м · стояки: '+esc(s.risers)+' пар. Коллекторы — пока только работы.</p>';
}
export function readCombinedHeatingConfig(form,s){
 const devices={},routes={},collectors=[];
 for(const {code,key} of deviceKeys(s))devices[key]={valves:value(form,'hv_'+key),mount:value(form,'hm_'+key),...(code==='PS'?{position:value(form,'hp_'+key)}:{})};
 for(const {key} of heatRoutes)routes[key]={meters:value(form,'hl_'+key),corners90:value(form,'h90_'+key),corners45:value(form,'h45_'+key),beams:value(form,'hb_'+key)};
 for(let i=0;i<Number(s.collectors??0);i++)collectors.push(value(form,'hc_'+i));
 return {devices,routes,collectors};
}
function strictHeatCount(v){if(!/^\d{1,5}$/.test(String(v)))throw Error('Неверное количество отопления.');return Number(v);}
export function calculateCombinedHeating(s,c,tariff,includeMaterials=true){
 if(!hasCombinedHeating(s))return null;
 if(!Object.hasOwn(heatTariffs,tariff))throw Error('Неверный общий тариф.');
 const devices=deviceKeys(s).map(({code,key})=>({cardKey:code,quantity:1,...c.devices[key]}));
 const routes=heatRoutes.map(({key,diameter,mount})=>{const r=c.routes[key];return {diameter,mount,meters:r.meters,corners90:strictHeatCount(r.corners90),corners45:strictHeatCount(r.corners45),beams:strictHeatCount(r.beams)};});
 const collectors=c.collectors.map(outlets=>({outlets:strictHeatCount(outlets)}));
 const result=calculateHeatingDraft({tariff:heatTariffs[tariff],devices,routes,collectors,floorMeters:s.floorMeters,risers:s.risers});
 if(!result.groups.length)throw Error('Укажи объём отопления или длину магистралей.');
 return {...result,materialsRequested:includeMaterials!==false,materials:includeMaterials===false?[]:result.materials};
}
export function combinedHeatingResultMarkup(heat,p=null,priced=null){
 if(heat?.status!=='DRAFT_ONLY'||heat.transferAllowed!==false)throw Error('HEATING_RESULT_INVALID');
 const pw=Number(priced?.totals?.laborKnownAMD??p?.laborReferenceAMD??0);
 const pm=Number(priced?.totals?.materialsKnownAMD??p?.materialsKnownAMD??p?.extraMaterialsAMD??0);
 return '<section class="plumbing-special-fields" aria-label="Общий предварительный итог"><h3>Единый расчёт · предварительно</h3><p>Работы сантехники: '+num(pw)+' AMD</p><p>Работы отопления: '+num(heat.laborAMD)+' AMD</p><p><strong>Всего известная стоимость работ: '+num(pw+heat.laborAMD)+' AMD</strong></p><p>Известная стоимость материалов сантехники: '+num(pm)+' AMD</p><p class="muted small">Материалы отопления пока без цен. Ведомости показаны раздельно до проверки канонических ID. Это неполный итог, не окончательная смета. Общий тариф выбран; отопление пока использует согласованные черновые ставки.</p>'+heatingResultMarkup(heat)+(heat.materialsRequested===false?'<p>Материалы исключены по выбору.</p>':'')+'<p class="error" role="status">Перенос и сохранение комбинированного расчёта ещё недоступны.</p></section>';
}
