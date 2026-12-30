# Combined assistant runtime — candidate, 2026-12-30

Status: LOCAL_QUALIFIED / NO PROD DEPLOY. Base LIVE `104ac9d185d69e549980327f74660aa4ec565dd6`; A1 parent `5dd412b73748403a7d420a6a87f367ad079f5e3e`.

Owner requested a single future release combining A1 create/complete, opening/closing the global owner day, arrival/departure (separate presence), and assigning an existing active worker to an existing order. No finance, payroll, WorkLog, work intervals, or order completion changes. Explicit command, exact selected IDs, local Yerevan date/time, independent scopes, durable replay, signed receipts and owner revocation. No automatic retry.

Migration: `migrations/assistant_runtime_a1_workday_assignment_CANDIDATE_TEST_ONLY.sql`. It replaces v3/v4 constraints with v5, extends permitted scope names only; grants remain unchanged. Apply **only after explicit owner authorization**, together with the single coordinated server and AI-00 release.

## Qualification (local synthetic PostgreSQL 17.12, no live credentials)
- Existing npm regression: 854 passed, zero failures.
- New A1/workday/assignment contracts: 13 passed.
- Complete existing assistant runtime PostgreSQL HTTP suite: all nine named checks PASS (CRM, schedule, logs, timer and A1).
- New combined runtime PostgreSQL HTTP suite: all three named checks PASS, including v3 → v5 migration twice, single grant across A1/workday/assignment, signed replay, exact IDs and stale revision, rejecting close while presence open then succeeding after departure, inactive worker/closed order rejection, no duplicate assignment, revocation, and zero sessions/logs/worker days/finance side effects.
- AI-00 candidate adapter: 70 passed including 4 new cases; built bundle. Legacy probe.test.mjs excluded (missing pre-existing security_probe in original baseline, not a new regression).
- No live or hosted tests, no new live grant, no migration, no merge, no deployment or plugin publication.

Global WorkDay is not attached to an order: selected order validates context; arrival is separately linked to order/object. A day cannot be closed while a visit or work interval is active. Native runtime preflight before durable claim permits an expected rejected close to succeed after completing the visit; unknown failures remain fail-closed. Separate owner confirmation is required for release; owner can then enable only desired scopes.
