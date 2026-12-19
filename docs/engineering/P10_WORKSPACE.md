# Phase 10 verification, 2026-12-19

**P10 and F05 passed live verification under AD-46 and await architect review.** The production Electron app combined the Electron and Tauri process-model documentation into one generated workspace. Both sources contributed evidence. Every one of the 13 records sent to the model was cited. Three of the three authorized Phase 10 attempts were used. The combined total is 17 of 18, so the protected reserve is intact.

## Scope

AD-46 authorized P10 (multi-tab intelligence and interactive workspaces) and F05 (workspace view). Auto Morph, Monid, authenticated capture, write-back, landing pages and submission material stay out of scope. No dependency was added.

## Workspace architecture

A workspace is not a browser space. It binds an objective and a title to explicitly selected source documents and to the snapshots pinned for one generation. Electron main owns it. The renderer mirrors validated events and keeps only which view is shown. Nothing is written to disk. A session holds at most eight workspaces, and each workspace holds at most four sources.

| Layer           | Change                                                                                                                                                                                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contracts       | `workspace.ts` defines source references and status, workspace events and commands. `generation.ts` adds collection aliases, summaries, local collections, `workspaceInputSchema` and the `morph-v2` library version. Analysis adds the `research` presentation and the `shared`, `distinct`, `complementary` and `conflict` roles.     |
| Persistence     | The worker reads, from one pinned snapshot, at most 100 members of a container (`collection`) and the leading main content (`outline`).                                                                                                                                                                                                 |
| Context engine  | Empty typed text values are compacted. A container header is skipped when its members were selected. In multi-source packs, a source with fewer than four hits is backfilled with its leading content and marked `no-match`. The 12k and 24k budgets and per-source fair share are unchanged.                                           |
| AI orchestrator | The projection omits default fields and lists collections with counts and sampled ids. The semantic-v2 policy keeps sources separate. Grounding rejects `shared` or `conflict` groups that span fewer than two sources and `distinct` groups that span more than one. Generation adds source and collection rules only when they apply. |
| API             | `POST /v1/workspace` and `/v1/workspace/approve` reuse the Morph review handshake and SSE writer under a 27,500-byte limit. `/v1/morph` rises to 14,500 bytes for collection summaries. Development dispatch needs `MORPH_P10_AUTHORIZED=yes` and the P10 ledger. Health reports `workspacePaused`.                                     |
| OpenUI          | `SourceSection(n, [...])` scopes a subtree to one source. Collection aliases stand alone in RecordList, CardCollection, DataTable or Selection. A multi-source ComparisonTable becomes a source-aligned matrix. The validator enforces source scope, collection scope and their counts.                                                 |
| Desktop         | `WorkspaceCoordinator` validates, captures, pins, generates and marks workspaces stale. `ObservationLeases` let Morph and workspaces share one page observer. `gatherCollections` serves both Morph and workspaces.                                                                                                                     |
| Shell           | A source composer, a workspace view with its source strip and evidence panel, a sidebar list and a toolbar entry. The website view is detached while a workspace is shown.                                                                                                                                                              |

## Source selection workflow

1. The toolbar's workspace button opens the composer over the canvas, and main detaches the website view.
2. Every open tab is listed with a reason when it cannot be used: an empty tab, not HTTPS, not loaded, or still loading. Listing a tab reads nothing from it. The offline E2E confirms that no snapshot exists after the composer opens.
3. The user checks up to four tabs. Chips show the selection with S1 to S4 and can be removed. The user then enters an objective and an optional title.
4. A disclosure names the number of selected tabs, states that other tabs are not read, and warns that free models may use requests for training. The user must accept it before Create workspace is enabled. Preload requires user activation for start and open.
5. Main checks each source again: it exists, has the same page instance and navigation epoch, has finished loading, is HTTPS, and passes capture, network and document eligibility. An observed, current pin is reused. Otherwise the tab is captured. Navigation or closure during capture excludes that source with a reason. Generation continues when at least one source is available.

