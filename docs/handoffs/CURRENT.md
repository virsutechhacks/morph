# Current handoff: design system and F00 foundation complete

- **Phase / task:** P1-D (design specification) and F00 (compatibility experiments + repository foundation), executed 2026-12-18 under the owner's design-system and foundation batch. Awaiting architect acceptance. No further task is authorized.
- **Git:** branch `main`, remote `origin` = github.com/wizardsWeb/morph (private), with small Conventional Commits pushed (owner instruction: no AI co-author trailers). The working tree is clean after the final push.
- **Completed work:**
  - Decisions AD-26 to AD-31 recorded:
    - credentials never bundled;
    - Biome;
    - local fonts;
    - project-scoped Node 24;
    - visual specification;
    - versions locked.
  - DESIGN.md rewritten: tokens, type, geometry, motion, native-view layering, screens S01–S05, AI disclosure.
  - F00 experiments: all 14 passed (COMPATIBILITY.md 2b).
  - Monorepo:
    - `apps/desktop`: hardened Electron main, `morph-app://` protocol with hash CSP, sandboxed typed preload, validated IPC, theme store, safeStorage credential read, API supervisor.
    - `apps/browser-ui`: Next static export, Tailwind 4 + tokens, local fonts, theme sync, honest foundation status page, development-only `/dev/design-system/` verification surface.
    - `apps/api`: Fastify in an Electron utility process, loopback only, dynamic port, per-session token, env validation, `/v1/health`.
    - `packages/contracts`: IPC/env/API/error contracts.
    - `packages/design-system`: tokens, contrast tests, generated theme CSS, Button, IconButton, TextField, Tooltip, Icon.
    - Nine further package boundaries, which are documented as empty.
- **Not implemented, and not to be claimed:**
  - browser shell, tabs, WebContentsView browsing;
  - capture, page graph, persistence (SQLite);
  - AI orchestration, any Gateway call;
  - OpenUI library/runtime, actions, workspace, settings UI.
- **Verification (exact commands, all passing on macOS 15.8.3 arm64):**

| Command                                                        | Result                                                                |
| -------------------------------------------------------------- | --------------------------------------------------------------------- |
| `pnpm run build`                                               | exit 0. Static export at `apps/browser-ui/out`, 16 CSP script hashes. |
| `pnpm run typecheck`                                           | Pass                                                                  |
| `pnpm run lint`                                                | Biome: 0 errors                                                       |
| `pnpm test`                                                    | Vitest: 5 files, 46 tests passed                                      |
| `pnpm run test:e2e`                                            | Playwright Electron: 8 passed (desktop and packaged suites)           |
| `pnpm --filter @morph/desktop run package:dir`                 | Unsigned arm64 `MORPH.app`, 270 MB                                    |
| Dev-mode launch check (Next dev + Electron, ad hoc Playwright) | Pass                                                                  |
| `pnpm audit --prod`                                            | Clean                                                                 |

The desktop E2E suite covers:

- protocol load;
- no Node globals and a frozen narrow bridge;
- sandbox, context isolation and nodeIntegration=false;
- strict CSP, with traversal and dotfiles returning 404;
- real bridge/API state;
- IPC payload rejection;
- theme switching.

The packaged smoke test checks that the app runs with no Next server and that the managed API is ready.

- **Known issues:** OPEN_ITEMS C10–C12 (dev-only audit advisories, packaged key entry pending S05, unsigned builds). `pnpm run setup:electron` is needed after a fresh install. The OpenUI CLI must run with `--no-telemetry`.
- **Unresolved decisions:** OPEN_ITEMS C4 (exact versions of lucide/Biome/fonts), C7 (derived accessible tokens), C8 (interim theme JSON store), C9 (Next-generated `apps/browser-ui/AGENTS.md`).
- **User actions:** create `THESYS_API_KEY` and save it in `apps/api/.env.local` (optional until AI tasks).
- **Next authorized action:** none. Recommended next batch: F01 (design system and shell layout), after the architect accepts F00/P1-D and decides C7.

## Future handoff template

Phase and task ID, status, scope, actual branch/diff, completed work, changed paths, completed acceptance criteria, verification commands/results, known issues, unresolved blockers/decisions, next authorized action. Update this file truthfully before an agent switch. No API secrets or private source content.
