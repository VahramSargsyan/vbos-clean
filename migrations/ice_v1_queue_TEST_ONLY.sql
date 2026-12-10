-- Empty dedicated command database only. Roles and installation marker provisioned separately.
BEGIN;
DO $$
BEGIN
 IF current_database()<>'vbos_ice_test' OR current_user<>'vbos_ice_owner'
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='ice')
 OR EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public')
 THEN RAISE EXCEPTION 'ICE_QUEUE_TARGET_DENIED'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('vbos_ice_submitter','vbos_ice_worker') AND rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit)<>2
 OR EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN (VALUES('vbos_ice_submitter'),('vbos_ice_worker')) a(n) WHERE r.rolname<>a.n AND pg_has_role(a.n,r.oid,'MEMBER'))
 THEN RAISE EXCEPTION 'ICE_QUEUE_ROLE_DENIED'; END IF;
END $$;
CREATE SCHEMA ice;
REVOKE ALL ON SCHEMA ice FROM PUBLIC;
CREATE TABLE ice.identity(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),installation_id uuid NOT NULL UNIQUE);
CREATE TABLE ice.commands(
 request_key uuid PRIMARY KEY,
 contract_version integer NOT NULL CHECK(contract_version BETWEEN 1 AND 32767),
 operation text NOT NULL CHECK(operation ~ '^[a-z][a-z0-9_]{0,63}$'),
 payload jsonb CHECK(payload IS NULL OR (jsonb_typeof(payload)='object' AND octet_length(payload::text)<=1024)),
 submitted_by name NOT NULL DEFAULT session_user CHECK(submitted_by='vbos_ice_submitter'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'pending',
 payload_digest text CHECK(payload_digest ~ '^[0-9a-f]{64}$'),
 result jsonb,receipt jsonb,signature text,error_code text,finished_at timestamptz,
 CHECK ((state='pending' AND payload IS NOT NULL AND payload_digest IS NULL AND result IS NULL AND receipt IS NULL AND signature IS NULL AND error_code IS NULL AND finished_at IS NULL)
 OR (state IN ('committed','rejected') AND payload IS NULL AND payload_digest IS NOT NULL AND receipt IS NOT NULL AND signature IS NOT NULL AND finished_at IS NOT NULL AND ((state='committed' AND result IS NOT NULL AND error_code IS NULL) OR (state='rejected' AND result IS NULL AND error_code IS NOT NULL))))
);
CREATE INDEX ice_pending ON ice.commands(created_at,request_key) WHERE state='pending';
REVOKE ALL ON ALL TABLES IN SCHEMA ice FROM PUBLIC;
GRANT USAGE ON SCHEMA ice TO vbos_ice_submitter,vbos_ice_worker;
GRANT INSERT(request_key,contract_version,operation,payload),SELECT(request_key,contract_version,operation,state,payload_digest,result,receipt,signature,error_code,created_at,finished_at) ON ice.commands TO vbos_ice_submitter;
GRANT SELECT ON ice.identity,ice.commands TO vbos_ice_worker;
GRANT UPDATE(state,payload,payload_digest,result,receipt,signature,error_code,finished_at) ON ice.commands TO vbos_ice_worker;
COMMIT;
-- Before enable: owner inserts exactly one independently generated installation UUID.
-- Submitter gets no business project credentials; no secrets or real PII in this TEST queue.
