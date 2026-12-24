// Actual touch-size Chromium against the existing preview, no business writer.
import assert from 'node:assert/strict';
export async function exerciseSimplePreview(b){
 const sel=(p,phase,k)=>'[data-front="'+p+'/'+phase+'"] [data-condition="'+k+'"]';
 const field=(p,phase,k,attr)=>sel(p,phase,k)+' ['+attr+']';
 const set=async(selector,value)=>b.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing input');for(let p=e;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;if(e.type==='checkbox')e.checked=${JSON.stringify(value)};else e.value=${JSON.stringify(value)};return true;})()`);
 const get=(selector,prop='value')=>b.evaluate('document.querySelector('+JSON.stringify(selector)+')?.'+prop);
 const group=async(action,id,delta)=>{
  await b.ready();const n=await b.rev();
  await b.click('[data-c1-action="'+action+'"][data-id="'+id+'"]');await b.waitRev(n+delta);
 };
 const failed=async(selector,word)=>{
  const n=await b.rev();await b.click(selector);
  await b.until('!!document.querySelector("[role=alert][data-c1-message]")&&!document.querySelector("[data-c1-loading]")');
  assert.equal(await b.rev(),n);
  assert.match(await b.evaluate('document.querySelector("[data-c1-message]").innerText'),word);
 };
 const k='WASH-01',v='WASH-02',phase='rough';
 await b.until('!!document.querySelector("[data-checklist-preview] [data-c1-empty]")');
 await b.click('[data-c1-action="generate"]');await b.waitRev(0);
 assert.equal(await b.evaluate('document.querySelectorAll("[data-c1-action=shared]").length'),2);
 assert.equal(await b.evaluate('document.querySelectorAll("[data-condition=tools],[data-condition=responsible],[data-condition=agreement]").length'),0);
 await group('shared','tools|READY',4);await group('shared','responsible|READY',4);
 await group('agree',k,3);await group('agree',v,3);
 await set('[data-front="'+k+'/rough"] [data-local-reason]','Нет переходника');
 await b.front(k,phase,'materials','NOT_READY');
 assert.match(await b.evaluate('document.querySelector('+JSON.stringify('[data-front="WASH-01/rough"] .c1-blocked')+').innerText'),/Материалы.*Нет переходника/);
 // The bathroom remains independent. Invalid scope submission preserves all typed fields,
 // including an unrelated evidence draft in the same front and a kitchen comment.
 const scopeAttr=a=>field(v,phase,'scope',a),evAttr=a=>field(v,phase,'evidence',a);
 assert.match(await get(scopeAttr('data-scope-section')),/Ванная/);
 await set(scopeAttr('data-scope-duration'),'1 день');
 await set(scopeAttr('data-scope-enough'),true);
 await set(evAttr('data-front-evidence'),'test-photo-02');
 await set(evAttr('data-front-written'),true);
 await failed(sel(v,phase,'scope')+' [data-c1-action=front][data-id="'+v+'/rough|scope|READY"]',/масштаб/);
 assert.equal(await get(scopeAttr('data-scope-duration')),'1 день');
 assert.equal(await get(scopeAttr('data-scope-enough'),'checked'),true);
 assert.equal(await get(evAttr('data-front-evidence')),'test-photo-02');
 assert.equal(await get(evAttr('data-front-written'),'checked'),true);
 assert.equal(await get('[data-front="'+k+'/rough"] [data-local-reason]'),'Нет переходника');
 await set(scopeAttr('data-scope-scale'),'SMALL');await b.front(v,phase,'scope');
 for(const c of ['access','place','materials','conflicts','utilities'])await b.front(v,phase,c);
 await failed(sel(v,phase,'evidence')+' [data-c1-action=front][data-id="'+v+'/rough|evidence|READY"]',/фото\/видео/);
 assert.equal(await get(evAttr('data-front-evidence')),'test-photo-02');
 assert.equal(await get(evAttr('data-front-written'),'checked'),true);
 await set(evAttr('data-front-current'),true);await b.front(v,phase,'evidence');
 await set(field(v,phase,'schedule','data-front-start'),new Date().toISOString().slice(0,10));
 await b.front(v,phase,'schedule');await b.front(v,phase,'departure');await b.front(v,phase,'onsite');
 await b.complete(v,'bindings');await b.complete(v,'route');await b.complete(v,'sewer');await b.complete(v,'sewerQC');
 assert.equal(await b.status(v,'sewer'),'DONE');assert.equal(await b.status(k,'sewer'),'BLOCKED');
 assert.equal(await b.status(v,'sewerQC'),'DONE');
 await b.layout(375);await b.shot('c1-simplification-375');
 await b.setWidth(390);await b.layout(390);
 const n=await b.rev();
 await b.act('[data-c1-action="revise"][data-id="'+k+'"]');
 assert.equal(await b.status(v,'sewer'),'DONE');assert.equal(await b.status(k,'sewer'),'BLOCKED');
 await group('shared','tools|READY',2);
 assert.equal(await b.rev(),n+3);
 assert.equal(await b.status(v,'sewer'),'DONE');assert.equal(await get(evAttr('data-front-evidence')),'test-photo-02');
 await b.click('[data-c1-action=history][data-id="0"]');
 await b.until('!!document.querySelector("[data-open=historical]")');
 assert.match(await b.evaluate('document.querySelector("[data-open=historical]").innerText'),/570/);
 console.log('C1_SIMPLIFICATION_BROWSER_PASS SHARED_ONCE=PASS DRAFT_ON_ERROR=PASS SPECIFIC_BLOCKER=PASS INDEPENDENT_WORK=PASS HISTORY=PASS CHROMIUM=375,390');
}
