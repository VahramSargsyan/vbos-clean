# Staff creation + external master creation + access select-all
Candidate only; base live b49c82066ba36ec000a67a30e4c00940c7002afc. No PROD changes.

- Separate `worker_create` (internal staff) and `master_create` (external CRM) scopes and read/create routes. Explicit owner command, fixed name/optional phone and role or service area; no updates, auto-assignments, prices, wages or finance. Lookup first; duplicate normalized name or phone in any status rejected under the native transaction lock. External master respects existing CLEAN authority.
- Select all toggles only visible actual scope checkboxes, tri-state, never submits or grants access; existing owner password still required.
- One future migration v5→v6 extends scope constraints to 12; no grants enabled or changed.

Qualification: 854 existing npm regression PASS; 8 new shared contracts/UI checks PASS; isolated local native PG17 worker and master PASS; integrated HTTP/PG17 PASS (v5→v6 twice, signed create/replay/read, separated scopes, authority, duplicate guard, twelve-scope policy and revoke, no side effects). Adapter 73 PASS, including three new cases; legacy probe failure excluded as before. Candidate only.
