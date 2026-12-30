-- Combined one-time assistant release: A1, WorkDay/presence, worker-order assignment.
-- No grants enabled, no existing business data changed. Test on disposable PostgreSQL first.
BEGIN;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v3;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v3;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v4;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v4;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v5;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v5;
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scope_count_v5 CHECK(cardinality(scopes) BETWEEN 1 AND 10);
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scopes_v5 CHECK(scopes <@ ARRAY['client','lead','object','order','worklog','schedule','owner_activity','a1','workday','worker_assignment']::text[]);
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v3;
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v4;
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v5;
ALTER TABLE public.mvp_ai_runtime_commands ADD CONSTRAINT ai_runtime_commands_scope_v5 CHECK(scope IN ('client','lead','object','order','worklog','schedule','owner_activity','a1','workday','worker_assignment'));
COMMIT;
