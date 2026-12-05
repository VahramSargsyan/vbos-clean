// Compare all public table rows and column contracts between two disposable DBs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Client} from 'pg';
const base=new URL(process.env.MAT01_TEST_DATABASE_URL||'');
if(base.protocol!=='postgresql:'||base.hostname!=='127.0.0.1'||base.pathname!=='/vbos_material_ci')throw Error('DISPOSABLE_ONLY');
async function inspect(name){
 const u=new URL(base);u.pathname='/'+name;
 const c=new Client({connectionString:u.toString(),ssl:false});await c.connect();
 try{
  const bound=(await c.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version")).rows[0];assert.equal(bound.db,name);assert.ok(bound.version>=170000&&bound.version<180000);
  const tables=(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(x=>x.tablename);
  const schema=(await c.query("SELECT table_name,column_name,ordinal_position,data_type,is_nullable,column_default,generation_expression FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")).rows;
  const constraints=(await c.query("SELECT c.relname,con.conname,pg_get_constraintdef(con.oid) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,con.conname")).rows;
  const triggers=(await c.query("SELECT c.relname,t.tgname,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname")).rows;
  const records=[];
  for(const table of tables){
   if(!/^[a-z0-9_]+$/.test(table))throw Error('UNEXPECTED_TABLE');
   const rows=(await c.query('SELECT to_jsonb(x)::text AS row FROM public.'+table+' x ORDER BY to_jsonb(x)::text')).rows.map(x=>x.row);
   records.push({table,count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')});
  }
  return {schema,constraints,triggers,records};
 }finally{await c.end();}
}
const original=await inspect('vbos_material_ci'),restored=await inspect('vbos_mat01_restore_ci');
assert.deepEqual(restored,original);
assert.ok(original.records.length>15);
console.log('MAT01_DISPOSABLE_PG17_RESTORE_PARITY_PASS tables='+original.records.length+' rows='+original.records.reduce((s,x)=>s+x.count,0));
