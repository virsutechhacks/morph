# Phase 9 handoff, 2026-12-19

**P9 and F04 are blocked at live verification.** The owner accepted P8 and authorized AD-45 only. No subsequent task is authorized. The [Phase 9 report](../engineering/P9_MORPH.md) contains the exact verification commands, outcomes, evidence limits, local commits and pending acceptance checks. The previous handoff is available at `16c5228`.

## Stop condition

Do not send any more Gateway requests. During the first SSE route-test batch an SDK client captured fetch before the stub was installed. The first case returned an authentication failure. The two other cases had already run before discovery. Count all three as attempted dispatches. They used a dummy credential and synthetic data only. The configured development credential was untouched. No Hydrogen generation, public-page generation, live measurements or live screenshots were verified.

- P8 retains three empty markers in `apps/api/.p8-budget/`. Preserve them. Charge 3/6 P9 and 6/12 combined. Three P9 attempts remain paused and three combined attempts remain reserved.
- Test transport factories are now mocked before server creation. Vitest setup blocks external fetch. Development generation is disabled by default and requires a separate backend authorization flag. No flag was enabled. A credential alone cannot resume the benchmark.
- The development counter starts at three and is process-local. AD-44 approved persistent markers only for P8. No new disk ledger was created. [C29](../decisions/OPEN_ITEMS.md) requests owner approval for separate restart-safe P9 claims and an explicit decision on resumption. One fresh two-stage run plus a possible repair could fit the remaining P9 allocation.

## Implementation and verification

The working branch is `phase-7-context`. Work began on a clean tree at `16c5228`, with `73f3ef4` verified as an ancestor. The last implementation and test commit is `6ff067f`. This documentation commit records the contracts, architecture, compatibility, open items, verification, registry and handoff. All changes are local. No push, merge, remote change or history rewrite.

- `packages/openui-library`, `openui-runtime`, `contracts`, `action-engine` and `ai-orchestrator` implement the 24 registered components, checked CLI spec, bounded OpenUI parsing and rendering, pinned aliases, typed actions, semantic planning and streaming generation.
- `apps/api`, `apps/desktop` and `apps/browser-ui` implement authenticated SSE with source review, main-owned native view switching, per-tab session reuse, disclosure and consent, progress, stop, stale handling, refinement, source inspection and bounded loading. The inspector stays development-only. Packaged key entry is deferred and missing credentials leave browsing available.
- `pnpm run build`, `pnpm run typecheck`, `pnpm run typecheck:e2e`, `pnpm run lint` and `pnpm run package:dir` passed. `pnpm test` passed 339 tests in 31 files. `pnpm run test:e2e` passed 63 and skipped 16 opt-in checks, including both live benchmarks. The unsigned macOS arm64 package launched successfully.
- Real Electron tests used isolated local pages. Synthetic OpenUI events exercised all registered components. Six alias occurrences matched two captured records in the first layout. Original preserved document identity, history and scroll. The detached loader added eight records to reach fourteen through the development capture test surface. The main action path was tested separately. These are deterministic results only.

**Next authorized action is none.** Await the owner decision on C29 and renewed live authorization. Do not begin Phase 10.
