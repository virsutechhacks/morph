# Frontend implementation plan — documentation only

No task is authorized yet. Treat every task as a separate instruction to an implementation agent only after owner/orchestrator authorization. Before design implementation, approve the visual direction and foundation's exact dependencies. Do not paste application code into the task prompts. Each task defines what to implement and how to verify it; agents implement the code.

## FOUNDATION (F00) — repository and frontend boundary

Objective: initialize approved pnpm layout and schema boundary; verify a compatible Next App Router static-export/Electron packaging combination, strict TS, lint and test setup. Proposed permitted paths: root manifest/workspace config, apps/browser-ui config and initial app entry, apps/desktop packaging coordination, packages/contracts and packages/design-system foundation, tests/config. Dependencies: approved version decision; no unapproved package. Acceptance: one Next frontend; no Vite; static export succeeds; development and packaged origin contract documented; renderer can render trusted shell without provider credentials. No actual application feature is represented as working unless verified. Verify typecheck, lint, static build, dependency direction; packaged smoke tested when desktop setup is authorized. Stop after this task.

## F01 — design system and shell layout

Objective: create the original premium MORPH visual system and responsive shell using approved visual tokens. Paths: packages/design-system and browser-ui shell components/layout/styles; shared contracts only if already approved. Dependencies: F00 and design approval. Requirements: sidebar, header/toolbar, uncluttered canvas, light/dark tokens, accessible focus, motion with reduced-motion support, minimum widths, native window geometry placeholders represented honestly. Acceptance: consistent design at 1280x800 and 1440x900; sidebar collapse/resize is functional; no horizontal page overflow or clipping; no proprietary UI copy; screenshot inspection light/dark and keyboard access. Verify component/unit tests and visual checks. Must not add fake browser content or mock AI in runtime.

## F02 — tab, sidebar and command interactions

Objective: create typed frontend state connection and browser chrome interactions; implement real tab lifecycle only through approved desktop commands/authoritative events. Paths: browser-ui shell/tab/sidebar/command palette, Zustand presentation store, contracts consumer; desktop/core owned by separately authorized browser-core task. Dependencies: F01 plus approved IPC contracts and actual browser-core availability for end-to-end completion. Requirements: tab creation/select/close/reorder/pin based on supported commands, new-tab display, keyboard shortcuts, accessible focus restoration, title/favicon, active tab and loading indicators. Sidebar workspace group and command search. If desktop bridge unavailable, show explicitly disconnected state and disable unsupported actions; isolated fixtures only for tests. Acceptance: real create/switch/close preserves distinct pages; real browser commands reflected accurately; active fallback after closing; unrelated tabs not sent to model; no duplicated authoritative tab store. Verify frontend unit, accessibility and desktop E2E once core available. Do not mark DONE if bridge not implemented.

## F03 — navigation and native canvas integration

Objective: tie URL/search, navigation and view geometry to real Electron main/browser lifecycle. Paths: browser-ui navigation/toolbar/canvas, contract consumers; actual native WebContentsView lifecycle implementation belongs to separately authorized desktop/browser-core work. Dependencies: F02, browser-core + secure bridge. Requirements: URL input and route validation, back/forward/reload/stop, real title/location; Chromium source viewport layout from measured canvas; main validates geometry, resizing/collapse transitions need no view overlap; modal/palette layering explicitly coordinates native view visibility; no iframe proxy or fake website previews. (Original-to-Morph switching criteria transferred to F04 by AD-38.) Acceptance: live public site, resizing and keyboard usable, native view never obscures controls, navigation state accurate, no duplicate browser instance; packaged static build without Next server. Verify Electron E2E and manual/screenshot geometry checks.

## F04 — Morph View and generated-interface presentation

Objective: present genuine OpenUI runtime output inside shell. Paths: browser-ui Morph surface, packages/openui-runtime and library (assigned ownership), existing contracts. Dependencies: F03, approved capture/context/provider/renderer contracts and actual generation path. Requirements: user-initiated Morph and explicit Auto Morph preference, eligible public page only; progressive capture, analysis, stream output, complete/cancel/error/unsupported/stale states; source references visible; local filters and interactions preserve state; no invented generation text, hardcoded website layouts, static mock outputs or auto-writing external sites. Use registered components and approved render/action engine. Acceptance (includes criteria transferred from F03 by AD-38: Original-to-Morph switching retains the same source tab/session, failure uses a clear Original fallback, same source after mode switch): real public source transformation live through OpenUI; validated source IDs; browser switching preserves generation; cancellation discards late output; fallback works; no model calls on ordinary local filter interactions. Verify integration and E2E with actual provider plus deterministic fixtures for errors/malformed streams. A screenshot is not functionality.

**F04 verification on 2026-12-19.** The manual single-tab scope under AD-45 passed [C31 live verification](../engineering/P9_MORPH.md). Four previews and a completed interface rendered in Electron. Search, filter, sort, citation inspection, source navigation and same-document switching passed. Light, dark and narrow captures are recorded in the report. Auto Morph remains deferred.

## F05 — workspace source selection UI

Objective: explicit cross-tab selection and unified generated workspace. Paths: browser-ui workspace views, contracts consumer, approved context-engine integration only if task scope authorizes it. Dependencies: F04, completed context engine, versioned scope and source-selection APIs. Requirements: user selects sources, sees exact source set and objective, requests generation; show partial/unknown/conflicting data and stale/closed sources, source link opens actual source/tab; preserve selections by workspace; no automatic unrelated-tab inclusion. Acceptance: two distinct real source pages combine into sourced workspace; unselected tab content absent from request; navigation during generation never injects new page data; source click resolves correctly; refresh does not silently overwrite cited evidence. Verify real E2E plus fail cases.

## F06 — preferences, accessibility, performance and packaging

Objective: polished usable browser settings and final frontend quality gates. Paths: browser-ui settings and approved renderer modules, design-system refinement, packaging/test configs if separately authorized. Dependencies: F01–F05 and all necessary main/service implementations. Requirements: real persistence of supported appearance and Auto Morph, clear local-context command with confirmation where necessary, privacy descriptions accurate, reduced motion and keyboard navigation, platform correct shortcuts, empty/error/unsupported states, no stale loaders, safe view fallback. Acceptance: restart restores eligible metadata/preferences, private session never persisted, clean light/dark views, packaged release launches without Next runtime server, API outage preserves normal browsing, no credentials/provider keys in packaged frontend. Verify typecheck/lint/unit/integration/E2E and packaged smoke; record actual results and known limits.

## Handoff format for each task invocation (no implementation code in prompts)

- Authorized task ID and objective.
- Read AGENTS.md, decision lock, relevant architecture/contract/design documents, registry and current handoff.
- Allowed modules/files and dependencies; inspect current repo state before edits.
- Mandatory requirements, forbidden changes, acceptance checks and tests copied from task spec.
- Stop after scope; report blockers rather than altering design; update registry and handoff; no unauthorized commits or automatic next task.

## Build sequencing rule

The frontend is designed first but cannot fake main/backend functions. Shell presentation may be built before browser-core, while actual command acceptance, Morph and workspace integration are gated on the corresponding real services. A disconnected/unsupported state is honest and testable, not a simulated success. Deadline does not change architecture or definition of done.
