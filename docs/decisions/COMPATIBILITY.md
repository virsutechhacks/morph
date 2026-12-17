# P0-03 — Dependency compatibility and Gateway model proposal

Status: **F00 experiments passed 2026-12-18 (section 2b); versions locked per AD-01.** Previously: architect-reviewed (AD-01). The versions below are accepted as **candidates**. They are locked only after the F00 experiments in section 2a pass. Approved decisions are in LOCK.md (AD-01 to AD-25); this file holds candidates and evidence. Research date 2026-12-18. Nothing was installed or tested. Evidence types:
- **D:** documented by an official source.
- **M:** read from npm or GitHub package metadata.
- **E:** experimentally verified. **No item is E yet.**

## 1. Runtime and toolchain

| Item | Candidate | Evidence and justification | Concerns |
|---|---|---|---|
| Electron | **45.8.1** (Chromium 156.0.8078.157, embedded Node 24.24.0, ABI 150) | M: releases.electronjs.org. This is the latest stable major. Electron supports the latest 3 majors (45/44/43). Ships darwin-arm64 builds. | Major releases arrive about every 8 weeks, so upgrades need change control. |
| Node.js (tooling, API) — preferred (AD-02) | **24.24.0 LTS "Krypton"**, pinned via `.nvmrc` and `engines` | D: nodejs/Release schedule: maintenance LTS until 2028-04-30. This is the same Node line embedded in Electron 45, so one Node API/typings baseline covers main, API and tooling. | Not installed. Installation needs user authorization (AD-02: no global runtime changes by agents). |
| Node alternative (not preferred) | 26.15.1 LTS "Lithium" (installed: 26.13.1) | D: Active LTS until 2027-10-20, EOL 2029-04-30. Every candidate package's `engines` allows it (vitest `>=26`, node-gyp `>=26`, openai `>=22`). | Diverges from Electron's Node 24, so code could use Node 26 APIs that are unavailable in the main process. Acceptable if typings stay pinned to 24. |
| pnpm | **12.29.0** via `packageManager` field + Corepack | M: latest. Installed: 12.23.0 (Homebrew). The `packageManager` field pins it for every agent and CI. | The Homebrew pnpm and Corepack can conflict. Decide whether to use Corepack. |
| TypeScript | **6.0.3** | M: TS 7.0.2 `exports` exposes only `./unstable/*` API entry points (native compiler). Next's own repo builds with `@typescript/typescript6@6.0.2`. 6.x keeps the stable JS API that Next type-checking and linters use. | Re-evaluate TS 7 when Next documents support. |
| @types/node | **24.19.5** | M: latest 24.x, matching the Node 24 baseline. | — |
| Native build tooling | Xcode CLT 16.4 (installed), node-gyp **13.2.0** only if a source build is needed | D: node-gyp requires ≥10 for Python ≥3.12. M: gyp-next classifiers list up to Python 3.14. | Python 3.15.2 is newer than gyp-next's declared classifiers: **unverified**. It isn't needed while better-sqlite3's prebuilt binary is used (below). Fallback: Python 3.14 via `npm_config_python`. Full Xcode is not needed for builds. Signing/notarization is a later packaging decision. |

## 2. Application packages

