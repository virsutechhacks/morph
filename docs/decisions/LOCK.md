# Architecture lock — revision 1.0

## Owner-approved decisions

| ID | Decision |
|---|---|
| ADR-001 | Electron + Chromium desktop browser, not a Chromium fork or extension. |
| ADR-002 | Opt-in Auto Morph on eligible pages plus manual control and Original View. |
| ADR-003 | Public webpage transformation first; extensible authenticated architecture. |
| ADR-004 | Real navigation, filtering, source inspection, incremental loading; governed future write-back. |
| ADR-005 | Multi-tab synthesis includes explicitly selected tabs only. |
| ADR-006 | Next.js + React + TypeScript frontend; replace Vite. |
| ADR-007 | Premium sidebar-first browser UX, Arc-inspired organization, original MORPH identity. |
| ADR-008 | OpenUI Gateway (`https://api.thesys.dev/v1`) is the initial and only inference provider for both semantic intelligence and generative UI, kept as two separate logical services. Sole credential `THESYS_API_KEY`, backend-only in apps/api. No direct OpenAI/Gemini/Anthropic keys; BYOK not enabled. Monid is an optional future integration, not a core dependency. Authorized by owner in Phase 0 master instruction (2026-12-18); supersedes direct OpenAI Responses API inference. |

## Architect-specified baseline (changes require approval)
- pnpm monorepo. apps/desktop owns Electron main/preloads; apps/browser-ui owns Next App Router; apps/api owns stateless Fastify orchestration, run as a managed local loopback backend (AD-08).
- Next static export in packaged Electron, Next dev server on controlled loopback in development. Serve packaged assets through restricted secure app protocol. No Next server actions, server-dependent dynamic routes, dynamic API routes, default server image optimization, middleware-dependent runtime or Vite as an application build system (Vite only as a test-runner dependency, AD-03). No Next runtime server in installed build.
- Separate per-tab WebContentsView; Next frontend renders trusted browser chrome and Morph/Workspace UI. Main owns native view bounds/lifecycle. CSS z-index does not overlay native browser views.
- Tailwind, Radix/shadcn primitives, Zustand for derived presentation state, Zod, SQLite + FTS5, OpenUI Gateway for semantic analysis and generation (ADR-008), OpenUI Lang, SSE, Vitest, Playwright and Electron Builder. Exact compatible versions are to be verified and approved at foundation task; no silent version selection/upgrades.
- Source-grounded page graph; revisioned evidence; bounded incremental capture; deterministic deduplication; local retrieval without a cloud vector store. No automatic ingestion of signed-in/private pages or unrelated tabs.
- Registered, typed actions only. Real write-back integrations are separate future tasks requiring approval. Model-generated arbitrary code prohibited.
- The semantic intelligence service (Gateway) produces a validated evidence/intent plan, not a hardcoded layout. OpenUI composes interfaces. Data refresh and structural edits are distinct.
- No production fake data, hardcoded example screens or fabricated action completion.

## Phase 0 architect acceptance decisions (2026-12-18)
These are approved decisions. Compatibility claims behind them stay **unverified** until the F00 experiments in COMPATIBILITY.md section 2 pass, and versions are locked only then.

