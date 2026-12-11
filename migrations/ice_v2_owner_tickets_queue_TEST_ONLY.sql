-- TEST-only short-lived one-operation capabilities; no card, PII, private key, or new role.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vbos_ice_test' OR current_user<>'vbos_ice_owner'
 OR NOT EXISTS(SELECT 1 FROM ice.identity WHERE singleton)
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='ice.commands'::regclass AND conname='ice_v2_pending_envelope' AND convalidated)
 OR EXISTS(SELECT 1 FROM ice.commands WHERE state='pending')
 OR has_column_privilege('vbos_ice_submitter','ice.commands','request_key','INSERT')
 OR has_column_privilege('vbos_ice_submitter','ice.commands','contract_version','INSERT')
 OR has_column_privilege('vbos_ice_submitter','ice.commands','operation','INSERT')
 OR has_column_privilege('vbos_ice_submitter','ice.commands','payload','INSERT')
 THEN RAISE EXCEPTION 'ICE_OWNER_TICKET_TARGET'; END IF;
END $$;
CREATE TABLE ice.authorization_tickets(
 request_key uuid PRIMARY KEY,payload jsonb NOT NULL,expires_ms bigint NOT NULL,
 CHECK(jsonb_typeof(payload)='object' AND payload ?& ARRAY['issuedAt','expiresAt','mac']
 AND payload-ARRAY['issuedAt','expiresAt','mac']='{}'::jsonb
 AND (payload->>'mac') ~ '^[a-f0-9]{64}$'
 AND payload->'expiresAt'=to_jsonb(expires_ms))
);
REVOKE ALL ON ice.authorization_tickets FROM PUBLIC;
GRANT SELECT,INSERT,DELETE ON ice.authorization_tickets TO vbos_ice_worker;
CREATE VIEW ice.available_authorizations WITH(security_barrier=true) AS
 SELECT t.request_key,t.payload,t.expires_ms FROM ice.authorization_tickets t
 WHERE t.expires_ms>extract(epoch FROM clock_timestamp())*1000
 AND NOT EXISTS(SELECT 1 FROM ice.commands c WHERE c.request_key=t.request_key);
REVOKE ALL ON ice.available_authorizations FROM PUBLIC;
GRANT SELECT ON ice.available_authorizations TO vbos_ice_submitter;
COMMIT;
-- No change to closed INSERT on ice.commands. Revoke view SELECT on final closure.