| Package | Candidate | Evidence | Concerns |
|---|---|---|---|
| next | **16.5.3** | M: engines `>=20.9.0`; peer react `^19.0.0`. D (SYSTEM.md): static export, `output: 'export'`. | Static-export behavior with Electron's custom protocol is E-pending (F00 acceptance). |
| react / react-dom | **19.3.1 / 19.3.1** | M: within the peer ranges of Next, Radix, OpenUI and Zustand. | — |
| @types/react / @types/react-dom | 19.3.4 / 19.3.0 | M | — |
| tailwindcss + @tailwindcss/postcss | **4.3.5 / 4.3.5** | M | Tailwind 4 uses CSS-first config. shadcn 4 targets it. |
| radix-ui (unified package) | **1.9.0** | M: peer react `^19.0` | — |
| shadcn (CLI, development-only code generator) | **4.24.1** | M: engines `>=20.18.1` | Generated component source is owned by packages/design-system. The CLI isn't a runtime dependency. |
| class-variance-authority / tailwind-merge / clsx | **0.7.1 / 3.7.3 / 2.1.1** | M: standard shadcn utilities | cva hasn't changed since 2024-11, but it is stable. |
| zustand | **5.1.0** | M: peer react `>=18` | Conflicts with `@openuidev/react-ui` (peer zustand `^4.5.5`), so don't adopt react-ui (below). |
| zod | **4.6.7** | M: satisfies OpenUI `^3.25 \|\| ^4`. The skill says to use the `zod/v4` API. | — |
| fastify | **5.12.10** | M | SSE relay: write Gateway stream chunks to `reply.raw` with an abort signal tied to the client disconnecting. Documented pattern = generic web `Response` stream (gateway.md); the Fastify adaptation is E-pending. |
| @openuidev/react-lang | **1.3.1** | M: peers react `*`, zod `^3.25\|\|^4`; depends on lang-core `^1.3.1`. D: `<Renderer>` is a client component (`"use client"`). | Next static export: client-only rendering of streamed text, no server dependency documented. E-pending. |
| @openuidev/lang-core | **1.3.1** (must equal the version react-lang depends on) | D (skill existing-app.md): a mismatched lang-core yields prompts the renderer can't parse. Server can build the library spec with `createLibrary(... component: null)` and `generateSystemPrompt({ cloud: true })`. | Pin both to one version. |
| @openuidev/cli | **0.6.6** (development only, for `generate --spec`) | M: latest. The skill was checked against 0.6.4. | Use only `generate`. Never `create`, `deploy`, `setup-agent` or `generate-api-key` without explicit approval. |
| @openuidev/react-ui / react-headless | **Not adopted (AD-05)** (0.20.6) | M: peer zustand `^4.5.5`. Provides a prebuilt chat UI and library. | Conflicts with Zustand 5 and the original design system. MORPH registers its own library in packages/openui-library. |
| openai (JS client, Gateway transport only) | **7.77.0** | D: Gateway is OpenAI-compatible; docs use `new OpenAI({ baseURL: "https://api.thesys.dev/v1" })`. M: engines `>=22`. | Approved solely as Gateway transport (AD-06). Used only with `THESYS_API_KEY`. |
| better-sqlite3 | **13.2.0** | M: package ships N-API (`node-addon-api`) prebuilt binaries for darwin-arm64/x64, linux and win32, with no install script. N-API is ABI-stable across Node and Electron, so no per-Electron rebuild is expected. `deps/defines.gypi` sets `SQLITE_ENABLE_FTS5`. | Loading in Electron 45 main/utility process and FTS5 availability are E-pending. electron-builder must unpack `.node` from asar (`asarUnpack`). |
| vitest | **5.1.2** | M: engines `^22.12\|\|^24\|\|>=26`. | **Peer dependency `vite` ^6–8 (8.4.4).** Vite becomes a test-only transitive dependency, not a frontend build system. Permitted as test-runner-only dependency (AD-03). |
| @playwright/test | **1.66.0** | M; D: Playwright's Electron automation (`_electron`) is labelled experimental. | Electron E2E relies on an experimental API. |
| electron-builder | **26.18.0** | M | macOS signing and notarization need an Apple Developer identity. Not set up. |

| lucide-react | Approved as icon library (AD-07); exact version proposed at F00 (registry latest on 2026-12-18: 1.94.0) | M | Verify the React 19.3 peer range at F00. |

Not approved; propose at F00 if needed: eslint (10.17.0), tsx, @fastify/cors. Vite: test-runner only (AD-03).

## 2b. F00 experiment results (2026-12-18, macOS 15.8.3 arm64, Apple M3)
Isolated workspace outside the repo (scratchpad), using the exact candidate versions. Synthetic fixtures only; **no Gateway calls**. Install guard: pnpm `allowBuilds` allowed only `electron`. Denied: `@openuidev/lang-core` (telemetry postinstall), `esbuild` (optional binary check) and `electron-winstaller` (Windows-only).

