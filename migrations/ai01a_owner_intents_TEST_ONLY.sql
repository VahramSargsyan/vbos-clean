-- AI-01A additive isolated TEST control state. No legacy grant issuance.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vbos_ai01_crm_test' OR NOT EXISTS(SELECT 1 FROM ai01_crm.identity WHERE singleton AND lane='AI01_CRM_TEST') THEN RAISE EXCEPTION 'AI01A_WRONG_DATABASE'; END IF;
 IF EXISTS(SELECT 1 FROM ai01_crm.grants WHERE revoked_at IS NULL AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'AI01A_LEGACY_GRANT_OPEN'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS ai01_crm.owner_pilot(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 armed_at timestamptz,
 admission_until timestamptz,
 closed_at timestamptz,
 invalidated_at timestamptz,
 CHECK ((armed_at IS NULL AND admission_until IS NULL) OR
 (armed_at IS NOT NULL AND admission_until IS NOT NULL AND admission_until>armed_at AND admission_until<=armed_at+interval '30 minutes'))
);
INSERT INTO ai01_crm.owner_pilot(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ai01_crm.owner_intents(
 request_key uuid PRIMARY KEY,
 owner_login text NOT NULL,
 installation_id uuid NOT NULL,
 release_sha text NOT NULL CHECK(release_sha ~ '^[a-f0-9]{40}$'),
 payload jsonb NOT NULL,
 payload_digest text NOT NULL CHECK(payload_digest ~ '^[a-f0-9]{64}$'),
 envelope_mac text NOT NULL CHECK(envelope_mac ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '5 minutes'),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','committed','revoked')),
 client_id uuid UNIQUE REFERENCES public.mvp_clients(id) ON DELETE RESTRICT,
 committed_at timestamptz,
 CHECK ((state='committed' AND client_id IS NOT NULL AND committed_at IS NOT NULL) OR (state<>'committed' AND client_id IS NULL AND committed_at IS NULL))
);
COMMIT;
