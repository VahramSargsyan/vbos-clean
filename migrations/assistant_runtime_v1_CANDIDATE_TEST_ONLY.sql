-- Additive, no business data or finance changes. Apply to isolated TEST first.
CREATE TABLE IF NOT EXISTS public.mvp_ai_runtime_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scopes text[] NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,revoked_at timestamptz,
 CHECK(cardinality(scopes) BETWEEN 1 AND 5), CHECK(scopes <@ ARRAY['client','lead','object','order','worklog']::text[]),
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '30 days')
);
CREATE UNIQUE INDEX IF NOT EXISTS mvp_ai_runtime_one_grant ON public.mvp_ai_runtime_grants((1)) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS public.mvp_ai_runtime_commands (
 request_id uuid PRIMARY KEY,grant_id uuid NOT NULL REFERENCES public.mvp_ai_runtime_grants(id) ON DELETE RESTRICT,
 scope text NOT NULL CHECK(scope IN ('client','lead','object','order','worklog')),
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[0-9a-f]{64}$'),
 request_key uuid NOT NULL UNIQUE,status text NOT NULL DEFAULT 'claimed' CHECK(status IN ('claimed','committed','failed_unknown')),
 result jsonb,created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,
 UNIQUE(grant_id,scope,payload_sha256),CHECK((status='committed')=(result IS NOT NULL))
);
