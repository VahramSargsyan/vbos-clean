// Private interactive hosted E2E. Never run in GitHub Actions or paste OAuth URLs/codes/tokens into chat.
import fs from "node:fs";
import http from "node:http";
import {createHash,randomBytes,timingSafeEqual} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {NAME,need,origin,valid} from "./ai-gw-01-hosted-orchestration.mjs";
const ACCOUNT_FINGERPRINT="62b235abcc4a876c8f0d675fb1424dee58fee28017b11cee1e6ee2ad8cb5a8dc";
const fresh=()=>randomBytes(32).toString("base64url");
const challenge=x=>createHash("sha256").update(x).digest("base64url");
const equal=(a,b)=>typeof a==="string"&&typeof b==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function parseCallback(raw,state,host){
  const u=new URL(raw,"http://"+host);
  need(u.host===host&&u.pathname==="/callback"&&u.searchParams.getAll("state").length===1&&equal(u.searchParams.get("state"),state),"CALLBACK_STATE_INVALID");
  need(!u.searchParams.has("error")&&u.searchParams.getAll("code").length===1,"CALLBACK_DENIED");
  const c=u.searchParams.get("code");need(typeof c==="string"&&c.length>=10&&c.length<=4096&&!/\s/.test(c),"CALLBACK_CODE_INVALID");return c
}
function tokenShape(x){
  need(x&&typeof x.access_token==="string"&&x.access_token.length>20&&typeof x.refresh_token==="string"&&x.refresh_token.length>20&&x.scope==="synthetic:echo"&&String(x.token_type).toLowerCase()==="bearer"&&x.expires_in===300,"TOKEN_SHAPE");
  return x
}
function rpcPayload(txt,ct){
  if(ct.includes("text/event-stream")){for(const line of txt.split("\n"))if(line.startsWith("data:")){const x=JSON.parse(line.slice(5));if(x.id!==undefined)return x}throw Error("RPC_SSE_MISSING")}
  return JSON.parse(txt)
}
function readPrivateFile(p){
  need(typeof p==="string"&&p.length>0,"PRIVATE_FILE_REQUIRED");const st=fs.lstatSync(p);need(st.isFile()&&!st.isSymbolicLink()&&(st.mode&0o077)===0&&st.size<=65536,"PRIVATE_FILE_PERMISSIONS");return fs.readFileSync(p,"utf8")
}
function loopback(state){
  let resolveCode,rejectCode,host;const result=new Promise((resolve,reject)=>{resolveCode=resolve;rejectCode=reject});
  const server=http.createServer((req,res)=>{
    try{need(req.method==="GET"&&req.headers.host===host,"CALLBACK_HOST");const code=parseCallback(req.url,state,host);res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'"});res.end("Authorization received. Return to the private test terminal.");resolveCode(code)}
    catch{res.writeHead(400,{"Content-Type":"text/plain","Cache-Control":"no-store"});res.end("Rejected callback");}
  });
  return new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(0,"127.0.0.1",()=>{
      host="127.0.0.1:"+server.address().port;
      const timer=setTimeout(()=>rejectCode(Error("OWNER_CALLBACK_TIMEOUT")),180000);
      const close=()=>{clearTimeout(timer);server.closeAllConnections?.();server.close()};
      // Observe the promise immediately so timeout cannot become an unhandled rejection.
      result.catch(()=>{});resolve({redirect:"http://"+host+"/callback",result,close});
    })
  })
}
function client(base,controlSecret){
  const resource=base+"/mcp";
  const get=(p,o={})=>fetch(base+p,{...o,redirect:"manual",signal:AbortSignal.timeout(30000)});
  const form=(p,b)=>get(p,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(b)});
  async function read(r,max=262144){
    need(r.body,"BODY_MISSING");const rd=r.body.getReader(),parts=[];let n=0;
    try{while(true){const x=await rd.read();if(x.done)break;n+=x.value.length;need(n<=max,"BODY_LIMIT");parts.push(Buffer.from(x.value))}}finally{await rd.cancel().catch(()=>{})}
    return Buffer.concat(parts).toString("utf8")
  }
  async function json(r,expected=200){need(r.status===expected,"HTTP_STATUS");return JSON.parse(await read(r))}
  async function auth(label){
    const state=fresh(),verifier=fresh(),cb=await loopback(state);
    try{
      const rr=await get("/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({client_name:"Private hosted qualification "+label,redirect_uris:[cb.redirect],grant_types:["authorization_code","refresh_token"],response_types:["code"],token_endpoint_auth_method:"none"})});
      need([200,201].includes(rr.status),"REGISTRATION_DENIED");const d=JSON.parse(await read(rr));need(typeof d.client_id==="string"&&d.client_id.length>0&&d.client_id.length<2048,"REGISTRATION_ID");
      const url=base+"/authorize?"+new URLSearchParams({client_id:d.client_id,response_type:"code",redirect_uri:cb.redirect,scope:"synthetic:echo",state,resource,code_challenge:challenge(verifier),code_challenge_method:"S256"});
      // Private same-device browser only. URL has no bearer tokens or verifier.
      console.log("OPEN IN PRIVATE SAME-DEVICE BROWSER ("+label+"):\n"+url);
      const code=await cb.result;return {id:d.client_id,verifier,code,redirect:cb.redirect};
    }finally{cb.close()}
  }
  const exchange=(a,extra={})=>form("/token",{grant_type:"authorization_code",client_id:a.id,code:a.code,redirect_uri:a.redirect,code_verifier:a.verifier,resource,...extra});
  const refresh=(a,rt,extra={})=>form("/token",{grant_type:"refresh_token",client_id:a.id,refresh_token:rt,resource,...extra});
  async function invalid(r){need(r.status===400||r.status===401||r.status===403,"INVALID_REQUEST_ACCEPTED");await read(r)}
  async function invalidGrant(r){need(r.status===400,"INVALID_GRANT_STATUS");need((await json(r,400)).error==="invalid_grant","INVALID_GRANT_BODY")}
  async function issue(a){const r=await exchange(a);need((r.headers.get("cache-control")??"").includes("no-store"),"TOKEN_CACHE_CONTROL");return tokenShape(await json(r))}
  async function rotate(a,rt){const r=await refresh(a,rt);need((r.headers.get("cache-control")??"").includes("no-store"),"TOKEN_CACHE_CONTROL");return tokenShape(await json(r))}
  const rpc=(token,method,params,id,session,version)=>get("/mcp",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json, text/event-stream",...(session?{"Mcp-Session-Id":session}:{}),...(version?{"MCP-Protocol-Version":version}:{})},body:JSON.stringify({jsonrpc:"2.0",method,params,...(id===undefined?{}:{id})})});
  async function rpcJson(r){need(r.status===200,"MCP_STATUS");return rpcPayload(await read(r),r.headers.get("content-type")??"")}
  async function echo(token){
    const init=await rpc(token,"initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"private-hosted-probe",version:"1.0"}},1);
    const session=init.headers.get("mcp-session-id"),v=(await rpcJson(init)).result?.protocolVersion;need(typeof v==="string","MCP_INITIALIZE");
    const notified=await rpc(token,"notifications/initialized",{},undefined,session,v);need([200,202,204].includes(notified.status),"MCP_NOTIFICATION");if(notified.body)await read(notified);
    const list=await rpcJson(await rpc(token,"tools/list",{},2,session,v));need(list.result?.tools?.length===1&&list.result.tools[0].name==="synthetic_echo","MCP_TOOL_LIST");
    const result=await rpcJson(await rpc(token,"tools/call",{name:"synthetic_echo",arguments:{}},3,session,v));
    need(result.result?.isError!==true&&JSON.stringify(result.result?.content)===JSON.stringify([{type:"text",text:"SYNTHETIC_ECHO_OK"}]),"MCP_ECHO");
    const bad=await rpcJson(await rpc(token,"tools/call",{name:"synthetic_echo",arguments:{unexpected:"fixture"}},4,session,v));need(bad.error||bad.result?.isError,"MCP_STRICT_ARGS");return {session,v}
  }
  async function denied(token,status,s){const r=await rpc(token,"tools/call",{name:"synthetic_echo",arguments:{}},99,s?.session,s?.v);need(r.status===status,"MCP_DENIAL_STATUS");need(!(await read(r)).includes("SYNTHETIC_ECHO_OK"),"MCP_DENIAL_LEAK")}
  async function control(action,status,body){need(["arm","revoke"].includes(action),"CONTROL_ACTION");const r=await get("/control/"+action,{method:"POST",headers:{Authorization:"Bearer "+controlSecret}});need(r.status===status&&await read(r)===body,"CONTROL_ACK")}
  return {get,read,auth,exchange,refresh,invalid,invalidGrant,issue,rotate,echo,denied,control}
}
async function suite(c){
  let revoked=false;
  try{
    // Separate real grant for replay; no business data and no token storage.
    const a=await c.auth("code replay");const x=await c.issue(a);await c.echo(x.access_token);await c.invalid(await c.exchange(a));await c.denied(x.access_token,401);console.log("HOSTED_CODE_REPLAY_PASS");
    // Separate actual authorization for wrong verifier/resource rejection. No claim these issued a token.
    const bad=await c.auth("negative token exchange");await c.invalid(await c.exchange(bad,{code_verifier:fresh()}));await c.invalid(await c.exchange(bad,{resource:"https://other.example.test/mcp"}));console.log("HOSTED_TOKEN_NEGATIVE_RESPONSES_PASS");
    const b=await c.auth("refresh rotation");const initial=await c.issue(b),first=await c.rotate(b,initial.refresh_token);
    need(first.refresh_token!==initial.refresh_token,"REFRESH_ROTATION");const retry=await c.rotate(b,initial.refresh_token),ack=await c.rotate(b,retry.refresh_token);
    await c.echo(ack.access_token);await c.invalidGrant(await c.refresh(b,initial.refresh_token));console.log("HOSTED_REFRESH_ROTATION_REPLAY_PASS");
    const d=await c.auth("owner access and expiry");const original=await c.issue(d);await c.echo(original.access_token);await c.denied(fresh(),401);
    // Real hosted access TTL: no clock/storage edits. No GitHub runner waits for owner OAuth.
    console.log("HOSTED_ACCESS_TTL_OBSERVATION_STARTED_305_SECONDS");await delay(305000);await c.denied(original.access_token,401);
    const active=await c.rotate(d,original.refresh_token);await c.invalid(await c.refresh(d,active.refresh_token,{scope:"synthetic:admin"}));const session=await c.echo(active.access_token);console.log("HOSTED_OWNER_MCP_TTL_SCOPE_PASS");
    const w=await c.auth("independent witness");const witness=await c.issue(w);await c.echo(witness.access_token);await c.echo(active.access_token);
    // Revoke through the private controller, independent of OAuth KV or GitHub journal.
    await c.control("revoke",200,"revoked");revoked=true;
    await Promise.all(Array.from({length:8},()=>c.denied(active.access_token,403,session)));
    await c.denied(active.access_token,403);await c.denied(witness.access_token,403);
    await c.invalidGrant(await c.refresh(d,active.refresh_token));await c.denied(witness.access_token,403);
    await c.control("arm",409,"revoked");const newAuth=await c.get("/authorize");need(newAuth.status===403,"NEW_AUTH_AFTER_REVOKE");await c.read(newAuth);
    console.log("HOSTED_INDEPENDENT_REVOKE_8_OF_8_AND_WITNESS_PASS");
    console.log("HOSTED_NONOWNER_REAL_IDENTITY_NOT_RUN; HOSTED_RESTART_NOT_RUN; OAUTH_KV_DIGEST_NOT_RUN; ANDROID_ACCEPTANCE_SEPARATE");
  }finally{
    // A failed probe must not leave the pilot armed. No secret is emitted.
    if(!revoked){try{await c.control("revoke",200,"revoked");console.log("EMERGENCY_REVOKE_ACK")}catch{console.error("EMERGENCY_REVOKE_UNVERIFIED_USE_OWNER_DASHBOARD")}}
  }
}
function selftest(){
  let n=0;const yes=x=>{need(x,"PROBE_TEST_FAILURE");n++};const no=f=>{let b=false;try{f()}catch{b=true}yes(b)};
  yes(parseCallback("/callback?state=abc&code=fixture-code","abc","127.0.0.1:1234")==="fixture-code");
  for(const q of ["/callback?state=wrong&code=fixture-code","/callback?state=abc&state=abc&code=fixture-code","/callback?state=abc&code=fixture-code&code=other-code","/other?state=abc&code=fixture-code","http://evil.invalid/callback?state=abc&code=fixture-code","/callback?state=abc&error=access_denied"])no(()=>parseCallback(q,"abc","127.0.0.1:1234"));
  const t={access_token:"a".repeat(32),refresh_token:"b".repeat(32),scope:"synthetic:echo",token_type:"bearer",expires_in:300};yes(tokenShape(t)===t);no(()=>tokenShape({...t,scope:"synthetic:admin"}));no(()=>tokenShape({...t,expires_in:600}));
  yes(rpcPayload('data: {"id":1,"result":{}}\n',"text/event-stream").id===1);yes(rpcPayload('{"id":2}',"application/json").id===2);no(()=>rpcPayload("data: {}","text/event-stream"));return n
}
async function main(){
  if(process.argv[2]==="selftest"){console.log("PRIVATE_PROBE_ASSERTIONS",selftest());return}
  need(!process.env.CI&&!process.env.GITHUB_ACTIONS&&process.stdout.isTTY&&process.platform!=="win32","PRIVATE_POSIX_TERMINAL_REQUIRED");
  const mode=process.argv[2];need(["test-and-revoke","revoke-only"].includes(mode),"PRIVATE_PROBE_MODE");
  const j=valid(JSON.parse(readPrivateFile(process.env.AI_GW_JOURNAL_FILE)));
  need(createHash("sha256").update(j.account+"/"+j.subdomain).digest("hex")===ACCOUNT_FINGERPRINT&&j.worker===NAME&&j.versionId,"PRIVATE_TARGET_MISMATCH");
  need(mode==="test-and-revoke"?j.stage==="ARMED":["DEPLOYED_CLOSED","ARM_PENDING","ARMED","REVOKE_PENDING","REVOKED"].includes(j.stage),"PRIVATE_PROBE_STAGE");
  const sec=readPrivateFile(process.env.AI_GW_CONTROL_FILE).trim();need(/^[a-f0-9]{64}$/.test(sec),"CONTROL_SECRET_FORMAT");
  const c=client(origin(j),sec);
  if(mode==="revoke-only"){await c.control("revoke",200,"revoked");await c.control("arm",409,"revoked");console.log("INDEPENDENT_REVOKE_ACK_NO_REARM");return}
  await suite(c)
}
main().catch(e=>{const x=typeof e?.message==="string"&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:"UNCLASSIFIED_FAILURE";console.error("BLOCKED:",x);process.exitCode=1});
