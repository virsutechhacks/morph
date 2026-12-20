# Phase 14E handoff · 20 December 2026

**P14E (premium browser experience and interaction design) is implemented under AD-52 and verified offline and by deterministic replay in the real application, with no Gateway use. Awaiting architect visual acceptance. Next authorized action: none.**

Remain on `phase-7-context`. No push, merge, amendment, dependency change, landing page or Phase 15 work. Phase 14D live acceptance remains PARTIAL (see the [Phase 14D report](../engineering/P14D_REPORT.md)).

[Phase 14E report](../engineering/P14E_REPORT.md) · [Registry](../tasks/REGISTRY.md) · [Decision AD-52](../decisions/LOCK.md) · [Before](../design/screenshots/p14e/before/) · [After](../design/screenshots/p14e/after/)

## Done

- The Apple design skill (1.2.3) workflow was followed, with 15 HIG references opened. The audit, tokens, contrast table and trade-offs are in the report.
- **Shell:**
  - a unified tinted frame with an inset 14 px canvas (native view radius 14);
  - a redesigned sidebar and tab rows, with reorder motion;
  - the toolbar and address field, and the Original/Morph signature control with compact Stop;
  - the appearance popover with per-space palettes, custom colour, gradient, intensity and reset;
  - the one-row Refine composer;
  - palette commands, restructured Settings, the new tab page and menu-bar parity.
- **Owner decision during the phase:** Morph starts without a form after a one-time Gateway notice, stored as `browser.morph.disclosureAcknowledged` and revocable in Settings › Morph. The disclosure stays visible in the composer.
- **Defects found by tests and fixed:**
  - extreme custom colours could break focus contrast;
  - the v2 preference migration would have dropped stored settings;
  - a duplicate automatic Morph request;
  - invisible dark favicons;
  - double focus rings.
- **Checks:**
  - 562 unit tests in 49 files;
  - 80 offline Electron tests (7 new P14E tests);
  - 11 public smoke tests;
  - 4/4 real-app replay tests;
  - 6/6 capture tests;
  - 4 packaged tests on a rebuilt unsigned app;
  - production audit clean;
  - typecheck clean and lint warnings only.

## Preserve

- Ignored ledger markers under `apps/api/`: P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7 and P14D 6, for 42/43. The protected attempt is unused. No calls were made in P14E.
- Never copy or commit credentials. The credential field stays masked.
- The `MORPH_REPLAY_FILE` and `MORPH_MEDIA_TRACE` development hooks exist only in unpackaged builds.
- The Phase 14D archive `apps/desktop/release/MORPH-Phase14D-macOS-arm64.zip` predates P14E. `release/mac-arm64/MORPH.app` was rebuilt unsigned for the packaged tests.

## Decisions required (OPEN_ITEMS 40, then 39)

1. Architect visual acceptance of the P14E shell.
2. Whether to move the Refine and spaces rows off the bottom edge (an HIG trade-off).
3. Whether to tint Settings and the palette with the active space.
4. A bounded live allowance to confirm the no-form Morph start and generated quality (also covers the Phase 14D Pluto rerun).
