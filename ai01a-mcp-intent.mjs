// Candidate for existing private AI-00 Site only. No publication or credentials.
const ORIGIN='https://vbos-ai01-crm-test.onrender.com';
const CARD=Object.freeze({name:'AI01A SYNTHETIC CLIENT',phone:'094111222',email:'',address:'',notes:'AI01A synthetic acceptance only'});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const intentTool={name:'crm_client_intent',description:'Submit only the fixed synthetic AI01A card for explicit VBOS owner confirmation; no CRM write or read.',inputSchema:{type:'object',additionalProperties:false,required:['card'],properties:{card:{type:'object',additionalProperties:false,required:Object.keys(CARD),properties:Object.fromEntries(Object.entries(CARD).map(([k,v])=>[k,{type:'string',const:v}]))}}},annotations:{readOnlyHint:false}};
const fail=code=>{throw Error(code)};
export function createIntentClient({release,installation,fetchImpl=fetch,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!/^[a-f0-9]{40}$/.test(release??'')||!UUID.test(installation??''))fail('TARGET_CONFIG');
 async function request(path,body,timeout){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeout);
  try{
   const r=await fetchImpl(ORIGIN+path,{method:body?'POST':'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:ctl.signal,headers:body?{'Content-Type':'application/json','Accept':'application/json'}:{Accept:'application/json'},...(body?{body:JSON.stringify(body)}:{})});
   if(r.status!==(body?201:200)){await r.body?.cancel().catch(()=>{});fail('HTTP_'+r.status)}
   if(!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')??'')||!r.body)fail('RESPONSE_TYPE');
   const reader=r.body.getReader(),parts=[];let size=0;
   try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>4096){await reader.cancel();fail('RESPONSE_SIZE')}parts.push(x.value)}}finally{reader.releaseLock()}
   const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
   return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }finally{clearTimeout(timer)}
 }
 return async input=>{
  if(!input||Object.keys(input).length!==1||!input.card||Array.isArray(input.card)||Object.keys(input.card).length!==Object.keys(CARD).length||Object.entries(CARD).some(([k,v])=>input.card[k]!==v))fail('SYNTHETIC_SCOPE_ONLY');
  const deadline=now()+90000;let ready=false;
  for(let i=0;i<5&&now()<deadline;i++){
   let h;
   try{h=await request('/health',null,Math.max(1,Math.min(30000,deadline-now())))}catch{if(i<4&&now()<deadline)await sleep(Math.min(1500,deadline-now()));continue}
   if(h?.ok!==true||h.database!=='PostgreSQL'||h.mode!=='CLEAN_START'||h.transactionalWriteRollback!=='PASS'||h.commit!==release||h.ai01Lane!=='AI01_CRM_TEST'||h.ai01Installation!==installation||h.ai01aProtocol!=='OWNER_INTENT_V1')fail('HEALTH_IDENTITY_MISMATCH');
   ready=true;break;
  }
  if(!ready)fail('VBOS_NOT_READY');
  let r;try{r=await request('/api/ai01a/intent',{card:CARD,release,installation},15000)}catch{fail('INTENT_NOT_CONFIRMED_DO_NOT_RETRY')}
  if(r?.saved!==false||!UUID.test(r.intentId??'')||r.pairing!==r.intentId.replaceAll('-','').slice(0,12).toUpperCase()||r.approvalUrl!==ORIGIN+'/ai01a/approval?intent='+r.intentId||!/^[a-f0-9]{64}$/.test(r.payloadDigest??'')||!Number.isFinite(Date.parse(r.expiresAt)))fail('INTENT_NOT_CONFIRMED_DO_NOT_RETRY');
  return {saved:false,intentId:r.intentId,pairing:r.pairing,approvalUrl:r.approvalUrl,payloadDigest:r.payloadDigest,expiresAt:r.expiresAt};
 };
}