| ID | Decision |
|---|---|
| AD-01 | COMPATIBILITY.md versions accepted as **candidates**. Final locking requires successful F00 compatibility experiments. |
| AD-02 | Prefer Node 24 LTS with Node 24 typings. Agents do not modify global runtimes without authorization. |
| AD-03 | Vite permitted only as a test-runner (Vitest) dependency. Next.js remains the only application frontend framework and build system. |
| AD-04 | OpenUI `@openuidev/react-lang` + `@openuidev/lang-core` at matching versions, with MORPH's custom component library (packages/openui-library). |
| AD-05 | `@openuidev/react-ui` and `@openuidev/react-headless` not adopted. |
| AD-06 | The `openai` JS SDK is approved solely as the OpenUI Gateway transport client. No OpenAI account or key. |
| AD-07 | Lucide React is the shared icon library. Exact version proposed at F00. |
| AD-08 | Managed local Fastify backend. Electron main owns its lifecycle (start, health, stop). Binds to loopback only, on a dynamically assigned port, with a cryptographically random per-session auth token. No hosted API in initial scope. |
| AD-09 | Gateway credentials stay backend-only. Development: git-ignored `apps/api/.env.local`. Packaged: a user-provided key protected by Electron `safeStorage` when available, handed only to the managed backend. If secure storage is unavailable, fail safely (no plaintext persistence; AI features disabled, browsing intact). |
| AD-10 | Narrowly scoped, typed preload APIs with sender validation and Zod payload validation. No generic IPC bridge. |
| AD-11 | Shared typed error contracts established during foundation implementation (packages/contracts). |
| AD-12 | `MORPH_ANALYSIS_MODEL` and `MORPH_GENERATION_MODEL`: backend-only, non-secret, configurable model identifiers. |
| AD-13 | Two logical AI services: semantic intelligence and generative UI. Page analysis, intent planning and relevant reasoning are combined into one semantic inference request where appropriate. |
| AD-14 | Initial candidates: `google/gemini-3.6-flash-free` (semantic) and `google/gemini-4-hydrogen-free` (generative UI). Unverified until account availability and capability testing. |
| AD-15 | Free models only. No paid fallback, no BYOK, no other inference-provider credentials. |
| AD-16 | Structured plans validated with Zod. At most one bounded repair attempt. |
| AD-17 | Initial Gateway benchmark budget: 12 calls total, including retries. Stop on quota exhaustion or `promotion_blocked`. |
| AD-18 | External AI processing is limited to eligible public-page content. Sensitive, private and authenticated content is excluded. Users get disclosure and control. |
| AD-19 | Gateway-hosted web and image search disabled initially. |
| AD-20 | The installed OpenUI skill is limited to renderer, library and Gateway guidance. Its deployment, deletion, account-management and setup-agent operations are never executed. |
| AD-21 | better-sqlite3 is the candidate storage library. Verify Electron compatibility and FTS5 before locking. Python 3.14 is used only if native builds require it and installation is authorized. |
| AD-22 | Playwright Electron E2E approved, subject to successful experiments. |
| AD-23 | Apple Developer signing, notarization and full Xcode requirements deferred to packaging. |
| AD-24 | Phase 1 begins with architect-approved UI/UX design. F00 foundation implementation follows design approval. |
| AD-25 | Monid remains an optional, independent integration. |
| AD-26 | Personal API credentials are never bundled into any build artifact, fixture, log or commit (reaffirms AD-09). |
| AD-27 | Lint and format: Biome (`@biomejs/biome`), approved by owner on 2026-12-18. No ESLint or Prettier. |
| AD-28 | Fonts are bundled locally from `@fontsource-variable/inter` (Inter) and `geist` (Geist Mono), approved by owner on 2026-12-18. No runtime external font requests. |
| AD-29 | Project-scoped runtime: Node 24.24.0 is provided by pnpm `devEngines.runtime` (downloaded into pnpm's store) and pnpm is pinned via `packageManager`. Global runtimes stay unchanged. |
| AD-30 | Owner-approved Phase 1 visual specification (monochrome tokens, Inter/Geist Mono, geometry, motion, screens S01–S05) in DESIGN.md supersedes the earlier proposed palette. |

## Change control
A proposal requires an ID, problem/evidence, options, selected outcome, owner/orchestrator approval, impacted contracts and migration/test plan. Record the approved decision before implementing. Agents cannot approve their own proposal. Schedules do not amend this document. No implementation currently authorized. Phase 0 decision register: docs/decisions/OPEN_ITEMS.md. Candidate versions and the pending experiments: docs/decisions/COMPATIBILITY.md (candidates, not locked).
