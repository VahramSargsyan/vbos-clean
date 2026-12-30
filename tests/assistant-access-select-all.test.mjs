import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
test('select all is explicit, tri-state, and does not submit an additional permission',()=>{
 const html=readFileSync(new URL('../public/assistant-access.html',import.meta.url),'utf8');
 assert.match(html,/<input type="checkbox" id="select-all-scopes">/);
 const scopes=[...html.matchAll(/name="scope" value="([^"]+)"/g)].map(x=>x[1]);
 const elements=Object.fromEntries(['status','enable','revoke','select-all-scopes','grant'].map(k=>[k,{checked:false,indeterminate:false,events:{},addEventListener(event,fn){this.events[event]=fn},elements:{password:{value:''}}}]));
 const boxes=scopes.map(x=>({value:x,checked:false,events:{},addEventListener(event,fn){this.events[event]=fn}}));
 elements.grant.querySelectorAll=()=>boxes;
 vm.runInNewContext(readFileSync(new URL('../public/assistant-access.js',import.meta.url),'utf8'),{document:{getElementById:k=>elements[k]},fetch:async()=>({ok:true,json:async()=>({configured:true,grant:null})})});
 const all=elements['select-all-scopes'];assert.equal(all.checked,false);
 all.checked=true;all.events.change();assert.ok(boxes.every(x=>x.checked));assert.equal(all.indeterminate,false);
 boxes[0].checked=false;boxes[0].events.change();assert.equal(all.checked,false);assert.equal(all.indeterminate,true);
 all.checked=true;all.events.change();assert.ok(boxes.every(x=>x.checked));all.checked=false;all.events.change();assert.ok(boxes.every(x=>!x.checked));assert.equal(all.indeterminate,false);
});
