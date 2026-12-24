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

test('C1 simplification shares explicit object conditions and agreement without losing immutable history',async()=>{
 const api=createPreviewApi(),gen=await api(path+'/generate',{key:randomUUID()});
 let r=gen.result;
 const cmd=async(event,key=randomUUID())=>{
  const out=await api(path+'/command',{key,runId:r.runId,event:{expectedRevision:r.revision,reason:'TEST',...event}});
  r=out.result;return r;
 };
 await cmd({type:'sharedFront',condition:'tools',state:'READY'});
 assert.equal(r.revision,4);
 assert.ok(Object.values(r.run.fronts).every(f=>f.conditions.tools.state==='READY'));
 assert.equal(r.run.history.filter(h=>h.diff.condition==='tools').length,4);
 await cmd({type:'sharedFront',condition:'tools',state:'READY'});
 assert.equal(r.revision,4,'no redundant event');
 await cmd({type:'sharedFront',condition:'responsible',state:'READY'});
 await cmd({type:'pointAgreement',pointId:'WASH-02'});
 assert.equal(r.revision,11);
 assert.equal(r.run.fronts['WASH-01/rough'].conditions.agreement.state,'UNKNOWN');
 assert.equal(r.run.fronts['WASH-02/rough'].conditions.agreement.state,'READY');
 assert.equal(r.run.fronts['WASH-02/finish'].conditions.agreement.state,'READY');
 assert.equal(r.run.tasks.find(t=>t.pointId==='WASH-02'&&t.code==='agreement').status,'DONE');
 const before=r;
 await assert.rejects(cmd({type:'sharedFront',condition:'materials',state:'READY'}),/INVALID_FRONT_CONDITION/);
 assert.deepEqual((await api(path)).result,before);
 await cmd({type:'revisePoint',pointId:'WASH-02',parameter:{value:620,unit:'мм',basis:'TEST'}});
 assert.equal(r.run.fronts['WASH-01/rough'].conditions.tools.state,'READY');
 assert.equal(r.run.fronts['WASH-02/rough'].conditions.tools.state,'UNKNOWN');
 await cmd({type:'sharedFront',condition:'tools',state:'READY'});
 assert.equal(r.revision,14,'only two affected fronts reconfirmed');
 assert.equal((await api(path+'?revision=11')).result.run.points['WASH-02'].parameter.value,570);
});
