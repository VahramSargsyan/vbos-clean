/* Bounded schedule item commands, shared with the private AI-00 bridge.
 * No arbitrary native action, order editing, worker reassignment or finance. */
const manualIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const manualDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const manualClock=t=>typeof t==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);
const manualFields=Object.freeze({
 manual_create:['operation','title','itemType','notes','date','startClock','endClock'],
 lead_task_create:['operation','leadId','itemType','notes','date','startClock','endClock'],
 manual_move:['operation','id','revision','date','startClock','endClock'],
 manual_complete:['operation','id','revision'],
 manual_cancel:['operation','id','revision']
});
export const isManualScheduleOperation=op=>typeof op==='string'&&Object.hasOwn(manualFields,op);
const manualId=(v,E)=>{if(typeof v!=='string'||!manualIdPattern.test(v))throw new E(400,'CALENDAR_INVALID_ID');return v.toLowerCase();};
const manualText=(v,max,E,optional=false)=>{
 if(typeof v!=='string'||v.length>max||(!optional&&!v.trim())||/\p{Cc}/u.test(v)||/CRM LEAD ID:/i.test(v))throw new E(400,'CALENDAR_INVALID_TEXT');
 return v.trim();
};
export function scheduleNoteLeadId(notes){
 const m=String(notes||'').match(/(?:^|\n)CRM LEAD ID: ([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(?=\n|$)/i);
 return m?m[1].toLowerCase():null;
}
export function normalizeManualScheduleCommand(p,E=Error){
 if(!p||typeof p!=='object'||Array.isArray(p)||!isManualScheduleOperation(p.operation)||Object.keys(p).some(k=>!manualFields[p.operation].includes(k)))throw new E(400,'CALENDAR_INVALID_FIELDS');
 const out={operation:p.operation};
 if(p.operation==='manual_create'){
  out.title=manualText(p.title,300,E);
  out.itemType=p.itemType===undefined?'Задача':manualText(p.itemType,120,E);
  out.notes=p.notes===undefined?'':manualText(p.notes,4000,E,true);
 }else if(p.operation==='lead_task_create'){
  out.leadId=manualId(p.leadId,E);
  out.itemType=p.itemType===undefined?'Осмотр':p.itemType;
  if(!['Осмотр','Связь с клиентом'].includes(out.itemType))throw new E(400,'CALENDAR_INVALID_LEAD_TASK_TYPE');
  out.notes=p.notes===undefined?'':manualText(p.notes,4000,E,true);
 }else{
  out.id=manualId(p.id,E);
  if(!Number.isInteger(p.revision)||p.revision<1||p.revision>2147483646)throw new E(400,'CALENDAR_INVALID_NUMBER');
  out.revision=p.revision;
 }
 if(['manual_create','lead_task_create','manual_move'].includes(p.operation)){
  if(!manualDate(p.date)||!manualClock(p.startClock)||!manualClock(p.endClock)||p.startClock>=p.endClock)throw new E(400,'CALENDAR_INVALID_DATES');
  out.date=p.date;out.startClock=p.startClock;out.endClock=p.endClock;
 }
 return out;
}
