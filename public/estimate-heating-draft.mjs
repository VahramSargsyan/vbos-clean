// HEATING V1 — owner-approved draft norms; no canonical IDs, writes or price authority.
// Keep separate from the frozen plumbing reference. Do not transfer this draft to estimate_save.
const factors={ECONOM:1,STANDARD:1.25,PREMIUM:1.5};
const m=(name,quantity,unit='шт')=>({name,quantity,unit});
const elbow=(d,a)=>'Угольник '+d+'×'+d+' '+a+'°';
const pipe=d=>'Труба '+d;
const clip=d=>'Клипса '+d;
const dowel='Дюбель-гвоздь 6×37';
const transition='Переход 25×20';
const tee='Тройник 25×20×25';
const metal20='Вентиль металлический 20 (тип резьбы уточнить)';
const ppr20='Вентиль ППР 20';
const ppr25='Вентиль ППР 25';
const adapter20='Переход 20×20 ППР–НР';
const fail=code=>{throw new Error('HEATING_V1_'+code)};
function integer(v,max,min=0){
 if(!Number.isSafeInteger(v)||v<min||v>max)fail('COUNT_INVALID');
 return v;
}
function mm(v){
 const s=String(v??'').replace(',','.');
 if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(s)||Number(s)>10000)fail('LENGTH_INVALID');
 return Math.round(Number(s)*1000);
}
function array(v,max=100){
 if(v===undefined)return [];
 if(!Array.isArray(v)||v.length>max)fail('ROWS_INVALID');
 return v;
}
function options(v,allowed){if(!allowed.includes(v))fail('OPTION_REQUIRED');return v;}
function radiatorValves(valves){
 return valves==='ppr'?[m(ppr20,2)]:[m(metal20,2),m(adapter20,2)];
}
function deviceRecipe(row){
 const valves=options(row.valves,['ppr','metal']),mount=options(row.mount,['external','hidden']);
 if(row.cardKey==='BAXI'){
  const common=[m(elbow(20,90),8),m(elbow(20,45),4),m(elbow(25,90),5),m(elbow(25,45),2),m('Тройник 25×25×25',2),m(pipe(20),4,'м'),m(pipe(25),4,'м'),m('Газовый шланг 60 см',1),m('Переход бронзовый 25×20 ВР–НР',1),m('Адаптер (уточнить)',1),m('Вилка для котла',1),m('Фильтр 20',1),m('Фильтр 25',1)];
  const variant=valves==='metal'?[m('Прямой переход 25×25 ППР–НР',2),m('Прямой переход 20×20 ППР–НР',2),m('Вентиль 20×20 ВР–НР',1),m('Вентиль 20×20 ВР–ВР',1),m('Вентиль 25×25 ВР–НР',1),m('Вентиль 25×25 ВР–ВР',1),m('Американка 25×25 ВР–НР',4),m('Американка 20×20 ВР–НР',4)]:[m(ppr20,2),m(ppr25,2),m('Американка 20×20 ППР–ВР гайковая',2),m('Американка 25×25 ППР–ВР гайковая',2)];
  return [...common,...variant,...(mount==='external'?[m(clip(20),10),m(clip(25),10),m(dowel,20)]:[])];
 }
 if(row.cardKey==='SEC'||row.cardKey==='SECL'){
  return [m('Комплект радиатора',1),m(elbow(20,90),mount==='hidden'?5:2),m(row.cardKey==='SEC'?tee:transition,2),m(pipe(20),1.2,'м'),...(mount==='hidden'?[m(elbow(20,45),2)]:[]),...radiatorValves(valves)];
 }
 if(row.cardKey==='PS'){
  const position=options(row.position,['last','middle']);
  return [m(elbow(20,90),6),m(pipe(20),6,'м'),m('Шайба 20',2),m('Перо 8',1),...radiatorValves(valves),m(position==='last'?transition:tee,2),...(mount==='external'?[m(clip(20),10),m(dowel,10)]:[])];
 }
 fail('CARD_NOT_SUPPORTED');
}
// Owner-confirmed starting recipe per collector. Exceptions are corrected in the quote; no automatic BAXI diameter substitution.
export function collectorDraftMaterials(){
 return [m(pipe(32),6,'м'),m('Американка 32×32 ППР–ВР гайковая',2),m('Бачок 32',2),m('Вентиль ППР 32',2),m(elbow(32,90),11),m('Тройник 32×32×32',2)];
}
// Separate, immutable recipe keys for each editable full node variant.
// These are recipe identities, not new service IDs or selectable extra appliances.
export function heatingRecipeKey(row){
 if(row.cardKey==='COLLECTOR')return 'HEAT_COLLECTOR';
 if(!['BAXI','SEC','SECL','PS'].includes(row.cardKey))fail('CARD_NOT_SUPPORTED');
 const valves=options(row.valves,['ppr','metal']),mount=options(row.mount,['external','hidden']);
 const pos=row.cardKey==='PS'?'_'+options(row.position,['last','middle']).toUpperCase():'';
 return 'HEAT_'+row.cardKey+'_'+valves.toUpperCase()+'_'+mount.toUpperCase()+pos;
}
const recipeVariants=[];
for(const cardKey of ['BAXI','SEC','SECL','PS'])for(const valves of ['ppr','metal'])for(const mount of ['external','hidden'])for(const position of cardKey==='PS'?['last','middle']:['last']){
 const row={cardKey,valves,mount,position};
 const label=({BAXI:'BAXI',SEC:'Радиатор SEC',SECL:'Радиатор SECL',PS:'Полотенцесушитель'})[cardKey]+' · '+(valves==='ppr'?'ППР':'металл')+' · '+(mount==='external'?'наружный':'скрытый')+(cardKey==='PS'?' · '+(position==='last'?'последний':'промежуточный'):'');
 recipeVariants.push({key:heatingRecipeKey(row),label,row});
}
recipeVariants.push({key:'HEAT_COLLECTOR',label:'Коллектор · стандарт',row:{cardKey:'COLLECTOR'}});
export function heatingRecipeDefinitions(){
 return recipeVariants.map(v=>({cardKey:v.key,displayName:v.label,category:'HEATING',unit:'шт',sourceType:'SYSTEM',status:'active',supportsWater:false,supportsSewer:false,supportsInstall:true,waterPoints:0,sewerPoints:0,notes:'Комплект на один узел. Трассы вводятся отдельно.',recipeMode:'SOURCE',revision:0,materialStatus:'READY',materials:(v.row.cardKey==='COLLECTOR'?collectorDraftMaterials():deviceRecipe(v.row)).map(x=>({...x,section:''}))}));
}

