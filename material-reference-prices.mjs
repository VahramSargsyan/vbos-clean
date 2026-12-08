// Simple owner reference prices, NOT Finance/purchases/estimator labor or calculation authority.
import {createHash} from 'node:crypto';
import {packageDigest,selection,stable} from './bulk-import-contract.mjs';
import {normalizeMaterialLookup} from './material-catalog-contract.mjs';
const operation='material_prices.upsert',kind='material_prices_bulk_v1';
const bad=(E,m,status=400)=>{throw new E(status,m);};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function label(v,max,E){
 if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))bad(E,'INVALID_NAME_OR_UNIT');
 const s=v.trim().normalize('NFC');if(s.length>max)bad(E,'INVALID_NAME_OR_UNIT');return s;
}
function amount(v,E){
 if(typeof v==='number'&&Number.isSafeInteger(v))v=String(v);
 if(typeof v!=='string'||!/^\d{1,10}(?:\.\d{1,2})?$/.test(v))bad(E,'INVALID_PRICE_AMD');
 const [a,b='']=v.split('.'),cents=BigInt(a)*100n+BigInt(b.padEnd(2,'0'));
 if(cents<=0n||cents>100000000000n)bad(E,'INVALID_PRICE_AMD');
 return String(cents/100n)+'.'+String(cents%100n).padStart(2,'0');
}
export function normalizeReferencePrice(raw,E){
 if(!obj(raw)||Object.keys(raw).some(k=>!['name','unit','priceAMD'].includes(k)))bad(E,'INVALID_PRICE_FIELDS');
 const name=label(raw.name,500,E),unit=label(raw.unit,30,E),nameKey=normalizeMaterialLookup(name),unitKey=normalizeMaterialLookup(unit);
 if(nameKey.length>500||unitKey.length>30)bad(E,'INVALID_NAME_OR_UNIT');
 return {name,unit,nameKey,unitKey,priceAMD:amount(raw.priceAMD,E)};
}
const key=x=>JSON.stringify([x.nameKey,x.unitKey]);
const item=x=>({id:x.id,name:x.name,unit:x.unit,priceAMD:x.price_amd,revision:x.revision});
const cols='id,name,unit,name_key,unit_key,price_amd::text AS price_amd,revision';
function dbError(e,E){
 if(['42P01','42703'].includes(e.code))bad(E,'Прайс материалов ещё не подготовлен.',503);
 if(['23505','23514','22003'].includes(e.code))bad(E,'PRICE_CONFLICT',409);
 throw e;
}
export async function materialPricesRead({pool,params,AppError:E}){
 const q=params.get('q')??'',raw=params.get('offset')??'0';
 if(q.length>500||!/^\d{1,6}$/.test(raw)||Number(raw)>100000)bad(E,'INVALID_PRICE_QUERY');
 const offset=Number(raw),needle=q.trim()?normalizeMaterialLookup(q):'';
 try{
  const r=(await pool.query('SELECT '+cols+' FROM public.mvp_estimator_material_reference_prices WHERE strpos(name_key,$1)>0 OR $1=\'\' ORDER BY name_key,unit_key,id LIMIT 101 OFFSET $2',[needle,offset])).rows;
  return {ready:true,items:r.slice(0,100).map(item),nextOffset:r.length>100?offset+100:null};
 }catch(e){dbError(e,E);}
}
export async function materialPricesImport({pool,body,mode,authorizeOwner,AppError:E}){
 if(typeof authorizeOwner!=='function'||await authorizeOwner()!==true)bad(E,'OWNER_REQUIRED',403);
 if(!obj(body)||Object.keys(body).some(k=>!['packet','selected','previewDigest'].includes(k))||!['preview','confirm'].includes(mode))bad(E,'INVALID_IMPORT_REQUEST');
 const packet=body.packet,digest=packageDigest(packet,E,operation),selected=mode==='confirm'?selection(body.selected,packet.rows.length,E):null;
 if(selected&&(typeof body.previewDigest!=='string'||!/^[a-f0-9]{64}$/.test(body.previewDigest)))bad(E,'PREVIEW_REQUIRED');
 const normalized=packet.rows.map(raw=>{try{return {value:normalizeReferencePrice(raw,E)};}catch(e){if(e.status!==400)throw e;return {error:e.message};}});
 const valid=normalized.flatMap(x=>x.value?[x.value]:[]);
 const c=await pool.connect();
 try{
  await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(20261207,4802)');
  const old=(await c.query('SELECT response FROM public.mvp_estimator_material_reference_price_requests WHERE package_digest=$1',[digest])).rows[0];
  if(old){
   if(old.response?.kind!==kind||old.response.packageDigest!==digest||selected&&JSON.stringify(selected)!==JSON.stringify(old.response.selected))bad(E,'PACKAGE_ALREADY_IMPORTED',409);
   await c.query('COMMIT');return {state:'imported',receipt:old.response};
  }
  const snapshot=(await c.query('SELECT '+cols+' FROM public.mvp_estimator_material_reference_prices WHERE (name_key,unit_key) IN (SELECT * FROM unnest($1::text[],$2::text[])) ORDER BY name_key,unit_key',[valid.map(x=>x.nameKey),valid.map(x=>x.unitKey)])).rows;
  const existing=new Map(snapshot.map(x=>[key({nameKey:x.name_key,unitKey:x.unit_key}),x]));
  const counts={total:normalized.length,new:0,update:0,existing:0,possible_duplicate:0,conflict:0,invalid:0};
  const rows=normalized.map((entry,index)=>{
   if(entry.error)return {index,status:'invalid',message:entry.error};
   const v=entry.value,k=key(v),x=existing.get(k),display={index,name:v.name,unit:v.unit,priceAMD:v.priceAMD,beforeAMD:x?.price_amd??null};
   if(valid.filter(a=>key(a)===k).length!==1)return {...display,status:'conflict',message:'Повтор названия и единицы в файле'};
   if(!x)return {...display,status:'new',message:'Новая справочная цена'};
   if(x.price_amd===v.priceAMD)return {...display,status:'existing',message:'Цена уже сохранена'};
   return {...display,status:'update',message:'Изменить существующую цену',matches:[x.id]};
  });
  for(const row of rows)counts[row.status]++;
  const previewDigest=createHash('sha256').update(stable({digest,snapshot,rows},E)).digest('hex');
  if(mode==='preview'){await c.query('COMMIT');return {state:'preview',packageDigest:digest,previewDigest,rows,counts};}
  if(body.previewDigest!==previewDigest)bad(E,'PREVIEW_CHANGED',409);
  if(selected.some(i=>!['new','update'].includes(rows[i]?.status)))bad(E,'SELECTION_NOT_ALLOWED',409);
  const inserted=[];
  for(const i of selected){
   const v=normalized[i].value,x=existing.get(key(v));
   const r=x?await c.query('UPDATE public.mvp_estimator_material_reference_prices SET price_amd=$1,revision=revision+1,updated_at=now() WHERE id=$2 AND revision=$3 RETURNING '+cols,[v.priceAMD,x.id,x.revision]):
    await c.query('INSERT INTO public.mvp_estimator_material_reference_prices(name,unit,name_key,unit_key,price_amd) VALUES($1,$2,$3,$4,$5) RETURNING '+cols,[v.name,v.unit,v.nameKey,v.unitKey,v.priceAMD]);
   if(r.rowCount!==1)bad(E,'PRICE_CHANGED',409);
   inserted.push({index:i,entityId:r.rows[0].id,beforeAMD:x?.price_amd??null,data:item(r.rows[0])});
  }
  const receipt={kind,packageDigest:digest,previewDigest,selected,inserted,count:inserted.length};
  await c.query('INSERT INTO public.mvp_estimator_material_reference_price_requests(package_digest,response) VALUES($1,$2::jsonb)',[digest,JSON.stringify(receipt)]);
  await c.query('COMMIT');return {state:'imported',receipt};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});dbError(e,E);}finally{c.release();}
}