| # | Experiment | Command / evidence | Result |
|---|---|---|---|
| 1 | Node + pnpm | `devEngines.runtime` node 24.24.0 `onFail: download`; `packageManager: pnpm@12.29.0` → `pnpm exec node -v` = v24.24.0, pnpm 12.29.0 auto-downloaded | **PASS** (E) |
| 2 | Electron install + arm64 launch | `pnpm exec electron .` → electron 45.8.1, chrome 156.0.8078.157, node 24.24.0, ABI 150, arch arm64 | **PASS** (E) |
| 3 | Next static export | `next build` (output: export) → `out/index.html`, TS 6.0.3 type-check passed | **PASS** (E) |
| 4 | Export via secure protocol | privileged `standard+secure` scheme, `protocol.handle` + `net.fetch`, path-normalized allowlist; `../` traversal rejected; sandboxed, context-isolated window loaded `morph-app://ui/` | **PASS** (E) |
| 5 | React 19.3.1 + OpenUI renderer | `<Renderer>` in a client component rendered the deterministic program: "Synthetic fixture / Alpha: 1 / Beta: 2" | **PASS** (E) |
| 6 | Matching react-lang / lang-core | `pnpm why @openuidev/lang-core` → one version, 1.3.1 (react-lang also pulls `@openuidev/devtools` 0.3.2) | **PASS** (E) |
| 7 | OpenUI spec generation | `openui generate lib/openui.tsx --spec --out …` → spec with root/components/schema/id. The CLI collects analytics unless `--no-telemetry`. | **PASS** (E) |
| 8 | Server-side prompt + parse | Vitest: `generateSystemPrompt({cloud:true, library: spec})` non-empty; `createParser(spec.schema)` parsed the synthetic program | **PASS** (E) |
| 9 | Fastify streaming + cancellation | Vitest: bound `127.0.0.1:0` (dynamic port), 401 without token, `timingSafeEqual` Bearer token, SSE chunks streamed, client abort → server `close` seen and writes stopped | **PASS** (E) |
| 10 | better-sqlite3 in Electron + FTS5 | Electron main: SQLite 3.54.1, `CREATE VIRTUAL TABLE … fts5`, MATCH returned the row. N-API prebuild, no rebuild needed. | **PASS** (E) |
| 11 | Vitest execution (Vite peer) | `vitest run` → 2 files, 3 tests passed. Vite 8.4.4 present only as the test peer. | **PASS** (E) |
| 12 | Playwright Electron | `playwright test` with `_electron.launch` → window text asserted, 1 passed | **PASS** (E) |
| 13 | safeStorage | `safeStorage.isEncryptionAvailable()` = true (no encryption performed, to avoid a Keychain prompt) | **PASS** (availability only) |
| 14 | Packaging native deps | `CSC_IDENTITY_AUTO_DISCOVERY=false electron-builder --mac dir --arm64` (identity null); the packaged binary repeated #2/#4/#5/#10, and `better-sqlite3` `.node` ran from `app.asar.unpacked` | **PASS** (E), unsigned |

Findings to carry into the foundation:
- **App size.** Desktop packaging must declare only main-process runtime dependencies. The probe bundled next/swc (650 MB). Exclude non-darwin prebuilds.
- **Dev-only audit findings.** `pnpm audit --prod` reported no known vulnerabilities. The full audit has 26 dev-only advisories (21 high, mostly `tar`, plus glob/minimatch/semver), all through `electron-builder`/`@electron/rebuild` build tooling. They aren't shipped at runtime. Monitor them for upstream fixes.
- **Use pnpm, not npm.** With `devEngines.runtime` set, plain `npm` commands inside the repo fail (`EBADDEVENGINES`).
- **Electron download.** `pnpm rebuild electron` didn't fetch the binary after a guarded install. A first install with `allowBuilds` already present, or running the package's `install.js` directly, does.

**Versions locked (AD-01 criteria met):** all section 1–2 candidates exercised above. lucide-react 1.94.0, @biomejs/biome 2.6.11, @fontsource-variable/inter 5.3.2 and geist 1.10.0 were verified in the foundation build, not in this probe.

