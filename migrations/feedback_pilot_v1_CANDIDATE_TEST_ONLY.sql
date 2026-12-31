-- Additive pilot; do not apply to occupied DB without exact controlled release authorization.
-- No historical backfill. Initial rows record pending collection, not employee/customer testimony.
CREATE TABLE IF NOT EXISTS public.mvp_worker_feedback_events(
 worker_day_id uuid NOT NULL REFERENCES public.mvp_worker_days(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),
 request_key uuid NOT NULL UNIQUE,
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[0-9a-f]{64}$'),
 status text NOT NULL CHECK(status IN ('deferred','discussed','not_applicable')),
 went_well text NOT NULL DEFAULT '' CHECK(length(went_well)<=2000),
 difficulties text NOT NULL DEFAULT '' CHECK(length(difficulties)<=2000),
 next_step text NOT NULL DEFAULT '' CHECK(length(next_step)<=2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(worker_day_id,revision),
 CHECK((status='discussed' AND length(trim(went_well||difficulties||next_step))>0)
 OR (status<>'discussed' AND went_well='' AND difficulties='' AND next_step=''))
);
CREATE TABLE IF NOT EXISTS public.mvp_customer_feedback_events(
 order_id uuid NOT NULL REFERENCES public.mvp_native_order_close_facts(order_id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),
 request_key uuid NOT NULL UNIQUE,
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[0-9a-f]{64}$'),
 status text NOT NULL CHECK(status IN ('prepared','sent','answered')),
 due_date date NOT NULL,
 function_status text CHECK(function_status IN ('yes','no','not_checked')),
 satisfaction integer CHECK(satisfaction BETWEEN 0 AND 10),
 clarity text CHECK(clarity IN ('yes','partial','no')),
 improvement text NOT NULL DEFAULT '' CHECK(length(improvement)<=2000),
 next_step text NOT NULL DEFAULT '' CHECK(length(next_step)<=2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(order_id,revision),
 CHECK((status='answered' AND (function_status IS NOT NULL OR satisfaction IS NOT NULL OR clarity IS NOT NULL OR length(trim(improvement))>0))
 OR (status<>'answered' AND function_status IS NULL AND satisfaction IS NULL AND clarity IS NULL AND improvement='' AND next_step=''))
);
-- Attendance and protected close remain the canonical existing writers.
-- Only future actual open->closed transitions include one pending prompt.
CREATE OR REPLACE FUNCTION public.mvp_feedback_new_worker_day()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status='open' AND NEW.status='closed' THEN
  INSERT INTO public.mvp_worker_feedback_events(worker_day_id,revision,request_key,payload_sha256,status)
   VALUES(NEW.id,1,gen_random_uuid(),repeat('0',64),'deferred') ON CONFLICT(worker_day_id,revision) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mvp_feedback_new_worker_day ON public.mvp_worker_days;
CREATE TRIGGER mvp_feedback_new_worker_day AFTER UPDATE OF status ON public.mvp_worker_days
 FOR EACH ROW EXECUTE FUNCTION public.mvp_feedback_new_worker_day();
-- Native close facts already require native source and manual attestation.
-- Hook only on actual successful order terminal transition; no historical backfill.
CREATE OR REPLACE FUNCTION public.mvp_feedback_new_customer_order()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status IN ('open','active') AND NEW.status='done' THEN
  INSERT INTO public.mvp_customer_feedback_events(order_id,revision,request_key,payload_sha256,status,due_date)
   SELECT order_id,1,gen_random_uuid(),repeat('0',64),'prepared',completion_date+7
   FROM public.mvp_native_order_close_facts WHERE order_id=NEW.id
   ON CONFLICT(order_id,revision) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mvp_feedback_new_customer_order ON public.mvp_orders;
CREATE TRIGGER mvp_feedback_new_customer_order AFTER UPDATE OF status ON public.mvp_orders
 FOR EACH ROW EXECUTE FUNCTION public.mvp_feedback_new_customer_order();
CREATE OR REPLACE FUNCTION public.mvp_feedback_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'FEEDBACK_EVENTS_IMMUTABLE' USING ERRCODE='55000';
END $$;
DROP TRIGGER IF EXISTS mvp_worker_feedback_immutable ON public.mvp_worker_feedback_events;
CREATE TRIGGER mvp_worker_feedback_immutable BEFORE UPDATE OR DELETE ON public.mvp_worker_feedback_events
 FOR EACH ROW EXECUTE FUNCTION public.mvp_feedback_immutable();
DROP TRIGGER IF EXISTS mvp_customer_feedback_immutable ON public.mvp_customer_feedback_events;
CREATE TRIGGER mvp_customer_feedback_immutable BEFORE UPDATE OR DELETE ON public.mvp_customer_feedback_events
 FOR EACH ROW EXECUTE FUNCTION public.mvp_feedback_immutable();
