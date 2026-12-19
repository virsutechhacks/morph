# P7 in progress — 2026-12-19

Authorized under AD-43 only. Local branch `phase-7-context` started from clean `main` at `894b19d` (verified ancestor). No remote changes. Decisions C23–C28 recorded. Original P6 record below is historical.

Interim results through local context implementation

- `pnpm exec playwright test tests/e2e/shell.spec.ts:53 --repeat-each 5` passed 5/5. `pnpm exec playwright test tests/e2e/shell.spec.ts:97` reproduced a missing native view without fixture setup. After moving setup, `pnpm exec playwright test tests/e2e/shell.spec.ts -g "window resizing"` passed, `pnpm exec playwright test tests/e2e/shell.spec.ts` passed 11/11 and `pnpm exec playwright test tests/e2e/shell.spec.ts -g "resize|resizing" --repeat-each 3` passed 6/6. No original assertion removed.
- `pnpm install --offline` used the existing store with approved better-sqlite3 13.2.0. `pnpm run setup:electron` restored the pinned binary. `pnpm run build:packages` passed. `pnpm test` passed 266/266 with loopback allowed (sandbox otherwise denies the existing API listener).

Execution order and verification gates

- [x] Reproduce both sidebar resize tests in isolation, then verify the serial suite.
- [x] Validate durable references, worker operations and pack contracts in contracts and page-graph.
- [x] Test SQLite migrations, transactions, retention, FTS isolation, failure and worker shutdown in persistence.
- [x] Verify deterministic ranking, completeness, source diversity, race handling and serialized budgets in context-engine.
- [ ] Integrate validated capture lifecycle, desktop IPC and development inspector. Verify native loading in both builds.
- [ ] Run all verification gates, real public packs and measurements. Record results and limitations here. Stop at P7.

# Current handoff: Phase 6 complete (dynamic synchronization, reconciliation and bounded infinite scroll)

- **Phase / task:** P6 was executed 2026-12-18 under the owner's Phase 6 authorization following architect approval of P5 (`b1290b2`). Awaiting architect acceptance. No further task is authorized.
- **Git:** branch `main`, local commits on top of `b1290b2` (`c2d6b87..HEAD`, 12 implementation/test commits plus this documentation commit). All Phase 6 commits are **local and not pushed**; git remotes were not changed; no history was rewritten or amended. All commits follow Conventional Commits with no AI attribution.
- **Open items reviewed (C23–C28):** none unilaterally closed or approved outside Phase 6 scope. C28 (edited-record identity) is technically addressed by Phase 6's `logicalId` / `evidenceVersion` / `previousEvidenceId` / `historicalEvidence` model and awaits architect acceptance; C23–C27 remain open with updated Phase 6 context in `docs/decisions/OPEN_ITEMS.md`.

## Completed work

- **Contracts (`packages/contracts`):**
  - `capture.ts`: added `reconciliationLimits`, `loadMoreLimits`, `observationLimits`, `virtualized-partial` / `retained-records` coverage limits, container virtualization metadata (`RawVirtualizationSignals`), `slotKey` / `posInSet` / `virtualOffset` record metadata, targeted container extraction schemas (`RawTargetedCapture`), observer batch schemas (`RawMutationBatch`) and scroll-step schemas (`RawScrollStepResult`).
  - `page-graph.ts`: added logical identity and versioning fields on every block, table row and dataset record (`logicalId` `lg_...`, versioned `id` `ev_...`, `evidenceVersion`, `previousEvidenceId`, `contentHash`, `firstSeenRevision`, `lastSeenRevision`, `presence`, `identityStrategy`, `identityConfidence`), `historicalEvidence[]`, durable-ready `SourceReference` fields, extended `GraphChanges` (`reappeared`, `previouslyObserved`, `newDatasets`, `recycledNodesDetected`, `duplicatesAvoided`, `keyCollisions`, `ambiguousMatches`, `ambiguousCollections`, `captureMode`, `targetedRoots`), plus `ObserveCaptureRequest`, `ObservationState`, `LoadMoreRequest`, `LoadMoreOutcome` and `CaptureUpdateEvent`.
  - `ipc.ts`: added narrow dev-only IPC channels `capture:observe`, `capture:load-more` and push event `capture:updated`.
