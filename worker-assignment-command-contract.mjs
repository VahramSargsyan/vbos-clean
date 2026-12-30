/* Shared voice contract: assign only an existing active worker to an existing order. */
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isWorkerAssignmentId=v=>typeof v==='string'&&UUID.test(v);
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function normalizeWorkerAssignmentCommand(input,E){
 if(!exact(input,['operation','orderId','workerId'])||input.operation!=='assign'||!isWorkerAssignmentId(input.orderId)||!isWorkerAssignmentId(input.workerId))throw new E(400,'WORKER_ASSIGNMENT_INVALID_COMMAND');
 return {operation:'assign',orderId:input.orderId.toLowerCase(),workerId:input.workerId.toLowerCase()};
}
export function normalizeWorkerAssignmentRead(input,E){
 const bad=()=>{throw new E(400,'WORKER_ASSIGNMENT_INVALID_READ')};
 if(!plain(input))bad();
 if(input.operation==='lookup_worker'){
  if(!exact(input,['operation','query'])||typeof input.query!=='string'||input.query.length>160||/\p{Cc}/u.test(input.query)||input.query.trim().length<2)bad();
  return {operation:input.operation,query:input.query.trim()};
 }
 if(input.operation==='order_assignments'){
  if(!exact(input,['operation','orderId'])||!isWorkerAssignmentId(input.orderId))bad();
  return {operation:input.operation,orderId:input.orderId.toLowerCase()};
 }
 bad();
}
