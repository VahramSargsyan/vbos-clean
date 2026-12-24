import {CLIENT_RESULT_SECTIONS,defaultClientExportSections,serializeClientEstimateCsv} from './estimate-client-export.mjs';
// Heating V1: independent read-only preview; no network requests or estimate writer.
import {calculateHeatingDraft} from './estimate-heating-draft.mjs';
import {magistralAccessories} from './estimate-magistrals.mjs';
import {pricebookProfile,pricebookRule,resolveEstimatorUnitPrice,HEATING_RATE_RULES} from './estimate-pricebook.mjs';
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
 '<p class="muted small">Для каждого коллектора рассчитывается стандартный комплект материалов.</p>'+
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
 '<p class="muted small">Стоимость материалов не рассчитана в этом перечне. Не является готовой сметой; перенос недоступен.</p>';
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
 const row=(code,name,unit,fieldName,value,max,decimal=false)=>{
  const v=value??0,selected=Number(String(v).replace(',','.'))>0;
  return '<article class="plumbing-pick plumbing-pick-compact'+(decimal?' estimator-floor-pick':'')+'" data-heat-row-pick="'+code+'"><div class="plumbing-pick-row">'+
   '<label class="plumbing-choice"><input type="checkbox" data-heat-pick aria-label="Выбрать: '+esc(name)+'"'+(selected?' checked':'')+'><span class="estimator-pick-name"><strong>'+esc(name)+'</strong><small>'+esc(unit)+'</small></span></label>'+
   '<div class="plumbing-qty-stepper" role="group" aria-label="Количество: '+esc(name)+'">'+
   '<button type="button" data-heat-step="-1" data-heat-code="'+code+'" aria-label="Уменьшить: '+esc(name)+'">−</button>'+
   '<input id="'+fieldName+'" name="'+fieldName+'" data-heat-value aria-label="Количество: '+esc(name)+'" '+(decimal?'type="text" inputmode="decimal" maxlength="9"':'type="number" min="0" max="'+max+'" step="1" inputmode="numeric"')+' value="'+esc(v)+'">'+
   '<button type="button" data-heat-step="1" data-heat-code="'+code+'" aria-label="Увеличить: '+esc(name)+'">+</button></div></div></article>';
 };
 const names={BAXI:'Газовый котёл (BAXI)',SEC:'Радиатор настенный',SECL:'Радиатор — последняя точка',PS:'Полотенцесушитель'};
 const devices=cards.map(([code])=>row(code,names[code],'шт','heatQty_'+code,s.counts?.[code],50)).join('');
 return '<div class="plumbing-pick-grid estimator-heating-list">'+devices+row('COLLECTOR','Коллектор','шт','heatCollectors',s.collectors,100)+row('FLOOR','Тёплый пол','пог. м','heatFloorMeters',s.floorMeters,10000,true)+row('RISER','Стояки отопления','пара труб / этаж','heatRisers',s.risers,100)+'</div>';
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
 return {counts,floorMeters,risers:heatCount(form,'heatRisers',100),collectors:heatCount(form,'heatCollectors',100),routes:false};
}
export function hasCombinedHeating(s){return !!s&&(Object.values(s.counts??{}).some(n=>Number(n)>0)||Number(s.floorMeters)>0||Number(s.risers)>0||Number(s.collectors)>0||s.routes===true);}
export function combinedSelectionCount(s){return Object.values(s?.counts??{}).reduce((a,b)=>a+(Number(b)||0),0)+(Number(s?.collectors)||0);}
function deviceKeys(s){return cards.flatMap(([code,name])=>Array.from({length:Number(s.counts?.[code]??0)},(_,i)=>({code,name,index:i,key:code+'_'+i})));}
// Presentation adapter only. The canonical six route keys and per-device records are unchanged.
const routeFields=['meters','corners90','corners45','beams'];
const routeEntered=r=>routeFields.some(k=>String(r?.[k]??'0').trim()!==''&&Number(String(r?.[k]??'0').replace(',','.'))!==0);
const zeroRoute=()=>({meters:'0',corners90:'0',corners45:'0',beams:'0'});
function heatingFormDefaults(s,c){
 const existing=deviceKeys(s).map(({key})=>c.devices?.[key]).filter(Boolean);
 const occupied=heatRoutes.filter(({key})=>routeEntered(c.routes?.[key]));
 const valveTypes=new Set(existing.map(x=>x.valves).filter(Boolean));
 const mountTypes=new Set([...existing.map(x=>x.mount),...occupied.map(x=>x.mount)].filter(Boolean));
 return {valves:[...valveTypes][0]??'ppr',mount:[...mountTypes][0]??'external',mixed:valveTypes.size>1||mountTypes.size>1};
}
export function combinedHeatingConfigMarkup(s,c={}, {unified=false,roomAssignment=null}={}){
 s=s??defaultHeat();
 const common=heatingFormDefaults(s,c);
 const legacy=common.mixed;
 const devices=deviceKeys(s).filter(({code})=>legacy||code==='PS'||roomAssignment).map(({code,name,index,key})=>{
  const p=c.devices?.[key]??{};
  return '<article class="heating-config-block"><h4>'+esc(name)+' · '+(index+1)+'</h4>'+(roomAssignment?roomAssignment('heat:'+key):'')+
   (legacy?choice('hv_'+key,'Вентили',valves,p.valves??common.valves)+choice('hm_'+key,'Монтаж',mounts,p.mount??common.mount):'')+
   (code==='PS'?choice('hp_'+key,'Положение',[['last','Последний'],['middle','Промежуточный']],p.position??'last'):'')+'</article>';
 }).join('');
 const routeInputs=(key,p)=>field('hl_'+key,'Фактическая длина труб, м',p?.meters,true)+field('h90_'+key,'Повороты 90°',p?.corners90)+field('h45_'+key,'Повороты 45°',p?.corners45)+field('hb_'+key,'Обходы балок',p?.beams);
 const routes=[20,25,32].map(diameter=>{
  const body=legacy?mounts.map(([mount,label])=>'<div class="heating-legacy-route"><h5>'+label+'</h5>'+routeInputs(diameter+'_'+mount,c.routes?.[diameter+'_'+mount])+'</div>').join(''):routeInputs(String(diameter),c.routes?.[diameter+'_'+common.mount]);
  return '<article class="heating-config-block" data-heating-diameter="'+diameter+'"><h4>Ø'+diameter+'</h4>'+body+'</article>';
 }).join('');
 const collectors=Array.from({length:Number(s.collectors??0)},(_,i)=>'<article class="heating-config-block"><h4>Коллектор '+(i+1)+'</h4>'+(roomAssignment?roomAssignment('collector:'+i):'')+field('hc_'+i,'Количество выходов',c.collectors?.[i]??'5')+'</article>').join('');
 const parameters=legacy?'<p class="muted small" data-heating-legacy>Сохранённые индивидуальные варианты: исходные вентили и монтаж сохранены без автоматического объединения.</p>':'<div class="heating-common">'+choice('heatSystemValves','Вентили',valves,common.valves)+choice('heatSystemMount','Монтаж',mounts,common.mount)+'</div>';
 return '<section class="heating-system-config" data-heating-config><h3>Отопление · комплектация</h3>'+parameters+devices+collectors+(roomAssignment&&Number(s.floorMeters)>0?'<article class="heating-config-block"><h4>Тёплый пол</h4>'+roomAssignment('floor')+'</article>':'')+(roomAssignment&&Number(s.risers)>0?'<article class="heating-config-block"><h4>Стояки отопления</h4>'+roomAssignment('risers')+'</article>':'')+(unified?'':'<h3>Магистрали по диаметрам</h3><p class="muted small">Фактические длины каждой трубы без длин из рецептов приборов. Обход пары труб — 2 обхода, его повороты повторно не вводить.</p><div class="heating-route-grid">'+routes+'</div>')+'<p class="muted small">Тёплый пол: '+esc(s.floorMeters)+' м · стояки: '+esc(s.risers)+' пар. Коллекторы: стандартный комплект на каждый узел. Указывай отдельно только дополнительную длину трасс, без 6 м трубы из комплекта каждого коллектора. BAXI сохраняет собственный рецепт; исключения корректируются в черновике.</p></section>';
}
export function readCombinedHeatingConfig(form,s,{unified=false}={}){
 s=s??defaultHeat();
 const devices={},routes={},collectors=[];
 const common=form.querySelector('[name="heatSystemMount"]');
 const mount=common?value(form,'heatSystemMount'):null,valve=common?value(form,'heatSystemValves'):null;
 if(common&&(!mounts.some(([v])=>v===mount)||!valves.some(([v])=>v===valve)))throw Error('Неверные общие параметры отопления.');
 for(const {code,key} of deviceKeys(s))devices[key]={valves:common?valve:value(form,'hv_'+key),mount:common?mount:value(form,'hm_'+key),...(code==='PS'?{position:value(form,'hp_'+key)}:{})};
 for(const {key,diameter,mount:routeMount} of heatRoutes){
  const suffix=common?String(diameter):key;
  routes[key]=unified||common&&routeMount!==mount?zeroRoute():{meters:value(form,'hl_'+suffix).replace(',','.'),corners90:value(form,'h90_'+suffix),corners45:value(form,'h45_'+suffix),beams:value(form,'hb_'+suffix)};
 }
 for(let i=0;i<Number(s.collectors??0);i++)collectors.push(value(form,'hc_'+i));
 return {devices,routes,collectors};
}
function strictHeatCount(v){if(!/^\d{1,5}$/.test(String(v)))throw Error('Неверное количество отопления.');return Number(v);}
// Empty heating projection permits the same canonical quote writer for plumbing mains only.
export function emptyHeatingProjection(tariff,pricebook){return {status:'DRAFT_ONLY',transferAllowed:false,groups:[],materials:[],tariffProfile:pricebookProfile(pricebook,tariff),materialsRequested:true};}
export function calculateCombinedHeating(s,c,tariff,includeMaterials=true,pricebook=null,heatingRecipes=[]){
 if(!hasCombinedHeating(s))return null;
 if(!Object.hasOwn(heatTariffs,tariff))throw Error('Неверный общий тариф.');
 const devices=deviceKeys(s).map(({code,key})=>({cardKey:code,quantity:1,...c.devices[key]}));
 const routes=heatRoutes.map(({key,diameter,mount})=>{const r=c.routes[key];return {diameter,mount,meters:r.meters,corners90:strictHeatCount(r.corners90),corners45:strictHeatCount(r.corners45),beams:strictHeatCount(r.beams)};});
 const collectors=c.collectors.map(outlets=>({outlets:strictHeatCount(outlets)}));
 // Calculate approved Economy norms once, then reuse the canonical common tariff profile.
 const result=calculateHeatingDraft({tariff:'ECONOM',devices,routes,collectors,floorMeters:s.floorMeters,risers:s.risers,heatingRecipes});
 if(!result.groups.length)throw Error('Укажи объём отопления или длину магистралей.');
 const profile=pricebookProfile(pricebook,tariff);
 const groups=result.groups.map(g=>({...g,works:g.works.map(w=>{
  const base=w.rateAMD;
  const action={SEC:'HEATING_RADIATOR',SECL:'HEATING_RADIATOR',PS:'HEATING_TOWEL',UNDERFLOOR:'HEATING_FLOOR',RISER:'HEATING_RISER'}[w.key];
  const resolve=(actionType,legacyEconomy,cardKey='')=>resolveEstimatorUnitPrice(pricebook,{actionType,cardKey,tariff,legacyEconomy,legacyPriceMode:'HEATING_APPROVED_DRAFT_BASE'});
  let resolved=w.key==='BAXI'?resolve('FIXTURE_INSTALL',base,'BAXI'):action?resolve(action,base):null;
  if(w.key==='COLLECTOR'){
   const extra=(base-25000)/5000;
   const baseRule=pricebookRule(pricebook,'HEATING_COLLECTOR_BASE'),extraRule=pricebookRule(pricebook,'HEATING_COLLECTOR_EXTRA');
   // Preserve prior whole-node rounding when neither relevant component has an owner rule.
   if(baseRule?.economyBaseAMD!=null||(extra>0&&extraRule?.economyBaseAMD!=null)){
    const fixed=resolve('HEATING_COLLECTOR_BASE',25000),perOutlet=resolve('HEATING_COLLECTOR_EXTRA',5000);
    resolved={price:String(Number(fixed.price)+extra*Number(perOutlet.price)),origin:'OWNER_PRICEBOOK'};
   }
  }
  const rate=resolved?Number(resolved.price):profile.tariffCode==='ECONOM'?base:Math.round(base*profile.multiplier/profile.roundingStep)*profile.roundingStep;
  const totalAMD=Math.round(w.quantity*rate);
  if(!Number.isSafeInteger(rate)||rate<0||rate>1000000000||!Number.isSafeInteger(totalAMD))throw Error('HEATING_PRICE_INVALID');
  return {...w,rateAMD:rate,totalAMD,economyBaseAMD:base,priceOrigin:resolved?.configured===false&&w.key!=='BAXI'?'HEATING_APPROVED_DRAFT_BASE':resolved?.origin??'HEATING_APPROVED_DRAFT_BASE',profileRevision:profile.revision};
 })}));
 const laborAMD=groups.flatMap(g=>g.works).reduce((sum,w)=>sum+w.totalAMD,0);
 if(!Number.isSafeInteger(laborAMD))throw Error('HEATING_TOTAL_INVALID');
 return {...result,tariff:heatTariffs[tariff],sharedTariff:profile.tariffCode,tariffProfile:profile,groups,laborAMD,materialsRequested:includeMaterials!==false,materials:includeMaterials===false?[]:result.materials};
}
export function combinedHeatingResultMarkup(heat,p=null,priced=null,rawLines=[],snapshot=null){
 if(heat?.status!=='DRAFT_ONLY'||heat.transferAllowed!==false)throw Error('HEATING_RESULT_INVALID');
 const pw=Number(priced?.totals?.laborKnownAMD??p?.laborReferenceAMD??0);
 const pm=Number(priced?.totals?.materialsKnownAMD??p?.materialsKnownAMD??p?.extraMaterialsAMD??0);
 return '<section class="plumbing-special-fields" aria-label="Общий предварительный итог"><h3>Единый расчёт · предварительно</h3><p>Работы сантехники: '+num(pw)+' AMD</p><p>Работы отопления: '+num(heat.laborAMD)+' AMD</p><p><strong>Всего известная стоимость работ: '+num(pw+heat.laborAMD)+' AMD</strong></p><p>Известная стоимость материалов сантехники: '+num(pm)+' AMD</p><p class="muted small">Это неполный итог, не окончательная смета. Общий профиль тарифа и настроенные расценки отопления применены. Если цена не настроена, используются согласованные базовые нормы.</p>'+heatingResultMarkup(heat)+(snapshot?consolidatedMaterialMarkup(heat,priced?.lines??rawLines,snapshot):'<p class="muted small">Единая ведомость пока не подтверждена.</p>')+(heat.materialsRequested===false?'<p>Материалы исключены по выбору.</p>':'')+'<p class="error" role="status">Перенос и сохранение комбинированного расчёта ещё недоступны.</p></section>';
}

