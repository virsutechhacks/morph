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

## C. Outstanding (tracked, not decisions)

1. **Credential setup (user action):** `THESYS_API_KEY` is not configured. Save it in `apps/api/.env.local`. Account free-model availability is unknown.
2. **Compatibility experiments:** the 10 F00 experiments in COMPATIBILITY.md section 2a. None run. Every compatibility claim is unverified until they pass.
3. **Gateway benchmark:** 12 calls total (AD-17). Needs the key and explicit authorization.
4. **Exact versions still to propose at F00:** lucide-react, plus any lint/dev-runner tooling.
5. **Runtime:** Node 24.24.0 is not installed (26.13.1 present). Installing it needs user authorization.
6. **AI-processing disclosure and user-control UX (AD-18):** specify within the Phase 1 UI/UX design.
