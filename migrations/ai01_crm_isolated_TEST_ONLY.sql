-- AI-01: isolated empty TEST database only. Not an automatic application migration.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'vbos_ai01_crm_test' THEN RAISE EXCEPTION 'AI01_WRONG_DATABASE'; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS ai01_crm;
CREATE TABLE IF NOT EXISTS ai01_crm.identity(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 lane text NOT NULL CHECK(lane='AI01_CRM_TEST'),
 installation_id uuid NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS ai01_crm.grants(
 id uuid PRIMARY KEY, owner_login text NOT NULL,
 token_hash text NOT NULL CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS ai01_crm.approvals(
 request_key uuid PRIMARY KEY, grant_id uuid NOT NULL REFERENCES ai01_crm.grants(id),
 payload_digest text NOT NULL CHECK(payload_digest ~ '^[a-f0-9]{64}$'),
 approval_token text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai01_crm.receipts(
 request_key uuid PRIMARY KEY, grant_id uuid NOT NULL REFERENCES ai01_crm.grants(id),
 owner_login text NOT NULL,
 payload_digest text NOT NULL CHECK(payload_digest ~ '^[a-f0-9]{64}$'),
 client_id uuid NOT NULL UNIQUE REFERENCES public.mvp_clients(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