// Read-only quote projection: canonical identity + exact normalized name/unit, never fuzzy or purchase prices.
export async function materialReferenceQuotePrices({pool,AppError:E}){
 const tables=(await pool.query("SELECT to_regclass('public.mvp_material_identities') AS identities,to_regclass('public.mvp_estimator_material_reference_prices') AS prices")).rows[0];
 if(!tables?.identities||!tables?.prices)return {};
 const identities=(await pool.query("SELECT material_id,name,base_unit FROM public.mvp_material_identities WHERE is_canonical AND status='active' ORDER BY material_id LIMIT 10001")).rows;
 if(identities.length>10000)bad(E,'Слишком большой каталог для расчёта.',503);
 const keys=identities.map(x=>({id:x.material_id,unit:x.base_unit,nameKey:normalizeMaterialLookup(x.name),unitKey:normalizeMaterialLookup(x.base_unit)}));
 const hits=new Map();for(const x of keys)hits.set(key(x),(hits.get(key(x))||0)+1);
 const rows=(await pool.query('SELECT '+cols+' FROM public.mvp_estimator_material_reference_prices WHERE (name_key,unit_key) IN (SELECT * FROM unnest($1::text[],$2::text[]))',[keys.map(x=>x.nameKey),keys.map(x=>x.unitKey)])).rows;
 const byKey=new Map(rows.map(x=>[key({nameKey:x.name_key,unitKey:x.unit_key}),x]));
 const out={};for(const x of keys){const p=byKey.get(key(x));if(hits.get(key(x))!==1||!p)continue;const m=/^(\\d+)\\.00$/.exec(p.price_amd);if(!m)continue;out[x.id]={unit:x.unit,priceAMD:String(BigInt(m[1])),revision:p.revision};}return out;
}
