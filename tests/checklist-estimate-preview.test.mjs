import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createEstimatePreviewApi,previewPath,dailyMaterials,dailyTaskState} from '../public/checklist-estimate-preview.mjs';
test('one day: common preparation for two rooms; one agreement button preserves exceptions; no work before confirmation',async()=>{
 const api=createEstimatePreviewApi(),key=randomUUID();let r=(await api(previewPath+'/generate',{key})).result;
 const initial=r;assert.equal(r.run.areas.length,2);assert.equal(r.run.tasks.filter(t=>t.kind==='WORK').length,18);
 assert.equal(Object.keys(r.run.approvals).length,10);assert.equal(r.run.omitted.length,0);
 const push=async event=>{r=(await api(previewPath+'/command',{key:randomUUID(),runId:r.runId,event:{...event,expectedRevision:r.revision}})).result;return r;};
 const first=r.run.areas[0].approvalIds[0],tasks=r.run.tasks.filter(t=>t.kind==='WORK'&&t.phase==='rough'),work=tasks[0];
 await assert.rejects(push({type:'complete',taskId:work.id}),/TASK_NOT_READY/);
 await push({type:'revisePoint',pointId:first,agreement:{mode:'CUSTOM',side:'left',offsetCm:25,waterHeightCm:65,sewerHeightCm:50}});
 await push({type:'bulkAgreement',confirm:true});assert.equal(r.run.approvals[first].decision.value.offsetCm,25);
 assert.ok(Object.values(r.run.approvals).every(x=>x.decision));
 await push({type:'plan',ids:tasks.map(t=>t.id)});
 const materials=dailyMaterials(r.run);assert.equal(materials.rows.find(x=>x.name==='Труба Ø20').quantity,24);
 assert.equal(materials.rows.find(x=>x.name==='Угольник Ø50 45°').quantity,12);assert.equal(materials.rows.length,4);assert.equal(materials.partial.length,0);
 await assert.rejects(push({type:'prepare',key:'arrival',value:true}),/PREPARATION_REQUIRED/);
 for(const key of ['front','materials','tools','arrival'])await push({type:'prepare',key,value:true});
 assert.equal(tasks.filter(t=>dailyTaskState(r.run,r.run.tasks.find(x=>x.id===t.id)).state==='READY').length,13);
 await push({type:'complete',taskId:work.id});assert.equal(r.run.tasks.find(t=>t.id===work.id).status,'DONE');
 const bath=tasks.find(t=>t.pointId==='area-1');await push({type:'complete',taskId:bath.id});
 assert.equal(r.run.tasks.filter(t=>t.kind==='WORK'&&t.status==='DONE').length,2);
 assert.deepEqual(r.run.day.checks,{front:true,materials:true,tools:true,arrival:true});
 await push({type:'newDay',date:'2026-12-26'});assert.equal(r.run.day.taskIds.length,0);assert.equal(r.run.tasks.filter(t=>t.kind==='WORK'&&t.status==='DONE').length,2);
 assert.deepEqual((await api(previewPath+'/generate',{key})).result,initial);
 await assert.rejects(api('/api/estimates/save',{key:randomUUID()}),/CHECKLIST_PREVIEW_SCOPE/);
 assert.equal((await createEstimatePreviewApi()(previewPath)).result,null);
});
test('selected single fixture does not require unrelated agreements; partial system explicitly flagged',async()=>{
 const api=createEstimatePreviewApi();let r=(await api(previewPath+'/generate',{key:randomUUID()})).result;
 const push=async event=>{r=(await api(previewPath+'/command',{key:randomUUID(),runId:r.runId,event:{...event,expectedRevision:r.revision}})).result;};
 const t=r.run.tasks.find(x=>x.kind==='WORK'&&x.stage==='water');
 await push({type:'plan',ids:[t.id]});assert.ok(dailyMaterials(r.run).partial.length);
 await push({type:'revisePoint',pointId:t.approvalIds[0],agreement:{mode:'SOP'}});
 for(const key of ['front','materials','tools','arrival'])await push({type:'prepare',key,value:true});
 await push({type:'complete',taskId:t.id});assert.equal(r.run.tasks.find(x=>x.id===t.id).status,'DONE');assert.ok(Object.values(r.run.approvals).some(a=>!a.decision));
 const t2=r.run.tasks.find(x=>x.kind==='WORK'&&x.pointId!==t.pointId);
 await push({type:'plan',ids:[t.id,t2.id]});assert.equal(r.run.day.checks.arrival,false);
});
test('new preview modules owner-scoped and no network/storage calls',()=>{
 for(const file of ['public/checklist-estimate-preview.mjs','public/checklist-estimate-execution-view.mjs','checklist-c1-estimate-execution.mjs','public/checklist-estimate-plan.mjs']){
 const src=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 assert.doesNotMatch(src,/\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|sendBeacon)\s*[.(]/);}
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const map=server.split('const checklistPreviewFiles={')[1].split('};')[0];
 for(const route of ['/checklist-estimate-preview.mjs','/checklist-estimate-execution-view.mjs','/checklist-c1-estimate-execution.mjs','/public/checklist-estimate-plan.mjs'])assert.ok(map.includes(route));
 assert.match(server,/connect-src 'none'; form-action 'none'/);
 assert.match(readFileSync(new URL('../public/checklist-c1-preview.html',import.meta.url),'utf8'),/src="\/checklist-estimate-preview.mjs"/);
});
