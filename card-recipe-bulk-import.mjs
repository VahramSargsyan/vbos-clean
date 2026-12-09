// Create-only card and append-only recipe packages; one existing writer, existing receipts, no schema changes.
import {createHash} from 'node:crypto';
import {packageDigest,packageKey,selection} from './bulk-import-contract.mjs';
import {normalizeEstimatorCardDefinition,estimatorCardsRead,estimatorCardAction} from './estimator-cards.mjs';
import {buildMaterialIndex,exactAliasCandidates,normalizeMaterialLookup,resolveMaterialId} from './material-catalog-contract.mjs';
const op='card_recipes.append',createOp='cards.create';
const nameKey=(name,category)=>JSON.stringify([String(category??'OTHER').trim().toUpperCase(),String(name??'').replace(/\s+/g,' ').trim().toLocaleLowerCase('ru')]);
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fail=(E,status,msg)=>{throw new E(status,msg);};
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const fields=(x,allowed,E)=>{if(!obj(x)||Object.keys(x).some(k=>!allowed.includes(k)))fail(E,400,'INVALID_RECIPE_FIELDS');};
const str=(v,max,E,empty=false)=>{if(typeof v!=='string'||v.length>max||(!empty&&!v.trim())||/[\u0000-\u001f\u007f]/u.test(v))fail(E,400,'INVALID_RECIPE_TEXT');return v.trim().normalize('NFC');};
const keyOf=k=>/^USR:/i.test(k)?'USR:'+k.slice(4).toLowerCase():k.toUpperCase();
export function planCardRecipes(packet,{cards,materials,aliases,storedCount=0},E){
 const creating=packet?.operation===createOp;
 const digest=packageDigest(packet,E,creating?createOp:op);
 const index=buildMaterialIndex(materials.map(m=>({id:m.material_id,name:m.name,unit:m.base_unit,redirectTo:m.redirect_to})));
 const active=new Map(materials.filter(m=>m.status==='active'&&m.redirect_to==null).map(m=>[m.material_id,m]));
 const names=aliases.filter(a=>a.status==='active').map(a=>({materialId:a.material_id,name:a.original_name}));
 const cardMap=new Map(cards.map(c=>[keyOf(c.cardKey),c]));
 const keys=packet.rows.map(x=>creating?nameKey(x?.displayName,x?.category):typeof x?.cardKey==='string'?keyOf(x.cardKey.trim()):'');
 const plans=[];
 const rows=packet.rows.map((raw,i)=>{
  const out={index:i,name:creating?(typeof raw?.displayName==='string'?raw.displayName.slice(0,120):''):keys[i],status:'invalid',message:'',materials:[]};
  try{
   let key,card;
   if(creating){
    fields(raw,['displayName','category','unit','supportsWater','supportsSewer','supportsInstall','waterPoints','sewerPoints','notes','materials'],E);
    for(const flag of ['supportsWater','supportsSewer','supportsInstall'])if(raw[flag]!==undefined&&typeof raw[flag]!=='boolean')fail(E,400,'Работы должны быть указаны как true/false.');
    const d=normalizeEstimatorCardDefinition({...raw,recipeMode:'OWNER_OVERRIDE',materials:[]},{AppError:E});
    key=nameKey(d.displayName,d.category);
    card={...d,materials:[],status:'active'};
    out.name=d.displayName;out.category=d.category;out.unit=d.unit;out.notes=d.notes;
    out.actionCode=[d.supportsWater?'Вода: '+d.waterPoints:null,d.supportsSewer?'Канализация: '+d.sewerPoints:null,d.supportsInstall?'Монтаж':null].filter(Boolean).join(', ');
    if(cards.some(c=>nameKey(c.displayName,c.category)===key))fail(E,409,'Карточка с таким названием и категорией уже существует; редактируй её отдельно.');
    if(storedCount>=500)fail(E,409,'CARD_CATALOG_LIMIT_REQUIRES_REVIEW');
   }else{
    fields(raw,['cardKey','materials'],E);
    key=keyOf(str(raw.cardKey,64,E));card=cardMap.get(key);
    if(!card||card.status!=='active')fail(E,409,'Карточка не найдена или архивирована.');
    out.name=card.displayName;out.cardKey=key;out.revision=card.revision;
    if(card.recipeMode==='SOURCE'&&card.materialStatus==='REQUIRES_VARIANT')fail(E,409,'Сначала выбери вариант подключения; автоматическое смешивание рецептов запрещено.');
   }
   if(keys.filter(k=>k===key).length!==1)fail(E,409,'Карточка повторяется в файле.');
   if(!Array.isArray(raw.materials)||raw.materials.length<(creating?0:1)||raw.materials.length>100)fail(E,400,'Некорректный список материалов (максимум 100 строк).');
   const existing=card.materials.map(m=>({...m})), additions=[],seen=new Set();
   for(const [j,m] of raw.materials.entries()){
    fields(m,['materialId','name','unit','quantity','section'],E);
    const name=str(m.name,120,E),unit=str(m.unit,30,E),section=str(m.section??'',80,E,true);
    const q=String(m.quantity??'').replace(',','.');
    if(!/^\d{1,5}(?:\.\d{1,3})?$/.test(q)||Number(q)<=0||Number(q)>100000)fail(E,400,'Некорректное количество: '+name);
    const matches=exactAliasCandidates(index,names,name,unit).filter(id=>active.has(id));
    let id;
    if(m.materialId!==undefined){
     const supplied=str(m.materialId,40,E);
     if(!index.has(supplied))fail(E,409,'Неизвестный ID: '+name);
     id=resolveMaterialId(index,supplied);
     if(!matches.includes(id))fail(E,409,'ID, название или единица не совпадают: '+name);
    }else{
     if(matches.length!==1)fail(E,409,'Нет единственного точного материала и единицы: '+name);
     id=matches[0];
    }
    if(seen.has(id))fail(E,409,'Материал повторяется в карточке: '+name);
    seen.add(id);
    const quantity=Number(q).toFixed(3);
    const old=existing.filter(v=>v.materialId?resolveMaterialId(index,v.materialId)===id:v.unit===unit&&(normalizeMaterialLookup(v.name)===normalizeMaterialLookup(name)||exactAliasCandidates(index,names,v.name,v.unit).includes(id)));
    if(old.length){
     if(old.length!==1||Number(old[0].quantity)!==Number(quantity)||(old[0].section??'')!==section||!old[0].materialId)fail(E,409,'Материал уже есть с другой нормой, разделом или без связи: '+name);
     out.materials.push({name,unit,quantity,section,materialId:id,status:'existing'});continue;
    }
    additions.push({name:active.get(id).name,unit,quantity,section,materialId:id,sourceLineId:'BULK:'+digest+':'+i+':'+j});
    out.materials.push({name:active.get(id).name,unit,quantity,section,materialId:id,status:'new'});
   }
   if(!creating&&!additions.length)return {...out,status:'existing',message:'Все позиции уже существуют.'};
   const definition=normalizeEstimatorCardDefinition({...card,recipeMode:'OWNER_OVERRIDE',materials:existing.concat(additions)},{AppError:E});
   plans[i]=creating?definition:{cardKey:key,revision:card.revision,...definition};
   return {...out,status:'new',message:creating?'Создать карточку с '+additions.length+' поз. материалов.':'Добавить '+additions.length+' поз.; существующие '+existing.length+' сохранены.'};
  }catch(e){
   if(![400,409].includes(e.status))throw e;
   return {...out,status:e.status===409?'conflict':'invalid',message:e.message};
  }
 });
 const counts={total:rows.length,new:0,existing:0,possible_duplicate:0,conflict:0,invalid:0};
 for(const row of rows)counts[row.status]++;
 return {packageDigest:digest,previewDigest:sha({digest,rows,plans,...(creating?{storedCount}:{})}),rows,counts,plans};
}
async function snapshot(c,E){
 const total=(await c.query('SELECT count(*)::int AS n FROM public.mvp_estimator_cards')).rows[0].n;
 if(total>500)fail(E,409,'CARD_CATALOG_LIMIT_REQUIRES_REVIEW');
 const catalog=await estimatorCardsRead({pool:c,AppError:E});
 const cards=[...catalog.items,...(catalog.heatingRecipes??[])];
 const materials=(await c.query('SELECT material_id,name,base_unit,status,redirect_to FROM public.mvp_material_identities ORDER BY material_id LIMIT 5001')).rows;
 const aliases=(await c.query('SELECT material_id,original_name,status FROM public.mvp_material_aliases ORDER BY alias_id LIMIT 20001')).rows;
 if(materials.length>5000||aliases.length>20000)fail(E,409,'MATERIAL_CATALOG_LIMIT_REQUIRES_REVIEW');
 return {cards,materials,aliases,storedCount:total};
}
export async function cardRecipeImport({pool,body,mode,authorizeOwner,AppError:E}){
 if(!await authorizeOwner())fail(E,401,'Требуется вход владельца.');
 if(!['preview','confirm'].includes(mode))fail(E,400,'INVALID_IMPORT_MODE');
 fields(body,mode==='preview'?['packet']:['packet','selected','previewDigest'],E);
 const {packet}=body,creating=packet?.operation===createOp,digest=packageDigest(packet,E,creating?createOp:op);
 const kind=creating?'cards_bulk_v1':'card_recipes_bulk_v1';
 const selected=mode==='confirm'?selection(body.selected,packet.rows.length,E):null;
 const keys=packet.rows.map((_,i)=>packageKey(digest+':'+i,creating?'CARD_CREATE':'CARD_RECIPE'));
 const c=await pool.connect();
 try{
  await c.query(mode==='preview'?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');
  const phase=(await c.query('SELECT phase FROM public.mvp_material_authority WHERE id=1'+(mode==='confirm'?' FOR SHARE':''))).rows[0]?.phase;
  if(phase!=='CLEAN')fail(E,409,'Запись связанных рецептов закрыта.');
  if(mode==='confirm'){
   // Same lock order as canonical material/card writers; all selected cards commit together.
   await c.query('SELECT pg_advisory_xact_lock(20261202,4801)');
   await c.query('SELECT pg_advisory_xact_lock(20261114,3501)');
  }
  const prior=(await c.query('SELECT request_key,response,action FROM public.mvp_estimator_card_requests WHERE request_key=ANY($1::uuid[])',[keys])).rows;
  const finish=async inserted=>{
   const result={state:'imported',receipt:{kind,packageDigest:digest,count:inserted.length,inserted}};
   await c.query('COMMIT');return result;
  };
  if(prior.length){
   const items=prior.map(x=>x.response?.recipeBulk);
   if(items.some((x,i)=>!x||x.packageDigest!==digest||keys[x.index]!==prior[i].request_key||prior[i].action!=='estimator_card_save'))fail(E,409,'RECIPE_RECEIPT_CONFLICT');
   const indices=items.map(x=>x.index).sort((a,b)=>a-b);
   if(items.some(x=>JSON.stringify(x.selected)!==JSON.stringify(indices))||(selected&&JSON.stringify(selected)!==JSON.stringify(indices)))fail(E,409,'RECIPE_SELECTION_ALREADY_COMMITTED');
   return await finish(items.sort((a,b)=>a.index-b.index).map(x=>x.entry));
  }
  const current=await snapshot(c,E),plan=planCardRecipes(packet,current,E);
  if(mode==='preview'){
   const {plans,...view}=plan;await c.query('COMMIT');return {state:'preview',...view};
  }
  if(body.previewDigest!==plan.previewDigest)fail(E,409,'Рецепты или материалы изменились. Проверь файл снова.');
  if(selected.some(i=>plan.rows[i].status!=='new'||!plan.plans[i]))fail(E,409,'Выбрана недоступная карточка.');
  if(creating&&current.storedCount+selected.length>500)fail(E,409,'CARD_CATALOG_LIMIT_REQUIRES_REVIEW');
  const inserted=[];
  for(const i of selected){
   const result=await estimatorCardAction({pool,type:'estimator_card_save',p:plan.plans[i],key:keys[i],AppError:E,transactionClient:c});
   if(!result.saved||result.deduplicated)fail(E,409,'RECIPE_SAVE_NOT_CONFIRMED');
   const entry={entityId:result.cardKey,data:{name:plan.rows[i].name,revision:result.revision,added:plan.rows[i].materials.filter(m=>m.status==='new').length}};
   await c.query('UPDATE public.mvp_estimator_card_requests SET response=response||$2::jsonb WHERE request_key=$1',[keys[i],JSON.stringify({recipeBulk:{packageDigest:digest,selected,index:i,entry}})]);
   inserted.push(entry);
  }
  return await finish(inserted);
 }catch(e){await c.query('ROLLBACK').catch(()=>{});if(['42P01','42703'].includes(e.code))fail(E,503,'Каталог карточек или материалов не установлен.');throw e;}
 finally{c.release();}
}
