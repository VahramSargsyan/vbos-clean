// Fresh process proof: no global session, in-memory map or caller-provided snapshot.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {assertC1BUrl,createC1BStore,c1Digest} from '../checklist-c1-persistence.mjs';
const input=JSON.parse(readFileSync(0,'utf8')),url=process.env.C1B_TEST_DATABASE_URL;
assertC1BUrl(url);
const pool=new Pool({connectionString:url,ssl:false,max:1});
try{
 const {pid}=(await pool.query('SELECT pg_backend_pid() pid')).rows[0];
 assert.ok(!input.priorPids.includes(pid),'new process must use new DB session');
 const store=createC1BStore({pool,actor:'TEST-мастер'});
 const latest=await store.read(input.runId);
 assert.equal(c1Digest(latest),input.latestSha);
 const original=await store.command({key:input.key,runId:input.runId,event:input.event});
 assert.equal(c1Digest(original),input.replaySha);
 assert.equal(c1Digest(await store.read(input.runId)),input.latestSha);
 console.log('C1B_FRESH_PROCESS_RESTART_REPLAY_PASS pid='+pid+' latestRevision='+latest.revision+
  ' originalRevision='+original.revision+' digest='+input.latestSha);
}finally{await pool.end();}
