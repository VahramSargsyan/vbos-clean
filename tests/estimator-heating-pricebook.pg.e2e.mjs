// Disposable PostgreSQL CI only; refuses non-local or wrong database.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {estimatorPricebookAction,estimatorPricebookRead} from '../estimator-pricebook.mjs';
class E extends Error{constructor(status,message){super(message);this.status=status;}}
const u=new URL(process.env.HEATING_TEST_DATABASE_URL||'postgresql://invalid/invalid');
if(u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_heating_ci'||u.protocol!=='postgresql:')throw Error('DISPOSABLE_ONLY');
const pool=new pg.Pool({connectionString:u.toString(),ssl:false});
const sql=name=>readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8');
const base={scopeType:'GLOBAL_ACTION',actionType:'HEATING_FLOOR',cardKey:'',economyBaseAMD:'800',standardFloorAMD:'1100',vipFloorAMD:'1300',revision:0};
const call=(p,key=randomUUID())=>estimatorPricebookAction({pool,type:'estimator_price_save',p,key,AppError:E});
try{
 await pool.query(sql('0036_estimator_pricebook_TEST_ONLY.sql'));
 const old={scopeType:'GLOBAL_ACTION',actionType:'WATER',cardKey:'',economyBaseAMD:'1500',standardFloorAMD:null,vipFloorAMD:null,revision:0};
 await call(old);
 const before=(await pool.query('SELECT * FROM public.mvp_estimator_price_rules ORDER BY id')).rows;
 assert.equal((await estimatorPricebookRead({pool,AppError:E})).heatingPricingReady,false);
 await assert.rejects(()=>call(base),e=>e.status===503);
 for(let i=0;i<2;i++)await pool.query(sql('estimator_heating_v1_CANDIDATE_TEST_ONLY.sql').split('-- COMBINED_ESTIMATE_PART_2:')[0]);
 assert.deepEqual((await pool.query('SELECT * FROM public.mvp_estimator_price_rules ORDER BY id')).rows,before);
 assert.equal((await estimatorPricebookRead({pool,AppError:E})).heatingPricingReady,true);
 const key=randomUUID(),first=await call(base,key);
 assert.equal(first.saved,true);assert.equal(first.revision,1);
 assert.equal((await call(base,key)).deduplicated,true);
 await assert.rejects(()=>call({...base,economyBaseAMD:'900'},key),e=>e.status===409);
 await assert.rejects(()=>call({...base,economyBaseAMD:'900'}),e=>e.status===409);
 const second=await call({...base,economyBaseAMD:'900',revision:1});assert.equal(second.revision,2);
 const read=await estimatorPricebookRead({pool,AppError:E});
 assert.equal(read.rules.find(x=>x.actionType==='HEATING_FLOOR').economyBaseAMD,'900');
 assert.deepEqual((await pool.query("SELECT * FROM public.mvp_estimator_price_rules WHERE action_type='WATER'")).rows,before);
 console.log('HEATING_PRICEBOOK_PG_PASS legacy rows intact; gate, replay, stale, update and idempotent migration verified');
}finally{await pool.end();}
