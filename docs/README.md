# Documentation

Index of the project documentation. Start with the architecture overview, then
read the workflow for the sprint you are working on.

## Core documents

- [Architecture](ARCHITECTURE.md) — service layout, contracts, and data flow.
- [Project concept](deliverables/PROJECT_CONCEPT.md) — the capstone thesis: kinship-bounded release, the three gates, guarantees, and evaluation plan.
- [End-to-end implementation plan](workflows/END_TO_END_IMPLEMENTATION_PLAN.md) — phased path from the current demo stack to a fully wired system.
- [Remaining biometrics implementation](workflows/BIOMETRICS_REMAINING_IMPLEMENTATION.md) — implementation-ready workflow for the remaining biometric correctness, enrolment, routing, and CI work.
- [Biometrics live verification](deliverables/BIOMETRICS_LIVE_VERIFICATION.md) — dated evidence for the threshold fix, contract parity, live upload → match → ingest → inbox flow, and the remaining fixture blocker.
- [Time Machine Phase 0](workflows/TIME_MACHINE_PHASE_0.md) — temporal graph, event simulator, kinship-bounded audience engine, and the measured over-sharing / review-load results.
- [Time Machine Phase 1](workflows/TIME_MACHINE_PHASE_1.md) — live temporal Neo4j graph, the `/dashboard/time-machine` split-screen, and the year scrubber.
- [Time Machine Phase 2](workflows/TIME_MACHINE_PHASE_2.md) — D3 force graph, event-aware slider, release lens, stale-edge ghosts, and revocation receipts.
- [Collaboration protocol](COLLABORATION_PROTOCOL.md) — roles, branches, and PR rules.
- [Mobile verification log](MOBILE_VERIFICATION_LOG.md) — device verification notes.

## Sprint workflows

- [Sprint 3 workflow](workflows/SPRINT_3_WORKFLOW.md)
- [Sprint 4 workflow](workflows/SPRINT_4_WORKFLOW.md)
- [Sprint 5 workflow](workflows/SPRINT_5_WORKFLOW.md)
- [Sprint 6 release gate](workflows/SPRINT_6_RELEASE_GATE.md)

## Deliverables

Signed PDFs and exported documents live in [`deliverables/`](deliverables/).
Regenerate them with the scripts in [`../scripts/`](../scripts/); the scripts
write their output here automatically.

| File | Description |
| --- | --- |
| `FamilyVault_Collaboration_Protocol.docx` | Signed collaboration protocol |
| `FamilyVault_Capstone_Phase-I_Report.pdf` | Phase I capstone report |
| `FamilyVault_Sprint_3_Master_Workflow.pdf` | Sprint 3 workflow export |
| `FamilyVault_Sprint_4_Master_Workflow.pdf` | Sprint 4 workflow export |
| `FamilyVault_Sprint_5_Master_Workflow.pdf` | Sprint 5 workflow export |
| `FamilyVault_Sprint_6_Final_Checkup_Release_Gate.pdf` | Sprint 6 release gate |
