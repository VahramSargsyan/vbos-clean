-- Synthetic fixture candidate ONLY. Never execute in an existing VBOS database.
-- Run via psql with -v ON_ERROR_STOP=1 -v expected_db=<verified new database name>.
-- The exact target ID, host, owner, empty inventory and reader role must also be verified outside SQL.
\set ON_ERROR_STOP on
\if :{?expected_db}
\else
  \echo 'Expected database required'
  SELECT 1/0 AS refused;
\endif
SELECT current_database() = :'expected_db' AND current_database() ~ '^aigw01_proof_[a-z0-9_]{1,35}$' AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')) AS isolated_empty \gset
\if :isolated_empty
\else
  \echo 'Wrong or nonempty database'
  SELECT 1/0 AS refused;
\endif
BEGIN;
CREATE SCHEMA aigw01_proof;
REVOKE ALL ON SCHEMA aigw01_proof FROM PUBLIC;
CREATE TABLE aigw01_proof.authority (
  singleton boolean PRIMARY KEY CHECK(singleton),
  state jsonb NOT NULL CHECK(jsonb_typeof(state)='object')
);
INSERT INTO aigw01_proof.authority VALUES(true,'{"schema":1,"revision":1,"enabled":false,"credentials":[]}');
CREATE ROLE aigw01_proof_reader NOLOGIN;
CREATE ROLE aigw01_proof_controller NOLOGIN;
GRANT USAGE ON SCHEMA aigw01_proof TO aigw01_proof_controller;
GRANT USAGE ON SCHEMA aigw01_proof TO aigw01_proof_reader;
GRANT SELECT ON aigw01_proof.authority TO aigw01_proof_reader;
REVOKE ALL ON aigw01_proof.authority FROM PUBLIC;
-- The admin login is separate. The reader receives no write permission. This function
-- guards control updates by locking the singleton; old records cannot disappear or change identity.
CREATE FUNCTION aigw01_proof.set_state(next_state jsonb) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE old_state jsonb; c jsonb; n jsonb;
BEGIN
  SELECT state INTO STRICT old_state FROM aigw01_proof.authority WHERE singleton FOR UPDATE;
  IF jsonb_typeof(next_state) IS DISTINCT FROM 'object' OR next_state->'schema' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(next_state->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(next_state->'credentials') IS DISTINCT FROM 'array' OR jsonb_typeof(next_state->'revision') IS DISTINCT FROM 'number' OR (next_state->>'revision' ~ '^[1-9][0-9]{0,15}$') IS NOT TRUE OR (next_state->>'revision')::numeric > 9007199254740991 OR (next_state->>'revision')::bigint IS DISTINCT FROM (old_state->>'revision')::bigint+1 THEN RAISE EXCEPTION 'invalid revision/state'; END IF;
  IF jsonb_array_length(next_state->'credentials')>16 THEN RAISE EXCEPTION 'too many fixtures'; END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(next_state->'credentials') LOOP
    IF (jsonb_typeof(c)='object' AND jsonb_typeof(c->'id')='string' AND jsonb_typeof(c->'hash')='string' AND jsonb_typeof(c->'owner')='string' AND jsonb_typeof(c->'scope')='string' AND jsonb_typeof(c->'status')='string' AND c->>'id' ~ '^[a-z0-9-]{1,40}$' AND c->>'hash' ~ '^[a-f0-9]{64}$' AND c->>'owner'='synthetic-owner' AND c->>'scope'='services:read' AND c->>'status' IN ('active','revoked') AND jsonb_typeof(c->'expiresAt')='number' AND c->>'expiresAt' ~ '^[0-9]{1,15}$') IS NOT TRUE THEN RAISE EXCEPTION 'invalid fixture'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(next_state->'credentials') v GROUP BY v->>'id' HAVING count(*)>1) OR EXISTS (SELECT 1 FROM jsonb_array_elements(next_state->'credentials') v GROUP BY v->>'hash' HAVING count(*)>1) THEN RAISE EXCEPTION 'duplicate fixture'; END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(old_state->'credentials') LOOP
    SELECT value INTO n FROM jsonb_array_elements(next_state->'credentials') WHERE value->>'id'=c->>'id';
    IF n IS NULL OR (n-'status') IS DISTINCT FROM (c-'status') OR (c->>'status'='revoked' AND n->>'status' IS DISTINCT FROM 'revoked') THEN RAISE EXCEPTION 'immutable credential or tombstone'; END IF;
  END LOOP;
  UPDATE aigw01_proof.authority SET state=next_state WHERE singleton;
  RETURN (next_state->>'revision')::bigint;
END $$;
REVOKE ALL ON FUNCTION aigw01_proof.set_state(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION aigw01_proof.set_state(jsonb) TO aigw01_proof_controller;
COMMIT;
-- Provision a separate reader login securely outside this file and grant ONLY aigw01_proof_reader.
-- Provision a distinct controller login; grant ONLY aigw01_proof_controller.
-- The controller has no direct table access. DB/schema/function owner is trusted and separate.
-- Verify current database/role and actual write denial before enabling any fixture.
