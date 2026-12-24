import {createHash} from 'node:crypto';
import {verifyMagistralIdentityTx,verifyMagistralAccessoriesTx} from './estimate-combined-contract.mjs';
import {normalizeTemplate,templateMagistrals} from './public/estimate-template-contract.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=(AppError,status,message)=>{throw new AppError(status,message);};
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export async function estimateTemplatesRead({pool,AppError}){
 try{
  const result=await pool.query('SELECT id,name,revision,configuration FROM public.mvp_estimator_templates WHERE deleted_at IS NULL ORDER BY name,id LIMIT 500');
  return {items:result.rows};
 }catch(e){if(e.code==='42P01')fail(AppError,503,'Хранилище шаблонов не установлено.');throw e;}
}
export async function estimateTemplateAction({pool,body,AppError}){
 const {type,id,requestKey,revision}=body??{};
 if(!['create','update','delete'].includes(type)||!uuid.test(id??'')||!uuid.test(requestKey??''))fail(AppError,400,'Неверный запрос шаблона.');
 if(type!=='create'&&(!Number.isInteger(revision)||revision<1||revision>=2147483647))fail(AppError,400,'Неверная версия шаблона.');
 let name=null,configuration=null;
 if(type!=='delete'){
  name=typeof body.name==='string'?body.name.trim():'';
  if(!name||name.length>180)fail(AppError,400,'Укажи название шаблона (до 180 символов).');
  try{configuration=normalizeTemplate(body.configuration);}catch(e){fail(AppError,400,e.message);}
 }
 const normalized={type,id:id.toLowerCase(),revision:type==='create'?null:revision,name,configuration};
 const hash=digest(normalized),db=await pool.connect();
 try{
  await db.query('BEGIN');
  const claim=await db.query('INSERT INTO public.mvp_estimator_template_requests(request_key,payload_sha256) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING request_key',[requestKey,hash]);
  if(!claim.rowCount){
   const old=(await db.query('SELECT payload_sha256,response FROM public.mvp_estimator_template_requests WHERE request_key=$1',[requestKey])).rows[0];
   if(old?.payload_sha256!==hash||!old.response)fail(AppError,409,'Ключ запроса уже использован.');
   await db.query('COMMIT');return {...old.response,deduplicated:true};
  }
  let item;
  if(type==='create'){
   for(const m of templateMagistrals(configuration))await verifyMagistralIdentityTx(db,m,AppError);
   await verifyMagistralAccessoriesTx(db,templateMagistrals(configuration),AppError);
   await db.query('SELECT pg_advisory_xact_lock(151106,20261212)');
   const count=(await db.query('SELECT count(*)::int AS n FROM public.mvp_estimator_templates WHERE deleted_at IS NULL')).rows[0].n;
   if(count>=500)fail(AppError,409,'Достигнут лимит 500 шаблонов.');
   item=(await db.query('INSERT INTO public.mvp_estimator_templates(id,name,configuration) VALUES($1,$2,$3::jsonb) RETURNING id,name,revision,configuration',[id,name,JSON.stringify(configuration)])).rows[0];
  }else{
   const old=(await db.query('SELECT revision,deleted_at,configuration FROM public.mvp_estimator_templates WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!old||old.deleted_at)fail(AppError,404,'Шаблон не найден.');
   if(old.revision!==revision)fail(AppError,409,'Шаблон изменён в другом сеансе. Открой его заново.');
   if(type==='update'){
    if(old.configuration?.roomPlan&&!configuration.roomPlan)fail(AppError,409,'Шаблон содержит помещения. Нельзя перезаписать его обычным шаблоном.');
    // A pure rename may keep unavailable historical configurations, but a new or
    // changed position must be active and canonical at write time.
    const unchanged=new Map(),changed=[];
    const key=m=>JSON.stringify([m.system,m.materialId,m.length,m.mount??null,m.corners90??null,m.corners45??null,m.beams??null,m.insulationMode??null,m.insulationLength??null,m.insulationMaterialId??null]);
    for(const m of templateMagistrals(old.configuration))unchanged.set(key(m),(unchanged.get(key(m))??0)+1);
    for(const m of templateMagistrals(configuration)){
     const k=key(m),count=unchanged.get(k)??0;
     if(count)unchanged.set(k,count-1);else{await verifyMagistralIdentityTx(db,m,AppError);changed.push(m);}
    }
    await verifyMagistralAccessoriesTx(db,changed,AppError);
   }
   item=(type==='delete'?await db.query('UPDATE public.mvp_estimator_templates SET deleted_at=now(),revision=revision+1 WHERE id=$1 RETURNING id,revision',[id]):await db.query('UPDATE public.mvp_estimator_templates SET name=$2,configuration=$3::jsonb,revision=revision+1 WHERE id=$1 RETURNING id,name,revision,configuration',[id,name,JSON.stringify(configuration)])).rows[0];
  }
  const response={saved:true,item,deleted:type==='delete'};
  await db.query('UPDATE public.mvp_estimator_template_requests SET response=$2::jsonb WHERE request_key=$1',[requestKey,JSON.stringify(response)]);
  await db.query('COMMIT');return response;
 }catch(e){await db.query('ROLLBACK').catch(()=>{});if(e.code==='42P01')fail(AppError,503,'Хранилище шаблонов не установлено.');if(e.code==='23505')fail(AppError,409,'Шаблон уже существует.');throw e;}finally{db.release();}
}
