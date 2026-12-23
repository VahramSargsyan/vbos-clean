import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createPreviewApi,previewOrderId} from '../public/checklist-c1-preview.mjs';
const path='/api/checklist-c1/orders/'+previewOrderId;
test('C1 preview uses qualified six-work model, memory only, history and reset',async()=>{
 const api=createPreviewApi(),key=randomUUID(),initial=await api(path+'/generate',{key});
 assert.equal(initial.result.run.tasks.filter(t=>t.kind==='WORK').length,6);
 assert.equal(initial.result.run.tasks.filter(t=>t.kind==='WORK').reduce((n,t)=>n+t.quantity,0),8);
 assert.deepEqual(await api(path+'/generate',{key}),initial);
 const q={key:randomUUID(),runId:initial.result.runId,event:{type:'revisePoint',pointId:'WASH-01',parameter:{value:620,unit:'мм',basis:'TEST'},expectedRevision:0,reason:'TEST'}};
 const changed=await api(path+'/command',q);
 assert.equal(changed.result.revision,1);
 assert.equal(changed.result.run.points['WASH-01'].parameter.value,620);
 assert.equal(changed.result.run.points['WASH-02'].parameter.value,570);
 assert.deepEqual(await api(path+'/command',q),changed);
 assert.equal((await api(path+'?revision=0')).result.run.points['WASH-01'].parameter.value,570);
 await assert.rejects(api('/api/estimates/save',{key:randomUUID()}),/CHECKLIST_PREVIEW_SCOPE/);
 await assert.rejects(api(path+'/command',{...q,key:randomUUID()}),/STALE_RUN_REVISION/);
 assert.equal((await createPreviewApi()(path)).result,null);
});
test('preview code has no network/storage writer, scoped server route and restrictive CSP',()=>{
 const src=readFileSync(new URL('../public/checklist-c1-preview.mjs',import.meta.url),'utf8'),
 server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(src,/\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|sendBeacon)\s*[.(]/);
 assert.match(server,/if\(!sessionValid\(req\)\)throw new AppError\(pathname\.startsWith\('\/checklist-c1-preview'\)\?401:404,'Войди в приложение\.'\);\n\s+res\.setHeader\('Content-Security-Policy',".*connect-src 'none'; form-action 'none'/);
 assert.match(server,/if\(!checklistTest\)throw new AppError\(404/);
});