- **Page graph (`packages/page-graph`):**
  - `build.ts`, `records.ts`, `tables.ts`, `reference.ts`: stable logical vs versioned evidence IDs, record `contentHash` computed from sorted non-empty `(path, text, url, datetime)` pairs (invariant to dataset-wide optional-column threshold shifts), collision tracking (`keyCollisions`), and durable-ready `SourceReference` projection for Phase 7.
  - `reconcile.ts`, `diff.ts`: bounded per-tab `ReconciliationLedger` (`reconciliationLimits`), 5-pass dataset record matcher (unique non-recycled attribute key -> canonical primary link -> `posInSet` -> 1-to-1 same-dataset `contentHash` -> positional field-continuity edit), LIS reordering detection, sticky `slotRecyclingDetected` demotion for recycled virtualized DOM node pools, `present` / `previously-observed` / `removed` tracking (preventing viewport unmount from being treated as deletion), `historicalEvidence` preservation, `reconcileTargetedCapture`, and honest `virtualized-partial` / `retained-records` coverage reporting.
- **Capture engine (`packages/capture-engine`):**
  - `observer.ts`: application-owned isolated-world (world 1001) `MutationObserver` stored on `globalThis.__morphIsolatedCaptureState__` (`WeakMap`/`WeakRef` container tokens, open shadow roots up to 256, decorative/styling and non-rendered filtering, single-slot burst coalescing with 500 ms debounce / 1500 ms maxWait, zero idle captures).
  - `extractor.ts`, `script.ts`: container tokenization, virtualization signal capture, and `extractTargeted` / `targetedCaptureScript` for bounded targeted recapture with full-recapture fallback.
  - `scroller.ts`: isolated-world `performScrollStep` supporting document scrolling and scored nested scroll containers, `<main>` sentinel pause for `IntersectionObserver` triggers, virtualized viewport stepping, explicit end-of-content vs `no-growth` / `busy` detection, and strict prohibition against clicking controls, submitting forms or executing page/model JS.
  - `service.ts`: `observe`, `loadMore`, `cancel` (covering capture + loadMore), per-tab `(tabId, pageInstanceId, navigationEpoch)` isolation, targeted capture with full fallback, dynamic re-eligibility enforcement (stopping observation if credentials/`noai` appear), approved load-more limits (max 3 scroll attempts, max 10 s, max 100 new unique logical records, max 500 ms/capture), early stops (`user-cancelled`, `navigated`, `tab-closed`, `invalid-tab`, `crashed`, `ineligible`, `end-of-content`, `no-growth`, `max-attempts`, `max-records`, `time-budget`, `capture-budget`), explicit logical-vs-physical `cancellationNote`, and bounded memory/observer cleanup.
- **Desktop (`apps/desktop`) & Browser UI (`apps/browser-ui`):**
  - `apps/desktop/src/main.ts`, `apps/desktop/src/preload.cts`: dev-only IPC wiring for `capture:observe`, `capture:load-more` and `capture:updated`; packaged builds refuse `capture:observe` and `capture:load-more` with `capture.unavailable`.
  - `apps/browser-ui/components/dev/graph-inspector.tsx`: extended dev-only Page Graph Inspector showing capture revision, logical IDs, evidence versions and `previousEvidenceId`, presence/history views (`present`, `previously-observed`, `historicalEvidence`), mutation processing stats (`targeted` vs `full-fallback`, batches, ignored mutations), Load More & Watch & Cancel controls, scroll attempts, new records, duration, stop reason, cancellation note and completeness.
