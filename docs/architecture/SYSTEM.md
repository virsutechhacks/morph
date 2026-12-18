# MORPH — system architecture v1.0

## Product contract

MORPH is an Electron/Chromium browser, with Original View (real webpage), Morph View (live generated interface grounded in one page), and Workspace View (generated interface grounded in selected tabs). On an eligible public page the user can invoke Morph manually, or opt into automatic transformation. Results preserve sources, interactivity, uncertainty and original navigation. Unsupported functionality stays in Original View; no universal compatibility claim.

## System topology

- **Trusted desktop shell (Next.js/React/TypeScript):** browser chrome, sidebar & tab organization, command palette, original/Morph toggle, workspace source chooser, loading/error/permission states, generated runtime and design system.
- **Electron main:** windows, Tab Manager, session partitions, navigation, WebContentsView lifecycle and native view geometry, IPC authorization, capture coordination, application permissions and persistence access. The sole authority for live tab identity and committed navigation state.
- **Remote Chromium view:** independent WebContentsView per open source tab, with sandbox and context isolation enabled and Node integration disabled. Restricted isolated capture instrumentation only, no generic privileged bridge. Remote URL navigation does not navigate the trusted frontend.
- **Page capture and graph:** extract bounded semantic page data from rendered DOM, normalize typed block/data objects, identify references/actions, track revisions and incremental changes. Worker/service boundaries avoid blocking UI or main with heavy parsing/indexing.
- **Context engine:** local SQLite repositories + FTS5; retrieval and context budgeting; exact selected source set for workspace, snapshot pinning, provenance and staleness tracking. Local context is not synonymous with model context.
- **API service:** Fastify, stateless with respect to browsing. It is a managed local backend: Electron main starts, health-checks and stops it, binding loopback only on a dynamically assigned port with a cryptographically random per-session token that every request must present (AD-08). It holds the validated context pack, the semantic intelligence service and the generative UI service, both via OpenUI Gateway behind a provider abstraction (ADR-008). It also handles abort propagation and redacted diagnostics. Keys are backend-only (AD-09): in development `apps/api/.env.local`; when packaged, a user-provided key protected by Electron `safeStorage` and passed only to the managed backend. If secure storage is unavailable, AI features are disabled rather than storing the key in plaintext. No bundled developer keys and no hosted API in initial scope.
- **OpenUI runtime:** trusted React component library, stream parser/renderer, local reactive interactions and bound dataset queries, per-generation state, validated action bridge. Source actions are resolved against main-process registry, not model-specified executable selectors.

Flow: actual Chromium web page → isolated extraction → semantic graph → versioned local context/index → selected retrieval pack → Gateway semantic intent/evidence plan → validation → OpenUI Lang stream → registered React components → local typed query/action → authoritative browser/data changes. Original browsing remains available during provider failure.

## Foundation implementation notes (F00, 2026-12-18)

