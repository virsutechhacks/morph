# Phase 14 verification · 20 December 2026

P14A–C under AD-50 on `phase-7-context`, starting at `4e922cb`. All three real workflows completed. The packaged comparison closes the outstanding P13 live check. Ready for owner review before Phase 15. No submission, remote release or follow-on phase was started.

## What changed

- **P14A.** Only a single, complete outer JSON fence may be normalized. The first grounded P13 rejection now passes offline. Prose, extra wrappers, trailing data, malformed JSON, disallowed capabilities and invalid evidence still fail. AD-48 remains in effect. Neither successful first-pass run proves the model emitted a fence.
- **Presentation.** The existing component registry now renders constrained articles, responsive lists and cards, columnar tables, contextual citations, labeled charts, distinct timeline markers and keyboard disclosures. Query controls share a resettable toolbar. Comparisons keep original terminology, source labels and unmatched groups. The original capture stays available for inspection.
- **P14B.** The browser now uses more distinct active states, aligned address and mode controls, keyboard sidebar resizing, clearer workspace navigation, grouped settings, palette, menus, tooltips and a focused new tab. Real processing stages, cancellation, recovery and separate technical details work in Morph and workspaces. Native browsing stays independent.
- **Runtime composition.** The backend adds `morph-design-v1` through the [OpenUI system prompt API](https://www.openui.com/docs/openui-lang/system-prompts). Its preamble, rules and synthetic examples vary by source count, collection and repair state. The examples pass the installed official parser, component schemas and MORPH validation. The same synthetic Orchid case without collections changed from 11,595 to 11,681 system bytes for one source (+86), and 12,986 to 12,791 for multiple sources (−195). No new packages, model routes or domain-specific layouts. The live layouts followed the requested patterns, though these three runs cannot isolate the policy's causal effect.
- **P14C.** Shared restart-safe accounting, packaged runtime allowlists, archive verification and a branded arm64 build. The OpenUI skill was consulted for integration. No approved frontend-design skill was installed.

## Actual Electron captures

The [before](../design/screenshots/p14-before/) and [after](../design/screenshots/p14-shell/) folders each contain 12 browser captures. The [P13 audit](../design/screenshots/p13-audit/) has the 22 historical component fixtures. The [P14 fixture gallery](../design/screenshots/p14-fixtures/) has 35 deterministic captures. Only the [20 live captures](../design/screenshots/p14-live/) document the new Gateway runs.

| Surface                  | Before                                                                | After                                                                    |
| ------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| New tab                  | [Light](../design/screenshots/p14-before/light-new-tab.png)           | [Light](../design/screenshots/p14-shell/light-new-tab.png)               |
| Settings                 | [Dark](../design/screenshots/p14-before/dark-settings.png)            | [Dark](../design/screenshots/p14-shell/dark-settings.png)                |
| Records fixture          | [P13](../design/screenshots/p13-audit/fixture-records-light.png)      | [P14](../design/screenshots/p14-fixtures/fixture-records-light.png)      |
| Structured table fixture | [P13](../design/screenshots/p13-audit/fixture-records-table-dark.png) | [P14](../design/screenshots/p14-fixtures/fixture-records-table-dark.png) |
| Failure fixture          | [P13](../design/screenshots/p13-audit/fixture-failure-dark.png)       | [P14](../design/screenshots/p14-fixtures/fixture-failure-dark.png)       |

| Live run                                                                          | Light                                                               | Dark                                                               | Narrow                                                                   | Inspection                                                                 |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| [Hacker News original](../design/screenshots/p14-live/news-original-light.png)    | [List](../design/screenshots/p14-live/news-morph-light.png)         | [List](../design/screenshots/p14-live/news-morph-dark.png)         | [820 px](../design/screenshots/p14-live/news-morph-narrow-dark.png)      | [Source](../design/screenshots/p14-live/news-source-dark.png)              |
| [Wikipedia original](../design/screenshots/p14-live/wikipedia-original-light.png) | [Article](../design/screenshots/p14-live/wikipedia-morph-light.png) | [Article](../design/screenshots/p14-live/wikipedia-morph-dark.png) | [820 px](../design/screenshots/p14-live/wikipedia-morph-narrow-dark.png) | [Sources](../design/screenshots/p14-live/wikipedia-source-light.png)       |
| Electron and Tauri                                                                | [Comparison](../design/screenshots/p14-live/workspace-light.png)    | [Comparison](../design/screenshots/p14-live/workspace-dark.png)    | [820 px](../design/screenshots/p14-live/workspace-narrow-dark.png)       | [Both sources](../design/screenshots/p14-live/workspace-evidence-dark.png) |

## Live results

The [OpenUI model catalog](https://www.openui.com/cloud/gateway/models) listed both approved promotional free IDs at verification. Requested and returned IDs matched for every request. Analysis used `google/gemini-3.6-flash-free` and generation used `google/gemini-4-hydrogen-free`. HTTP 201 for planning, 200 for generation, all finished with `stop`. No paid fallback, BYOK, implicit retry or additional request from local interactions.

Times run from the browser workflow measurement to first component and completion. Usage is provider input/output tokens. Each row is a single run.

| Target and ledger slots         | First / complete  | Analysis                 | Generation    | Total  |
| ------------------------------- | ----------------- | ------------------------ | ------------- | ------ |
| Hacker News 1–2                 | 20.302 / 20.360 s | 1,702 / 362              | 4,116 / 2,597 | 8,777  |
| Packaged Electron and Tauri 3–4 | 24.118 / 24.980 s | 2,105 / 130              | 4,410 / 4,924 | 11,569 |
| Wikipedia 5–7                   | 17.721 / 18.293 s | 1,789 / 123 + 1,916 / 97 | 3,902 / 2,882 | 10,709 |

Total 19,940 input and 11,115 output tokens, 31,055 overall. The ledger moved from 29 to **36/38**. One unspent P14 slot and one protected reserve remain. Development authorization was process-only. Retained rejection diagnostics were replayed offline and cleared.

- **Hacker News.** Stack and Grid grouped Search, RecordFilter and RecordSort above RecordList, with OpenSource. All 30 cited rows matched captured fields. Three collection samples went to the model. Search found zero results and restored them. Ascending and descending orders reversed, then source order returned. The links filter correctly kept 30 of 30 rows because every row linked. This did not demonstrate exclusion of an unlinked record.
- **Electron and Tauri.** The independently extracted app restarted with secure storage and ledger accounting confirmed. The workspace captured 6 + 7 records. Stack, Section, ComparisonTable, Tabs, SourceSection, Article, Grid, SourcePreview, OpenSource and Selection rendered. Each source had three table citations. One of three proposed pairs qualified as related, zero as equivalent. Two stayed separate. No missing cells or uncited comparison paragraphs. Both evidence groups opened and View source opened a matching public destination in a new tab. Returning to native browsing during analysis took 56 ms. Maximum main-loop gap was 25 ms. One renderer interval reached 367 ms during the run. The cause was not isolated. Workspace panel and selection behavior also have deterministic coverage.
- **Wikipedia.** The first planning response used invalid aliases such as `e1.text`. Eight schema errors reproduced offline. One explicit repair passed. Stack, Heading, Tabs, Section, Article, SourcePreview, OpenSource and LoadMore were generated. [Changing tabs](../design/screenshots/p14-live/wikipedia-panel.png) worked. All seven bindings and all four checked citations matched. The excerpts emphasize membranes and symbiosis and cover only part of the learning objective. No completeness claim or live LoadMore result.
- **Both single tabs.** The official Renderer displayed validated streaming programs. The inspected text matched the pinned pack, independently rechecked against SQLite. Selected evidence was truncated in both packs. Original restored the same native view and document time origin. Returning to Morph and refreshing the unchanged objective reused the result. No horizontal canvas overflow at desktop or 820 px.

## Review and limitations

Live screenshots preserve the actual runs before the final presentation correction. The Hacker News image shows repetitive fallback labels and detached separator text. The Wikipedia model placed an entire paragraph in Heading. Commit `dd58b43` reduces generic labels in compact lists, excludes unattached separators and gives long headings a short pinned title with the original excerpt available by disclosure. The inspector deliberately preserves verbatim source text, including source punctuation. The [light](../design/screenshots/p14-fixtures/fixture-long-heading-light.png) and [dark](../design/screenshots/p14-fixtures/fixture-long-heading-dark.png) regressions use synthetic evidence. No second live run after these presentation changes. The final ZIP was rebuilt and separately tested.

Desktop review included 1440×900 and 1280×800, a 340 px sidebar, 820×760 and the 800×560 minimum. The gallery checked keyboard disclosure, focus, single-column charts, table cells, selection, toolbar reset, tabs, reduced motion and overflow. Independent scroll remains appropriate for wide tables. No exhaustive screen-reader or contrast certification. The first component arrived late in every live run.

## Distribution and security

- Verified ancestor `93d9c14` and its correction for linked workspace files. Quarantine any copy of `apps/desktop/release/mac-arm64/MORPH.app` built before that fix and any archive made from it. The affected local path had already been replaced. No other earlier distribution was found in the checkout. External copies cannot be inventoried here. The owner confirmed replacement configuration and provisioned the dedicated benchmark profile. Its stored credential remains local to that profile.
- Reviewed electron-builder files, extraResources and asarUnpack. The scanner checks compiled application assets, UI and CSP, the icon and product, resource links, native architecture, disallowed paths, database signatures and credential patterns. Built and independently extracted apps both passed with 4,101 ASAR files and 55 additional resources. The ZIP had 647 distinct entries under MORPH.app. Recursive comparison found zero differences. No matching secret, environment file, ledger, diagnostic, source or local database was found. Pattern checks cannot prove the absence of every possible secret.
- The extracted app launched independently at the trusted static origin, started its managed backend, used native SQLite/FTS5, browsed with Chromium, switched modes, opened workspace controls, changed theme and closed successfully. An isolated synthetic credential was entered, retained across restart and removed. The real packaged workspace used owner-configured storage on the earlier verified build.
- Local **unsigned and unnotarized** Apple Silicon distribution, 125,668,963 bytes, outside Git at `apps/desktop/release/MORPH-Phase14-macOS-arm64.zip`. SHA-256 `420bc691d8bf6f6881a7ed9287849d6d71f43c7e48318f11f8b19ca05e574ac0`. No remote upload.

## Verification log

Commands ran at the repository root. Paths in angle brackets stand for private temporary directories. Live commands are historical records only.

| Command                                                                                                                                           | Result                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `pnpm exec vitest run packages/ai-orchestrator/src/{rejection,service}.test.ts`                                                                   | 27 passed                                 |
| `pnpm exec vitest run packages/ai-orchestrator/src/budget.test.ts apps/api/src/generation.test.ts apps/desktop/src/paths.test.ts`                 | 18 passed                                 |
| `pnpm exec vitest run packages/ai-orchestrator/src/{design-policy,generation}.test.ts`                                                            | 26 passed                                 |
| `pnpm run build`, `pnpm run typecheck`, `pnpm run lint`                                                                                           | Passed                                    |
| `pnpm test`                                                                                                                                       | 479 passed in 44 files                    |
| `pnpm run test:e2e`                                                                                                                               | 74 passed, 28 opt-in skips                |
| `pnpm run test:smoke`                                                                                                                             | 11 passed                                 |
| `pnpm audit --prod`                                                                                                                               | No known vulnerabilities reported         |
| `MORPH_BEFORE=1 MORPH_CAPTURE_SCREENSHOTS=1 pnpm exec playwright test tests/e2e/screenshots.spec.ts`                                              | 3 passed                                  |
| `MORPH_VISUAL_AUDIT=1 MORPH_CAPTURE_SCREENSHOTS=1 pnpm exec playwright test tests/e2e/{visual-audit,screenshots,workspace,shell}.spec.ts`         | 17 passed                                 |
| `MORPH_VISUAL_AUDIT=1 pnpm exec playwright test tests/e2e/visual-audit.spec.ts`                                                                   | Final gallery passed                      |
| `pnpm --filter @morph/api run replay:planning` and the same command with `--clear`                                                                | One invalid plan reproduced, then cleared |
| `pnpm run package:dir`                                                                                                                            | Full build and unsigned package passed    |
| `node apps/desktop/scripts/verify-package.mjs apps/desktop/release/mac-arm64/MORPH.app`                                                           | Passed                                    |
| `ditto -c -k --keepParent --norsrc apps/desktop/release/mac-arm64/MORPH.app apps/desktop/release/MORPH-Phase14-macOS-arm64.zip`                   | Created                                   |
| `ditto -x -k apps/desktop/release/MORPH-Phase14-macOS-arm64.zip <fresh>`                                                                          | Extracted                                 |
| `node apps/desktop/scripts/verify-package.mjs <fresh>/MORPH.app`, `diff -qr apps/desktop/release/mac-arm64/MORPH.app <fresh>/MORPH.app`           | Passed, identical                         |
| `MORPH_VERIFIED_APP=<fresh>/MORPH.app pnpm exec playwright test tests/e2e/packaged.spec.ts --output=/private/tmp/morph-p14-final-packaged-checks` | 4 passed                                  |
| `shasum -a 256 apps/desktop/release/MORPH-Phase14-macOS-arm64.zip`                                                                                | Digest above                              |

Each target ran separately with `MORPH_P14_BENCHMARK=live MORPH_P14_TARGET=<target> pnpm exec playwright test tests/e2e/phase12-live.spec.ts --retries=0`. The `news` and `wikipedia` processes had `MORPH_P14_AUTHORIZED=yes`. The `workspace` process had `MORPH_P14_PROFILE=<isolated>` and `MORPH_VERIFIED_APP=<extracted>/MORPH.app`. Each selected test passed, with the other target skipped.

## Local history

`a4f0fe4` authorization, `7f0708f` fence, `052b3e4` accounting, `8141e31` policy, `fdda110` components, `adf5d9a` progress and recovery, `b48ed00` shell, `c966071` packaging, `4ad49ae` acceptance harness, `dd58b43` visual corrections, `dca2b10` evidence. The final records update the design, architecture, contracts, decisions, registry and handoff. P13 report changes are formatting only.
