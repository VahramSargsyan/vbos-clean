import {test} from 'node:test';
import assert from 'node:assert/strict';
import {poolConfig,verifyRuntimeRole,ROLE_SQL} from './runtime-config.mjs';
const db='aigw01_proof_test';const u='postgresql://aigw01_proof_runtime:synthetic-placeholder@localhost/'+db;
const config={AI_PROOF_DATABASE_URL:u,AI_PROOF_EXPECTED_DB:db,AI_PROOF_SIGNING_KEY:'a'.repeat(64)};
test('hosted preflight rejects other DBs, roles and URL overrides; TLS remains strict',()=>{
 const p=poolConfig(config);assert.equal(p.ssl.rejectUnauthorized,true);assert.match(p.options,/default_transaction_read_only=on/);
 for(const patch of [{AI_PROOF_DATABASE_URL:u+'?sslmode=disable'},{AI_PROOF_DATABASE_URL:u.replace('aigw01_proof_runtime','postgres')},{AI_PROOF_EXPECTED_DB:'vbos_mvp_clean'},{AI_PROOF_DATABASE_URL:u.replace('synthetic-placeholder@','@')},{AI_PROOF_SIGNING_KEY:'bad'}])assert.throws(()=>poolConfig({...config,...patch}));
});
test('runtime startup role preflight fails closed',async()=>{
 await verifyRuntimeRole({query:async q=>{assert.equal(q.text,ROLE_SQL);return {rowCount:1,rows:[{allowed:true}]};}});
 for(const r of [{rowCount:0,rows:[]},{rowCount:1,rows:[{allowed:false}]},{rowCount:1,rows:[{allowed:null}]}])await assert.rejects(verifyRuntimeRole({query:async()=>r}));
 await assert.rejects(verifyRuntimeRole({query:async()=>{throw Error('unavailable');}}));
});
