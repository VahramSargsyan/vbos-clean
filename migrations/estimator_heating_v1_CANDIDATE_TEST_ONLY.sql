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
-- Part 2 follows in this same release candidate.

-- COMBINED_ESTIMATE_PART_2: same release migration; full installation requires prior saved-estimate links.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimate_lines'::regclass AND conname='mvp_estimate_line_context_valid') THEN
  ALTER TABLE public.mvp_estimate_lines ADD CONSTRAINT mvp_estimate_line_context_heating_v1 CHECK(
   (calculation_context IS NULL OR jsonb_typeof(calculation_context)='object') AND
   (action_code IS NULL OR (kind='WORK' AND calculation_context IS NOT NULL AND (
     action_code IN ('INSTALL','CONNECT') OR
     (action_code='MOUNT' AND calculation_context->>'sourceAction' IN ('HEATING_SEC','HEATING_SECL','HEATING_COLLECTOR','HEATING_UNDERFLOOR','HEATING_RISER') AND calculation_context ? 'quoteKey')
   ))) AND
   ((service_id IS NULL AND service_snapshot IS NULL) OR
    (service_id IS NOT NULL AND service_snapshot IS NOT NULL AND jsonb_typeof(service_snapshot)='object'
     AND calculation_context IS NOT NULL AND kind='WORK' AND action_code IS NOT NULL)));
  ALTER TABLE public.mvp_estimate_lines DROP CONSTRAINT mvp_estimate_line_context_valid;
 ELSIF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimate_lines'::regclass AND conname='mvp_estimate_line_context_heating_v1' AND convalidated) THEN
  RAISE EXCEPTION 'HEATING_ESTIMATE_SCHEMA_MISMATCH';
 END IF;
END $$;

-- HEATING_RECIPE_PART_3: extend existing card identity vocabulary only; no rows or writer added.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimator_cards'::regclass AND conname='estimator_card_key_contract') THEN
  ALTER TABLE public.mvp_estimator_cards ADD CONSTRAINT estimator_card_key_heating_v1 CHECK(
   (source_type='SYSTEM' AND card_key IN ('WC','WASH','SH','SH+','BATH','JAC','KIT','WM','BAXI','INSTALL','WMETER','I-HG','HEAT_BAXI_PPR_EXTERNAL','HEAT_BAXI_PPR_HIDDEN','HEAT_BAXI_METAL_EXTERNAL','HEAT_BAXI_METAL_HIDDEN','HEAT_SEC_PPR_EXTERNAL','HEAT_SEC_PPR_HIDDEN','HEAT_SEC_METAL_EXTERNAL','HEAT_SEC_METAL_HIDDEN','HEAT_SECL_PPR_EXTERNAL','HEAT_SECL_PPR_HIDDEN','HEAT_SECL_METAL_EXTERNAL','HEAT_SECL_METAL_HIDDEN','HEAT_PS_PPR_EXTERNAL_LAST','HEAT_PS_PPR_EXTERNAL_MIDDLE','HEAT_PS_PPR_HIDDEN_LAST','HEAT_PS_PPR_HIDDEN_MIDDLE','HEAT_PS_METAL_EXTERNAL_LAST','HEAT_PS_METAL_EXTERNAL_MIDDLE','HEAT_PS_METAL_HIDDEN_LAST','HEAT_PS_METAL_HIDDEN_MIDDLE','HEAT_COLLECTOR'))
   OR (source_type='USER' AND card_key ~ '^USR:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
  ALTER TABLE public.mvp_estimator_cards DROP CONSTRAINT estimator_card_key_contract;
 ELSIF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimator_cards'::regclass AND conname='estimator_card_key_heating_v1' AND convalidated) THEN
  RAISE EXCEPTION 'HEATING_RECIPE_SCHEMA_MISMATCH';
 END IF;
END $$;
