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

1. **Credential setup** was verified in P8. The development API detected the local credential in Git-ignored `apps/api/.env.local`.
2. **Compatibility experiments:** DONE. All 14 passed (COMPATIBILITY.md 2b); versions locked (AD-31).
3. **Gateway benchmark** passed for [P8](../engineering/P8_GATEWAY.md). [P9](../engineering/P9_MORPH.md) reached validated Flash analysis, then Hydrogen ended without a successful finish. Combined usage is 8/12 with the three-request reserve intact. See C29 and C30.
4. **Versions to confirm:** CLOSED by AD-32.
5. **Runtime:** resolved without global changes. Node 24.24.0 is supplied per project by pnpm (AD-29).
6. **AI-processing disclosure UX (AD-18).** F04 discloses external processing and training risk and requires consent per submission. The live Hacker News workflow exercised consent before capture. Auto Morph remains disabled.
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
30. **P9 and F04 live acceptance blocked.** In the [C29 run](../engineering/P9_MORPH.md) Hydrogen returned an unsuccessful finish before any validated preview. The adapter does not distinguish the underlying finish reason in its public error. The session-only plan expired on close. One remaining slot cannot fund a fresh analysis and generation.
    - **Recommendation pending owner approval.** Keep the reserve and stop in place. Before another live test, authorize recording an allowlisted finish category and available aggregate usage on failure, with deterministic failure tests. This would affect the orchestrator, event contracts, desktop relay and live harness. No raw response, credential or page logging and no database migration.
    - **Alternative.** Keep the current diagnostics and leave live acceptance outstanding. A new two-stage run requires a separately approved allocation that preserves the three protected requests. Do not reuse a stale plan or infer the failure cause from elapsed time.
