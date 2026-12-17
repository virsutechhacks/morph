# Current handoff — Phase 0 architect-reviewed

- **Phase / task:** Phase 0 (P0-01 to P0-06) architect-reviewed 2026-12-18. Architect decisions AD-01 to AD-25 recorded. No task is currently authorized.
- **Git:** root `morph/`, branch `main`. Phase 0 documentation committed by owner authorization as the initial commit (`git log -1`). No remote, nothing pushed.
- **Completed work (this update):**
  - AD-01 to AD-25 recorded in LOCK.md, with baseline lines amended (managed local Fastify; Vite test-only).
  - SYSTEM.md updated: API service lifecycle, loopback auth, safeStorage credentials, model variables, combined semantic request, repair limit, hosted search disabled, free models only, public content only.
  - BOUNDARIES.md: managed API session and error contract rows, plus the preload invariant.
  - COMPATIBILITY.md: versions marked as candidates, approvals noted, F00 experiment list (section 2a) added, models set to AD-14, benchmark cut to 12 calls.
  - OPEN_ITEMS.md: all 16 items resolved, with outstanding work tracked.
  - `apps/api/.env.example` now includes `MORPH_ANALYSIS_MODEL` and `MORPH_GENERATION_MODEL`.
  - AGENTS.md skill and Gateway rules tightened (AD-20, AD-17).
  - REGISTRY.md: P0 marked architect-reviewed, P1-D added.
  - README status refreshed.
- **Relevant files:** `docs/decisions/{LOCK,COMPATIBILITY,OPEN_ITEMS}.md`, `docs/architecture/SYSTEM.md`, `docs/contracts/BOUNDARIES.md`, `docs/tasks/REGISTRY.md`, `apps/api/.env.example`, `AGENTS.md`, `README.md`, this file. FRONTEND_PLAN.md and the F00–F06 definitions are unchanged.
- **Verification:**
  - `apps/api/.env.local` is git-ignored.
  - No code, manifests or installs.
  - No Gateway calls.
- **Known issues / outstanding (see OPEN_ITEMS.md section C):**
  - `THESYS_API_KEY` is not configured (user action).
  - Account free-model availability is unknown.
  - The 10 F00 compatibility experiments haven't run, so every compatibility claim is unverified.
  - The 12-call Gateway benchmark needs the key and authorization.
  - Node 24.24.0 isn't installed (26.13.1 present); installing it needs authorization.
  - The exact lucide-react version is due at F00.
- **Unresolved blockers:** none for Phase 1 design. F00 is blocked on P1-D design approval (AD-24).
- **Next authorized action:** none. The architect authorizes P1-D (UI/UX design) when ready.

## Future handoff template

Phase and task ID, status, scope, actual branch/diff, completed work, changed paths, completed acceptance criteria, verification commands/results, known issues, unresolved blockers/decisions, next authorized action. Update this file truthfully before an agent switch. No API secrets or private source content.
