# Current handoff: Phase 5 complete (secure extraction and Semantic Page Graph)

- **Phase / task:** P5 was executed 2026-12-18 under the owner's Phase 5 authorization (AD-42). The closure decisions for the browser batch (AD-37 to AD-41) were applied first. Awaiting architect acceptance. No further task is authorized.
- **Git:** branch `main`. There are 33 local commits after `77f9d0f` (`origin/main` and `virushacks/main`), all Conventional Commits with no AI attribution. They are **not pushed**, because Phase 5 forbids pushing without authorization. History has not been rewritten.
- **Decisions recorded:** AD-37 to AD-42. OPEN_ITEMS C13, C14, C19, C20 and C21 are closed. C23 to C26 were added.

## Completed work

- **Browser batch closure.**
  - Google is the default search engine (AD-37). Preferences v3 store explicit choices only, so existing and explicitly selected engines are kept.
  - Every E2E launch uses a fresh temporary profile; the packaged test passes `--user-data-dir` (AD-41).
  - `pnpm run typecheck:e2e` type-checks the test sources and is part of `pnpm run typecheck`.
- **Contracts** (`packages/contracts`):
  - `capture.ts`: the raw capture schema and `captureLimits`.
  - `page-graph.ts`: the graph, blocks, datasets, coverage, timings, the capture request and outcome, ineligibility reasons and the source reference.
  - `capture.*` error codes.
  - IPC `capture:page`, the bridge's `capture.page`, and the `toggle-graph-inspector` UI command.
- **Page graph** (`packages/page-graph`):
  - Text normalization, secret redaction and instruction-like flagging.
  - URL verification and deterministic value typing.
  - Table and record shaping, sections, page classification, evidence ids, diffs between captures and source references.
- **Capture engine** (`packages/capture-engine`):
  - The self-contained isolated-world extractor (`extractor.ts`) and the fixed script (`script.ts`, world 1001, 300 ms extractor limit).
  - URL, network and document eligibility (`eligibility.ts`, `ip.ts`).
  - `CaptureService`: eligibility, identity, stale rejection, the 500 ms budget, validation, diffs and bounded in-memory retention.
- **Desktop** (`apps/desktop`):
  - `NetworkOriginTracker` ties main-frame response facts to the committed document.
  - `BrowserController.capturePage` exposes tab identity to the service.
  - The dev-only `capture:page` handler (packaged builds answer `capture.unavailable`) and the dev-only View > Page Graph Inspector menu item (Alt+Cmd+G).
- **Browser UI:** the development-only inspector panel (`components/dev/graph-inspector.tsx`), docked beside the canvas.
- **Tests:**
  - Unit tests for eligibility, address classes, the service (fake host), normalization, values and graph building.
  - `tests/e2e/capture.spec.ts` (13 tests) over `tests/fixtures/capture-pages.ts`.
  - Three real-site capture smoke tests in `public-smoke.spec.ts`.
  - A packaged-build refusal check and a bridge-surface check.

Architecture notes: SYSTEM.md "Page capture implementation notes".

## Real-site results (2026-12-18, macOS arm64, Electron 45.8.1)

Smoke run inside the app (`pnpm run test:smoke`):

| Page                      | Type    | Blocks | Contents                                                     | Extract / total ms |
| ------------------------- | ------- | -----: | ------------------------------------------------------------ | -----------------: |
| Wikipedia, Web browser    | article |     51 | 11 headings, 31 paragraphs, 7 lists                          |            37 / 57 |
| GitHub, electron/electron | data    |     61 | 15 headings, 37 paragraphs, 1 table, 2 code, 2 datasets (10) |            28 / 45 |
| Hacker News front page    | listing |      4 | 1 dataset of 30 stories, keyed by story id                   |            20 / 32 |

Broader check with the same extractor and service path, in Electron (scratch harness, not committed):

| Page                                   | Type    | Coverage       | Blocks | Contents                                   | Total ms |
| -------------------------------------- | ------- | -------------- | -----: | ------------------------------------------ | -------: |
| Wikipedia, countries by population     | mixed   | complete       |     27 | 1 table of 241 rows                        |       86 |
| GitHub, electron/electron issues       | listing | complete       |      8 | 2 datasets, 28 records                     |        9 |
| MDN, `<table>` element                 | article | complete       |    230 | 44 headings, 3 tables, 17 code blocks      |       34 |
| Python docs, `json`                    | article | complete       |    175 | 15 code blocks, 2 tables                   |       24 |
| BBC News                               | listing | complete       |     20 | 8 datasets, 42 records                     |       13 |
| W3C WCAG 2.2                           | article | complete       |    714 | 138 headings, 521 paragraphs, 23 datasets  |       45 |
| react.dev/learn                        | article | complete       |     92 | 19 code blocks                             |       15 |
| arXiv cs.AI recent                     | article | complete       |     11 | the listing is read as 2 definition lists  |        9 |
| Lobste.rs                              | —       | withheld       |      — | `noai` robots directive                    |        — |
| Wikipedia, Unicode characters (49k el) | data    | partial (time) |    667 | 14 tables of 1,613 rows                    |      345 |
| ECMA-262 (200k elements)               | article | partial (time) |  1,140 | 221 headings, 689 paragraphs               |      347 |

Every capture finished within the 500 ms budget. Pages that need more than 300 ms of extraction stop and report `time` as a partial-coverage reason. Limitations are listed in OPEN_ITEMS C23 to C26.

## Not implemented, and not to be claimed

- Capture in packaged builds, and any user-facing capture control. Capture is development-only until F04 (C23).
- Mutation-driven incremental capture, load more and infinite scroll, SQLite persistence, context ranking, AI inference and OpenUI generation.
- Morph View, Workspace, private tabs, downloads, permission prompts and key entry (S05).

## Verification

Exact commands, all passing on macOS arm64 on 2026-12-18.

| Command                | Result                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run build`       | Exit 0. 15 CSP script hashes.                                                                                                |
| `pnpm run package:dir` | Exit 0. Unsigned arm64 `MORPH.app`, 271 MB.                                                                                  |
| `pnpm run typecheck`   | Pass, including `typecheck:e2e`                                                                                              |
| `pnpm run lint`        | Biome: 171 files, 0 errors, 0 warnings                                                                                       |
| `pnpm test`            | Vitest: 16 files, 209 tests passed                                                                                           |
| `pnpm run test:e2e`    | Playwright Electron: 45 passed (browser 13, capture 13, shell 11, desktop 7, packaged 1); 10 opt-in skipped                  |
| `pnpm run test:smoke`  | 7 passed: example.com, Wikipedia browsing, Google search, expired certificate, and capture of Wikipedia, GitHub, Hacker News |
| `pnpm audit --prod`    | No known vulnerabilities                                                                                                     |

No new dependencies were added. No Gateway or AI request was made.

## Open items and next action

- **Open items:** OPEN_ITEMS C10 to C12, C15 to C18 and C22 to C26. Most relevant next:
  - C23: the capture surface in packaged builds needs the F04 decision;
  - C24: coverage limits;
  - C26: evidence ids are unique per app session, which persistence must extend.
- **User actions:** decide whether to push the 33 local commits.
- **Next authorized action:** none. Recommended next: architect acceptance of P5, then F04 (Morph View) or the context and persistence tasks.

## Future handoff template

Include:

- phase and task ID, status and scope;
- actual branch/diff, completed work and changed paths;
- completed acceptance criteria;
- verification commands and results;
- known issues and unresolved blockers or decisions;
- the next authorized action.

Update this file truthfully before an agent switch. Never include API secrets or private source content.
