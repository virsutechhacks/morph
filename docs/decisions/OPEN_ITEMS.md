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
| —   | Lucide icons, model candidates, benchmark budget, Monid | AD-07, AD-13/14, AD-17 (12 calls), AD-25                                           |

## C. Outstanding (tracked)

1. **Credential setup (user action):** `THESYS_API_KEY` is not configured. Account free-model availability is unknown.
2. **Compatibility experiments:** DONE. All 14 passed (COMPATIBILITY.md 2b); versions locked (AD-31).
3. **Gateway benchmark:** 12 calls total (AD-17). Needs the key and explicit authorization. Not run.
4. **Versions to confirm:** CLOSED by AD-32.
5. **Runtime:** resolved without global changes. Node 24.24.0 is supplied per project by pnpm (AD-29).
6. **AI-processing disclosure UX (AD-18):** specified in DESIGN.md section 8; implementation belongs to the S03/S05 tasks.
7. **Derived design tokens:** CLOSED by AD-33 (#616161 and the tested semantic colors approved).
8. **Theme persistence:** CLOSED by AD-34 (interim JSON with a repository migration boundary).
9. **Next agent guidance:** CLOSED by AD-35 (root AGENTS.md is authoritative).
10. **Dev-only audit advisories:** 26 dev-only advisories through electron-builder (tar/glob/minimatch/semver). Production `pnpm audit --prod` is clean. Monitor upstream.
11. **Packaged key entry:** Settings (S05) must provide the safeStorage write path. The foundation only reads, and fails safe.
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
23. **Capture surface:** the `capture:page`, `capture:cancel`, `capture:observe`, `capture:load-more` IPC requests, `capture:updated` push events and the Page Graph Inspector are development-only (all return `capture.unavailable` in packaged builds). Exposing capture or incremental loading in packaged builds needs the F04 Morph View decision, including the user's explicit capture control and its disclosure (AD-18).
24. **Capture coverage limits (Phase 5–6, by design or not yet handled):**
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
25. **Graph building location:** graphs and incremental reconciliation run in Electron main within the 500 ms budget (SYSTEM.md "Page capture implementation notes" and "Dynamic synchronization, reconciliation and incremental loading notes"). Move to a worker if later processing makes it heavier.
26. **Evidence id scope:** logical ids (`lg_`) and versioned evidence ids (`ev_`) derive from the page identity (page instance and canonical URL) and logical lineage. A reload is a new page instance and so has new ids. Page instance ids are unique across tabs but restart with the app, so ids are unique within one app session only. Phase 6 prepared `SourceReference` with durable-ready fields (`captureId`, `evidenceId`, `logicalId`, `evidenceVersion`, `contentHash`, `blockLogicalId`, `navigationEpoch`, `canonicalUrl`, `presence`); Phase 7 persistence (not authorized yet) must add a durable session or snapshot namespace.
27. **Capture cancellation:** a cancelled, superseded or abandoned capture or `loadMore` operation ends logically at once in main, but an isolated-world script already executing in the page (`extractPage` or `performScrollStep`) is not physically interrupted mid-turn. Both self-bound (300 ms extractor cap; bounded settle timeout) and have late results discarded; `LoadMoreOutcome.cancellationNote` surfaces this distinction explicitly. A page that blocks its own main thread delays only itself.
28. **Edited content identity (addressed in Phase 6; awaiting architect acceptance):** Phase 6 resolves this limitation by separating stable `logicalId` (`lg_...`) from versioned evidence `id` (`ev_...`), incrementing `evidenceVersion`, linking `previousEvidenceId`, and preserving superseded versions in bounded `graph.historicalEvidence` without silently overwriting prior evidence. Remains tracked here until architect acceptance of Phase 6.
