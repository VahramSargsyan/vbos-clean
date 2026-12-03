// AI-GW-01 hosted adapter. No external dependencies. Never log response bodies or child output.
import fs from "node:fs";
import path from "node:path";
import {createHash,randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {NAME,ARCHIVE,BUNDLE,need,hex32,uuid,dns,origin,valid,runPhase,selftest} from "./ai-gw-01-hosted-orchestration.mjs";
import {configForTarget,verifyBytes} from "./ai-gw-01-hosted-plan.mjs";
const PRIVATE="VahramSargsyan/ai-gw-01-private-artifact";
const JP="/repos/"+PRIVATE+"/contents/journal/"+NAME+".json";
const GH="https://api.github.com", CF="https://api.cloudflare.com/client/v4";
const ACCOUNT_FINGERPRINT="62b235abcc4a876c8f0d675fb1424dee58fee28017b11cee1e6ee2ad8cb5a8dc";
const secretNames=["GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","OWNER_GOOGLE_SUB","CONTROL_SECRET"];
const digest=(bytes,algo="sha256")=>createHash(algo).update(bytes).digest("hex");
const blobSha=b=>digest(Buffer.concat([Buffer.from("blob "+b.length+"\0"),b]),"sha1");
const jsonBody=x=>JSON.stringify(x);
const ghHeaders=t=>({Authorization:"Bearer "+t,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"});
const cfHeaders=t=>({Authorization:"Bearer "+t,Accept:"application/json","Content-Type":"application/json"});
const env=process.env;
function token(name){const t=env[name];need(typeof t==="string"&&t.length>=16&&t.length<=2048&&!/\s/.test(t),"CREDENTIAL_MISSING_OR_INVALID");return t}
async function request(url,options={},fetcher=fetch){return await fetcher(url,{...options,redirect:"manual",signal:AbortSignal.timeout(30000)})}
async function bounded(r,max){
  if(!r.body)return Buffer.alloc(0);const len=r.headers.get("content-length");
  if(len!==null)need(/^\d+$/.test(len)&&Number(len)<=max,"RESPONSE_TOO_LARGE");
  const rd=r.body.getReader(),chunks=[];let total=0;
  try{while(true){const v=await rd.read();if(v.done)break;total+=v.value.length;need(total<=max,"RESPONSE_TOO_LARGE");chunks.push(Buffer.from(v.value))}}finally{await rd.cancel().catch(()=>{})}
  return Buffer.concat(chunks);
}
async function readJson(r,max=4*1024*1024){need(r.ok,"HTTP_FAILURE");return JSON.parse((await bounded(r,max)).toString("utf8"))}
function validAssetRedirect(url){
  const u=new URL(url);need(u.protocol==="https:"&&["release-assets.githubusercontent.com","objects.githubusercontent.com","github-releases.githubusercontent.com"].includes(u.hostname)&&!u.username&&!u.password&&!u.port&&!u.hash,"ARCHIVE_REDIRECT_DENIED");return u.href
}
function journalStore(t,fetcher=fetch){
  const get=(suffix,method="GET",data)=>request(GH+suffix,{method,headers:ghHeaders(t),...(data===undefined?{}:{body:jsonBody(data)})},fetcher);
  async function repo(){const r=await readJson(await get("/repos/"+PRIVATE));need(r.private===true&&r.full_name.toLowerCase()===PRIVATE.toLowerCase()&&r.default_branch==="main","PRIVATE_REPOSITORY_REQUIRED")}
  async function load(){
    await repo();
    const r=await get(JP+"?ref=main");if(r.status===404)return null;
    const x=await readJson(r,131072);need(x.type==="file"&&x.encoding==="base64"&&/^[a-f0-9]{40}$/.test(x.sha)&&typeof x.content==="string","JOURNAL_RESPONSE");
    const b=Buffer.from(x.content,"base64");need(b.length<=65536&&blobSha(b)===x.sha,"JOURNAL_BLOB_MISMATCH");
    return {sha:x.sha,value:valid(JSON.parse(b.toString("utf8")))};
  }
  async function save(old,v){
    valid(v);const current=await load();
    need((old?.sha??null)===(current?.sha??null),"JOURNAL_CAS_CONFLICT");
    const b=Buffer.from(JSON.stringify(v,null,2)+"\n");need(b.length<=65536,"JOURNAL_TOO_LARGE");
    const r=await get(JP,"PUT",{message:"AI-GW-01 private checkpoint "+v.stage,branch:"main",content:b.toString("base64"),...(old?{sha:old.sha}:{})});
    need(r.status===(old?200:201),"JOURNAL_WRITE_UNCERTAIN");const ack=await readJson(r);
    need(ack.content?.sha===blobSha(b),"JOURNAL_ACK_MISMATCH");
    const got=await load();need(got?.sha===ack.content.sha&&JSON.stringify(got.value)===JSON.stringify(v),"JOURNAL_READBACK_MISMATCH");return got
  }
  return {repo,load,save,get};
}
async function downloadArchive(dest,t,fetcher=fetch){
  const store=journalStore(t,fetcher);await store.repo();const matches=[];
  for(let page=1;page<=10;page++){
    const res=await store.get("/repos/"+PRIVATE+"/releases?per_page=30&page="+page);
    const rows=await readJson(res);need(Array.isArray(rows),"RELEASE_LIST_INVALID");
    for(const rel of rows){
      need(Number.isSafeInteger(rel.id)&&rel.id>0,"RELEASE_ID_INVALID");
      // Do not trust the possibly truncated embedded asset list.
      for(let ap=1;ap<=10;ap++){
        const assets=await readJson(await store.get("/repos/"+PRIVATE+"/releases/"+rel.id+"/assets?per_page=100&page="+ap));need(Array.isArray(assets),"ASSET_LIST_INVALID");
        for(const x of assets)if(x.name==="AI-GW-01-final-local-E2E-PASS.zip")matches.push(x);
        if(assets.length<100)break;need(ap<10,"ASSET_PAGINATION_LIMIT")
      }
    }
    if(rows.length<30)break;need(page<10,"RELEASE_PAGINATION_LIMIT")
  }
  need(matches.length===1&&matches[0].size===1490327&&Number.isSafeInteger(matches[0].id)&&matches[0].id>0,"ARCHIVE_ASSET_NOT_UNIQUE");
  const id=matches[0].id;
  let r=await request(GH+"/repos/"+PRIVATE+"/releases/assets/"+id,{headers:{...ghHeaders(t),Accept:"application/octet-stream"}},fetcher);
  if([302,303,307,308].includes(r.status)){const url=validAssetRedirect(r.headers.get("location"));r=await request(url,{},fetcher)}
  need(r.status===200,"ARCHIVE_DOWNLOAD_FAILED");const b=await bounded(r,1490327);need(b.length===1490327&&digest(b)===ARCHIVE,"ARCHIVE_DIGEST_MISMATCH");
  fs.writeFileSync(dest,b,{mode:0o600,flag:"wx"});console.log("PRIVATE_ARCHIVE_DOWNLOAD_VERIFIED");
}
function validateSecrets(e){
  need(typeof e.GOOGLE_CLIENT_ID==="string"&&/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(e.GOOGLE_CLIENT_ID),"GOOGLE_CLIENT_ID_FORMAT");
  need(typeof e.GOOGLE_CLIENT_SECRET==="string"&&e.GOOGLE_CLIENT_SECRET.length>=12&&e.GOOGLE_CLIENT_SECRET.length<=512&&!/\s/.test(e.GOOGLE_CLIENT_SECRET),"GOOGLE_CLIENT_SECRET_FORMAT");
  need(typeof e.OWNER_GOOGLE_SUB==="string"&&/^[0-9]{1,255}$/.test(e.OWNER_GOOGLE_SUB),"OWNER_SUB_FORMAT");
  need(typeof e.CONTROL_SECRET==="string"&&/^[a-f0-9]{64}$/.test(e.CONTROL_SECRET),"CONTROL_SECRET_FORMAT");
  return Object.fromEntries(secretNames.map(k=>[k,e[k]]));
}
function cfClient(t,fetcher=fetch){
  const raw=(suffix,method="GET",body)=>request(CF+suffix,{method,headers:cfHeaders(t),...(body===undefined?{}:{body:jsonBody(body)})},fetcher);
  async function api(suffix,method="GET",body){const r=await raw(suffix,method,body);const x=await readJson(r);need(x.success===true&&Object.hasOwn(x,"result"),"CF_API_UNCERTAIN");return x}
  async function list(p){
    let all=[];
    for(let page=1;page<=10;page++){
      const x=await api(p+(p.includes("?")?"&":"?")+"page="+page+"&per_page=50"),rows=x.result;
      need(Array.isArray(rows),"CF_LIST_INVALID");all.push(...rows);const info=x.result_info??{};
      need(!info.cursor,"CF_CURSOR_UNSUPPORTED");
      if(Number.isSafeInteger(info.total_count)){need(all.length<=info.total_count,"CF_LIST_COUNT");if(all.length===info.total_count)return all}
      else if(Number.isSafeInteger(info.total_pages)){if(page>=info.total_pages)return all}
      else if(rows.length<50)return all;
    }
    throw Error("CF_PAGINATION_LIMIT")
  }
  async function remove(suffix){
    const r=await raw(suffix,"DELETE");need(r.status===200||r.status===204,"CF_DELETE_UNCERTAIN");
    const body=await bounded(r,65536);
    if(body.length)need(JSON.parse(body.toString("utf8")).success===true,"CF_DELETE_UNCERTAIN");
    // The state machine independently reads inventory before recording deletion.
  }
  return {api,raw,list,remove};
}
function activeDeployment(x){
  const d=x.result?.deployments?.[0];need(d&&uuid(d.id)&&d.strategy==="percentage"&&Array.isArray(d.versions)&&d.versions.length===1&&d.versions[0].percentage===100&&uuid(d.versions[0].version_id),"ACTIVE_VERSION_NOT_EXACT");
  return {deploymentId:d.id,versionId:d.versions[0].version_id}
}
function verifyVersion(v,j,proof){
  const rt=v.resources?.script_runtime,bs=v.resources?.bindings;
  need(v.id===proof.versionId&&rt?.compatibility_date==="2026-11-25"&&Array.isArray(rt.compatibility_flags)&&[...rt.compatibility_flags].sort().join(",")==="global_fetch_strictly_public,nodejs_compat","COMPATIBILITY_MISMATCH");
  need(Array.isArray(bs)&&bs.length===7&&new Set(bs.map(b=>b.name)).size===7,"BINDING_COUNT");
  const b=Object.fromEntries(bs.map(x=>[x.name,x]));
  need(b.MCP_RESOURCE?.type==="plain_text"&&b.MCP_RESOURCE.text===origin(j)+"/mcp","RESOURCE_BINDING_MISMATCH");
  need(b.OAUTH_KV?.type==="kv_namespace"&&b.OAUTH_KV.namespace_id===j.kvId,"KV_BINDING_MISMATCH");
  const d=b.ACCESS_GATE;need(d?.type==="durable_object_namespace"&&d.class_name==="AccessGate"&&(!d.script_name||d.script_name===NAME)&&(!d.namespace_id||d.namespace_id===proof.doId),"DO_BINDING_MISMATCH");
  for(const k of secretNames)need(b[k]?.type==="secret_text","SECRET_BINDING_MISMATCH");
}
async function moduleDigest(response){
  need(response.ok,"CONTENT_READBACK_FAILED");
  const ct=response.headers.get("content-type")??"";
  const b=await bounded(response,5*1024*1024);
  if(/^(application\/javascript(?:\+module)?|text\/javascript|application\/octet-stream)(?:;|$)/i.test(ct))return digest(b);
  need(/^multipart\/form-data;/i.test(ct),"CONTENT_FORMAT_UNSUPPORTED");
  const form=await new Response(b,{headers:{"Content-Type":ct}}).formData();
  const modules=[];
  for(const [key,value] of form){if(key==="metadata"){need(typeof value==="string"||value.type==="application/json","UNEXPECTED_METADATA_PART");continue}need(typeof value!=="string"&&/^(application\/javascript(?:\+module)?|text\/javascript)$/i.test(value.type),"UNEXPECTED_MODULE_PART");modules.push(value)}
  need(modules.length===1,"MODULE_COUNT");return digest(Buffer.from(await modules[0].arrayBuffer()))
}
function sourceRoot(){return path.join(env.RUNNER_TEMP??"", "ai-gw-01-private","ai-gw-01-synthetic")}
function childEnvironment(home,cloud){
  return {PATH:env.PATH,HOME:home,CI:"true",WRANGLER_SEND_METRICS:"false",npm_config_registry:"https://registry.npmjs.org/",npm_config_strict_ssl:"true",...(cloud?{CLOUDFLARE_API_TOKEN:cloud.token,CLOUDFLARE_ACCOUNT_ID:cloud.account}:{})}
}
function wrangler(root,args,cloud){
  verifyBytes(root);
  const version=JSON.parse(fs.readFileSync(path.join(root,"node_modules/wrangler/package.json"),"utf8")).version;need(version==="4.169.1","CLI_VERSION_MISMATCH");
  const home=fs.mkdtempSync(path.join(root,"cli-home-"));try{
    const r=spawnSync(path.join(root,"node_modules/.bin/wrangler"),args,{cwd:root,env:childEnvironment(home,cloud),stdio:"ignore",timeout:180000});
    need(!r.error&&r.status===0,"WRANGLER_FAILED_OR_UNKNOWN");verifyBytes(root);
  }finally{fs.rmSync(home,{recursive:true,force:true})}
}
function makeConfig(root,t,kv,filename){
  verifyBytes(root);
  const c=configForTarget(JSON.parse(fs.readFileSync(path.join(root,"wrangler.jsonc"),"utf8")),t.account,t.subdomain,kv);
  // Wrangler 4.169.1 uploads source maps by default; never upload private maps.
  c.upload_source_maps=false;
  fs.writeFileSync(path.join(root,filename),JSON.stringify(c,null,2)+"\n",{mode:0o600,flag:"wx"});return filename
}
function findFiles(root){
  const out=[];for(const e of fs.readdirSync(root,{withFileTypes:true})){const p=path.join(root,e.name);need(!e.isSymbolicLink(),"DRY_RUN_SYMLINK");if(e.isDirectory())out.push(...findFiles(p));else if(e.isFile())out.push(p);else throw Error("DRY_RUN_FILE_TYPE")}return out
}
function preview(t,kv){
  const root=sourceRoot(), fake=kv==="0".repeat(32),file=makeConfig(root,t,kv,fake?"wrangler.hosted.preview.json":"wrangler.hosted.json");
  const out=fs.mkdtempSync(path.join(root,"upload-preview-"));try{
    wrangler(root,["deploy","--config",file,"--no-bundle","--dry-run","--outdir",out]);
    const files=findFiles(out).filter(f=>!/^README(?:\.md)?$/i.test(path.basename(f)));
    need(files.length===1&&digest(fs.readFileSync(files[0]))===BUNDLE,"DRY_RUN_BYTES_MISMATCH");
  }finally{fs.rmSync(out,{recursive:true,force:true});if(fake)fs.rmSync(path.join(root,file),{force:true})}
}
function uploader(j,cfToken){
  const root=sourceRoot();verifyBytes(root);
  const expected=configForTarget(JSON.parse(fs.readFileSync(path.join(root,"wrangler.jsonc"),"utf8")),j.account,j.subdomain,j.kvId);expected.upload_source_maps=false;
  need(JSON.stringify(JSON.parse(fs.readFileSync(path.join(root,"wrangler.hosted.json"),"utf8")))===JSON.stringify(expected),"HOSTED_CONFIG_DRIFT");
  const secrets=validateSecrets(env),p=path.join(root,"hosted-secrets.json");
  fs.writeFileSync(p,JSON.stringify(secrets),{mode:0o600,flag:"wx"});
  try{wrangler(root,["deploy","--config","wrangler.hosted.json","--no-bundle","--secrets-file",p],{token:cfToken,account:j.account})}
  finally{fs.rmSync(p,{force:true})}
}
function verifyWorkerObservability(worker,legacy){
  need(worker?.name===NAME&&hex32(worker.id),"OBSERVABILITY_WORKER_IDENTITY");
  const o=worker.observability;
  const empty=x=>Array.isArray(x)&&x.length===0;
  const optionalEmpty=x=>x===undefined||x===null||empty(x);
  const optionalOff=x=>x===undefined||x===null||x.enabled===false;
  need(o?.enabled===false&&o.logs?.enabled===false&&o.traces?.enabled===false&&o.logs.invocation_logs===false,"OBSERVABILITY_MISMATCH");
  need(optionalOff(o.issues)&&optionalOff(o.agents)&&optionalEmpty(o.logs.destinations)&&optionalEmpty(o.traces.destinations)&&worker.logpush===false&&empty(worker.tail_consumers),"OBSERVABILITY_EXPORTS_MISMATCH");
  // The old endpoint is only a contradiction check. Null is not proof of disabled.
  need(legacy?.logpush===false&&optionalEmpty(legacy.tail_consumers)&&Object.hasOwn(legacy,"observability"),"OBSERVABILITY_LEGACY_MISMATCH");
  const old=legacy.observability;
  if(old!==null){
    need(old?.enabled===false&&optionalOff(old.logs)&&optionalOff(old.traces)&&optionalOff(old.issues)&&optionalOff(old.agents)&&old.logs?.invocation_logs!==true&&optionalEmpty(old.logs?.destinations)&&optionalEmpty(old.traces?.destinations),"OBSERVABILITY_LEGACY_MISMATCH");
  }
  return true;
}
function observationGuardFixtures(){
  const good={name:NAME,id:"a".repeat(32),logpush:false,tail_consumers:[],observability:{enabled:false,logs:{enabled:false,invocation_logs:false,destinations:[]},traces:{enabled:false,destinations:[]}}};
  const old={observability:null,logpush:false,tail_consumers:null};
  const cases=[
    [good,old,true],
    [good,{...old,observability:{enabled:false}},true],
    [{...good,name:"foreign"},old,false],
    [{...good,id:"wrong"},old,false],
    [{...good,observability:null},old,false],
    [{...good,observability:{...good.observability,enabled:true}},old,false],
    [{...good,observability:{...good.observability,logs:{enabled:true,invocation_logs:false}}},old,false],
    [{...good,observability:{...good.observability,logs:{enabled:false,invocation_logs:true}}},old,false],
    [{...good,observability:{...good.observability,logs:{enabled:false}}},old,false],
    [{...good,observability:{...good.observability,traces:{enabled:true}}},old,false],
    [{...good,observability:{...good.observability,traces:undefined}},old,false],
    [{...good,observability:{...good.observability,issues:{enabled:true}}},old,false],
    [{...good,observability:{...good.observability,agents:{enabled:true}}},old,false],
    [{...good,observability:{...good.observability,logs:{enabled:false,invocation_logs:false,destinations:["cloudflare"]}}},old,false],
    [{...good,observability:{...good.observability,traces:{enabled:false,destinations:["cloudflare"]}}},old,false],
    [{...good,logpush:true},old,false],
    [{...good,tail_consumers:[{}]},old,false],
    [{...good,tail_consumers:null},old,false],
    [good,{...old,logpush:true},false],
    [good,{...old,tail_consumers:[{}]},false],
    [good,{...old,observability:{enabled:true}},false],
    [good,{...old,observability:{enabled:false,logs:{enabled:true}}},false],
    [good,{...old,observability:{enabled:false,logs:{enabled:false,invocation_logs:true}}},false],
    [good,{...old,observability:{enabled:false,traces:{enabled:true}}},false],
    [good,{logpush:false,tail_consumers:null},false],
  ];
  return cases;
}
// Dedicated one-shot repair: no journal writes and no change to the normal proof.
async function repairObservability(a){
  const t=await a.target(), slot=await a.load(), j=valid(slot?.value);
  need(j.stage==="WORKER_PENDING","OBSERVABILITY_REPAIR_STATE");
  need(j.account===t.account&&j.subdomain===t.subdomain,"ACCOUNT_CHANGED");
  const before=await a.proveIdentity(j);
  await a.closedProbe(j);
  const read=async()=>{
    const s=await a.readObservability();
    need(s&&s.logpush===false&&(s.tail_consumers==null||(Array.isArray(s.tail_consumers)&&s.tail_consumers.length===0)),"OBSERVABILITY_REPAIR_EXPORTS");
    return s.observability;
  };
  const current=await read();
  if(current!==null)need(current?.enabled===false,"OBSERVABILITY_REPAIR_UNEXPECTED");
  const unchanged=p=>need(p.deploymentId===before.deploymentId&&p.versionId===before.versionId&&p.doId===before.doId,"OBSERVABILITY_REPAIR_DRIFT");
  if(current===null){
    // Reconfirm the target immediately before the only possible write.
    unchanged(await a.proveIdentity(j));
    await a.disableObservability();
  }
  const after=await read();
  need(after?.enabled===false&&!["logs","traces","issues","agents"].some(k=>after[k]?.enabled===true)&&after.logs?.invocation_logs!==true,"OBSERVABILITY_REPAIR_READBACK");
  unchanged(await a.prove(j));
  await a.closedProbe(j);
  return current===null?"UPDATED":"ALREADY_DISABLED";
}
function makeAdapter(){
  const jt=token("AI_GW_PRIVATE_JOURNAL_TOKEN"),ct=token("AI_GW_CF_WRITE_TOKEN"),store=journalStore(jt),cf=cfClient(ct);
  let base,t;
  const script=()=>base+"/workers/scripts/"+NAME;
  const kvPath=()=>base+"/storage/kv/namespaces";
  const get=async p=>(await cf.api(p)).result;
  async function target(){
    need((await get("/user/tokens/verify")).status==="active","CF_TOKEN_INACTIVE");
    const rows=await cf.list("/accounts");need(rows.length===1&&hex32(rows[0].id),"ACCOUNT_NOT_UNIQUE");
    const account=rows[0].id;base="/accounts/"+account;
    need((await get(base)).id===account,"ACCOUNT_ID_MISMATCH");
    const subdomain=(await get(base+"/workers/subdomain")).subdomain;
    need(dns(subdomain)&&digest(account+"/"+subdomain)===ACCOUNT_FINGERPRINT,"ACCOUNT_FINGERPRINT_MISMATCH");
    t={account,subdomain};return t
  }
  async function inventory(){return {workers:await cf.list(base+"/workers/scripts"),kv:await cf.list(kvPath()),dos:await cf.list(base+"/workers/durable_objects/namespaces"),domains:await cf.list(base+"/workers/domains")}}
  async function free(){
    need(env.AI_GW_FREE_CONFIRMED==="true","FRESH_FREE_QUOTA_CONFIRMATION_REQUIRED");
    const r=await get(base+"/subscriptions");need(Array.isArray(r)&&r.length===0,"SUBSCRIPTIONS_CHANGED_STOP");
  }
  const readObservability=()=>get(script()+"/script-settings");
  async function inspect(j,checkObservability){
    const i=await inventory();need(i.workers.length===1&&i.workers[0].id===NAME&&i.kv.length===1&&i.kv[0].title===NAME+"-oauth"&&i.kv[0].id===j.kvId&&i.domains.length===0,"INVENTORY_DRIFT");
    need(i.dos.length===1&&i.dos[0].script===NAME&&i.dos[0].class==="AccessGate"&&i.dos[0].use_sqlite===true&&hex32(i.dos[0].id),"SQLITE_DO_IDENTITY");
    const p={...activeDeployment(await cf.api(script()+"/deployments")),doId:i.dos[0].id};
    verifyVersion(await get(script()+"/versions/"+p.versionId),j,p);
    const sub=await get(script()+"/subdomain");need(sub.enabled===true&&sub.previews_enabled===false,"ROUTING_MISMATCH");
    if(checkObservability){
      const worker=await get(base+"/workers/workers/"+NAME);
      verifyWorkerObservability(worker,await readObservability());
    }
    need(await moduleDigest(await cf.raw(script()+"/content/v2"))===BUNDLE,"DEPLOYED_MODULE_DIGEST_MISMATCH");
    const post=activeDeployment(await cf.api(script()+"/deployments"));
    need(post.deploymentId===p.deploymentId&&post.versionId===p.versionId,"ACTIVE_VERSION_CHANGED_DURING_READBACK");return p
  }
  // Normal callers must always obtain the original explicit disabled proof.
  const prove=j=>inspect(j,true);
  const proveIdentity=j=>inspect(j,false);
  const disableObservability=()=>cf.api(script()+"/script-settings","PATCH",{observability:{enabled:false}});
  async function probe(j,p,opts={}){
    need(p.startsWith("/")&&!p.startsWith("//")&&!p.includes("\\"),"PROBE_PATH");return request(origin(j)+p,opts)
  }
  async function expect(j,p,status,opts={},body){
    const r=await probe(j,p,opts);need(r.status===status,"HOSTED_HTTP_UNEXPECTED");
    const txt=(await bounded(r,65536)).toString("utf8");if(body!==undefined)need(txt===body,"HOSTED_CONTROL_RESPONSE_MISMATCH");
    return {r,txt};
  }
  async function publicDenials(j){
    const m=await expect(j,"/mcp",401);need((m.r.headers.get("www-authenticate")??"").includes("resource_metadata"),"DISCOVERY_CHALLENGE_MISSING");
    await expect(j,"/control/arm",403,{method:"POST"},"Denied");await expect(j,"/control/revoke",403,{method:"POST"},"Denied");
    const forged=await expect(j,"/mcp",401,{method:"POST",headers:{Authorization:"Bearer "+randomBytes(32).toString("hex"),Accept:"application/json, text/event-stream","Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",method:"tools/list",id:1})});
    need(!forged.txt.includes("SYNTHETIC_ECHO_OK"),"UNAUTHORIZED_ECHO");
  }
  async function discovery(j){
    const as=JSON.parse((await expect(j,"/.well-known/oauth-authorization-server",200)).txt);
    need(as.issuer===origin(j)&&as.token_endpoint===origin(j)+"/token"&&as.registration_endpoint===origin(j)+"/register"&&as.code_challenge_methods_supported.includes("S256"),"OAUTH_DISCOVERY_MISMATCH");
    const pm=JSON.parse((await expect(j,"/.well-known/oauth-protected-resource/mcp",200)).txt);
    need(pm.resource===origin(j)+"/mcp"&&pm.authorization_servers.includes(origin(j)),"MCP_DISCOVERY_MISMATCH")
  }
  async function closedProbe(j){await publicDenials(j);await discovery(j);await expect(j,"/authorize",403,{},"Denied")}
  async function control(j,s,status,body){need(["arm","revoke"].includes(s),"CONTROL_ACTION");const sec=env.CONTROL_SECRET;need(typeof sec==="string"&&/^[a-f0-9]{64}$/.test(sec),"CONTROL_SECRET_FORMAT");await expect(j,"/control/"+s,status,{method:"POST",headers:{Authorization:"Bearer "+sec}},body)}
  async function armedProbe(j){
    await publicDenials(j);await discovery(j);
    // Public dynamic registration uses a non-routable test redirect; no actual user OAuth here.
    const redirect="https://client.example.test/callback";
    const r=await probe(j,"/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({client_name:"Hosted synthetic security probe",redirect_uris:[redirect],grant_types:["authorization_code","refresh_token"],response_types:["code"],token_endpoint_auth_method:"none"})});
    need([200,201].includes(r.status),"REGISTRATION_FAILED");
    const d=JSON.parse((await bounded(r,65536)).toString("utf8"));need(typeof d.client_id==="string"&&d.client_id.length>0,"REGISTRATION_ID_MISSING");
    const p={client_id:d.client_id,response_type:"code",redirect_uri:redirect,scope:"synthetic:echo",state:randomBytes(32).toString("base64url"),resource:origin(j)+"/mcp",code_challenge:digest(randomBytes(32)),code_challenge_method:"S256"};
    // Use proper 43-character S256 base64url challenge, never a hex substitute.
    p.code_challenge=createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url");
    const url=o=>"/authorize?"+new URLSearchParams({...p,...o});
    const ok=await expect(j,url({}),200);need(/name="handle"/.test(ok.txt)&&/frame-ancestors\s+'none'/.test(ok.r.headers.get("content-security-policy")??""),"CONSENT_PROTECTION_MISSING");
    for(const o of [{code_challenge_method:"plain"},{resource:"https://other.example.test/mcp"}]){const bad=await probe(j,url(o));need([400,401,403].includes(bad.status),"INVALID_OAUTH_ACCEPTED");await bounded(bad,65536)}
    const handle=ok.txt.match(/name="handle" value="([^"]+)"/)?.[1];need(handle,"CONSENT_HANDLE_MISSING");
    const bad=await probe(j,"/authorize",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({handle,decision:"allow"})});need([400,401,403].includes(bad.status),"CONSENT_CSRF_ACCEPTED");await bounded(bad,65536);
  }
  async function revokedProbe(j){await publicDenials(j);await expect(j,"/authorize",403,{},"Denied");await control(j,"arm",409,"revoked")}
  async function audit(j){
    const i=await inventory();console.log("JOURNAL_STATE_"+j.stage);console.log("INVENTORY_COUNTS",i.workers.length,i.kv.length,i.dos.length,i.domains.length);
    if(j.versionId&&i.workers.length===1&&["DEPLOYED_CLOSED","ARM_PENDING","ARMED","REVOKE_PENDING","REVOKED"].includes(j.stage)){const p=await prove(j);need(p.versionId===j.versionId&&p.deploymentId===j.deploymentId&&p.doId===j.doId,"DEPLOYMENT_DRIFT")}
  }
  return {target,load:store.load,save:store.save,stamp:()=>({at:new Date().toISOString(),run:env.GITHUB_RUN_ID}),free,credentials:async()=>{validateSecrets(env)},inventory,dryRun:preview,
   createKV:async()=>{const k=(await cf.api(kvPath(),"POST",{title:NAME+"-oauth"})).result;need(hex32(k.id)&&k.title===NAME+"-oauth","KV_CREATE_READBACK");return k.id},
   upload:j=>uploader(j,ct),prove,proveIdentity,readObservability,disableObservability,closedProbe,armedProbe,revokedProbe,control,
   deleteWorker:async()=>{await cf.remove(script()+"?force=false")},
   deleteKV:async id=>{need(hex32(id),"KV_DELETE_ID");await cf.remove(kvPath()+"/"+id)},audit}
}
function verifyEnvironmentPolicy(e,p){
  need(e.name==="ai-gw-01-hosted"&&e.deployment_branch_policy?.protected_branches===false&&e.deployment_branch_policy?.custom_branch_policies===true,"ENVIRONMENT_BRANCH_POLICY");
  const rr=e.protection_rules?.filter(x=>x.type==="required_reviewers");
  need(rr?.length===1&&rr[0].prevent_self_review===false&&rr[0].reviewers?.length===1&&rr[0].reviewers[0].type==="User"&&rr[0].reviewers[0].reviewer?.login==="VahramSargsyan","ENVIRONMENT_REVIEWER_POLICY");
  need(p.total_count===1&&p.branch_policies?.length===1&&p.branch_policies[0].name==="main"&&p.branch_policies[0].type==="branch","ENVIRONMENT_MAIN_ONLY");
}
async function environmentGuard(){
  const t=token("GH_ENV_READ_TOKEN"),url=GH+"/repos/VahramSargsyan/vbos-clean/environments/ai-gw-01-hosted";
  const e=await readJson(await request(url,{headers:ghHeaders(t)}));
  const p=await readJson(await request(url+"/deployment-branch-policies?per_page=100",{headers:ghHeaders(t)}));
  verifyEnvironmentPolicy(e,p);console.log("HOSTED_ENVIRONMENT_POLICY_PASS");
}
function guard(){
  need(env.GITHUB_REPOSITORY==="VahramSargsyan/vbos-clean"&&env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_EVENT_NAME==="workflow_dispatch"&&env.GITHUB_ACTOR==="VahramSargsyan"&&env.GITHUB_TRIGGERING_ACTOR==="VahramSargsyan"&&env.GITHUB_RUN_ATTEMPT==="1"&&!env.RUNNER_DEBUG,"EXECUTION_GATE");
  need(/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??"")&&env.GITHUB_SHA===env.AI_GW_APPROVED_SHA,"EXACT_SOURCE_GATE");
  need(process.versions.node.split(".")[0]==="24"&&process.platform==="linux"&&process.arch==="x64","RUNNER_PLATFORM");
}
async function adapterTests(){
  let n=0;const yes=x=>{need(x,"ADAPTER_TEST_FAILURE");n++};const no=async f=>{let b=false;try{await f()}catch{b=true}yes(b)};
  yes(validAssetRedirect("https://release-assets.githubusercontent.com/file?sig=x").startsWith("https:"));
  for(const u of ["http://release-assets.githubusercontent.com/a","https://evil.invalid/a","https://user@release-assets.githubusercontent.com/a","https://release-assets.githubusercontent.com:444/a"])await no(()=>validAssetRedirect(u));
  const dep="12345678-1234-1234-1234-123456789abc",ver="22345678-1234-1234-1234-123456789abc";
  yes(activeDeployment({result:{deployments:[{id:dep,strategy:"percentage",versions:[{version_id:ver,percentage:100}]}]}}).versionId===ver);
  await no(()=>activeDeployment({result:{deployments:[{id:dep,strategy:"percentage",versions:[{version_id:ver,percentage:99}]}]}}));
  await no(()=>activeDeployment({result:{deployments:[]}}));
  const e={name:"ai-gw-01-hosted",deployment_branch_policy:{protected_branches:false,custom_branch_policies:true},protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{login:"VahramSargsyan"}}]}]};
  const p={total_count:1,branch_policies:[{name:"main",type:"branch"}]};
  verifyEnvironmentPolicy(e,p);yes(true);await no(()=>verifyEnvironmentPolicy(e,{total_count:1,branch_policies:[{name:"*",type:"branch"}]}));await no(()=>verifyEnvironmentPolicy({...e,protection_rules:[]},p));
  const secret={GOOGLE_CLIENT_ID:"fixture.apps.googleusercontent.com",GOOGLE_CLIENT_SECRET:"test-fixture-secret",OWNER_GOOGLE_SUB:"123456",CONTROL_SECRET:"a".repeat(64)};
  yes(Object.keys(validateSecrets(secret)).length===4);await no(()=>validateSecrets({...secret,OWNER_GOOGLE_SUB:123456}));await no(()=>validateSecrets({...secret,CONTROL_SECRET:"short"}));
  const buf=Buffer.from("fixture");yes(await moduleDigest(new Response(buf,{headers:{"Content-Type":"application/javascript+module"}}))===digest(buf));
  const form=new FormData();form.append("index.js",new Blob([buf],{type:"application/javascript+module"}),"index.js");yes(await moduleDigest(new Response(form))===digest(buf));
  form.append("extra.js",new Blob([buf],{type:"application/javascript+module"}),"extra.js");await no(()=>moduleDigest(new Response(form)));
  await no(()=>moduleDigest(new Response("unexpected",{headers:{"Content-Type":"text/html"}})));
  await no(()=>bounded(new Response("012345"),5));
  const deletes=cfClient("mock",async()=>new Response(null,{status:204}));await deletes.remove("/fixture");yes(true);
  const failedDelete=cfClient("mock",async()=>Response.json({success:false},{status:200}));await no(()=>failedDelete.remove("/fixture"));
  for(const [worker,legacy,expected] of observationGuardFixtures()){
    if(expected)yes(verifyWorkerObservability(worker,legacy));else await no(()=>verifyWorkerObservability(worker,legacy));
  }
  // Repair fixtures cover state/identity, single write, and fail-closed readback.
  const observation=(o,logpush=false)=>({observability:o,logpush,tail_consumers:null});
  const anchor={deploymentId:dep,versionId:ver,doId:"d".repeat(32)};
  const disabled={enabled:false};
  const repairFixture=(settings,opts={})=>{
    const target={account:"a".repeat(32),subdomain:"fixture"},calls=[];
    const j={schema:1,worker:NAME,archive:ARCHIVE,bundle:BUNDLE,...target,kvId:"b".repeat(32),stage:"WORKER_PENDING",
      events:["INIT","KV_PENDING","KV_CREATED","WORKER_PENDING"].map((stage,i)=>({stage,at:"2026-12-01T00:00:00Z",run:String(i+1)})),...opts.journal};
    const a={
      target:async()=>opts.target??target,load:async()=>({value:j}),
      proveIdentity:async()=>{calls.push("identity");return opts.identity??anchor},
      prove:async()=>{calls.push("strict");return opts.post??anchor},
      closedProbe:async()=>{calls.push("closed");need(!opts.open,"MOCK_NOT_CLOSED")},
      readObservability:async()=>{calls.push("read");return settings.shift()},
      disableObservability:async()=>{calls.push("patch");need(!opts.patchFailed,"MOCK_PATCH_FAILED")},
    };return {a,calls};
  };
  let f=repairFixture([observation(null),observation(disabled)]);
  yes(await repairObservability(f.a)==="UPDATED");yes(f.calls.join(",")==="identity,closed,read,identity,patch,read,strict,closed");
  f=repairFixture([observation(disabled),observation(disabled)]);yes(await repairObservability(f.a)==="ALREADY_DISABLED");yes(!f.calls.includes("patch"));
  for(const bad of [observation(undefined),observation({enabled:true}),observation(null,true),{...observation(null),tail_consumers:[{}]}]){
    f=repairFixture([bad]);await no(()=>repairObservability(f.a));yes(!f.calls.includes("patch"));
  }
  for(const opts of [{journal:{stage:"DEPLOYED_CLOSED"}},{target:{account:"c".repeat(32),subdomain:"fixture"}},{open:true}]){
    f=repairFixture([observation(null)],opts);await no(()=>repairObservability(f.a));yes(!f.calls.includes("patch"));
  }
  for(const bad of [null,{enabled:true},{enabled:false,traces:{enabled:true}}]){
    f=repairFixture([observation(null),observation(bad)]);await no(()=>repairObservability(f.a));yes(f.calls.filter(x=>x==="patch").length===1&&!f.calls.includes("strict"));
  }
  f=repairFixture([observation(null),observation(disabled)],{post:{...anchor,versionId:dep}});
  await no(()=>repairObservability(f.a));yes(f.calls.filter(x=>x==="patch").length===1);
  f=repairFixture([observation(null)],{patchFailed:true});
  await no(()=>repairObservability(f.a));yes(f.calls.at(-1)==="patch"&&f.calls.filter(x=>x==="patch").length===1);
  // Real journal serialization/CAS with fake HTTP only; no external calls.
  const j={schema:1,worker:NAME,archive:ARCHIVE,bundle:BUNDLE,account:"a".repeat(32),subdomain:"fixture",stage:"INIT",events:[{stage:"INIT",at:"2026-12-01T00:00:00Z",run:"1"}]};
  let stored=null,put=0;const fixture=async(u,o)=>{
    if(u===GH+"/repos/"+PRIVATE)return Response.json({private:true,full_name:PRIVATE,default_branch:"main"});
    if(u===GH+JP+"?ref=main")return stored?Response.json(stored):new Response("",{status:404});
    if(u===GH+JP&&o.method==="PUT"){put++;const x=JSON.parse(o.body),b=Buffer.from(x.content,"base64");need((x.sha??null)===(stored?.sha??null),"MOCK_CAS");const status=stored?200:201;stored={type:"file",encoding:"base64",sha:blobSha(b),content:x.content};return Response.json({content:{sha:stored.sha}},{status})}
    throw Error("UNEXPECTED_MOCK_URL")
  };
  const store=journalStore("mock-token",fixture);yes(await store.load()===null);const first=await store.save(null,j);yes(first.value.stage==="INIT"&&put===1);
  await no(()=>store.save(null,j));yes(put===1);
  const j2={...j,stage:"KV_PENDING",events:[...j.events,{stage:"KV_PENDING",at:"2026-12-01T00:00:01Z",run:"1"}]};
  yes((await store.save(first,j2)).value.stage==="KV_PENDING"&&put===2);
  stored={...stored,content:Buffer.from("tampered").toString("base64")};await no(()=>store.load());
  const pub=journalStore("mock-token",async()=>Response.json({private:false,full_name:PRIVATE,default_branch:"main"}));await no(()=>pub.load());
  return n
}
async function main(){
  const phase=process.argv[2];
  if(phase==="selftest"){const n=await selftest(),m=await adapterTests();console.log("ORCHESTRATION_MOCK_ASSERTIONS",n);console.log("ADAPTER_MOCK_ASSERTIONS",m);return}
  guard();
  if(phase==="policy"){await environmentGuard();return}
  if(phase==="archive"){const p=path.join(env.RUNNER_TEMP,"ai-gw-01-private.zip");await downloadArchive(p,token("AI_GW_PRIVATE_JOURNAL_TOKEN"));return}
  if(phase==="repair-observability"){
    const result=await repairObservability(makeAdapter());console.log("HOSTED_OBSERVABILITY_REPAIR_"+result);return;
  }
  const stage=await runPhase(makeAdapter(),phase);console.log("HOSTED_PHASE_STATE_"+stage);
}
main().catch(e=>{const s=typeof e?.message==="string"&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:"UNCLASSIFIED_FAILURE";console.error("BLOCKED:",s);process.exitCode=1});
