# VBOS Clean — local engineering knowledge index

**Scope:** VBOS Clean only. Initial checkpoint 2026-12-04; documentation candidate until adopted. This is a navigation and continuity record, not a second governance authority, release register, or task authorization. Universal management rules are shared through APPs; business rules, architecture, research, decisions and lessons belong to this repository. Do not import another application's business rules.

## Start here
- [Local AGENTS](../../AGENTS.md), [local governance](../../PROJECT_GOVERNANCE.md), [execution gate](../../CODEX_USER_GATE.md), locally adopted [universal v1.1.0](../governance/VAHRAM_APP_UNIVERSAL_GOVERNANCE_v1.1.0.md) and [bounded contract](../governance/BOUNDED_CHAT_WORK_CONTRACT_v1.1.0.md). A newer central version is not automatically adopted.
- [Capability and migration register](VBOS_CLEAN_ACCEPTANCE_MIGRATION_REGISTER_20261116.md) is a dated historical checkpoint; [README](../../README.md) and existing Build Packets contain domain contracts. Current exact source, deployment, authority and acceptance receipts supersede dated snapshots where proven. Do not infer current PROD from historical TEST.
- [APPs common governance](https://github.com/VahramSargsyan/vbos-app/tree/main/docs/governance) supplies common management principles and navigation, not VBOS Clean-specific runtime decisions. Respect local adoption and in-flight gates.

## Local decision index
| Decision / scope | Source / status |
|---|---|
| Maintain standalone PostgreSQL/Node application; preserve stable main, canonical data, original legacy, separate TEST and explicit PROD gate | Local AGENTS and PROJECT_GOVERNANCE; actual local authority applies. |
| Prefer ordinary ChatGPT Plus for everyday VBOS business operations; Work only where needed and authorized; additional spend $0 unless explicitly approved | [Owner goal and KPP continuation index](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7409470707), AI-01 scope; do not treat as permission for a new task or PROD. |
| Keep AI-01 CRM synthetic TEST separate from occupied Clean TEST and PROD; preserve single canonical writer, approval/digest/idempotency guards and revoke access | [Qualified CRM candidate and scope](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7403213374), [allocation evidence](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7403597251). |
| Functional TEST, required security evidence, owner acceptance and PROD release are separate facts | [KPP continuation index](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7409470707); no mandatory gate waived. |

## Local research, proofs and lessons
| Subject | Evidence and reusable conclusion |
|---|---|
| Hosted executor / recovery and rollback | [Merged PR #47](https://github.com/VahramSargsyan/vbos-clean/pull/47). Reuse the scoped result, not an unqualified assumption of hosted acceptance. |
| Bounded secret-free GitHub transport | [Merged PR #51](https://github.com/VahramSargsyan/vbos-clean/pull/51). Not permission for unrestricted execution. |
| Private tool transport / AI-00 | [AI Build Packet PR #40](https://github.com/VahramSargsyan/vbos-clean/pull/40), [warm HTTPS probe](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7402499320), [compact inherited evidence](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7409470707). Warm HTTPS is not cold-start proof; catalog discovery is not a business write. |
| AI-01 CRM implementation | [Exact candidate and CI/PG17 evidence](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7403213374). CI 686/686, PG E2E 92/92 and targeted PG17 15/15 as recorded; inherit only unchanged dependencies. |
| AI-01 isolated hosted environment | [Hosted release](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7407845602), [schema fixes](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7408302782), [further fix](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7408428200), [owner UI acceptance](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7408501246). Do not recreate working infrastructure, repeat registration, or repeat unchanged schema/test steps. |
| Ordinary Plus CRM tools | [Catalog observed](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7409096260). This does not prove authenticated business invocation. |
| Authorization/runtime limitations | [Negative test blocked](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7409174643), [rotation receipt](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7409305090). Native rotation/config change acknowledged; actual old-credential rejection not proven. Do not retry blocked paths without new access/evidence, infer PASS, or bypass mandatory protections. |

## Current continuation pointers (not a live status mirror)
- AI-01: [current-state capsule](https://github.com/VahramSargsyan/vbos-clean/pull/40#issuecomment-7409470707), then follow superseding checkpoints in PR #40. At this capsule, hosted E2E NOT_RUN, security evidence BLOCKED, temporary grant not activated. Verify only relevant mutable facts. This documentation task does not authorize activation or another executor.
- Other domains (CRM, estimator/materials, finance, SOP, UI, planning): use the existing README/domain Build Packet and status/release records. A complete pointer inventory and research archive reconciliation has not been performed; unknown entries remain UNKNOWN. Add verified pointers when working in the relevant authorized domain, rather than launching a duplicate historical audit.

## Maintain during normal work
When the owner makes a material decision, an experiment yields an actionable result, a defect changes understanding, a proof is obtained or a block stops, preserve it in the existing task record with date, source, exact scope, status, evidence, decision validity, and concrete revalidate-if/next-safe-action. Update this index for reusable local knowledge and pointers to latest capsules, not routine microsteps. Preserve earlier evidence and mark superseded decisions with a replacement link; do not delete history. Record rejected options and why they failed; reconsider only with new evidence. An executor should not ask the owner to repeat known facts or consent within the same valid scope. Required checks, material new decisions, permissions, recovery and PROD gates remain intact.

A new chat reads AGENTS, accepted rules, this index and the relevant current capsule; then verifies changed facts only. Public GitHub contains sanitized engineering knowledge and non-sensitive links, never credentials, business records, private exports or secret-derived values. If a write cannot be saved, state it explicitly. No background automation, new spending, runtime actions or permissions are implied by this index.
