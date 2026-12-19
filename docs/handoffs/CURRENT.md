# Phase 12 handoff, 2026-12-20

**Phase 12 is complete and awaits final review.** The core implementation is approved. P12-07 is verified: Wikipedia and Hacker News passed under AD-47, and the Electron and Tauri workspace passed under AD-48. The recurring first-attempt planning rejection is diagnosed and fixed. [Report and commands](../engineering/P12_ACCEPTANCE.md) · [Decision](../decisions/LOCK.md) · [Open items](../decisions/OPEN_ITEMS.md) · [Registry](../tasks/REGISTRY.md)

## Live workspace result (AD-48)

- **Fresh run.** No validated plan could be reused, because plans and snapshots are session-only. Fresh analysis and generation ran against the probe-confirmed pack.
- **Planning.** Flash's first plan was rejected and retained, and the single repair was verified.
- **Generation.** Hydrogen generated the workspace first time. Completion came 28.299 s after the first capture event.
- **Components.** A ComparisonTable with search and a filter, then Tabs with one SourceSection per source, each with search, sort and selection.
- **Evidence.** All 13 records sent were cited: 6 from Electron and 7 from Tauri. Evidence grouped by source, View source opened the approved address, and local interactions added no claims.
- **Comparison.** It made no false absence claims, but it aligned no rows. Each source's points sit side by side, because their headings differ. The plan's compare pairs are not used for alignment. That is open for decision.
- **Packaged path.** It was not used. A real key must be entered by the user, and packaged builds spend an in-memory allowance rather than the restart-safe ledger.

[Light](../design/screenshots/p12-live/workspace-light.png) · [Dark](../design/screenshots/p12-live/workspace-dark.png) · [Evidence light](../design/screenshots/p12-live/workspace-evidence-light.png) · [Evidence dark](../design/screenshots/p12-live/workspace-evidence-dark.png)

## Planning diagnosis

- **Cause.** The retained rejection had one violation: `interactions.0` held `"compare"`, a relationship intent, where only local controls are allowed. The rest of the plan was grounded.
- **Fix.** The policy now defines interactions, and the parser drops relationship intents misplaced there. Other unknown values still fail.
- **Replay.** The exact retained response validates offline with `pnpm --filter @morph/api run replay:planning`.
- **Not yet checked.** The fix is not verified live, and earlier rejections were not retained.
- **Retention.** Retained diagnostics stay in the Git-ignored, mode-600 `apps/api/.planning-diagnostics/` and are never committed.

## Ledger and execution boundary

Preserve the ignored empty markers:

- `apps/api/.p8-budget/` (1–3);
- `.p9-budget/` (1–11);
- `.p10-budget/` (1–3);
- `.p12-budget/` (1–7);
- `.p12v-budget/` (1–3).

Combined use is **27/28**, and the protected reserve is unused. `MORPH_P12V_AUTHORIZED` was present only during the verification run and has been removed. There were no implicit retries, no BYOK, no paid model and no credential exposure. No additional dispatch is authorized.

## Repository and checks

All work is local on `phase-7-context`, from `dde7585` through this documentation commit. Every commit is a small Conventional Commit with no attribution trailer. There was no push, merge, amend, remote change or dependency change.

After the last code change, the following passed:

- the build and the unsigned macOS arm64 package;
- typecheck and lint;
- 450 unit and integration tests in 40 files;
- 68 Electron checks with 19 opt-in tests skipped;
- `pnpm audit --prod`, with no known vulnerabilities;
- the zero-Gateway workspace probe.

## Next

The Phase 13 and 14 requirements are recorded in LOCK.md and are not authorized. **Next authorized action is none.** Do not begin Phase 13.
