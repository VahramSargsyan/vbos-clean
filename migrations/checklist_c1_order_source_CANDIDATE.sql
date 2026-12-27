-- Isolated TEST only; apply explicitly in one transaction after approval.
-- No existing row, trigger, event, estimate, WorkLog or finance mutation.
-- Preserve the accepted-estimate FK and its positive revision on that source;
-- native order work uses neither a fabricated estimate nor a fabricated revision.
ALTER TABLE public.mvp_checklist_c1_runs
 ALTER COLUMN estimate_id DROP NOT NULL,
 ALTER COLUMN accepted_revision DROP NOT NULL,
 ADD CONSTRAINT mvp_checklist_c1_runs_source_pair_check CHECK (
  (estimate_id IS NOT NULL AND accepted_revision IS NOT NULL AND accepted_revision > 0)
  OR (estimate_id IS NULL AND accepted_revision IS NULL AND format_version=3)
 );
CREATE UNIQUE INDEX mvp_checklist_c1_one_order_work_run
 ON public.mvp_checklist_c1_runs(order_id) WHERE estimate_id IS NULL;
-- Existing FK, historical unique key, genesis/predecessor, immutable triggers,
-- format constraints and ACL are retained. Snapshot hash records canonical
-- selected order work, never a fabricated estimate.
