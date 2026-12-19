# P7 handoff — local evidence and context, 2026-12-19

**Status.** P7 implemented and verified under AD-43. The P6 resize verification condition is met. C23–C28 are closed as directed in LOCK.md and OPEN_ITEMS.md. P7 awaits architect acceptance. **Next authorized action is none.** Phase 8, F04 and F05 remain unauthorized.

**Git.** Local branch `phase-7-context` began at clean `main` (`894b19d`, confirmed by `git merge-base --is-ancestor 894b19d HEAD`). The last code/test commit is `1d53d00`. Architecture notes follow at `69ae39e`, then the registry and this handoff. The only changes awaiting that final commit were these two documents. No pushes, remote changes, amendments or history rewrites. The earlier handoff is available with `git show 894b19d:docs/handoffs/CURRENT.md`. The previously reported remote availability issue was outside P7 and was not rechecked.

## Delivered and verified

- `a068c97`, `a2e1039`, `51d3682`, `d4371cd` record authorization, isolate resize setup, wire packages, pin better-sqlite3 13.2.0 and record interim checks. The only additional transitive package is node-addon-api 8.9.2.
- `bec67e2`, `ea3af07`, `f08a4d1` implement `packages/contracts/src/context.ts`, `packages/page-graph/src/evidence.ts`, `packages/persistence` and `packages/context-engine`. See [schema, retention and scoring](../architecture/SYSTEM.md#local-evidence-and-context-implementation-p7-ad-43-2026-12-19) and [boundaries](../contracts/BOUNDARIES.md#p7-local-contracts-ad-43).
- `96d7de6`, `3fc8436`, `3a27985`, `68e9fcd` connect accepted capture revisions and invalidations in `packages/capture-engine/src/service.ts` to desktop main, preload, the development graph inspector and public measurements in `tests/e2e`. Open the development graph inspector, capture an eligible page, expand Local context, choose sources, enter an objective and build the pack.
- `1997475`, `a6399db`, `bc507ae`, `4dbe0a5`, `d1b2c31`, `1d53d00` cover repeated removal after reappearance, late observation, cancellation during a committed write, inherited and spanning table labels, unselected tab updates and loss of eligibility during observation.

The worker owns transactional, in-memory SQLite databases per immutable snapshot, including FTS5. Tests exercised rollback, schema v1 to v2 upgrade, unknown version refusal, overflow, startup failure, restart and shutdown. Session-only writes left the temporary storage directory empty. An explicitly retained test revision survived an edit, forget and restart with its original evidence and index. Deletion emptied the directory, returned `deleted` and made search unavailable. A forged version returned `unavailable`. Same-URL sessions did not affect each other's search scores. New revisions cannot silently replace old citations.

Tests also exercised malicious search syntax, rejected URL and credential patterns, hidden inputs, form data, instruction flags, dynamic credential-field revocation, stale and cross-tab results, navigation during assembly, source diversity, whole-record budgets, IPC, CSP and sandbox isolation. The packaged worker ran a real FTS5 insert and MATCH. The packaged app refused development capture and context status and omitted the inspector menu. Browser settings and session JSON are unchanged. No renderer SQL, retention control, model request, Gateway call, generated UI or autonomous action was introduced.

## Sidebar investigation

The saved failure showed a missing native view in the window-resize case. That test relied on the preceding test to open a page. The reported drag failure did not reproduce in five baseline runs. The suite now opens its fixture in shared setup, checks each keyboard width change and waits for the resizer's actual right edge before dragging. Existing drag, width, reset, native-fit and persistence assertions remain. No OS throttling cause was established.

| Command                                                                                   | Result                             |
| ----------------------------------------------------------------------------------------- | ---------------------------------- |
| `pnpm exec playwright test tests/e2e/shell.spec.ts:53 --repeat-each 5`                    | 5/5 before fix                     |
| `pnpm exec playwright test tests/e2e/shell.spec.ts:97`                                    | Reproduced missing view before fix |
| `pnpm exec playwright test tests/e2e/shell.spec.ts -g "window resizing"`                  | Passed alone after fix             |
| `pnpm exec playwright test tests/e2e/shell.spec.ts`                                       | 11/11                              |
| `pnpm exec playwright test tests/e2e/shell.spec.ts -g "resize\|resizing" --repeat-each 3` | 6/6                                |

## Verification record

macOS arm64, Electron 45.8.1, Node 24.24.0, pnpm 12.29.0. Tests used isolated profiles and temporary databases. The initial restricted install lacked store access and the restricted unit run denied the API's loopback bind. Authorized reruns succeeded.

| Command                                                                                                   | Result                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --offline`, `pnpm run setup:electron`                                                       | Installed from store and restored pinned Electron                                                                                                      |
| `pnpm run build`                                                                                          | Passed including packages, API, Next static export and desktop                                                                                         |
| `pnpm run typecheck`                                                                                      | Passed including E2E                                                                                                                                   |
| `pnpm run lint`                                                                                           | Passed, 187 files                                                                                                                                      |
| `pnpm test`                                                                                               | 273/273 across 21 files                                                                                                                                |
| `pnpm --filter @morph/desktop run package:dir`                                                            | Unsigned macOS arm64 directory build passed                                                                                                            |
| `pnpm exec playwright test tests/e2e/packaged.spec.ts`                                                    | 1/1, also passed in final E2E                                                                                                                          |
| `pnpm exec playwright test tests/e2e/capture-sync.spec.ts`                                                | 7/7                                                                                                                                                    |
| `pnpm exec playwright test tests/e2e/context.spec.ts tests/e2e/desktop.spec.ts`                           | 8/8                                                                                                                                                    |
| `pnpm exec playwright test tests/e2e/context.spec.ts tests/e2e/capture.spec.ts -g "FTS5\|grouped tables"` | 2/2                                                                                                                                                    |
| `pnpm run test:e2e`                                                                                       | 60 passed in 42.1 s including packaged and both resize cases. 14 opt-in cases skipped (11 public tests run separately and 3 screenshot cases left off) |
| `pnpm run test:smoke`                                                                                     | 11/11 in 49.0 s, including four public single-source packs and one combined pack                                                                       |
| `pnpm audit --prod`                                                                                       | No known vulnerabilities found                                                                                                                         |
| `git diff --check`, `git diff --staged --check`                                                           | Passed                                                                                                                                                 |

## Final public measurements

All five packs reported truncation and stayed within their full serialized budgets. The estimator counts one token per UTF-8 byte, including provenance, structure, limitations and the estimate itself. Single-source limit 12,000. Multi-source limit 24,000.

| Source and objective                              |          FTS hits |      Selected | Rank 1 kind | Estimated tokens | Write ms | Search ms | Assembly ms | Max main gap ms |
| ------------------------------------------------- | ----------------: | ------------: | ----------- | ---------------: | -------: | --------: | ----------: | --------------: |
| Wikipedia Web browser · `browser web`             |                49 |             7 | heading     |           11,069 |     4.68 |      5.43 |        2.14 |            7.28 |
| GitHub electron/electron · `electron desktop`     |                21 |             7 | list        |           11,098 |     6.93 |      1.46 |        0.33 |           10.20 |
| Hacker News front page · `points comments`        |                30 |             3 | dataset     |           11,683 |     4.64 |      2.49 |        0.77 |            7.19 |
| MDN HTML table · `HTML table`                     |                80 |             8 | heading     |           11,684 |     9.65 |      2.37 |        0.39 |           10.07 |
| All four · `browser electron comments HTML table` | 49 + 21 + 29 + 80 | 3 + 3 + 1 + 5 | heading     |           23,481 |   reused |      6.26 |        0.96 |               — |

Write measures worker eligibility checks through completed indexing after request parsing. Search includes round trips and validation for the selected snapshots. Assembly includes ranking, packing and pack validation. A 5 ms main-process timer measured gaps across capture, indexing and inspection for each single-source run. The combined request reused the same four pins. These are individual observations on live pages. No latency guarantee or completeness claim follows from them.

## Limitations and decisions

- P5–P6 coverage and public-eligibility heuristics still apply, including inaccessible closed roots, cross-origin frames, hidden sign-out signals, ambiguous matches and partial virtualized lists. See OPEN_ITEMS C24. Conflict and instruction flags are heuristic.
- Eight live tab groups and two revisions per group are retained in memory. Worker loss requires recapture. The last 512 deletion markers are worker-local. After marker expiry or restart an absent citation returns `unavailable`. Only explicit internal retention writes a snapshot. No production save surface exists.
- Logical cancellation can leave already-running read or capture work to finish. Dispatched database writes report the actual result. Ranking uses bounded lexical search and whole records. A source with no fitting match can contribute only metadata.
- Only unsigned macOS arm64 packaging was exercised. Screenshot capture was outside this verification run. No outstanding P7 blocker. Architect review and separate authorization are required before Phase 8.
