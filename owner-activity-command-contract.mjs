// Bounded AI OwnerActivity commands reuse the exact native writer.
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=E=>{throw new E(400,'OWNER_ACTIVITY_INVALID_COMMAND')};
const cls=(v,E)=>['ORGANIZATION','BUSINESS_SYSTEM'].includes(v)?v:fail(E);
const txt=(v,max,E)=>{if(typeof v!=='string'||v.length>max||/\p{Cc}/u.test(v))fail(E);return v.trim();};
const id=(v,E)=>typeof v==='string'&&idPattern.test(v)?v.toLowerCase():fail(E);
const rev=(v,E)=>Number.isInteger(v)&&v>=1&&v<=2147483646?v:fail(E);
const timestamp=(v,E)=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)||!Number.isFinite(Date.parse(v+':00+04:00'))||new Date(Date.parse(v+':00+04:00')+14400000).toISOString().slice(0,16)!==v)fail(E);return v;};
export const ownerNowLocal=()=>new Date(Date.now()+14400000).toISOString().slice(0,16);
export function normalizeOwnerActivityCommand(p,E=Error){
 if(!p||typeof p!=='object'||Array.isArray(p)||!['start','stop','update'].includes(p.operation))fail(E);
 const allow={start:['activityClass','summary','notes','startTime','leadId'],stop:['id','revision','endTime','summary','notes'],update:['id','revision','activityClass','summary','notes','startTime','endTime','leadId']}[p.operation];
 if(Object.keys(p).some(k=>!['operation',...allow].includes(k)))fail(E);
 const out={operation:p.operation};
 if(p.operation==='start'){
  out.activityClass=cls(p.activityClass,E);out.summary=txt(p.summary??'',1000,E);out.notes=txt(p.notes??'',5000,E);
  if(p.startTime!==undefined)out.startTime=timestamp(p.startTime,E);
  if(p.leadId!==undefined)out.leadId=id(p.leadId,E);
 }else{
  out.id=id(p.id,E);out.revision=rev(p.revision,E);
  if(p.operation==='stop'){
   if(p.endTime!==undefined)out.endTime=timestamp(p.endTime,E);
   if(p.summary!==undefined)out.summary=txt(p.summary,1000,E);
   if(p.notes!==undefined)out.notes=txt(p.notes,5000,E);
  }else{
   out.activityClass=cls(p.activityClass,E);out.summary=txt(p.summary,1000,E);out.notes=txt(p.notes,5000,E);out.startTime=timestamp(p.startTime,E);
   if(p.endTime!==undefined&&p.endTime!==null)out.endTime=timestamp(p.endTime,E);
   if(p.leadId!==undefined)out.leadId=p.leadId===null?null:id(p.leadId,E);
  }
 }
 return out;
}
