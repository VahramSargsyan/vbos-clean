-- Operational TEST v2 only: apply after queue identity, empty pending lane and closed intake are verified.
-- Historical terminal receipts are unchanged; no new role or grant.
BEGIN;
DO $$
BEGIN
 IF current_database()<>'vbos_ice_test' OR current_user<>'vbos_ice_owner'
 OR NOT EXISTS(SELECT 1 FROM ice.identity WHERE singleton)
 OR EXISTS(SELECT 1 FROM ice.commands WHERE state='pending')
 OR EXISTS(SELECT 1 FROM ice.authorization_tickets)
 OR has_column_privilege('vbos_ice_submitter','ice.commands','request_key','INSERT')
 OR has_column_privilege('vbos_ice_submitter','ice.commands','contract_version','INSERT')
 OR has_column_privilege('vbos_ice_submitter','ice.commands','operation','INSERT')
 OR has_column_privilege('vbos_ice_submitter','ice.commands','payload','INSERT')
 THEN RAISE EXCEPTION 'ICE_OPERATIONAL_MIGRATION_FENCE'; END IF;
END $$;
ALTER TABLE ice.commands DROP CONSTRAINT ice_v2_pending_envelope;
ALTER TABLE ice.commands ADD CONSTRAINT ice_v3_pending_envelope CHECK (
 state<>'pending' OR CASE WHEN
 contract_version=3 AND operation='client_create'
 AND jsonb_typeof(payload)='object'
 AND payload ?& ARRAY['issuedAt','expiresAt','mac']
 AND payload-ARRAY['issuedAt','expiresAt','mac']='{}'::jsonb
 AND jsonb_typeof(payload->'issuedAt')='number' AND jsonb_typeof(payload->'expiresAt')='number'
 AND (payload->>'issuedAt') ~ '^[0-9]{13}$' AND (payload->>'expiresAt') ~ '^[0-9]{13}$'
 AND jsonb_typeof(payload->'mac')='string' AND (payload->>'mac') ~ '^[0-9a-f]{64}$'
 THEN (payload->>'expiresAt')::numeric>(payload->>'issuedAt')::numeric
 AND (payload->>'expiresAt')::numeric-(payload->>'issuedAt')::numeric<=600000
 AND extract(epoch FROM created_at)*1000>=(payload->>'issuedAt')::numeric-5000
 AND extract(epoch FROM created_at)*1000<(payload->>'expiresAt')::numeric
 ELSE false END
);
COMMIT;
-- Rollback: keep intake revoked, processor disabled, reconcile/purge all pending commands before removing constraint.
-- No DROP or production apply authorized by this file.
