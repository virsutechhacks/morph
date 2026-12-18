# Current handoff: Phase 5 complete (secure extraction and Semantic Page Graph)

- **Phase / task:** P5 was executed 2026-12-18 under the owner's Phase 5 authorization (AD-42), then completed against the owner's restated Phase 5 brief the same day. The closure decisions for the browser batch (AD-37 to AD-41) were applied first. Awaiting architect acceptance. No further task is authorized.
- **Git:** branch `main`. The first 33 Phase 5 commits (`77f9d0f..416ae88`) were pushed to `virushacks/main` with the owner's authorization. The push to `origin` failed because `github.com/wizardsWeb/morph` no longer exists; nothing was recreated. The 15 commits after `416ae88` that complete Phase 5 (ending with this handoff) are **local and not pushed**. All are Conventional Commits with no AI attribution. No history was rewritten.
- **Decisions recorded:** AD-37 to AD-42. OPEN_ITEMS C13, C14, C19, C20 and C21 are closed. C23 to C28 are open.

## Completed work

- **Browser batch closure.**
  - Google is the default search engine (AD-37). Preferences v3 store explicit choices only, so existing and explicitly selected engines are kept.
  - F03's Morph-switching criteria moved to F04 (AD-38).
  - Sensitive permissions stay denied, downloads stay blocked, pop-ups open as independent tabs and private tabs are deferred (AD-39). Overlay backdrops stay in memory only (AD-40).
  - Every E2E launch uses a fresh temporary profile; the packaged test passes `--user-data-dir` (AD-41). `pnpm run typecheck:e2e` type-checks the test sources and is part of `pnpm run typecheck`.
- **Contracts** (`packages/contracts`):
  - `capture.ts`: the raw capture schema and `captureLimits`. Record fields carry `labelSource`.
  - `page-graph.ts`: the graph, blocks, datasets, coverage, timings, the capture request and outcome, ineligibility reasons, the source reference, and the cancel request and result. Inferred values are documented as such. A source URL carrying user information is refused.
  - `capture.*` error codes, including `capture.cancelled`.
  - IPC `capture:page` and `capture:cancel`, the bridge's `capture.page` and `capture.cancel`, and the `toggle-graph-inspector` UI command.
- **Browser core** (`packages/browser-core`): `TabDocument`, plus `model.document(tabId)` and `model.documents()`: each tab's page instance, navigation epoch, URL and lifecycle.
- **Page graph** (`packages/page-graph`):
  - Text normalization, secret redaction and instruction-like flagging.
  - URL verification and deterministic value typing.
  - Table shaping (spans, grouped headers, row headers across spanned rows) and record shaping with label provenance.
  - Sections, page classification and source references.
  - Content-addressed evidence ids, and a diff that matches by id, then by moved content, then by edited address.
- **Capture engine** (`packages/capture-engine`):
  - The self-contained isolated-world extractor (`extractor.ts`) and the fixed script (`script.ts`, world 1001, 300 ms extractor limit).
  - URL, network and document eligibility (`eligibility.ts`, `ip.ts`).
  - `CaptureService`: eligibility, identity, stale rejection, the 500 ms budget, validation, diffs and bounded in-memory retention. It also tracks the capture in flight per tab and ends it on cancel, supersession, tab close, renderer crash or a new document.
- **Desktop** (`apps/desktop`):
  - `NetworkOriginTracker` ties main-frame response facts to the committed document.
  - `BrowserController.capturePage` takes its target from the model's document identity.
  - Every browser state change passes `TabDocument`s to the capture service.
  - The dev-only `capture:page` and `capture:cancel` handlers; packaged builds answer `capture.unavailable`.
  - The dev-only View > Page Graph Inspector menu item (Alt+Cmd+G).
- **Browser UI:** the development-only inspector panel (`components/dev/graph-inspector.tsx`), docked beside the canvas. It shows:
  - status, timings, coverage and exclusions;
  - every block with its evidence id, plus duplicate and instruction-like flags;
  - for the selected block: its section path, address, content hash, locator, quote, capture and revision;
  - dataset label provenance and inferred types.

  A capture in progress can be cancelled from the panel.
- **Tests:**
  - Unit tests for eligibility, address classes, the service (fake host, including every cancellation path), normalization, values, graph building, evidence identity and the source URL guard.
  - `tests/e2e/capture.spec.ts` (20 tests) over `tests/fixtures/capture-pages.ts`. The fixtures include a reference page with nested sections, repeated text, a grouped table, and concealed instructions, cookies and storage.
  - Four real-site capture smoke tests in `public-smoke.spec.ts` (Wikipedia, GitHub, Hacker News, MDN). The MDN test recaptures and requires identical evidence ids.
  - Packaged-build refusal checks for both capture requests, and a bridge-surface check.

Architecture notes: SYSTEM.md "Page capture implementation notes" (identity, lifecycle and cancellation, provenance, Phase 6 extension points).

## Real-site results (2026-12-18, macOS arm64, Electron 45.8.1)

Smoke run inside the app (`pnpm run test:smoke`):

