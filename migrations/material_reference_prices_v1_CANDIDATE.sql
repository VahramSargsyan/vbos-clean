-- MAT-01 SIMPLE: additive standalone reference prices; no estimator/Finance or purchase authority.
-- Apply only through the separately approved exact migration/release procedure.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mvp_estimator_material_reference_prices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 500),
 unit text NOT NULL CHECK(length(unit) BETWEEN 1 AND 30),
 name_key text NOT NULL CHECK(length(name_key) BETWEEN 1 AND 500),
 unit_key text NOT NULL CHECK(length(unit_key) BETWEEN 1 AND 30),
 price_amd numeric(12,2) NOT NULL CHECK(price_amd>0 AND price_amd<=1000000000),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>=1),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(name_key,unit_key)
);
CREATE TABLE IF NOT EXISTS public.mvp_estimator_material_reference_price_requests (
 package_digest text PRIMARY KEY CHECK(package_digest ~ '^[a-f0-9]{64}$'),
 response jsonb NOT NULL CHECK(jsonb_typeof(response)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
