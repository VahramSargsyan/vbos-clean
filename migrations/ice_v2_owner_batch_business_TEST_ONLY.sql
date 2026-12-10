-- TEST-only additive owner standing batch; existing command ledger and owner auth unchanged.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vbos_ai01_crm_test' OR current_user<>'vbos_ai01_test_owner'
 OR NOT EXISTS(SELECT 1 FROM ai01_crm.identity WHERE singleton AND lane='AI01_CRM_TEST')
 OR NOT EXISTS(SELECT 1 FROM ai01_crm.owner_pilot WHERE singleton AND NOT (armed_at IS NOT NULL AND admission_until>clock_timestamp() AND closed_at IS NULL))
 THEN RAISE EXCEPTION 'ICE_OWNER_BATCH_TARGET'; END IF;
END $$;
CREATE TABLE ai01_crm.ice_owner_control(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),invalidated_ms bigint NOT NULL DEFAULT 0);
INSERT INTO ai01_crm.ice_owner_control(singleton) VALUES(true);
CREATE TABLE ai01_crm.ice_owner_batches(
 release_sha text NOT NULL CHECK(release_sha ~ '^[a-f0-9]{40}$'),
 window_start_ms bigint NOT NULL, issued_ms bigint NOT NULL, expires_ms bigint NOT NULL,
 owner_epoch text NOT NULL CHECK(owner_epoch ~ '^[a-f0-9]{64}$'),
 key_a uuid NOT NULL UNIQUE,key_b uuid NOT NULL UNIQUE CHECK(key_b<>key_a),revoked_at timestamptz,
 PRIMARY KEY(release_sha,window_start_ms),
 CHECK(issued_ms>=window_start_ms AND expires_ms>issued_ms AND expires_ms-issued_ms<=600000)
);
REVOKE ALL ON ai01_crm.ice_owner_control,ai01_crm.ice_owner_batches FROM PUBLIC;
GRANT SELECT ON ai01_crm.ice_owner_control,ai01_crm.ice_owner_batches TO vbos_ai01_runtime;
GRANT UPDATE(invalidated_ms) ON ai01_crm.ice_owner_control TO vbos_ai01_runtime;
GRANT INSERT,UPDATE(revoked_at) ON ai01_crm.ice_owner_batches TO vbos_ai01_runtime;
COMMIT;
-- Code rollback: disable intake/engine, preserve owner batches and all durable receipts.
