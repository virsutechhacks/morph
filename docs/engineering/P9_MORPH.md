# Phase 9 verification, 2026-12-19

**P9 and manual F04 passed live verification under C31.** The production Electron app rendered a fresh Hacker News transformation through the official OpenUI Renderer. The diagnostic and live workflow used three of four approved attempts. No repair was needed. Combined usage is 14/16. Both authorization flags are off and no further work is authorized.

## C31 parser recovery

### Confirmed incompatibility

A controlled generation used the production generation prompt with a synthetic three-record gardening pack and locally validated synthetic intent. The diagnostic made one Hydrogen request without a semantic call. It returned HTTP 200 and `stop`, with six SDK chunks and 303 content characters. The five nonempty deltas contained 69, 97, 103, 20 and 14 characters in order. A mode 0600 Git-ignored file inside a mode 0700 directory held only those bounded synthetic deltas. The response and one-off scripts were removed after replay. No private page or credential entered the diagnostic payload or fixture.

The first rejection was at **line 1, column 1** on the OpenUI content marker. It specified `thesys=true` and `libraryVersion=morph-v1`. The corresponding end marker followed the fenced program. The old validator explicitly threw `message-envelope` before inspecting the root assignment. There was no failing component statement. The official parser resolved seven statements to the registered Stack with no errors, missing references, orphans or incomplete expression. The root schema requires 1–32 allowed children. Its Section child used an approved label and contained a Grid of local controls and a RecordList of grounded aliases.

The old guard accepted the body returned by `parseMessage`. Replaying the same ordered deltas multiple times offline after the fix produced a valid program and two renderable prefixes. This isolates framing as the cause in the controlled sample. It cannot prove that either discarded C30 response had identical framing.

### Differential checks and security

