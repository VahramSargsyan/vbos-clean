import test from 'node:test';
import assert from 'node:assert/strict';
import {heatingRowMarkup,heatingDraftMarkup,readHeatingDraftForm,heatingResultMarkup} from '../public/estimate-heating-view.mjs';
import {calculateHeatingDraft} from '../public/estimate-heating-draft.mjs';
const fields=values=>({querySelector(sel){const name=/name="([^"]+)"/.exec(sel)?.[1];return Object.hasOwn(values,name)?{value:values[name]}:null;}});
const form=(values,lists)=>({...fields(values),querySelectorAll(sel){return (lists[/data-heat-row="([^"]+)"/.exec(sel)?.[1]]||[]).map(fields);}});
test('heating preview captures separate device variants, mixed routes and two collectors',()=>{
 const f=form({tariff:'ECONOM',floorMeters:'75,5',risers:'1'},{device:[{cardKey:'BAXI',quantity:'1',valves:'metal',mount:'external',position:'last'},{cardKey:'SEC',quantity:'2',valves:'ppr',mount:'hidden',position:'last'},{cardKey:'PS',quantity:'1',valves:'ppr',mount:'external',position:'middle'}],route:[{diameter:'20',mount:'external',meters:'10',corners90:'2',corners45:'1',beams:'2'},{diameter:'32',mount:'hidden',meters:'30',corners90:'0',corners45:'0',beams:'0'}],collector:[{outlets:'5'},{outlets:'8'}]});
 const data=readHeatingDraftForm(f),result=calculateHeatingDraft(data);
 assert.equal(data.devices.length,3);assert.equal(data.routes.length,2);assert.equal(data.collectors.length,2);
 assert.equal(result.laborAMD,190300);assert.equal(result.transferAllowed,false);
 assert.match(heatingResultMarkup(result),/190\s300 AMD/);
 assert.match(heatingResultMarkup(result),/Стоимость материалов не рассчитана/);
});
test('zero values accepted, bad counts rejected, preview never creates a transfer control',()=>{
 const f=form({tariff:'STANDARD',floorMeters:'0',risers:'0'},{});
 assert.equal(calculateHeatingDraft(readHeatingDraftForm(f)).laborAMD,0);
 assert.throws(()=>readHeatingDraftForm(form({tariff:'ECONOM',floorMeters:'0',risers:''},{})),/HEATING_COUNT_INVALID/);
 assert.throws(()=>readHeatingDraftForm(form({tariff:'ECONOM',floorMeters:'0',risers:'1.5'},{})),/HEATING_COUNT_INVALID/);
 assert.doesNotMatch(heatingDraftMarkup(),/data-pw-add|estimate_save/);
 assert.throws(()=>heatingResultMarkup({status:'DRAFT_ONLY',transferAllowed:true}),/HEATING_RESULT_INVALID/);
});
test('all agreed input selectors are present and unknown row kinds fail closed',()=>{
 assert.match(heatingRowMarkup('device'),/SECL/);
 assert.match(heatingRowMarkup('route'),/Ø32/);
 assert.match(heatingRowMarkup('route'),/corners45/);
 assert.match(heatingRowMarkup('collector'),/outlets/);
 assert.throws(()=>heatingRowMarkup('other'),/HEATING_ROW_KIND/);
});
