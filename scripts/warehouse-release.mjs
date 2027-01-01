// Offline only. No connections or execution. Bind to the separately verified release target.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export function warehouseDDL({database,branch,role}){
 if(![database,branch,role].every(x=>typeof x==='string'&&/^[a-z0-9_-]+$/.test(x))||!branch.startsWith('br-')||database.startsWith('vbos_material_ci'))throw Error('INVALID_TARGET');
 const raw=readFileSync(new URL('../migrations/warehouse_R4_TEST_ONLY.sql',import.meta.url),'utf8');
 if(createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0'+raw).digest('hex')!=='dd6da55f9e6854aa0ab733f5bb50fbb53fdaab0e')throw Error('DDL_DRIFT');
 const ddl=raw.slice(raw.indexOf('CREATE TABLE public.mvp_stock_events'),raw.lastIndexOf('COMMIT;'));
 return `BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='12s';
SET LOCAL idle_in_transaction_session_timeout='15s';
SET LOCAL search_path=pg_catalog;
DO $pre$ BEGIN
 IF current_database()<>'${database}' OR current_user<>'${role}'
 OR current_setting('neon.branch_id',true) IS DISTINCT FROM '${branch}'
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR pg_is_in_recovery() THEN RAISE EXCEPTION 'WRONG_TARGET'; END IF;
 IF to_regclass('public.mvp_stock_events') IS NOT NULL OR to_regprocedure('public.mvp_stock_immutable()') IS NOT NULL
 OR (SELECT phase FROM public.mvp_material_authority WHERE id=1 FOR SHARE) IS DISTINCT FROM 'CLEAN'
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.mvp_orders'::regclass AND pg_get_constraintdef(oid)='PRIMARY KEY (id)')
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='public.mvp_material_variants'::regclass AND pg_get_constraintdef(oid)='UNIQUE (variant_id, material_id, base_unit)')
 THEN RAISE EXCEPTION 'PRECONDITION_FAILED'; END IF;
END $pre$;
${ddl}REVOKE ALL ON FUNCTION public.mvp_stock_immutable() FROM PUBLIC;
DO $post$ BEGIN
 IF EXISTS(SELECT FROM public.mvp_stock_events)
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid='public.mvp_stock_events'::regclass AND contype='f' AND convalidated)<>4
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.mvp_stock_events'::regclass AND tgname='stock_immutable' AND tgenabled='O')
 OR EXISTS(SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid IN ('public.mvp_stock_events'::regclass,pg_get_serial_sequence('public.mvp_stock_events','id')::regclass) AND a.grantee<>c.relowner)
 THEN RAISE EXCEPTION 'POSTCONDITION_FAILED'; END IF;
END $post$;
COMMIT;
`;
}