The installed skill, library source and generated specification were compared with the [language specification](https://www.openui.com/docs/openui-lang/specification), [syntax guide](https://www.openui.com/docs/openui-lang/syntax) and [Renderer documentation](https://www.openui.com/docs/openui-lang/renderer). The implementation uses the installed `@openuidev/lang-core` and `@openuidev/react-lang` 1.3.1, CLI 0.6.6 and OpenAI SDK 7.77.0. No dependency, prompt or model change was required. The CLI spec matches the registered 24-component library.

| Case                                                                    | Official result                                                           | Morph policy after recovery                                                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Late root, root reference, forward reference and static named arrays    | Static component tree                                                     | Accept complete, scoped trees. The official fallback warning is allowed only for the library root                                       |
| Single quotes, Unicode escapes, comments, optional or trailing commas   | Resolved strings and arrays                                               | Validate decoded values against exact aliases and allowed labels. Removed the old textual equality check                                |
| Nested positional components                                            | Props mapped by the generated schema                                      | Enforce registered children, sizes, numeric compatibility and layout                                                                    |
| Unknown calls, object in string position, absent or excess arguments    | Schema error or nonstatic input                                           | Reject                                                                                                                                  |
| Partial stream and final boundaries                                     | Parser can recover incomplete trees                                       | Emit only grounded subtrees. Reject incomplete final expressions, truncated messages, hidden state, replacements and missing references |
| Expressions, actions, queries, mutations, duplicates, cycles or orphans | Language supports some dynamic forms and can recover or drop declarations | Inspect all declarations and reject unsupported behavior. Never evaluate model code or forward raw text to React                        |

The API retains the 16,384-character cap, 64-statement budget, six component levels and 128 component/reference visits. Main and React revalidate the canonical program with the pinned pack. Previews remain inert and the Renderer has tools disabled.

## C31 production result

The [promotional catalog](https://www.openui.com/cloud/gateway/models) listed both selected models. The requested and returned identifiers matched. Flash used `google/gemini-3.6-flash-free` and Hydrogen used `google/gemini-4-hydrogen-free`. No authentication, quota, billing or promotion errors, BYOK, fallback, implicit retries or repair occurred.

| P9 slot                           | Result     | First content | Provider duration | Prompt / completion / total tokens |
| --------------------------------- | ---------- | ------------: | ----------------: | ---------------------------------- |
| 9 · synthetic Hydrogen diagnostic | 200 · stop |       8.908 s |           9.273 s | 2,957 / 1,297 / 4,254              |
| 10 · live Flash analysis          | 201 · stop |       2.750 s |           2.750 s | 1,421 / 276 / 1,697                |
| 11 · live Hydrogen generation     | 200 · stop |      15.970 s |          16.948 s | 3,759 / 2,998 / 6,757              |

From capture start the first visible component appeared at **19.138 s** and completion at **19.813 s**. The backend took 19.731 s. Generation delivered 739 characters in 11 chunks, four validated previews and no parser errors. Live usage totaled **8,454 tokens**. Including the separate diagnostic, C31 used **12,708 tokens**.

- Revision 1 reported complete capture. The truncated context pack contained three records. A repeat lookup reproduced the pinned request and all three records. Flash returned a fresh verified plan. All eight generated bindings matched the source snapshot and revision. Seven of seven cited text values matched the captured values exactly. Source inspection matched verbatim.
- The program contained 15 component instances across 11 types. Stack contained three Sections with Search, RecordFilter, RecordSort, RecordList, LoadMore, two Grids, two BarCharts, SourcePreview and OpenSource. The list displayed two stories from the selected excerpts.
- Search returned zero results for a missing term and restored both rows when cleared. Descending order reversed ascending order and source order was restored. Both rows had links, so the links-only filter correctly retained both. All records restored. Citation inspection and View source opened the original Hacker News page in a separate native tab. Original retained the same webContents ID and performance time origin. Returning to Morph restored the completed interface without generation.
- The live test did not activate LoadMore or the separate OpenSource shortcut. The offline suite covers the renderer controls and pinned command paths. No claim of full-page story coverage or factual accuracy beyond the captured evidence is made.
- Both themes showed legible section headings and distinct controls. Story records retained repeated separator characters and generic dataset labels. The stacked controls use considerable vertical space. Comparison starts below the list, with charts mostly below the first viewport. At 800 × 560 the sidebar collapsed and text wrapped without horizontal overflow. The objective field shows only part of the long prompt. No visual redesign was performed.

### Actual application captures

[Original](../design/screenshots/p9-parser/news-original.png) · [Light](../design/screenshots/p9-parser/news-light.png) · [Dark](../design/screenshots/p9-parser/news-dark.png) · [800 × 560](../design/screenshots/p9-parser/news-narrow.png) · [Source inspection](../design/screenshots/p9-parser/news-source.png). The five files were byte-compared with the live test output and inspected. No fixture images are included in this set.

### C31 verification record

- `pnpm exec tsc -b apps/api` and `pnpm exec vitest run packages/ai-orchestrator/src/budget.test.ts packages/ai-orchestrator/src/offline.test.ts apps/api/src/generation.test.ts packages/contracts` passed with 26 tests. Eight competing processes acquired only slots 9–12. Restart exhaustion, sticky refusal and pre-SDK network isolation passed.
- Offline `pnpm --filter @morph/openui-runtime exec node --input-type=module` compared the official parser and the pre-fix guard. The temporary backend command `pnpm exec node apps/api/.tmp/parser-replay/diagnose.mjs send` ran once. Its `replay` command ran offline before and after the correction. The checked-in synthetic regression uses a different program with the same framing.
- `pnpm exec tsc -b apps/api apps/desktop`, `pnpm exec vitest run packages/openui-runtime packages/ai-orchestrator` (57 tests), `pnpm run typecheck`, `pnpm run lint`, `git diff --check` and `git diff --staged --check` passed.
- `pnpm run package:dir && pnpm test && pnpm run test:e2e` passed. The unsigned macOS arm64 build passed packaged smoke. 363 tests in 33 files passed and 63 Electron checks passed with 16 opt-in skips. A separate `pnpm test` confirmed 363 passes.
- `MORPH_P9_TARGET=news MORPH_P9_BENCHMARK=consent-live pnpm exec playwright test tests/e2e/phase9-live.spec.ts --retries=0` passed once in 28.6 s including setup and inspection. The temporary backend flag was removed in a finally block. The compiled loader confirmed both flags off. P8 claims 1–3 and P9 claims 1–11 remain in the ignored ledgers. Of 16 combined attempts, 14 were consumed, the repair was unused and one request is protected.

## Historical C30 result

### C30 live Hacker News result

The running Electron application opened [Hacker News](https://news.ycombinator.com/) and received explicit processing consent for a new objective. Revision 1 reported complete page capture. The compact context selected three records and was truncated. A second lookup matched the exact pinned records and request. Flash returned a validated semantic plan. Main reviewed that plan and verified the same source before the one generation repair. No cache from C29 was reused.

| P9 slot and model     | HTTP and finish | Prompt bytes | Chunks and characters | First content | Provider duration | Prompt / completion / total tokens |
| --------------------- | --------------- | -----------: | --------------------- | ------------: | ----------------: | ---------------------------------- |
| 6 · Flash 3.6         | 201 · `stop`    |        6,144 | Nonstreaming · 732    |       2.619 s |           2.619 s | 1,421 / 254 / 1,675                |
| 7 · Hydrogen 4        | 200 · `stop`    |       17,001 | 9 · 567               |      13.106 s |          13.733 s | 3,737 / 2,647 / 6,384              |
| 8 · Hydrogen 4 repair | 200 · `stop`    |       17,091 | 10 · 635              |      14.387 s |          14.957 s | 3,753 / 2,763 / 6,516              |

All returned IDs matched the requested `google/gemini-3.6-flash-free` and `google/gemini-4-hydrogen-free`. No provider error code was reported. Token totals were 8,911 prompt and 5,664 completion, or **14,575** overall. Measurements start at each provider call. The nonstreaming first content measurement is response arrival. The surface reported failure **31.477 seconds** after capture started. The test took 38.5 seconds including launch and navigation. There was no first render or successful completion latency.

Both generation streams reached the local program validator. It reported `termination=parser` and `parserError=syntax` twice, with 8 and 9 rejected preview candidates respectively. No preview, component or generated evidence binding passed. This rules out an interrupted provider stream, unsuccessful finish, output limit or timeout as the C30 failure. Each generation used more completion tokens than C29 allowed, which makes the old cap a plausible contributor to C29 only. The old finish was never recorded.

[Original screenshot](../design/screenshots/p9-recovery/news-original.png) · [Failed Morph screenshot](../design/screenshots/p9-recovery/news-failure.png). Both come directly from the running application. The official Renderer received no validated live program. Generated light and dark appearance, responsive layout, visual hierarchy, search, sorting, filtering, citations, factual accuracy and return to cached Morph remain unverified on live content.

### Diagnostic limits and next decision

The live `syntax` category covered several local gates. No raw output was retained, so the exact failing token and whether the official parser would have accepted the source are unknown. After the run, deterministic checks separated message envelopes, fences, character restrictions, delimiter balance, identifiers, unsupported expressions, lossless serialization, arguments, duplicate IDs, labels and lang-core rejection. They preserve the existing allowlist. They cannot reclassify this run.

The next investigation should compare the failed gate with the approved language subset before changing a prompt or validator. For example, lang-core permits single quotes and omitted commas, while Morph requires double quotes and exact serialization. Offline tests now distinguish those cases. Neither was established as the live cause. Any new end-to-end run needs fresh consent and a separately approved budget for at least two dispatches. The reserve cannot cover that workflow. No additional benchmark or Phase 10 is authorized.

### C30 ledger and checks

- The ignored local ledgers retain P8 slots 1–3 and P9 slots 1–8. P9 slots 1–3 cover the earlier isolation incident, 4–5 cover C29 and 6–8 cover C30. Combined usage is **11/12**. Both backend authorization flags were verified off after the run. No SDK or test retries, model changes or paid fallback occurred.
- `pnpm exec tsc -b apps/api` and `pnpm exec vitest run packages/ai-orchestrator/src/budget.test.ts apps/api/src/generation.test.ts packages/ai-orchestrator/src/service.test.ts` passed before transport changes, with 22 tests. Eight concurrent processes claimed only slots 6–8. The restart and late-stub regressions passed, including zero outbound socket attempts.
- `pnpm exec tsc -b apps/api apps/desktop` and `pnpm exec vitest run packages/ai-orchestrator packages/contracts packages/openui-runtime apps/desktop/src/morph.test.ts` passed with 74 tests. The first SDK experiment corrected an assumption about missing wire finishes by confirming normalization to null.
- `pnpm run build && pnpm test && pnpm run test:e2e` passed build and unit tests but timed out on About in the existing packaged app. `pnpm run package:dir && pnpm test && pnpm run test:e2e` rebuilt the unsigned macOS arm64 package and passed 358 tests and 63 offline E2E checks with 16 opt-in skips before live verification.
- `MORPH_P9_TARGET=news MORPH_P9_BENCHMARK=consent-live pnpm exec playwright test tests/e2e/phase9-live.spec.ts --retries=0` failed at validation as recorded above. A temporary backend authorization flag was removed in a finally block. The compiled loader and ledger confirmed the final state. The two saved screenshots were byte-compared against the originals before further offline tests.
- After refining parser categories, `pnpm exec vitest run packages/openui-runtime packages/ai-orchestrator` passed 53 tests. `pnpm run lint`, `pnpm run typecheck` including E2E, `git diff --check` and `git diff --staged --check` passed.
- Final `pnpm run package:dir && pnpm test && pnpm run test:e2e` passed with 359 tests in 33 files, 63 Electron checks including the packaged app and 16 opt-in skips. Neither live flag was enabled.

## C30 recovery investigation

The previous run reached the adapter branch for an explicit finish other than `stop`. The installed OpenAI SDK 7.77.0 normalizes an omitted wire finish to null in `src/lib/chat-completions/streaming.ts`. A regression through the actual SDK reproduced this behavior. The exact C29 reason and usage were discarded by the adapter. The original failure cannot establish token exhaustion, a policy refusal or a model defect. A missing terminal choice, local timeout, disconnect and final parser rejection take different paths. No earlier validated component arrived.

- The pinned CLI specification is 24,216 bytes with 24 registered components. The cloud system message is 11,177 UTF-8 bytes before objective and evidence. It follows the [OpenUI generation guide](https://www.openui.com/docs/gateway/generate-openui-lang). The remaining messages separate the objective and reviewed intent from untrusted evidence.
- The [Chat Completions](https://www.openui.com/docs/gateway/api/chat-completions) request uses streaming and includes usage. The SDK consumes the SSE end marker. Previously the client threw at the unsuccessful choice, losing any later usage frame. C30 records the finish, drains metadata, checks the abort signal and requires a successful terminal choice. A complete assignment can now reach preview validation without a trailing newline.
- Retain Hydrogen for comparability. Its previous 2,048 completion tokens included any reasoning as well as visible output. C30 allows 8,192 for generation while keeping the 16,384-character validation limit. Analysis remains at 2,048. A reviewed repair after confirmed truncation or invalid output shares the one allowance with analysis. No transport retry, BYOK, tools or fallback.
- Fastify emits ordered, scoped SSE frames and waits up to 10 seconds for review or repair approval. Desktop rechecks the live snapshot and canonical program before forwarding it. The [official Renderer](https://www.openui.com/docs/openui-lang/renderer) receives validated previews and a final program with streaming disabled. The SDK request timeout is 30 seconds, semantic deadline 35 seconds, API operation deadline 75 seconds and desktop deadline 85 seconds. Cancellation and transport interruption never authorize repair.
- Terminal diagnostics preserve sanitized per-attempt counts and failure categories through Fastify, Electron and the test probe. Unknown codes are bounded to `other`. No headers, credentials, private text or raw program are logged. The [catalog](https://www.openui.com/cloud/gateway/models) listed Flash 3.6, Hydrogen 4 and Neon 4 under promotional free models on 2026-12-19. Neon was not selected.

## Historical Hacker News live verification under C29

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

### C29 accounting and isolation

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
