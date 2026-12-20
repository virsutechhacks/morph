# Phase 0 decision register

Status: **Phase 0 architect-reviewed 2026-12-18.** All 16 Phase 0 open items are resolved by architect decisions AD-01 to AD-25 (LOCK.md). Agents may not approve new items; new items go through LOCK.md change control.

## A. Approved decisions (binding)

ADR-001 to ADR-008 and AD-01 to AD-25 in LOCK.md, plus the architect-specified baseline.

## B. Resolution of Phase 0 items

| #   | Item                                                    | Resolution                                                                         |
| --- | ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | Dependency versions, Node, TypeScript                   | AD-01 candidates (lock after F00 experiments); AD-02 Node 24 LTS                   |
| 2   | Vitest's Vite peer                                      | AD-03: test-runner only                                                            |
| 3   | OpenUI packages                                         | AD-04 react-lang + lang-core with custom library; AD-05 no react-ui/react-headless |
| 4   | Gateway transport                                       | AD-06 `openai` SDK as transport only                                               |
| 5   | Packaged API hosting, loopback auth                     | AD-08 managed local Fastify; AD-09 safeStorage credentials, fail-safe              |
| 6   | IPC contract                                            | AD-10 typed scoped preload + sender + Zod validation (concrete channels at F00)    |
| 7   | Error taxonomy                                          | AD-11 shared typed errors at foundation                                            |
| 8   | Model configuration                                     | AD-12 `MORPH_ANALYSIS_MODEL`, `MORPH_GENERATION_MODEL`                             |
| 9   | Free-tier quota and training terms                      | AD-15 free only; AD-18 public-content only with disclosure and control             |
| 10  | Structured output                                       | AD-16 Zod validation, at most 1 repair                                             |
| 11  | Hosted search tools                                     | AD-19 disabled                                                                     |
| 12  | OpenUI skill scope                                      | AD-20 renderer/library/Gateway guidance only                                       |
| 13  | Native modules / Python                                 | AD-21 better-sqlite3 candidate; Python 3.14 only if needed and authorized          |
| 14  | Signing / Xcode                                         | AD-23 deferred to packaging                                                        |
| 15  | Phase 1 definition                                      | AD-24 UI/UX design first, then F00                                                 |
| 16  | Electron E2E                                            | AD-22 Playwright Electron, subject to experiments                                  |
| —   | Lucide icons, model candidates, benchmark budget, Monid | AD-07, AD-13/14, AD-17 (16 under C31), AD-25                                       |

## C. Outstanding (tracked)

