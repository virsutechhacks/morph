# Phase 9 verification, 2026-12-19

**P9 and F04 remain open.** The implementation and deterministic checks cover manual, single-tab Morph under AD-45, including the switching criteria transferred from F03 by AD-38. The live public transformation required by [F04](../tasks/FRONTEND_PLAN.md) and [verification policy](VERIFICATION.md) has not passed. Phase 10 is neither ready nor authorized.

## Hacker News live verification under C29

The owner accepted the deterministic implementation at `ad4cb24`, approved C29 and authorized a single live workflow with up to three additional dispatches. The [OpenUI catalog](https://www.openui.com/cloud/gateway/models) listed both exact IDs under promotional free models on 2026-12-19. Each dispatch still counts toward the call allowance. No paid fallback, BYOK, implicit SDK retry or repair was used.

| Stage                                    | Live result                                                                                                                                                                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser and consent                      | Opened the [public Hacker News front page](https://news.ycombinator.com/) in an isolated Electron profile. Entered Morph and submitted the objective with consent through the production UI                                                                  |
| Capture and retrieval                    | Revision 1 reported complete capture. The compact context was truncated to three selected records. Repeating retrieval against the same pin matched the request ID and all three records exactly                                                             |
| Claim 4, `google/gemini-3.6-flash-free`  | Semantic planning passed validation and main approved the pinned intent and source scope before generation                                                                                                                                                   |
| Claim 5, `google/gemini-4-hydrogen-free` | Stream failed with `generation.incomplete`. The adapter reported “Gateway stopped before finishing the interface.” No preview passed validation and no component rendered                                                                                    |
| Output quality and interactions          | No generated evidence bindings or factual values were displayed. Composition, visual hierarchy, themes, responsive layout, controls, source actions and live return to Original could not be evaluated                                                       |
| Measurements                             | Zero validated previews. No first rendered component or generation completion occurred. Provider usage was unavailable on the failure path. The 21.4-second Playwright test duration includes app startup and browsing and cannot measure generation latency |

[Original application screenshot](../design/screenshots/p9-hacker-news-original.png) shows the public source in the running application. No generated screenshot exists. Synthetic screenshots and tests do not count toward live acceptance.

The SDK adapter reached its non-null, non-`stop` finish branch. The exact reason was not retained. Neither a token limit nor a provider policy refusal can be inferred. The shared repair path can correct a completed program that fails validation. This attempt ended inside the stream transport before that point. The isolated app closed, releasing the session-only validated plan. Spending the last available slot on a new analysis would leave no slot for generation.

### Final accounting and isolation

| Allocation | Counted | Remaining                             |
| ---------- | ------: | ------------------------------------- |
| P8         |       3 | Closed, claims 1–3 preserved          |
| P9         |  5 of 6 | One unused, no further authorization  |
| Combined   | 8 of 12 | Four unused including three protected |

The new ignored `apps/api/.p9-budget/` directory was provisioned once with empty claims 1–3 for the previous incident. The development API verifies the three P8 claims and contiguous P9 history before reserving a slot. It exclusively creates and flushes an empty owner-only marker before each dispatch. A missing or inconsistent ledger fails closed. Refusal markers persist across restarts. The scope is concurrent processes sharing this checkout. The temporary authorization flag was removed in a finally block. The compiled backend loader confirmed both P8 and P9 flags were off and P9 consumed five slots. No credential value was printed or logged.

Vitest installs loopback-only fetch and TCP guards before SDK initialization. Route tests mock both provider factories before server construction. The regression created SDK clients before a deliberately late mock and verified two blocked fetches and zero socket attempts. Default Electron test launches restrict Chromium networking to local fixtures. Public suites opt in explicitly. Eight competing test processes obtained exactly slots 4–6 with five refusals. A separate API test verified pre-dispatch reservations for analysis, generation and repair, followed by refusal after API restart.

### C29 command record

- `pnpm exec vitest run packages/ai-orchestrator/src/budget.test.ts apps/api/src/generation.test.ts` passed 8 tests. `pnpm exec vitest run packages/ai-orchestrator/src/offline.test.ts` passed 2. `pnpm exec vitest run packages/ai-orchestrator/src/generation.test.ts` passed 11 including combined usage on repair.
- `pnpm run build && pnpm test` passed with 346 tests in 33 files. `pnpm run test:e2e` passed 63 tests with 16 opt-in checks skipped. `pnpm exec playwright test tests/e2e/morph.spec.ts` passed 2 tests after the measurement changes. `pnpm run typecheck`, `pnpm run typecheck:e2e`, `pnpm run lint`, `git diff --check` and `git diff --staged --check` passed.
- `MORPH_P9_TARGET=news MORPH_P9_BENCHMARK=consent-live pnpm exec playwright test tests/e2e/phase9-live.spec.ts --retries=0` ran with temporary backend authorization. The first launch stopped on an ambiguous form locator before any dispatch. The ledger remained at three. The corrected textbox selector reached the live failure above. The marker count rose to five. No further call was made.
- Local commits `fa27088`, `a4cb31e`, `4472f7d`, `ce89140`, `26d4f49` and `7782178` record authorization, accounting, isolation, repair usage, measurement and the form selector. The documentation commit includes this result and the Original screenshot.

## Earlier deterministic implementation record

The sections below describe the initial implementation at `ad4cb24`. The live results and C29 accounting above supersede the earlier stop and session counter.

### Initial authentication stop and request accounting

While testing the authenticated SSE route, the test created the Gateway SDK client before installing the fetch stub. The client retained the original fetch. The first case reported a Gateway authentication failure. The other two cases in the same test batch also bypassed the stub. All three had finished when the failure was seen. Their inputs were a dummy credential and synthetic flower records. No configured credential, real page, cookies or private inputs were supplied to those requests. The failure says nothing about the owner's account. No further live requests were made before the owner approved C29.

All three attempted dispatches were counted conservatively. Provider acceptance, billing and token counts for this earlier batch are unknown. The corrected route tests replace both transport factories before server construction, block SDK creation and allow only loopback fetches. C29 replaced the temporary in-memory development counter.

## What works and what was verified

- The [implementation](../architecture/SYSTEM.md#manual-single-tab-morph-implementation-p9-and-f04-ad-45) and [contracts](../contracts/BOUNDARIES.md#p9-generation-and-actions-ad-45) describe the authenticated Gateway → Fastify → Electron main → trusted renderer stream, preview validation, one shared repair and per-document reuse. Backend defaults are `google/gemini-3.6-flash-free` for analysis and `google/gemini-4-hydrogen-free` for generation. The adapter requires allowlisted models, disables automatic retries and supplies no tools or fallback.
- The toolbar and command palette enter Morph without inference. The submission form requests a public-page objective and explicit processing consent with a training disclosure. The shell displays the source, capture coverage, progress, cancellation, actionable failure states, source inspection, refinement and refresh. Packaged key entry remains deferred. The unsigned app reported unavailable credentials and restored Original. The development build shows a pause when configured but unauthorized.
- The fixture switched between Original and Morph with the same Chromium webContents ID, 120-pixel scroll offset and a single native page request. Back returned to the preceding page. Selection and filtering survived switching modes and tabs. The generated surface stayed hidden on the other tab. The shell tests exercised overlays, sidebar resizing, window resizing, isolation and an unavailable backend.
- The P6 loader ran on a real detached Chromium document through test-only inspector IPC. It added eight records for a total of fourteen and reported end of content. Coordinator tests separately exercised the production load command, stale invalidation, source navigation, active-document checks, duplicate event rejection and no automatic generation. The entire production action path on a live generated page is unverified.
- The synthetic renderer test injected typed events on the trusted shell channel using actual P7 records from a local page. It checked progressive inert output, final controls, search, sorting, filtering, selection, tab panels, citation inspection, stale events and responsive overflow at 1280×800 light and 800×560 dark. All six alias occurrences in the first completed layout matched the two selected records. The inspected citation matched captured text exactly. A second layout exercised tables, previews and both SVG charts with captured points fields. These figures describe fixtures only.
- Deterministic tests also cover malformed and incomplete output, arbitrary expressions and tools, unknown IDs, prompt injection, empty evidence, unreachable statements, incompatible numeric fields, Gateway outages and refusal, cancellation, delayed completions, revoked pins and observation teardown. No model output supplies executable code or URLs. Main rechecks source scope, eligibility and registry resolution before navigation.

### Registered library

| Capability                         | Registered OpenUI components                           |
| ---------------------------------- | ------------------------------------------------------ |
| Layout                             | Stack, Grid, Section, Tabs                             |
| Reading                            | Heading, Article, Paragraph, Accordion                 |
| Collections                        | RecordList, CardCollection, DataTable, ComparisonTable |
| Numeric and chronological displays | Metric, BarChart, LineChart, Timeline                  |
| Local controls                     | Search, RecordFilter, RecordSort, Selection            |
| Evidence and actions               | Citation, SourcePreview, OpenSource, LoadMore          |

The library uses the official component registration API and Zod. The CLI specification is compared to the registered library in tests. The [OpenUI Renderer](https://www.openui.com/docs/openui-lang/renderer) consumes normalized OpenUI Lang. The [Gateway generation guide](https://www.openui.com/docs/gateway/generate-openui-lang) informed the library-derived prompt. The model chooses components and order. Desktop supplies the authorized records. The runtime permits only exact aliases and fixed section labels. Charts require comparable typed fields and render accessible value captions. Numeric validation does not establish the semantic relevance of a comparison.

## Measurement scope

The [P8 live results](P8_GATEWAY.md) cover semantic planning only. The P9 probe starts timing at the first capture event and measures the first component with a visible layout box and the completed event separately. Neither milestone occurred during the live run.

The deterministic E2E captures are temporary local files named `/private/tmp/morph-p9-fixture-{original,light,dark}.png`. They show the running Electron app on a loopback test page with synthetic OpenUI responses. They are excluded from Git and from live evidence.

## Pre-C29 verification record

macOS arm64, Node 24.24.0, pnpm 12.29.0, Electron 45.8.1. UI tests used isolated temporary profiles. Commands below ran at the repository root.

| Command                                                                                                                                               | Result                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `git merge-base --is-ancestor 73f3ef4 HEAD` and `git merge-base --is-ancestor 16c5228 HEAD`                                                           | Both passed on phase-7-context                                                                                                                               |
| `pnpm install --offline`                                                                                                                              | The sandbox store lacked required packages. `pnpm install` and `pnpm run setup:electron` then succeeded with permission. Existing approved versions retained |
| `pnpm --filter @morph/openui-runtime list --depth 0` and `pnpm --filter @morph/openui-library run spec`                                               | Matching react-lang and lang-core 1.3.1, CLI 0.6.6 with telemetry disabled. Checked-in spec comparison passed                                                |
| `pnpm exec vitest run packages/contracts packages/action-engine`                                                                                      | 17 passed                                                                                                                                                    |
| `pnpm exec vitest run packages/ai-orchestrator`                                                                                                       | 30 passed                                                                                                                                                    |
| `pnpm exec vitest run apps/api/src/generation.test.ts`                                                                                                | Initial listener EPERM, then the authentication incident above. Three corrected cases passed. The full suite also passed the added pause guard               |
| `pnpm exec vitest run packages/openui-runtime packages/ai-orchestrator/src/generation.test.ts`                                                        | 15 passed                                                                                                                                                    |
| `pnpm exec vitest run apps/desktop/src/morph.test.ts`                                                                                                 | 7 passed                                                                                                                                                     |
| `pnpm run build`                                                                                                                                      | Initial Next build hit sandbox EPERM. Moved the generated Next cache aside and reran with permission. Passed, including final packaging rebuild              |
| `pnpm run typecheck`, `pnpm run typecheck:e2e` and `pnpm run lint`                                                                                    | Passed. Biome checked 231 files after documentation formatting                                                                                               |
| `pnpm test`                                                                                                                                           | 339 passed in 31 files with local listener permission                                                                                                        |
| `pnpm exec playwright test tests/e2e/morph.spec.ts tests/e2e/shell.spec.ts tests/e2e/desktop.spec.ts`                                                 | 20 passed after correcting reserved Filter and Sort names discovered during the initial Morph run                                                            |
| `pnpm exec playwright test tests/e2e/morph.spec.ts`                                                                                                   | 2 passed after extending coverage to all 24 registered components                                                                                            |
| `pnpm run package:dir`                                                                                                                                | Static export, 15 inline CSP hashes and unsigned macOS arm64 directory package built. Default Electron icon and no signing                                   |
| `pnpm run test:e2e`                                                                                                                                   | 63 passed in 51.4 seconds, including the packaged app. 16 skipped across opt-in P8/P9 live, public smoke and screenshot suites                               |
| `rg -l 'THESYS_API_KEY\|api\.thesys\.dev\|MORPH_P[89]_AUTHORIZED' apps/browser-ui/out apps/desktop/release/mac-arm64/MORPH.app/Contents/Resources/ui` | No matches in either renderer distribution. This checks identifiers, without reading secret values                                                           |
| `git ls-files 'apps/api/.env*'` and `ls -A apps/api/.p8-budget`                                                                                       | Only the example is tracked. Existing P8 claims are 1, 2 and 3                                                                                               |
| `git diff 16c5228 --check` and `git diff --staged --check`                                                                                            | Passed                                                                                                                                                       |

## Pre-C29 local commits

| Commit           | Change                                                              |
| ---------------- | ------------------------------------------------------------------- |
| b34d285, 6cf1f9a | AD-45 authorization and approved workspace dependencies             |
| dac1482, 028c564 | Scoped contracts, action engine, library, specification and runtime |
| 5b74828, e7df453 | Gateway generation, authenticated SSE and desktop review            |
| 7c1fdaf, 68f5c7c | Reserved-name fix, native document lifecycle and coordinator        |
| d196f3a, 1d17438 | Development pause guard and browser surface                         |
| e585d56, 5c6c3f2 | Query and source validation, chart layout and observer cleanup      |
| 6ff067f          | Component coverage, gated benchmark and measurement checks          |

The final documentation commit records the architecture, contracts, decisions, task registry, report and handoff. No push, merge, remote change or history rewrite. No Phase 10 work.
