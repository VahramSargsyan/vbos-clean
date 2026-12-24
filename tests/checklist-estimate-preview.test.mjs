import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createEstimatePreviewApi,previewPath} from '../public/checklist-estimate-preview.mjs';
import {planTaskState} from '../checklist-c1-estimate-execution.mjs';
test('estimate preview uses both rooms, exact quantities and independent approvals; memory only',async()=>{
 const api=createEstimatePreviewApi(),key=randomUUID();let r=(await api(previewPath+'/generate',{key})).result;
 const initial=r;assert.equal(r.run.areas.length,2);assert.equal(r.run.tasks.filter(t=>t.kind==='WORK').length,18);
 assert.equal(Object.keys(r.run.approvals).length,10);assert.equal(r.run.omitted.length,0);
 assert.deepEqual(r.run.areas.map(a=>a.materials.map(m=>m.quantity)),[['16.000','8.000'],['8.000','4.000']]);
 const push=async event=>{r=(await api(previewPath+'/command',{key:randomUUID(),runId:r.runId,event:{...event,expectedRevision:r.revision,reason:'TEST'}})).result;return r;};
 const first=r.run.areas[0].approvalIds[0],work=r.run.tasks.find(t=>t.kind==='WORK'&&t.pointId==='area-0'&&t.stage==='water');
 await assert.rejects(push({type:'complete',taskId:work.id}),/TASK_NOT_READY/);
 await push({type:'revisePoint',pointId:first,agreement:{mode:'CUSTOM',side:'left',offsetCm:25,waterHeightCm:65,sewerHeightCm:50}});
 assert.equal(r.run.approvals[first].decision.value.offsetCm,25);
 assert.equal(r.run.approvals[r.run.areas[1].approvalIds[0]].decision,null);
 for(const id of r.run.areas[0].approvalIds.slice(1)){const a=r.run.approvals[id];await push({type:'revisePoint',pointId:id,agreement:a.kind==='SCOPE'?{mode:'SCOPE',note:'TEST route'}:{mode:'SOP'}});}
 for(const condition of ['scope','agreement','access','place','materials','tools','conflicts','utilities','responsible','evidence','schedule','departure','onsite']){
 const extra=condition==='scope'?{scope:{scale:'SMALL',section:'Кухня',expectedDuration:'2 часа',sufficient:true}}:condition==='evidence'?{evidenceRef:'synthetic:demo',written:true,currentArea:true}:condition==='schedule'?{startDate:new Date().toISOString().slice(0,10)}:{};
 await push({type:'front',frontId:'area-0/rough',condition,state:'READY',...extra});}
 assert.equal(planTaskState(r.run,work.id).state,'READY');
 await push({type:'complete',taskId:work.id});
 assert.equal(planTaskState(r.run,work.id).state,'DONE');
 assert.equal(r.run.tasks.filter(t=>t.kind==='WORK'&&t.status==='DONE').length,1);
 assert.deepEqual((await api(previewPath+'/generate',{key})).result,initial);
 await assert.rejects(api('/api/estimates/save',{key:randomUUID()}),/CHECKLIST_PREVIEW_SCOPE/);
 assert.equal((await createEstimatePreviewApi()(previewPath)).result,null);
});
test('all new preview modules owner-scoped and no network/storage calls',()=>{
 for(const file of ['public/checklist-estimate-preview.mjs','public/checklist-estimate-execution-view.mjs','checklist-c1-estimate-execution.mjs','public/checklist-estimate-plan.mjs']){
 const src=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 assert.doesNotMatch(src,/\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|sendBeacon)\s*[.(]/);}
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const map=server.split('const checklistPreviewFiles={')[1].split('};')[0];
 for(const route of ['/checklist-estimate-preview.mjs','/checklist-estimate-execution-view.mjs','/checklist-c1-estimate-execution.mjs','/public/checklist-estimate-plan.mjs'])assert.ok(map.includes(route));
 assert.match(server,/connect-src 'none'; form-action 'none'/);
 assert.match(readFileSync(new URL('../public/checklist-c1-preview.html',import.meta.url),'utf8'),/src="\/checklist-estimate-preview.mjs"/);
});