## Evidence coverage

The Phase 9 list showed two of three stories because pack bytes, not records, were the constraint. A Hacker News record took about 2.9 KB: roughly 800 B of durable reference, 820 B of mostly empty typed values and 120 B of text. Three changes address it without removing budget enforcement or replacing the context engine:

- Before selection, `compact` drops empty typed values, saving about 400 B per record. The pack then held at least four records within 12k.
- Container headers whose members were already selected no longer take budget.
- Collections. When the pack samples a container, main reads up to 100 members from the same pinned snapshot. The model sees only the sampled ids, the number available and a collection alias. Validation requires a collection alias to stand alone in a list component scoped to its own source, and the renderer expands it locally. Exact references and values come from the snapshot.

Records sent to the model and records shown locally are reported separately in the source strip, in the evidence panel and in the events.

## Multi-source context and validation

- A workspace pack has a 24,000-token budget, counted as UTF-8 bytes of the pack. Each source keeps its fair share, and a source without matches keeps its leading content, so no single source fills the budget.
- Every e-alias resolves to exactly one authorized source. Grounding rejects cross-source roles that do not span the sources they claim.
- `SourceSection(n)` must name one of the pack's sources, and every reference inside it must belong to that source. A collection must exist, be scoped to its own source and stand alone.
- Validation runs in the API, in main against the pinned pack, and again in React before the official Renderer receives the canonical program.
- Every frame must match the generation, the first source key, the request ID and the scope fingerprint. The fingerprint covers all sources. Main rechecks every pin on every frame and rechecks eligibility at review and completion.
- Comparison rows align only on labels that two or more sources share. Other cited points are listed per source, and absence is never claimed for differently named topics. "Not in captured evidence" appears only on a shared row that one source lacks.

## Lifecycle

Navigation, closure or a content change on a pinned source marks the workspace stale and names the source. Lost observation, a model configuration change or Gateway failure also stop it. A stale workspace keeps its last valid program, made inert, and offers Refresh. Refresh is explicit and re-reads the same tabs as they are now. Newer content never replaces a pin silently, and nothing regenerates automatically. Starting another workspace while one generates is refused. Refreshing a workspace supersedes only its own generation. Cancel stops capture or generation, and late frames are ignored. Choosing a tab returns to browsing and reattaches the live page; the workspace stays in the sidebar. Retention is session-only.

## Live result

The `probe` mode first captured and indexed both pages locally with no Gateway call. Both were eligible with complete coverage: 6 and 7 records in a 23,431-token pack, which was truncated with no further limitations. The authorized run followed once.

| P10 claim | Stage                       | Result                     | First content | Duration | Prompt / completion / total |
| --------- | --------------------------- | -------------------------- | ------------: | -------: | --------------------------- |
| 1         | Flash analysis              | 201 · stop · semantic fail |       2.860 s |  2.860 s | 2,022 / 279 / 2,301         |
| 2         | Flash analysis (one repair) | 201 · stop · verified      |       1.486 s |  1.486 s | 2,045 / 121 / 2,166         |
| 3         | Hydrogen generation         | 200 · stop · valid         |      15.624 s | 16.259 s | 4,411 / 2,391 / 6,802       |

- Models: `google/gemini-3.6-flash-free` and `google/gemini-4-hydrogen-free`. Requested and returned identifiers matched. Total provider usage was 11,269 tokens.
- The first analysis failed local grounding (category `semantic`). Its raw output was not retained. The single repair produced a verified plan, and generation succeeded first time with no generation repair.
- From the first capture event, the first visible component appeared at **20.338 s** and completion at **20.789 s**. The backend took 20.663 s. Generation streamed 461 characters in 8 chunks and produced three validated previews.
- The program used Stack, Section, ComparisonTable, two SourceSections and two Articles. It cited 6 records from S1 (Electron) and 7 from S2 (Tauri): all 13 records sent. Both source panels reported "captured". The documentation pages had no record containers, so no collection was used.
- The unrelated `example.com` tab stayed open and was never read.
- Citation inspection grouped evidence into two source sections. View source opened the approved Electron source address in a new tab and returned to browsing. There was no horizontal overflow at 1280 × 800 or 820 × 700. The generated app had no search or tabs, so those controls were verified offline only.

