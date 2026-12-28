import {createHash,sign,timingSafeEqual} from 'node:crypto';
import {crmCreateSpecs,normalizeCrmCreate} from './assistant-crm-create-contract.mjs';
export const assistantCrmRoutes=Object.freeze({'/api/assistant/lead-create':'lead','/api/assistant/object-create':'object','/api/assistant/order-create':'order'});
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=v=>createHash('sha256').update(v).digest('hex');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function parseCrmCreate(scope,body,E){
 const bad=()=>new E(400,'AI_CRM_CREATE_INVALID_INPUT');
 if(!Object.hasOwn(crmCreateSpecs,scope)||!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||!Object.hasOwn(body,scope)||typeof body.requestId!=='string'||!uuid4.test(body.requestId))throw bad();
 let p;try{p=normalizeCrmCreate(scope,body[scope]);}catch{throw bad();}
 const requestId=body.requestId.toLowerCase(),bytes=Buffer.from(hash(`VBOS/AI/PROD/${scope}_create/v1:${requestId}`),'hex').subarray(0,16);bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const h=bytes.toString('hex'),requestKey=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');return {requestId,requestKey,p,payloadDigest:hash(JSON.stringify(p))};
}
export async function runCrmCreate({scope,body,permit,AppError,pool,create}){
 if(!Object.hasOwn(crmCreateSpecs,scope)||permit.scope!==scope)throw new AppError(403,'AI_CRM_CREATE_SCOPE');
 const spec=crmCreateSpecs[scope],{requestId,requestKey,p,payloadDigest}=parseCrmCreate(scope,body,AppError);
 if(requestId!==permit.requestId||!eq(payloadDigest,permit.payloadDigest))throw new AppError(403,'AI_CRM_CREATE_REQUEST_NOT_AUTHORIZED');
 const fixture=p[spec.label].startsWith('AI TEST ');
 if(fixture!==permit.local)throw new AppError(400,'AI_CRM_CREATE_ENVIRONMENT_PAYLOAD');
 const target=(await pool.query("SELECT current_database() db,current_user actor,session_user login,(SELECT setting_value FROM public.mvp_settings WHERE setting_key='owner_login') owner,clock_timestamp() now")).rows[0];const now=+new Date(target?.now);
 if(!target||target.db!==permit.database||target.actor!==target.login||!target.owner||!eq(hash(target.actor),permit.roleDigest)||!eq(hash(target.owner),permit.ownerDigest)||now<permit.start||now>=permit.end)throw new AppError(403,'AI_CRM_CREATE_TARGET');
 // Native lead intake validates active client and links atomically; native order writer requires a WON lead with matching client/object.
 // Native object create has a foreign key but not an archive check, so reject archived parents before invoking.
 if(scope==='object'){
  const client=(await pool.query("SELECT c.id,c.status,EXISTS(SELECT 1 FROM public.mvp_legacy_import_map m WHERE m.source_entity='Clients' AND m.target_id=c.id AND m.source_payload->>'status'='archived') archived FROM public.mvp_clients c WHERE c.id=$1",[p.clientId])).rows[0];
  if(!client||client.status==='archived'||client.archived)throw new AppError(409,'AI_CRM_CREATE_CLIENT_NOT_ACTIVE');
 }
 if(scope==='order'){
  const obj=(await pool.query("SELECT o.id,EXISTS(SELECT 1 FROM public.mvp_legacy_import_map m WHERE m.source_entity='Objects' AND m.target_id=o.id AND m.source_payload->>'status'='archived') archived,c.status,EXISTS(SELECT 1 FROM public.mvp_legacy_import_map m WHERE m.source_entity='Clients' AND m.target_id=c.id AND m.source_payload->>'status'='archived') client_archived FROM public.mvp_objects o JOIN public.mvp_clients c ON c.id=o.client_id WHERE o.id=$1",[p.objectId])).rows[0];
  if(!obj||obj.archived||obj.client_archived||obj.status==='archived')throw new AppError(409,'AI_CRM_CREATE_OBJECT_NOT_ACTIVE');
 }
 const result=await create({...p,requestKey});const row=result?.item;const not=()=>new AppError(503,'AI_CRM_CREATE_NOT_CONFIRMED');
 if(!result?.saved||!row?.id||!row.created_at||row.request_key!==requestKey||row.notes!==p.notes)throw not();
 if(scope==='lead'){
  if(row.title!==p.title||row.status!=='new'||(p.contactName&&row.contact_name!==p.contactName)||(p.phone&&row.phone!==p.phone))throw not();
  if(p.clientId){if(result.clientId!==p.clientId||result.association!=='EXISTING_CLIENT_INTAKE')throw not();}
  else if(row.contact_name!==p.contactName||row.phone!==p.phone)throw not();
 }else if(scope==='object'){
  if(row.client_id!==p.clientId||row.name!==p.name||row.address!==p.address||row.object_type!==p.objectType)throw not();
 }else{
  // Replay returns JSONB snapshots; PostgreSQL DATE must be read as civil text, never as a UTC timestamp.
  const persisted=(await pool.query('SELECT id,request_key,object_id,lead_id,title,status,planned_on::text planned_on,notes FROM public.mvp_orders WHERE id=$1 AND request_key=$2',[row.id,requestKey])).rows[0];
  if(!persisted||persisted.object_id!==p.objectId||persisted.lead_id!==p.leadId||persisted.title!==p.title||persisted.status!=='open'||(persisted.planned_on??'')!==p.plannedOn||persisted.notes!==p.notes)throw not();
 }
 const receipt={version:1,contract:permit.local?'AI_CRM_CREATE_CI_V1':'AI_CRM_CREATE_PROD_PILOT_V1',committed:true,operation:spec.action,requestId,requestKey,entityId:row.id,parentId:scope==='order'?p.objectId:p.clientId||null,createdAt:new Date(row.created_at).toISOString(),release:permit.release,payloadDigest,keyId:permit.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),permit.privateKey).toString('base64')};
}
