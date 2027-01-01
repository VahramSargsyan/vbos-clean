-- Additive permission whitelist only, retains all current grants/commands and does not activate any grant.
BEGIN;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v9;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v9;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scope_count_v10;
ALTER TABLE public.mvp_ai_runtime_grants DROP CONSTRAINT IF EXISTS ai_runtime_grants_scopes_v10;
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scope_count_v10 CHECK(cardinality(scopes) BETWEEN 1 AND 16);
ALTER TABLE public.mvp_ai_runtime_grants ADD CONSTRAINT ai_runtime_grants_scopes_v10 CHECK(scopes <@ ARRAY['client','lead','object','order','worklog','schedule','owner_activity','a1','workday','worker_assignment','worker_create','master_create','worker_shift','worker_task','feedback','catalog_materials']::text[]);
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v9;
ALTER TABLE public.mvp_ai_runtime_commands DROP CONSTRAINT IF EXISTS ai_runtime_commands_scope_v10;
ALTER TABLE public.mvp_ai_runtime_commands ADD CONSTRAINT ai_runtime_commands_scope_v10 CHECK(scope IN ('client','lead','object','order','worklog','schedule','owner_activity','a1','workday','worker_assignment','worker_create','master_create','worker_shift','worker_task','feedback','catalog_materials'));
COMMIT;
