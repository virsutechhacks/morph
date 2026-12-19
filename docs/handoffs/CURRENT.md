# Phase 12 handoff, 2026-12-20

**P12-01 to P12-06 are implemented and verified under AD-47. P12-07 is partial: Wikipedia and Hacker News passed live, but the Electron and Tauri workspace could not finish within the budget.** The work awaits architect review. [Report and commands](../engineering/P12_ACCEPTANCE.md) · [Decision](../decisions/LOCK.md) · [Open items](../decisions/OPEN_ITEMS.md) · [Registry](../tasks/REGISTRY.md)

## What changed

- **Credentials.** Settings › API connection saves, replaces and removes the user's Gateway key with safeStorage. It fails safe when secure storage is unavailable. Main hands the key to the managed API, which swaps it in without restarting. The renderer sees only status.
- **Auto Morph.** It is opt-in and off by default. It needs an informed acknowledgement and per-origin consent with an objective. It runs once per document and only for the active tab, with a 1.5 s settle, three runs per session and one per origin per minute. Original cancels it, and an unchanged page reuses the existing result with no request.
- **Workspaces.** When a source is lost, the workspace waits for the user to continue with fewer sources or stop.
- **Comparison.** Alignment lives in `comparison.ts`, pinned by regression tests.
- **Collections.** Each collection states how many records were captured, shown and sent.
- **Loading.** The real stages and elapsed time are shown, with Stop and Try again.
- **Prompt.** The single-source prompt library is 9.5 % smaller.

## Live result

- **Wikipedia, Photosynthesis.** A cited, grounded reading interface. First component at 19.193 s, after one analysis repair.
- **Hacker News.** All 30 stories rendered locally from one collection, 3 of them sent to the model. Search, sort and filter worked, and so did result reuse. First component at 13.198 s.
- **Electron and Tauri workspace.** Flash's first plan failed grounding and the repair passed. The ledger then refused generation before dispatch. The corrected comparison table is verified offline only.

Screenshots are in `docs/design/screenshots/p12-live/`.

## Ledger and execution boundary

Preserve the ignored empty markers:

- `apps/api/.p8-budget/` (1–3);
- `.p9-budget/` (1–11);
- `.p10-budget/` (1–3);
- `.p12-budget/` (1–7).

Combined use is **24/25**, and the protected reserve is unused. `MORPH_P12_AUTHORIZED` was present only during the live runs and has been removed. There were no implicit retries, no BYOK, no paid model and no credential exposure. Auto Morph was never enabled in benchmarks. No additional dispatch is authorized.

## Repository and checks

All work is local on `phase-7-context`, from `dde7585` (AD-47 record) through this documentation commit. Every commit is a small Conventional Commit with no attribution trailer. There was no push, merge, amend, remote change or dependency change.

After the last code change, the following passed:

- the build and the unsigned macOS arm64 package;
- typecheck and lint;
- 442 unit and integration tests in 39 files;
- 68 Electron checks, including the packaged credential test, with 19 opt-in tests skipped;
- `pnpm audit --prod`, with no known vulnerabilities;
- three zero-Gateway probes.

## Open for review

- Whether to authorize a live workspace run to verify the corrected comparison. It needs at least two attempts, or three if a repair is needed.
- Flash's first plan failed semantic grounding in 2 of 3 runs. Diagnosing it would require retaining rejected output, which needs a decision.

**Next authorized action is none.** Stop at the Phase 12 boundary.
