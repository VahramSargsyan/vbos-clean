-- CHECKLIST-C1-D, isolated PG17 ONLY. Apply entire file in a transaction.
-- Additive version metadata and event columns; no v1 row UPDATE/DELETE or new table.
ALTER TABLE public.mvp_checklist_c1_runs
 DROP CONSTRAINT mvp_checklist_c1_runs_format_version_check,
 ADD CONSTRAINT mvp_checklist_c1_runs_format_version_check CHECK(format_version IN (1,2)),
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
  format_version IN (1,2) AND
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
    format_version=2 AND NOT (snapshot ? 'history')
    AND ((revision=0 AND event IS NULL AND event_sha256 IS NULL)
     OR (revision>0 AND event IS NOT NULL AND event_sha256 IS NOT NULL
      AND event_sha256 ~ '^[a-f0-9]{64}$' AND pg_column_size(event)<=524288
      AND jsonb_typeof(event)='object' AND jsonb_typeof(event->'revision')='number'
      AND event->>'revision'=revision::text AND jsonb_typeof(event->'diff')='object'
      AND event->>'type' IN ('front','complete','cancel','revisePoint')
      AND jsonb_typeof(event->'actor')='string' AND jsonb_typeof(event->'at')='string'
      AND jsonb_typeof(event->'reason')='string'))
   )
  )) IS TRUE);
-- Existing unique keys, parent/genesis FK, append-only triggers and ACL unchanged.
