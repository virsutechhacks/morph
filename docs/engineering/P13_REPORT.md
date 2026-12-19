# Phase 13 verification, 2026-12-20

Phase 13 (AD-49) covers reliability, security, performance, real-website compatibility and the comparison correction, on `phase-7-context`. Everything here was measured in the running Electron application or in the test suites listed under [Verification record](#verification-record). Opt-in suites that did not run are named.

## Summary

| Task                 | Result                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| P13-01 Comparison    | Done. Validated plan `compare` pairs now feed deterministic alignment. Related rows show separately from equivalent rows. Verified offline only.    |
| P13-02 Planning      | Done. The AD-48 fix is kept. The fields are defined separately. A repair now names the rule that was broken. Both exact live rejections are pinned. |
| P13-03 Compatibility | Done. All 8 public sites in Electron, zero Gateway requests. Evidence matched the live page for 47 of 50 records.                                   |
| P13-04 Performance   | Done. Measured, with no material bottleneck found. No optimization was made, so no improvement is claimed.                                          |
| P13-05 Security      | Done. One critical issue: the packaged app bundled the development key. It is fixed and guarded by a test.                                          |
| P13-06 Packaged      | Done. The packaged benchmark ledger is implemented and verified. All 4 packaged checks pass.                                                        |
| P13-07 Live          | Run once on the development path, and it **failed in planning**. Claims P13 1–2 were used, **29/31** combined. Generation never dispatched.         |
| P13-08 Visual audit  | Done. A 22-screenshot gallery covers every component in both themes. Findings are below.                                                            |

## P13-01 Comparison alignment

- **Commits:**
  - `58e2b46`: `alignComparison` and the renderer;
  - `2929cd3`: E2E and screenshots.
- **Input.** Only `relationships` with intent `compare` from the validated and grounded plan, the same `intent` the workspace event carries. Each pair must link cited points from _different_ sources. Same-source, uncited and already-equivalent pairs are ignored.
- **Equivalent rows.** These need the same normalized label, as before.
- **Related rows.** A model pair becomes a related row only when its two points share a _distinctive_ term:
  - stems are taken from the label and text, with camel case split and stop words removed;
  - a distinctive term appears in at most max(2, ⌊n/2⌋) of the n cited items;
  - the term must touch the label on at least one side.
  - The row shows "Related" with "Shared terms: …" in source words, and the caption says the pairs are "not proven equivalent".
- **Kept separate:**
  - _unmatched_: uncorroborated pairs;
  - _ambiguous_: groups whose union-find needs more than one point from the same source.
  - Both are listed under "Other points". Nothing is merged and no value is invented. Missing cells read "Not in captured evidence", and a related row's empty side reads "No paired point".
- **Evidence.** Every displayed value keeps its citation chip.
- **Tests.** 8 new unit tests, 15 in total. The Electron/Tauri case:
  - renderer ↔ WebView is paired (terms browser, renderer, web);
  - multi-process ↔ Core and renderer ↔ Core stay separate;
  - every item is placed exactly once;
  - text-only and common-term overlaps are rejected.
- **E2E.** One test renders two real fixture pages with paraphrased headings: 9 points, 1 related row with S1 and S2 citations.
- **Screenshots.** [light](../design/screenshots/p13/fixture-comparison-related-light.png) · [dark](../design/screenshots/p13/fixture-comparison-related-dark.png)
- **Not verified live.** The P13-07 run failed before generation.

## P13-02 Planning reliability

- **Field separation (`78b53df`).** The policy now gives each field one job:
  - presentation is the layout intent;
  - groups organize cited ids;
  - relationships pair two cited ids;
  - interactions list local controls only.
- **AD-48 regression.** The exact AD-48 rejected response is pinned. It validates and keeps its 3 compare pairs. A `navigate` variant is still rejected.
- **Repair feedback (`9e725e2`, `2087199`).** A repair prompt now names the rule the previous attempt broke. Each sentence is fixed and built only from the reason kind, the JSON path and the Zod code: never model text, page text or offending values, at most 6. Before this, a repair only said that the prior attempt failed.
- **Diagnostics.** Retained for authorized benchmarks only:
  - P13: a ledger is required;
  - development: a flag is required.
  - The directory is 0700 and the file 0600, at most 16 records, Git-ignored.
  - `pnpm --filter @morph/api run replay:planning --clear` removes them (`0764419`). It has been run, and the directory is absent.
- **Validation.** Not weakened. Unknown capabilities still fail.

## P13-03 Real-website compatibility

`pnpm test:compat` (`MORPH_PUBLIC_COMPAT=1`, `51a4b72`) opens each site in the real Electron browser:

- consent capture;
- context inspection;
- evidence checks against the live page's own text, read in an isolated world;
- Load more where the page supports it.

There are no Gateway requests and no bypass of site restrictions.

| Site                       | Navigation | Eligible | Capture            | Content       | Evidence           | Limitations                                                             |
| -------------------------- | ---------- | -------- | ------------------ | ------------- | ------------------ | ----------------------------------------------------------------------- |
| Wikipedia (Photosynthesis) | 1.9 s      | yes      | 110 ms, 248 blocks | article       | 6/6 exact          | —                                                                       |
| Hacker News                | 1.9 s      | yes      | 30 ms              | dataset of 30 | 3 exact, 3 partial | "by" and "\|" glue in fields (OPEN_ITEMS 24); Load more found no growth |
| GitHub repository          | 1.9 s      | yes      | 40 ms              | data page     | 6/6 exact          | Typed `data` because of its file listing (OPEN_ITEMS 24)                |
| MDN                        | 0.9 s      | yes      | 49 ms              | reference     | 6/6 exact          | Partial capture reported                                                |
| arXiv abstract             | 1.9 s      | yes      | 22 ms              | article       | 9/9 exact          | —                                                                       |
| Electron docs              | 1.9 s      | yes      | 25 ms              | article       | 6/6 exact          | —                                                                       |
| Tauri docs                 | 0.9 s      | yes      | 16 ms              | article       | 6/6 exact          | —                                                                       |
| quotes.toscrape.com/scroll | 2.9 s      | yes      | —                  | dataset of 10 | exact              | Load more added 30 in 2.0 s                                             |

Context search took 1–8 ms and assembly 0–3 ms. The partial Hacker News matches are the documented glue-text limitation, so no extractor change was made.

The check's own reference text was corrected three times, so it reads the live page faithfully. It now covers:

- open shadow roots (GitHub);
- image alt text together with its caption;
- stripped footnote markers (Wikipedia).

## P13-04 Reliability and performance

`performance.spec.ts` (`f665690`) and a cancellation test (`12af7fb`), on a macOS arm64 development build:

| Measure                                                      | Median         | p95 / max                      |
| ------------------------------------------------------------ | -------------- | ------------------------------ |
| Window shown                                                 | 276 ms         | 604 ms (cold)                  |
| Shell interactive                                            | 386 ms         | 747 ms                         |
| API ready                                                    | 393 ms         | 754 ms                         |
| Tab switch (24)                                              | 5 ms           | 9 ms                           |
| View resize (6)                                              | 11 ms          | 23 ms                          |
| 8 collections × 100 records, 40 stream updates to completion | 1,106 ms       | —                              |
| Renderer frames during that stream                           | 83 frames      | max gap 14 ms, none over 50 ms |
| Main-process event loop during that stream                   | —              | max gap 8 ms                   |
| Navigation while streaming                                   | 32 ms          | —                              |
| Local search over 800 records                                | 26 ms          | 55 ms                          |
| Cancellation (client, then upstream abort)                   | 2.7 ms, 3.8 ms | —                              |

- **Generation does not block browsing.** In the live run, switching tabs mid-generation was also timed (`browsingSwitchMs`).
- **Frame sampling.** Electron's `longtask` observer reported nothing, so frames are sampled with requestAnimationFrame. A deliberate 120 ms block confirms the sampler detects stalls.
- **Not separately measured:** the DB worker, capture, context assembly and cache reuse. They are already off the main thread or bounded, and appear within the timings above.

## P13-05 Security audit

| Area                                                    | Finding                                                                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Website views                                           | Sandboxed, context-isolated, no Node, no preload bridge.                                                                                                               |
| Trusted window                                          | Sandboxed and isolated. CSP set. The preload exposes typed commands only.                                                                                              |
| IPC                                                     | Sender check: main frame, trusted webContents and origin. New tests cover untrusted contents, subframes, website URLs, a null frame and a look-alike host (`7c51eb5`). |
| Permissions, devices, display media, downloads, pop-ups | Denied or handled by explicit handlers.                                                                                                                                |
| Navigation                                              | `will-navigate` and `will-redirect` controls are in place. Certificate errors are shown and never bypassed (smoke).                                                    |
| Workspace open                                          | HTTPS only, no embedded credentials, replay-protected.                                                                                                                 |
| Local API                                               | Loopback only. Constant-time token comparison.                                                                                                                         |
| Credentials                                             | Main and API only, never in the renderer. safeStorage in packaged builds. Redaction on output.                                                                         |
| Diagnostics                                             | Bounded, restricted and removable (`99723ac` tests).                                                                                                                   |
| **Packaged bundle**                                     | **Critical, fixed (`93d9c14`).**                                                                                                                                       |

**The packaged bundle issue.**

- **What it contained.** electron-builder ignores a linked workspace package's own `files` list. The macOS package therefore contained, inside `app.asar` under `node_modules/@morph/api/`:
  - the developer's `apps/api/.env.local`, with the real Gateway key;
  - the budget ledgers;
  - the package sources and tests.
- **Fix.** The app's `files` now excludes:
  - `.env*`, `.p*-budget` and `.planning-diagnostics`;
  - `src`, `scripts`, `test`, `tsconfig` and the build info of every `@morph` package.
- **New check.** A packaged test (`274002d`) scans file names, the asar header and the archive bytes for key-shaped strings. Only the redaction pattern itself matches.
- **What was never exposed.** The build directory is Git-ignored and was never committed or pushed. The affected local build has been overwritten.
- **Recommendation.** If any earlier packaged build was copied off this machine, the owner should rotate the key.

## P13-06 Packaged application

- **Package.** `pnpm package:dir` produces an unsigned macOS arm64 directory.
- **Packaged checks** (`packaged.spec.ts`, 4 of 4 pass, isolated profiles):
  1. the static export is served with no Next server, and the managed API starts;
  2. a fake key is accepted, kept across restart and removed;
  3. benchmark accounting:
     - unset, a directory without `.p13-budget`, a symlink and a relative path each report `accounting: "session"`;
     - a valid ledger reports `"ledger"`;
     - no claims are made;
  4. no credentials, ledgers or diagnostics are bundled.
- **Accounting fix (`333c7f7`, `53f96b0`).**
  - **Variable.** `MORPH_BENCHMARK_LEDGER` is read only in packaged builds. It must be an absolute, real (non-symlink) directory that contains `.p13-budget`.
  - **With it.** The packaged API claims the same restart-safe P13 slots as development, and it refuses before dispatch when any earlier ledger is not exactly as recorded.
  - **Without it.** The in-memory session allowance applies.
  - **Health.** It reports which mode is in effect.
- **Packaged live run.** Not done. A real key must be entered by the owner in Settings › API connection. The agent never handles it.

## P13-07 Live benchmark

- **Authorization.** One attempt on the development path. `MORPH_P13_AUTHORIZED=yes` was set for the run only and has been removed.
- **Workspace.** The Electron and Tauri process-model pages, with a pack confirmed by a zero-Gateway probe.
- **Analysis attempt 1** (P13-1, 3.05 s, 2,487 tokens). Rejected as `markdown-fence`: the whole JSON object was wrapped in a fenced code block. Unwrapped, it was fully valid and grounded:
  - interactions: `select`, `inspect-source` (the AD-48 fix held);
  - compare pairs: e1↔e7 and e3↔e12.
- **Repair** (P13-2, 1.70 s, 2,272 tokens). Rejected as `invalid_evidence`: `relationships.2.right` named e11, which no group cites.
- **Generation.** Never dispatched. The last non-reserve slot cannot cover an analysis and a generation, so the run stopped. Combined use is **29/31**, and the protected reserve is unused.
- **Failure handling.** The failure state appeared correctly ([screenshot](../design/screenshots/p13-live/workspace-failure.png)).
- **Retained texts.** Both contain only enum values and ids. They are pinned as regression tests (`ad49Fenced`, `ad49Ungrouped`), then the diagnostics were cleared.
- **Follow-up.** After the run, repairs name the broken rule, as described under P13-02. This is not yet checked live.
- **Owner decision requested.** Should a single outer ```json fence be accepted before strict validation? It would have saved this run's first attempt. It relaxes the output-format rule, so it is not implemented.
- **Packaged run.** To run through the packaged app under a new authorization:
  1. launch with `MORPH_BENCHMARK_LEDGER=<repo>/apps/api`;
  2. enter the key in Settings › API connection;
  3. confirm health reports `ledger`.
     Only one non-reserve attempt remains, so a new allocation is needed.

## P13-08 Phase 14 visual audit

- **Sources.** The authentic captures are the P12 live interfaces in [`p12-live`](../design/screenshots/p12-live/), plus a gallery of every registered component rendered from real fixture evidence.
- **Gallery.** It was rendered through the official renderer in [`p13-audit`](../design/screenshots/p13-audit/), via `MORPH_VISUAL_AUDIT=1 pnpm exec playwright test tests/e2e/visual-audit.spec.ts`.
- **Labelling.** Gallery programs were written to reach every component. They are fixture captures, not generations. Nothing was redesigned.

| Area                    | Problem observed                                                                                                                                                                                                   | Components                           | Screenshot                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | ---------------------------------------------------------- |
| Hierarchy               | Each record repeats its kind as an eyebrow label ("Products", "Records", "dataset"). Field labels come from source class names ("Sitestr", "Subline by \|").                                                       | RecordList, CardCollection, Timeline | `fixture-records-*`, `p12-live/news-morph-*`               |
| Hierarchy               | Fields run inline as "Price $12.50 Rating 4.6 stars Summary …", with labels and values at equal weight.                                                                                                            | RecordList, CardCollection           | `fixture-records-*`                                        |
| Citations               | The evidence chip sits alone on its own line under every record. A standalone Citation renders as an orphan chip.                                                                                                  | RecordList, CardCollection, Citation | `fixture-records-*`, `fixture-insight-preview-*`           |
| Separators              | Rules between every record and above the first one, and between accordion items.                                                                                                                                   | RecordList, Accordion                | `fixture-records-*`                                        |
| Controls                | Search, filter and sort render as three equal-width native fields stacked above the content. The workspace stacks Search and Filter vertically.                                                                    | Search, RecordFilter, RecordSort     | `fixture-records-*`, `p12-live/workspace-*`                |
| Charts                  | Plots use about a third of the card, with a large empty band below. There are no axis values or record names: the legend repeats "Price · $12.50", so bars cannot be identified. Bars are pure white in dark mode. | BarChart, LineChart                  | `fixture-insight-*`                                        |
| Metric                  | Only the field label shows ("Price"), with no record name. Chip ids ("2.1") are exposed.                                                                                                                           | Metric                               | `fixture-insight-*`                                        |
| Accordion               | Every summary shows the record kind ("Products") rather than its title, so items cannot be told apart.                                                                                                             | Accordion                            | `fixture-insight-preview-*`                                |
| Data table              | One "Field" column holds the record kind, and the values are pipe-joined into one cell ("Graphite Notebook \| $12.50 \| …") instead of one column per field.                                                       | DataTable                            | `fixture-records-table-*`                                  |
| Comparison              | A dense table with a mostly empty "Attribute" column and repeated labels. Related and separate sections are long.                                                                                                  | ComparisonTable                      | `p13/fixture-comparison-related-*`, `p12-live/workspace-*` |
| Composition             | A two-column Grid leaves large empty areas next to short content. The cards are uneven heights.                                                                                                                    | Grid, CardCollection                 | `fixture-records-cards-*`, `p12-live/workspace-*`          |
| Timeline                | Just a left rule with no markers or dates. It looks the same as RecordList.                                                                                                                                        | Timeline                             | `fixture-insight-timeline-*`                               |
| Article / SourcePreview | No reading typography distinct from records. The preview is a thin quote bar.                                                                                                                                      | Article, SourcePreview               | `fixture-insight-preview-*`                                |
| Loading                 | Stages are small dot text with no skeleton or layout reservation. Completed and pending stages are hard to tell apart.                                                                                             | Progress                             | `fixture-loading-*`, `fixture-streaming-*`                 |
| Failure                 | A technical message in warning colour ("The plan references evidence outside the authorized selection."), with no plain-language explanation or next step. "Try again" has low contrast in dark mode.              | Failure state                        | `fixture-failure-*`                                        |
| Narrow width            | At 820 px the two-column chart Grid is kept, and the charts become cramped.                                                                                                                                        | Grid, charts                         | `fixture-insight-narrow-*`                                 |
| Composer                | Interaction names appear as loose text above the objective field.                                                                                                                                                  | Morph composer                       | `p12-live/wikipedia-morph-*`                               |

No horizontal overflow or overlap appeared in these captures, and both themes render the same structure.

## Commits

On `phase-7-context`, after `ac8b599`. Each is a small Conventional Commit with no attribution trailer. Nothing was pushed, merged, amended or rewritten, and no dependency was added.

| Commit    | Change                               |
| --------- | ------------------------------------ |
| `99a6704` | AD-49 decision and registry          |
| `58e2b46` | Comparison alignment from plan pairs |
| `2929cd3` | Comparison E2E and screenshots       |
| `78b53df` | Planning field separation, AD-48 pin |
| `076f556` | P13 ledger                           |
| `333c7f7` | Packaged benchmark ledger            |
| `0764419` | Diagnostics `--clear`                |
| `51a4b72` | Compatibility suite                  |
| `f665690` | Performance suite                    |
| `12af7fb` | Cancellation latency                 |
| `7c51eb5` | IPC sender tests                     |
| `99723ac` | Planning log tests                   |
| `93d9c14` | Packaged credential exclusion        |
| `53f96b0` | Health accounting mode               |
| `274002d` | Packaged ledger and bundle checks    |
| `9e725e2` | Repair feedback and AD-49 pins       |
| `7fe7ca0` | Live run measurements                |
| `58474cf` | Visual audit gallery                 |
| `2087199` | Exhaustive repair-feedback table     |
| `b902dbe` | Lint fix in the live spec            |

## Verification record

Run after the last code change (`b902dbe`), on macOS arm64:

| Command                                                               | Result                                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm build`                                                          | pass                                                                                                    |
| `pnpm typecheck`                                                      | pass                                                                                                    |
| `pnpm lint`                                                           | pass, no warnings                                                                                       |
| `pnpm test`                                                           | 474 passed in 42 files                                                                                  |
| `pnpm test:e2e`                                                       | 74 passed, 28 skipped                                                                                   |
| `pnpm test:smoke`                                                     | 11/11 passed                                                                                            |
| `pnpm package:dir`, then `playwright test tests/e2e/packaged.spec.ts` | 4/4 passed                                                                                              |
| `pnpm audit --prod`                                                   | no known vulnerabilities                                                                                |
| `pnpm test:compat`                                                    | 8/8 passed (run earlier in this phase, before the repair-feedback change, which does not touch capture) |
| `MORPH_VISUAL_AUDIT=1 … visual-audit.spec.ts`                         | passed                                                                                                  |

The 28 opt-in skips in `test:e2e` are:

- 8 compatibility;
- 11 public smoke;
- 5 live Gateway (P8, P9, P10, P12 single, P12 workspace);
- 3 screenshot sessions;
- 1 visual audit.

The compatibility, smoke and visual-audit tests were run separately, as listed. The live Gateway tests are not run without authorization.

## Limitations

- Comparison alignment and repair feedback are verified offline only.
- The packaged live path is implemented and tested without a real key, but not run live.
- The Hacker News glue fields and GitHub page typing remain the documented capture heuristics (OPEN_ITEMS 24).
- The visual findings are recorded for Phase 14 and are not fixed.