/* Read-only combined material projection. Reconciled spelling candidates are pinned
 * to exact current ID/name/unit, never guessed from similar names or prices.
 * Source: PR #48 comments 7530257538 and 7544990955 (owner-approved choices).
 * Remaining unspecified labels stay unresolved. */
const heatingCandidates=[
 ['Угольник 20×20 90°','0019','Угольник Ø20 90°','шт'],
 ['Угольник 20×20 45°','0047','Угольник 20 20 45°','шт'],
 ['Угольник 25×25 90°','0050','Угольник 25 25 90°','шт'],
 ['Угольник 25×25 45°','0051','Угольник 25 25 45°','шт'],
 ['Тройник 25×25×25','0043','Тройник 25 25 25','шт'],
 ['Тройник 25×20×25','0044','Тройник 25 20 25','шт'],
 ['Труба 20','0005','Труба Ø20','м'],
 ['Переход 25×20','0045','Переход 25 20 ППР','шт'],
 ['Прямой переход 20×20 ППР–НР','0042','Переход 20 20 ППР НР','шт'],
 ['Переход 20×20 ППР–НР','0042','Переход 20 20 ППР НР','шт'],
 ['Прямой переход 25×25 ППР–НР','0049','Переход 25 25 ППР НР','шт'],
 ['Фильтр 20','0024','Фильтр Ø20','шт'],
 ["Труба 25","0052","Труба 25 ППР Henco с фольгой","м"],
 ["Фильтр 25","0057","Фильтр 25 25 ВР ВР","шт"],
 ["Вентиль 20×20 ВР–ВР","0023","Вентиль Ø20 ВР","шт"],
 ["Вентиль 25×25 ВР–ВР","0056","Вентиль джакомини 25 25 ВР ВР","шт"],
 ["Комплект радиатора","0068","Комплект крепления радиаторов 20","шт"],
 ["Американка 20×20 ППР–ВР гайковая","0027","Американка Ø20","шт"],
 ["Американка 25×25 ППР–ВР гайковая","0030","Американка 25 25 ППР ВР","шт"]
];
const exactNewNames=new Set(['Газовый шланг 60 см','Переход бронзовый 25×20 ВР–НР','Клипса 20','Клипса 25','Клипса 32','Дюбель-гвоздь 6×37','Шайба 20','Перо 8','Труба 32','Угольник 32×32 90°','Угольник 32×32 45°','Перфолента','Американка 32×32 ППР–ВР гайковая','Бачок 32','Вентиль ППР 32','Тройник 32×32×32','Вентиль ППР 20','Вентиль ППР 25',"Вентиль 20×20 ВР–НР","Вентиль 25×25 ВР–НР","Американка 20×20 ВР–НР","Американка 25×25 ВР–НР"]);
// The only unresolved identities allowed in an internal draft: owner-approved BAXI placeholders.
export const pendingBaxiQuoteKey=key=>['Адаптер (уточнить)','Вилка для котла'].some(name=>key==='M:'+JSON.stringify(['heating','UNRESOLVED',name,'шт']));
export function isPendingBaxiMaterial(r){
 const key=r?.key??r?.quoteKey;
 return pendingBaxiQuoteKey(key)&&r.materialId===null&&r.manual===false&&r.unit==='шт'&&
  key==='M:'+JSON.stringify(['heating','UNRESOLVED',r.description??r.name,r.unit])&&
  /^0(?:\.0{1,3})?$/.test(String(r.plumbingQuantity))&&Number(r.heatingQuantity)>0;
}
const materialIdPattern=/^MAT-\d{4}-\d{4,12}$/;
const materialKey=(name,unit)=>JSON.stringify([name,unit]);
function materialMilli(v){
 const s=String(v);if(!/^\d{1,9}(?:\.\d{1,3})?$/.test(s))throw Error('COMBINED_MATERIAL_QUANTITY_INVALID');
 const [w,f='']=s.split('.'),n=BigInt(w)*1000n+BigInt(f.padEnd(3,'0'));
 if(n<=0n)throw Error('COMBINED_MATERIAL_QUANTITY_INVALID');return n;
}
function materialPrice(v){
 if(v===null||v===undefined||v==='')return null;
 const s=String(v);return /^(0|[1-9]\d{0,9})$/.test(s)&&BigInt(s)<=1000000000n?s:null;
}
const scaledMaterial=n=>String(n/1000n)+'.'+String(n%1000n).padStart(3,'0');
function findHeatingIdentity(x,index,names){
  if(x.materialId){const item=index.get(x.materialId);return item?.base_unit===x.unit&&item.name===x.name?item:null;}
  const mapped=heatingCandidates.find(([name,,,unit])=>x.name===name&&x.unit===unit);
  if(mapped){
   const [,id,name,unit]=mapped,candidate=index.get('MAT-2026-'+id);
   return candidate?.name===name&&candidate.base_unit===unit&&names.get(materialKey(name,unit))?.length===1?candidate:null;
  }
  if(!exactNewNames.has(x.name))return null;
  const hits=names.get(materialKey(x.name,x.unit))||[];return hits.length===1?hits[0]:null;
 }
