-- CANDIDATE TEST ONLY. Never auto-apply to a deployed environment.
-- Part 1: expand the existing owner pricebook vocabulary, no new price authority.
-- Run within one transaction. Existing rows and all other constraints are preserved.
-- Re-run is a no-op after exact named new constraints are installed.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimator_price_rules'::regclass AND conname='mvp_estimator_price_rules_action_type_check')
 AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimator_price_rules'::regclass AND conname='estimator_price_scope_contract') THEN
  ALTER TABLE public.mvp_estimator_price_rules ADD CONSTRAINT estimator_price_action_heating_v1 CHECK(action_type IN (
   'WATER','SEWER','CHASING','FIXTURE_INSTALL','HEATING_RADIATOR','HEATING_TOWEL','HEATING_FLOOR','HEATING_RISER','HEATING_COLLECTOR_BASE','HEATING_COLLECTOR_EXTRA'));
  ALTER TABLE public.mvp_estimator_price_rules ADD CONSTRAINT estimator_price_scope_heating_v1 CHECK(
   (scope_type='GLOBAL_ACTION' AND action_type IN ('WATER','SEWER','CHASING','HEATING_RADIATOR','HEATING_TOWEL','HEATING_FLOOR','HEATING_RISER','HEATING_COLLECTOR_BASE','HEATING_COLLECTOR_EXTRA') AND card_key='')
   OR (scope_type='CARD_ACTION' AND action_type='FIXTURE_INSTALL' AND length(card_key) BETWEEN 1 AND 64));
  ALTER TABLE public.mvp_estimator_price_rules DROP CONSTRAINT mvp_estimator_price_rules_action_type_check, DROP CONSTRAINT estimator_price_scope_contract;
 ELSIF NOT (EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimator_price_rules'::regclass AND convalidated AND conname='estimator_price_action_heating_v1')
 AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimator_price_rules'::regclass AND convalidated AND conname='estimator_price_scope_heating_v1')) THEN
  RAISE EXCEPTION 'HEATING_PRICEBOOK_SCHEMA_MISMATCH';
 END IF;
END $$;
-- No seeds, row edits, extra privileges, service IDs, or estimate writer changes.
-- Pending combined save compatibility in this same migration candidate.
