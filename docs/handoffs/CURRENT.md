# Phase 14 handoff, 2026-12-20

AD-50 authorizes P14A–C only on `phase-7-context`. Clean start at `4e922cb`. P14A component and planning passes verified. P14B policy verified, shell work in progress. Reviewed the P13 audit gallery and verified the history of `93d9c14`. Preserve all 29 claims listed below. The owner confirmed replacement key configuration. No Phase 14 calls yet. The planning and service suites passed 27 tests. The ledger and API checks passed 18 tests. The design and generation tests passed 26 checks, and all five Electron gallery, Morph and workspace checks passed. Next authorized work is browser polish, secure packaging and live verification.

## Phase 13 baseline (historical)

**Phase 13 (AD-49) is complete and awaits review.**

- **Verified:** P13-01 to P13-06 and P13-08.
- **P13-07:** the live workspace run was made once and failed in planning. Generation was never dispatched.

[Report](../engineering/P13_REPORT.md) · [Decision](../decisions/LOCK.md) · [Open items](../decisions/OPEN_ITEMS.md) · [Registry](../tasks/REGISTRY.md)

## Results

- **Comparison.**
  - **Input.** Validated plan `compare` pairs now feed deterministic alignment.
  - **Related rows.** A pair becomes a related row, marked not proven equivalent, only when a shared distinctive term corroborates it. Unmatched and ambiguous points stay separate.
  - **Verification.** Offline only.
- **Planning.**
  - **AD-48 fix.** Kept and pinned.
  - **Field jobs.** Each plan field's job is now stated separately.
  - **Repairs.** A repair now names the rule that was broken, without model or page text.
- **Compatibility.**
  - **Coverage.** Wikipedia, Hacker News, GitHub, MDN, arXiv, Electron, Tauri and a public infinite-scroll site, all in Electron with no Gateway requests.
  - **Evidence.** 47 of 50 records matched exactly. The 3 partials are the documented Hacker News glue fields.
- **Performance.**
  - **Timings.** Tab switch 5 ms median. API ready 393 ms median. 800 streamed records completed in 1.1 s with no frame gap over 50 ms.
  - **Changes.** None needed, so no improvement is claimed.
- **Security.**
  - **Critical issue, fixed.** Local macOS packages bundled `apps/api/.env.local`, ledgers and sources. They are now excluded and covered by a test.
  - **Owner action.** If any earlier packaged build left this machine, rotate the key.
- **Packaged.**
  - **Benchmark accounting.** An operator ledger (`MORPH_BENCHMARK_LEDGER`) gives packaged builds restart-safe benchmark accounting, and health reports the mode.
  - **Checks.** All 4 packaged checks pass.
- **Visual audit.**
  - **Gallery.** 22 captures in [`p13-audit`](../design/screenshots/p13-audit/).
  - **Findings.** Listed by component in the report, for Phase 14.

## Live run and ledger

- **Attempt 1 (P13-1).** Rejected for a markdown fence around an otherwise valid, grounded plan.
- **Repair (P13-2).** Related id e11, which no group cites.

Preserve the ignored empty markers in `apps/api/`:

- `.p8-budget/` (1–3);
- `.p9-budget/` (1–11);
- `.p10-budget/` (1–3);
- `.p12-budget/` (1–7);
- `.p12v-budget/` (1–3);
- `.p13-budget/` (1–2).

Combined use is **29/31**, and the protected reserve is unused.

- **Authorization.** `MORPH_P13_AUTHORIZED` is removed.
- **Diagnostics.** Cleared. The two retained texts are pinned as tests.
- **Run conduct.** No implicit retries, BYOK, paid models or credential handling by the agent.

## Owner decisions

1. **The fence question.** Should a single outer JSON fence be accepted before strict validation (OPEN_ITEMS 37)?
2. **A new live allocation.** One non-reserve attempt cannot cover a workspace's analysis and generation. Packaged path when authorized:
   1. launch the packaged app with `MORPH_BENCHMARK_LEDGER=<repo>/apps/api`;
   2. enter the key in Settings › API connection;
   3. confirm `/v1/health` reports `accounting: "ledger"`.

## Repository and checks

- **Branch.** All work is local on `phase-7-context`, from `99a6704` through this documentation commit.
- **Commits.** Small Conventional Commits with no attribution trailer.
- **Not done.** No push, merge, amend, remote change or dependency change.

Run after the last code change:

- the build and the unsigned macOS arm64 package;
- typecheck and lint;
- 474 unit and integration tests in 42 files;
- 74 Electron checks, with 28 opt-in tests skipped;
- 11 of 11 public smoke tests;
- 4 of 4 packaged checks;
- `pnpm audit --prod`, with no known vulnerabilities.

The compatibility and visual-audit suites passed separately. The live Gateway tests did not run without authorization.

The decisions above are superseded by AD-50.