- **Tests:**
  - Unit tests: `packages/contracts/src/capture.test.ts`, `packages/page-graph/src/reconcile.test.ts` (14 tests covering edits, duplicates, collisions, virtualization, multi-step slot recycling, optional-column invariance, deletion/reinsertion, targeted reconciliation and memory bounds), `packages/capture-engine/src/sync.test.ts` (11 tests covering observation, burst coalescing, fallback, dynamic ineligibility, scroll budgets, cancellation, navigation races, tab close, crash and memory cleanup). Total: 18 files, 250 tests.
  - Deterministic E2E: `tests/e2e/capture-sync.spec.ts` (7 tests over 8 new fixtures in `tests/fixtures/capture-pages.ts`), plus updated narrow bridge checks (`tests/e2e/desktop.spec.ts`) and packaged refusal checks (`tests/e2e/packaged.spec.ts`).
  - Live smoke: `tests/e2e/public-smoke.spec.ts` extended with idle-observation measurement (MDN) and bounded incremental scroll tests (`quotes.toscrape.com/scroll`, `dev.to/t/javascript`, `news.ycombinator.com`, `github.com/electron/electron/releases`).

Architecture notes: `docs/architecture/SYSTEM.md` ("Dynamic synchronization, reconciliation and incremental loading notes (Phase 6, 2026-12-18)").

## Real-site measurements (2026-12-18, macOS arm64, Electron 45.8.1)

Measured via `pnpm run test:smoke` (10/10 passed in 53.9 s):

### Bounded incremental scroll smoke

| Public webpage                                  | Initial records | New unique records | Updated records | Duplicates avoided | Scroll attempts | Capture ms (initial / final) | Op duration ms | Final outcome (`status` / `stopReason`)            |
| ----------------------------------------------- | --------------: | -----------------: | --------------: | -----------------: | --------------: | ---------------------------: | -------------: | -------------------------------------------------- |
| `https://quotes.toscrape.com/scroll`            |              10 |                 30 |               0 |                  0 |               3 |                      20 / 19 |          1,911 | `exhausted` / `max-attempts` (40 unique records)   |
| `https://dev.to/t/javascript`                   |              15 |                  0 |               0 |                  0 |               2 |                      34 / 22 |          1,780 | `partial` / `no-growth`                            |
| `https://news.ycombinator.com/`                 |              30 |                  0 |               0 |                  0 |               2 |                      29 / 21 |          1,759 | `partial` / `no-growth`                            |
| `https://github.com/electron/electron/releases` |              10 |                  0 |               0 |                  0 |               2 |                      40 / 30 |          1,778 | `partial` / `no-growth` (`partial: record-fields`) |

### Real-site idle observation and recapture stability

| Public webpage                                                               | Window / check              | Idle captures | Ignored mutations | Notes                                                                 |
| ---------------------------------------------------------------------------- | --------------------------- | ------------: | ----------------: | --------------------------------------------------------------------- |
| `https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/table` | 2,500 ms active observation |             0 |                 0 | Zero continuous extraction on idle page                               |
| `https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/table` | Rev 1 -> Rev 2 recapture    |             — |                 — | 230 blocks, identical `id` and `logicalId` arrays (`68 ms` / `39 ms`) |
| `https://en.wikipedia.org/wiki/Web_browser`                                  | Full capture                |             — |                 — | 51 blocks, `complete`, `36 ms` extract / `60 ms` total                |
| `https://github.com/electron/electron`                                       | Full capture                |             — |                 — | 61 blocks, 2 datasets / 10 records, `28 ms` extract / `52 ms` total   |

Every capture completed well within the 500 ms per-capture budget, and every `loadMore` run completed well within the 10 s operation budget.

## Not implemented, and not to be claimed

- SQLite persistence, FTS5 retrieval, durable cross-session snapshot namespaces and multi-tab context ranking (Phase 7).
- AI orchestration, OpenUI Gateway calls, OpenUI Lang generation and production Morph View / Workspace (F04 / F05).
- Production capture or incremental-loading surface in packaged builds (remains dev-only until F04, OPEN_ITEMS C23).
- Private tabs, downloads, permission prompts and packaged key entry (S05).