1. **Credential setup** was verified in P8. The development API detected the local credential in Git-ignored `apps/api/.env.local`.
2. **Compatibility experiments:** DONE. All 14 passed (COMPATIBILITY.md 2b); versions locked (AD-31).
3. **Gateway benchmark** passed for [P8](../engineering/P8_GATEWAY.md), [P9](../engineering/P9_MORPH.md) and [P10](../engineering/P10_WORKSPACE.md). C31 confirmed live rendering and source-grounded interactions on Hacker News. AD-46 confirmed a two-source workspace. [P12](../engineering/P12_ACCEPTANCE.md) under AD-47 used claims 1–7: Wikipedia and Hacker News passed live, and the workspace generation was refused by the ledger after an analysis repair. AD-48 claims V1–V3 then completed the workspace. Combined use is 27/28 with the reserve unused. Dispatch is disabled.
4. **Versions to confirm:** CLOSED by AD-32.
5. **Runtime:** resolved without global changes. Node 24.24.0 is supplied per project by pnpm (AD-29).
6. **AI-processing disclosure UX (AD-18).** F04 discloses external processing and training risk and requires consent per submission. The live Hacker News workflow exercised consent before capture. Auto Morph was added in P12 (AD-47). It is off by default, needs an informed opt-in and per-origin consent with an objective, and runs at most once per document within session and origin limits. It was not run live.
7. **Derived design tokens:** CLOSED by AD-33 (#616161 and the tested semantic colors approved).
8. **Theme persistence:** CLOSED by AD-34 (interim JSON with a repository migration boundary).
9. **Next agent guidance:** CLOSED by AD-35 (root AGENTS.md is authoritative).
10. **Dev-only audit advisories:** 26 dev-only advisories through electron-builder (tar/glob/minimatch/semver). Production `pnpm audit --prod` is clean. Monitor upstream.
11. **Packaged key entry:** CLOSED by P12-01 (AD-47). Settings › API connection saves, replaces and removes the user's key with safeStorage and fails safe when secure storage is unavailable. The packaged E2E verifies storage, restart and hand-off with a test key. A live packaged request with a real user key has not been made.
12. **Signing and notarization:** deferred (AD-23). Packaged builds are unsigned and local only.
13. **Default search engine:** CLOSED by AD-37 (Google default; existing and explicit choices retained).
14. **F03 Morph-switching criteria:** CLOSED by AD-38 (transferred to F04).
15. **Website permission prompts:** kept denied by AD-39; there is no prompt UI.
    - Granted: fullscreen, sanitized clipboard writes and pointer lock.
    - Denied: camera, microphone, geolocation, notifications, device access and display capture.
      A permission UI needs a design and security decision.
16. **Downloads:** blocked by AD-39. Each download is cancelled, with a tab notice.
17. **Pop-ups:** independent tabs by AD-39, without `window.opener`. Sign-in flows that rely on an opener/postMessage handshake will not complete.
18. **Private tabs:** deferred by AD-39. SYSTEM.md requires a separate ephemeral partition when implemented.
19. **Overlay backdrop:** CLOSED by AD-40 (memory only, released when no longer needed).
20. **E2E type checking:** CLOSED by AD-41 (`pnpm run typecheck:e2e`, part of `pnpm run typecheck`, with a `window.morph` declaration for tests).
21. **Packaged E2E profile:** CLOSED by AD-41 (every E2E launch uses a fresh temporary profile; the packaged test passes `--user-data-dir`).
22. **Screenshot capture:** without screen-recording permission, screenshots are composited from the shell and website webContents. The macOS window controls are therefore absent from them.
23. **Capture surface (AD-43 and AD-45).** F04 uses main-owned capture on the active eligible page after explicit consent. Raw inspector operations remain development-only.
24. **Capture coverage limits (closed for P7, AD-43).** Closed roots and cross-origin frames are inaccessible. Other observed limits remain documented below.
    - Closed shadow roots and cross-origin iframes cannot be read; frames are counted as unsupported. Open shadow roots present at capture or attached inside newly added DOM subtrees are observed (up to 256 roots); dynamically calling `attachShadow` on an already-existing host without a light-DOM mutation cannot be observed without altering page prototypes, which MORPH refuses to do.
    - Collapsed content (closed details, collapsed tables, tabs not shown) is treated as hidden and excluded.
    - Text drawn in the same colour as its background is not detected as hidden.
    - MathML formulas and canvas or SVG text are not captured as text.
    - Sign-out controls that render only after a menu opens are not seen, so such a signed-in page can look signed out. Sign-out detection can also be over-cautious on pages that link to a sign-out path.
    - Public pages served over plain http are refused.
    - A document restored from the back/forward cache, or served by a service worker, can lack observed network facts and is then refused as unverified.
    - Record detection is heuristic. Small rows of controls (for example star and fork buttons) can form a small dataset, glue text such as "by" or "|" can stay in record fields, and documentation entries with long signatures can be read as prose rather than records.
    - Listings marked up as definition lists (term and description pairs) are read as definition lists, not as datasets.
    - The page type is a heuristic over block counts and is marked as inferred. A GitHub repository page, for example, is typed `data` because its file listing and sidebar datasets outweigh the README.
    - Virtualized lists that expose only a viewport window and do not render offscreen records report honest partial coverage (`virtualized-partial`, and `retained-records` when memory bounds cap retention at 1,000 records per dataset).
25. **Execution (closed, AD-43).** Keep P6 graph construction and reconciliation within their budget. Run SQLite and indexing in a dedicated worker.
26. **Namespace (decision closed, AD-43).** Add session and immutable snapshot identity to the existing page, revision, logical and versioned references.
27. **Cancellation (closed, AD-43).** Bounded logical cancellation and stale rejection accepted. Already-running isolated scripts can finish after cancellation.
28. **Edited content (closed, AD-43).** P6 logical identity, version links and bounded historical evidence accepted.

29. **C29 closed, approved and verified on 2026-12-19.** Prior claims preserved in separate ignored ledgers. Concurrency, restart, refusal, network isolation and pre-dispatch accounting checks passed. The authorized Hacker News run used slots 4 and 5. Authorization was removed. No further dispatch is authorized.
30. **C30 closed, superseded by C31.** P9 claims 6–8 recorded a verified plan and two complete streams that failed local validation. Their exact rejected statements were never retained.
31. **P9 parser compatibility recovery verified on 2026-12-19.** The owner approved the official parser and schema path, a bounded synthetic replay and up to four new attempts under the extended 16-attempt cap. A valid OpenUI message marker triggered the local rejection in the controlled sample. Offline replay passed after decoding the message with lang-core. [Live verification](../engineering/P9_MORPH.md) then passed on the first generation with Flash and Hydrogen. Slots 9–11 were used. The optional repair and final reserve are unused. No additional dispatch or Phase 10 is authorized.
32. **P10 workspace verified on 2026-12-19 under AD-46.** A zero-Gateway probe confirmed that the Electron and Tauri process-model pages were eligible. The single authorized run used P10 claims 1–3: one analysis, its single repair and one generation. Both sources contributed, and all 13 records sent were cited. The live captures were recovered from the session record after Playwright cleared its output. After the run, the comparison renderer was changed to stop marking differently labelled topics as absent, verified offline only. Live collection expansion, workspace Load more, saved workspaces and per-source refresh remain open. No further dispatch is authorized.
33. **P12 verified on 2026-12-20 under AD-47, except the live workspace.** Credentials, Auto Morph, confirmation before fewer sources, comparison alignment, collection counts and the loading stages are verified offline. Wikipedia and Hacker News passed live. All 30 Hacker News stories rendered locally from one collection, 3 of them sent to the model. Local interactions and reuse added no claims.
    - The Electron and Tauri workspace used claims 6–7 on an analysis and its repair. The ledger then refused generation before dispatch, so the corrected comparison is verified offline only.
    - Flash's first plan failed semantic grounding in 2 of 3 runs. Its cause is unknown, because rejected output is not retained.
    - No further dispatch is authorized.
34. **P12-07 workspace verified on 2026-12-20 under AD-48.** A fresh analysis, one repair and one generation used V1–V3. All 13 records were cited across both sources, View source opened the approved address, and nothing claimed absence falsely. The comparison listed each source's points side by side with no aligned rows, because labels that differ never align. Using the plan's compare relationships for alignment is open for decision.
    - The retained first-plan rejection was a relationship intent, `compare`, listed under `interactions`. It is fixed and replays as valid offline. It has not been checked live.
    - No further dispatch is authorized.
35. **P13 verified on 2026-12-20 under AD-49, except the live run.** Comparison alignment from plan pairs, planning field separation, repair feedback, packaged benchmark accounting, the security audit, real-site compatibility (8 sites) and performance are verified offline or without Gateway requests. See the [report](../engineering/P13_REPORT.md).
    - The single live workspace run used P13 claims 1–2, so combined use is **29/31** and the protected reserve is unused. The first plan was valid JSON wrapped in a markdown fence. The repair related an id that no group cites. Generation was never dispatched.
    - One non-reserve attempt remains. That is too few for a workspace, so no further dispatch is authorized.
36. **Packaged credential exposure (fixed 2026-12-20).** electron-builder ignored the linked `@morph` packages' `files` lists. Local macOS packages therefore bundled `apps/api/.env.local`, the ledgers and sources inside `app.asar`. These packages were never committed or pushed. Exclusions and a packaged bundle check now prevent it. If an earlier build left this machine, the owner should rotate the key.
37. **Resolved under AD-50.** Accept one complete outer JSON fence before strict semantic, capability and grounding checks.
38. **Phase 14 visual findings recorded.** The [P13 report](../engineering/P13_REPORT.md#p13-08-phase-14-visual-audit) lists component-level problems with screenshots. They cover hierarchy, citations, separators, stacked controls, charts, the accordion, the data table, the comparison table, composition, the timeline, loading, failure and narrow widths. The AD-50 redesign and verification results are recorded in the [Phase 14 report](../engineering/P14_REPORT.md). P13 live comparison verification succeeded during the P14 packaged run. The arm64 ZIP remains unsigned and unnotarized.
39. **Phase 14D recorded on 2026-12-20 under AD-51.** See the [Phase 14D report](../engineering/P14D_REPORT.md). Open for owner decision:
    - Accept Neon as the production generation model. The evidence is one live sample per model.
    - Authorize a bounded retry of the Pluto generalization run. The P14D allowance is spent and the failure cause was not captured.
    - Whether pack budgets should keep measuring model-visible bytes (the change AD-51 implemented).
    - Media for workspaces (`morph:media` is single-tab only).
    - Whether to rasterize SVG-only and WebP-only sources. This needs an approved decoder; they currently fall back honestly.
    - Amendment (premium loading and experience quality): implemented and verified by deterministic replay only. A bounded live allowance is needed for the architect's acceptance of real generated quality. See report section 11.
40. **Phase 14E recorded on 2026-12-20 under AD-52.** See the [Phase 14E report](../engineering/P14E_REPORT.md). Open for owner decision:
    - Architect visual acceptance of the redesigned shell (after captures are native windows; before captures are composited).
    - Whether the Refine row and the spaces row should move off the bottom edge (an HIG trade-off kept for the owner's reference layout).
    - Tinting Settings and the palette with the active space (they render outside the shell root today).
    - A bounded live allowance to confirm Morph's no-form start and generated quality on real pages.
41. **Phase 14F recorded on 2026-12-20 under AD-53.** See the [Phase 14F report](../engineering/P14F_REPORT.md). The owner adopted Neon as the fixed generation model for P14F (item 39, first point), but its adoption as the production default is still open. Open for owner decision:
    - Claims to rerun GitHub with the coverage fix, and to retry Reddit or a replacement discussion site. Structure and text rejections are now named.
    - Whether sampled collections must be framed explicitly as samples (design-policy rule). The Hacker News comparison read as if it covered the whole page.
    - Whether product category pages should be typed `listing`. IKEA was `mixed` and got the default "Understand" objective.
    - Whether the browser's dark appearance should reach web content. No original page rendered dark in the captures.
    - The Wikipedia "planethood" paraphrase error: whether fidelity review should gain a deterministic check for negation and contrast terms.
    - **Update (AD-54, AD-55):** Neon is now the default generation model; Hydrogen stays an explicit choice. Sampled collections are scoped, and page-wide figures are computed locally. Product category pages are classified as listings by structure. Websites are never restyled, and dark website captures exist only when the website renders dark. The negation rule addresses the planethood error. Remaining: live verification of Pluto and Hacker News (both runs were rejected by validation) and a Reddit rerun.
42. **Threaded discussions need item-level list evidence (AD-54).** A Tildes thread's 70 comments are captured as one list block of about 42,000 characters, a single evidence unit that context assembly cannot pack, so Morph sees only the opening post. Splitting long lists into item-level evidence changes the reference model (contracts, persistence and exact resolution) and needs an owner decision. Discourse (password field), Lobsters (`noai`) and Lemmy (Cloudflare check) were ineligible by policy.
