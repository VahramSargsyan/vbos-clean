// Real mobile-size Chromium using the runner's installed browser; no dependencies,
// no app server, DB, credentials, external network or live route. CDP only.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {shellHtml} from './fixtures/checklist-c1-shell.mjs';
const output=process.env.C1_SCREENSHOTS||join(tmpdir(),'c1-screenshots');
const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium'].find(existsSync);
assert.ok(chrome,'No installed Chromium');
const allowed=new Set(['/public/style.css','/checklist-c1-model.mjs','/tests/fixtures/checklist-c1-browser-page.mjs',
 '/tests/fixtures/checklist-c1-view.mjs','/tests/fixtures/checklist-c1-pilot.mjs']);
const requests=[],errors=[];
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 requests.push({method:req.method,path});
 if(req.method!=='GET'){res.writeHead(405).end();return;}
 if(path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(shellHtml());return;}
 if(path==='/favicon.ico'){res.writeHead(204).end();return;}
 if(!allowed.has(path)){res.writeHead(404).end();return;}
 try{res.writeHead(200,{'Content-Type':path.endsWith('.css')?'text/css':'text/javascript'}).end(await readFile(new URL('..'+path,import.meta.url)));}
 catch(err){errors.push(err.message);res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'c1-chrome-'));
await mkdir(output,{recursive:true});
const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu',
 '--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0',
 '--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
