-- CHECKLIST-C1-B isolated PG17 candidate only. Never run on working DB.
-- Run this complete file in ONE transaction (psql -1 -v ON_ERROR_STOP=1).
-- Deliberately refuses repeated installation with 42P07 rather than accepting drift.
CREATE TABLE public.mvp_checklist_c1_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES public.mvp_orders(id) ON DELETE RESTRICT,
 estimate_id uuid NOT NULL,
 accepted_revision integer NOT NULL CHECK(accepted_revision>0),
 format_version integer NOT NULL CHECK(format_version=1),
 accepted_snapshot_sha256 text NOT NULL CHECK(accepted_snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 projection_sha256 text NOT NULL CHECK(projection_sha256 ~ '^[a-f0-9]{64}$'),
 template_sha256 text NOT NULL CHECK(template_sha256 ~ '^[a-f0-9]{64}$'),
 generation_sha256 text NOT NULL CHECK(generation_sha256 ~ '^[a-f0-9]{64}$'),
 genesis_revision integer GENERATED ALWAYS AS (0) STORED,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id,estimate_id,accepted_revision),
 FOREIGN KEY(estimate_id,accepted_revision) REFERENCES public.mvp_estimate_versions(estimate_id,revision) ON DELETE RESTRICT
);
-- One append-only relation is both historical revision and idempotence receipt.
-- A NULL revision is solely an alias receipt for an identical generation with
-- another key: parent_revision=0 points to the original genesis, no extra state.
CREATE TABLE public.mvp_checklist_c1_revisions (
 request_key uuid PRIMARY KEY,
 run_id uuid NOT NULL REFERENCES public.mvp_checklist_c1_runs(id) ON DELETE RESTRICT,
 revision integer CHECK(revision BETWEEN 0 AND 160),
 parent_revision integer,
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 snapshot jsonb,
 snapshot_sha256 text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(run_id,revision),
 FOREIGN KEY(run_id,parent_revision) REFERENCES public.mvp_checklist_c1_revisions(run_id,revision) ON DELETE RESTRICT,
 CHECK(
  (revision IS NULL AND parent_revision IS NOT NULL AND parent_revision=0 AND snapshot IS NULL AND snapshot_sha256 IS NULL)
  OR
  (revision IS NOT NULL AND snapshot IS NOT NULL AND snapshot_sha256 IS NOT NULL
   AND snapshot_sha256 ~ '^[a-f0-9]{64}$'
   AND jsonb_typeof(snapshot)='object'
   AND jsonb_typeof(snapshot->'revision') IS NOT DISTINCT FROM 'number'
   AND snapshot->>'revision'=revision::text
   AND jsonb_typeof(snapshot->'history') IS NOT DISTINCT FROM 'array'
   AND jsonb_array_length(snapshot->'history')=revision
   AND pg_column_size(snapshot)<=524288
   AND ((revision=0 AND parent_revision IS NULL) OR
        (revision>0 AND parent_revision IS NOT NULL AND parent_revision=revision-1)))
 )
);
-- A header cannot commit without its revision zero; both rows are inserted
-- together in the same transaction. No separate mutable current projection.
ALTER TABLE public.mvp_checklist_c1_runs ADD CONSTRAINT mvp_checklist_c1_genesis_fk
 FOREIGN KEY(id,genesis_revision) REFERENCES public.mvp_checklist_c1_revisions(run_id,revision)
 DEFERRABLE INITIALLY DEFERRED;
CREATE FUNCTION public.mvp_checklist_c1_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'CHECKLIST_C1_APPEND_ONLY' USING ERRCODE='55000';
END $$;
CREATE TRIGGER mvp_checklist_c1_runs_immutable BEFORE UPDATE OR DELETE ON public.mvp_checklist_c1_runs
 FOR EACH ROW EXECUTE FUNCTION public.mvp_checklist_c1_immutable();
CREATE TRIGGER mvp_checklist_c1_runs_no_truncate BEFORE TRUNCATE ON public.mvp_checklist_c1_runs
 FOR EACH STATEMENT EXECUTE FUNCTION public.mvp_checklist_c1_immutable();
CREATE TRIGGER mvp_checklist_c1_revisions_immutable BEFORE UPDATE OR DELETE ON public.mvp_checklist_c1_revisions
 FOR EACH ROW EXECUTE FUNCTION public.mvp_checklist_c1_immutable();
CREATE TRIGGER mvp_checklist_c1_revisions_no_truncate BEFORE TRUNCATE ON public.mvp_checklist_c1_revisions
 FOR EACH STATEMENT EXECUTE FUNCTION public.mvp_checklist_c1_immutable();
REVOKE ALL ON public.mvp_checklist_c1_runs,public.mvp_checklist_c1_revisions FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mvp_checklist_c1_immutable() FROM PUBLIC;
-- No seed, no old-table ALTER, no grants/activation, no schema.sql/startup edits.
