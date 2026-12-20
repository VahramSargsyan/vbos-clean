# ESTIMATOR MAGISTRALS V1 — restricted release plan (2026-12-20)

Build Packet [#48](https://github.com/VahramSargsyan/vbos-clean/pull/48), prior qualification [#7862076590](https://github.com/VahramSargsyan/vbos-clean/pull/48#issuecomment-7862076590), owner-bounded readiness checkpoint [#7881264949](https://github.com/VahramSargsyan/vbos-clean/pull/48#issuecomment-7881264949).
Base candidate: `c08ba1676b5e1680bd4d1c59382dfeb3a4dfd122`. Accepted working fallback: `bae13ed1559a5992481047661f86a0fd3f39b6e7`. Risk L3 (financial snapshots, templates, schedule projection); no schema migration or historical rewrite. Candidate SHA and evidence belong in final receipt. No deployment or working writes authorized by this plan.

## Proposed catalog supplement, not an approved import

Read-only working catalog inspected 2026-12-20: 97 identities, including inactive records and aliases. No sewer straight pipe in metres matching Ø50 or Ø110. Fittings in pieces are distinct. `materials-create-candidate.json` proposes exactly the two owner-specified pipes, canonical unit м, SEWER / PIPE, stable IDs allocated by the existing writer. No prices, brands, arbitrary IDs or other attributes invented. No insertion into price book. No updates or reclassification in the packet.

- MAT-2026-0005: Труба Ø20, water source evidence; current projection supports cold and hot water.
- MAT-2026-0052: Труба 25 ППР Henco с фольгой, explicit PPR in canonical name; existing projection supports cold and hot water.
- MAT-2026-0084: Труба 32, generic name and heating-origin packet, no confirmed water classification. Excluded pending separate material evidence; do not infer applicability from diameter.
- Existing prices remain authoritative. A new pipe without price remains UNPRICED, not zero. Owner may supply price later through existing price workflow.

## Owner-approved release sequence only

1. Separate explicit authorization for exact release candidate and two-row catalog import. Verify current live SHA, target service/database identity and single writer, auto-deploy OFF, release lease, actual cost $0. Confirm no concurrent changes to catalog or application. If changed, stop and reassess.
2. Arrange write freeze covering estimate/template, catalog and business writers. Establish fresh complete recoverable backup of working DB, verify restoration evidence for that point and exact rollback source availability; no new paid resources. Record baseline counts, canonical IDs, estimate versions and financial snapshots. If reliable recovery or freeze cannot be established, do not proceed.
3. Use existing authenticated materials bulk preview, check exact two new selected rows, collision/idempotency digest and no updates. If conflict or already present, stop and reconcile without creating duplicates. Confirm only owner-authorized rows; verify allocated IDs, SEWER/PIPE/м, active status, absent prices and unchanged existing identities/history. No direct SQL business writes.
4. Deploy exact receipt SHA manually to existing authorized working service. Verify live commit, health, logs, data integrity and catalog projection; never use latest main. No synthetic customer/estimate records in working DB unless separately authorized. Do not change schema. If smoke fails, keep write freeze and follow rollback below.
5. Restore authorized access after guards pass. Owner acceptance: add Ø50 and Ø110, add cold/hot Ø20/25 with a fixture, edit/delete lines, check sums on all three tariffs, distinguish 0 montage from missing pipe price, save/reopen estimate, save/apply template and check manual rate resets to 0, historical snapshot remains unchanged. Check phone and desktop. Verify schedule dates for legitimate operation only. Record exact commit, catalog receipt and acceptance status.

## Rollback / protection of new estimates

- Before any new estimate/template writes: rollback exact prior source after freeze, verify working health and old records. Additive canonical catalog rows may be retained (not deleted); use normal authorized catalog lifecycle only if needed and references allow. Never rewind the material ID sequence or delete history.
- After new writes: old code can read new estimate lines/history and stored template JSON (prior qualification); **old writer is not qualified to edit/apply new magistral snapshots/templates**. Freeze business writes BEFORE any fallback. Preserve fresh backup including all postrelease records, do not overwrite new snapshots or restore a pre-release backup wholesale. Read-only fallback only if enforced, otherwise keep service in maintenance; roll forward to compatible exact candidate or corrected source after qualification. Restore only with owner authorization and proven reconciliation preserving later records and finances. Never silently downgrade financial semantics or repair historical schedule records in this block.
- No alterations to main, PROD, AI gateway or other TEST environment; no new infrastructure.

Schedule patch preserves the civil SQL DATE returned by pg instead of converting local midnight to UTC, with exact date and timestamp assertions. Existing historical schedule data is not rewritten; any historical discrepancy is a separate authorized audit.
