-- Restore legacy grade and technical allowance snapshots; no existing staff changes.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mvp_worker_qualification_history(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 worker_id uuid NOT NULL REFERENCES public.mvp_workers(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 2147483646),
 rank_code text CHECK(rank_code IN ('H0','H1','H2','H3','M1','M2','M3')),
 w_level smallint CHECK(w_level BETWEEN 0 AND 3),
 s_level smallint CHECK(s_level BETWEEN 0 AND 3),
 h_level smallint CHECK(h_level BETWEEN 0 AND 3),
 c_level smallint CHECK(c_level BETWEEN 0 AND 3),
 d_level smallint CHECK(d_level BETWEEN 0 AND 3),
 qa_level smallint CHECK(qa_level BETWEEN 0 AND 3),
 l_level smallint CHECK(l_level BETWEEN 0 AND 3),
 coaching_stage smallint CHECK(coaching_stage BETWEEN 1 AND 4),
 change_note text NOT NULL CHECK(length(btrim(change_note)) BETWEEN 1 AND 2000),
 request_key uuid NOT NULL UNIQUE,
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(worker_id,revision)
);
COMMIT;
