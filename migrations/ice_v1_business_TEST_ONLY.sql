-- Additive durable ledger, never run in working VBOS.
BEGIN;
DO $$
BEGIN
 IF current_database()<>'vbos_ai01_crm_test' OR current_user<>'vbos_ai01_test_owner'
 OR NOT EXISTS(SELECT 1 FROM ai01_crm.identity WHERE singleton AND lane='AI01_CRM_TEST')
 OR EXISTS(SELECT 1 FROM ai01_crm.owner_pilot WHERE armed_at IS NOT NULL AND admission_until>clock_timestamp() AND closed_at IS NULL)
 THEN RAISE EXCEPTION 'ICE_BUSINESS_TARGET_DENIED'; END IF;
END $$;
CREATE TABLE ai01_crm.isolated_command_receipts(
 request_key uuid PRIMARY KEY,
 contract_version integer NOT NULL,
 operation text NOT NULL,
 payload_digest text NOT NULL CHECK(payload_digest ~ '^[0-9a-f]{64}$'),
 state text NOT NULL,
 client_id uuid UNIQUE REFERENCES public.mvp_clients(id) ON DELETE RESTRICT,
 error_code text,
 finished_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((state='committed' AND client_id IS NOT NULL AND error_code IS NULL) OR (state='rejected' AND client_id IS NULL AND error_code IS NOT NULL))
);
REVOKE ALL ON ai01_crm.isolated_command_receipts FROM PUBLIC;
GRANT SELECT,INSERT ON ai01_crm.isolated_command_receipts TO vbos_ai01_runtime;
COMMIT;
-- Rollback only empty ledger: DROP TABLE ai01_crm.isolated_command_receipts RESTRICT;
-- After commits, disable processing and preserve ledger; no destructive rollback.
