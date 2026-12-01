// AI-GW-01 HOSTED PILOT: candidate-only deterministic helpers. No network, credentials or cloud mutations.
// Private runner must persist each journal transition with CAS before the related mutation.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const NAME="ai-gw-01-synthetic-20261201";
const EXPECTED={
  "name": "ai-gw-01-synthetic-isolated",
  "main": "src/index.mjs",
  "compatibility_date": "2026-11-25",
  "compatibility_flags": [
    "nodejs_compat",
    "global_fetch_strictly_public"
  ],
  "workers_dev": true,
  "preview_urls": false,
  "observability": {
    "enabled": false
  },
  "vars": {
    "MCP_RESOURCE": "https://replace-before-deploy.invalid/mcp"
  },
  "kv_namespaces": [
    {
      "binding": "OAUTH_KV",
      "id": "REPLACE_WITH_NEW_ISOLATED_KV_ID"
    }
  ],
  "durable_objects": {
    "bindings": [
      {
        "name": "ACCESS_GATE",
        "class_name": "AccessGate"
      }
    ]
  },
  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": [
        "AccessGate"
      ]
    }
  ],
  "dev": {
    "port": 8788
  }
};
const LOCK="6159b8fcc3a1c3fd29182ef4b7bc1007fcd00ce1470a3213b943f5291e2fba36";
const BUNDLE="7be4c8e08e1e683b0ecafb30d68fe2c5e95c870eb4268c49b0b089889d4737fb";
function canonical(x){if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==="object")return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));return x}
function configForTarget(config,account,subdomain,kv){
  if(JSON.stringify(canonical(config))!==JSON.stringify(canonical(EXPECTED)))throw Error("SOURCE_CONFIG_MISMATCH");
  if(!/^[a-f0-9]{32}$/.test(account)||! /^[a-f0-9]{32}$/.test(kv)||account===kv)throw Error("INVALID_TARGET_IDS");
  if(typeof subdomain!=="string"||! /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain))throw Error("INVALID_SUBDOMAIN");
  const c=JSON.parse(JSON.stringify(config)); c.name=NAME;c.account_id=account;c.main="dist/index.js";c.vars.MCP_RESOURCE="https://"+NAME+"."+subdomain+".workers.dev/mcp";c.kv_namespaces[0].id=kv;return c
}
function transition(previous,stage,patch={}){
  const allowed={INIT:"KV_PENDING",KV_PENDING:"KV_CREATED",KV_CREATED:"WORKER_PENDING",WORKER_PENDING:"WORKER_CREATED",WORKER_CREATED:"READBACK_VERIFIED"};
  if(!previous||allowed[previous.stage]!==stage)throw Error("STOP_RECONCILE_JOURNAL");
  if(Object.keys(patch).some(k=>!["kv_id","deployment_id","version_id"].includes(k)))throw Error("UNEXPECTED_JOURNAL_FIELD");
  const permitted=stage==="KV_CREATED"?["kv_id"]:stage==="WORKER_CREATED"?["deployment_id","version_id"]:[];
  if(Object.keys(patch).length!==permitted.length||permitted.some(k=>typeof patch[k]!=="string"||! /^[a-f0-9-]{32,36}$/.test(patch[k])))throw Error("INVALID_JOURNAL_IDS");
  if(Object.keys(patch).some(k=>Object.hasOwn(previous,k)))throw Error("IMMUTABLE_JOURNAL_FIELD");
  return {...previous,...patch,stage}
}
function verifyBytes(root){for(const [file,expected] of [["package-lock.json",LOCK],["dist/index.js",BUNDLE]]){if(createHash("sha256").update(readFileSync(join(root,file))).digest("hex")!==expected)throw Error("SOURCE_DIGEST_MISMATCH")}}
function prepare(root,account,subdomain,kv){verifyBytes(root);const config=configForTarget(JSON.parse(readFileSync(join(root,"wrangler.jsonc"),"utf8")),account,subdomain,kv);const dest=join(root,"wrangler.hosted.json");writeFileSync(dest,JSON.stringify(config,null,2)+"\n",{flag:"wx",mode:0o600});verifyBytes(root);return dest}
export {configForTarget,transition,verifyBytes,prepare};
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{if(process.argv.length!==3)throw Error("EXPECTED_PRIVATE_SOURCE_DIRECTORY");prepare(process.argv[2],process.env.AI_GW_TARGET_ACCOUNT,process.env.AI_GW_TARGET_SUBDOMAIN,process.env.AI_GW_TARGET_KV);console.log("HOST_CONFIG_PREPARED_NO_CLOUD_WRITE")}catch{console.error("BLOCKED: hosted config preparation");process.exitCode=1}}
