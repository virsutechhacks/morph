# MORPH — architecture and engineering control pack

Status: approved product scope, architecture revision 1.0 incorporating Next.js, the premium Arc-inspired design direction and ADR-008 (OpenUI Gateway-only inference). Phase 0 is architect-reviewed (2026-12-18). Phase 1 starts with architect-approved UI/UX design (AD-24). No application code exists.

MORPH is a Chromium desktop browser that transforms public webpages into source-grounded interactive interfaces and combines selected tabs into generative workspaces. Its original visual identity uses premium sidebar-first organization, not an exact clone of Arc.

## Read in order

1. AGENTS.md — binding agent governance.
2. docs/decisions/LOCK.md — decisions and change control. Architect decisions AD-01–AD-25 are recorded here. OPEN_ITEMS.md tracks outstanding work, and COMPATIBILITY.md lists candidate versions and the pending F00 experiments.
3. docs/architecture/SYSTEM.md — system design and ownership.
4. docs/contracts/BOUNDARIES.md — conceptual contracts and invariants.
5. docs/architecture/DESIGN.md — UI and design direction.
6. docs/tasks/FRONTEND_PLAN.md — ordered frontend task specifications.
7. docs/engineering/VERIFICATION.md — acceptance and tests.
8. docs/tasks/REGISTRY.md and docs/handoffs/CURRENT.md — status and cross-agent continuity.

This directory is the MORPH repository root (Git, branch `main`, Phase 0 committed, no remote). Keep AGENTS.md, CLAUDE.md and GEMINI.md at the root. No implementation task is currently authorized. Architecture changes require project owner/orchestrator approval; time limits do not authorize reduced scope.