// Owner-confirmed for heating and cold/hot water: one beam bypass
// contributes four 90-degree elbows, never additional pipe length.
export function pprRouteBends(row){
 const corners90=integer(row.corners90??0,10000),corners45=integer(row.corners45??0,10000),beams=integer(row.beams??0,10000);
 return {corners90:corners90+4*beams,corners45};
}
// Shared approved PPR route norms. The legacy heating calculator keeps its
// original diameter boundary; the unified estimator can opt into 40/50.
export function heatingRouteGroups(routes,{extended=false}={}){
 const diameters=extended?[20,25,32,40,50]:[20,25,32];
 let hiddenMm=0;
 const exteriorMm=new Map(),groups=[];
 const add=(key,materials)=>groups.push({key,materials});
 for(const row of array(routes)){
  const d=options(row.diameter,diameters),mount=options(row.mount,extended?['external','hidden','suspended']:['external','hidden']),length=mm(row.meters);
  const {corners90,corners45}=pprRouteBends(row);
  if(!length&&(corners90||corners45))fail('ROUTE_LENGTH_REQUIRED');
  if(!length)continue;
  const materials=[m(pipe(d),length/1000,'м')];
  if(corners90)materials.push(m(elbow(d,90),corners90));
  if(corners45)materials.push(m(elbow(d,45),corners45));
  if(mount==='external')exteriorMm.set(d,(exteriorMm.get(d)??0)+length);else if(mount==='hidden')hiddenMm+=length;
  // Suspended fittings require separately confirmed hanger materials; do not guess.
  add('ROUTE:'+d+':'+mount,materials);
 }
 // lengths are actual summed pipe lengths, not centreline lengths. Beams/corners count per pipe.
 for(const [d,length] of exteriorMm){
  const n=2*Math.ceil(length/500);
  add('FIXING:'+d,[m(clip(d),n),m(dowel,n)]);
 }
 if(hiddenMm)add('FIXING:HIDDEN',[m('Перфолента',Math.ceil(hiddenMm/30000),'рул'),m(dowel,Math.ceil(hiddenMm*100/30000))]);
 return groups;
}
export function calculateHeatingDraft(input={}){
 const factor=factors[options(input.tariff,Object.keys(factors))],groups=[],totals=new Map(),revisions=new Map(),overlays=new Map();
 const allowed=new Set(recipeVariants.map(x=>x.key));
 for(const r of array(input.heatingRecipes,21)){
  if(!allowed.has(r?.cardKey)||overlays.has(r.cardKey)||r.status!=='active'||!Number.isInteger(r.revision)||r.revision<0||!['SOURCE','OWNER_OVERRIDE'].includes(r.recipeMode))fail('RECIPE_INVALID');
  overlays.set(r.cardKey,r);
 }
 function recipeFor(row){
  const cardKey=heatingRecipeKey(row),r=overlays.get(cardKey);
  revisions.set(cardKey,{cardKey,revision:r?.revision??0,recipeMode:r?.recipeMode??'SOURCE'});
  if(r?.recipeMode!=='OWNER_OVERRIDE')return row.cardKey==='COLLECTOR'?collectorDraftMaterials():deviceRecipe(row);
  return array(r.materials,100).map(x=>{
   if(typeof x?.name!=='string'||!x.name.trim()||x.name.length>120||typeof x.unit!=='string'||!x.unit.trim()||x.unit.length>30)fail('RECIPE_MATERIAL');
   const q=mm(x.quantity);if(q<=0)fail('RECIPE_QUANTITY');
   const materialId=x.canonicalMaterialId??x.materialId??null;
   if(materialId!==null&&!/^MAT-\d{4}-\d{4,12}$/.test(materialId))fail('RECIPE_MATERIAL_ID');
   return {...m(x.name,q/1000,x.unit),...(materialId?{materialId}:{})};
  });
 }
 const work=(key,quantity,unit,rate)=>({key,quantity,unit,rateAMD:rate*factor,totalAMD:Math.round(quantity*rate*factor)});
 function add(key,materials,works=[]){
  groups.push({key,materials,works});
  for(const x of materials){
   const id=JSON.stringify([x.name,x.unit,x.materialId??null]),old=totals.get(id);
   totals.set(id,{...x,quantity:Math.round(((old?.quantity??0)+x.quantity)*1000)/1000});
  }
 }
 for(const row of array(input.devices)){
  const quantity=integer(row.quantity,50,1),recipe=recipeFor(row);
  add(row.cardKey,recipe.map(x=>({...x,quantity:Math.round(x.quantity*quantity*1000)/1000})),[work(row.cardKey,quantity,'шт',row.cardKey==='BAXI'?30000:10000)]);
 }
 for(const g of heatingRouteGroups(input.routes))add(g.key,g.materials);
 const floor=mm(input.floorMeters??0);
 if(floor)add('UNDERFLOOR',[],[work('UNDERFLOOR',floor/1000,'м',600)]);
 const risers=integer(input.risers??0,100);
 if(risers)add('RISER',[],[work('RISER',risers,'пара труб на этаж',20000)]);
 for(const row of array(input.collectors)){
  const outlets=integer(row.outlets,100,1);
  add('COLLECTOR',recipeFor({cardKey:'COLLECTOR'}),[work('COLLECTOR',1,'узел',25000+Math.max(0,outlets-5)*5000)]);
 }
 const laborAMD=groups.flatMap(x=>x.works).reduce((s,x)=>s+x.totalAMD,0);
 const unresolved=['CATALOG_ID_AND_UNIT_MAPPING','CANONICAL_PRICEBOOK_AND_SERVICE_MAPPING','BAXI_ADAPTER_AND_METAL_VALVE_THREAD','SEC_EXTERNAL_NODE_FIXINGS_NOT_SPECIFIED'];
 // BAXI retains its own agreed diameter recipe; combined system exceptions remain owner-editable.
 return {status:'DRAFT_ONLY',committed:false,transferAllowed:false,tariff:input.tariff,groups,materials:[...totals.values()],laborAMD,recipeRevisions:[...revisions.values()],unresolved};
}