| Page                      | Type    | Blocks | Contents                                                     | Extract / total ms |
| ------------------------- | ------- | -----: | ------------------------------------------------------------ | -----------------: |
| Wikipedia, Web browser    | article |     51 | 11 headings, 31 paragraphs, 7 lists                          |            39 / 60 |
| GitHub, electron/electron | data    |     68 | 16 headings, 43 paragraphs, 1 table, 2 code, 2 datasets (10) |            29 / 47 |
| Hacker News front page    | listing |      4 | 1 dataset of 30 stories, keyed by story id                   |            20 / 31 |
| MDN, `<table>` element    | article |    230 | 44 headings, 149 paragraphs, 13 lists, 3 tables, 17 code     |            53 / 65 |
| MDN, recaptured in place  | article |    230 | same 230 evidence ids, capture revision 2                    |            26 / 32 |

Broader check with the same extractor and graph builder, in Electron (scratch harness, not committed):

| Page                                   | Type    | Coverage       | Blocks | Contents                                  | Total ms |
| -------------------------------------- | ------- | -------------- | -----: | ----------------------------------------- | -------: |
| Wikipedia, countries by population     | mixed   | complete       |     27 | 1 table of 241 rows                       |       87 |
| GitHub, electron/electron issues       | listing | complete       |      8 | 2 datasets, 28 records                    |       10 |
| Python docs, `json`                    | article | complete       |    175 | 15 code blocks, 2 tables                  |       24 |
| BBC News                               | listing | complete       |     19 | 8 datasets, 42 records                    |       11 |
| W3C WCAG 2.2                           | article | complete       |    714 | 138 headings, 521 paragraphs, 23 datasets |       44 |
| react.dev/learn                        | article | complete       |     92 | 19 code blocks                            |       14 |
| arXiv cs.AI recent                     | article | complete       |     11 | the listing is read as 2 definition lists |       10 |
| Lobste.rs                              | —       | withheld       |      — | `noai` robots directive                   |        2 |
| Wikipedia, Unicode characters (49k el) | data    | partial (time) |    667 | 14 tables of 1,613 rows                   |      340 |
| ECMA-262 (200k elements)               | article | partial (time) |  1,187 | 230 headings, 712 paragraphs              |      340 |

Every capture finished within the 500 ms budget. Pages that need more than 300 ms of extraction stop and report `time` as a partial-coverage reason. Dataset labels on these pages come from markup (react.dev), class names or MORPH's generated names, and each is marked with its source. Limitations are listed in OPEN_ITEMS C23 to C28.

## Not implemented, and not to be claimed

- Capture in packaged builds, and any user-facing capture control. Capture is development-only until F04 (C23).
- Mutation-driven incremental capture, load more and infinite scroll, SQLite persistence, context ranking, AI inference and OpenUI generation. The extension points are described, not built.
- Morph View, Workspace, private tabs, downloads, permission prompts and key entry (S05).

## Verification

Exact commands, all passing on macOS arm64 on 2026-12-18.

| Command                | Result                                                                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run build`       | Exit 0. 15 CSP script hashes.                                                                                               |
| `pnpm run package:dir` | Exit 0. Unsigned arm64 `MORPH.app`, 271 MB.                                                                                 |
| `pnpm run typecheck`   | Pass, including `typecheck:e2e`                                                                                             |
| `pnpm run lint`        | Biome: 0 errors, 0 warnings                                                                                                 |
| `pnpm test`            | Vitest: 16 files, 223 tests passed                                                                                          |
| `pnpm run test:e2e`    | Playwright Electron: 52 passed (browser 13, capture 20, shell 11, desktop 7, packaged 1); 11 opt-in skipped                 |
| `pnpm run test:smoke`  | 8 passed: example.com, Wikipedia browsing, Google search, expired certificate, and capture of Wikipedia, GitHub, HN and MDN |
| `pnpm audit --prod`    | No known vulnerabilities                                                                                                    |

The capture spec also passed three consecutive repeats (`--repeat-each 3`, 60 of 60). One smoke run failed once because the remote certificate test site reset the connection (`ERR_CONNECTION_RESET`); the immediate rerun passed. No new dependencies were added. No Gateway or AI request was made.

## Open items and next action

- **Open items:** OPEN_ITEMS C10 to C12, C15 to C18 and C22 to C28. Most relevant next:
  - C23: the capture surface in packaged builds needs the F04 decision;
  - C24: coverage limits;
  - C26: evidence ids are unique per app session, which persistence must extend;
  - C27: a cancelled extractor is not interrupted, only discarded;
  - C28: an edited block gets a new id, and the graph does not link it to its predecessor.
- **User actions:** decide how to restore `origin` (the `wizardsWeb/morph` repository is gone) and whether to push the 15 local commits.
- **Next authorized action:** none. Recommended next: architect acceptance of P5, then F04 (Morph View) or Phase 6 (mutation observation and incremental loading).

## Future handoff template

Include:

- phase and task ID, status and scope;
- actual branch/diff, completed work and changed paths;
- completed acceptance criteria;
- verification commands and results;
- known issues and unresolved blockers or decisions;
- the next authorized action.

Update this file truthfully before an agent switch. Never include API secrets or private source content.
