# Phase 14D handoff · 20 December 2026

**P14D implemented under AD-51. The owner's Phase 14D amendment (premium loading and experience quality) is implemented and verified through deterministic replay in the real application, with no Gateway use. Live acceptance is partial. Awaiting architect review of the actual generated interfaces. Next authorized action: none.** Remain on `phase-7-context`. Started clean at `f59866b`. No push, merge, amendment, dependency change or Phase 15 work.

[Phase 14D report](../engineering/P14D_REPORT.md) · [Registry](../tasks/REGISTRY.md) · [Decision AD-51](../decisions/LOCK.md) · [Live screenshots](../design/screenshots/p14d-live/) · [Fixture gallery](../design/screenshots/p14d-fixtures/) · [Replay screenshots](../design/screenshots/p14d-replay/)

## Done

- Root causes recorded first (report section 1):
  - images dropped at evidence projection;
  - a 4-record pack with no introduction, because the budget was spent on local reference metadata;
  - alias-only components and enum labels that made synthesis impossible;
  - weak examples.
- Media capture, evidence `media`, the trusted registry and the isolated main-process resolver (`morph:media`).
- Requirement-aware pack v2 measured on model-visible bytes. Plan v2 (`semantic-v3`).
- `morph-v3` (16 new definitions) with a synthesized-text validator. `morph-design-v2` with validated examples and rule-specific repair feedback.
- P14D ledger. Same-plan generation benchmark with side-by-side display.
- On the real articles: Photosynthesis went from 4 records to 18 (introduction, stages overview, 4 images, all requirements matched); Pluto from 6 to 22.
- Live:
  - Claim 1 found a main plan-verification defect (fixed).
  - Claims 2–4 completed Photosynthesis. Hydrogen and Neon were both valid. Neon had no fidelity error found, was faster (16.4 s vs 24.5 s first content) and used fewer tokens (2,081 vs 4,969 output). Hydrogen made three paraphrase errors.
  - Claims 5–6 (Pluto, Neon) failed in generation. The cause was not captured; the harness now persists diagnostics.
- Checks:
  - build, typecheck, lint;
  - 521 unit tests in 46 files;
  - 74 offline Electron checks;
  - 11 public smoke checks;
  - 4 packaged checks on an independent extraction;
  - production audit clean.

## Amendment (report section 11)

- Root causes:
  - the pipeline dashboard in the reading area;
  - no previews for single-statement programs (the validator blanked incomplete statements);
  - the image failure, which was WebP negotiation (the fix is now verified on the real host and Electron session), plus transient failures cached permanently;
  - labelled callout cards, chip citations, a repeated table header row and duplicated column, empty card columns and letterboxed frames.
- Changes:
  - a content-aware skeleton with remembered (structure-only) or semantic geometry;
  - toolbar Stop with Escape;
  - a 100-second silence failure;
  - actionable failure, cancelled and stale states;
  - streaming prefix settling;
  - transient media failures are no longer cached;
  - the editorial pass;
  - the source-language rule;
  - development-only deterministic replay (`MORPH_REPLAY_FILE`) and a media trace (`MORPH_MEDIA_TRACE`), both unreachable in packaged builds.
- Checks: replay 3/3 on the real English article (13 screenshots, labelled replay), 528 unit tests in 47 files, 74 offline Electron tests, 11 public smoke tests, typecheck and lint.
- The replay program is the genuine Neon output adapted to today's pack (two removed elements and one re-cited Hero, documented in the fixture). Its plan is reconstructed.

## Preserve

- Ignored empty markers under `apps/api/`: P8 3, P9 11, P10 3, P12 7, P12V 3, P13 2, P14 7 and **P14D 6**, for **42/43**. The protected 43rd attempt is unused. No further calls are authorized. No stop marker.
- `MORPH_P14D_*` flags are process-scoped and were never written to `.env.local`.
- Live programs and evidence dumps were written to the ignored `test-results/p14d-live/`. Later Playwright runs cleared that directory. The genuine Neon Photosynthesis program survives, adapted, in `tests/fixtures/replay/photosynthesis-neon.json`.
- Never copy or commit credentials.
- Local unsigned, unnotarized arm64 archive: `apps/desktop/release/MORPH-Phase14D-macOS-arm64.zip`, 125,705,764 bytes, SHA-256 `700590d7d9d92268e3f1637a7ae44fc39354bc8fd187e64d92c7594a672f006b`, built from the Phase 14D source before the amendment; it does not include the amendment. The earlier Phase 14 archive is untouched.

## Decisions required (OPEN_ITEMS 39)

1. Neon as the production generation model.
2. A bounded new allowance to rerun Pluto.
3. Keeping model-visible pack accounting.
4. Workspace media.
5. SVG and WebP rasterization.
6. A bounded allowance for one live amendment acceptance run (Photosynthesis, then Pluto). Without it, generated quality is shown through replay only.

The live screenshots predate the post-run fixes (introduction selection, WebP `Accept`, Insight width, citation merge, narrow hero, repair feedback). Those fixes are verified offline only.
