// Site-side candidate, not yet published. All configuration is injected server-side.
const ORIGIN='https://vbos-ai01-crm-test.onrender.com';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEX=/^[a-f0-9]{64}$/;
const cardSchema={type:'object',additionalProperties:false,required:['name'],properties:{name:{type:'string',minLength:1,maxLength:160},phone:{type:'string',maxLength:60},email:{type:'string',maxLength:200},address:{type:'string',maxLength:500},notes:{type:'string',maxLength:5000}}};
export const toolDefinitions=[
 {name:'crm_client_search',description:'Search only clients in the isolated VBOS AI-01 TEST',inputSchema:{type:'object',required:['q'],additionalProperties:false,properties:{q:{type:'string',minLength:2,maxLength:80}}},annotations:{readOnlyHint:true}},
 {name:'crm_client_draft',description:'Prepare synthetic client preview; no business write. Owner must approve in VBOS TEST.',inputSchema:cardSchema,annotations:{readOnlyHint:true}},
 {name:'crm_client_create',description:'Save only the exact owner-approved synthetic TEST card. Do not invent approval or retry a new key.',inputSchema:{type:'object',additionalProperties:false,required:['card','requestKey','payloadDigest'],properties:{card:cardSchema,requestKey:{type:'string'},payloadDigest:{type:'string'}}},annotations:{readOnlyHint:false,idempotentHint:true}}
];
class TransportError extends Error{constructor(code,status=null){super(code);this.code=code;this.status=status}}
const deny=code=>{throw new TransportError(code)};
function exact(x,keys){if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k)))deny('INVALID_FIELDS')}
function card(x){exact(x,['name','phone','email','address','notes']);for(const [k,max] of Object.entries({name:160,phone:60,email:200,address:500,notes:5000})){const v=x[k];if(v===undefined&&k!=='name')continue;if(typeof v!=='string'||v.length>max||(k==='name'&&!v.trim())||/[\u0000-\u001f\u007f]/.test(v))deny('INVALID_FIELD')}return x}
async function readJson(response,maxBytes){
 const ct=response.headers.get('content-type')??'';
 if(!/^application\/json(?:;|$)/i.test(ct)||!response.body)deny('RESPONSE_TYPE');
 const reader=response.body.getReader();const chunks=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>maxBytes){await reader.cancel().catch(()=>{});deny('RESPONSE_TOO_LARGE')}chunks.push(value)}}
 finally{reader.releaseLock()}
 const bytes=new Uint8Array(n);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length}
 let value;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{deny('RESPONSE_JSON')}
 if(!value||typeof value!=='object'||Array.isArray(value))deny('RESPONSE_SHAPE');
 return value;
}
export function createAi01McpClient({config,authorizeCaller,fetchImpl=fetch,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),readinessMs=90000}){
 const c=Object.freeze({...config});
 if(c.origin!==ORIGIN||!/^[a-f0-9]{40}$/.test(c.commit??'')||!UUID.test(c.installation??'')||!HEX.test(c.token??'')||typeof authorizeCaller!=='function'||!Number.isInteger(readinessMs)||readinessMs<1||readinessMs>90000)deny('MCP_CONFIG_FENCE');
 async function request(path,body,timeout=30000){
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),timeout);
  try{
   const response=await fetchImpl(ORIGIN+path,{method:body===undefined?'GET':'POST',redirect:'error',cache:'no-store',signal:ctl.signal,headers:body===undefined?{'Accept':'application/json'}:{'Accept':'application/json','Content-Type':'application/json','Authorization':'Bearer '+c.token},...(body===undefined?{}:{body:JSON.stringify(body)})});
   if(response.status!==200){try{await response.body?.cancel()}catch{}throw new TransportError('HTTP_REJECTED',response.status)}
   return await readJson(response,body===undefined?4096:32768);
  }catch(e){if(e instanceof TransportError)throw e;throw new TransportError(ctl.signal.aborted?'TIMEOUT':'FETCH_FAILED')}
  finally{clearTimeout(timer)}
 }
 async function ready(){
  const deadline=now()+readinessMs;let attempts=0;
  while(now()<deadline&&attempts<5){
   attempts++;
   try{
    const h=await request('/health',undefined,Math.max(1,Math.min(30000,deadline-now())));
    if(h.ok!==true||h.database!=='PostgreSQL'||h.mode!=='CLEAN_START'||h.transactionalWriteRollback!=='PASS'||h.commit!==c.commit||h.ai01Lane!=='AI01_CRM_TEST'||h.ai01Installation!==c.installation)deny('HEALTH_IDENTITY_MISMATCH');
    return;
   }catch(e){
    if(e.code==='HEALTH_IDENTITY_MISMATCH'||(e.status!==null&&e.status!==502&&e.status!==503&&e.status!==504))throw e;
    if(now()>=deadline||attempts>=5)break;
    await sleep(Math.min(1500,deadline-now()));
   }
  }
  deny('VBOS_NOT_READY');
 }
 const receiptMatches=(r,p)=>UUID.test(r.id??'')&&r.requestKey===p.requestKey&&r.payloadDigest===p.payloadDigest;
 return async function invoke(name,input){
  if(await authorizeCaller()!==true)deny('SITE_OWNER_REQUIRED');
  if(!toolDefinitions.some(x=>x.name===name))deny('UNKNOWN_TOOL');
  if(name==='crm_client_search'){
   exact(input,['q']);if(typeof input.q!=='string'||input.q.trim().length<2||input.q.length>80)deny('INVALID_QUERY');
   await ready();return request('/api/ai01/search',input);
  }
  if(name==='crm_client_draft'){
   card(input);await ready();
   const d=await request('/api/ai01/draft',input);
   if(d.saved!==false||!UUID.test(d.requestKey??'')||!HEX.test(d.payloadDigest??'')||typeof d.draftToken!=='string')deny('DRAFT_UNCONFIRMED');
   return {...d,approvalUrl:ORIGIN+'/ai01/approval'};
  }
  exact(input,['card','requestKey','payloadDigest']);card(input.card);
  if(typeof input.requestKey!=='string'||!UUID.test(input.requestKey)||typeof input.payloadDigest!=='string'||!HEX.test(input.payloadDigest))deny('INVALID_REQUEST_KEY');
  await ready(); // no write attempted until exact isolated runtime is ready
  try{
   const r=await request('/api/ai01/create',{card:input.card,requestKey:input.requestKey,payloadDigest:input.payloadDigest});
   if(r.saved!==true||!receiptMatches(r,input))deny('COMMIT_UNCONFIRMED');
   return r;
  }catch(e){
   if(e.status!==null&&e.status>=400&&e.status<500)throw e;
   // Unknown outcome: read only. Never repeat a write automatically or generate a new key.
   try{
    const r=await request('/api/ai01/readback',{requestKey:input.requestKey,payloadDigest:input.payloadDigest});
    if(r.found===true&&receiptMatches(r,input))return {...r,saved:true,recoveredByReadback:true};
   }catch{}
   return {saved:null,status:'UNKNOWN_WRITE_OUTCOME',requestKey:input.requestKey,payloadDigest:input.payloadDigest};
  }
 };
}
