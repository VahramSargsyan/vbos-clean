-- Candidate only. Explicit transaction and scoped setting required. No rows rewritten.
-- Apply after estimator_heating_v1; never at application startup.
DO $migration$
DECLARE old_expr text; new_count int;
BEGIN
 IF current_setting('vbos.estimator_capacity_migration',true) IS DISTINCT FROM 'on' THEN
  RAISE EXCEPTION 'ESTIMATOR_CAPACITY_EXPLICIT_MIGRATION_REQUIRED';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.mvp_estimate_lines'::regclass AND conname='mvp_estimate_line_context_heating_v1' AND convalidated) THEN
  RAISE EXCEPTION 'ESTIMATOR_CAPACITY_HEATING_DEPENDENCY';
 END IF;
 SELECT count(*) INTO new_count FROM pg_constraint WHERE conrelid='public.mvp_estimate_lines'::regclass AND convalidated
  AND conname IN ('mvp_estimate_line_position_500_v1','mvp_estimate_pending_baxi_v1');
 SELECT regexp_replace(pg_get_expr(conbin,conrelid),'[()"[:space:]]','','g') INTO old_expr FROM pg_constraint
 WHERE conrelid='public.mvp_estimate_lines'::regclass AND conname='mvp_estimate_lines_position_check' AND contype='c' AND convalidated;
 IF new_count=2 AND old_expr IS NULL THEN RETURN; END IF;
 IF new_count<>0 OR old_expr IS DISTINCT FROM 'position>=1ANDposition<=50' THEN
  RAISE EXCEPTION 'ESTIMATOR_CAPACITY_SCHEMA_MISMATCH: %',old_expr;
 END IF;
 ALTER TABLE public.mvp_estimate_lines ADD CONSTRAINT mvp_estimate_line_position_500_v1 CHECK(position BETWEEN 1 AND 500);
 ALTER TABLE public.mvp_estimate_lines ADD CONSTRAINT mvp_estimate_pending_baxi_v1 CHECK(
  CASE WHEN COALESCE(calculation_context->>'quoteKey' IN (
   'M:["heating","UNRESOLVED","Адаптер (уточнить)","шт"]',
   'M:["heating","UNRESOLVED","Вилка для котла","шт"]'),false)
  THEN COALESCE(kind='MATERIAL' AND unit='шт' AND calculation_context->>'sourceAction'='COMBINED_MATERIAL' AND
   (CASE WHEN calculation_context ? 'materialMapping'
     THEN jsonb_typeof(calculation_context->'materialMapping')='object'
       AND calculation_context->'materialMapping'->>'materialId' ~ '^MAT-[0-9]{4}-[0-9]{4,12}$'
       AND calculation_context->'materialMapping'->>'source'='CLEAN'
       AND calculation_context->'materialMapping'->>'unit'=unit
       AND calculation_context->'materialMapping'->>'name'=description
     ELSE unit_price_amd IS NULL AND price_source='UNPRICED' AND
       calculation_context->'original'->>'description'=description END),false)
  ELSE NOT COALESCE(calculation_context ? 'materialMapping',false) END);
 ALTER TABLE public.mvp_estimate_lines DROP CONSTRAINT mvp_estimate_lines_position_check;
END $migration$;