let stderr='';browser.stderr.on('data',d=>{stderr+=d;});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let ws;
try{
 let port;
 for(let i=0;i<150&&!port;i++){
  if(browser.exitCode!==null)throw Error('Chromium terminated: '+stderr);
  try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);}catch{}
  if(!port)await wait(100);
 }
 assert.ok(port,'Chromium DevTools did not start: '+stderr.slice(-1500));
 const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 const tab=targets.find(x=>x.type==='page');assert.ok(tab,'No page');
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let counter=0;const pending=new Map(),exceptions=[],network=[];
 ws.addEventListener('message',event=>{
  const m=JSON.parse(event.data);
  if(m.id&&pending.has(m.id)){
   const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result);
  }else if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);
  else if(m.method==='Network.requestWillBeSent')network.push(m.params.request.url);
 });
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++counter;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
 });
 const evaluate=async expression=>{
  const reply=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  assert.ok(!reply.exceptionDetails,JSON.stringify(reply.exceptionDetails));
  return reply.result.value;
 };
 const inspect=async width=>{
  assert.equal(await evaluate('window.innerWidth'),width);
  const layout=await evaluate(`JSON.stringify({width:document.documentElement.scrollWidth,viewport:innerWidth,
   cards:[...document.querySelectorAll('.c1-panel,.c1-panel .card,.c1-panel details[open]')].filter(x=>x.getBoundingClientRect().width>0).map(x=>({left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right})),
   controls:[...document.querySelectorAll('.c1-panel button')].filter(x=>x.getBoundingClientRect().height>0).map(x=>x.getBoundingClientRect().height)})`);
  const l=JSON.parse(layout);assert.ok(l.width<=width,'horizontal overflow '+layout);
  assert.ok(l.cards.every(c=>c.left>=-1&&c.right<=width+1),'card clipping '+layout);
  assert.ok(l.controls.length&&l.controls.every(h=>h>=44),'small touch control '+layout);
  console.log('LAYOUT_PASS viewport='+width+' document='+l.width+' visibleButtons='+l.controls.length);
 };
 const navigate=async(width,scenario='')=>{
  await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true,screenWidth:width,screenHeight:844});
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await cdp('Page.navigate',{url:origin+'/?scenario='+scenario});
  for(let i=0;i<100;i++){if(await evaluate('document.documentElement?.dataset.c1Mounted==="true" && location.search.includes('+JSON.stringify(scenario)+')'))return;await wait(100);}
  throw Error('TEST page did not mount');
 };
 const click=async selector=>assert.equal(await evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)});if(!b||b.disabled)return false; b.click();return true;})()`),true,selector);
 const attr=async(selector,name)=>evaluate(`document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(name)})`);
 const tasksel=(p,code)=>`[data-task][data-point="${p}"][data-code="${code}"]`;
 const status=async(p,code)=>attr(tasksel(p,code),'data-status');
 const screenshot=async(name,selector=null)=>{
  await cdp('Runtime.evaluate',{expression:selector?
   `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'start'})`:'window.scrollTo(0,0)'});
  await wait(80);
  const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  await writeFile(join(output,name),Buffer.from(shot.data,'base64'));
 };
 await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable');
 await navigate(375);
 assert.equal(await attr('.c1-a1','data-next-point'),'WASH-02');
 assert.equal(await status('WASH-01','sewer'),'BLOCKED');assert.equal(await status('WASH-02','sewer'),'READY');
 assert.match(await evaluate('document.querySelector(".c1-panel").innerText'),/Материалы: Нет на тестовом фронте/);
 await inspect(375);await screenshot('c1-375-initial.png');
 await screenshot('c1-375-fronts.png','[data-front="WASH-01/rough"]');
 await click(tasksel('WASH-02','sewer')+' button');
 assert.equal(await status('WASH-02','sewer'),'DONE');assert.equal(await status('WASH-02','sewerQC'),'READY');
 assert.equal(await status('WASH-01','sewer'),'BLOCKED');
 await click('[data-front="WASH-01/rough"] > summary');
 await click('[data-front="WASH-01/rough"] [data-condition="materials"] button');
 assert.equal(await attr('[data-front="WASH-01/rough"] > summary .c1-state','data-state'),'READY');
 assert.equal(await status('WASH-01','sewer'),'BLOCKED'); // preparation not automatically completed
 await click('.c1-panel details.c1-section > summary'); // point details
 await click('[data-c1-action="revise"]');
 assert.match(await evaluate('document.querySelector(".c1-panel").innerText'),/620 мм/);
 assert.equal(await status('WASH-02','sewer'),'BLOCKED');
 assert.match(await evaluate('document.querySelector('+JSON.stringify(tasksel('WASH-02','sewer'))+').innerText'),/Предыдущий факт сохранён/);
 assert.equal(await attr('[data-front="WASH-01/rough"] > summary .c1-state','data-state'),'READY');
 await inspect(375);await screenshot('c1-375-recheck.png', tasksel('WASH-02','sewer'));
 await navigate(390,'rough-accepted');
 assert.equal(await status('ORDER','roughHandover'),'DONE');
 assert.equal(await status('WASH-01','finish'),'BLOCKED');
 assert.equal(await status('ORDER','finalHandover'),'BLOCKED');
 await click('[data-stage="finish"] > summary');
 await click('[data-front="WASH-02/finish"] > summary');
 for(const condition of ['agreement','access','place','materials','tools','conflicts'])await click('[data-front="WASH-02/finish"] [data-condition="'+condition+'"] button');
 assert.equal(await status('WASH-02','finish'),'READY');
 assert.equal(await status('WASH-01','finish'),'BLOCKED');
 await inspect(390);await screenshot('c1-390-finish.png','[data-stage="finish"]');
 await click(tasksel('WASH-02','finish')+' button');
 assert.equal(await status('WASH-02','finish'),'DONE');assert.equal(await status('ORDER','roughHandover'),'DONE');
 assert.equal(await status('ORDER','finalHandover'),'BLOCKED');
 assert.equal(exceptions.length,0,JSON.stringify(exceptions));
 assert.ok(network.every(x=>x.startsWith(origin+'/')||x==='about:blank'),JSON.stringify(network));
 assert.ok(requests.every(r=>r.method==='GET'&&(allowed.has(r.path)||['/','/favicon.ico'].includes(r.path))),JSON.stringify(requests));
 assert.deepEqual(errors,[]);
 console.log('C1_A_CHROMIUM_PASS 375px/390px; isolated order card, independent front, recheck, rough/finish, no API calls or writes');
}finally{
 ws?.close();browser.kill('SIGTERM');await new Promise(resolve=>server.close(resolve));
 await wait(300);await rm(profile,{recursive:true,force:true,maxRetries:3});
}
