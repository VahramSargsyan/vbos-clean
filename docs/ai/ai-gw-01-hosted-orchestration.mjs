// AI-GW-01: bounded orchestration; no implicit retries, no credentials in journal.
export const NAME="ai-gw-01-synthetic-20261201", ARCHIVE="32f1c5fa8509bce565d2d10c0d2a1dc2b1720f56d590740bc600e98bd959a0b8", BUNDLE="7be4c8e08e1e683b0ecafb30d68fe2c5e95c870eb4268c49b0b089889d4737fb";
function need(ok,label){if(!ok)throw new Error(label)}
const hex32=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x), uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x), dns=x=>typeof x==="string"&&/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x);
function origin(j){return "https://"+NAME+"."+j.subdomain+".workers.dev"}
function valid(j){
  need(j&&j.schema===1&&j.worker===NAME&&j.archive===ARCHIVE&&j.bundle===BUNDLE&&hex32(j.account)&&dns(j.subdomain)&&Array.isArray(j.events)&&j.events.length>=1&&j.events.length<=100,"JOURNAL_INVALID");
  const allowed={INIT:["KV_PENDING","CLEANED"],KV_PENDING:["KV_CREATED"],KV_CREATED:["WORKER_PENDING","DELETE_KV_PENDING"],WORKER_PENDING:["DEPLOYED_CLOSED","DELETE_KV_PENDING"],DEPLOYED_CLOSED:["ARM_PENDING","REVOKE_PENDING"],ARM_PENDING:["ARMED","REVOKE_PENDING"],ARMED:["REVOKE_PENDING"],REVOKE_PENDING:["REVOKED"],REVOKED:["DELETE_WORKER_PENDING"],DELETE_WORKER_PENDING:["WORKER_DELETED"],WORKER_DELETED:["DELETE_KV_PENDING"],DELETE_KV_PENDING:["CLEANED"],CLEANED:[]};
  const keys=["schema","worker","archive","bundle","account","subdomain","stage","events","kvId","doId","deploymentId","versionId"];
  need(Object.keys(j).every(k=>keys.includes(k)),"JOURNAL_UNEXPECTED_FIELD");
  need(j.events[0].stage==="INIT"&&j.stage===j.events.at(-1).stage,"JOURNAL_HISTORY");
  for(let i=0;i<j.events.length;i++){const e=j.events[i];need(Object.keys(e).sort().join(",")==="at,run,stage"&&typeof e.at==="string"&&Number.isFinite(Date.parse(e.at))&&typeof e.run==="string"&&/^[0-9]{1,24}$/.test(e.run),"JOURNAL_EVENT");if(i)need(allowed[j.events[i-1].stage]?.includes(e.stage),"JOURNAL_TRANSITION")}
  const kv=j.events.some(e=>e.stage==="KV_CREATED"),w=j.events.some(e=>e.stage==="DEPLOYED_CLOSED");
  need(kv?hex32(j.kvId):!Object.hasOwn(j,"kvId"),"JOURNAL_KV");
  need(w?hex32(j.doId)&&uuid(j.deploymentId)&&uuid(j.versionId):["doId","deploymentId","versionId"].every(k=>!Object.hasOwn(j,k)),"JOURNAL_WORKER");
  return j
}
function next(j,stage,stamp,patch={}){valid(j);need(Object.keys(patch).every(k=>!Object.hasOwn(j,k)&&["kvId","doId","deploymentId","versionId"].includes(k)),"JOURNAL_PATCH");return valid({...j,...patch,stage,events:[...j.events,{stage,...stamp}]})}
function sameTarget(j,t){need(j.account===t.account&&j.subdomain===t.subdomain,"ACCOUNT_CHANGED")}
function onlyPilot(i,j){
  need(i.workers.every(w=>w.id===NAME)&&i.kv.every(k=>k.title===NAME+"-oauth"&&k.id===j.kvId)&&i.dos.every(d=>d.script===NAME&&d.class==="AccessGate"&&d.id===j.doId&&d.use_sqlite===true),"UNEXPECTED_RESOURCE");
  need(i.workers.length<=1&&i.kv.length<=1&&i.dos.length<=1,"DUPLICATE_RESOURCE");
}
function absentWorker(i){need(i.workers.length===0&&i.dos.length===0,"WORKER_OR_DO_PRESENT")}
function bindingProof(j,p){
  need(p&&uuid(p.deploymentId)&&uuid(p.versionId)&&hex32(p.doId),"DEPLOYMENT_IDENTITY");
  if(j.versionId)need(p.versionId===j.versionId&&p.deploymentId===j.deploymentId&&p.doId===j.doId,"DEPLOYMENT_DRIFT");
}
async function runPhase(a,phase){
  need(["deploy","arm","revoke","rollback","reconcile","audit"].includes(phase),"UNKNOWN_PHASE");
  const t=await a.target(); let slot=await a.load();let j=slot?.value;
  if(j){valid(j);sameTarget(j,t)}
  const mark=async (s,patch={})=>{const v=next(j,s,a.stamp(),patch);slot=await a.save(slot,v);need(JSON.stringify(slot.value)===JSON.stringify(v),"JOURNAL_READBACK");j=slot.value};
  async function verify(){const p=await a.prove(j);bindingProof(j,p);return p}
  async function revoke(){
    need(["DEPLOYED_CLOSED","ARM_PENDING","ARMED","REVOKE_PENDING","REVOKED"].includes(j.stage),"REVOKE_STATE");
    await verify();if(j.stage==="REVOKED"){await a.revokedProbe(j);return}
    if(j.stage!=="REVOKE_PENDING")await mark("REVOKE_PENDING");
    // Revoke is the sole deliberately repeatable mutation: the immutable controller is one-way.
    await a.control(j,"revoke",200,"revoked");
    await a.revokedProbe(j);await mark("REVOKED");
  }
  if(phase==="deploy"){
    // A new dispatch may resume only checkpoints with no ambiguous in-flight mutation.
    need(!j||["INIT","KV_CREATED"].includes(j.stage),"JOURNAL_ALREADY_EXISTS_NO_REDEPLOY");
    await a.free();await a.credentials();const i=await a.inventory();
    if(!j||j.stage==="INIT"){
      need(i.workers.length===0&&i.kv.length===0&&i.dos.length===0&&i.domains.length===0,"ACCOUNT_NOT_EMPTY");
      await a.dryRun(t,"0".repeat(32));
      if(!j){
        const v=valid({schema:1,worker:NAME,archive:ARCHIVE,bundle:BUNDLE,...t,stage:"INIT",events:[{stage:"INIT",...a.stamp()}]});
        slot=await a.save(null,v);need(JSON.stringify(slot.value)===JSON.stringify(v),"JOURNAL_READBACK");j=slot.value;
      }
      await mark("KV_PENDING");const id=await a.createKV();need(hex32(id),"KV_ID");await mark("KV_CREATED",{kvId:id});
    }
    const afterKV=await a.inventory();onlyPilot(afterKV,j);absentWorker(afterKV);need(afterKV.kv.length===1&&afterKV.domains.length===0,"KV_READBACK");
    await a.dryRun(t,j.kvId);await mark("WORKER_PENDING");await a.upload(j);
    const p=await verify();await a.closedProbe(j);
    await mark("DEPLOYED_CLOSED",{deploymentId:p.deploymentId,versionId:p.versionId,doId:p.doId});
    return j.stage
  }
  need(j,"NO_JOURNAL");
  if(phase==="audit"){await a.audit(j);return j.stage}
  if(phase==="arm"){
    need(j.stage==="DEPLOYED_CLOSED","ARM_ONCE_ONLY");await a.free();await verify();await a.closedProbe(j);await mark("ARM_PENDING");
    try{await a.control(j,"arm",200,"armed");await a.armedProbe(j);await mark("ARMED");return j.stage}catch{
      // An uncertain arm may already have opened access. Verify identity, then revoke independently of journal availability.
      try{await verify();await a.control(j,"revoke",200,"revoked");await a.revokedProbe(j)}catch{throw Error("ARM_FAILURE_REVOKE_UNVERIFIED")}
      try{await mark("REVOKE_PENDING");await mark("REVOKED")}catch{throw Error("ARM_FAILURE_REVOKED_JOURNAL_UNCERTAIN")}
      throw Error("ARM_FAILURE_REVOKED")
    }
  }
  if(phase==="revoke"){await revoke();return j.stage}
  if(phase==="reconcile"){
    // No blind retry, adoption by name or automatic deletion of an unjournaled KV.
    const i=await a.inventory();
    if(j.stage==="WORKER_PENDING"&&i.workers.length===1){
      const p=await verify();await a.closedProbe(j);await mark("DEPLOYED_CLOSED",{deploymentId:p.deploymentId,versionId:p.versionId,doId:p.doId})
    }else if(j.stage==="DELETE_WORKER_PENDING"){
      absentWorker(i);need(i.domains.length===0,"DOMAIN_PRESENT");await mark("WORKER_DELETED")
    }else if(j.stage==="DELETE_KV_PENDING"){
      absentWorker(i);need(i.kv.length===0&&i.domains.length===0,"KV_PRESENT");await mark("CLEANED")
    }else{await a.audit(j);need(!j.stage.endsWith("_PENDING"),"RECONCILIATION_REQUIRED")}
    return j.stage
  }
  // Rollback of known resources only. Unknown pending create/delete stays blocked until reconciliation.
  if(j.stage==="INIT"){const i=await a.inventory();absentWorker(i);need(i.kv.length===0&&i.domains.length===0,"ACCOUNT_NOT_EMPTY");await mark("CLEANED");return j.stage}
  if(["DEPLOYED_CLOSED","ARM_PENDING","ARMED","REVOKE_PENDING","REVOKED"].includes(j.stage)){
    await revoke();await verify();const i=await a.inventory();onlyPilot(i,j);need(i.domains.length===0,"DOMAIN_PRESENT");await mark("DELETE_WORKER_PENDING");
    await a.deleteWorker();const after=await a.inventory();absentWorker(after);need(after.domains.length===0,"DOMAIN_PRESENT");await mark("WORKER_DELETED")
  }
  need(["KV_CREATED","WORKER_DELETED"].includes(j.stage),"ROLLBACK_RECONCILE_REQUIRED");
  const i=await a.inventory();absentWorker(i);onlyPilot(i,j);need(i.domains.length===0&&i.kv.length===1&&i.kv[0].id===j.kvId,"KV_DELETE_IDENTITY");
  await mark("DELETE_KV_PENDING");await a.deleteKV(j.kvId);const final=await a.inventory();absentWorker(final);need(final.kv.length===0&&final.domains.length===0,"CLEANUP_NOT_PROVEN");await mark("CLEANED");return j.stage
}
async function selftest(){
 const id="b".repeat(32),did="c".repeat(32),dep="12345678-1234-1234-1234-123456789abc",ver="22345678-1234-1234-1234-123456789abc";let n=0;
 const ok=(v)=>{need(v,"TEST_FAILURE");n++};const rejects=async(fn)=>{let b=false;try{await fn()}catch{b=true}ok(b)};
 function mock(fail=""){
  let slot=null,kv=[],workers=[],dos=[],gate="closed",calls=[],seq=0,once=true;
  const t={account:"a".repeat(32),subdomain:"fixture"};
  const a={calls,slot:()=>slot,target:async()=>t,stamp:()=>({at:"2026-12-01T00:00:00Z",run:"1"}),load:async()=>slot,
   save:async(s,v)=>{need(s===slot,"CAS");if(fail==="arm-journal"&&v.stage==="ARMED")throw Error("CAS");if(fail==="journal"&&v.stage==="KV_PENDING")throw Error("CAS");if(fail==="init-once"&&v.stage==="KV_PENDING"&&once){once=false;throw Error("CAS")}slot={value:JSON.parse(JSON.stringify(v)),sha:String(++seq)};return slot},
   free:async()=>{if(fail==="paid")throw Error("PAID")},credentials:async()=>{},inventory:async()=>({kv:[...kv],workers:[...workers],dos:[...dos],domains:[]}),
   dryRun:async(t,k)=>{if(fail==="kv-created-once"&&k===id&&once){once=false;throw Error("DRY_RUN")}},createKV:async()=>{calls.push("create");kv=[{id,title:NAME+"-oauth"}];if(fail==="kv")throw Error("timeout");return id},
   upload:async()=>{calls.push("upload");workers=[{id:NAME}];dos=[{id:did,script:NAME,class:"AccessGate",use_sqlite:true}];if(fail==="upload")throw Error("timeout")},
   prove:async()=>{need(workers.length===1&&kv.length===1&&dos.length===1,"NO_RESOURCE");return {deploymentId:dep,versionId:fail==="drift"?"32345678-1234-1234-1234-123456789abc":ver,doId:did}},
   closedProbe:async()=>need(gate==="closed","NOT_CLOSED"),armedProbe:async()=>need(gate==="armed"&&fail!=="arm-probe","NOT_ARMED"),revokedProbe:async()=>need(gate==="revoked","NOT_REVOKED"),
   control:async(j,s)=>{calls.push(s);gate=s==="revoke"?"revoked":"armed";if(fail==="arm"&&s==="arm")throw Error("timeout")},
   deleteWorker:async()=>{calls.push("deleteWorker");workers=[];dos=[];if(fail==="delete")throw Error("timeout")},
   deleteKV:async(x)=>{need(x===id,"WRONG_KV");calls.push("deleteKV");kv=[];if(fail==="deleteKV")throw Error("timeout")},audit:async()=>{}};
  return a
 }
 let a=mock();ok(await runPhase(a,"deploy")==="DEPLOYED_CLOSED");await rejects(()=>runPhase(a,"deploy"));ok(a.calls.filter(x=>x==="create").length===1);
 ok(await runPhase(a,"arm")==="ARMED");await rejects(()=>runPhase(a,"arm"));ok(await runPhase(a,"revoke")==="REVOKED");await rejects(()=>runPhase(a,"arm"));ok(await runPhase(a,"rollback")==="CLEANED");ok(a.calls.join(",")==="create,upload,arm,revoke,deleteWorker,deleteKV");await rejects(()=>runPhase(a,"deploy"));
 a=mock("paid");await rejects(()=>runPhase(a,"deploy"));ok(a.calls.length===0&&a.slot()===null);
 a=mock("journal");await rejects(()=>runPhase(a,"deploy"));ok(a.calls.length===0);
 a=mock("init-once");await rejects(()=>runPhase(a,"deploy"));ok(a.slot().value.stage==="INIT");ok(await runPhase(a,"deploy")==="DEPLOYED_CLOSED");ok(a.calls.filter(x=>x==="create").length===1);
 a=mock("kv-created-once");await rejects(()=>runPhase(a,"deploy"));ok(a.slot().value.stage==="KV_CREATED");ok(await runPhase(a,"deploy")==="DEPLOYED_CLOSED");ok(a.calls.filter(x=>x==="create").length===1);
 a=mock("kv");await rejects(()=>runPhase(a,"deploy"));ok(a.slot().value.stage==="KV_PENDING");await rejects(()=>runPhase(a,"deploy"));await rejects(()=>runPhase(a,"rollback"));ok(a.calls.join(",")==="create");
 a=mock("upload");await rejects(()=>runPhase(a,"deploy"));ok(a.slot().value.stage==="WORKER_PENDING");ok(await runPhase(a,"reconcile")==="DEPLOYED_CLOSED");ok(a.calls.filter(x=>x==="upload").length===1);
 for(const fail of ["arm","arm-probe","arm-journal"]){a=mock(fail);await runPhase(a,"deploy");await rejects(()=>runPhase(a,"arm"));ok(a.slot().value.stage==="REVOKED");ok(a.calls.slice(-2).join(",")==="arm,revoke");ok(await runPhase(a,"revoke")==="REVOKED");}
 a=mock("delete");await runPhase(a,"deploy");await rejects(()=>runPhase(a,"rollback"));ok(a.slot().value.stage==="DELETE_WORKER_PENDING");ok(await runPhase(a,"reconcile")==="WORKER_DELETED");ok(await runPhase(a,"rollback")==="CLEANED");ok(a.calls.filter(x=>x==="deleteWorker").length===1);
 a=mock("deleteKV");await runPhase(a,"deploy");await rejects(()=>runPhase(a,"rollback"));ok(a.slot().value.stage==="DELETE_KV_PENDING");ok(await runPhase(a,"reconcile")==="CLEANED");ok(a.calls.filter(x=>x==="deleteKV").length===1);
 return n
}
export {need,hex32,uuid,dns,origin,valid,runPhase,selftest};
