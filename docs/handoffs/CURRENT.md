# Current handoff: browser experience batch complete (F01–F03, F06 partial)

- **Phase / task:** F01 (design system and shell), F02 (tabs, sidebar, command UI) and F03 (navigation and native canvas) were executed 2026-12-18 under the owner's browser experience implementation batch. The browser-scope parts of F06 were also done. Awaiting architect acceptance. No further task is authorized.
- **Git:** branch `main`. There are 29 local commits after `824ba3c` (Conventional Commits, no AI attribution). They are **not pushed**, because the batch forbids remote pushes without explicit owner authorization. History has not been rewritten.
  - Known wart: `d43eaed` deleted `theme-store.ts` one commit before `main.ts` stopped importing it, so that single commit does not build on its own. It was left as is because amending is not authorized.
- **Decisions recorded:** AD-32 to AD-36 (approved versions, accessible tokens, interim JSON persistence, root AGENTS.md authoritative, no new dependencies / no Gateway credentials). OPEN_ITEMS C4, C7, C8 and C9 are closed.

## Completed work

- **Browser core.** `packages/browser-core` holds the pure model for spaces, tabs, favorites, recents, the closed-tab stack, navigation-input resolution and lifecycle guards. `apps/desktop` `BrowserController` provides:
  - WebContentsView per tab in the separate `persist:morph-browsing` session;
  - only the active view attached;
  - navigation lifecycle, title, favicon (including ICO), history, failures and crashes;
  - safe-scheme blocking, popups as tabs (rate-limited), denied permissions and blocked downloads;
  - native app and context menus, plus a confirm sheet for deleting a space.
- **Shell UI.** `apps/browser-ui` provides:
  - sidebar with spaces, favorites, pinned and ordinary tabs, drag and keyboard reorder, rename, and a resizable, collapsible layout that auto-hides when narrow;
  - toolbar with history controls, reload/stop and the address field. HTTP shows "Not secure"; HTTPS makes no security claim;
  - canvas with new-tab, failure, certificate-error, crash and restoring states, and a still-frame backdrop under overlays;
  - command palette, with future Morph features listed as unavailable;
  - settings (General, Appearance, Search, Sidebar, Privacy, Shortcuts, About).
- **Persistence (AD-34).** `preferences.json` v2 (migrates from v1) and `browser-session.json` v1 hold metadata only. Restore is lazy: only the active tab loads. Startup can restore all tabs or pinned tabs only.
- **Tests.**
  - Deterministic loopback fixtures (`tests/fixtures/server.ts`).
  - Browser and shell E2E suites.
  - Opt-in public-site smoke (`pnpm test:smoke`) and screenshot capture (`MORPH_CAPTURE_SCREENSHOTS=1`).
  - Unit tests for the model, navigation input, persistence and the ICO decoder.
- **Screenshots:** `docs/design/screenshots/{light,dark}-{browsing,palette,settings,new-tab,certificate-error,sidebar-hidden}.png`.

## Not implemented, and not to be claimed

- Morph View, Workspace, capture, page graph, context engine, AI orchestration, OpenUI.
- Private tabs, downloads, permission prompts, find-in-page, printing.
- Key entry (S05), SQLite persistence, signing.

## Verification

Exact commands, all passing on macOS arm64 on 2026-12-18.

| Command                | Result                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| `pnpm run package:dir` | Runs `pnpm run build` and packages. Exit 0. 15 CSP script hashes. Unsigned arm64 `MORPH.app`, 270 MB. |
| `pnpm run typecheck`   | Pass                                                                                                  |
| `pnpm run lint`        | Biome: 143 files, 0 errors                                                                            |
| `pnpm test`            | Vitest: 9 files, 106 tests passed                                                                     |
| `pnpm run test:e2e`    | Playwright Electron: 32 passed (browser 13, shell 11, desktop 7, packaged 1); 7 opt-in skipped        |
| `pnpm run test:smoke`  | 4 passed (example.com, Wikipedia, DuckDuckGo search, expired.badssl.com certificate failure)          |
| `pnpm audit --prod`    | No known vulnerabilities                                                                              |

## Open items and next action

- **Known issues and open decisions:** OPEN_ITEMS C10–C22. Most important:
  - C13: default search engine;
  - C14: the F03 Morph-switch criteria move to F04;
  - C15–C18: permission prompts, downloads, popups without an opener, private tabs;
  - C19: still-frame backdrop held in memory.
- **User actions:** decide whether to push the local commits. `THESYS_API_KEY` remains optional until AI tasks.
- **Next authorized action:** none. Recommended next batch: extraction (capture engine and Semantic Page Graph) once the architect accepts F01–F03 and decides C14.

## Future handoff template

Include:

- phase and task ID, status and scope;
- actual branch/diff, completed work and changed paths;
- completed acceptance criteria;
- verification commands and results;
- known issues and unresolved blockers or decisions;
- the next authorized action.

Update this file truthfully before an agent switch. Never include API secrets or private source content.
