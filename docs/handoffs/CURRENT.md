# Phase 9 parser compatibility handoff, 2026-12-19

**P9 and manual F04 passed live verification and await architect review.** C31 records the owner's parser recovery instruction. [Report and commands](../engineering/P9_MORPH.md) · [Decision](../decisions/OPEN_ITEMS.md) · [Registry](../tasks/REGISTRY.md)

## Evidence

The controlled synthetic Hydrogen response began with an OpenUI content marker. The previous validator rejected the marker at line 1, column 1. The official parser accepted seven statements with no errors. Repeated offline replay of the original content chunks passed after the correction. The restricted temporary response and scripts were removed. No raw responses were committed. The discarded C30 responses cannot be independently classified.

The production app opened Hacker News with a fresh isolated profile. Flash produced a verified plan and Hydrogen generated the interface on its first attempt. The official Renderer received four validated previews. The first component was visible after 19.138 s and completion took 19.813 s. All 8 bindings and 7 cited values matched the pinned capture. Search, sort, filtering, citation inspection, source navigation and same-document Original/Morph switching passed.

[Original](../design/screenshots/p9-parser/news-original.png) · [Light](../design/screenshots/p9-parser/news-light.png) · [Dark](../design/screenshots/p9-parser/news-dark.png) · [Narrow](../design/screenshots/p9-parser/news-narrow.png) · [Source inspection](../design/screenshots/p9-parser/news-source.png)

The selected pack was truncated to three records. The list showed two linked stories, so the links-only filter retained both. Generic labels and repeated separators make records dense. The generated LoadMore and separate OpenSource shortcut were not clicked in the live run. The offline suite covers their renderer and command paths. Auto Morph, multi-tab AI and packaged key entry remain deferred.

## Ledger and execution boundary

Preserve the ignored empty markers in `apps/api/.p8-budget/` (1–3) and `apps/api/.p9-budget/` (1–11). C31 used P9 slot 9 for the synthetic diagnostic, 10 for live analysis and 11 for generation. Combined use is **14/16** with the unused repair and one protected request. Both authorization flags were verified off. No implicit retries, BYOK, paid fallback or credential exposure. No additional dispatch is authorized.

## Repository and checks

The local branch `phase-7-context` started clean at `c0c3cff`. Commit `1660b47` records C31 and the expanded restart-safe ledger. Commit `73d5eef` applies the official parser and adds compatibility, streaming and security regressions. This documentation commit records the live result, captures, architecture, decisions, registry and handoff. No dependency change, history rewrite, push or Phase 10 work.

The unsigned macOS arm64 package, build, typecheck, lint, 363 unit and integration tests, and 63 offline Electron checks passed. The offline suite skipped 16 opt-in tests. The separately authorized live test passed. See the report for exact commands and measurements.

**Next authorized action is none.** Stop at the Phase 9 boundary.
