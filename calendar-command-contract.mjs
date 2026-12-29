const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const clock=x=>typeof x==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
const canonicalId=(v,E)=>{if(typeof v!=='string'||!uuidPattern.test(v))throw new E(400,'CALENDAR_INVALID_ID');return v.toLowerCase();};
const integer=(n,min,max,E)=>{if(!Number.isInteger(n)||n<min||n>max)throw new E(400,'CALENDAR_INVALID_NUMBER');return n;};
function keys(x,allowed,E){if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!allowed.includes(k)))throw new E(400,'CALENDAR_INVALID_FIELDS');}
export function normalizeCalendarCommand(p,E=Error){
 keys(p,['orderId','revision','operation','plannedDays','dates','startClock','endClock','moves','itemIds'],E);
 const out={orderId:canonicalId(p.orderId,E),revision:integer(p.revision,0,2147483646,E),operation:p.operation};
 const byOperation={set_days:['plannedDays'],add_dates:['dates','startClock','endClock'],move:['moves'],cancel:['itemIds'],pause:[],resume:['dates','startClock','endClock']};const allowed=Object.hasOwn(byOperation,p.operation)?byOperation[p.operation]:null;
 if(!allowed||Object.keys(p).some(k=>!['orderId','revision','operation',...allowed].includes(k)))throw new E(400,'CALENDAR_INVALID_OPERATION');
 if(p.operation==='set_days')out.plannedDays=integer(p.plannedDays,1,365,E);
 if(['add_dates','resume'].includes(p.operation)){
  if(!Array.isArray(p.dates)||p.dates.length<1||p.dates.length>60||!p.dates.every(validDay)||new Set(p.dates).size!==p.dates.length||!clock(p.startClock)||!clock(p.endClock)||p.startClock>=p.endClock)throw new E(400,'CALENDAR_INVALID_DATES');
  out.dates=[...p.dates].sort();out.startClock=p.startClock;out.endClock=p.endClock;
 }
 if(p.operation==='move'){
  if(!Array.isArray(p.moves)||p.moves.length<1||p.moves.length>60)throw new E(400,'CALENDAR_INVALID_MOVES');
  out.moves=p.moves.map(x=>{keys(x,['id','revision','date','startClock','endClock'],E);if(!validDay(x.date)||!clock(x.startClock)||!clock(x.endClock)||x.startClock>=x.endClock)throw new E(400,'CALENDAR_INVALID_DATES');return {id:canonicalId(x.id,E),revision:integer(x.revision,1,2147483646,E),date:x.date,startClock:x.startClock,endClock:x.endClock};}).sort((a,b)=>a.id.localeCompare(b.id));
  if(new Set(out.moves.map(x=>x.id)).size!==out.moves.length||new Set(out.moves.map(x=>x.date)).size!==out.moves.length)throw new E(400,'CALENDAR_DUPLICATE_DATE');
 }
 if(p.operation==='cancel'){
  if(!Array.isArray(p.itemIds)||p.itemIds.length<1||p.itemIds.length>60)throw new E(400,'CALENDAR_INVALID_ITEMS');
  out.itemIds=p.itemIds.map(x=>{keys(x,['id','revision'],E);return {id:canonicalId(x.id,E),revision:integer(x.revision,1,2147483646,E)};}).sort((a,b)=>a.id.localeCompare(b.id));
  if(new Set(out.itemIds.map(x=>x.id)).size!==out.itemIds.length)throw new E(400,'CALENDAR_DUPLICATE_ITEM');
 }
 return out;
}
