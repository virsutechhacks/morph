# Phase 9 verification, 2026-12-19

**P9 and F04 remain open.** The implementation and deterministic checks cover manual, single-tab Morph under AD-45, including the switching criteria transferred from F03 by AD-38. The live public transformation required by [F04](../tasks/FRONTEND_PLAN.md) and [verification policy](VERIFICATION.md) has not passed. Phase 10 is neither ready nor authorized.

## Authentication stop and request accounting

While testing the authenticated SSE route, the test created the Gateway SDK client before installing the fetch stub. The client retained the original fetch. The first case reported a Gateway authentication failure. The other two cases in the same test batch also bypassed the stub. All three had finished when the failure was seen. Their inputs were a dummy credential and synthetic flower records. No configured credential, real page, cookies or private inputs were supplied to those requests. The failure says nothing about the owner's account. No further live requests were made.

Treat all three attempted dispatches as spent. This is conservative local accounting. Provider acceptance, billing and token counts are unknown.

| Allocation          | Attempts counted | Remaining                                   |
| ------------------- | ---------------: | ------------------------------------------- |
| Accepted P8         |                3 | Closed. Existing empty claims 1–3 preserved |
| P9 maximum 6        |                3 | 3 paused, including any repair or failure   |
| Combined maximum 12 |                6 | 6, including 3 reserved                     |

The corrected route tests replace both transport factories before server construction, block SDK creation and allow only loopback fetches. Vitest setup installs a non-loopback fetch guard before test modules load and refuses redirects. The development API omits generation routes unless explicitly enabled in backend configuration. A configured credential alone cannot resume generation. The new flag was left unset. There is no new disk ledger. The in-memory development counter starts at three and cannot carry additional claims or a refusal across restarts. **Do not resume dispatch.** See [decision request C29](../decisions/OPEN_ITEMS.md) for separate approval of restart-safe accounting and renewed authorization. P8 markers must stay unchanged.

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

## Missing live evidence

No successful P9 live examples, provider usage, source-match rate, first-component timing, total latency or live screenshots exist for Wikipedia, GitHub or Hacker News. The earlier [P8 live results](P8_GATEWAY.md) cover semantic planning only. Hydrogen availability and streaming behavior are unverified. Three paused attempts could fund one fresh two-stage run and one repair. They cannot cover all three fresh targets.

The opt-in `tests/e2e/phase9-live.spec.ts` selects one public target at a time, checks backend readiness and exact models, requires explicit test consent and rejects repeated runs within a test invocation. It drives the real form, checks source inspection and native identity, and captures both views after completion. Its measurement helper records elapsed time from the capturing event to the first visible component layout and to completion, preview count, backend metrics and source matches. The probe was tested on the synthetic renderer path. The live harness was skipped. Assess relevance, visual quality and interaction correctness on actual generated output before acceptance.

The deterministic E2E captures are temporary local files named `/private/tmp/morph-p9-fixture-{original,light,dark}.png`. They show the running Electron app on a loopback test page with synthetic OpenUI responses. They are excluded from Git and from live evidence.

## Verification record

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

## Local commits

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
