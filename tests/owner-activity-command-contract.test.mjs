import test from 'node:test';import assert from 'node:assert/strict';import {normalizeOwnerActivityCommand} from '../owner-activity-command-contract.mjs';
const id='11111111-2222-4222-8222-111111111111';
test('owner activity supports now start, now stop and explicit update only',()=>{
 assert.deepEqual(normalizeOwnerActivityCommand({operation:'start',activityClass:'ORGANIZATION',summary:'  Admin  '}),{operation:'start',activityClass:'ORGANIZATION',summary:'Admin',notes:''});
 assert.deepEqual(normalizeOwnerActivityCommand({operation:'stop',id,revision:1}),{operation:'stop',id,revision:1});
 assert.deepEqual(normalizeOwnerActivityCommand({operation:'update',id,revision:2,activityClass:'BUSINESS_SYSTEM',summary:'System',notes:'',startTime:'2026-12-28T12:00',endTime:null}),{operation:'update',id,revision:2,activityClass:'BUSINESS_SYSTEM',summary:'System',notes:'',startTime:'2026-12-28T12:00'});
});
test('archive, extra fields, invalid local date, guessed or missing revision blocked',()=>{
 for(const value of [{operation:'archive',id,revision:1},{operation:'stop',id},{operation:'start',activityClass:'ORGANIZATION',startTime:'2026-02-30T09:00'},{operation:'start',activityClass:'ORGANIZATION',orderId:id},{operation:'update',id,revision:1,activityClass:'ORGANIZATION',startTime:'2026-12-29T09:00'}])assert.throws(()=>normalizeOwnerActivityCommand(value));
});

test('lead linkage is explicit, canonical and limited to start/update',()=>{
 assert.equal(normalizeOwnerActivityCommand({operation:'start',activityClass:'ORGANIZATION',leadId:id,summary:'Осмотр'}).leadId,id);
 const correction={operation:'update',id,revision:2,activityClass:'ORGANIZATION',summary:'Замеры',notes:'',startTime:'2026-12-29T09:00'};
 assert.equal(normalizeOwnerActivityCommand({...correction,leadId:null}).leadId,null);
 assert.equal(normalizeOwnerActivityCommand({...correction,leadId:id}).leadId,id);
 assert.throws(()=>normalizeOwnerActivityCommand({operation:'stop',id,revision:1,leadId:id}));
 assert.throws(()=>normalizeOwnerActivityCommand({operation:'start',activityClass:'ORGANIZATION',leadId:'guessed'}));
 assert.throws(()=>normalizeOwnerActivityCommand({operation:'start',activityClass:'ORGANIZATION',leadId:null}));
});
