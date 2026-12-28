// A shared, closed schema. No finance fields, arbitrary action, conversion or lifecycle changes.
const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const crmCreateSpecs=Object.freeze({
 lead:Object.freeze({fields:Object.freeze({clientId:'optional_id',title:160,contactName:160,phone:60,notes:2000}),required:Object.freeze(['title']),label:'title',action:'lead_create'}),
 object:Object.freeze({fields:Object.freeze({clientId:'id',name:160,address:300,notes:2000,objectType:100}),required:Object.freeze(['clientId','name']),label:'name',action:'object_create'}),
 order:Object.freeze({fields:Object.freeze({objectId:'id',leadId:'id',title:180,plannedOn:'optional_date',notes:2000}),required:Object.freeze(['objectId','leadId','title']),label:'title',action:'order_create'})
});
export function normalizeCrmCreate(scope,input){
 const spec=Object.hasOwn(crmCreateSpecs,scope)?crmCreateSpecs[scope]:null;
 const bad=()=>{throw Error('INVALID_CRM_CREATE_INPUT');};
 if(!spec||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!Object.hasOwn(spec.fields,k))||spec.required.some(k=>!Object.hasOwn(input,k)))return bad();
 const value={};for(const [k,f] of Object.entries(spec.fields)){
  if(Object.hasOwn(input,k)&&typeof input[k]!=='string')return bad();
  const raw=input[k]??'';if(/\p{Cc}/u.test(raw))return bad();const v=raw.trim();
  if(f==='id'||f==='optional_id'){if(v===''&&f==='optional_id'){value[k]='';continue;}if(!id.test(v))return bad();value[k]=v.toLowerCase();}
  else if(f==='optional_date'){if(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)return bad();}value[k]=v;}
  else {if(v.length>f||(spec.required.includes(k)&&!v))return bad();value[k]=v;}
 }
 return value;
}