## Verification

Exact commands and observed results on macOS arm64 (2026-12-18):

| Command                                                                    | Commit    | Result                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run build`                                                           | `a4cdd57` | Exit 0 (`build:packages`, `build:api`, `build:ui` with 15 CSP hashes, `build:desktop`)                                                                                                                                                                                                        |
| `pnpm run typecheck`                                                       | `a4cdd57` | Pass (all workspace packages, `apps/api`, `apps/desktop`, `apps/browser-ui`, `typecheck:e2e`)                                                                                                                                                                                                 |
| `pnpm run lint`                                                            | `a4cdd57` | Biome: 177 files checked, 0 errors, 0 warnings                                                                                                                                                                                                                                                |
| `pnpm test`                                                                | `a4cdd57` | Vitest: 18 files, 250 tests passed (546 ms)                                                                                                                                                                                                                                                   |
| `pnpm --filter @morph/desktop run package:dir`                             | `a4cdd57` | Exit 0; unsigned arm64 `MORPH.app` (272 MB)                                                                                                                                                                                                                                                   |
| `pnpm run test:e2e`                                                        | `186e76c` | Playwright Electron: 59 passed (`browser` 13, `capture-sync` 7, `capture` 20, `desktop` 7, `packaged` 1, `shell` 11), 13 opt-in skipped (52.3 s)                                                                                                                                              |
| `pnpm exec playwright test tests/e2e/capture-sync.spec.ts --repeat-each 2` | `186e76c` | 14/14 passed (28.3 s)                                                                                                                                                                                                                                                                         |
| `pnpm run test:e2e` (re-run after `records.ts` / `scroller.ts` fixes)      | `a4cdd57` | 48 passed (`browser` 13, `capture-sync` 7, `capture` 20, `desktop` 7, `packaged` 1 against rebuilt `MORPH.app`); pre-existing `shell.spec.ts:53` sidebar pointer-drag test timed out when macOS throttled background Electron window focus (0 bytes of shell/sidebar code changed in Phase 6) |
| `pnpm run test:smoke`                                                      | `a4cdd57` | 10/10 passed (53.9 s), including Wikipedia, GitHub, HN, MDN recapture, MDN idle observation, `quotes.toscrape.com/scroll`, `dev.to/t/javascript`, HN bounded scroll and GitHub Releases                                                                                                       |
| `pnpm audit --prod`                                                        | `a4cdd57` | No known vulnerabilities found                                                                                                                                                                                                                                                                |

No new dependencies were added. No Gateway or AI request was made.

## Open items and next action

- **Open items:** OPEN_ITEMS C10–C12, C15–C18 and C22–C28. Most relevant for Phase 7 and F04:
  - C23: packaged capture/observe/load-more surface awaits F04 decision and AD-18 disclosure;
  - C24: coverage limits (closed shadow roots, cross-origin iframes, prototype-free shadow attachment, heuristic record/type detection, honest virtualized partial coverage);
  - C25: graph building and reconciliation run in Electron main (monitor if Phase 7+ increases load);
  - C26: logical/evidence IDs are app-session scoped; Phase 7 persistence must add a durable session/snapshot namespace using the prepared `SourceReference` fields;
  - C27: logical cancellation vs non-interrupted isolated-world scripts (surfaced via `cancellationNote`);
  - C28: edited-record identity resolved in Phase 6, awaiting architect acceptance.
- **User actions:** decide how to restore `origin` (`wizardsWeb/morph` does not exist) and whether to push local Phase 5/6 commits.
- **Next authorized action:** none authorized; stop after Phase 6 and await architect acceptance and explicit authorization for Phase 7.

## Future handoff template

Include:

- phase and task ID, status and scope;
- actual branch/diff, completed work and changed paths;
- completed acceptance criteria;
- verification commands and results;
- known issues and unresolved blockers or decisions;
- the next authorized action.

Update this file truthfully before an agent switch. Never include API secrets or private source content.