- The managed API runs in an Electron `utilityProcess` (Electron's embedded Node 24), so no separate Node runtime ships. Main sends the per-session token, and in packaged builds the safeStorage-decrypted key, over the parent port, never through env, argv or logs. The token and port never reach the renderer.
- App protocol `morph-app://ui/` serves the static export from an allowlisted root. It rejects traversal, dotfiles and unknown extensions. The strict CSP uses SHA-256 hashes of Next's inline scripts, generated at build. Development uses the Next dev server on `127.0.0.1:3000` with a dev-only CSP.
- Custom-scheme origins are compared on `protocol + host`, because WHATWG `URL.origin` is `"null"` for non-special schemes.
- Theme preference is owned by main and stored in a validated `userData/preferences.json` until packages/persistence provides the SQLite `preferences` repository (AD-34).

## Browser core implementation notes (F01–F03, 2026-12-18)

- **Ownership.** `packages/browser-core` holds the pure `BrowserModel`, with no Electron: spaces, tabs, favorites, recent sites, the closed-tab stack, navigation-input resolution and lifecycle guards. `apps/desktop` `BrowserController` owns one `WebContentsView` per loaded tab, attaches only the active tab's view, and publishes revisioned snapshots. The renderer Zustand store mirrors those snapshots, ignoring older revisions, and keeps only local UI state: overlays, focus requests, rename and sidebar peek. Every browser change is a validated `browser:execute` command. There is no second authoritative store.
- **IPC.** Channels are listed in `packages/contracts/src/ipc.ts`:
  - `browser:get-state`, `browser:execute` (a discriminated union of narrow commands), `view:set-bounds`, `view:set-overlays`, `view:capture-backdrop`;
  - `menu:tab|space|favorite` (native context menus), `preferences:get|set`;
  - events `browser:state-changed`, `preferences:changed`, `ui:command`.
    Every handler validates the sender and the Zod payload, and returns a typed Result. There is no channel that runs arbitrary JavaScript.
- **Website views.** Views use `persist:morph-browsing`, a session separate from the trusted UI. They are sandboxed and context-isolated, with no Node, no preload, `webSecurity` on, `<webview>` blocked, no drag-drop navigation and safe dialogs.
  - Permissions: only fullscreen, sanitized clipboard writes and pointer lock are granted. Devices and display capture are denied. Downloads are cancelled with a tab notice.
  - Navigation: main frames navigate only to http/https. `will-navigate` and `will-redirect` block other schemes with a tab notice, and Chromium itself refuses `file:` links from web pages. Certificate errors are never bypassed.
  - New windows open as tabs after their opener, at most 3 per 10 s per tab.
  - User agent: the Electron and app tokens are stripped.
- **Lifecycle guards.** `BrowserModel.applyLifecycle` rejects:
  - events from a replaced webContents (stale-source);
  - events for unknown tabs;
  - favicons for an older document (stale-document);
  - load failures for a superseded URL.
    A committed document gets a new `pageInstanceId`. A SPA route increments `navigationEpoch`, but a fragment-only change does not.
- **Geometry and layering.** The renderer measures the canvas (ResizeObserver, window resize and sidebar transitions, rAF-coalesced). Main clamps the bounds to the window, insets 1 px for the border and applies radius 11. Any shell overlay detaches the view. Before detaching, the shell paints a still frame from `view:capture-backdrop`. Background tabs keep their live webContents, so switching never reloads. Closing a tab or window destroys its webContents.
- **Favicons.** Main fetches favicons through the browsing session and normalizes them to small PNG or SVG data URLs, because the trusted CSP forbids remote images. ICO is decoded by a bounds-checked TypeScript decoder (`apps/desktop/src/browser/ico.ts`), since `nativeImage` cannot read it.
- **Persistence (AD-34).** Data is written atomically with mode 600, and corrupt files are quarantined to `.corrupt`.
  - `userData/preferences.json` (v2: theme, sidebar, search engine, startup restore; migrates from v1).
  - `userData/browser-session.json` (v1: spaces, tab id/url/title/favicon/pinned, favorites, recent sites).
  - Page content, form data and credentials are never written. On restore only the active tab loads; others stay `unloaded` until selected.
- **Shortcuts.** Browser shortcuts are application-menu accelerators, so they take precedence over pages as in other macOS browsers. ⌘K is listed in the menu but not registered: a focused web app keeps it, and the shell handles it when the trusted UI has focus.

## Next.js/Electron split

Next App Router is an actual frontend application at apps/browser-ui, using client components for IPC, UI state and browser-dependent APIs. Lock static export for release and compile to out; Electron packages those assets. Development uses Next dev on controlled loopback. Register a dedicated standard/secure app protocol before Electron ready; map only normalized allowlisted files from the export root and enforce CSP; reject traversal or unexpected protocols. Do not bypass CSP. Static routes only; browser URLs are application state, not Next routes. Do not use Server Actions, runtime-request route handlers, SSR cookie/session handling, default server image optimization, ISR or backend-dependent Next middleware. The separate Fastify backend remains unchanged. No Vite or dual frontend build systems. A packaged smoke test must work with no Next server running.

Main lays out the native WebContentsView only inside the website canvas. Sidebar/top controls remain visible. Original mode attaches the active source view; Morph and Workspace modes hide/detach the view from the window but preserve its live WebContents while appropriate. Avoid duplicate page loads or separate session copies. For shell overlays that need to cover the native view, explicitly adjust/hide that view and restore it, or use an approved separate trusted overlay; DOM stacking alone is not sufficient. Main validates zoom/resize bounds and releases resources on close.

## Tab lifecycle and concurrency

Stable tabId; new pageInstanceId on committed document navigation; increment navigationEpoch on new relevant navigation/routes (distinguish hash anchors and meaningful SPA routes); monotonic captureRevision and generationId. Only Electron main creates or commits authoritative tab lifecycle state. Renderer mirrors via validated snapshot/events. Preserve tab order/active selection, view mode, last valid generation, local filters, source URL/title/history and runtime state. Chromium owns actual navigation history. Background tab switching attaches/detaches without requesting AI. Tab transitions: created, loading, ready, failed, closing/closed; optional later resource suspension is explicit and must protect forms/active downloads. Closing destroys associated browser resources and cancels work. Use one persistent Chromium partition for ordinary tabs; separate ephemeral private partition with no page-context persistence or AI by default. Do not access or copy session authentication values into context.

On each generation, capture tabId, pageInstanceId, navigationEpoch, captureRevision, generationId and intent/scope. Abort superseded requests and propagate cancellation to providers when supported. A completion may update only the matching active generation context; never overwrite a different document/tab. For page updates during a generation, either mark snapshot-based results outdated or reject after epoch mismatch. Closing a selected tab does not silently substitute another source; a saved workspace may retain a user-saved immutable snapshot marked closed/stale.

## Semantic Page Graph algorithm

1. Start with the actual rendered document; extract main-frame semantic elements with deterministic isolated instrumentation, not raw HTML. Capture main content hierarchy, headings, paragraphs, list/repeated records, semantic tables, accessible labels, links, image references/alt text and structured metadata, bounded by configurable budgets. Keep navigation separately. Respect frame boundaries and site restrictions; exclude credential forms, values of private inputs, passwords, auth tokens, hidden sensitive nodes, scripts, styles and irrelevant markup. No arbitrary model-directed browser scripts. Optional CDP/accessibility adapter requires existing approved contract, never a bypass of a website access restriction.
2. Normalize Unicode/whitespace and relative URLs; use canonicalized identity for deduplication without changing the actual URL or meaningful query parameters. Group related elements into semantic blocks, rows and records; retain units, currency, headings and source anchors. Preserve qualifications.
3. Construct logical graph: document/section/block/entity/dataset/source-link and action-candidate relationships. Identity consists of page instance, semantic address, stable record ID when available and content fingerprint. Use content hash to distinguish edits from duplicates. Do not assume raw DOM node IDs persist across navigation.
4. Keep revisioned source references (source ID, actual URL, page instance/revision, section locator and excerpt/record identity, captured time). Model may reference only supplied IDs; verify factual claims against evidence rather than treating structured output as truth. Preserve quantities/units; deterministic calculation/normalization when possible. Unavailable figures remain unavailable.
5. Version all accepted batches and index useful normalized blocks in local FTS5. Never load entire DOM or all open tabs into an LLM. Detect content coverage; return partial/unknown rather than inventing a complete dataset.

## Page capture implementation notes (Phase 5, AD-42, 2026-12-18)

- **Packages.** `packages/capture-engine` holds the extractor, eligibility policies and the capture service. `packages/page-graph` holds normalization, redaction, graph building, evidence identity, diffing and source references. Shared schemas live in `packages/contracts` (`capture.ts` for the raw capture, `page-graph.ts` for the graph, outcomes and source references). Neither package has site-specific code.
- **Extraction.** Electron main runs one fixed, application-owned script in isolated world 1001 of the tab's own `WebContentsView` (`executeJavaScriptInIsolatedWorld`). The script is built once from the extractor function and fixed options; nothing in it comes from a page, a user or a model. The isolated world shares the DOM but not page JavaScript, so page code cannot alter the extractor, and a strict page CSP does not block it. There is no webpage preload.
- **What is read.** The composed tree, including open shadow roots and slots, in document order. Output: headings, paragraphs, quotes, ordered, unordered and definition lists, data tables, code blocks, images with alt text and captions, and repeated records, each with its region (main, header, navigation, complementary, footer, overlay) and a source anchor. Records are found from periodic sibling structure (class or tag signatures, periods 1–3, at least 3 units), so cards, list rows and paired table rows are all handled. Navigation is kept apart as links.
- **What is never read.** Content that is not rendered (display none, visibility hidden, zero opacity, clipped, offscreen, collapsed), scripts, styles, templates, noscript, form controls and their values, editable regions, hidden inputs, cookies, storage and request headers. Pages with visible credential, one-time-code or payment fields, signs of a signed-in session (same-site sign-out links or controls), or a `noai` robots directive are withheld before any content is read. Credential-shaped text in the content is redacted. Text that reads like instructions to an AI is kept as data and flagged.
- **Eligibility.** Three layers, all required, and any uncertainty denies:
  - URL: https only; no credentials or sensitive parameters in the URL; no private, local or single-label hosts.
  - Network: `NetworkOriginTracker` observes main-frame responses in the browsing session (peer address class, Authorization header, status) and ties them to the document that commits. Same-document navigations keep their document's facts. A document with no observed response, a private or loopback peer, an authenticated request or a 401/407 is refused.
  - Document: the signals listed above, and HTML only.
- **Identity and races.** Each capture records tabId, pageInstanceId, navigationEpoch, a per-tab monotonic captureRevision, a captureId and the capture time. The service rejects a result as `capture.stale` if the page instance, navigation epoch or URL changed during capture, or if a newer capture of the tab superseded it. Evidence ids (`ev_`) derive from the page instance, the canonical URL, the semantic address and the content. They are stable across recaptures of an unchanged document and unique within an app session (OPEN_ITEMS C26).
- **Budget.** 500 ms per capture end to end. The extractor stops itself at 300 ms and reports `time` as a partial-coverage reason. The service abandons a script still running 440 ms after the request (`capture.timeout`) and rejects any capture whose total exceeds the budget. Every size limit reached (`captureLimits` in contracts) is reported as a partial-coverage reason, and unsupported content (frames, canvas, video, audio, embeds, graphics) is counted.
- **Validation and lifetime.** The raw result is parsed and validated against `rawCaptureSchema`, built into a graph and validated against `pageGraphSchema` before it leaves the service. The service keeps the last graph per tab for diffing, in memory only: at most 8 graphs, released when the tab closes or shows a different document. Nothing is persisted.
- **Surface.** One typed IPC request, `capture:page {tabId, pageInstanceId}`. It is available in development builds only until the F04 surfaces that consume graphs are authorized, and packaged builds answer `capture.unavailable`. Loopback fixtures can be captured only when an unpackaged run sets `MORPH_CAPTURE_ALLOW_LOOPBACK=1`. The development-only Page Graph Inspector (View menu, Alt+Cmd+G) docks beside the canvas and shows one capture of the active tab.
- **Not implemented in Phase 5.** Mutation-driven incremental capture, load more and infinite scroll, persistence, ranking, AI and OpenUI. Graph building runs in Electron main within the budget (measured 1–35 ms on real pages, up to 49,000 elements); moving it to a worker is open if heavier processing is added.

## Infinite scroll and virtualized lists

MutationObserver or approved isolated capture notification batches relevant changes with initial 500 ms debounce; compare normalized record keys and content fingerprints. Append new entities; update changed records with revisions. Record content before virtualized DOM removal; loss of visibility is not deletion of captured facts. Track observed count, available coverage, last capture and end/unknown state. Capture only already-loaded content unless user requests Load more. Load more uses the registered supported next link or bounded scroll on the source page; initial centralized budget 3 scroll operations, 10 seconds, 100 new records per request. Stop on no progress, end, navigation, cancellation, security denial, failure or limit. Never silently bypass CAPTCHA, paywall, auth restriction, or infinitely scroll. If source cannot load while hidden or controls are unsupported, offer return to Original View. Store deterministic dataset updates and refresh local queries, preserving filters and scroll/selection when possible. No need for full AI layout regeneration per appended batch.

## Multi-tab context and ranking

Default request scope = active tab only. Workspace scope = explicitly selected tab IDs and revisioned snapshot IDs; the user sees exact source set. Page context remains local and is not automatically sent. User intent plus normalized page type/heading/entity terms queries SQLite FTS5. Rank relevant chunks by lexical relevance, structural importance, recency only where useful and per-source coverage. Use stable deterministic tie-breaking; deduplicate by source/record/content keys. Assemble a bounded pack with objective, source metadata, evidence IDs and selected content (initial budget targets: 12k tokens normally, max 24k unless explicitly tuned). Preserve table rows, required qualifiers and source diversity. Mark truncation, missing data, contradictory values, currency/unit mismatch and capture freshness. Multiple tabs may visit same URL with different document instances; they must not share live generation state. Cache by scope/revision fingerprint + normalized intent + analysis/generator/library schema versions + model. Clear cache when any relevant identity changes; never cross private vs ordinary context. Cache results locally; persisted snapshots are opt-in/saved or governed ordinary retention, and must be clearable. Private data is ephemeral and excluded from free-model requests.

## AI orchestration

- Provider (ADR-008): OpenUI Gateway only, server-side in apps/api with `THESYS_API_KEY`. Two separate logical services share one provider adapter: (1) semantic intelligence service: page analysis, intent planning and multi-tab reasoning, producing a validated plan with no OpenUI system prompt; (2) generative UI service: OpenUI Lang generation with the `cloud: true` system prompt derived from the registered library. Each service has its own model configuration (`MORPH_ANALYSIS_MODEL`, `MORPH_GENERATION_MODEL`; backend-only, AD-12), timeout, budget and error mapping. Page analysis, intent planning and relevant reasoning are combined into one semantic request where appropriate (AD-13). Plans are Zod-validated, with at most one bounded repair attempt (AD-16). Gateway-hosted web and image search are disabled (AD-19). Initial model candidates are listed in AD-14 and are unverified. Gateway error `type` values (for example `limit_exceeded`, `promotion_blocked`) map to typed, user-visible failures, and Original View stays available. The adapter boundary allows a later provider change only through change control.
- One composite generation request with scope ID and versioned context pack (typed, size-limited, authorized), SSE events for analysis progress, UI chunks, completion/error/cancellation. The semantic intelligence service (Gateway; structured-output support per model is unverified, so the API validates the plan with Zod regardless) returns intent, page kind, entities, evidence references, normalized comparisons, capability needs, candidate actions and missing/uncertain evidence; validate referenced IDs and semantic rules. Never allow the model to decide permission or generate actual website execution code. Use trusted prompt instructions; treat webpage text as untrusted data only.
- OpenUI receives validated plan + relevant data + registered component contracts and trusted system prompt. Stream OpenUI Lang into the runtime. Validate parser output and schema/layout; malformed streams preserve last valid UI or safe fallback. Keep raw source, program, model/library versions, capture revision and generation state separately. Do not hardcode site layouts or select from three predefined dashboards; model composes reusable components.
- Reactive state and local queries support sorting, filtering, tabs, selection, chart interaction, calculations and data refresh without re-invoking models. New objective requires analysis and regeneration. Structural edits use validated merge path when appropriate; the current Gateway-managed prompt does not support custom edit mode equivalently, so use full safe regeneration with state rehydration first or separately approved direct-backend patch path. Never merge unvalidated patches or claim local refresh is an LLM-generated structural edit.
- Free models only (AD-15): no paid fallback or BYOK. Free-model request data may be used for training, so only eligible public-page content is sent (AD-18). Sensitive, private and authenticated content is excluded, and the user gets disclosure and control. No private inbox, credentials or files. Model configuration centralized, rate limits/cost caps/cancellation respected. No automatic retries on policy denials; bounded retries for transient transport failures. Do not send raw HTML, all tabs, or unbounded context. No fabricated operational results.

## Action engine

OpenUI buttons emit typed action requests with generation ID, source reference, scope, target identity and validated parameters. Main checks current navigation/capture epoch, source ownership, action allowlist, scheme/origin, stale targets, permission and actual user gesture. Local sort/filter/selection happens in runtime. Safe real actions: open extracted link, switch selected source tab, reveal source, browser navigation and bounded load more. Revalidate against actual source data before navigation. No arbitrary URL or model-produced selector/script; no executing consequential auto actions. Future write-back uses explicit authorized integration, per-action semantics and confirmation; outside current authorization. Return actual success/failure, not model claims.

## Persistence model

SQLite: tabs, page_snapshots, content_blocks, source_references, datasets, workspaces, workspace_sources, generations, generation_state, preferences, content_search (FTS5), plus schema migration history. Logical model only until approved concrete contracts. Browser cookies/history owned by Chromium; no separate credential store or replicated auth tokens. Local persistence uses a serialized repository/worker boundary for thread safety; migration tests and user clear/delete path. Tab closure cancels live work; saved workspaces can retain explicit snapshots. Privacy and retention settings visible to user. No raw sensitive telemetry.

## Repository plan (future, not created by this pack)

morph/

- apps/desktop: Electron main, secure preload bridges, platform & packaging configs
- apps/browser-ui: Next App Router, client shell, routes/settings and generated UI integration
- apps/api: Fastify entry, authenticated generation API and provider configuration
- packages/contracts: shared types, Zod schemas, IPC and stream events
- packages/browser-core: tab/navigation/domain state logic (no React)
- packages/capture-engine: isolated extraction and incremental capture domain
- packages/page-graph: normalization, graph, evidence and datasets
- packages/context-engine: ranking/packing and workspace source policies
- packages/persistence: SQLite migrations/repositories/index
- packages/ai-orchestrator: Gateway provider adapter, semantic intelligence and generative UI services, orchestration, cancellation
- packages/openui-library: governed component contracts and components
- packages/openui-runtime: validated streaming/state/query integration
- packages/action-engine: typed action policies and validation
- packages/design-system: tokens, reusable primitives, visual motion rules
- docs: architecture, decisions, contracts, tasks, engineering, handoffs
- tests: fixtures, integration, e2e
- AGENTS.md, CLAUDE.md, GEMINI.md, README.md, .env.example (future configuration file without secrets)

## Reference documentation

- Electron WebContentsView: https://www.electronjs.org/docs/latest/api/web-contents-view
- Electron security: https://www.electronjs.org/docs/latest/tutorial/security
- Electron sessions: https://www.electronjs.org/docs/latest/api/session
- Electron protocol: https://www.electronjs.org/docs/latest/api/protocol/
- Next static exports: https://nextjs.org/docs/app/guides/static-exports
- OpenUI Gateway: https://www.openui.com/docs/gateway
- OpenUI Gateway models: https://www.openui.com/cloud/gateway/models
- OpenUI renderer: https://www.openui.com/docs/openui-lang/renderer
- OpenUI runtime architecture: https://www.openui.com/docs/openui-lang/architecture
- OpenUI incremental editing: https://www.openui.com/docs/openui-lang/incremental-editing
- OpenUI Gateway pricing/free-model data conditions: https://www.openui.com/docs/gateway/pricing-credits
