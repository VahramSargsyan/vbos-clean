'use strict';
// CI-only fixture driver. Does not run on owner computer. No secrets, no live DB.
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process'), assert=require('node:assert/strict'), crypto=require('node:crypto'), Module=require('node:module');
const impl=require('./mat01-windows.cjs');
const EXPECTED='2cdcb0ced8bcfbdf39ceba6d6a1dc72b61db9a79';
const URL='https://github.com/VahramSargsyan/vbos-clean.git';
const base=path.join(process.env.RUNNER_TEMP,'MAT01 Windows '+String.fromCharCode(0x0416)+' fixtures');
const pkg=path.join(__dirname,'START_MAT01_WINDOWS.cmd');
const sent='MAT01_SYNTHETIC_SECRET_CANARY_72f6c1d4';
let stage='START';
function run(file,args,cwd,env=impl.baseEnv(),input){return cp.spawnSync(file,args,{cwd,env,input,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024,windowsHide:true});}
function ok(r,label){if(r.status!==0||r.error){console.log('CI_STEP_FAILED',label,'exit='+r.status,JSON.stringify(impl.diagnostic({out:r.stdout,err:r.stderr,status:r.status,spawnCode:r.error?.code,signal:r.signal})));throw Error(label);}return r.stdout.trim();}
function git(cwd,args){return ok(run('git.exe',args,cwd,impl.gitEnv()),'GIT');}
function pass(x){console.log('MAT01_WINDOWS_CASE_PASS '+x);}
function old(name){const p=path.join(__dirname,name);const m=new Module(p,module);m.filename=p;m.paths=module.paths;m._compile(fs.readFileSync(p,'utf8')+'\nmodule.exports.locateCheckout=locateCheckout; module.exports.receipt=receipt;\n',p);return m.exports;}
function reset(){impl.receipt.results.length=0;}
function mustFail(app,code){reset();assert.throws(()=>impl.locateCheckout(app),e=>e.message===code);return impl.receipt.results;}
function newApp(n){const a=path.join(base,n);fs.mkdirSync(a);return a;}
function copy(a,name){const r=path.join(a,name);fs.cpSync(seed,r,{recursive:true,errorOnExist:true,force:false});return r;}
const initial=path.join(base,'seed-app');const seed=path.join(initial,'MAT01-stage2-aaaaaa');
try {
 stage='PLATFORM';assert.equal(process.platform,'win32');assert.equal(process.versions.node,'26.13.0');
 // Dedicated CI root only. Ensure native ACL checks can run, not mocked.
 fs.mkdirSync(base); const code="$ErrorActionPreference='Stop'; $p=$env:MAT01_CI_FIXTURE; $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User; $a=New-Object Security.AccessControl.DirectorySecurity; $a.SetOwner($sid); $a.SetAccessRuleProtection($true,$false); foreach($s in @($sid,(New-Object Security.Principal.SecurityIdentifier('S-1-5-18')),(New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')))){ $r=New-Object Security.AccessControl.FileSystemAccessRule($s,'FullControl','ContainerInherit,ObjectInherit','None','Allow');$a.AddAccessRule($r)}; Set-Acl -LiteralPath $p -AclObject $a";
 ok(run('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',code],base,{...impl.baseEnv(),MAT01_CI_FIXTURE:base}),'CI_ACL');
 assert.equal(impl.checkStorage(base).fixedNTFS,true);assert.equal(impl.checkStorage(base).aclRestricted,true);pass('NATIVE_NTFS_ACL');
 stage='EXACT_STAGE2_FETCH';fs.mkdirSync(initial);fs.mkdirSync(seed);const cwd=path.join(seed,'source'), template=path.join(seed,'empty-git-template');fs.mkdirSync(cwd);fs.mkdirSync(template);
 git(cwd,['init','--template='+template,'--quiet']);git(cwd,['config','core.autocrlf','false']);git(cwd,['config','core.hooksPath','NUL']);git(cwd,['config','credential.helper','']);
 git(cwd,['-c','http.sslVerify=true','-c','http.followRedirects=false','fetch','--quiet','--no-tags','--depth=1',URL,EXPECTED]);git(cwd,['checkout','--quiet','--detach',EXPECTED]);assert.equal(git(cwd,['rev-parse','HEAD']),EXPECTED);assert.equal(impl.validFetchHead(fs.readFileSync(path.join(cwd,'.git','FETCH_HEAD'),'utf8')),true);pass('STAGE2_EXACT_PUBLIC_FETCH_PROVENANCE');
 stage='OLD_LAYOUT';const original=run(process.execPath,['scripts/verify-source.mjs'],cwd);assert.notEqual(original.status,0);assert.match(original.stderr,/EXTERNAL_SOURCE_REF/);pass('REPRODUCED_SOURCE_LAYOUT_FAILED');
 stage='SINGLE';reset();const s=impl.locateCheckout(initial);assert.equal(s.name,'MAT01-stage2-aaaaaa');assert.equal(impl.receipt.results.at(-1).detail.eligibleCopies,1);pass('SINGLE_EXACT_CHECKOUT');
 stage='MULTIPLE';const multi=newApp('multi');copy(multi,'MAT01-stage2-zzzzzz');copy(multi,'MAT01-stage2-bbbbbb');const prior=old('previous-repair.cjs');assert.throws(()=>prior.locateCheckout(multi),e=>e.message==='EXACT_EXISTING_CHECKOUT_AMBIGUOUS');pass('REPRODUCED_AMBIGUOUS');reset();assert.equal(impl.locateCheckout(multi).name,'MAT01-stage2-bbbbbb');copy(multi,'MAT01-stage2-aaaaaa');reset();assert.equal(impl.locateCheckout(multi).name,'MAT01-stage2-bbbbbb');pass('MULTIPLE_AND_PIN');
 stage='NEGATIVES';const absent=newApp('absent');mustFail(absent,'EXACT_EXISTING_CHECKOUT_NOT_FOUND');pass('ABSENT');
 const broken=newApp('broken');fs.mkdirSync(path.join(broken,'MAT01-stage2-aaaaaa'));const prev=old('previous-resume.cjs');assert.throws(()=>prev.locateCheckout(broken),e=>e.message==='EXACT_EXISTING_CHECKOUT_NOT_FOUND');assert(prev.receipt.results.some(x=>x.detail?.code==='UNEXPECTED_LOCAL_FAILURE'));pass('REPRODUCED_GENERIC_MISSING_DIRECTORY');const br=mustFail(broken,'EXACT_EXISTING_CHECKOUT_NOT_FOUND');assert(br.some(x=>x.detail?.stage==='DIRECTORY'&&x.detail?.nativeCode==='ENOENT'));pass('BROKEN_DIRECTORY_CLASSIFIED');
 const bad=newApp('bad-guard');let r=copy(bad,'MAT01-stage2-aaaaaa');fs.appendFileSync(path.join(r,'source','material-catalog-private-guard.mjs'),'\n// synthetic corruption\n');assert(mustFail(bad,'EXACT_EXISTING_CHECKOUT_NOT_FOUND').some(x=>x.detail?.stage==='GUARD'));pass('CHANGED_GUARD');
 const dirty=newApp('dirty');r=copy(dirty,'MAT01-stage2-aaaaaa');fs.writeFileSync(path.join(r,'source','synthetic-untracked'),'fixture');assert(mustFail(dirty,'EXACT_EXISTING_CHECKOUT_NOT_FOUND').some(x=>x.detail?.stage==='WORKTREE'));pass('DIRTY');
 const wrong=newApp('wrong-head');r=copy(wrong,'MAT01-stage2-aaaaaa');const w=path.join(r,'source');git(w,['-c','user.name=MAT01 synthetic','-c','user.email=synthetic@example.invalid','commit','--allow-empty','-m','synthetic wrong HEAD']);assert(mustFail(wrong,'EXACT_EXISTING_CHECKOUT_NOT_FOUND').some(x=>x.detail?.stage==='HEAD_TREE'));pass('WRONG_HEAD');
 const provenance=newApp('wrong-provenance');r=copy(provenance,'MAT01-stage2-aaaaaa');fs.writeFileSync(path.join(r,'source','.git','FETCH_HEAD'),EXPECTED+"\t\t'"+EXPECTED+"' of https://example.invalid/other.git\n");assert(mustFail(provenance,'EXACT_EXISTING_CHECKOUT_NOT_FOUND').some(x=>x.detail?.stage==='FETCH_HEAD'));pass('WRONG_PROVENANCE');
 const hidden=newApp('hidden-index');r=copy(hidden,'MAT01-stage2-aaaaaa');git(path.join(r,'source'),['update-index','--assume-unchanged','README.md']);assert(mustFail(hidden,'EXACT_EXISTING_CHECKOUT_NOT_FOUND').some(x=>x.detail?.stage==='INDEX'));pass('HIDDEN_INDEX');
 fs.writeFileSync(path.join(multi,'MAT01-stage2-bbbbbb','source','synthetic-untracked'),'fixture');mustFail(multi,'CHECKOUT_PIN_MISMATCH');pass('INVALID_PIN_NO_FALLBACK');
 // Actual CMD wrapper, its actual distributed source and receipt, no test-only switches.
 // Parent is synthetic fixture directory; only public code or synthetic records can be used.
 stage='WRAPPER_NEGATIVE';const launch=(app,n)=>{const d=path.join(base,n);fs.mkdirSync(d);fs.copyFileSync(pkg,path.join(d,'START_MAT01_WINDOWS.cmd'));fs.copyFileSync(path.join(__dirname,'mat01-windows.cjs'),path.join(d,'mat01-windows.cjs'));const env={...impl.baseEnv(),LOCALAPPDATA:app};env.MAT01_SYNTHETIC_CANARY=sent;const z=run('cmd.exe',['/d','/c','START_MAT01_WINDOWS.cmd'],d,env,'\r\n');assert.equal(z.status,2);assert(!String(z.stdout).includes(sent)&&!String(z.stderr).includes(sent));const j=fs.readFileSync(path.join(d,'MAT01_WINDOWS_RECEIPT.json'),'utf8');assert(!j.includes(sent));assert(!j.includes(base.replaceAll('\\','\\\\')));const x=JSON.parse(j);assert.equal(x.migration,'NOT_AUTHORIZED');assert.equal(x.privateBackup,'NOT_RUN');assert.equal(x.privateRestore,'NOT_RUN');return x;};
 const nr=launch(absent,'wrapper negative');assert(nr.results.some(x=>x.detail?.code==='EXACT_EXISTING_CHECKOUT_NOT_FOUND'));pass('CMD_NEGATIVE');
 stage='WRAPPER_POSITIVE';const rr=launch(initial,'wrapper positive');for(const x of rr.results){console.log('MAT01_WINDOWS_RECEIPT_ITEM '+JSON.stringify(x));}
 const get=n=>rr.results.find(x=>x.check===n);assert.equal(get('Existing checkout selection')?.status,'PASS');assert.equal(get('Existing Node compatibility')?.status,'PASS_SCOPED');assert.equal(get('Existing npm command')?.status,'PASS');assert.equal(get('Local PG17 synthetic backup/restore')?.status,'PASS_SCOPED');assert.equal(get('Synthetic cluster shutdown')?.status,'PASS');assert.equal(get('Real private backup')?.status,'BLOCKED');assert.equal(get('Real importer')?.status,'BLOCKED');assert.equal(get('Existing local authorization')?.status,'NOT_VERIFIED');assert.equal(get('Existing local authorization')?.detail?.explicitMat01ProviderBinding,false);assert.equal(get('Existing local authorization')?.detail?.explicitMat01DatabaseBinding,false);pass('CMD_POSITIVE_NODE26_PG17_RESTORE_NO_PRIVATE_AUTH');
 // Probe sanitize with injected dummy content: no raw diagnostic lines exported.
 assert(!JSON.stringify(impl.diagnostic({out:sent+' permission denied',err:'postgresql://'+sent,status:1})).includes(sent));pass('SANITIZED_CANARY');
 console.log('MAT01_WINDOWS_QUALIFICATION_PASS exact='+EXPECTED+' node='+process.versions.node);
} catch(e){console.log('MAT01_WINDOWS_MATRIX_BLOCKED stage='+stage+' category='+(['AssertionError','Error','TypeError'].includes(e?.name)?e.name:'OTHER'));process.exitCode=1;}
