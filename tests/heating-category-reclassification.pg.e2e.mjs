// Isolated PostgreSQL category transition using the existing owner catalog writer.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {servicesCatalogSave} from '../services-catalog.mjs';
import {verifyCombinedNewLineTx} from '../estimate-combined-contract.mjs';
import {readWorkLogServiceReferences} from '../worklog-service-source.mjs';
const u=new URL(process.env.HEATING_CATEGORY_TEST_URL||'');assert.equal(u.hostname,'127.0.0.1');assert.equal(u.pathname,'/vbos_heating_category_ci');
const pool=new Pool({connectionString:u.toString(),ssl:false});class E extends Error{constructor(status,message){super(message);this.status=status;}}
const q=(sql,args)=>pool.query(sql,args);
try{
 const pre=(await q("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*) FROM pg_tables WHERE schemaname='public')::int n")).rows[0];assert.equal(pre.n,0);assert.equal(pre.db,'vbos_heating_category_ci');assert.ok(pre.v>=170000&&pre.v<180000);
 for(const path of ['../schema.sql','../migrations/0012_services_masterprices_REFERENCE_TEST_ONLY.sql','../migrations/0025_crm22a_lead_transfer_TEST_ONLY.sql','../migrations/0028_crm25a_master_directory_CANDIDATE.sql'])await q(readFileSync(new URL(path,import.meta.url),'utf8'));
 const batch='SERVICES_MASTERPRICES_V12_TEST_20261105_R1';
 await q("INSERT INTO public.mvp_service_reference_batches(batch_id,source_system,source_modified_at,services_count,prices_count,manifest_sha256,verified_at,status) VALUES ($1,'LEGACY_GOOGLE_VBOS','2026-11-03T19:06:09.263Z',37,1,$2,now(),'VERIFIED')",[batch,'fc85e0e51751b50c689fceaba8d6c273706a25e577e798df3e886deef3a8d674']);
 await q(`INSERT INTO public.mvp_services_reference(batch_id,service_id,created_at,updated_at,status,category,service_name,default_unit,notes,action_code) SELECT $1,'SRV-2026-'||lpad(n::text,4,'0'),'2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','Test','Synthetic service '||n,'item','','MOUNT' FROM generate_series(1,37)n`,[batch]);
 await q("INSERT INTO public.mvp_master_prices_reference(batch_id,master_price_id,created_at,updated_at,status,master_id,service_id,price_type,price_from,price_to,currency,unit) VALUES ($1,'MPR-2026-0001','2026-11-05T00:00:00Z','2026-11-05T00:00:00Z','active','MST-2026-0001','SRV-2026-0001','range',100,200,'AMD','item')",[batch]);
 await q("INSERT INTO public.mvp_crm_masters(source_system,source_master_id,name) VALUES('LEGACY_GOOGLE','MST-2026-0001','Synthetic master')");
 for(const path of ['../migrations/ms1_masters_services_authority_CANDIDATE_TEST_ONLY.sql','../migrations/ms2_services_catalog_CANDIDATE_TEST_ONLY.sql','../migrations/ms3_master_prices_CANDIDATE_TEST_ONLY.sql'])await q(readFileSync(new URL(path,import.meta.url),'utf8'));
 await q("UPDATE public.mvp_masters_services_authority SET phase='CLEAN',master_snapshot_hash=$1,dependency_receipt_hash=$1 WHERE id=1",['a'.repeat(64)]);
 const id='SRV-2099-9001',name='Монтаж тёплого пола (пог. м)';
 await q("INSERT INTO public.mvp_services_catalog(service_id,status,category,service_name,default_unit,action_code,notes) VALUES($1,'active','Сантехника',$2,'meter','MOUNT','Synthetic retained metadata')",[id,name]);
 await q("INSERT INTO public.mvp_work_logs(request_key,day_date,title,minutes,quantity,unit) VALUES ($1,'2026-12-28',$2,30,5,'м')",[randomUUID(),name]);
 const history=(await q('SELECT * FROM public.mvp_work_logs')).rows;
 const line={unit:'м',serviceId:id},row={kind:'WORK',domain:'heating',cardKey:'UNDERFLOOR',serviceId:id};
 const client=await pool.connect();const verify=async()=>{await client.query('BEGIN');try{return await verifyCombinedNewLineTx(client,row,line,E,async()=>'CLEAN');}finally{await client.query('ROLLBACK');}};
 try{assert.equal((await verify()).serviceSnapshot.category,'Сантехника');const key=randomUUID(),payload={serviceId:id,revision:1,category:'Отопление',serviceName:name,defaultUnit:'meter',actionCode:'MOUNT',status:'active',notes:'Synthetic retained metadata'};
 const moved=await servicesCatalogSave({pool,p:payload,key,AppError:E});assert.equal(moved.entityId,id);assert.equal(moved.data.revision,2);assert.equal(moved.data.category,'Отопление');assert.equal(moved.data.notes,payload.notes);assert.deepEqual(await servicesCatalogSave({pool,p:payload,key,AppError:E}),moved);
 assert.equal((await verify()).serviceSnapshot.category,'Отопление');const refs=await readWorkLogServiceReferences(pool,E);assert.equal(refs.rows.find(r=>r.service_id===id).category,'Отопление');assert.deepEqual((await q('SELECT * FROM public.mvp_work_logs')).rows,history);
 await q("INSERT INTO public.mvp_services_catalog(service_id,status,category,service_name,default_unit,action_code) VALUES('SRV-2099-9002','active','Сантехника',$1,'meter','MOUNT')",[name]);await assert.rejects(verify,e=>e.status===409);
 console.log('HEATING_CATEGORY_NATIVE_REVISION_ID_REPLAY_HISTORY_AND_ESTIMATE_REFERENCE_PG_PASS');}finally{client.release();}
}finally{await pool.end();}
