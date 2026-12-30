-- Narrow A1 scope. No grant enabled and no business rows modified.
BEGIN;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v3;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v3;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v4;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v4;
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scope_count_v4 CHECK(cardinality(scopes) BETWEEN 1 AND 8);
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scopes_v4 CHECK(scopes <@ ARRAY['client','lead','object','order','worklog','schedule','owner_activity','a1']::text[]);
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v3;
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v4;
ALTER TABLE public.mvp_ai_runtime_commands ADD CONSTRAINT ai_runtime_commands_scope_v4 CHECK(scope IN ('client','lead','object','order','worklog','schedule','owner_activity','a1'));
COMMIT;
