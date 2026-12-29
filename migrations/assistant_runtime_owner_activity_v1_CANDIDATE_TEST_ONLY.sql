-- Extend only existing assistant capability checks for business time. No grants are enabled
-- and no business records are changed. Apply in disposable TEST first.
BEGIN;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS mvp_ai_runtime_grants_scopes_check;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS mvp_ai_runtime_grants_scopes_check1;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v3;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v3;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v2;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v2;
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scope_count_v3 CHECK(cardinality(scopes) BETWEEN 1 AND 7);
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scopes_v3 CHECK(scopes <@ ARRAY['client','lead','object','order','worklog','schedule','owner_activity']::text[]);
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS mvp_ai_runtime_commands_scope_check;
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v3;
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v2;
ALTER TABLE public.mvp_ai_runtime_commands ADD CONSTRAINT ai_runtime_commands_scope_v3 CHECK(scope IN ('client','lead','object','order','worklog','schedule','owner_activity'));
COMMIT;
