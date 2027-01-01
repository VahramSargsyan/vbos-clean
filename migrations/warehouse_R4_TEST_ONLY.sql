-- R4 additive candidate. Disposable rehearsal only. No startup migration or live seed.
BEGIN;
DO $gate$
BEGIN
 IF current_database() <> 'vbos_material_ci'
 OR current_setting('vbos.r4_rehearsal',true) IS DISTINCT FROM 'on'
 OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'R4_DISPOSABLE_PG17_ONLY'; END IF;
END $gate$;
CREATE TABLE public.mvp_stock_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_key uuid UNIQUE NOT NULL,
 actor text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 variant_id text NOT NULL, material_id text NOT NULL, base_unit text NOT NULL,
 FOREIGN KEY(variant_id,material_id,base_unit) REFERENCES public.mvp_material_variants(variant_id,material_id,base_unit),
 kind text NOT NULL CHECK(kind IN ('count','in','out','return')),
 quantity numeric(30,12) NOT NULL CHECK(quantity >= 0 AND quantity <> 'NaN' AND (kind='count' OR quantity>0)),
 previous_id bigint REFERENCES public.mvp_stock_events,
 previous_balance numeric(30,12),
 balance numeric(30,12) GENERATED ALWAYS AS
 (CASE kind WHEN 'count' THEN quantity WHEN 'out' THEN previous_balance-quantity ELSE previous_balance+quantity END) STORED NOT NULL CHECK(balance>=0),
 order_id uuid REFERENCES public.mvp_orders(id) ON DELETE RESTRICT,
 note text NOT NULL CHECK(length(note)<=200),
 CHECK(kind<>'count' OR order_id IS NULL),
 CHECK((previous_id IS NULL)=(previous_balance IS NULL)),
 CHECK(previous_id IS NOT NULL OR kind='count'),
 UNIQUE NULLS NOT DISTINCT(variant_id,previous_id),
 UNIQUE(variant_id,id,balance),
 FOREIGN KEY(variant_id,previous_id,previous_balance) REFERENCES public.mvp_stock_events(variant_id,id,balance)
);
CREATE INDEX ON public.mvp_stock_events(variant_id,id DESC);
CREATE INDEX ON public.mvp_stock_events(order_id,variant_id) WHERE order_id IS NOT NULL;
CREATE FUNCTION public.mvp_stock_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'APPEND_ONLY'; END $$;
CREATE TRIGGER stock_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.mvp_stock_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.mvp_stock_immutable();
COMMIT;