## 2a. Experiments required before locking (F00): status in 2b
1. Next 16.5.3 static export served through Electron 45's restricted secure app protocol, with no Next runtime server (packaged smoke).
2. `@openuidev/react-lang` `<Renderer>` streaming in a static-export client component, at the same lang-core version as the API.
3. better-sqlite3 13.2.0 prebuilt binary loading in Electron 45 (main or utility process) and from an asar-unpacked package; FTS5 table create and query (AD-21).
4. Fastify 5 relaying a Gateway SSE stream with client-abort propagation on a loopback port with per-session token auth (AD-08). Uses fixtures only, no Gateway call, until the benchmark is authorized.
5. Electron `safeStorage` availability and fail-safe path on macOS arm64 (AD-09).
6. Playwright 1.66 `_electron` launch and drive of the packaged/dev app (AD-22).
7. Vitest 5 + Vite peer as a test-only dependency, with no Vite in app builds (AD-03).
8. TypeScript 6.0.3 with Next 16.5 type-check and the chosen lint setup.
9. Node 24.24.0 toolchain end to end. Python 3.14 only if a native source build is actually required and installation is authorized.
10. Gateway capability benchmark (section 3), after the key is configured and the run is authorized.

## 3. OpenUI Gateway model candidates (account availability unverified)

Facts (D, openui.com pricing/models pages, 2026-12-18):
- Free models (`-free` / `:free`) are limited to about 100 calls/day and 3,000/month. Their request data may be used for training, and they show ZDR "No".
- The free plan allows 3,000 API calls/month in total.
- Per-model structured-output, tool-calling and latency data are **not published**.
- Gateway correction applies only to OpenUI Lang.
- Hackathon credits aren't mentioned in the docs, so the account balance is unknown.

Approved initial candidates (AD-14/15), **unverified** until account availability and capability testing:

| Service | Model | Env variable (AD-12) |
|---|---|---|
| Semantic intelligence (page analysis, intent planning and relevant multi-tab reasoning, combined into one request where appropriate, AD-13) | `google/gemini-3.6-flash-free` | `MORPH_ANALYSIS_MODEL` |
| Generative UI (OpenUI Lang) | `google/gemini-4-hydrogen-free` | `MORPH_GENERATION_MODEL` |

Researched alternates (not approved, for reference only): `google/gemini-3.1-pro-free`, `z-ai/glm-5.3:free`, `nvidia/nemotron-3.5-super-vl:free`. Free models only: no paid fallback or BYOK (AD-15).

Constraints:
- About 100 free calls/day. A Morph uses at least 2 calls.
- Free-model data may be used for training, so only eligible public-page content is sent (AD-18).
- Hosted web and image search are disabled (AD-19).
- Plans are Zod-validated, with at most one repair attempt (AD-16).

### Benchmark plan (AD-17; not run, needs key + authorization)
- **Budget:** **12 calls total, including retries and repairs.** Stop immediately on quota exhaustion or `promotion_blocked`.
- **Allocation:** 3 public-page fixture context packs (article, data table, 2-tab comparison) × 2 services × 2 approved models = 12 calls. No repeats. A failed call is recorded, not retried, unless budget remains.
- **Metrics:**
  - Zod-valid plan rate and repair need.
  - Invented evidence-ID rate.
  - OpenUI Lang parse validity and Gateway correction.
  - Time to first chunk and total latency.
  - Tokens.
  - Error `type`.
- **Output:** results go in docs/engineering with the date and account plan. The orchestrator confirms or replaces the AD-14 candidates.

## 4. References
Electron releases https://releases.electronjs.org · Node schedule https://github.com/nodejs/Release · node-gyp https://github.com/nodejs/node-gyp · Next static export https://nextjs.org/docs/app/guides/static-exports · OpenUI Gateway https://www.openui.com/docs/gateway · models https://www.openui.com/cloud/gateway/models · pricing https://www.openui.com/docs/gateway/pricing-credits · reliability https://www.openui.com/docs/gateway/reliability · react-lang https://www.openui.com/docs/api-reference/react-lang · better-sqlite3 https://github.com/WiseLibs/better-sqlite3 · Playwright Electron https://playwright.dev/docs/api/class-electron · npm registry metadata (`npm view`, 2026-12-18).