### Actual application captures

[Light](../design/screenshots/p10-live/workspace-light.png) · [Dark](../design/screenshots/p10-live/workspace-dark.png) · [820 × 700](../design/screenshots/p10-live/workspace-narrow.png) · [Evidence by source](../design/screenshots/p10-live/workspace-evidence.png)

Playwright cleared its output directory when the next E2E run started, before these files were copied. They were recovered from the session's record of the reviewed images, at the original 1280 × 800 and 820 × 700 dimensions. The live spec now writes directly to `docs/design/screenshots/p10-live/`.

The captures show the comparison renderer as it was during the run. The sources used different headings for the same concepts, so every row showed "Not in captured evidence" for the other source. That misstates absence. Commit `54c5dff` now aligns only shared labels and lists other points side by side. It was verified with the offline fixture ([light](../design/screenshots/p10-fixture-workspace-light.png), [dark](../design/screenshots/p10-fixture-workspace-dark.png), [narrow](../design/screenshots/p10-fixture-workspace-narrow.png)) and not against a new live response, because the P10 allocation is spent.

## Security

- Eligibility and consent are unchanged and apply per source. Private, signed-in, sensitive and non-HTTPS pages are refused. Unselected tabs are never captured or sent.
- Sources are untrusted evidence. The objective is the only instruction. Grounding and validation reject cross-source misattribution. No source can widen the action policy.
- Local interactions need no privileged call. Open accepts only an alias and a source or target choice. Main resolves the stored HTTPS address from the pinned pack or collection, checks the live pin, revalidates the reference and allows each event once.
- The workspace bridge exposes `command`, `list` and `onProgress` only, and the desktop E2E pins that surface.
- The credential stays backend-only. The P10 flag was enabled only for the authorized run and then removed. The ledger requires P8 claims to be exactly 1–3 and P9 claims exactly 1–11, all empty, with no 12th slot. Claims are flushed before dispatch, and the run used P10 claims 1–3.

## Verification record

- Unit and integration: `pnpm test` passed 391 tests in 35 files. New coverage includes compaction, collections, outline backfill, contracts, validator scopes, action resolution, cross-source grounding, generation rules, the P10 ledger, the workspace route, the coordinator lifecycle and observation leases.
- `pnpm run typecheck` and `pnpm run lint` were clean, and `pnpm run build` succeeded.
- `pnpm run package:dir`, `pnpm test` and `pnpm run test:e2e` passed after the final code change. The unsigned macOS arm64 package built, and 64 Electron checks passed with 17 opt-in skips. The offline `workspace.spec.ts` covers composer listing without capture, a paused refusal, IPC refusals, a real two-fixture pack, source sections, collections, search, evidence by source, the stale state, both themes, the narrow layout and return to browsing.
- `MORPH_P10_BENCHMARK=probe MORPH_P10_TARGET=electron-tauri pnpm exec playwright test tests/e2e/phase10-live.spec.ts` passed with no Gateway call.
- `MORPH_P10_BENCHMARK=consent-live MORPH_P10_TARGET=electron-tauri pnpm exec playwright test tests/e2e/phase10-live.spec.ts` passed once in 31.7 s.

## Limitations

- The comparison fix after the live run has not been exercised against a new live response.
- No live source had a record container, so live collection expansion is verified offline only.
- One analysis repair was needed. The rejected output was not retained, so its exact cause is unknown.
- Workspace generation does not support Load more. A generated LoadMore shows a notice to use single-tab Morph.
- Only one workspace can generate at a time, because the API's generation service runs one generation at a time.
- Workspaces end with the session. There are no saved snapshots or per-source refresh.
- Packaged builds share an in-memory session allowance between Morph and workspaces. Packaged key entry remains deferred.
