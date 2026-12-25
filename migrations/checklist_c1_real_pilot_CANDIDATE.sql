-- C1 actual-order pilot: candidate for isolated qualification, NOT authorized for working DB.
-- One transaction; fresh empty C1 schema only; retain exact B/D immutability and historical compatibility.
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
ALTER TABLE public.mvp_checklist_c1_runs
 DROP CONSTRAINT mvp_checklist_c1_runs_format_version_check,
 ADD CONSTRAINT mvp_checklist_c1_runs_real_format_check CHECK(format_version IN (1,2,3)),
 ADD CONSTRAINT mvp_checklist_c1_runs_id_format_unique UNIQUE(id,format_version);
ALTER TABLE public.mvp_checklist_c1_revisions
 ADD COLUMN format_version integer NOT NULL DEFAULT 1,
 ADD COLUMN event jsonb,
 ADD COLUMN event_sha256 text,
 ADD CONSTRAINT mvp_checklist_c1_revision_format_fk FOREIGN KEY(run_id,format_version)
  REFERENCES public.mvp_checklist_c1_runs(id,format_version) ON DELETE RESTRICT,
 DROP CONSTRAINT mvp_checklist_c1_revisions_revision_check,
 DROP CONSTRAINT mvp_checklist_c1_revisions_check,
 ADD CONSTRAINT mvp_checklist_c1_revisions_check CHECK((
  format_version IN (1,2,3) AND
  (revision IS NULL AND parent_revision=0 AND parent_revision IS NOT NULL
   AND snapshot IS NULL AND snapshot_sha256 IS NULL AND event IS NULL AND event_sha256 IS NULL
   OR
   revision IS NOT NULL AND revision>=0 AND snapshot IS NOT NULL AND snapshot_sha256 IS NOT NULL
   AND snapshot_sha256 ~ '^[a-f0-9]{64}$'
   AND jsonb_typeof(snapshot)='object' AND jsonb_typeof(snapshot->'revision')='number'
   AND snapshot->>'revision'=revision::text AND pg_column_size(snapshot)<=524288
   AND ((revision=0 AND parent_revision IS NULL) OR
        (revision>0 AND parent_revision IS NOT NULL AND parent_revision=revision-1))
   AND (
    format_version=1 AND revision<=160 AND event IS NULL AND event_sha256 IS NULL
    AND jsonb_typeof(snapshot->'history')='array' AND jsonb_array_length(snapshot->'history')=revision
    OR
    format_version IN (2,3) AND NOT (snapshot ? 'history')
    AND ((revision=0 AND event IS NULL AND event_sha256 IS NULL)
     OR (revision>0 AND event IS NOT NULL AND event_sha256 IS NOT NULL
      AND event_sha256 ~ '^[a-f0-9]{64}$' AND pg_column_size(event)<=524288
      AND jsonb_typeof(event)='object' AND jsonb_typeof(event->'revision')='number'
      AND event->>'revision'=revision::text AND jsonb_typeof(event->'diff')='object'
      AND ((format_version=2 AND event->>'type' IN ('front','complete','cancel','revisePoint'))
       OR (format_version=3 AND event->>'type' IN ('plan','newDay','prepare','bulkAgreement','revisePoint','complete')))
      AND jsonb_typeof(event->'actor')='string' AND jsonb_typeof(event->'at')='string'
      AND jsonb_typeof(event->'reason')='string'))
   )
  )) IS TRUE);
-- Existing unique keys, parent/genesis FK, append-only triggers and ACL unchanged.
