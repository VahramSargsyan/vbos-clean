// Real Chromium against actual HTTP app; CDP only, no browser package or mocked model.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pilots,testLogin} from './c1c-fixture.mjs';
import {nonpilot} from './c1c-seed.mjs';
import {FRONT_CONDITIONS} from '../../checklist-c1-model.mjs';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const output=process.env.C1C_SCREENSHOTS||join(tmpdir(),'c1c-screenshots');
const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium'].find(existsSync);
const main=pilots[0].order.id;
export async function withBrowser({origin,password,flow}){
 assert.ok(chrome,'Installed Chromium required');
 const profile=await mkdtemp(join(tmpdir(),'c1c-chrome-'));await mkdir(output,{recursive:true});
 const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run',
  '--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
 let ws;let stderr='';browser.stderr.on('data',d=>{stderr+=d;});
 try{
  let port;
  for(let i=0;i<150&&!port;i++){if(browser.exitCode!==null)throw Error('Chromium exited '+stderr.slice(-500));try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);}catch{}if(!port)await wait(100);}
  assert.ok(port,'DevTools port missing');
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  let counter=0;const pending=new Map(),exceptions=[];
  ws.addEventListener('message',event=>{
   const m=JSON.parse(event.data);
   if(m.id&&pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result);}
   else if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.text+': '+m.params.exceptionDetails.exception?.description);
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++counter;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{
   const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
   assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;
  };
  const until=async(expression,desc=expression)=>{
   for(let i=0;i<200;i++){if(await evaluate(expression))return;await wait(60);}
   throw Error('BROWSER_TIMEOUT '+desc+' BODY '+String(await evaluate('document.body?.innerText')).slice(0,1900));
  };
  const exists=selector=>'!!document.querySelector('+JSON.stringify(selector)+')';
  const click=async selector=>{
   await until('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');return !!b&&!b.disabled})()',selector);
   assert.equal(await evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)});if(!b||b.disabled)return false;
    for(let p=b.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
    b.scrollIntoView({block:'center'});b.click();return true;})()`),true,selector);
  };
  const setWidth=async width=>{await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true,screenWidth:width,screenHeight:844});await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});};
  const openMenu=async()=>{if(!(await evaluate('!document.querySelector("#tabs")?.hidden')))await click('#menuToggle');await click('[data-tab="orders"]');};
  const openOrder=async(order=main)=>{
   await openMenu();await click('[data-record-open="orders"][data-record-id="'+order+'"]');
   await until(exists('[data-record-back]'),'actual order card');
   // Existing async order-card loaders may reconstruct its DOM; let them settle before actions.
   await wait(350);
  };
  const login=async(width=375)=>{
   await setWidth(width);await cdp('Page.navigate',{url:origin+'/'});
   await until('document.querySelector("#loginPanel")?.hidden===false || document.querySelector("#appPanel")?.hidden===false','auth screen');
   if(await evaluate('document.querySelector("#appPanel")?.hidden!==false')){
    await evaluate(`(()=>{const f=document.querySelector('#loginForm');f.elements.login.value=${JSON.stringify(testLogin)};f.elements.password.value=${JSON.stringify(password)};})()`);
    await click('#loginForm button[type="submit"],#loginForm button');
   }
   await until('document.querySelector("#appPanel")?.hidden===false','real login');
  };
  const rev=()=>evaluate('Number(document.querySelector("[data-c1-revision]")?.textContent ?? -1)');
  const ready=async()=>until('!!document.querySelector(".c1-panel")&&!document.querySelector("[data-c1-loading]")','loaded panel');
  const waitRev=async n=>until('Number(document.querySelector("[data-c1-revision]")?.textContent ?? -1)==='+n+'&&!document.querySelector("[data-c1-loading]")','revision '+n);
  const act=async selector=>{await ready();const n=await rev();await click(selector);await waitRev(n+1);};
  const task=(p,c)=>'[data-task][data-point="'+p+'"][data-code="'+c+'"]';
  const status=(p,c)=>evaluate('document.querySelector('+JSON.stringify(task(p,c))+')?.dataset.status');
  const front=async(p,phase,c,v='READY')=>{
   const sel='[data-front="'+p+'/'+phase+'"] [data-condition="'+c+'"]';
   if(await evaluate('document.querySelector('+JSON.stringify(sel+' .c1-state')+')?.dataset.state')===v)return;
   await act(sel+' [data-c1-action="front"][data-id="'+p+'/'+phase+'|'+c+'|'+v+'"]');
  };
  const confirm=async(p,phase,blocked)=>{for(const key of Object.keys(FRONT_CONDITIONS))await front(p,phase,key,key===blocked?'NOT_READY':'READY');};
  const complete=async(p,c)=>{if(await status(p,c)==='DONE')return;assert.ok(['READY','RECHECK_READY'].includes(await status(p,c)),p+' '+c+' not ready '+await status(p,c));await act(task(p,c)+' [data-c1-action="complete"]');};
  const shot=async(name,selector)=>{
   await evaluate(selector?`(()=>{const e=document.querySelector(${JSON.stringify(selector)});for(let p=e;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;e.scrollIntoView({block:'start'});})()`:'window.scrollTo(0,0)');
   await wait(120);const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
   await writeFile(join(output,name+'.png'),Buffer.from(image.data,'base64'));
  };
  const layout=async width=>{
   await ready();await until('!!document.querySelector("link[data-c1-css]")?.sheet','pilot stylesheet');
   const m=await evaluate(`(()=>{const r=document.querySelector('.c1-panel');return {viewport:innerWidth,width:document.documentElement.scrollWidth,rects:[...r.querySelectorAll('button,details,.card,.record')].filter(x=>x.getBoundingClientRect().height>0).map(x=>({left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right,height:x.getBoundingClientRect().height,button:x.tagName==='BUTTON'}))}})()`);
   assert.equal(m.viewport,width);assert.ok(m.width<=width,'overflow '+JSON.stringify(m));
   assert.ok(m.rects.every(x=>x.left>=-1&&x.right<=width+1),'clipped '+JSON.stringify(m));
   assert.ok(m.rects.filter(x=>x.button).length&&m.rects.filter(x=>x.button).every(x=>x.height>=44),'small control '+JSON.stringify(m));
   console.log('C1C_LAYOUT_PASS',JSON.stringify({width,document:m.width,buttons:m.rects.filter(x=>x.button).length}));
  };
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
  await flow({evaluate,until,click,openOrder,login,setWidth,rev,ready,waitRev,act,task,status,front,confirm,complete,shot,layout,cdp});
  assert.deepEqual(exceptions,[],'uncaught browser exceptions');
 }finally{ws?.close();browser.kill('SIGTERM');await wait(300);await rm(profile,{recursive:true,force:true,maxRetries:3});}
}
export async function disabledBrowser(opts){
 await withBrowser({...opts,flow:async b=>{
  await b.login();await b.openOrder();
  assert.equal(await b.evaluate('!!document.querySelector("[data-c1-order],.c1-panel")'),false);
  assert.equal(await b.evaluate('!!document.querySelector(".client-detail-card")'),true);
  console.log('C1C_DISABLED_ACTUAL_CARD_PASS');
 }});
}
export async function mainBrowser(opts,{externalStale,fillBound,durable=false}){
 await withBrowser({...opts,flow:async b=>{
  await b.login();await b.openOrder(nonpilot.order.id);
  assert.equal(await b.evaluate('!!document.querySelector("[data-c1-order],.c1-panel")'),false);
  await b.click('[data-record-back]');await b.openOrder();
  await b.until('!!document.querySelector("[data-c1-empty]")','empty plan');await b.shot('01-empty-375','.c1-panel');
  // Real failed transport; exact pending key/body stays available to retry.
  await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await b.click('[data-c1-action="generate"]');
  await b.until('!!document.querySelector("[data-c1-action=retry]") && !!document.querySelector("[role=alert][data-c1-message]")','transport retry');
  await b.cdp('Network.emulateNetworkConditions',{offline:false,latency:250,downloadThroughput:-1,uploadThroughput:-1});
  await b.click('[data-c1-action="retry"]');await b.until('!!document.querySelector("[data-c1-loading]")','visible loading');await b.waitRev(0);await b.cdp('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  assert.equal(await b.evaluate('!!document.querySelector("[data-stage=heating],[data-stage=ufh]")'),false);
  await b.confirm('WASH-01','rough','materials');
  await b.confirm('WASH-02','rough');
  for(const c of ['agreement','bindings','route'])await b.complete('WASH-02',c);
  for(const c of ['agreement'])await b.complete('WASH-01',c);
  assert.equal(await b.status('WASH-01','sewer'),'BLOCKED');assert.equal(await b.status('WASH-02','sewer'),'READY');
  assert.equal(await b.status('WASH-02','sewerQC'),'BLOCKED');
  await b.layout(375);await b.shot('02-independent-375','[data-front="WASH-01/rough"]');await b.shot('03-work-375',b.task('WASH-02','sewer'));
  await b.complete('WASH-02','sewer');
  await b.act('[data-c1-action="revise"][data-id="WASH-02"]');
  assert.equal(await b.status('WASH-02','sewer'),'BLOCKED');
  assert.equal(await b.evaluate(`document.querySelector('[data-front="WASH-01/rough"] [data-condition=materials] .c1-state')?.dataset.state`),'NOT_READY');
  // A genuine concurrent HTTP revision while browser still displays its prior revision.
  const old=await b.rev(),newRevision=await externalStale(old);assert.equal(newRevision,old+1);
  await b.click('[data-front="WASH-01/rough"] [data-condition=materials] [data-id="WASH-01/rough|materials|READY"]');
  await b.waitRev(newRevision);
  assert.match(await b.evaluate('document.querySelector("[data-c1-message]")?.textContent'),/План изменился/);
  await b.shot('04-stale-375','.c1-panel');
  for(const p of ['WASH-01','WASH-02']){
   await b.confirm(p,'rough');
   for(const c of ['agreement','bindings','route','sewer','sewerQC','sewerTest','water','waterQC','waterTest','evidence'])await b.complete(p,c);
  }
  await b.complete('ORDER','roughHandover');
  assert.equal(await b.status('WASH-01','finish'),'BLOCKED');assert.equal(await b.status('ORDER','finalHandover'),'BLOCKED');
  await b.setWidth(390);await b.layout(390);await b.shot('05-rough-390','[data-stage="rough"]');
  for(const p of ['WASH-01','WASH-02']){await b.confirm(p,'finish');await b.complete(p,'finish');}
  await b.complete('ORDER','finalHandover');
  const saved=await b.rev();await b.click('[data-record-back]');await b.openOrder();await b.waitRev(saved);
  // Test actual reload and re-open via normal card navigation.
  await b.cdp('Page.reload');await b.until('document.querySelector("#appPanel")?.hidden===false','reloaded owner session');
  await b.openOrder();await b.waitRev(saved);assert.equal(await b.status('ORDER','finalHandover'),'DONE');
  // Query immutable historical snapshot through real UI.
  await b.click('[data-c1-action="history"][data-id="0"]');
  await b.until('!!document.querySelector("[data-open=historical]")','historic snapshot');
  assert.match(await b.evaluate('document.querySelector("[data-open=historical]").innerText'),/570/);
  await b.shot('06-history-390','[data-open="historical"]');
  const bound=await fillBound(saved);
  await b.click('[data-c1-action="reload"]');await b.waitRev(bound);
  if(durable){
   await b.click('[data-open="history"] [data-c1-action="history"][data-id="'+bound+'"]');
   await b.until('document.querySelector("[data-open=historical] summary")?.innerText.includes("'+bound+'")','history revision beyond 999');
   assert.equal(await b.evaluate('document.querySelectorAll("[data-open=history] [data-c1-action=history]").length'),26);
   await b.click('[data-c1-action="older"]');
   await b.until('!!document.querySelector("[data-c1-action=latestHistory]")&&!document.querySelector("[data-c1-loading]")','older page');
   assert.equal(await b.evaluate('document.querySelectorAll("[data-open=history] [data-c1-action=history]").length'),26);
   await b.layout(390);await b.shot('07-durable-older-390','[data-open="history"]');
   await b.click('[data-c1-action="latestHistory"]');
   const latestSelector='[data-open=history] [data-c1-action=history][data-id="'+bound+'"]';
   await b.until('!!document.querySelector('+JSON.stringify(latestSelector)+')','latest page');
  }else{
   // Extra mutation on v1: actual rejected response, prior state retained.
   await b.click('[data-front="WASH-01/rough"] [data-condition=materials] [data-id="WASH-01/rough|materials|NOT_READY"]');
   await b.until('document.querySelector("[data-c1-message]")?.textContent.includes("Достигнут предел")&&!document.querySelector("[data-c1-loading]")','visible bound error');
   assert.equal(await b.rev(),bound);await b.shot('07-bound-390','.c1-panel');
  }
  console.log('C1C_BROWSER_UI_FLOW_PASS',JSON.stringify({completedRevision:saved,boundRevision:bound}));
 }});
}
export async function restartBrowser(opts,expected,durable=false){
 await withBrowser({...opts,flow:async b=>{
  await b.login(390);await b.openOrder();await b.waitRev(expected);
  if(!durable)assert.equal(await b.status('ORDER','finalHandover'),'DONE');
  else assert.equal(await b.evaluate('document.querySelectorAll("[data-open=history] [data-c1-action=history]").length'),26);
  await b.layout(390);await b.shot('08-restart-390','.c1-panel');
  console.log('C1C_BROWSER_RESTART_PASS revision='+expected);
 }});
}
