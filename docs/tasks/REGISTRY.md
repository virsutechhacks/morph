# Task registry — planning state

Phase 0 (setup, research and governance) ran under the owner's Phase 0 master instruction and was architect-reviewed on 2026-12-18. All F tasks are NOT_STARTED, and none is authorized for implementation. Owner/orchestrator must approve one task explicitly, and the agent may not silently change status or begin another task.

| Task | Status | Dependency |
|---|---|---|
| P0-01 — Repository and environment inspection (read-only) | DONE: architect-reviewed | — |
| P0-02 — Git init, .gitignore, OpenUI skill, backend env example | DONE: architect-reviewed. Outstanding: `THESYS_API_KEY` not configured (user action) | P0-01 |
| P0-03 — Dependency compatibility and Gateway model research | DONE: architect-reviewed. Versions accepted as candidates (AD-01); locking pending F00 experiments | P0-02 |
| P0-04 — Architecture consolidation | DONE: architect-reviewed. Decisions recorded as ADR-008, AD-01–AD-25 | P0-03 |
| P0-05 — Cross-agent synchronization | DONE: architect-reviewed | P0-04 |
| P0-06 — Phase 0 verification | DONE: architect-reviewed | P0-01–P0-05 |
| P1-D — Architect-approved UI/UX design (AD-24) | NOT_STARTED (not authorized) | Phase 0 acceptance |
| F00 — Foundation and contracts boundary | NOT_STARTED | Exact version/dependency and initial design approval. Per AD-24 that means P1-D approval; F00 includes the AD-01 compatibility experiments before version locking |
| F01 — Design system and shell | NOT_STARTED | F00 |
| F02 — Tabs, sidebar and command UI | NOT_STARTED | F01; browser-core contract and real integration for completion |
| F03 — Navigation and native canvas | NOT_STARTED | F02; actual Chromium lifecycle and bridge |
| F04 — Morph View | NOT_STARTED | F03; actual capture, context, AI and OpenUI runtime |
| F05 — Workspace | NOT_STARTED | F04; actual cross-tab context engine |
| F06 — Preferences, quality and package | NOT_STARTED | F01–F05; real backend/main dependencies |

Core capture/context/database/provider/browser implementation tasks will be separately specified and authorized after frontend/foundation approval. Do not infer task scope from their existence in architecture. Any implementation blocker must be recorded with a decision request.
