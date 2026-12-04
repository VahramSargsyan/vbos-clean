// Existing private AI-00 Site adapter; fixed origin, no credentials or arbitrary dispatch.
const ORIGIN='https://vbos-ai01-crm-test.onrender.com';
const CARD=Object.freeze({name:'AI01A SYNTHETIC CLIENT',phone:'094111222',email:'',address:'',notes:'AI01A synthetic acceptance only'});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TRACE=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const intentTool={name:'crm_client_intent',description:'Submit only the fixed synthetic AI01A card for explicit VBOS owner confirmation; no CRM write or read.',inputSchema:{type:'object',additionalProperties:false,required:['card'],properties:{card:{type:'object',additionalProperties:false,required:Object.keys(CARD),properties:Object.fromEntries(Object.entries(CARD).map(([k,v])=>[k,{type:'string',const:v}]))}}},annotations:{readOnlyHint:false}};
export const healthTool={name:'ai01a_health_probe',description:'Read-only bounded readiness diagnostics of the fixed AI01 TEST; no CRM access or POST.',inputSchema:{type:'object',additionalProperties:false,properties:{}},annotations:{readOnlyHint:true}};
const fail=code=>{throw Error(code)};
class WireError extends Error {
 constructor(code,stage,status=null){super(code);this.code=code;this.stage=stage;this.status=status;}
}
function createTransport({release,installation,fetchImpl=fetch,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),traceFactory=()=>crypto.randomUUID()}){
 if(!/^[a-f0-9]{40}$/.test(release??'')||!UUID.test(installation??''))fail('TARGET_CONFIG');
 const elapsed=start=>Math.max(0,Math.min(90000,Math.round(now()-start)||0));
 async function request(path,body,timeout,traceId){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeout);
  let stage='fetch',status=null;
  const bad=code=>{throw new WireError(code,stage,status)};
  try{
   const headers=body?{'Content-Type':'application/json','Accept':'application/json'}:{Accept:'application/json'};
   if(TRACE.test(traceId))headers['X-AI01A-Trace']=traceId;
   const r=await fetchImpl(ORIGIN+path,{method:body?'POST':'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:ctl.signal,headers,...(body?{body:JSON.stringify(body)}:{})});
   stage='headers';status=Number.isInteger(r.status)&&r.status>=100&&r.status<=599?r.status:null;
   if(status!==(body?201:200)&&!(body&&status===403)){await r.body?.cancel().catch(()=>{});bad('UNEXPECTED_HTTP_STATUS')}
   if(!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')??'')||!r.body)bad('RESPONSE_TYPE');
   const traceMatched=TRACE.test(traceId)&&r.headers.get('x-ai01a-trace')===traceId;
   stage='body';
   const reader=r.body.getReader(),parts=[];let size=0;
   try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>4096){await reader.cancel();bad('RESPONSE_SIZE')}parts.push(x.value)}}finally{reader.releaseLock()}
   const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
   stage='utf8';let decoded;try{decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{bad('INVALID_UTF8')}
   stage='json';let data;try{data=JSON.parse(decoded)}catch{bad('INVALID_JSON')}
   return {status,data,traceMatched};
  }catch(e){
   if(ctl.signal.aborted)throw new WireError('LOCAL_TIMEOUT',stage,status);
   if(e instanceof WireError)throw e;
   throw new WireError(stage==='fetch'?'FETCH_TRANSPORT_OR_REDIRECT':stage==='body'?'BODY_READ_FAILURE':'RESPONSE_PROCESS_FAILURE',stage,status);
  }finally{clearTimeout(timer)}
 }
 const identity=h=>h?.ok===true&&h.database==='PostgreSQL'&&h.mode==='CLEAN_START'&&h.transactionalWriteRollback==='PASS'&&h.commit===release&&h.ai01Lane==='AI01_CRM_TEST'&&h.ai01Installation===installation&&h.ai01aProtocol==='OWNER_INTENT_V1';
 function trace(){try{const id=traceFactory();return typeof id==='string'&&TRACE.test(id)?id:''}catch{return ''}}
 async function readiness(){
  const start=now(),deadline=start+90000,attempts=[];
  for(let i=0;i<5&&now()<deadline;i++){
   const started=now(),traceId=trace();
   let h;
   try{h=await request('/health',null,Math.max(1,Math.min(30000,deadline-now())),traceId)}
   catch(e){
    attempts.push({attempt:i+1,elapsedMs:elapsed(started),stage:e.stage,code:e.code,status:e.status,traceId:traceId||null,traceMatched:false});
    if(i<4&&now()<deadline)await sleep(Math.min(1500,deadline-now()));continue;
   }
   const match=identity(h.data);
   attempts.push({attempt:i+1,elapsedMs:elapsed(started),stage:'identity',code:match?'HEALTH_OK':'HEALTH_IDENTITY_MISMATCH',status:h.status,traceId:traceId||null,traceMatched:h.traceMatched});
   return {ready:match,code:match?'HEALTH_OK':'HEALTH_IDENTITY_MISMATCH',elapsedMs:elapsed(start),identityMatch:match,attempts};
  }
  return {ready:false,code:'VBOS_NOT_READY',elapsedMs:elapsed(start),identityMatch:false,attempts};
 }
 return {request,readiness,trace};
}
export function createHealthProbe(options){
 const {readiness}=createTransport(options);
 return async input=>{
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==0)fail('HEALTH_PROBE_NO_ARGUMENTS');
  return readiness();
 };
}
export function createIntentClient(options){
 const {release,installation}=options;
 const {request,readiness,trace}=createTransport(options);
 return async input=>{
  if(!input||Object.keys(input).length!==1||!input.card||Array.isArray(input.card)||Object.keys(input.card).length!==Object.keys(CARD).length||Object.entries(CARD).some(([k,v])=>input.card[k]!==v))fail('SYNTHETIC_SCOPE_ONLY');
  const health=await readiness();
  if(!health.ready)fail(health.code+' '+JSON.stringify(health));
  const traceId=trace();
  let r;try{r=await request('/api/ai01a/intent',{card:CARD,release,installation},15000,traceId)}catch{fail('INTENT_NOT_CONFIRMED_DO_NOT_RETRY')}
  if(r.status===403){
   if(r.traceMatched&&r.data&&Object.keys(r.data).length===1&&r.data.error==='PILOT_CLOSED')return {saved:false,status:403,code:'PILOT_CLOSED',traceId,doNotRetry:true};
   fail('INTENT_NOT_CONFIRMED_DO_NOT_RETRY');
  }
  const data=r.data;
  if(data?.saved!==false||!UUID.test(data.intentId??'')||data.pairing!==data.intentId.replaceAll('-','').slice(0,12).toUpperCase()||data.approvalUrl!==ORIGIN+'/ai01a/approval?intent='+data.intentId||!/^[a-f0-9]{64}$/.test(data.payloadDigest??'')||!Number.isFinite(Date.parse(data.expiresAt)))fail('INTENT_NOT_CONFIRMED_DO_NOT_RETRY');
  return {saved:false,intentId:data.intentId,pairing:data.pairing,approvalUrl:data.approvalUrl,payloadDigest:data.payloadDigest,expiresAt:data.expiresAt};
 };
}
