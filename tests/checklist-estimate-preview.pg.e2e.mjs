// Local PG17, synthetic owner, working-mode server with C1 writer disabled.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {Pool} from 'pg';
import {assertC1BUrl} from '../checklist-c1-persistence.mjs';
import {seedBaseline,oldRows} from './fixtures/c1c-seed.mjs';
const connection=process.env.C1B_TEST_DATABASE_URL,target=assertC1BUrl(connection);
assert.equal(target,'vbos_checklist_c1b_ci');
const pool=new Pool({connectionString:connection,ssl:false,max:4});
const origin='http://127.0.0.1:34373',login='c1c-test-owner',password=randomBytes(22).toString('hex'),claim=randomBytes(20).toString('hex');
let server,browser,ctx;
try{
 await seedBaseline(pool,target);
 let output='';
 server=spawn(process.execPath,['server.mjs'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:connection,COOKIE_KEY:randomBytes(48).toString('hex'),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34373',ALLOWED_ORIGIN:origin},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',d=>output+=d);server.stderr.on('data',d=>output+=d);
 for(let i=0;i<160;i++){if(server.exitCode!==null)throw Error(output);try{if((await fetch(origin+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.doesNotMatch(output,/C1C_SERVER_GUARD_PASS/);
 const setup=await fetch(origin+'/api/setup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({login,password,claimCode:claim})});assert.equal(setup.status,201,await setup.text());
 assert.equal((await fetch(origin+'/checklist-c1-preview')).status,401);
 for(const route of ['/checklist-estimate-preview.mjs','/checklist-estimate-execution-view.mjs','/checklist-c1-estimate-execution.mjs','/public/checklist-estimate-plan.mjs'])assert.equal((await fetch(origin+route)).status,404);
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 ctx=await browser.newContext({viewport:{width:375,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 assert.equal((await ctx.request.post(origin+'/api/login',{headers:{Origin:origin},data:{login,password}})).status(),200);
 assert.equal((await ctx.request.post(origin+'/checklist-c1-preview',{headers:{Origin:origin},data:{}})).status(),405);
 const before=await oldRows(pool);
 const p=await ctx.newPage(),requests=[],errors=[];p.on('request',r=>requests.push(r.url()));p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(10000);
 const page=await p.goto(origin+'/checklist-c1-preview?utm_source=chatgpt.com');assert.equal(page.status(),200);assert.match(page.headers()['content-security-policy'],/connect-src 'none'; form-action 'none'/);
 await p.getByText('Работы: 0 / 6',{exact:false}).waitFor();
 const panel=p.locator('[data-execution-panel]');assert.equal(await panel.locator('[data-execution-agreement]').count(),3);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 const first=panel.locator('[data-execution-open="area:area-0"]');
 await first.locator('[data-execution-open="agreements:area-0"] > summary').click();
 await first.locator('[data-execution-open="agreement:area-0-agreement-1"] summary').click();
 const form=first.locator('[data-execution-agreement="area-0-agreement-1"]');
 await form.locator('[name=sop]').uncheck();
 await form.locator('[name=side]').selectOption('left');
 await form.locator('[name=offsetCm]').fill('25');
 await form.locator('[name=waterHeightCm]').fill('65');
 await form.locator('[name=sewerHeightCm]').fill('50');
 await form.getByRole('button',{name:'Согласовать'}).click();
 await first.getByText('Согласование · 1/1',{exact:true}).waitFor();assert.equal(await form.locator('[name=offsetCm]').inputValue(),'25');
 await first.locator('[data-execution-open="materials:area-0"] summary').click();await first.getByText('Труба Ø20 · 4.000 м',{exact:true}).waitFor();
 await panel.locator('[data-execution-open="front:area-0/rough"] summary').click();
 const front=panel.locator('[data-execution-open="front:area-0/rough"]');
 for(const condition of ['scope','agreement','access','place','materials','tools','conflicts','utilities','responsible','evidence','schedule','departure','onsite']){
 const f=front.locator('[data-front-fields="area-0/rough|'+condition+'"]');
 if(condition==='scope'){await f.locator('[name=section]').fill('Кухня');await f.locator('[name=duration]').fill('2 часа');await f.locator('[name=enough]').check();}
 if(condition==='evidence'){await f.locator('[name=evidence]').fill('test-photo');await f.locator('[name=written]').check();await f.locator('[name=current]').check();}
 if(condition==='schedule')await f.locator('[name=startDate]').fill(new Date().toISOString().slice(0,10));
 const c=f.locator('[data-execution-action=front]');await c.check();await c.waitFor({state:'visible'});assert.equal(await c.isChecked(),true);
 }
 await front.getByText('Готовность · черновые · Готов',{exact:true}).waitFor();
 const task=first.locator('[data-execution-task][data-execution-status=READY]').filter({hasText:'Мойка · Монтаж воды'}).first();
 await task.locator('[data-execution-action=complete]').click();
 await p.getByText('Работы: 1 / 6',{exact:false}).waitFor();
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await p.reload();await p.getByText('Работы: 0 / 6',{exact:false}).waitFor();
 assert.deepEqual(errors,[]);assert.ok(requests.every(u=>!new URL(u).pathname.startsWith('/api/')),JSON.stringify(requests));
 assert.deepEqual(await oldRows(pool),before);
 assert.equal((await pool.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'mvp_checklist_c1_%'")).rows[0].n,0);
 console.log('C1_ESTIMATE_HOSTED_PREVIEW_PHONE_375_390_AUTH_CSP_AGREEMENT_MATERIALS_COMPLETE_RESET_NO_DB_WRITES_PASS');
}finally{await ctx?.close();await browser?.close();if(server&&server.exitCode===null){const ended=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await ended;}await pool.end();}
