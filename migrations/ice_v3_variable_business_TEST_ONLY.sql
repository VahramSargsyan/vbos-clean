-- Additive isolated TEST only; preserve prior batches and receipts.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vbos_ai01_crm_test' OR current_user<>'vbos_ai01_test_owner'
 OR NOT EXISTS(SELECT 1 FROM ai01_crm.identity WHERE singleton AND lane='AI01_CRM_TEST')
 OR EXISTS(SELECT 1 FROM ai01_crm.ice_owner_batches WHERE revoked_at IS NULL AND expires_ms>extract(epoch FROM clock_timestamp())*1000)
 THEN RAISE EXCEPTION 'ICE_V3_BUSINESS_TARGET'; END IF;
END $$;
ALTER TABLE ai01_crm.ice_owner_batches ADD COLUMN card_binding text CHECK(card_binding ~ '^[0-9a-f]{64}$'),ADD COLUMN card_a text CHECK(octet_length(card_a)<=40000),ADD COLUMN card_b text CHECK(octet_length(card_b)<=40000);
GRANT UPDATE(card_a,card_b) ON ai01_crm.ice_owner_batches TO vbos_ai01_runtime;
COMMIT;
-- Disable worker/intake first on rollback; preserve legal clients and all receipts.
