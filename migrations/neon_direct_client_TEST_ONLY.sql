-- TEST ONLY / apply only after exact L3 authorization. No automatic migration.
BEGIN;
DO $$
BEGIN
 IF current_database()<>'vbos_ai01_crm_test' OR current_user<>'vbos_ai01_test_owner'
 OR NOT EXISTS (SELECT 1 FROM ai01_crm.identity WHERE singleton AND lane='AI01_CRM_TEST')
 THEN RAISE EXCEPTION 'NEON_DIRECT_TARGET_DENIED'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='vbos_ai_assistant_test' AND rolcanlogin AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolsuper AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname<>'vbos_ai_assistant_test' AND pg_has_role('vbos_ai_assistant_test',oid,'MEMBER'))
 THEN RAISE EXCEPTION 'NEON_DIRECT_ROLE_DENIED'; END IF;
 IF EXISTS (SELECT 1 FROM public.mvp_clients WHERE request_key IN ('ad13a501-0565-4bf0-8be3-265e1a020001','ad13a501-0565-4bf0-8be3-265e1a020002'))
 THEN RAISE EXCEPTION 'NEON_DIRECT_KEY_COLLISION'; END IF;
END $$;
CREATE TABLE ai01_crm.neon_direct_client_commands (
 request_key uuid PRIMARY KEY CHECK(request_key IN ('ad13a501-0565-4bf0-8be3-265e1a020001','ad13a501-0565-4bf0-8be3-265e1a020002')),
 submitted_by name NOT NULL DEFAULT session_user CHECK(submitted_by='vbos_ai_assistant_test'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND octet_length(payload::text)<=1024),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'pending',
 payload_digest text CHECK(payload_digest IS NULL OR payload_digest ~ '^[a-f0-9]{64}$'),
 client_id uuid UNIQUE REFERENCES public.mvp_clients(id) ON DELETE RESTRICT,
 client_snapshot jsonb,
 error_code text CHECK(error_code IS NULL OR error_code IN ('INVALID_CARD','SYNTHETIC_SCOPE_ONLY','CANONICAL_REJECTED')),
 finished_at timestamptz,
 CHECK ((state='pending' AND payload_digest IS NULL AND client_id IS NULL AND client_snapshot IS NULL AND error_code IS NULL AND finished_at IS NULL)
 OR (state='committed' AND payload_digest IS NOT NULL AND client_id IS NOT NULL AND client_snapshot IS NOT NULL AND error_code IS NULL AND finished_at IS NOT NULL)
 OR (state='rejected' AND client_id IS NULL AND client_snapshot IS NULL AND error_code IS NOT NULL AND finished_at IS NOT NULL))
);
REVOKE ALL ON ai01_crm.neon_direct_client_commands FROM PUBLIC;
GRANT INSERT(request_key,payload),SELECT(request_key,state,payload_digest,client_id,client_snapshot,error_code,created_at,finished_at)
 ON ai01_crm.neon_direct_client_commands TO vbos_ai_assistant_test;
GRANT SELECT,UPDATE(state,payload_digest,client_id,client_snapshot,error_code,finished_at)
 ON ai01_crm.neon_direct_client_commands TO vbos_ai01_runtime;
COMMIT;
-- OAuth/role transaction setting remain separate, not changed here.
