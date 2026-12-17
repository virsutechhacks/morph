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

## C. Outstanding (tracked; items 7–9 need architect decisions)

1. **Credential setup (user action):** `THESYS_API_KEY` is not configured. Account free-model availability is unknown.
2. **Compatibility experiments:** DONE. All 14 passed (COMPATIBILITY.md 2b); versions locked (AD-31).
3. **Gateway benchmark:** 12 calls total (AD-17). Needs the key and explicit authorization. Not run.
4. **Versions to confirm:** lucide-react 1.94.0, @biomejs/biome 2.6.11, @fontsource-variable/inter 5.3.2 and geist 1.10.0 were locked in the foundation. The packages are approved (AD-07/27/28); the exact versions need architect concurrence.
5. **Runtime:** resolved without global changes. Node 24.24.0 is supplied per project by pnpm (AD-29).
6. **AI-processing disclosure UX (AD-18):** specified in DESIGN.md section 8; implementation belongs to the S03/S05 tasks.
7. **Derived design tokens (decision):** the approved light `text-secondary` #737373 fails AA on chrome surfaces (3.94:1 on the sidebar).
   - Derived `text-secondary-chrome` #616161 and darker light `success` #127035 and `warning` #9E4907 were added. Approve or replace.
   - `tokens.test.ts` enforces contrast.
8. **Theme persistence (decision):** stored as validated JSON in userData until the persistence task adds the SQLite `preferences` repository. Approve as interim or prioritize persistence.
9. **Next agent guidance (decision):** `next dev` regenerates `apps/browser-ui/AGENTS.md`. It is committed and subordinate to the root AGENTS.md, and upgrade reminders are disabled. Confirm this is acceptable.
10. **Dev-only audit advisories:** 26 dev-only advisories through electron-builder (tar/glob/minimatch/semver). Production `pnpm audit --prod` is clean. Monitor upstream.
11. **Packaged key entry:** Settings (S05) must provide the safeStorage write path. The foundation only reads, and fails safe.
12. **Signing and notarization:** deferred (AD-23). Packaged builds are unsigned and local only.
