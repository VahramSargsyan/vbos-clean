// Shared strict contract: current feedback only, explicit facts, no send/close/pay/qualification.
const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const kinds=['worker','customer'];
const workerStatuses=['deferred','discussed','not_applicable'],customerStatuses=['prepared','sent','answered'];
export const feedbackStatuses=kind=>kind==='worker'?workerStatuses:kind==='customer'?customerStatuses:[];
const nullableText=x=>x===null||typeof x==='string'&&x.length<=2000&&!/\p{Cc}/u.test(x);
export function normalizeFeedbackRead(x,E){
 const bad=()=>{throw new E(400,'FEEDBACK_INVALID_READ')};
 if(!plain(x)||!kinds.includes(x.kind)||!['pending','item'].includes(x.operation))bad();
 if(x.operation==='item'){
  if(Object.keys(x).some(k=>!['kind','operation','targetId'].includes(k))||typeof x.targetId!=='string'||!id.test(x.targetId))bad();
  return {kind:x.kind,operation:x.operation,targetId:x.targetId.toLowerCase()};
 }
 if(Object.keys(x).some(k=>!['kind','operation','query','dueOnly'].includes(k))||Object.hasOwn(x,'dueOnly')&&(x.kind!=='customer'||typeof x.dueOnly!=='boolean'))bad();
 const query=x.query===undefined?'':x.query;
 if(typeof query!=='string'||query.length>120||/\p{Cc}/u.test(query)||query.trim().length===1)bad();
 return {kind:x.kind,operation:x.operation,query:query.trim(),...(x.kind==='customer'?{dueOnly:x.dueOnly!==false}:{})};
}
export function normalizeFeedbackCommand(x,E){
 const bad=()=>{throw new E(400,'FEEDBACK_INVALID_COMMAND')};
 const keys=['kind','targetId','revision','status'];
 if(!plain(x)||!kinds.includes(x.kind)||typeof x.targetId!=='string'||!id.test(x.targetId)||!Number.isInteger(x.revision)||x.revision<1||x.revision>2147483646||!feedbackStatuses(x.kind).includes(x.status))bad();
 const base={kind:x.kind,targetId:x.targetId.toLowerCase(),revision:x.revision,status:x.status};
 if(x.kind==='worker'){
  if(x.status!=='discussed'){if(Object.keys(x).some(k=>!keys.includes(k)))bad();return base;}
  const fields=['wentWell','difficulties','nextStep'];
  if(Object.keys(x).some(k=>![...keys,...fields].includes(k))||fields.some(k=>!Object.hasOwn(x,k)||!nullableText(x[k])))bad();
  const values=fields.map(k=>x[k]?.trim()||null);if(!values.some(Boolean))bad();
  return {...base,...Object.fromEntries(fields.map((k,i)=>[k,values[i]]))};
 }
 if(x.status!=='answered'){if(Object.keys(x).some(k=>!keys.includes(k)))bad();return base;}
 const fields=['functionStatus','satisfaction','clarity','improvement','nextStep'];
 if(Object.keys(x).some(k=>![...keys,...fields].includes(k))||fields.some(k=>!Object.hasOwn(x,k))||![null,'yes','no','not_checked'].includes(x.functionStatus)||!(x.satisfaction===null||Number.isInteger(x.satisfaction)&&x.satisfaction>=0&&x.satisfaction<=10)||![null,'yes','partial','no'].includes(x.clarity)||!nullableText(x.improvement)||!nullableText(x.nextStep))bad();
 const improvement=x.improvement?.trim()||null,nextStep=x.nextStep?.trim()||null;
 if(x.functionStatus===null&&x.satisfaction===null&&x.clarity===null&&!improvement)bad();
 return {...base,functionStatus:x.functionStatus,satisfaction:x.satisfaction,clarity:x.clarity,improvement,nextStep};
}