// Unified magistrals use the same canonical heating mappings. Additional
// sizes are bound only by the exact approved create-only catalog names.
export function resolveRouteHeatingMaterial(x,items){
 const index=new Map(),names=new Map();
 for(const item of items??[]){
  if(item.status!=='active'||!materialIdPattern.test(item.material_id))continue;
  index.set(item.material_id,item);
  const key=materialKey(item.name,item.base_unit),list=names.get(key)||[];
  list.push(item);names.set(key,list);
 }
 const existing=findHeatingIdentity(x,index,names);
 if(existing)return existing;
 if(!/^(?:Угольник (40×40|50×50) (90|45)°|Клипса (40|50))$/.test(x.name))return null;
 const hits=names.get(materialKey(x.name,x.unit))||[];
 return hits.length===1&&!['SEWER','SEWERAGE','DRAINAGE'].includes(String(hits[0].system_code??'').toUpperCase())?hits[0]:null;
}
export function consolidateCombinedMaterials(heat,plumbingLines,snapshot){
 const index=new Map(),names=new Map(),rows=new Map();
 if(!Array.isArray(snapshot?.items)||!snapshot?.prices||!Array.isArray(plumbingLines)||!Array.isArray(heat?.materials))throw Error('COMBINED_MATERIAL_SNAPSHOT_INVALID');
 for(const x of snapshot.items){
  if(x.status!=='active'||!materialIdPattern.test(x.material_id)||typeof x.name!=='string'||typeof x.base_unit!=='string'||index.has(x.material_id))throw Error('COMBINED_MATERIAL_IDENTITY_INVALID');
  index.set(x.material_id,x);
  const key=materialKey(x.name,x.base_unit),list=names.get(key)||[];list.push(x);names.set(key,list);
 }
 const findHeat=x=>findHeatingIdentity(x,index,names);
 function add({domain,name,unit,quantity,identity,price,manual=false}){
  const key=identity?'ID:'+identity.material_id:JSON.stringify([domain,manual?'MANUAL':'UNRESOLVED',name,unit]);
  const r=rows.get(key)||{materialId:identity?.material_id??null,name:identity?.name??name,unit,plumbingMilli:0n,heatingMilli:0n,prices:new Set(),manual};
  r[domain+'Milli']+=materialMilli(quantity);
  r.prices.add(price);rows.set(key,r);
 }
 const plumbingPrices=new Map();
 for(const l of plumbingLines){
  if(l.kind!=='MATERIAL')continue;
  const manual=l.sourceAction==='EXTRA_MATERIALS',identity=!manual&&index.get(l.materialId)?.base_unit===l.unit?index.get(l.materialId):null;
  const price=materialPrice(l.unitPriceAMD);
  if(identity){const prev=plumbingPrices.get(identity.material_id)||new Set();prev.add(price);plumbingPrices.set(identity.material_id,prev);}
  const raw=String(l.description??''),name=raw.includes(' · ')?raw.slice(raw.indexOf(' · ')+3):raw;
  add({domain:'plumbing',name,unit:l.unit,quantity:l.quantity,identity,price,manual});
 }
 for(const x of heat.materials){
  const identity=findHeat(x),p=identity&&Object.hasOwn(snapshot.prices,identity.material_id)?snapshot.prices[identity.material_id]:null;
  const override=identity?plumbingPrices.get(identity.material_id):null;
  const price=override?override.size===1?[...override][0]:null:p?.unit===x.unit?materialPrice(p.priceAMD):null;
  add({domain:'heating',name:x.name,unit:x.unit,quantity:x.quantity,identity,price});
 }
 let known=0n,unresolved=0,unpriced=0;
 const items=[...rows.entries()].map(([quoteKey,r])=>{
  const q=r.plumbingMilli+r.heatingMilli,price=r.prices.size===1?[...r.prices][0]:null;
  const total=price===null?null:q*BigInt(price);
  if(total!==null)known+=total;else unpriced++;
  if(!r.materialId&&!r.manual)unresolved++;
  return {quoteKey,materialId:r.materialId,name:r.name,unit:r.unit,quantity:scaledMaterial(q),plumbingQuantity:scaledMaterial(r.plumbingMilli),heatingQuantity:scaledMaterial(r.heatingMilli),unitPriceAMD:price,totalAMD:total===null?null:scaledMaterial(total),manual:r.manual,priceConflict:r.prices.size>1};
 });
 return {items,knownAMD:scaledMaterial(known),unresolved,unpriced,transferAllowed:false};
}
export async function loadCombinedMaterialSnapshot(read,prices){
 if(typeof read!=='function'||!prices||typeof prices!=='object'||Array.isArray(prices))throw Error('COMBINED_MATERIAL_PRICES_INVALID');
 const items=[],seen=new Set();let cursor='',authority=null;
 for(let page=0;page<100;page++){
  const response=await read('/api/estimator/materials?status=active&limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
  if(!response?.ready||!Array.isArray(response.items)||typeof response.authority!=='string'||(authority!==null&&authority!==response.authority))throw Error('Каталог материалов не подтверждён.');
  authority=response.authority;
  for(const x of response.items){if(!materialIdPattern.test(x.material_id)||seen.has(x.material_id)||x.status!=='active')throw Error('Каталог изменился при чтении.');seen.add(x.material_id);items.push(x);}
  if(response.nextCursor===null)return {items,prices,authority};
  if(!materialIdPattern.test(response.nextCursor)||response.nextCursor<=cursor||response.nextCursor!==response.items.at(-1)?.material_id)throw Error('Некорректная страница каталога.');
  cursor=response.nextCursor;
 }
 throw Error('Превышен предел чтения каталога.');
}
function consolidatedMaterialMarkup(heat,lines,snapshot){
 const result=consolidateCombinedMaterials(heat,lines,snapshot);
 return '<details open class="plumbing-materials-summary"><summary><strong>Общая ведомость материалов · '+result.items.length+' поз.</strong></summary><p>Известная стоимость: '+num(Number(result.knownAMD))+' AMD</p><p class="muted small">Без цены: '+result.unpriced+' · без подтверждённого ID: '+result.unresolved+'. Справочные цены, не закупочные.</p>'+
 result.items.map(x=>'<div class="plumbing-material-row"><span>'+esc(x.name)+'<small> · '+(x.manual?'ручная сумма':x.materialId?esc(x.materialId):'ID не подтверждён')+' · сантехника '+num(Number(x.plumbingQuantity))+' / отопление '+num(Number(x.heatingQuantity))+'</small></span><strong>'+num(Number(x.quantity))+' '+esc(x.unit)+' · '+(x.priceConflict?'конфликт цен':x.unitPriceAMD===null?'без цены':num(Number(x.unitPriceAMD))+' AMD/ед.')+'</strong></div>').join('')+'</details>';
}

/* One ephemeral quote editor. Existing plumbing-only writer and immutable draft
 * contract remain untouched. No quote value updates the shared pricebook. */
function strictQuotePrice(raw){
 if(raw===null||raw===undefined||String(raw).trim()==='')return null;
 const p=materialPrice(String(raw).trim());
 if(p===null)throw Error('Цена: целое число AMD от 0 до 1 000 000 000 либо пустое поле.');
 return p;
}
export function combinedQuoteRows(heat,plumbingLines=[],snapshot=null){
 if(heat?.status!=='DRAFT_ONLY'||heat.transferAllowed!==false||!Array.isArray(plumbingLines))throw Error('COMBINED_QUOTE_INVALID');
 const works=[],heatGroups=new Map();
 for(const [index,l] of plumbingLines.entries()){
  if(l.kind!=='WORK')continue;
  works.push({key:'P:'+index,domain:'plumbing',name:String(l.description),...(l.roomName?{roomName:l.roomName}:{}),unit:String(l.unit),quantity:scaledMaterial(materialMilli(l.quantity)),unitPriceAMD:materialPrice(l.unitPriceAMD),referenceUnitPriceAMD:materialPrice(l.suggestedUnitPriceAMD),priceMode:l.priceMode??''});
 }
 for(const g of heat.groups)for(const w of g.works){
  const key='H:'+JSON.stringify([w.key,w.unit,w.rateAMD]);
  const row=heatGroups.get(key)||{key,domain:'heating',name:workName(w.key),unit:w.unit,quantityMilli:0n,unitPriceAMD:strictQuotePrice(w.rateAMD),referenceUnitPriceAMD:strictQuotePrice(w.rateAMD),priceMode:w.priceOrigin??'HEATING_APPROVED_DRAFT_BASE'};
  row.quantityMilli+=materialMilli(w.quantity);heatGroups.set(key,row);
 }
 for(const {quantityMilli,...r} of heatGroups.values())works.push({...r,quantity:scaledMaterial(quantityMilli)});
 // Without a catalog snapshot, keep materials unresolved and never guess an ID.
 const projection=consolidateCombinedMaterials(heat,plumbingLines,snapshot??{items:[],prices:{}});
 const materials=projection.items.map(m=>({...m,key:'M:'+m.quoteKey,domain:'material',referenceUnitPriceAMD:m.unitPriceAMD}));
 return {works,materials,unresolved:projection.unresolved,unresolvedBlocking:materials.filter(r=>!r.materialId&&!r.manual&&!isPendingBaxiMaterial(r)).length};
}
export function applyCombinedQuotePrices(rows,raw={}){
 if(!Array.isArray(rows?.works)||!Array.isArray(rows?.materials)||!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('COMBINED_QUOTE_INVALID');
 const all=[...rows.works,...rows.materials],keys=new Set(all.map(x=>x.key));
 if(keys.size!==all.length||Object.keys(raw).some(k=>!keys.has(k)))throw Error('COMBINED_QUOTE_KEY_INVALID');
 let labor=0n,material=0n,plumbing=0n,heating=0n,unpriced=0;
 function priceRow(r){
  const entered=Object.hasOwn(raw,r.key),price=strictQuotePrice(entered?raw[r.key]:r.unitPriceAMD);
  if(isPendingBaxiMaterial(r)&&price!==null)throw Error('Позиция BAXI сохраняется без цены; уточнение при закупке.');
  const amount=price===null?null:materialMilli(r.quantity)*BigInt(price);
  if(amount===null)unpriced++;
  else if(r.domain==='material')material+=amount;
  else{labor+=amount;if(r.domain==='plumbing')plumbing+=amount;else heating+=amount;}
  return {...r,unitPriceAMD:price,totalAMD:amount===null?null:scaledMaterial(amount),ownerOverride:entered,priceConflict:r.priceConflict&&!entered};
 }
 const works=rows.works.map(priceRow),materials=rows.materials.map(priceRow);
 return {works,materials,unresolved:rows.unresolved,unpriced,knownLaborAMD:scaledMaterial(labor),knownMaterialsAMD:scaledMaterial(material),knownTotalAMD:scaledMaterial(labor+material),plumbingLaborAMD:scaledMaterial(plumbing),heatingLaborAMD:scaledMaterial(heating),pricingComplete:all.length>0&&unpriced===0,transferAllowed:false};
}
export function readCombinedQuotePrices(form,rows){
 const all=[...rows.works,...rows.materials],prices={};
 for(const [i,r] of all.entries()){
  const field=form.elements.namedItem('combinedPrice_'+i);
  if(!field)throw Error('Не найдена цена позиции.');
  let raw=String(field.value??'').trim();
  // Explicit collective confirmation only; an untouched minimum is never a saved price.
  if(!raw&&r.domain==='plumbing'&&r.priceMode==='FROM'&&r.unitPriceAMD===null&&r.referenceUnitPriceAMD!==null&&form.querySelector?.('[name="confirmFromPrices"]')?.checked)raw=r.referenceUnitPriceAMD;
  strictQuotePrice(raw);
  // Blank on an initially unknown row is still unknown; not a conflict resolution.
  if(raw!==String(r.unitPriceAMD??''))prices[r.key]=raw;
 }
 return prices;
}
// Presentation-only partition: quote keys/indexes remain in canonical writer order.
const COMBINED_RESULT_SECTIONS=CLIENT_RESULT_SECTIONS;
const resultSystem=system=>{
 const code=String(system??'').trim().toUpperCase();
 if(['SEWER','SEWERAGE','DRAINAGE'].includes(code))return 'sewer';
 if(['WATER','WATER_SUPPLY','PLUMBING_WATER','COLD_WATER','HOT_WATER','PLUMBING','SANITARY'].includes(code))return 'plumbing';
 if(code==='HEATING')return 'heating';
 return '';
};
const recipeResultSystem=section=>/^Канализация(?: Ø\d+)?$/.test(section??'')?'sewer':
 /^Вода(?: Ø\d+)?$/.test(section??'')?'plumbing':resultSystem(section);
function resultMaterialEvidence(lines,snapshot,magistrals,cardCatalog,plumbingGroups,keyForLine){
 const items=snapshot?.items??[],index=new Map(items.map(x=>[x.material_id,x]));
 const cards=new Map(cardCatalog.map(x=>[x.cardKey,x])),counts=new Map(plumbingGroups.map(x=>[(x.roomId?x.roomId+'|':'')+x.cardKey,x.quantity]));
 const routeUse=new Map(),use=new Map();
 const add=(map,key,section)=>{const set=map.get(key)??new Set();set.add(section);map.set(key,set);};
 // Only source membership is projected: quantities, prices, and the consolidated
 // rows still come exclusively from combinedQuoteRows. The approved accessory
 // resolver supplies IDs, including pooled fixings, without a second bill.
 for(const system of ['SEWER','COLD_WATER','HOT_WATER','HEATING']){
  const routes=magistrals.filter(r=>r.system===system),section=resultSystem(system);
  for(const r of routes)if(index.has(r.materialId))add(routeUse,r.materialId,section);
  if(routes.length)try{
   for(const {item} of magistralAccessories(routes,items))add(routeUse,item.material_id,section);
  }catch{/* Unavailable provenance is not a reason to drop an existing quote row. */}
 }
 for(const l of lines){
  if(l.kind!=='MATERIAL')continue;
  const manual=l.sourceAction==='EXTRA_MATERIALS',item=!manual&&index.get(l.materialId)?.base_unit===l.unit?index.get(l.materialId):null;
  const raw=String(l.description??''),name=raw.includes(' · ')?raw.slice(raw.indexOf(' · ')+3):raw;
  const key=keyForLine(l,item,manual,name);
  const route=l.sourceAction==='MAGISTRAL_MATERIAL'&&item&&routeUse.get(item.material_id);
  if(route?.size){for(const section of route)add(use,key,section);continue;}
  let section='';
  if(l.sourceAction==='NODE_CARD_MATERIAL'){
   const matches=(cards.get(l.cardKey)?.materials??[]).filter(m=>m.name===name&&m.unit===l.unit&&
    (m.canonicalMaterialId??null)===(l.materialId??null)&&(!counts.has((l.roomId?l.roomId+'|':'')+l.cardKey)||
    Math.round(Number(m.quantity)*counts.get((l.roomId?l.roomId+'|':'')+l.cardKey)*1000)===Math.round(Number(l.quantity)*1000)));
   if(matches.length===1)section=recipeResultSystem(matches[0].section);
  }
  add(use,key,section||resultSystem(item?.system_code));
 }
 return use;
}
function resultMaterialSection(evidence){
 if(evidence.has('sewer')&&evidence.size===1)return {section:'sewer'};
 if(evidence.has('plumbing')&&evidence.has('heating')&&!evidence.has('sewer')&&!evidence.has(''))return {section:'plumbing',warning:'Общее для сантехники и отопления'};
 if(evidence.size===1&&evidence.has('heating'))return {section:'heating'};
 if(evidence.size===1&&evidence.has('plumbing'))return {section:'plumbing'};
 return {section:'plumbing',warning:'Назначение не подтверждено'};
}
function combinedMaterialSections(materials,lines,snapshot,magistrals,cardCatalog,plumbingGroups){
 const use=resultMaterialEvidence(lines,snapshot,magistrals,cardCatalog,plumbingGroups,(l,item,manual,name)=>item?'ID:'+item.material_id:JSON.stringify(['plumbing',manual?'MANUAL':'UNRESOLVED',name,l.unit]));
 return materials.map(r=>{
  const evidence=new Set(use.get(r.quoteKey)??[]);
  if(Number(r.heatingQuantity)>0)evidence.add('heating');
  return resultMaterialSection(evidence);
 });
}
const resultGroups=()=>Object.fromEntries(COMBINED_RESULT_SECTIONS.map(([key])=>[key,[]]));
function compactResultRow(r,{inputName,value='',placeholder='—',warnings=[],total='—',disabled=false}){
 const notes=[r.roomName,...warnings].filter(Boolean);
 return '<div class="plumbing-price-line combined-result-row"><div class="combined-result-name"><strong>'+esc(r.name)+'</strong>'+(notes.length?'<small class="combined-result-warning">'+esc(notes.join(' · '))+'</small>':'')+'</div><span class="combined-result-quantity">'+num(Number(r.quantity))+' '+esc(r.unit)+'</span><input aria-label="Цена AMD/ед.: '+esc(r.name)+'" name="'+esc(inputName)+'" type="text" inputmode="numeric" autocomplete="off" maxlength="10"'+(disabled?' disabled':'')+' value="'+esc(value??'')+'" placeholder="'+esc(placeholder)+'"><span class="combined-result-total" aria-label="Сумма: '+esc(total)+'">'+total+'</span></div>';
}
function compactResultSections(groups,openSections){
 return COMBINED_RESULT_SECTIONS.map(([key,label])=>'<details class="plumbing-compact-result-card combined-result-section" data-combined-result-section="'+key+'"'+(openSections.includes(key)?' open':'')+'><summary><span class="plumbing-result-title"><strong>'+label+'</strong><small>'+groups[key].length+' поз.</small></span></summary><div class="plumbing-compact-detail combined-result-body">'+(groups[key].join('')||'<p class="muted small">Нет позиций.</p>')+'</div></details>').join('');
}
function plumbingResultMaterialAmounts(sourceLines,materialKey){
 // Aggregate only the already existing per-card source amounts for display.
 // Editing/repricing continues to call plumbingApplyQuotePrices with native keys.
 const amounts=new Map();
 for(const l of sourceLines){
  if(l.kind!=='MATERIAL')continue;
  const key=materialKey(l),entry=amounts.get(key)??{amount:0n,known:0,missing:0,unresolved:false,manual:true,prices:new Set()};
  const price=materialPrice(l.unitPriceAMD);
  if(price===null)entry.missing++;else{entry.amount+=materialMilli(l.quantity)*BigInt(price);entry.known++;entry.prices.add(price);}
  if(l.sourceAction!=='EXTRA_MATERIALS')entry.manual=false;
  if(!l.materialId&&l.sourceAction!=='EXTRA_MATERIALS')entry.unresolved=true;
  amounts.set(key,entry);
 }
 return amounts;
}
function clientExportControls(groups,selectedSections=defaultClientExportSections(groups.heating.length>0)){
 const blocked=!selectedSections.some(key=>groups[key]?.length);
 return '<fieldset class="plumbing-special-fields" data-est-client-options><legend>Разделы выгрузки</legend><div class="plumbing-pick-grid">'+
  CLIENT_RESULT_SECTIONS.map(([key,label])=>'<label class="plumbing-choice"><input type="checkbox" data-est-client-section="'+key+'" data-has-rows="'+(groups[key].length?'1':'0')+'"'+(selectedSections.includes(key)?' checked':'')+'>'+label+'</label>').join('')+
  '</div><button type="button" class="wide" data-est-client-export title="CSV для Excel, без цен отдельных работ"'+(blocked?' disabled':'')+'>Скачать для клиента (Excel)</button><p class="muted small" data-est-client-selection-empty'+(blocked?'':' hidden')+'>Отметь раздел с позициями.</p><p class="muted small">CSV для Excel · без цен отдельных работ</p></fieldset>';
}
export function plumbingGroupedClientEstimateCsv(result,rows,priced,materialKey,{snapshot=null,cardCatalog=[],selectedSections}={}){
 const use=resultMaterialEvidence(result.lines,snapshot,[],cardCatalog,result.groups??[],materialKey);
 const amounts=plumbingResultMaterialAmounts(priced.lines,materialKey);
 const materials=rows.materials.map(r=>{
  const {section,warning}=resultMaterialSection(use.get(r.key)??new Set());
  const a=amounts.get(r.key);
  if(!a)throw Error('Не найдена позиция материала.');
  return {section,name:a.manual?'Доп. материалы':r.name,quantity:r.quantity,unit:r.unit,
   unitPriceAMD:!a.missing&&a.prices.size===1?[...a.prices][0]:null,totalAMD:a.known?scaledMaterial(a.amount):null,
   warning:[warning,a.unresolved?'Материал требует уточнения':'',a.missing?'Без полной цены':'',a.prices.size>1?'Цена требует уточнения':''].filter(Boolean).join(' · '),
   unresolved:a.unresolved||warning==='Назначение не подтверждено',incomplete:a.missing>0||a.prices.size>1};
 });
 return serializeClientEstimateCsv({works:rows.works,materials,knownLaborAMD:priced.totals.laborKnownAMD,
  workIncomplete:priced.lines.some(l=>l.kind==='WORK'&&materialPrice(l.unitPriceAMD)===null)},selectedSections);
}
export function combinedClientEstimateCsv(heat,lines=[],snapshot=null,prices={}, {magistrals=[],cardCatalog=[],plumbingGroups=[],selectedSections}={}){
 const q=applyCombinedQuotePrices(combinedQuoteRows(heat,lines,snapshot),prices);
 const sections=combinedMaterialSections(q.materials,lines,snapshot,magistrals,cardCatalog,plumbingGroups);
 const materials=q.materials.map((r,i)=>{
  const {section,warning}=sections[i];
  return {section,name:r.manual?'Доп. материалы':r.name,quantity:r.quantity,unit:r.unit,unitPriceAMD:r.unitPriceAMD,totalAMD:r.totalAMD,
   warning:[warning,!r.materialId&&!r.manual?'Материал требует уточнения':'',r.priceConflict?'Цена требует уточнения':'',r.unitPriceAMD===null?'Без цены':''].filter(Boolean).join(' · '),
   unresolved:!r.materialId&&!r.manual||warning==='Назначение не подтверждено',incomplete:r.unitPriceAMD===null||r.priceConflict};
 });
 return serializeClientEstimateCsv({works:q.works,materials,knownLaborAMD:q.knownLaborAMD,
  workIncomplete:q.works.some(r=>r.unitPriceAMD===null)},selectedSections);
}
// The plumbing-only editor keeps its own W:/M: quote keys and per-card writer.
// This adapter reads the existing rows/source lines, never converts to COMBINED_V1.
export function plumbingGroupedQuoteEditorMarkup(result,rows,prices,materialKey,{snapshot=null,cardCatalog=[],priced=null,openSections=[],selectedSections}={}){
 const groups=resultGroups(),use=resultMaterialEvidence(result.lines,snapshot,[],cardCatalog,result.groups??[],materialKey);
 const value=r=>Object.hasOwn(prices,r.key)?prices[r.key]:r.currentUnitPriceAMD??'';
 const money=n=>num(Number(scaledMaterial(n)))+' AMD';
 const sourceLines=priced?.lines??result.lines;
 for(const [i,r] of rows.works.entries()){
  const actual=materialPrice(sourceLines[r.index]?.unitPriceAMD),reference=materialPrice(r.referenceUnitPriceAMD);
  const from=!priced&&r.priceMode==='FROM'&&reference!==null;
  const showReference=!priced&&reference!==null;
  const total=showReference?(from?'от ':'')+num(Math.round(Number(r.quantity)*Number(reference)))+' AMD':
   actual===null?'—':money(materialMilli(r.quantity)*BigInt(actual));
  const warnings=[from?'Требует подтверждения':'',showReference&&!from&&actual===null?'Справочная цена — не сохранена':'',actual===null&&!from?'Без цены':''];
  groups.works.push(compactResultRow(r,{inputName:'pwWorkPrice_'+i,value:value(r),placeholder:from?'от '+reference:'—',warnings,total}));
 }
 const amounts=plumbingResultMaterialAmounts(sourceLines,materialKey);
 for(const [i,r] of rows.materials.entries()){
  const {section,warning}=resultMaterialSection(use.get(r.key)??new Set());
  const amount=amounts.get(r.key)??{amount:0n,known:0,missing:1};
  const warnings=[warning,amount.unresolved?'ID не подтверждён':'',amount.missing?(amount.known?'Не все количества оценены':'Без цены'):''];
  groups[section].push(compactResultRow(r,{inputName:'pwMaterialPrice_'+i,value:value(r),warnings,total:amount.known?money(amount.amount):'—'}));
 }
 return '<p class="muted small">Справочные цены подставляются для связанных материалов. Цена — AMD/ед.; пустая цена не равна нулю. Изменения только для текущей сметы. Цены «от» нужно указать вручную.</p><form id="pwPriceEditor">'+compactResultSections(groups,openSections)+'<p class="error" role="alert" data-pw-price-error hidden></p><button class="primary wide" type="button" data-pw-reprice>Пересчитать по моим ценам</button>'+clientExportControls(groups,selectedSections)+'</form>';
}
export function combinedQuoteEditorMarkup(heat,lines=[],snapshot=null,prices={},transferReady=false,{magistrals=[],cardCatalog=[],plumbingGroups=[],openSections=[],selectedSections}={}){
 const rows=combinedQuoteRows(heat,lines,snapshot),q=applyCombinedQuotePrices(rows,prices);
 const pending=q.works.filter(r=>r.priceMode==='FROM'&&r.unitPriceAMD===null&&r.referenceUnitPriceAMD!==null&&!Object.hasOwn(prices,r.key));
 const pendingKeys=new Set(pending.map(r=>r.key));
 const preview=applyCombinedQuotePrices(rows,{...prices,...Object.fromEntries(pending.map(r=>[r.key,r.referenceUnitPriceAMD]))});
 const groups=resultGroups();
 const row=(r,i,warning='')=>{
  const from=pendingKeys.has(r.key),baxi=isPendingBaxiMaterial(r);
  const warnings=[warning,r.priceConflict?'Конфликт цен':'',r.domain==='material'&&!r.materialId&&!r.manual?(baxi?'BAXI: без цены':'ID не подтверждён'):'',from?'Требует подтверждения':r.unitPriceAMD===null&&!baxi?'Без цены':''].filter(Boolean);
  const total=r.totalAMD===null?(from?'от '+num(Number(r.quantity)*Number(r.referenceUnitPriceAMD))+' AMD':'—'):num(Number(r.totalAMD))+' AMD';
  return compactResultRow(r,{inputName:'combinedPrice_'+i,value:r.unitPriceAMD,placeholder:from?'от '+r.referenceUnitPriceAMD:'—',warnings,total,disabled:baxi});
 };
 q.works.forEach((r,i)=>groups.works.push(row(r,i)));
 const sectionsByMaterial=combinedMaterialSections(q.materials,lines,snapshot,magistrals,cardCatalog,plumbingGroups);
 q.materials.forEach((r,i)=>{const {section,warning}=sectionsByMaterial[i];groups[section].push(row(r,i+q.works.length,warning));});
 const sections=compactResultSections(groups,openSections);
 return '<section class="plumbing-special-fields combined-result" aria-label="Общая смета · предварительно"><h3>Общий предварительный итог</h3><div class="plumbing-summary-grid"><div class="plumbing-summary-box"><span>Работы</span><strong>'+num(Number(preview.knownLaborAMD))+' AMD</strong></div><div class="plumbing-summary-box"><span>Материалы</span><strong>'+num(Number(q.knownMaterialsAMD))+' AMD</strong></div><div class="plumbing-summary-box"><span>Известный итог</span><strong>'+num(Number(preview.knownTotalAMD))+' AMD</strong></div></div><p class="muted small">Без цены: '+preview.unpriced+' · минимальных цен требуют подтверждения: '+pending.length+' · материалов без подтверждённого ID: '+q.unresolved+'. Цена — AMD/ед.; пустая цена не равна нулю. Изменения только для текущей сметы.</p><form id="combinedQuoteEditor">'+(pending.length?'<p class="muted small">Предварительный итог включает цены «от». Без подтверждения они останутся пустыми в сохранённой смете. Подтверждённый итог сейчас: '+num(Number(q.knownTotalAMD))+' AMD.</p><label class="plumbing-choice"><input type="checkbox" name="confirmFromPrices">Подтверждаю справочные минимальные цены для этой сметы</label>':'')+sections+'<p class="error" data-combined-quote-error role="alert" hidden></p><button type="button" class="primary wide" data-combined-reprice>Пересчитать по моим ценам</button>'+clientExportControls(groups,selectedSections)+'</form>'+(transferReady?'<p class="muted small">Перенос доступен в черновик после проверки идентификаторов. Два ожидающих подтверждения материала BAXI можно сохранить без цены; остальные неподтверждённые материалы блокируют перенос.</p>':'<p class="error" role="status">Перенос и сохранение комбинированного расчёта ещё недоступны.</p>')+'</section>';
}
