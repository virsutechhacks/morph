# Architecture lock — revision 1.0

## Owner-approved decisions

| ID      | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-001 | Electron + Chromium desktop browser, not a Chromium fork or extension.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ADR-002 | Opt-in Auto Morph on eligible pages plus manual control and Original View.                                                                                                                                                                                                                                                                                                                                                                                                               |
| ADR-003 | Public webpage transformation first; extensible authenticated architecture.                                                                                                                                                                                                                                                                                                                                                                                                              |
| ADR-004 | Real navigation, filtering, source inspection, incremental loading; governed future write-back.                                                                                                                                                                                                                                                                                                                                                                                          |
| ADR-005 | Multi-tab synthesis includes explicitly selected tabs only.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ADR-006 | Next.js + React + TypeScript frontend; replace Vite.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ADR-007 | Premium sidebar-first browser UX, Arc-inspired organization, original MORPH identity.                                                                                                                                                                                                                                                                                                                                                                                                    |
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

| ID    | Decision                                                                                                                                                                                                                                                                                                                      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AD-01 | COMPATIBILITY.md versions accepted as **candidates**. Final locking requires successful F00 compatibility experiments.                                                                                                                                                                                                        |
| AD-02 | Prefer Node 24 LTS with Node 24 typings. Agents do not modify global runtimes without authorization.                                                                                                                                                                                                                          |
| AD-03 | Vite permitted only as a test-runner (Vitest) dependency. Next.js remains the only application frontend framework and build system.                                                                                                                                                                                           |
| AD-04 | OpenUI `@openuidev/react-lang` + `@openuidev/lang-core` at matching versions, with MORPH's custom component library (packages/openui-library).                                                                                                                                                                                |
| AD-05 | `@openuidev/react-ui` and `@openuidev/react-headless` not adopted.                                                                                                                                                                                                                                                            |
| AD-06 | The `openai` JS SDK is approved solely as the OpenUI Gateway transport client. No OpenAI account or key.                                                                                                                                                                                                                      |
| AD-07 | Lucide React is the shared icon library. Exact version proposed at F00.                                                                                                                                                                                                                                                       |
| AD-08 | Managed local Fastify backend. Electron main owns its lifecycle (start, health, stop). Binds to loopback only, on a dynamically assigned port, with a cryptographically random per-session auth token. No hosted API in initial scope.                                                                                        |
| AD-09 | Gateway credentials stay backend-only. Development: git-ignored `apps/api/.env.local`. Packaged: a user-provided key protected by Electron `safeStorage` when available, handed only to the managed backend. If secure storage is unavailable, fail safely (no plaintext persistence; AI features disabled, browsing intact). |
| AD-10 | Narrowly scoped, typed preload APIs with sender validation and Zod payload validation. No generic IPC bridge.                                                                                                                                                                                                                 |
| AD-11 | Shared typed error contracts established during foundation implementation (packages/contracts).                                                                                                                                                                                                                               |
| AD-12 | `MORPH_ANALYSIS_MODEL` and `MORPH_GENERATION_MODEL`: backend-only, non-secret, configurable model identifiers.                                                                                                                                                                                                                |
| AD-13 | Two logical AI services: semantic intelligence and generative UI. Page analysis, intent planning and relevant reasoning are combined into one semantic inference request where appropriate.                                                                                                                                   |
| AD-14 | Initial candidates: `google/gemini-3.6-flash-free` (semantic) and `google/gemini-4-hydrogen-free` (generative UI). Unverified until account availability and capability testing.                                                                                                                                              |
| AD-15 | Free models only. No paid fallback, no BYOK, no other inference-provider credentials.                                                                                                                                                                                                                                         |
| AD-16 | Structured plans validated with Zod. At most one bounded repair attempt.                                                                                                                                                                                                                                                      |
| AD-17 | Initial Gateway benchmark budget: 12 calls total, including retries. Stop on quota exhaustion or `promotion_blocked`.                                                                                                                                                                                                         |
| AD-18 | External AI processing is limited to eligible public-page content. Sensitive, private and authenticated content is excluded. Users get disclosure and control.                                                                                                                                                                |
| AD-19 | Gateway-hosted web and image search disabled initially.                                                                                                                                                                                                                                                                       |
| AD-20 | The installed OpenUI skill is limited to renderer, library and Gateway guidance. Its deployment, deletion, account-management and setup-agent operations are never executed.                                                                                                                                                  |
| AD-21 | better-sqlite3 is the candidate storage library. Verify Electron compatibility and FTS5 before locking. Python 3.14 is used only if native builds require it and installation is authorized.                                                                                                                                  |
| AD-22 | Playwright Electron E2E approved, subject to successful experiments.                                                                                                                                                                                                                                                          |
| AD-23 | Apple Developer signing, notarization and full Xcode requirements deferred to packaging.                                                                                                                                                                                                                                      |
| AD-24 | Phase 1 begins with architect-approved UI/UX design. F00 foundation implementation follows design approval.                                                                                                                                                                                                                   |
| AD-25 | Monid remains an optional, independent integration.                                                                                                                                                                                                                                                                           |
| AD-26 | Personal API credentials are never bundled into any build artifact, fixture, log or commit (reaffirms AD-09).                                                                                                                                                                                                                 |
| AD-27 | Lint and format: Biome (`@biomejs/biome`), approved by owner on 2026-12-18. No ESLint or Prettier.                                                                                                                                                                                                                            |
| AD-28 | Fonts are bundled locally from `@fontsource-variable/inter` (Inter) and `geist` (Geist Mono), approved by owner on 2026-12-18. No runtime external font requests.                                                                                                                                                             |
| AD-29 | Project-scoped runtime: Node 24.24.0 is provided by pnpm `devEngines.runtime` (downloaded into pnpm's store) and pnpm is pinned via `packageManager`. Global runtimes stay unchanged.                                                                                                                                         |
| AD-30 | Owner-approved Phase 1 visual specification (monochrome tokens, Inter/Geist Mono, geometry, motion, screens S01–S05) in DESIGN.md supersedes the earlier proposed palette.                                                                                                                                                    |
| AD-31 | Versions locked on 2026-12-18 under AD-01 after the F00 experiments passed. See COMPATIBILITY.md sections 2b–2c. Upgrades require change control.                                                                                                                                                                             |
| AD-32 | Architect-approved 2026-12-18: the exact lockfile versions of lucide-react 1.94.0, @biomejs/biome 2.6.11, @fontsource-variable/inter 5.3.2 and geist 1.10.0.                                                                                                                                                                  |
| AD-33 | Architect-approved 2026-12-18: light `text-secondary-chrome` #616161 and the tested accessible semantic colors (light `success` #127035, `warning` #9E4907).                                                                                                                                                                  |
| AD-34 | Architect-approved 2026-12-18: interim validated-JSON persistence in `userData` for preferences and browser-session metadata, behind repository interfaces that the future SQLite persistence package replaces.                                                                                                               |
| AD-35 | Root AGENTS.md is the authoritative governance document. Generated framework instructions (for example Next's `apps/browser-ui/AGENTS.md`) never override project rules.                                                                                                                                                      |
| AD-36 | No additional dependencies without approval. OpenUI Gateway credentials are not required for the browser experience batch.                                                                                                                                                                                                    |

## Phase 5 authorization and browser-batch closure (owner, 2026-12-18)

| ID    | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AD-37 | Google is MORPH's default search engine (supersedes the browser batch's DuckDuckGo default). Existing stored search-engine preferences are retained, and explicitly selected settings are preserved. Preferences store explicit choices only, so a future default change reaches users who never chose.                                                                                                                                                                                                          |
| AD-38 | F03's Original-to-Morph switching criteria ("same source after mode switch") transfer to F04 acceptance.                                                                                                                                                                                                                                                                                                                                                                                                         |
| AD-39 | Sensitive website permissions stay denied and downloads stay blocked. Pop-ups remain independent tabs without `window.opener`. Private tabs are deferred.                                                                                                                                                                                                                                                                                                                                                        |
| AD-40 | Overlay snapshots of the attached page are permitted in renderer memory only, are never persisted, and are released as soon as no overlay needs them.                                                                                                                                                                                                                                                                                                                                                            |
| AD-41 | E2E tests run in isolated profiles, never the user's real browser profile, and E2E TypeScript sources get dedicated type verification.                                                                                                                                                                                                                                                                                                                                                                           |
| AD-42 | Phase 5 authorizes secure webpage extraction (`packages/capture-engine`) and the Semantic Page Graph (`packages/page-graph`) with their shared contracts only. Capture runs fixed, application-owned scripts in an isolated world of the actual `WebContentsView`, only on explicitly requested, eligible public pages (uncertain eligibility is denied). Capture processing has a 500 ms budget. Not authorized: infinite-scroll loading, SQLite persistence, context ranking, AI inference, OpenUI generation. |

## Phase 7 authorization (owner, 2026-12-19)

- AD-43 (P7, C23–C28). Keep capture and inspection development-only through F04. Accept closed shadow root and cross-origin frame limits, bounded logical cancellation with late-result rejection and P6 evidence lineage. Phase 6 acceptance is subject to sidebar E2E verification.
- Authorize SQLite with FTS5 (better-sqlite3 13.2.0) in an application-owned dedicated worker. Namespace snapshots and evidence by session and document. Eligible captures are session-only by default. Only explicit retention may write snapshots to disk. No production save surface or migration of browser JSON.
- Authorize deterministic retrieval and context packing for one or explicitly selected multiple tabs (12,000 and 24,000 estimated tokens respectively), developer inspection and verification. Inference, production Morph View, autonomous actions and Phase 8 remain outside scope.

## Phase 8 authorization (owner, 2026-12-19)

- AD-44 accepts P7 at `73f3ef4` and authorizes P8 semantic analysis only. Extend contracts, ai-orchestrator, managed API, desktop and development inspector with a versioned grounded plan, compact projection, explicit consent, request lifecycle, usage accounting, in-memory reuse and verification. Preserve P7 pins and budgets. No graph migration.
- Use openai 7.77.0 only for ordinary Gateway Chat Completions. AD-14 candidates only, Flash first and Hydrogen optional for comparison. Keep Hydrogen as generation candidate. Strict JSON and local validation unless structured support is verified. One validation repair maximum, no implicit retries or model fallback.
- AD-17 allocation is now at most six P8 attempts including failures and repairs, reserving at least six for P9. Require explicit benchmark authorization, local key, confirmed free account access and eligible public context. Stop on quota, promotion or billing refusal. Deterministic verification proceeds independently.
- Owner-approved budget storage for P8 only. Claim an empty marker before each attempt in a Git-ignored backend directory. Permit six attempt markers and a stop marker across restarts. No content, keys or responses stored. Verify restart and exhaustion.
- No generation, production UI, Auto Morph, workspace synthesis, Monid or page actions. P9 requires separate approval.

## Phase 9 authorization (owner, 2026-12-19)

- AD-45 accepts P8 at `16c5228` and authorizes P9 and F04, including AD-38. The owner’s Phase 9 implementation request authorizes single-tab, manual Morph with disclosure and consent, production use of scoped P5–P7 services, P8 analysis, Gateway generation, typed streaming and actions, native switching, refresh and session-only reuse. Keep inspector IPC development-only. Auto Morph, workspaces, packaged key entry and write-back stay deferred.
- Use the F00 pins for react-lang and lang-core 1.3.1 and development CLI 0.6.6. Generate the library spec with telemetry disabled. Only registered evidence-bound components and application-owned interactions may render. Preserve existing eligibility, snapshot, privacy, budget and retention checks. No graph or database migration.
- Deterministic checks precede live verification. At most six additional dispatches including failures and repairs, at most one repair per operation. Preserve the three P8 claims and at least three combined requests. Flash analysis and Hydrogen generation use only AD-14 free models. The first generation can verify Hydrogen access. Stop on authentication, billing, promotion or quota refusal. No fallback.

### C29 approval and P9 live verification (owner, 2026-12-19)

The owner accepted the deterministic implementation at `ad4cb24` and approved C29. Preserve all three P8 claims. Record the previous three P9 attempts as exclusive empty markers 1–3 in ignored `apps/api/.p9-budget/`. Reserve slots 4–6 atomically before dispatch, including failed attempts and at most one shared repair. A refusal stops the benchmark across restarts. Verify offline transport isolation and concurrent claims before enabling the single authorized Hacker News workflow with the AD-45 models. Preserve three combined requests. No other live work or Phase 10 is authorized.

### C30 Gateway recovery (owner, 2026-12-19)

Approve sanitized per-attempt diagnostics, stream handling corrections and one manual P9 recovery workflow. Preserve P8 claims 1–3 and P9 claims 1–5. At most three new dispatches occupy P9 slots 6–8, leaving at least one of twelve combined requests. Use Flash 3.6 free for fresh analysis and Hydrogen 4 free or Neon 4 free for generation. Preserve the exact reviewed plan and live source for any one bounded repair. No implicit retries, paid fallback, BYOK or new persistence of prompts or content. Stop on authentication, promotion, quota or billing refusal. No Phase 10.

### C31 Phase 9 parser compatibility recovery (owner instruction, 2026-12-19)

The owner authorizes P9 and F04 parser recovery only. Use the installed official parser for syntax, then component schemas and Morph grounding, security and resource checks before the official Renderer. No arbitrary expressions, tools, actions, mutations or executable output. Preserve the three P8 and eight P9 claims. The combined cap is now 16, allowing only four new attempts in P9 slots 9–12 and protecting the final combined attempt. One controlled Hydrogen generation may use synthetic non-sensitive evidence with bounded, temporary, restricted local capture for offline replay. No private or live page output may be retained for diagnosis. Use Flash and Hydrogen promotional free models for the fresh Hacker News workflow with at most one reviewed repair. Neon remains an approved alternative. Stop on authentication, billing, promotion or quota refusal. No implicit retries, paid fallback, BYOK or Phase 10.

## Phase 10 authorization (owner, 2026-12-19)

- AD-46 records the owner's acceptance of Phases 0–9 at `b4188f0` and authorizes P10 and F05 only: multi-tab intelligence and production interactive workspaces on `phase-7-context`. A workspace is distinct from a browser space. It holds a unique identity, a user objective, one to four explicitly selected source tabs, their page identities, pinned snapshot and revision references, the context-pack identity, a validated semantic plan, the generated OpenUI interface, its lifecycle and stale-source status. Unrelated tabs are never included. Listing tabs in the selector sends nothing.
- Reuse the P5–P9 capture, persistence, context, Gateway, official parser, registered library, Morph validator and action engine. No second AI pipeline. Validate tab identity, page instance, navigation epoch, capture revision, eligibility and consent for every source. Pin all participating snapshots for the generation lifecycle. Enforce the 24,000-token multi-tab budget with relevance-based allocation that keeps meaningful per-source coverage. Compact inference selection without removing budget enforcement. Validated collection references may let generated collections render eligible records from the pinned snapshot. The interface distinguishes records available to the renderer from evidence sent to the model. Extend the semantic plan and component schemas only where multi-source support requires it.
- Lifecycle: navigation, closure, updated content, cancellation, supersession and Gateway failure mark or end the workspace. Never substitute newer content for cited evidence and never regenerate automatically. Refresh is explicit. Retention is session-only. Local interactions make no Gateway request. No arbitrary page actions, tools, purchases, form submission or write-back.
- Benchmark: the combined cap becomes 18. At most three Phase 10 attempts (one analysis, one generation and one bounded repair only if required) after deterministic verification, preserving P8 claims 1–3, P9 claims 1–11 and one protected reserve. Use `google/gemini-3.6-flash-free` for analysis and the verified promotional free generation model. Two eligible public sources with a shared objective, preferably Electron and Tauri architecture documentation. Stop on authentication, billing, promotion or quota refusal. No paid models, BYOK or implicit retries.
- Not authorized: Auto Morph, Monid, authenticated capture, write-back, landing pages, submission material, push, merge or remote changes.

## Phase 12 authorization (owner, 2026-12-20)

- AD-47 records the owner's acceptance of Phases 0–10 at `d4971e4`. Phase 11 (Monid) is deferred. It authorizes Phase 12 on `phase-7-context`, with tasks P12-01 to P12-07:
  - P12-01: packaged Gateway credential entry (AD-09, S05).
  - P12-02: opt-in Auto Morph (ADR-002).
  - P12-03: confirmation before a workspace continues with fewer sources.
  - P12-04 and P12-05: comparison and collection verification.
  - P12-06: the loading and failure experience.
  - P12-07: live acceptance of three scenarios.
- **Credentials.** Users configure, replace and remove their own key. It is stored only with Electron `safeStorage` and handed only to the managed backend. Privileged operations are narrow and return status only. The renderer state, generated interfaces, logs and websites never see the key. Development keeps `apps/api/.env.local`. If secure storage is unavailable, key entry fails safe with an explanation.
- **Auto Morph** is off by default:
  - It needs an informed opt-in, origin-level consent and an objective for each origin.
  - It runs only on eligible public pages, only for the active tab, and only after loading finishes.
  - It is bounded and cancellable, and never repeats on DOM mutation.
  - It does not dispatch when a valid Morph result exists, and it respects request limits.
  - Original stays one click away.
- **Workspaces.** A workspace never silently continues with fewer sources. It names the unavailable source and requires explicit confirmation.
- **Budget.** The combined cap is 25. At most seven P12 attempts, counting failures and repairs, follow offline verification. They preserve P8 claims 1–3, P9 claims 1–11, P10 claims 1–3 and one protected reserve. The models are the verified promotional free models, Flash for analysis and Hydrogen for generation. Stop on authentication, billing, promotion or quota refusal. No paid models, BYOK or implicit retries. Auto Morph is not enabled during benchmarks unless a test needs it.
- **Not authorized:** Monid, landing pages, submission videos, marketing material, sponsor integrations, arbitrary page actions, authenticated capture, push, merge or remote changes.

## Phase 12 live verification and planning diagnostics (owner, 2026-12-20)

- AD-48 records the architect's approval of the Phase 12 core implementation. It authorizes only the final live workspace verification for P12-07 and a planning diagnostic, before Phase 13.
- **Diagnostics.** Investigate the recurring first-attempt semantic plan rejections.
  - Exact rejected planning responses may be retained temporarily, only for authorized benchmarks on non-sensitive public pages.
  - Storage is bounded and in memory, or in a restricted, Git-ignored file.
  - Credentials, private page content and complete sensitive request payloads are never retained, and raw diagnostics are never committed.
  - Record precise schema violations, invalid evidence references and other rejection reasons. Replay rejected responses offline to find and fix the root cause.
- **Budget.** The combined cap becomes 28. Previous use is 24. At most three further attempts, counting repairs, preserve P8 claims 1–3, P9 claims 1–11, P10 claims 1–3, P12 claims 1–7 and one protected reserve. Use the verified free models. No paid fallback and no implicit retries.
- **Verification.** Verify the Electron and Tauri workspace with the corrected comparison table:
  - meaningful alignment;
  - evidence from both sources;
  - source navigation;
  - the components actually generated;
  - fresh screenshots.
  - Reuse an existing validated plan only if its exact snapshot, evidence references and authorization are still valid. Otherwise analyse and generate afresh.
  - Use the packaged application with a user-configured key where practical, without extra requests or bundled credentials.
- **Not authorized:** Phase 13, push, merge or remote changes.

## Phase 13 authorization (owner, 2026-12-20)

- AD-49 records the owner's acceptance of Phases 0–12, with Phase 12 completed at `ac8b599`. Phase 11 remains deferred. It authorizes Phase 13 only on `phase-7-context`: reliability, security, performance, real-website compatibility and the outstanding comparison correction. No architecture redesign and no repeat of completed work. Tasks:
  - P13-01: comparison alignment from validated plan relationships.
  - P13-02: semantic planning reliability.
  - P13-03: real-website compatibility.
  - P13-04: reliability and performance.
  - P13-05: security audit.
  - P13-06: packaged application verification and packaged benchmark accounting.
  - P13-07: live benchmark.
  - P13-08: Phase 14 visual audit (documentation and screenshots only).
- **Comparison.** Validated `compare` relationships from the semantic plan become inputs to deterministic row alignment.
  - Only relationships that passed plan validation and grounding are used, and every participating value needs evidence from its own source.
  - Original source labels and values are preserved, and every displayed value keeps its evidence navigation.
  - Related concepts are shown as distinct from proven equivalent attributes. A model proposal alone never aligns unrelated concepts.
  - Ambiguous and unmatched attributes stay separate, and missing values are never invented.
- **Planning.** Keep the AD-48 correction and regression coverage for the exact rejected response. Validation is not weakened, and unknown capabilities are never silently accepted. The instructions must clearly separate presentation, relationships and local interactions. Diagnostic capture is used only for explicitly authorized eligible public benchmarks, and stays bounded, Git-ignored, access-restricted and removable. Raw model responses are treated as potentially sensitive.
- **Compatibility.** Open real public pages in the running Electron browser: Wikipedia, Hacker News, GitHub, MDN, arXiv, Electron and Tauri documentation, and a real public infinite-scroll site. Record navigation, eligibility, extraction quality, content types, evidence correctness, processing time and limitations. Use deterministic extraction and context inspection with no Gateway requests, and never bypass website restrictions.
- **Performance and security.** Measure before and after any optimization, and claim no improvement without measurement. Generation must not block browsing. Fix discovered security issues without unrelated architectural change, and never weaken security to pass a test.
- **Packaged path.** Verify the macOS arm64 package with isolated test profiles. Resolve the packaged benchmark accounting limitation before any capped live run there. Never copy, print, bundle or enter the user's credential on their behalf.
- **Budget.** The combined cap becomes 31. Previous use is 27. At most three further attempts, counting repairs, preserve all earlier claims and one protected reserve. The priority is one Electron and Tauri workspace run after offline verification, through the packaged application when the user has configured their key. Verified promotional free models only. No paid fallback, BYOK or implicit retries.
- **Not authorized:** Phase 14 implementation, push, merge, history rewrite or remote changes.
- **Outcome (2026-12-20).** P13-01 to P13-06 and P13-08 are verified. P13-07 used claims 1–2 and failed in planning, so combined use is 29/31 with the reserve intact. `MORPH_P13_AUTHORIZED` is removed, and no further dispatch is authorized. The single-outer-fence question awaits an owner decision (OPEN_ITEMS 37). See the [report](../engineering/P13_REPORT.md).

## Phase 13 and 14 requirements (owner, 2026-12-20, recorded)

These requirements bind the work when each phase is authorized. Phase 13 is authorized by AD-49. Phase 14 is authorized under AD-50.

1. Local fixture tests remain necessary for regression, but are not proof of real-world product quality.
2. Final product acceptance needs real eligible public websites, opened in the actual Electron browser. It also needs genuine Gateway-generated interfaces, working interactions and actual screenshots.
3. The OpenUI component library needs a dedicated premium visual redesign. It should follow Apple's design principles while keeping MORPH's own original identity.
4. A separate runtime design-intelligence layer is introduced through supported OpenUI generation prompt options. It includes concise composition rules and intentionally curated design examples.
5. Improve:
   - typography, spacing and visual hierarchy;
   - responsive layouts and chart aesthetics;
   - interaction feedback, loading states and smooth transitions.
6. Avoid generic dashboard layouts, unnecessary separators, vertically stacked controls, decorative labels and excessive cards.
7. Preserve genuine model-driven composition. Never hardcode interfaces for specific webpages.
8. Complete the Phase 12 live verification first.

## AD-50 — Phase 14A–14C (owner approval, 2026-12-20)

The owner accepts Phase 13 engineering with live verification outstanding. Approve normalization of one complete outer JSON fence before strict plan validation. Keep AD-48 and all evidence and capability checks. Deliver the registered component and browser redesign, versioned cloud prompt policy and examples, secure unsigned arm64 packaging, inspection and verification. Keep the current architecture, dependencies, IPC, eligibility, models and native isolation. No remote release or Phase 15.

The owner confirmed replacement key configuration for development and packaged use. Verify offline first, then promotional availability and restart-safe accounting before live verification on Hacker News, Wikipedia and an Electron/Tauri workspace. Preserve all 29 claims through P13. Share at most eight more across all stages, failures and repairs, leaving one protected under 38. Stop on billing, authentication or quota refusal. No paid route, BYOK or implicit retries.

### AD-50 verification outcome

All three live transformations completed, including the packaged two-source comparison. Seven of eight new claims were used, including one Wikipedia planning repair. Combined usage is 36/38. Leave the unused claim and protected reserve intact. The [Phase 14 report](../engineering/P14_REPORT.md) separates live screenshots from offline presentation refinements. No subsequent phase or publication is authorized.

## AD-51 — Phase 14D generative experience engine (owner instruction, 2026-12-20)

The owner accepts Phase 14A–C engineering with product experience acceptance pending, and authorizes Phase 14D only, on `phase-7-context`. Address the architectural causes of reader-mode output, not only styling.

- **Media.** Extend capture, page graph and evidence contracts with content-image metadata (identity, resolved URL, alt, caption, intrinsic size, section, nearby evidence, source page, attribution when present). Support `img`, `picture`, `figure` and safely accessible lazy images. Exclude advertisements, tracking pixels, decorative icons and chrome. A trusted media registry is scoped to the pinned snapshot. The model receives asset ids and metadata only. Main retrieves public HTTPS images without credentials, validates destinations, redirects, type, size and decoding, never inserts SVG or HTML, keeps the CSP and exposes no generic proxy. Honest fallback with source access. No image search, generation or raw image bytes to Gateway.
- **Coverage.** Improve selection without indiscriminately increasing the token budget: title, introduction, section hierarchy, objective requirements, media and captions, with section diversity. Decompose the objective and report unsupported requirements. Keep evidence identity, revision tracking and snapshot isolation.
- **Planning and synthesis.** Versioned semantic plan extensions for experience pattern, primary content, media, stages, requirement coverage and limitations. Short titles, summaries and labels may be synthesized from cited evidence. Evidence references and actions stay strictly validated. No fabricated facts, unsupported numbers or invented relationships.
- **Library and policy.** Extend the registered library with reusable media, editorial, process, navigator, detail, facts, relationship and disclosure primitives. No new dependencies, arbitrary code or site-specific branches. Official parser and Renderer remain mandatory. Replace `morph-design-v1` with a versioned `morph-design-v2` runtime policy using preamble, examples and additional rules, with examples validated by the installed parser and the application validator.
- **Models and budget.** Flash 3.6 free for analysis. Compare Hydrogen 4 free with the newly authorized experimental `google/gemini-4-neon-free` on the same snapshot, plan, media registry, library and instructions, after offline work is complete. The combined ceiling becomes 43 with at most six Phase 14D attempts and one protected reserve. Stop on authentication, quota, billing or promotion refusal. No paid models, BYOK, direct provider API, hidden fallback or repeated Neon probing.
- **Not authorized:** new dependencies, framework or architecture changes, site-specific shortcuts, authenticated pages, push, merge, amendment, history rewrite, remote changes or Phase 15.

### AD-51 verification outcome

- Implementation verified offline. All six P14D claims are spent; combined usage is 42/43 with the protected reserve intact.
- Photosynthesis passed live on claims 2–4. Hydrogen and Neon generated from one validated plan, and both were valid. Neon was recommended on fidelity, latency and tokens.
- Claim 1 exposed a main plan-verification defect, since fixed. Claims 5–6 (Pluto with Neon) failed in generation with an uncaptured cause.
- Post-run fixes are verified offline only.
- No further dispatch or Phase 15 is authorized. See the [Phase 14D report](../engineering/P14D_REPORT.md).
- Owner amendment, premium loading and experience quality (2026-12-20, no new allowance):
  - implemented within AD-51 contracts;
  - skeleton loading and toolbar cancellation;
  - streaming prefix settling, with final validation unchanged;
  - transient media failures are not cached;
  - an editorial pass and a source-language rule;
  - development-only deterministic replay behind the API port (`MORPH_REPLAY_FILE`, unpackaged builds only);
  - verified by replay in the real application. See report section 11.

## AD-52 — Phase 14E premium browser experience (owner instruction, 2026-12-20)

The owner authorizes Phase 14E only, on `phase-7-context`: redesign the trusted browser chrome as a personalized macOS browser, using Arc for organization and interaction and Apple's Human Interface Guidelines (through the installed apple-design skill) for craft and accessibility. The existing architecture, IPC and security boundaries, OpenUI parser and Renderer, page graph, media registry, context and Gateway integration, layout memory, per-tab state, source inspection, Original/Morph switching and skeleton loading are preserved.

- **Appearance.** Per-space palettes are bounded, validated preferences (`browser.appearance.spaces`, at most 32, palette or hex colour, gradient, intensity 0–100), with safe defaults by position for existing users. They are purely visual: a theme is not a browser profile and never triggers requests, regenerations, reloads, tab resets, evidence changes or website styling.
- **Morph start (owner decision during the phase, 2026-12-20).** Morph no longer asks for an objective or a per-request checkbox. It starts when opened, using an objective built from the page's own title. A one-time Gateway notice must be acknowledged first (`browser.morph.disclosureAcknowledged`), it is revocable in Settings › Morph, and the disclosure remains visible in the Refine composer. Auto Morph keeps its separate opt-in (AD-47), and workspaces keep per-request consent (AD-46).
- **Not authorized:** live Gateway requests, new dependencies, framework changes, push, merge, amendment, history rewrite, remote changes, landing pages or Phase 15.

### AD-52 verification outcome

- Implemented and verified offline and by deterministic replay in the real application. No Gateway request was made: combined usage remains 42/43, with the reserve intact.
- Before and after captures are in `docs/design/screenshots/p14e/` (after: native windows). See the [Phase 14E report](../engineering/P14E_REPORT.md). Awaiting architect visual acceptance.

## AD-53 — Phase 14F real-world benchmark (owner instruction and authorization, 2026-12-20)

The owner authorizes Phase 14F only, on `phase-7-context`: validate and optimize MORPH on eight to ten real public websites, through shared pipeline improvements rather than site-specific shortcuts, and collect genuine before-and-after evidence. Architecture, frameworks and security controls are unchanged.

- **Budget.** The ledger on disk was inspected before the request: exactly 42 claims (P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7, P14D 6), with no stop marker. The owner authorizes a P14F ledger of 22 claims (`.p14f-budget`) under a combined ceiling of 65; the 65th attempt is the protected reserve. P14F claims require every earlier ledger exactly as recorded. Every attempt counts. Stop on authentication, billing, quota or promotional-eligibility refusal. No paid models, BYOK, provider switch or implicit retries.
- **Models.** Analysis: `google/gemini-3.6-flash-free`. Generation, fixed for the whole benchmark: `google/gemini-4-neon-free` (the owner adopts the P14D recommendation; OPEN_ITEMS 39). Both are process-scoped (`MORPH_P14F_AUTHORIZED`, `MORPH_P14F_GENERATION_MODEL`) and never written beside a key. No benchmark candidate runs.
- **Not authorized:** landing page, video, push, merge, amendment, history rewrite, remote changes or Phase 15.

## AD-54 — Phase 14F final corrections and default model (owner instruction and authorization, 2026-12-20)

The owner accepts the Phase 14F engineering and authorizes one correction batch on `phase-7-context`. It covers factual reliability for collections and negated distinctions, generic listing classification, honest website appearance, the default model, and a final live verification. No architectural redesign.

- **Budget.** Before the request, the ledger on disk held exactly 63 claims: P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7, P14D 6 and P14F 21, with no stop marker. The owner authorizes a correction ledger of 9 claims (`.p14fc-budget`, claims 64–72) under a combined ceiling of 73. The 73rd attempt is the protected reserve. The unused 22nd P14F claim is closed: development dispatch spends only the correction ledger, which requires P14F exactly as recorded. Every attempt counts. Stop on authentication, billing, quota or promotional-eligibility refusal. No paid model, BYOK, provider switch, automatic fallback or implicit retry.
- **Allocation.** Four two-stage runs (GitHub issues, one eligible unfamiliar discussion website, Wikipedia Pluto and Hacker News) and one bounded repair.
- **Default model.** `google/gemini-4-neon-free` becomes the default generation model (OPEN_ITEMS 39 and 41). The evidence is P14D (one sample per model: Neon had no fidelity errors against Hydrogen's three, and was faster) and P14F (six of six eligible completed runs on Neon). `google/gemini-4-hydrogen-free` stays an explicit alternative through `MORPH_GENERATION_MODEL`. On 20 December 2026 the Gateway catalog listed both, and `google/gemini-3.6-flash-free`, under "Free models" ("These models are promotionally free"), with no price. Analysis stays on Flash 3.6 free.
- **Appearance.** Original websites stay unmodified. No dark-mode CSS is injected. Light originals are never presented as dark website captures. Further website appearance preferences are deferred until after the submission.
- **Not authorized:** push, merge, amendment, history rewrite, remote changes, weakening of the TMDB sensitive-field refusal, or Phase 15.

## AD-55 — Phase 14F correction rerun (owner authorization, 2026-12-20)

Under AD-54, the nine correction claims were all spent: GitHub (3) completed, and Wikipedia Pluto (3) and Reddit (3) failed. The two failures came from a defect in the batch itself. The frame contract did not accept the new `sample-scope` and `negation` rejection labels, so a completed frame carrying a repaired attempt's diagnostics was refused in main. The defect is fixed and covered by tests. Hacker News received no claim.

- **Budget.** Before the request, the ledger on disk held exactly 72 claims, with the AD-54 reserve (73) untouched. The owner authorizes a rerun ledger of 7 claims (`.p14fr-budget`, combined claims 73–79) under a combined ceiling of 80. The 80th attempt is the protected reserve. Rerun claims require every earlier ledger exactly as recorded, including correction claims 9 of 9. The same rules as AD-54 apply: every attempt counts; stop on authentication, billing, quota or promotional-eligibility refusal; no paid model, BYOK, fallback or implicit retry.
- **Allocation.** Wikipedia Pluto, Hacker News and Reddit, two claims each, plus one repair.

## AD-56 — Phase 14G judging-driven improvement sprint (owner instruction, 2026-12-20)

The owner commissioned a sprint against an independent judging assessment (10/15). It authorizes product changes only. It changes no budget, so development dispatch stays as AD-55 left it.

- **Result state.**
  - Staleness is decided by the evidence a result cites, not by page activity. A newer capture of the same document carries a completed or in-flight result when every pack record has an unchanged counterpart: same content-addressed identity, the same material content, and the same document. Otherwise the result is stale.
  - Navigation, closing a tab and edits to cited passages still invalidate. Mode switches, theme changes and unrelated DOM changes cause no inference.
  - A refinement is atomic. The last completed result stays until the new one completes and validates. A cancelled or failed refinement restores it with a short note. A preview is labelled as unchecked.
- **Generation reliability.** The single bounded repair names the failing prop and its limit, built from the library schema only, never from model output or page text. Retries do not change.
- **Objective-driven composition.**
  - The plan carries an optional `task` read from the objective (semantic-v4). The design policy (morph-design-v5) chooses examples and one rule by task before page structure.
  - New library component `Planner` (morph-v5). The user places the page's items into 2–5 groups. It never states times, distances, opening hours, order or feasibility.
  - Layout memory is keyed by page and objective, and by site and task. Only hashes are stored.
  - Task words and words about the page are stopwords for requirement searches. The main objective search is unchanged: making it use content words regressed a cited Photosynthesis passage and was reverted.
- **Fidelity.**
  - A short inline run of visible pieces that together form one value (currency, digits, separators) is captured as one value. Hidden text is never used, and two touching digit pieces are never joined.
  - A card variant's field joins the column with the same markup label when the two never co-occur in a record.
- **Copy.** Collection counts, status messages and the workspace describe results in plain language. What was sent stays listed in Sources, and partial coverage, unproven pairings and failures stay visible.
- **Live verification.** Not authorized by this decision. Any new attempt needs an explicit owner decision on a ceiling above 80 (see the P14G report, section 9).

## AD-57 — Phase 14G live verification (owner authorization, 2026-12-20)

The owner approved up to eight live attempts to verify the P14G sprint.

- **Ledger, read before the request.**
  - The ledger held exactly 78 claims: P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7, P14D 6, P14F 21, correction 9 and rerun 6.
  - The AD-55 rerun claim 79 was unused and the 80th, the protected reserve, untouched.
- **Budget.**
  - The rerun ledger is closed at exactly 6.
  - A P14G ledger (`.p14g-budget`) allows 8 claims, combined 79–86, under a combined ceiling of 87. The 87th attempt is the protected reserve.
  - P14G claims require every earlier ledger exactly as recorded. Development dispatch spends only P14G claims (`MORPH_P14G_AUTHORIZED=yes`), and earlier phase flags no longer dispatch.
- **Workflows.**
  - **A.** Wikivoyage Kyoto, objective "Help me understand Kyoto's districts, attractions and important cultural sites."
  - **B.** The same page, objective "Help me organize a two-day visit using the information available on this page."
  - **C.** IKEA sofas, browse and compare.
- **Rules.**
  - The currently approved promotional-free models only: Flash for analysis and Neon for generation (AD-54).
  - Every attempt counts, including repairs. There is no paid model, BYOK, provider switch, fallback or implicit retry.
  - Stop on any authentication, billing, quota or promotional-eligibility refusal.

## AD-58 — Phase 14H final product quality gate (owner instruction, 2026-12-21)

The owner instructed one comprehensive audit-and-correction cycle against the official Burn The Chat criteria (usefulness, interface fit, polish), recorded here before any implementation.

- **Scope.**
  - A baseline audit and an objection-resolution register.
  - Shared corrections to planning, the component library, validation, capture, state handling and copy, plus regression tests.
  - Performance measurement, and optimization only of demonstrated bottlenecks.
  - The full gates and `docs/engineering/P14H_REPORT.md`.
- **Constraints.**
  - Keep the existing architecture, models and dependencies.
  - No website-specific layouts or branches. No browser redesign.
  - Evidence validation, security controls and the official OpenUI parser stay strict.
  - Bounded repair only, with no unaccounted retries.
  - Small Conventional Commits without AI attribution. No push, merge or history rewrite.
- **Gateway.** Offline only. The ledger stays at 85 of 87 (AD-57), with the protected reserve untouched.
  - A live allowance of at most eight further attempts (six for three workflows, two for bounded repairs, under a combined ceiling of 94 with one protected reserve) may be proposed. It needs the owner's explicit approval and its own recorded decision before any dispatch.
- **Stop.** One cycle. Phase 15 does not begin until the owner reviews it.

## AD-59 — Phase 14H final live acceptance (owner authorization, 2026-12-21)

The owner approved the P14H proposal ("Approve 8 attempts") and chose the third page.

- **Ledger, read before the request.**
  - The ledger held exactly 85 claims: the 78 frozen by AD-57, plus 7 P14G claims.
  - The eighth P14G claim (86) was unused, and the 87th attempt, the protected reserve, was untouched.
- **Budget.**
  - The P14G ledger is closed at exactly 7.
  - A P14H ledger (`.p14h-budget`) allows 8 claims, combined 86–93, under a combined ceiling of 94. The 94th attempt is the protected reserve.
  - P14H claims require every earlier ledger exactly as recorded.
  - Development dispatch spends only P14H claims (`MORPH_P14H_AUTHORIZED=yes`), and earlier phase flags no longer dispatch.
  - A packaged build given an operator benchmark ledger spends the same P14H ledger.
- **Workflows,** run in order. One run each; a workflow starts only while at least 3 claims remain.
  1. **A multi-tab comparison with source images:** Wikipedia "Jupiter" and "Saturn" in a workspace.
  2. **A collection where price, ranking and sampling matter:** IKEA sofas.
  3. **An unfamiliar page, chosen by the owner:** a BBC Good Food recipe page.
  - The Kyoto pair (AD-57) is reused, not rerun.
- **Rules.**
  - The approved promotional-free models only: Flash for analysis and Neon for generation (AD-54).
  - Every attempt counts, including the one bounded repair. There is no paid model, BYOK, provider switch, fallback or implicit retry.
  - Stop on any authentication, billing, quota or promotional-eligibility refusal.
  - Results are reported as they are, including failures.
- **Outcome.** All 8 claims were spent; the ledger is at 93 of 94, with the reserve untouched.
  - Compare completed (3 claims).
  - IKEA was lost to a harness defect (2 claims, no result recorded).
  - The recipe failed validation, with no claim left for its generation repair (3 claims).
  - There were no provider refusals. The P14H ledger is closed, and no further dispatch is authorized.

## Change control

A proposal requires an ID, problem/evidence, options, selected outcome, owner/orchestrator approval, impacted contracts and migration/test plan. Record the approved decision before implementing. Agents cannot approve their own proposal. Schedules do not amend this document. Implementation is authorized only by recorded decisions (currently AD-58 for the Phase 14H quality gate; AD-59 governs development dispatch). Phase 0 decision register: docs/decisions/OPEN_ITEMS.md. Candidate versions and the pending experiments: docs/decisions/COMPATIBILITY.md (candidates, not locked).
