-- Explicit isolated rehearsal / separately authorized working migration only.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mvp_estimator_templates (
 id uuid PRIMARY KEY,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 180),
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 configuration jsonb NOT NULL CHECK (jsonb_typeof(configuration)='object' AND configuration->>'version'='1'),
 deleted_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.mvp_estimator_template_requests (
 request_key uuid PRIMARY KEY,
 payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
 response jsonb
);
COMMIT;
