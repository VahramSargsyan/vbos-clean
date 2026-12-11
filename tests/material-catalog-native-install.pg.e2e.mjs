// MAT-01 simple replacement: actual owner HTTP + isolated PG17. Former installer must be unreachable.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {nativePolicy} from '../material-catalog-native-policy.mjs';
const u=new URL(process.env.MAT01_NATIVE_TEST_DATABASE_URL||'');
if(u.hostname!=='127.0.0.1'||u.pathname!=='/vbos_material_native_ci'||u.protocol!=='postgresql:')throw Error('DISPOSABLE_ONLY');
const db=new Client({connectionString:u.toString(),ssl:false});
const base='http://127.0.0.1:34283',claim='SYNTHETIC-SIMPLE-ONLY';
const endpoint='/api/estimator/material-prices',owner='simple-ci-owner',password='synthetic-strong-password';
let server,cookie='';
async function req(path,data,auth=true,origin=base){
 const r=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...(auth&&cookie?{Cookie:cookie}:{}),...(data===undefined?{}:{'Content-Type':'application/json',Origin:origin})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const packet=rows=>({version:1,operation:'material_prices.upsert',rows});
const preview=p=>req(endpoint+'/import/preview',{packet:p});
const confirm=(p,v,selected)=>req(endpoint+'/import/confirm',{packet:p,previewDigest:v.body.previewDigest,selected});
const row=(name,unit,priceAMD)=>({name,unit,priceAMD});
const count=async table=>(await db.query('SELECT count(*)::int AS n FROM public.'+table)).rows[0].n;
try{
 await db.connect();
 const boundary=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') n")).rows[0];
 assert.equal(boundary.db,'vbos_material_native_ci');assert.equal(boundary.n,0);assert.ok(boundary.version>=170000&&boundary.version<180000);
 await db.query(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 server=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname],{env:{...process.env,NODE_ENV:'test',MVP_DATABASE_SSL:'disable',DATABASE_URL:u.toString(),COOKIE_KEY:'SYNTHETIC-SIMPLE-KEY-'+randomUUID(),CLAIM_TOKEN_SHA256:createHash('sha256').update(claim).digest('hex'),PORT:'34283',ALLOWED_ORIGIN:base,MAT01_NATIVE_RELEASE_MANIFEST:'SYNTHETIC-RETIRED'},stdio:['ignore','pipe','pipe']});
 server.stdout.resume();server.stderr.resume();
 let ready=false;
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('SERVER_EXIT');try{if((await req('/health')).status===200){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal(ready,true);
 assert.equal((await req(endpoint,undefined,false)).status,401);
 const setup=await req('/api/setup',{claimCode:claim,login:owner,password},false);assert.equal(setup.status,201);cookie=setup.cookie;assert.ok(cookie);
 assert.equal((await req('/mat01-install')).status,404);
 assert.equal((await req('/mat01-install-view.mjs')).status,404);
 for(const path of ['status','preview','confirm'])assert.equal((await req('/api/mat01/install/'+path,path==='status'?undefined:{})).status,404);
 assert.equal((await req(endpoint)).status,503);
 assert.equal((await db.query("SELECT to_regclass('public.mvp_estimator_material_reference_prices') IS NULL ok")).rows[0].ok,true);
 const migration=readFileSync(new URL('../migrations/material_reference_prices_v1_CANDIDATE.sql',import.meta.url),'utf8');
 const baseline=(await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
 await db.query(migration);await db.query(migration);
 const after=(await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
 assert.deepEqual(after.filter(x=>!x.tablename.startsWith('mvp_estimator_material_reference_price')),baseline);
 assert.equal(after.length,baseline.length+2);
 assert.equal((await req('/api/estimator/materials')).status,503);
 const a=packet([row('Труба PEX 16','м','500'),row('Фитинг','шт',120)]);
 assert.equal((await req(endpoint+'/import/preview',{packet:a},false)).status,401);
 assert.equal((await req(endpoint+'/import/preview',{packet:a},true,'https://example.invalid')).status,403);
 let v=await preview(a);assert.equal(v.status,200,JSON.stringify(v.body));assert.equal(v.body.counts.new,2);
 assert.equal(await count('mvp_estimator_material_reference_prices'),0);
 assert.equal(await count('mvp_estimator_material_reference_price_requests'),0);
 let saved=await confirm(a,v,[0,1]);assert.equal(saved.status,200,JSON.stringify(saved.body));assert.equal(saved.body.receipt.count,2);
 const id=saved.body.receipt.inserted[0].entityId;
 assert.deepEqual((await confirm(a,v,[0,1])).body,saved.body);
 assert.deepEqual((await preview(a)).body,saved.body);
 assert.equal((await confirm(a,v,[0])).status,409);
 const b=packet([row('  ТРУБА  PEX 16 ','М','550.50'),row('Фитинг','шт','120.00')]);
 v=await preview(b);assert.equal(v.body.counts.update,1);assert.equal(v.body.counts.existing,1);assert.equal(v.body.rows[0].beforeAMD,'500.00');
 assert.equal((await confirm(b,v,[0,1])).status,409);
 const c=packet([row('Труба PEX 16','м','600')]),cv=await preview(c);
 saved=await confirm(b,v,[0]);assert.equal(saved.body.receipt.inserted[0].entityId,id);assert.equal(saved.body.receipt.inserted[0].data.revision,2);
 assert.equal((await confirm(c,cv,[0])).status,409);
 const bad=packet([row('A','шт','-1'),row('B','шт','0'),row('C','шт','1e3'),row('D','шт','1000000001'),row('Dup','шт','1'),row(' dup ','ШТ','2'),{...row('X','шт','1'),finance:true}]);
 v=await preview(bad);assert.equal(v.body.counts.invalid,5);assert.equal(v.body.counts.conflict,2);assert.equal((await confirm(bad,v,[0])).status,409);
 const found=await req(endpoint+'?q=труба');assert.equal(found.status,200);assert.equal(found.body.items.length,1);assert.equal(found.body.items[0].priceAMD,'550.50');
 // Forced failure during final receipt INSERT rolls back every preceding price row.
 await db.query("CREATE FUNCTION public.simple_ci_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_ABORT'; END $$; CREATE TRIGGER simple_ci_abort BEFORE INSERT ON public.mvp_estimator_material_reference_price_requests FOR EACH ROW EXECUTE FUNCTION public.simple_ci_abort()");
 const d=packet([row('Новый A','шт','30'),row('Новый B','м','40')]);v=await preview(d);
 assert.equal((await confirm(d,v,[0,1])).status,500);assert.equal(await count('mvp_estimator_material_reference_prices'),2);assert.equal(await count('mvp_estimator_material_reference_price_requests'),2);
 await db.query('DROP TRIGGER simple_ci_abort ON public.mvp_estimator_material_reference_price_requests; DROP FUNCTION public.simple_ci_abort()');
 assert.equal((await confirm(d,v,[0,1])).status,200);assert.equal(await count('mvp_estimator_material_reference_prices'),4);
 await db.query(migration);assert.equal(await count('mvp_estimator_material_reference_prices'),4);
 assert.equal((await db.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'mvp_material_%'")).rows[0].n,0);
 assert.equal(await count('mvp_leads'),0);
 assert.equal(await count('mvp_work_logs'),0);
 assert.equal(await count('mvp_legacy_finance_report'),0);
 process.env.MAT01_NATIVE_RELEASE_MANIFEST='SYNTHETIC-RETIRED';assert.equal(nativePolicy('postgresql://synthetic:synthetic@example.invalid/vbos_mvp_clean'),null);
 console.log('MAT01_SIMPLE_REAL_HTTP_PG17_RETIRED_INSTALLER_AUTH_PREVIEW_UPDATE_IDEMPOTENT_ATOMIC_ROLLBACK_PASS');
}finally{
 if(server&&server.exitCode===null){const stopped=new Promise(r=>server.once('exit',r));server.kill();await stopped;}
 await db.end();
}
