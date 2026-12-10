import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,createPublicKey} from 'node:crypto';
import {CARD,digest,receiptSigner,receiptDiagnosticPublicKey,verifyBoundReceipt} from '../isolated-command-engine.mjs';

const config={environment:'AI01_CRM_TEST',database:'vbos_ai01_crm_test',role:'vbos_ai01_runtime',installation:'96fe48b3-1310-41bc-9e84-ebdec2858126',signingKey:'42'.repeat(32)};
const env={RENDER_SERVICE_ID:'srv-dc98njrrjlhs73bjpn5g',ICE_TEST_ENABLED:'false',ICE_TEST_START_MS:'0',ICE_TEST_END_MS:'0',NEON_DIRECT_TEST_ENABLED:'false'};
const expected={requestKey:'54fe1f20-f73a-4ca8-9698-26fdd3191210',contractVersion:1,operation:'client_create',payloadDigest:digest({contractVersion:1,operation:'client_create',payload:CARD}),businessInstallation:config.installation,queueInstallation:'5ffaa1e0-cc2f-4929-a8b0-1006fd2aab69'};
const signer=receiptSigner(config.signingKey);
const body={version:1,...expected,keyId:signer.keyId,state:'committed',result:{clientId:'940781f8-79d1-4bed-981e-5f89e08f8e0b'},errorCode:null,finishedAt:'2026-12-10T19:57:27.519Z'};
test('diagnostic emits only the existing Ed25519 SPKI, using a synthetic fixture',()=>{
 const key=receiptDiagnosticPublicKey(config,env);
 assert.equal(key,signer.publicKey);
 assert.equal(typeof key,'string');
 assert.equal(createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'}).asymmetricKeyType,'ed25519');
 assert.equal(createHash('sha256').update(Buffer.from(key,'base64')).digest('hex'),signer.keyId);
 assert.notEqual(key,config.signingKey);
 assert.equal(Buffer.from(key,'base64').length,44);
});
test('diagnostic denies non-target, enabled engine, open window and legacy processor',()=>{
 for(const patch of [{RENDER_SERVICE_ID:'other'},{RENDER_SERVICE_ID:undefined},{ICE_TEST_ENABLED:'true'},{ICE_TEST_ENABLED:undefined},{ICE_TEST_START_MS:'1'},{ICE_TEST_END_MS:'1'},{NEON_DIRECT_TEST_ENABLED:'true'}])assert.equal(receiptDiagnosticPublicKey(config,{...env,...patch}),null);
 for(const patch of [{environment:'PROD'},{database:'other'},{role:'owner'},{installation:'00000000-0000-4000-8000-000000000000'}])assert.equal(receiptDiagnosticPublicKey({...config,...patch},env),null);
 assert.equal(receiptDiagnosticPublicKey(null,env),null);
});
test('existing verifier accepts bound signature and rejects altered result, digest, identity, operation and wrong key',()=>{
 const key=receiptDiagnosticPublicKey(config,env),sig=signer.sign(body);
 assert.equal(verifyBoundReceipt(body,sig,key,expected),true);
 for(const patch of [{result:{clientId:'00000000-0000-4000-8000-000000000000'}},{payloadDigest:'0'.repeat(64)},{requestKey:'00000000-0000-4000-8000-000000000000'},{operation:'client_update'},{businessInstallation:'00000000-0000-4000-8000-000000000000'},{queueInstallation:'00000000-0000-4000-8000-000000000000'},{state:'rejected'}])assert.equal(verifyBoundReceipt({...body,...patch},sig,key,expected),false);
 assert.equal(verifyBoundReceipt(body,sig,receiptSigner('43'.repeat(32)).publicKey,expected),false);
});
test('startup wiring is after existing identity/readback, before listening, with only a public key log',()=>{
 const source=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.ok(source.includes(".then(()=>ai01Store?.verifyTarget()).then(verifyPostgresWriteReadback).then(()=>{const key=receiptDiagnosticPublicKey(ai01Config,process.env);if(key)console.info('ICE_TEST_PUBLIC_KEY_SPKI '+key);}).then(()=>createServer"));
 assert.equal(source.split('ICE_TEST_PUBLIC_KEY_SPKI').length,2);
});
