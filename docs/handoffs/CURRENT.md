# Phase 14F handoff · 20 December 2026

**The P14F real-world generation benchmark is done within the authorized ledger under AD-53. Six of nine public sites completed live, with shared pipeline fixes verified. Awaiting architect review. Next authorized action: none.**

Remain on `phase-7-context`. No push, merge, amendment, dependency change, landing page, video or Phase 15 work.

[Phase 14F report](../engineering/P14F_REPORT.md) · [Showcase manifest](../design/showcase/MANIFEST.md) · [Registry](../tasks/REGISTRY.md) · [Decision AD-53](../decisions/LOCK.md)

## Done

- **Preflight.** A zero-Gateway preflight checked the candidates. Stack Overflow (stuck loading behind a check), the Reddit permalink (deleted thread) and IMDb (CAPTCHA) were replaced. The preflight now also flags pages with password, payment or one-time-code fields (TMDB).
- **Live benchmark.** It ran in the real app with Flash 3.6 free for analysis and Neon free for generation, using automatic objectives and one run per site.
  - **Completed:** Wikipedia (87), IKEA (87), MDN (87), Wikivoyage (86), arXiv (80) and Hacker News (80).
  - **Failed:** GitHub (coverage bound; fixed, not rerun) and Reddit (structure rejection, detail uncaptured).
  - **Ineligible:** TMDB.
- **Shared fixes.**
  - Validated media redirects: TMDB posters went from 0/7 to 7/7.
  - Displayable and record-bound images.
  - Collection and code context.
  - Page-type objectives and media prefetch.
  - `morph-design-v3`.
  - Code blocks.
  - A coverage bound of 32: Hacker News and GitHub plans had been rejected twice.
  - Serial source verification: an earlier change had overflowed the persistence queue.
  - Identifier-only `parserDetail` for structure and text rejections.
- **Captures.** These are native 1440×900 window captures in `docs/design/showcase/<site>/`, each with a `record.json` (objective, models, timestamps, claims, diagnostics, tokens, program). Failed first attempts are kept as `attempt-1.*`.
- **Gates.**
  - Build, typecheck and lint (warnings only) passed.
  - 570 unit tests passed.
  - Offline E2E: 81 passed.
  - Public smoke: 11 passed.
  - Packaged: 4 passed on a rebuilt unsigned app.
  - The production audit found no known vulnerabilities.

## Preserve

- **Ledger.** The ignored markers under `apps/api/` are P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7, P14D 6 and **P14F 21** (`.p14f-budget`), for **63/65**. One P14F claim is unused, and the protected 65th attempt is unused.
- **Retained rejections.** `apps/api/.planning-diagnostics/rejections.jsonl` (mode 0600, ignored) holds the four rejected Hacker News and GitHub plans for offline replay. Never commit it.
- **Credentials.** Never copy or commit credentials.
- **Development-only hooks.** The `MORPH_REPLAY_FILE`, `MORPH_MEDIA_TRACE` and `MORPH_P14F_PACK_DIR` hooks exist only in unpackaged builds or opt-in tests.

## Decisions required (OPEN_ITEMS 41, then 40 and 39)

1. Claims to rerun GitHub and to retry Reddit or a replacement discussion site.
2. Whether sampled collections must be framed as samples, and whether product category pages should be typed `listing`.
3. Whether the browser's dark appearance should reach web content (no original page rendered dark).
4. Whether to adopt Neon as the production default generation model.
5. Architect review of the P14F results and of the P14E shell.
