// EST-CARDS-01: owner-only Estimator card catalogue. No finance writer and no legacy mutation.
import {materialReferenceQuotePrices} from './material-reference-prices.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {listPlumbingItems,plumbingStandardForCard,calculatePlumbingEstimate} from './public/estimate-plumbing.mjs';

import {heatingRecipeDefinitions} from './public/estimate-heating-draft.mjs';
const SYSTEM=new Map(listPlumbingItems().map(x=>[x.cardKey,x]));
const HEAT_SYSTEM=new Map(heatingRecipeDefinitions().map(x=>[x.cardKey,x]));
async function heatingRecipeReady(db){
 return (await db.query("SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.mvp_estimator_cards') AND conname='estimator_card_key_heating_v1' AND convalidated")).rows.length===1;
}
const validId=/^USR:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail=(AppError,status,message)=>{throw new AppError(status,message);};
const trimmed=(value,max,label,AppError,required=true)=>{
 if(typeof value!=='string'||value.length>max*3)fail(AppError,400,label+': неверный тип или длина.');
 const s=value.replace(/\s+/g,' ').trim();
 if((required&&!s)||s.length>max)fail(AppError,400,label+': укажи от 1 до '+max+' символов.');
 return s;
};
const boolean=v=>v===true;
const points=(value,enabled,name,AppError)=>{
 if(!enabled)return 0;
 if(!/^\d{1,2}$/.test(String(value??''))||Number(value)<1||Number(value)>30)
  fail(AppError,400,name+': для выбранной работы укажи 1–30 точек на прибор.');
 return Number(value);
};
function normalizeMaterials(value,AppError){
 if(!Array.isArray(value)||value.length>100)fail(AppError,400,'Список материалов: максимум 100 позиций.');
 return value.map((item,i)=>{
  if(!item||typeof item!=='object'||Array.isArray(item))fail(AppError,400,'Строка материала '+(i+1)+': неверный формат.');
  const name=trimmed(item.name,120,'Материал '+(i+1),AppError);
  const unit=trimmed(item.unit??'шт',30,'Единица материала',AppError);
  const section=trimmed(item.section??'',80,'Раздел материала',AppError,false);
  const quantity=String(item.quantity??'').replace(',','.');
  if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(quantity)||Number(quantity)<=0||Number(quantity)>100000)
   fail(AppError,400,'Материал '+name+': количество должно быть больше нуля (до 3 знаков).');
  const materialId=item.materialId==null||item.materialId===''?null:trimmed(item.materialId,40,'ID материала',AppError);
  if(materialId&&!/^MAT-[0-9]{4}-[0-9]{4,12}$/.test(materialId))fail(AppError,400,'Некорректный ID материала.');
  const sourceLineId=item.sourceLineId==null||item.sourceLineId===''?null:trimmed(item.sourceLineId,500,'ID строки',AppError);
  return {name,unit,section,quantity:Number(quantity).toFixed(3),...(materialId?{materialId}:{}),...(sourceLineId?{sourceLineId}:{})};
 });
}
export function normalizeEstimatorCardDefinition(raw,{AppError}){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))fail(AppError,400,'Карточка: неверный формат.');
 const displayName=trimmed(raw.displayName,120,'Название карточки',AppError);
 const category=trimmed(raw.category??'OTHER',40,'Категория',AppError).toUpperCase();
 if(!/^[A-Z0-9_-]{2,40}$/.test(category))fail(AppError,400,'Категория: латинские буквы, цифры и _.');
 const unit=trimmed(raw.unit??'шт',30,'Единица',AppError);
 const supportsWater=boolean(raw.supportsWater),supportsSewer=boolean(raw.supportsSewer),supportsInstall=boolean(raw.supportsInstall);
 if(!supportsWater&&!supportsSewer&&!supportsInstall)fail(AppError,400,'Выбери хотя бы одну работу.');
 const waterPoints=points(raw.waterPoints,supportsWater,'Монтаж воды',AppError);
 const sewerPoints=points(raw.sewerPoints,supportsSewer,'Монтаж канализации',AppError);
 const notes=trimmed(raw.notes??'',1000,'Примечание',AppError,false);
 const recipeMode=raw.recipeMode==='SOURCE'?'SOURCE':'OWNER_OVERRIDE';
 const materials=recipeMode==='SOURCE'?[]:normalizeMaterials(raw.materials??[],AppError);
 return {displayName,category,unit,supportsWater,supportsSewer,supportsInstall,
  waterPoints,sewerPoints,notes,recipeMode,materials};
}
function sourceRecipe(cardKey){
 const item=SYSTEM.get(cardKey);
 if(!item||item.materialStatus!=='READY')return [];
 const standard=plumbingStandardForCard(cardKey);
 try{
  const r=calculatePlumbingEstimate({cardKey,tariff:'ECONOM',quantity:1,
   coldWaterPoints:0,hotWaterPoints:0,sewerPoints:0,chasingMeters:0,install:true,includeMaterials:true});
  return r.lines.filter(x=>x.kind==='MATERIAL').map(x=>({name:x.description,quantity:x.quantity,unit:x.unit,section:''}));
 }catch{return [];}
}
function sourceCard(key){
 const s=SYSTEM.get(key),std=plumbingStandardForCard(key);
 return {cardKey:key,sourceType:'SYSTEM',status:'active',displayName:s.displayName,
  category:s.category,unit:'шт',supportsWater:std.supportsWater,supportsSewer:std.supportsSewer,
  supportsInstall:std.supportsInstall,waterPoints:std.waterPoints??0,sewerPoints:std.sewerPoints??0,
  notes:'',recipeMode:'SOURCE',materials:sourceRecipe(key),materialStatus:s.materialStatus,revision:0};
}
function projected(row){
 return {cardKey:row.card_key,sourceType:row.source_type,status:row.status,
  displayName:row.display_name,category:row.category,unit:row.unit,
  supportsWater:row.supports_water,supportsSewer:row.supports_sewer,supportsInstall:row.supports_install,
  waterPoints:row.water_points,sewerPoints:row.sewer_points,notes:row.notes,
  recipeMode:row.recipe_mode,materials:row.materials,revision:row.revision};
}
// Optional catalog metadata. Missing MAT-01 schema is a supported legacy state.
async function materialSourceMetadata(db,items,AppError){
 const exists=(await db.query("SELECT to_regclass('public.mvp_material_source_refs') AS ref")).rows[0]?.ref;
 if(!exists)return items;
 const refs=(await db.query("SELECT f.card_key,f.source_line_id,f.original_name,f.base_unit,f.section,f.quantity::text,f.material_id,coalesce(m.redirect_to,m.material_id) AS canonical_id FROM public.mvp_material_source_refs f JOIN public.mvp_material_identities m USING(material_id) ORDER BY f.ref_id")).rows;
 const linkedIds=[...new Set(items.filter(c=>c.recipeMode==='OWNER_OVERRIDE').flatMap(c=>c.materials.map(m=>m.materialId).filter(Boolean)))];
 const canonical=new Map(linkedIds.length?(await db.query("SELECT material_id,coalesce(redirect_to,material_id) AS canonical_id FROM public.mvp_material_identities WHERE material_id=ANY($1::text[])",[linkedIds])).rows.map(x=>[x.material_id,x.canonical_id]):[]);
 for(const card of items){
  if(card.recipeMode==='SOURCE'&&card.sourceType==='SYSTEM'){
   const rows=refs.filter(f=>f.card_key===card.cardKey);
   if(!rows.length)continue;
   if(rows.length!==card.materials.length)fail(AppError,409,'Неполная связь исходного рецепта с каталогом.');
   card.materials=card.materials.map(m=>{
    const matches=rows.filter(f=>f.original_name===m.name&&f.base_unit===m.unit&&Number(f.quantity)===Number(m.quantity));
    if(matches.length!==1)fail(AppError,409,'Исходная связь рецепта не совпадает.');
    const f=matches[0];return {...m,section:f.section,materialId:f.material_id,canonicalMaterialId:f.canonical_id,sourceLineId:f.source_line_id};
   });
  }else if(card.recipeMode==='OWNER_OVERRIDE'){
   card.materials=card.materials.map((m,i)=>{
    if(m.materialId&&!canonical.has(m.materialId))fail(AppError,409,'Исторический ID связанного материала отсутствует.');
    return {...m,...(m.materialId?{canonicalMaterialId:canonical.get(m.materialId)}:{}),sourceLineId:m.sourceLineId||'OWNER:'+card.cardKey+':'+card.revision+':'+i};
   });
  }
 }
 return items;
}
async function lockLinkedRecipeAuthority(db,materials,AppError){
 if(materials.some(m=>m.materialId)){
  const exists=(await db.query("SELECT to_regclass('public.mvp_material_authority') AS ref")).rows[0]?.ref;
  if(!exists)fail(AppError,409,'Каталог материалов не установлен.');
  const phase=(await db.query("SELECT phase FROM public.mvp_material_authority WHERE id=1 FOR SHARE")).rows[0]?.phase;
  if(phase!=='CLEAN')fail(AppError,409,'Запись связанных рецептов пока закрыта.');
  // Same order as catalog writer: authority -> material lock -> estimator lock.
  await db.query('SELECT pg_advisory_xact_lock(20261202,4801)');
 }
}
async function validateLinkedRecipe(db,materials,AppError){
 const lines=new Set();
 for(const m of materials){
  if(m.sourceLineId){if(lines.has(m.sourceLineId))fail(AppError,400,'Повтор ID строки рецепта.');lines.add(m.sourceLineId);}
  if(!m.materialId)continue;
  if(!m.sourceLineId)fail(AppError,400,'Для связи нужен стабильный ID строки.');
  const row=(await db.query("SELECT c.base_unit,c.status FROM public.mvp_material_identities h JOIN public.mvp_material_identities c ON c.material_id=coalesce(h.redirect_to,h.material_id) WHERE h.material_id=$1",[m.materialId])).rows[0];
  if(!row||row.status!=='active'||row.base_unit!==m.unit)fail(AppError,409,'Связь материала и единицы требует проверки.');
 }
}
export async function estimatorCardsRead({pool,AppError,referencePricing=false}){
 try{
  const rows=(await pool.query('SELECT * FROM public.mvp_estimator_cards ORDER BY source_type,display_name,card_key LIMIT 500')).rows;
  const heatingRecipesReady=await heatingRecipeReady(pool);
  const allSystemRows=new Map(rows.filter(x=>x.source_type==='SYSTEM').map(x=>[x.card_key,x]));
  const overlays=new Map(rows.filter(x=>x.source_type==='SYSTEM'&&x.status==='active').map(x=>[x.card_key,x]));
  const systems=[...SYSTEM.keys()].map(key=>{
   const base=sourceCard(key),row=overlays.get(key);
   if(!row)return {...base,revision:allSystemRows.get(key)?.revision??0};
   const p=projected(row);
   return {...p,hasOverride:true,materials:p.recipeMode==='SOURCE'?base.materials:p.materials,
    materialStatus:p.recipeMode==='SOURCE'?base.materialStatus:(p.materials.length?'READY':'NOT_CONFIGURED')};
  });
  const users=rows.filter(x=>x.source_type==='USER').map(x=>({...projected(x),
   materialStatus:x.materials.length?'READY':'NOT_CONFIGURED'}));
  const heatingRecipes=heatingRecipesReady?[...HEAT_SYSTEM.values()].map(base=>{
   const row=overlays.get(base.cardKey);
   if(!row)return {...base,revision:allSystemRows.get(base.cardKey)?.revision??0};
   const p=projected(row);
   return {...p,hasOverride:true,materials:p.recipeMode==='SOURCE'?base.materials:p.materials,materialStatus:'READY'};
  }):[];
  return {ready:true,version:'EST_CARDS_01',heatingRecipesReady,heatingRecipes:await materialSourceMetadata(pool,heatingRecipes,AppError),items:await materialSourceMetadata(pool,systems.concat(users),AppError),...(referencePricing?{materialQuotePrices:await materialReferenceQuotePrices({pool,AppError})}:{})};
 }catch(e){
  if(e.code==='42P01'||e.code==='42703')fail(AppError,503,'Редактор карточек ещё не установлен в TEST PostgreSQL.');
  throw e;
 }
}
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export async function estimatorCardAction({pool,type,p,key,AppError,transactionClient=null}){
 if(!['estimator_card_save','estimator_card_archive','estimator_card_reset'].includes(type))
  fail(AppError,404,'Неизвестная операция карточки.');
 const inputKey=String(p?.cardKey||'').trim();
 const cardKey=/^USR:/i.test(inputKey)?'USR:'+inputKey.slice(4).toLowerCase():inputKey.toUpperCase();
 if(cardKey&&(!SYSTEM.has(cardKey)&&!HEAT_SYSTEM.has(cardKey)&&!validId.test(cardKey)))fail(AppError,400,'Карточка не найдена.');
 if(!cardKey&&type!=='estimator_card_save')fail(AppError,400,'Выбери карточку.');
 if(cardKey===' '||cardKey.length>64)fail(AppError,400,'Код карточки неверен.');
 const revision=p?.revision;
 if(cardKey&&(!Number.isInteger(Number(revision))||Number(revision)<0||Number(revision)>2147483647))
  fail(AppError,400,'Версия карточки неверна.');
 const definition=type==='estimator_card_save'?normalizeEstimatorCardDefinition(p,{AppError}):null;
 const heatBase=HEAT_SYSTEM.get(cardKey),isSystem=SYSTEM.has(cardKey)||!!heatBase;
 if(heatBase&&definition&&['displayName','category','unit','supportsWater','supportsSewer','supportsInstall','waterPoints','sewerPoints'].some(k=>definition[k]!==heatBase[k]))fail(AppError,400,'Код, название и тип комплектации отопления неизменны.');
 const normalized={type,cardKey,revision:cardKey?Number(revision):null,definition};
 if(type==='estimator_card_save'&&isSystem&&definition.recipeMode==='SOURCE'){
  // SOURCE means preserving the immutable, built-in source recipe.
  normalized.definition.materials=[];
 }
 const digest=hash(normalized),client=transactionClient??await pool.connect();
 try{
  if(!transactionClient)await client.query('BEGIN');
  if(heatBase&&!await heatingRecipeReady(client))fail(AppError,503,'Редактирование рецептов отопления ещё не установлено.');
  const claim=await client.query('INSERT INTO public.mvp_estimator_card_requests(request_key,action,payload_sha256) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING request_key',
   [key,type,digest]);
  if(!claim.rowCount){
   const old=(await client.query('SELECT action,payload_sha256,response FROM public.mvp_estimator_card_requests WHERE request_key=$1',[key])).rows[0];
   if(!old||old.action!==type||old.payload_sha256!==digest)fail(AppError,409,'Ключ сохранения уже использован для другой карточки.');
   if(!transactionClient)await client.query('COMMIT');return {...old.response,deduplicated:true};
  }
  if(definition)await lockLinkedRecipeAuthority(client,definition.materials,AppError);
  await client.query('SELECT pg_advisory_xact_lock(20261114,3501)');
  let current=null;
  if(cardKey){
   current=(await client.query('SELECT * FROM public.mvp_estimator_cards WHERE card_key=$1 FOR UPDATE',[cardKey])).rows[0]||null;
   if(isSystem){
    const currRevision=current?.revision??0;
    if(currRevision!==Number(revision))fail(AppError,409,'Системная карточка изменена. Обнови экран.');
   }else{
    if(!current||current.source_type!=='USER')fail(AppError,404,'Карточка не найдена.');
    if(current.revision!==Number(revision))fail(AppError,409,'Карточка изменена. Обнови экран.');
   }
  }
  let stored;
  if(type==='estimator_card_save'){
   await validateLinkedRecipe(client,definition.materials,AppError);
   if(heatBase)for(const m of definition.materials.filter(x=>x.materialId)){
    const row=(await client.query("SELECT name FROM public.mvp_material_identities WHERE material_id=$1 AND is_canonical AND status='active' FOR SHARE",[m.materialId])).rows[0];
    if(row?.name!==m.name)fail(AppError,409,'Название рецепта должно точно совпадать с активным материалом по ID.');
   }
   // Old unlinked recipes remain supported; linked metadata is never implicitly stripped.
   if(current?.recipe_mode==='OWNER_OVERRIDE'&&definition.recipeMode==='OWNER_OVERRIDE'){
    const next=new Map(definition.materials.filter(m=>m.sourceLineId).map(m=>[m.sourceLineId,m]));
    for(const m of current.materials||[]){
     if(m.materialId&&next.has(m.sourceLineId)&&!next.get(m.sourceLineId).materialId)fail(AppError,409,'Связь материала нельзя удалить неявно.');
    }
   }
   const existing=await client.query('SELECT card_key,category,display_name FROM public.mvp_estimator_cards WHERE status=$1 AND category=$2 AND lower(display_name)=lower($3) AND card_key<>$4 LIMIT 1',
    ['active',definition.category,definition.displayName,cardKey]);
   if(existing.rowCount)fail(AppError,409,'Уже есть карточка с таким названием и категорией.');
   const clashes=[...SYSTEM,...HEAT_SYSTEM].some(([k,v])=>k!==cardKey&&v.category===definition.category&&
    v.displayName.toLocaleLowerCase('ru')===definition.displayName.toLocaleLowerCase('ru'));
   if(clashes)fail(AppError,409,'Название совпадает с системной карточкой.');
   if(cardKey){
    if(!isSystem&&current.status!=='active')fail(AppError,409,'Карточка в архиве; редактирование отключено.');
    const nextVersion=(current?.revision??0)+1;
    const values=[definition.displayName,definition.category,definition.unit,definition.supportsWater,
     definition.supportsSewer,definition.supportsInstall,definition.waterPoints,definition.sewerPoints,
     definition.notes,isSystem?definition.recipeMode:'OWNER_OVERRIDE',JSON.stringify(definition.materials)];
    if(current){
     stored=(await client.query(
      'UPDATE public.mvp_estimator_cards SET status=$2,display_name=$3,category=$4,unit=$5,supports_water=$6,supports_sewer=$7,supports_install=$8,water_points=$9,sewer_points=$10,notes=$11,recipe_mode=$12,materials=$13::jsonb,revision=revision+1,updated_at=now() WHERE card_key=$1 RETURNING *',
      [cardKey,'active',...values])).rows[0];
    }else{
     stored=(await client.query(
      'INSERT INTO public.mvp_estimator_cards(card_key,source_type,display_name,category,unit,supports_water,supports_sewer,supports_install,water_points,sewer_points,notes,recipe_mode,materials) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING *',
      [cardKey,'SYSTEM',...values])).rows[0];
    }
   }else{
    const id=randomUUID(),newKey='USR:'+id;
    stored=(await client.query(
     "INSERT INTO public.mvp_estimator_cards(id,card_key,source_type,display_name,category,unit,supports_water,supports_sewer,supports_install,water_points,sewer_points,notes,recipe_mode,materials) VALUES($1,$2,'USER',$3,$4,$5,$6,$7,$8,$9,$10,$11,'OWNER_OVERRIDE',$12::jsonb) RETURNING *",
     [id,newKey,definition.displayName,definition.category,definition.unit,definition.supportsWater,
      definition.supportsSewer,definition.supportsInstall,definition.waterPoints,definition.sewerPoints,
      definition.notes,JSON.stringify(definition.materials)])).rows[0];
   }
  }else if(type==='estimator_card_archive'){
   if(isSystem||current.status==='archived')fail(AppError,409,'Можно архивировать только активную пользовательскую карточку.');
   stored=(await client.query("UPDATE public.mvp_estimator_cards SET status='archived',revision=revision+1,updated_at=now() WHERE card_key=$1 RETURNING *",[cardKey])).rows[0];
  }else{
   if(!isSystem||!current||current.status!=='active')fail(AppError,409,'Только изменённая системная карточка может быть сброшена.');
   stored=(await client.query("UPDATE public.mvp_estimator_cards SET status='archived',revision=revision+1,updated_at=now() WHERE card_key=$1 RETURNING *",[cardKey])).rows[0];
  }
  const result={saved:true,cardKey:stored.card_key,revision:stored.revision,status:stored.status,
   sourceType:stored.source_type};
  await client.query('UPDATE public.mvp_estimator_card_requests SET response=$2::jsonb WHERE request_key=$1',[key,JSON.stringify(result)]);
  if(!transactionClient)await client.query('COMMIT');
  return result;
 }catch(error){
  if(!transactionClient)await client.query('ROLLBACK').catch(()=>{});
  if(error.code==='23505'||error.code==='23514')fail(AppError,409,'Конфликт имени или свойств карточки. Проверь данные и обнови экран.');
  if(error.code==='42P01'||error.code==='42703')fail(AppError,503,'Редактор карточек ещё не установлен в TEST PostgreSQL.');
  throw error;
 }finally{if(!transactionClient)client.release();}
}
