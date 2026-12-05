'use strict';
// MAT-01 Stage 2 targeted repair: reuse existing checkout; synthetic only.
// No private data export, no remote database connection, no credential discovery.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const {spawnSync} = require('node:child_process');
const EXPECTED = '2cdcb0ced8bcfbdf39ceba6d6a1dc72b61db9a79';
const TREE = 'cb83150b9adf5215d0fe222d02a4687e3fd925ad';
const GUARD = '8c948edba3e624a1f279b12dffeaa64b74bbb4c5';
const SOURCE_URL = 'https://github.com/VahramSargsyan/vbos-clean.git';
const VERIFY_BLOB = '10b18688acc43b07f0037c1e8026ccb3834f4f55';
const TESTS = ['tests/material-catalog-contract.test.mjs','tests/material-catalog-view.test.mjs','tests/material-catalog-owner-view.test.mjs'];
const receipt = {mode:'MAT01_WINDOWS_QUALIFICATION_ONLY',expectedHead:EXPECTED,platform:process.platform,results:[],overall:'BLOCKED_PENDING_PRIVATE_QUALIFICATION',migration:'NOT_AUTHORIZED',privateBackup:'NOT_RUN',privateRestore:'NOT_RUN',neonRollback:'NOT_VERIFIED'};
const record=(check,status,detail)=>receipt.results.push({check,status,detail});
const fail=code=>{throw new Error(code)};
function run(file,args,{cwd,env=baseEnv(),timeout=60000}={}) {
  // Never print subprocess arguments, stdout/stderr, exception strings or paths.
  const r=spawnSync(file,args,{cwd,env,timeout,windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
  return {ok:r.status===0&&!r.error,out:r.stdout||'',err:r.stderr||'',status:r.status,signal:r.signal,spawnCode:r.error?.code};
}
// Only finite reviewed categories and numeric counts are shared. Raw output stays in memory.
function diagnostic(r){
 const text=String(r.out||'')+'\n'+String(r.err||'');
 const categories=[];
 const patterns=[['EXTERNAL_SOURCE_REF',/EXTERNAL_SOURCE_REF /g],['MISSING_IMPORT',/MISSING_IMPORT /g],['MISSING_REQUIRED',/MISSING_REQUIRED /g],['MISSING_SOURCE_FILE_REF',/MISSING_SOURCE_FILE_REF /g],['START_COMMAND_MISMATCH',/START_COMMAND_MISMATCH/g],['POSTGRES_DRIVER_MISSING',/POSTGRES_DRIVER_MISSING/g],['NODE_20_REQUIRED',/NODE_20_REQUIRED/g],['NODE_MODULE_ERROR',/ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|ERR_REQUIRE_ESM/g],['NODE_SYNTAX_ERROR',/SyntaxError|ERR_UNKNOWN_FILE_EXTENSION/g],['ACCESS_DENIED',/permission denied|access is denied|access denied|EACCES|EPERM|0x80070005|отказано в доступе|отказ в доступе/gi],['PG_AUTH_METHOD_UNSUPPORTED',/invalid authentication method|unrecognized authentication method|authentication method .* not supported/gi],['PG_AUTH_FAILED',/SSPI authentication failed|authentication failed|no pg_hba\.conf entry|could not acquire credentials/gi],['PG_DATA_DIR_NOT_EMPTY',/directory .* exists but is not empty|directory .* is not empty/gi],['PG_LOCALE_ENCODING',/invalid locale|invalid encoding|locale .* not supported|encoding .* does not match|could not set locale/gi],['PG_SERVER_BINARY',/program .*postgres.* was not found|program .*postgres.* same version|postgres\.exe.*not found|could not find.*postgres/gi],['PG_BOOTSTRAP_FAILED',/child process exited|bootstrap script|could not execute command|could not run.*postgres/gi],['PG_ADMIN_CONTEXT',/cannot be run as root|administrative permissions|administrator privileges|restricted token|could not create restricted token/gi],['PG_PORT_CONFLICT',/address already in use|could not bind|could not create any TCP\/IP sockets/gi],['PG_DISK_SPACE',/no space left|disk full|not enough space/gi],['PG_FILE_SYSTEM',/could not create directory|could not open file|could not write|could not change permissions|could not remove|could not access directory|could not stat|No such file or directory|Invalid argument/gi],['PG_BAD_OPTION',/unrecognized option|invalid option|unknown option|too many command-line arguments/gi],['PG_RESTRICTED_TOKEN',/restricted token|restricted process|could not re-execute|could not create process|could not start process|failed to create.*process/gi],['PG_PATH_ENCODING',/invalid byte sequence|character.*encoding|could not convert|non-ASCII|Unicode|invalid multibyte/gi],['PG_SHARE_FILES',/does not exist|not a valid data directory|corrupted installation|share_path|postgres\.bki/gi],['PG_INITDB_AUTH',/authentication method|password.*specified|must specify.*password/gi],['PG_INITDB_BOOTSTRAP',/running bootstrap script|performing post-bootstrap initialization|child process.*exit|could not execute/gi],['PG_INITDB_LOCALE',/locale|encoding|code page/gi],['PG_SYSTEM_ERROR',/system error|error code|win32 error|fatal error|failed to|cannot /gi],['PG_PATH_NOT_FOUND',/No such file or directory|The system cannot find the path specified|cannot find the file specified/gi],['PG_INVALID_PATH',/Invalid argument|filename, directory name, or volume label syntax|invalid name/gi],['PG_INITDB_CREATE_DIR',/could not create directory/gi],['PG_INITDB_CHANGE_DIR',/could not change directory|could not access directory/gi],['PG_INITDB_OPEN_FILE',/could not open file/gi]];
 for(const [code,re] of patterns){const n=(text.match(re)||[]).length;if(n)categories.push({code,count:Math.min(n,10000)});}
 const spawn=['ENOENT','EACCES','EPERM','ETIMEDOUT','ENOBUFS','EINVAL'].includes(r.spawnCode)?r.spawnCode:r.spawnCode?'OTHER':null;
 return {exitCode:Number.isInteger(r.status)?r.status:null,spawnCode:spawn,signal:['SIGTERM','SIGKILL','SIGINT','SIGABRT','SIGSEGV'].includes(r.signal)?r.signal:r.signal?'OTHER':null,categories:categories.length?categories:[{code:'UNKNOWN',count:1}]};
}
function must(file,args,opts,code){const r=run(file,args,opts);if(!r.ok){const e=new Error(code);e.diagnostic=diagnostic(r);throw e;}return r.out.trim();}
function reportError(e){return {code:safeCode(e),...(e?.diagnostic?{diagnostic:e.diagnostic}:{}),nativeCode:['ENOENT','EACCES','EPERM','EINVAL','ENOTDIR','ELOOP','EBUSY','ENOSPC','ERR_INVALID_ARG_TYPE'].includes(e?.code)?e.code:e?.code?'OTHER':null};}
function blob(bytes){return crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');}
function version(s){const m=s.match(/\b(\d+)\.(\d+)(?:\.(\d+))?/);return m?m[0]:null;}
function tapPass(s,n){return new RegExp('^# tests '+n+'\\s*$','m').test(s)&&new RegExp('^# pass '+n+'\\s*$','m').test(s)&&/^# fail 0\s*$/m.test(s)&&/^# skipped 0\s*$/m.test(s)&&/^# cancelled 0\s*$/m.test(s);}
function baseEnv(){const allowed=/^(path|systemroot|windir|systemdrive|comspec|pathext|temp|tmp|userprofile|localappdata|appdata|homedrive|homepath|username|userdomain|computername|programfiles|programfiles\(x86\)|programdata|processor_architecture|number_of_processors|os)$/i;return Object.fromEntries(Object.keys(process.env).filter(k=>allowed.test(k)).map(k=>[k,process.env[k]]));}
function gitEnv(){return {...baseEnv(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL',GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never'};}
function pgEnv(){return baseEnv();}
function cleanNodeEnv(){return baseEnv();}
const ERROR_CODES=new Set(['POWERSHELL7_UNAVAILABLE','POWERSHELL7_UNVERIFIED','PG_DATA_PATH_UNSUPPORTED','PG_DATA_DIR_EXISTS','PG_STOP_UNCONFIRMED','NPM_CLI_UNAVAILABLE','NPM_VERSION_FAILED','CHECKOUT_PIN_INVALID','CHECKOUT_PIN_UNAVAILABLE','CHECKOUT_PIN_MISMATCH','CHECKOUT_ORIGIN_UNVERIFIED','CHECKOUT_DIRECTORY_UNVERIFIED','CHECKOUT_INDEX_UNVERIFIED','COMMAND_UNAVAILABLE', 'EXACT_EXISTING_CHECKOUT_AMBIGUOUS', 'EXACT_EXISTING_CHECKOUT_NOT_FOUND', 'HEAD_FAILED', 'LOCAL_DIRECTORY_ACCESS_BOUNDARY_NOT_VERIFIED', 'LOCAL_FIXED_PATH_REQUIRED', 'LOCAL_PORT_UNAVAILABLE', 'MISSING_REQUIRED', 'NODE_20_REQUIRED', 'NODE_SYNTAX_FAILED', 'NODE_TARGETED_TEST_FAILED', 'NODE_TEST_COUNT_MISMATCH', 'PG17_REQUIRED', 'PG_AUTH_FAILED', 'PG_BOOTSTRAP_FAILED', 'PG_DATA_DIR_NOT_EMPTY', 'PG_TOOL_UNAVAILABLE', 'POST_TEST_STATUS_FAILED', 'QUERY_FAILED', 'REPAIR_ALREADY_ATTEMPTED', 'SOURCE_CHANGED_DURING_TEST', 'SOURCE_LAYOUT_PORTABLE_FAILED', 'SOURCE_LAYOUT_RECEIPT_MISSING', 'STAGE2_WORKSPACE_AMBIGUOUS', 'START_COMMAND_MISMATCH', 'STATUS_FAILED', 'SYNTHETIC_BASELINE_INVALID', 'SYNTHETIC_DIRECTORY_ACCESS_BOUNDARY_NOT_VERIFIED', 'SYNTHETIC_DUMP_EMPTY', 'SYNTHETIC_DUMP_FAILED', 'SYNTHETIC_INITDB_FAILED', 'SYNTHETIC_RESTORE_FAILED', 'SYNTHETIC_RESTORE_OR_SHUTDOWN_UNCONFIRMED', 'SYNTHETIC_RESTORE_PARITY_FAILED', 'SYNTHETIC_SQL_FAILED', 'SYNTHETIC_START_FAILED', 'SYNTHETIC_TARGET_MISMATCH', 'TREE_FAILED', 'VERIFY_SOURCE_BLOB_MISMATCH', 'VERIFY_SOURCE_PATCH_ANCHOR_MISMATCH', 'WINDOWS_IDENTITY_UNAVAILABLE', 'WINDOWS_REQUIRED', 'WINDOWS_SSPI_MAPPING_UNAVAILABLE']);
const safeCode=e=>ERROR_CODES.has(e?.message)?e.message:'UNEXPECTED_LOCAL_FAILURE';

let verifiedPwsh=null;
function requirePwsh(){
 if(verifiedPwsh)return verifiedPwsh;
 const env=baseEnv(),key=Object.keys(env).find(k=>k.toLowerCase()==='path');
 for(const raw of String(env[key]||'').split(path.delimiter)){
  const dir=raw.replace(/^"|"$/g,'');
  if(!path.win32.isAbsolute(dir))continue;
  const exe=path.join(dir,'pwsh.exe');
  let st;try{st=fs.lstatSync(exe)}catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR')continue;fail('POWERSHELL7_UNVERIFIED')}
  if(!st.isFile()||st.isSymbolicLink())fail('POWERSHELL7_UNVERIFIED');
  const v=run(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command','[Console]::WriteLine($PSVersionTable.PSVersion.ToString())'],{env,timeout:20000});
  if(!v.ok||!/^7\.\d+\.\d+(?:\.\d+)?$/.test(v.out.trim()))fail('POWERSHELL7_UNVERIFIED');
  verifiedPwsh=exe;return exe;
 }
 fail('POWERSHELL7_UNAVAILABLE');
}

function checkStorage(root){
 // Read-only storage boundary. Hidden .git is valid only if the same ACL,
 // fixed-NTFS and non-reparse checks pass. Encryption is queried separately.
 const code=`$ErrorActionPreference='Stop'; $stage='ITEM'; try { $p=Get-Item -Force -LiteralPath $env:MAT01_CHECK_DIR; if(!$p.PSIsContainer){throw 'not directory'}; $stage='ANCESTORS'; $q=$p; while($null -ne $q){if(($q.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'reparse'};$q=$q.Parent}; $stage='VOLUME'; $mount=[IO.Path]::GetPathRoot($p.FullName); $drive=[IO.DriveInfo]::new($mount); if($drive.DriveType -ne [IO.DriveType]::Fixed -or $drive.DriveFormat -ne 'NTFS'){throw 'volume'}; $stage='ACL'; $me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; $allowed=@($me,'S-1-5-18','S-1-5-32-544'); $acl=Get-Acl -LiteralPath $p.FullName; $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value; $aclOK=($allowed -contains $owner); foreach($a in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($a.AccessControlType -eq 'Allow' -and $allowed -notcontains $a.IdentityReference.Value){$aclOK=$false}}; [Console]::WriteLine((@{fixedNTFS=$true;aclRestricted=[bool]$aclOK;stage='COMPLETE'} | ConvertTo-Json -Compress)) } catch { [Console]::WriteLine((@{fixedNTFS=$false;aclRestricted=$false;stage=$stage} | ConvertTo-Json -Compress)) }`;
 const r=run(requirePwsh(),['-NoLogo','-NoProfile','-NonInteractive','-Command',code],{env:{...baseEnv(),MAT01_CHECK_DIR:root},timeout:20000});
 const allowed=['ITEM','ANCESTORS','VOLUME','ACL','COMPLETE'];
 try{const x=JSON.parse(r.out.trim());if(!r.ok||!allowed.includes(x.stage))throw Error('unavailable');return {fixedNTFS:x.fixedNTFS===true,aclRestricted:x.aclRestricted===true,stage:x.stage};}catch{return {fixedNTFS:false,aclRestricted:false,stage:'PROBE_FAILED',diagnostic:diagnostic(r)};}
}
// Stage 2 fetched the exact public SHA directly, not through a named remote.
// FETCH_HEAD records that fixed fetch; it is local provenance evidence, not a
// fresh network attestation. Never infer origin from a matching HEAD alone.
const WORKSPACE_NAME=/^MAT01-stage2-[A-Za-z0-9]{6}$/;
const PIN_DIR='MAT01-stage2-selection-v1';
const PIN_FILE='checkout.json';
function validFetchHead(text){
 const lines=String(text).trimEnd().split(/\r?\n/);
 if(lines.length!==1)return false;
 const fields=lines[0].split('\t');
 if(fields.length!==3||fields[0]!==EXPECTED||fields[1]!=='')return false;
 const prefix="'"+EXPECTED+"' of ";
 return fields[2]===prefix+SOURCE_URL||fields[2]===prefix+SOURCE_URL.slice(0,-4);
}
function ordinaryFile(file,max=4096){
 let st;try{st=fs.lstatSync(file);}catch(e){const x=new Error('CHECKOUT_DIRECTORY_UNVERIFIED');x.code=e.code;throw x;}
 if(!st.isFile()||st.isSymbolicLink()||st.size>max)fail('CHECKOUT_DIRECTORY_UNVERIFIED');
 return fs.readFileSync(file);
}
function safeDirectory(dir,storageCheck=checkStorage){
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink())return false;
 const a=storageCheck(dir);if(a.fixedNTFS!==true||a.aclRestricted!==true){record('Directory boundary','REJECTED',{fixedNTFS:a.fixedNTFS===true,aclRestricted:a.aclRestricted===true,stage:a.stage??'UNKNOWN',...(a.diagnostic?{diagnostic:a.diagnostic}:{})});return false;}return true;
}
// Fixed local pin; an absent, altered or no-longer-qualified pinned target
// is never silently replaced. No paths or pin content enter the receipt.
function validPin(p){return !!p&&Object.keys(p).sort().join(',')==='guard,head,tree,version,workspace'&&p.version===1&&typeof p.workspace==='string'&&WORKSPACE_NAME.test(p.workspace)&&p.head===EXPECTED&&p.tree===TREE&&p.guard===GUARD;}
function readPin(app,storageCheck=checkStorage){
 const dir=path.join(app,PIN_DIR);
 // lstat, including dangling links, rather than existsSync-follow semantics.
 let st;try{st=fs.lstatSync(dir);}catch(e){if(e.code==='ENOENT')return null;fail('CHECKOUT_PIN_UNAVAILABLE');}
 try{if(!st.isDirectory()||st.isSymbolicLink()||!safeDirectory(dir,storageCheck))fail('CHECKOUT_PIN_INVALID');
  const p=JSON.parse(ordinaryFile(path.join(dir,PIN_FILE)).toString('utf8'));if(!validPin(p))fail('CHECKOUT_PIN_INVALID');return p;
 }catch{fail('CHECKOUT_PIN_INVALID');}
}
function writePin(app,workspace,storageCheck=checkStorage){
 const p={version:1,workspace,head:EXPECTED,tree:TREE,guard:GUARD};if(!validPin(p))fail('CHECKOUT_PIN_INVALID');
 const dir=path.join(app,PIN_DIR);
 try{fs.mkdirSync(dir,{recursive:false});if(!safeDirectory(dir,storageCheck))fail('CHECKOUT_PIN_INVALID');
  fs.writeFileSync(path.join(dir,PIN_FILE),JSON.stringify(p)+'\n',{encoding:'utf8',flag:'wx'});
  const checked=readPin(app,storageCheck);if(!checked||checked.workspace!==workspace)fail('CHECKOUT_PIN_MISMATCH');
 }catch{fail('CHECKOUT_PIN_UNAVAILABLE');}
}
function chooseMatch(matches,pin){
 if(pin){if(!validPin(pin))fail('CHECKOUT_PIN_INVALID');const m=matches.filter(x=>x.name===pin.workspace);if(m.length!==1)fail('CHECKOUT_PIN_MISMATCH');return m[0];}
 if(!matches.length)fail('EXACT_EXISTING_CHECKOUT_NOT_FOUND');
 // ASCII-only names; deterministic ordinal order, no locale or timestamps.
 return matches.slice().sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)[0];
}
function locateCheckout(app){
 const pin=readPin(app);
 const entries=fs.readdirSync(app,{withFileTypes:true}).filter(x=>x.isDirectory()&&WORKSPACE_NAME.test(x.name));
 if(entries.length>32)fail('STAGE2_WORKSPACE_AMBIGUOUS');
 const matches=[];
 for(const entry of entries){const root=path.join(app,entry.name),cwd=path.join(root,'source'),gitDir=path.join(cwd,'.git');
  let stage='DIRECTORY';
  const deny=()=>{record('Existing checkout candidate','REJECTED',{stage});};
  try{
   if(!safeDirectory(root)||!safeDirectory(cwd)||!safeDirectory(gitDir)){deny();continue;}
   stage='GIT_ROOT';
   const env=gitEnv();const g=(args,code,timeout=60000)=>must('git.exe',['-c','core.hooksPath=NUL','-c','core.fsmonitor=false','-c','core.untrackedCache=false','-c','core.quotePath=false',...args],{cwd,env,timeout},code);
   if(!sameDir(g(['rev-parse','--show-toplevel'],'HEAD_FAILED'),cwd)||!sameDir(g(['rev-parse','--absolute-git-dir'],'HEAD_FAILED'),gitDir)){deny();continue;}
   stage='HEAD_TREE';
   if(g(['rev-parse','HEAD'],'HEAD_FAILED')!==EXPECTED||g(['rev-parse','HEAD^{tree}'],'TREE_FAILED')!==TREE){deny();continue;}
   stage='FETCH_HEAD';
   if(g(['rev-parse','FETCH_HEAD'],'CHECKOUT_ORIGIN_UNVERIFIED')!==EXPECTED||!validFetchHead(ordinaryFile(path.join(gitDir,'FETCH_HEAD')).toString('utf8'))){deny();continue;}
   stage='REMOTE';
   const remotes=g(['remote'],'CHECKOUT_ORIGIN_UNVERIFIED');
   if(remotes!==''&&(remotes!=='origin'||g(['config','--local','--get-all','remote.origin.url'],'CHECKOUT_ORIGIN_UNVERIFIED')!==SOURCE_URL)){deny();continue;}
   stage='GUARD';
   if(blob(ordinaryFile(path.join(cwd,'material-catalog-private-guard.mjs'),1048576))!==GUARD){deny();continue;}
   stage='WORKTREE';
   if(g(['status','--porcelain','--untracked-files=all','--ignored=matching'],'STATUS_FAILED')!==''){deny();continue;}
   stage='INDEX';
   const index=g(['ls-files','-v'],'CHECKOUT_INDEX_UNVERIFIED');if(!index||index.split(/\r?\n/).some(l=>!l.startsWith('H '))){deny();continue;}
   matches.push({name:entry.name,root,cwd,g});
  }catch(e){record('Existing checkout candidate','BLOCKED',{stage,...reportError(e)});}
 }
 const selected=chooseMatch(matches,pin);
 for(const m of matches){for(const marker of ['repair-synthetic-v1','windows-ci-synthetic-v1']){try{fs.lstatSync(path.join(m.root,marker));fail('REPAIR_ALREADY_ATTEMPTED');}catch(e){if(e.code!=='ENOENT')throw e;}}}
 if(!pin)writePin(app,selected.name);
 record('Existing checkout selection','PASS',{eligibleCopies:matches.length,rule:pin?'PIN_REVALIDATED':'ORDINAL_FIRST_PINNED',provenance:'EXACT_FETCH_HEAD',pathDisclosed:false});
 return selected;
}
function replaceOnce(s,oldValue,newValue){if(s.split(oldValue).length!==2)fail('VERIFY_SOURCE_PATCH_ANCHOR_MISMATCH');return s.replace(oldValue,()=>newValue);}
function portableVerifier(source){
 // Exact original file is pinned. Adapt only path separator and eval root.
 // Execute transient source in memory, never write to checkout.
 let s=replaceOnce(source,"import {dirname, join, resolve} from 'node:path';","import {dirname, join, resolve, sep} from 'node:path';");
 s=replaceOnce(s,"const root = fileURLToPath(new URL('../', import.meta.url));","const root = resolve(process.cwd()) + sep;");
 return replaceOnce(s,"p.startsWith(resolve(root) + '/')","p.startsWith(resolve(root) + sep)");
}
function qualifyNode(repo){
 const env=cleanNodeEnv(),opts={cwd:repo.cwd,env,timeout:120000};
 const npmCli=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
 if(!fs.existsSync(npmCli))fail('NPM_CLI_UNAVAILABLE');
 const nv=version(must(process.execPath,[npmCli,'--version'],opts,'NPM_VERSION_FAILED'));if(!nv)fail('NPM_VERSION_FAILED');record('Existing npm command','PASS',{version:nv});
 const raw=fs.readFileSync(path.join(repo.cwd,'scripts','verify-source.mjs'));
 if(blob(raw)!==VERIFY_BLOB)fail('VERIFY_SOURCE_BLOB_MISMATCH');
 // Existing native Windows verifier has a confirmed hard-coded slash defect.
 // Verify corrected layout without executing the original faulty check again.
 const s=must(process.execPath,['--input-type=module','-e',portableVerifier(raw.toString('utf8'))],opts,'SOURCE_LAYOUT_PORTABLE_FAILED');
 const m=s.match(/^SOURCE_PREFLIGHT_PASS files=(\d+) imports=(\d+) \(static layout only\)$/m);
 if(!m)fail('SOURCE_LAYOUT_RECEIPT_MISSING');
 record('Portable source layout','PASS_SCOPED',{files:Number(m[1]),imports:Number(m[2]),originalBlob:VERIFY_BLOB,checkoutChanged:false});
 for(const f of ['server.mjs','public/app.js','material-catalog-private-guard.mjs','material-catalog-import.mjs','material-catalog-connector-adapter.mjs'])must(process.execPath,['--check',f],opts,'NODE_SYNTAX_FAILED');
 const t=must(process.execPath,['--test','--test-reporter=tap',...TESTS],opts,'NODE_TARGETED_TEST_FAILED');
 if(!tapPass(t,10))fail('NODE_TEST_COUNT_MISMATCH');
 if(repo.g(['status','--porcelain','--untracked-files=all'],'POST_TEST_STATUS_FAILED')!=='')fail('SOURCE_CHANGED_DURING_TEST');
}
function extendedStorage(root){
 const code=`$ErrorActionPreference='Stop'; $b='UNKNOWN'; $efs=$false; $cli=$false; try { $p=Get-Item -Force -LiteralPath $env:MAT01_CHECK_DIR; $efs=(($p.Attributes -band [IO.FileAttributes]::Encrypted) -ne 0); $mount=[IO.Path]::GetPathRoot($p.FullName).TrimEnd('\\'); if(!(Get-Module -ListAvailable BitLocker)){$b='COMMAND_UNAVAILABLE'} else {try {Import-Module BitLocker -SkipEditionCheck -ErrorAction Stop; $v=Get-BitLockerVolume -MountPoint $mount -ErrorAction Stop; if($null -eq $v){$b='NO_VOLUME_RESULT'} elseif($v.ProtectionStatus -eq 'On' -and $v.VolumeStatus -eq 'FullyEncrypted' -and $v.EncryptionPercentage -eq 100){$b='PROTECTED_FULL'} elseif($v.ProtectionStatus -eq 'Off'){$b='PROTECTION_OFF'} else {$b='NOT_FULLY_PROTECTED'}}catch{if($_.Exception -is [System.UnauthorizedAccessException] -or $_.CategoryInfo.Category -eq 'PermissionDenied' -or $_.Exception.HResult -eq -2147024891){$b='ACCESS_DENIED'}else{$b='QUERY_FAILED'}}}; $cli=[bool](Get-Command neonctl,neonctl.cmd,neonctl.exe -ErrorAction SilentlyContinue | Select-Object -First 1)}catch{}; [Console]::WriteLine((@{bitlocker=$b;directoryEfsAttribute=[bool]$efs;neonCliCommandAvailable=[bool]$cli} | ConvertTo-Json -Compress))`;
 const r=run(requirePwsh(),['-NoLogo','-NoProfile','-NonInteractive','-Command',code],{env:{...baseEnv(),MAT01_CHECK_DIR:root},timeout:20000});
 try{const v=JSON.parse(r.out.trim());const allowed=['UNKNOWN','COMMAND_UNAVAILABLE','NO_VOLUME_RESULT','PROTECTED_FULL','PROTECTION_OFF','NOT_FULLY_PROTECTED','ACCESS_DENIED','QUERY_FAILED'];return {bitlocker:allowed.includes(v.bitlocker)?v.bitlocker:'UNKNOWN',directoryEfsAttribute:v.directoryEfsAttribute===true,neonCliCommandAvailable:v.neonCliCommandAvailable===true};}catch{return {bitlocker:'UNKNOWN',directoryEfsAttribute:false,neonCliCommandAvailable:false,diagnostic:diagnostic(r)};}
}
function pickPort(){return new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',()=>reject(new Error('LOCAL_PORT_UNAVAILABLE')));s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(err=>err?reject(new Error('LOCAL_PORT_UNAVAILABLE')):resolve(port));});});}
const FIXTURE=`CREATE SCHEMA mat01_fixture;
CREATE ROLE mat01_stage2_reader NOLOGIN;
CREATE TABLE mat01_fixture.parent(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, label text NOT NULL UNIQUE);
CREATE TABLE mat01_fixture.child(id integer PRIMARY KEY, parent_id bigint NOT NULL REFERENCES mat01_fixture.parent(id), qty integer NOT NULL CHECK(qty>0));
CREATE FUNCTION mat01_fixture.positive_guard() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.qty<1 THEN RAISE EXCEPTION 'fixture invalid'; END IF; RETURN NEW; END$$;
CREATE TRIGGER child_guard BEFORE INSERT OR UPDATE ON mat01_fixture.child FOR EACH ROW EXECUTE FUNCTION mat01_fixture.positive_guard();
CREATE INDEX child_parent_idx ON mat01_fixture.child(parent_id);
INSERT INTO mat01_fixture.parent(label) VALUES ('synthetic-only');
INSERT INTO mat01_fixture.child VALUES (1,1,3);
CREATE VIEW mat01_fixture.summary AS SELECT count(*) AS n FROM mat01_fixture.child;
GRANT USAGE ON SCHEMA mat01_fixture TO mat01_stage2_reader;
GRANT SELECT ON mat01_fixture.parent,mat01_fixture.child TO mat01_stage2_reader;
CREATE TABLE mat01_fixture.authority(id integer PRIMARY KEY, marker text NOT NULL);
INSERT INTO mat01_fixture.authority VALUES(1,'SYNTHETIC_CLEAN_MARKER');`;
const OBS=`SELECT jsonb_build_object(
 'parent',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM mat01_fixture.parent x),
 'child',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM mat01_fixture.child x),
 'authority',(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM mat01_fixture.authority x),
 'sequence',(SELECT to_jsonb(x) FROM mat01_fixture.parent_id_seq x),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.relname,k.conname,pg_get_constraintdef(k.oid)) ORDER BY c.relname,k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mat01_fixture'),
 'indexes',(SELECT jsonb_agg(indexdef ORDER BY indexname) FROM pg_indexes WHERE schemaname='mat01_fixture'),
 'columns',(SELECT jsonb_agg(jsonb_build_array(table_name,column_name,ordinal_position,data_type,is_nullable,column_default,is_identity,identity_generation) ORDER BY table_name,ordinal_position) FROM information_schema.columns WHERE table_schema='mat01_fixture'),
 'functions',(SELECT jsonb_agg(pg_get_functiondef(p.oid) ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mat01_fixture'),
 'triggers',(SELECT jsonb_agg(pg_get_triggerdef(t.oid) ORDER BY t.tgname) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mat01_fixture' AND NOT t.tgisinternal),
 'view',(SELECT pg_get_viewdef('mat01_fixture.summary'::regclass,true)),
 'acl',(SELECT jsonb_agg(jsonb_build_array(c.relname,c.relacl::text,pg_get_userbyid(c.relowner)) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mat01_fixture'),
 'schema_acl',(SELECT nspacl::text FROM pg_namespace WHERE nspname='mat01_fixture'),
 'reader_can_select',has_table_privilege('mat01_stage2_reader','mat01_fixture.child','SELECT'),
 'reader_can_insert',has_table_privilege('mat01_stage2_reader','mat01_fixture.child','INSERT'))::text;`;
function sameDir(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const norm=x=>path.win32.normalize(x).replace(/^\\\\\?\\/,'').toLowerCase();return norm(a)===norm(b);}
function identityOK(o,data,port,db){return o&&o.db===db&&Number(o.port)===port&&Number(o.version)>=170000&&Number(o.version)<180000&&o.address==='127.0.0.1'&&typeof o.dir==='string'&&sameDir(o.dir,data);}

function syntheticPgRoot(marker){
 // PostgreSQL's native Windows CLI may not handle non-ASCII paths reliably.
 // The source checkout remains unchanged; this is synthetic data only.
 // No privilege change, directory relocation, private data or fallback.
 const home=process.env.USERPROFILE;
 if(!home||!path.win32.isAbsolute(home))fail('PG_DATA_PATH_UNSUPPORTED');
 const base=path.join(home,'AppData','Local');
 if(!/^[A-Za-z]:\\[\x20-\x7e]+$/.test(base))fail('PG_DATA_PATH_UNSUPPORTED');
 if(!safeDirectory(base))fail('SYNTHETIC_DIRECTORY_ACCESS_BOUNDARY_NOT_VERIFIED');
 const root=fs.mkdtempSync(path.join(base,'MAT01-PG17-'));
 if(!safeDirectory(root))fail('SYNTHETIC_DIRECTORY_ACCESS_BOUNDARY_NOT_VERIFIED');
 if(!/^[A-Za-z]:\\[\x20-\x7e]+$/.test(root))fail('PG_DATA_PATH_UNSUPPORTED');
 // Store a non-sensitive one-attempt marker only, not the local directory path.
 fs.writeFileSync(path.join(marker,'synthetic-attempt.json'),JSON.stringify({version:1,scope:'SYNTHETIC_ONLY',storage:'VERIFIED_ASCII_LOCALAPPDATA'})+'\n',{flag:'wx'});
 record('Synthetic PG storage','PASS',{asciiOnly:true,fixedNTFS:true,aclRestricted:true,nonReparse:true,privateData:false});
 return root;
}

async function qualifyPG(root){
  const env={...pgEnv(),PGPASSFILE:path.join(root,'absent-pgpass'),PGSERVICEFILE:path.join(root,'absent-pgservice'),PGSSLMODE:'disable'},dir=path.join(root,'synthetic-cluster'),log=path.join(root,'synthetic-postgres.log'),dump=path.join(root,'synthetic-only.dump');
  const opts={env,cwd:root,timeout:90000};
  if(fs.existsSync(dir))fail('PG_DATA_DIR_EXISTS');
  const versions={};for(const exe of ['psql','pg_dump','pg_restore','initdb','pg_ctl']){const v=version(must(exe+'.exe',['--version'],opts,'PG_TOOL_UNAVAILABLE'));if(!v||!v.startsWith('17.'))fail('PG17_REQUIRED');versions[exe]=v;} record('PG17 tools','PASS',versions);
  const identity=must(requirePwsh(),['-NoLogo','-NoProfile','-NonInteractive','-Command','[Security.Principal.WindowsIdentity]::GetCurrent().Name'],{env:baseEnv(),timeout:20000},'WINDOWS_IDENTITY_UNAVAILABLE');
  const parts=identity.split('\\'); if(parts.length!==2||parts.some(x=>! /^[A-Za-z0-9_.-]+$/.test(x)))fail('WINDOWS_SSPI_MAPPING_UNAVAILABLE');
  const principal=parts[1]+'@'+parts[0];
  const port=await pickPort();let startAttempted=false;let stopped=false;let passed=false;
  const common=['-h','127.0.0.1','-p',String(port),'-U','mat01_stage2','-w'];
  const sql=(db,q)=>must('psql.exe',['-X','-A','-t','-v','ON_ERROR_STOP=1',...common,'-d',db,'-c',q],opts,'SYNTHETIC_SQL_FAILED');
  const boundary=db=>{const o=JSON.parse(sql(db,"SELECT json_build_object('db',current_database(),'port',inet_server_port(),'address',host(inet_server_addr()),'dir',current_setting('data_directory'),'version',current_setting('server_version_num'))::text"));if(!identityOK(o,dir,port,db))fail('SYNTHETIC_TARGET_MISMATCH');};
  try{
    // New synthetic-only cluster. Existing Windows identity via exact SSPI map.
    // No password, trust authentication, wildcard identity, or fallback.
    must('initdb.exe',['-D',dir,'-U','mat01_stage2','--auth-host=sspi','--auth-local=reject','--no-locale','-E','UTF8'],opts,'SYNTHETIC_INITDB_FAILED');
    record('Synthetic initdb','PASS','New local synthetic data directory initialized');
    if(!safeDirectory(dir))fail('SYNTHETIC_DIRECTORY_ACCESS_BOUNDARY_NOT_VERIFIED');
    fs.writeFileSync(path.join(dir,'pg_hba.conf'),'host all mat01_stage2 127.0.0.1/32 sspi include_realm=1 compat_realm=1 upn_username=0 map=mat01stage2\nhost all all 0.0.0.0/0 reject\nhost all all ::0/0 reject\n','utf8');
    fs.writeFileSync(path.join(dir,'pg_ident.conf'),'mat01stage2 '+principal+' mat01_stage2\n','utf8');
    startAttempted=true;
    must('pg_ctl.exe',['-D',dir,'-l',log,'-o',`-h 127.0.0.1 -p ${port} -c ssl=off -c shared_buffers=32MB -c max_connections=10`,'-w','-t','30','start'],{...opts,timeout:45000},'SYNTHETIC_START_FAILED');
    boundary('postgres');record('Synthetic server identity','PASS',{major:17,loopback:true,exactDataDirectory:true,exactPort:true,database:'postgres'});sql('postgres','CREATE DATABASE mat01_stage2_source');
    boundary('mat01_stage2_source');sql('mat01_stage2_source',FIXTURE);
    const a=JSON.parse(sql('mat01_stage2_source',OBS));if(a.reader_can_select!==true||a.reader_can_insert!==false||a.parent?.length!==1||a.child?.length!==1)fail('SYNTHETIC_BASELINE_INVALID');
    boundary('mat01_stage2_source');must('pg_dump.exe',[...common,'-d','mat01_stage2_source','-Fc','-f',dump],opts,'SYNTHETIC_DUMP_FAILED');
    if(!fs.existsSync(dump)||fs.statSync(dump).size<128)fail('SYNTHETIC_DUMP_EMPTY');record('Synthetic backup','PASS',{format:'custom',bytes:fs.statSync(dump).size});
    boundary('postgres');sql('postgres','CREATE DATABASE mat01_stage2_restore');
    boundary('mat01_stage2_restore');must('pg_restore.exe',[...common,'-d','mat01_stage2_restore','--exit-on-error','--single-transaction',dump],opts,'SYNTHETIC_RESTORE_FAILED');
    boundary('mat01_stage2_restore');const b=JSON.parse(sql('mat01_stage2_restore',OBS));
    if(JSON.stringify(a)!==JSON.stringify(b))fail('SYNTHETIC_RESTORE_PARITY_FAILED');record('Synthetic restore parity','PASS',{sha256:crypto.createHash('sha256').update(JSON.stringify(a)).digest('hex'),parentRows:a.parent.length,childRows:a.child.length,sequence:true,columns:true,constraints:true,indexes:true,functions:true,triggers:true,view:true,acl:true,authority:true});
    passed=true;
  } catch(e) {
    if(e?.message==='SYNTHETIC_START_FAILED'){try{const st=fs.lstatSync(log);if(st.isFile()&&!st.isSymbolicLink()&&st.size<=1048576)record('Synthetic server start log categories','BLOCKED',diagnostic({err:fs.readFileSync(log,'utf8'),status:null}));}catch{}}
    throw e;
  } finally {
    if(startAttempted){
      const r=run('pg_ctl.exe',['-D',dir,'status'],{...opts,timeout:10000});
      if(r.ok){const end=run('pg_ctl.exe',['-D',dir,'-m','fast','-w','-t','25','stop'],{...opts,timeout:40000});if(!end.ok)record('Shutdown diagnosis','BLOCKED',diagnostic(end));}
      const final=run('pg_ctl.exe',['-D',dir,'status'],{...opts,timeout:10000});
      stopped=final.status===3&&!final.spawnCode&&!fs.existsSync(path.join(dir,'postmaster.pid'));
      record('Synthetic cluster shutdown',stopped?'PASS':'BLOCKED',stopped?'pg_ctl status=3 and postmaster.pid absent':'STOP_UNCONFIRMED_DO_NOT_RERUN');
    }else record('Synthetic cluster shutdown','NOT_RUN','Cluster start never attempted');
  }
  if(!passed||!stopped)fail('SYNTHETIC_RESTORE_OR_SHUTDOWN_UNCONFIRMED');
}
function authPresence(){
  // Presence of an explicitly named, pre-existing binding only. Never read values,
  // credential files, browser sessions, environment listings or password stores.
  const has=k=>Object.prototype.hasOwnProperty.call(process.env,k);
  return {explicitMat01ProviderBinding:has('MAT01_NEON_READ_TOKEN'),explicitMat01DatabaseBinding:has('MAT01_DATABASE_URL'),nativeNeonApiKeyBindingPresent:has('NEON_API_KEY'),nativeLibpqServiceBindingPresent:has('PGSERVICE')};
}
async function main(){
  if(process.platform!=='win32'){record('Owner platform','BLOCKED','WINDOWS_REQUIRED');return;}
  receipt.node=process.versions.node;
  requirePwsh();record('PowerShell 7','PASS',{legacyFallback:false,installation:false});
  const app=process.env.LOCALAPPDATA;
  if(!app||!path.win32.isAbsolute(app)||! /^[A-Za-z]:\\/.test(app)) {record('Workspace','BLOCKED','LOCAL_FIXED_PATH_REQUIRED');return;}
  // Reuse one deterministically pinned, fully checked prior checkout. Never fetch, clone or install.
  const repo=locateCheckout(app);
  if(fs.existsSync(path.join(repo.root,'repair-synthetic-v1')))fail('REPAIR_ALREADY_ATTEMPTED');
  record('Exact public checkout','REUSED_PASS',{head:EXPECTED,tree:TREE,guard:GUARD,downloaded:false});
  const storage=checkStorage(repo.root),extra=extendedStorage(repo.root);
  record('Private storage',storage.fixedNTFS&&storage.aclRestricted&&extra.bitlocker==='PROTECTED_FULL'?'PASS_SCOPED':'NOT_VERIFIED',{fixedNTFS:storage.fixedNTFS,aclRestricted:storage.aclRestricted,bitlocker:extra.bitlocker,directoryEfsAttribute:extra.directoryEfsAttribute,efsRecoveryVerified:false});
  record('Existing local authorization','NOT_VERIFIED',{...authPresence(),neonCliCommandAvailable:extra.neonCliCommandAvailable,authenticationAttempted:false});
  if(!storage.fixedNTFS||!storage.aclRestricted)fail('LOCAL_DIRECTORY_ACCESS_BOUNDARY_NOT_VERIFIED');
  try{qualifyNode(repo);record('Existing Node compatibility','PASS_SCOPED',{version:process.versions.node,tests:'10/10',source:'PASS_PORTABLE',syntax:'PASS',fullRuntime:'NOT_RUN'});}catch(e){record('Existing Node compatibility','BLOCKED',reportError(e));}
  // Prior cluster was stopped or never started. Never touch its files. One new synthetic attempt.
  const root=path.join(repo.root,'windows-ci-synthetic-v1');
  if(fs.existsSync(root))fail('REPAIR_ALREADY_ATTEMPTED');
  fs.mkdirSync(root,{recursive:false});
  const guard=checkStorage(root);
  if(!guard.fixedNTFS||!guard.aclRestricted)fail('SYNTHETIC_DIRECTORY_ACCESS_BOUNDARY_NOT_VERIFIED');
  try{await qualifyPG(syntheticPgRoot(root));record('Local PG17 synthetic backup/restore','PASS_SCOPED','Fresh synthetic cluster, schema/data/FK/sequence/index/function/trigger/view/ACL/marker parity; no actual Neon data');}catch(e){record('Local PG17 synthetic backup/restore','BLOCKED',reportError(e));}
  record('Real private backup','BLOCKED','Existing authenticated provider/DB binding and consistent freeze/restore scope not established; no remote connection attempted');
  record('Real importer','BLOCKED','RELEASE_DISABLED; no key or credential created or imported');
  record('MAT-01 migration rollback','NOT_VERIFIED','Synthetic local restore is not fresh Neon backup, protected-data parity or migration-specific reversal proof');
}
function finish(){const s=JSON.stringify(receipt,null,2);console.log(s);try{const f=path.join(__dirname,'MAT01_WINDOWS_RECEIPT.json');fs.writeFileSync(f,s+'\n',{encoding:'utf8',flag:'wx'});console.log('Sanitized receipt saved: MAT01_WINDOWS_RECEIPT.json');}catch{console.log('Receipt not written (existing file or access issue). Copy the displayed JSON.');}process.exitCode=2;}
if(require.main===module){if(process.argv.length!==2){record('Arguments','BLOCKED','NO_ARGUMENTS_ALLOWED');finish();}else if(fs.existsSync(path.join(__dirname,'MAT01_WINDOWS_RECEIPT.json'))){console.log('Receipt already exists; do not repeat this repair.');process.exitCode=2;}else main().catch(e=>record('Local session','BLOCKED',reportError(e))).finally(finish);}
module.exports={requirePwsh,blob,version,tapPass,identityOK,safeCode,diagnostic,portableVerifier,replaceOnce,validFetchHead,validPin,chooseMatch,readPin,writePin,locateCheckout,checkStorage,qualifyNode,qualifyPG,run,baseEnv,gitEnv,receipt};
