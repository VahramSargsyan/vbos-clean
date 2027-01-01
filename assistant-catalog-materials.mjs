import {createHash,sign} from 'node:crypto';
import {normalizeCatalogRead,normalizeCatalogCommand} from './catalog-materials-command-contract.mjs';
import {catalogVoiceRead,catalogVoiceCreate} from './material-catalog-actions.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const V4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function parseCatalogMaterials(body,E){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==2||!V4.test(body.requestId??''))throw new E(400,'CATALOG_INVALID_COMMAND');
 const requestId=body.requestId.toLowerCase(),p=normalizeCatalogCommand(body.catalog,E),h=hash('VBOS/AI/PROD/catalog_materials_update/v1:'+requestId),requestKey=h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
 return {requestId,p,requestKey,payloadDigest:hash(JSON.stringify(p))};
}
export const readCatalogMaterials=(pool,input,E)=>catalogVoiceRead(pool,normalizeCatalogRead(input,E));
export async function preflightCatalogMaterials({parsed,E,pool}){
 const v=await readCatalogMaterials(pool,{operation:'preview',candidate:parsed.p.candidate},E);
 if(!v.ready||v.previewDigest!==parsed.p.previewDigest)throw new E(409,'CATALOG_PREVIEW_CHANGED_OR_BLOCKED');
}
export async function runCatalogMaterials({parsed,config,E,pool,now=()=>new Date()}){
 const p=parsed.p,r=await catalogVoiceCreate({pool,requestKey:parsed.requestKey,candidate:p.candidate,previewDigest:p.previewDigest});
 if(!r?.saved||typeof r.entityId!=='string'||(p.candidate.action==='variant_create'&&r.materialId!==p.candidate.materialId))throw new E(503,'AI_RUNTIME_RESULT_UNKNOWN_DO_NOT_RETRY');
 const receipt={version:1,contract:'AI_CATALOG_MATERIALS_RUNTIME_V1',committed:true,operation:'catalog_materials_update',requestId:parsed.requestId,requestKey:parsed.requestKey,action:p.candidate.action,entityId:r.entityId,materialId:r.materialId??null,createdAt:now().toISOString(),release:config.release,payloadDigest:parsed.payloadDigest,keyId:config.keyId};
 return {receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt)),config.privateKey).toString('base64')};
}
