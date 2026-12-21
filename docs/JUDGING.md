# MORPH reviewer guide

This guide links each Application-category criterion to the evidence for it: what to look at, where it is in the films, which code implements it, and how to reproduce it. Evidence carries one of four labels:

- **Live:** a real model run through the OpenUI Gateway, recorded with its full record.
- **Capture:** the real app on the real public page, with no inference.
- **Replay:** the real app on the real public page. Capture, retrieval, validation and rendering are real, but the plan comes from a recorded script. Development builds only.
- **Deterministic:** automated tests on local fixtures.

Films: [demo on YouTube](https://youtu.be/_NA7j0-l1UI) · [60 s submission](../../../releases/download/v1.0.0/MORPH_Submission_60s.mp4) · [120 s extended](../../../releases/download/v1.0.0/MORPH_Cinematic_Master_120s.mp4). Their footage sources and labels are listed in [video/deliverables/MANIFEST.md](../video/deliverables/MANIFEST.md).

## Summary

| Criterion | Demonstrated capability | Evidence | How to verify |
| --- | --- | --- | --- |
| Usefulness | Learning, trip planning, shopping and multi-source research on real public pages, inside an everyday browser | Live: [Photosynthesis](design/screenshots/p14d-live/photosynthesis-neon-light.png), [Kyoto Planner](design/showcase/p14g/b-kyoto-plan/morph.png), [IKEA](design/showcase/products/morph-light.png), [Electron + Tauri workspace](design/screenshots/p14-live/workspace-light.png) | 60 s film 0:06–0:50. Run the app with your key on the same URLs. |
| Interface fit | The interface depends on the objective: the same Kyoto page becomes an Explorer or a Planner | Live: [Explorer](design/showcase/p14g/a-kyoto-understand/morph.png) and [Planner](design/showcase/p14g/b-kyoto-plan/morph.png), with [records](design/showcase/p14g/) | 60 s film 0:17–0:35. Replay: `p14g-objectives`. |
| Polish | A complete desktop browser with themes, Spaces, loading states, source inspection, narrow layouts and a packaged macOS app | Native captures in [p14e/after](design/screenshots/p14e/after/), loading states in [p14d-replay](design/screenshots/p14d-replay/), 4/4 packaged-app tests | 60 s film 0:50–0:55. Download the app, or run `pnpm run package:dir`. |

## Usefulness

**What it does.** A webpage makes you extract, organize and keep track of information yourself. MORPH builds the interface for your task from the page's own content, and every element cites its passage.

| Workflow | Result | Evidence |
| --- | --- | --- |
| Learn (Wikipedia, Photosynthesis) | Stages, cellular sites and a "why it matters" section, with the article's own figures. Every point has a citation, and figures open with their captions. | Live: [result](design/screenshots/p14d-live/photosynthesis-neon-light.png), [cellular sites](design/screenshots/p14d-live/photosynthesis-neon-light-4.png), [figure inspect](design/screenshots/p14d-live/photosynthesis-neon-media-inspect.png) · Film 0:06–0:17 (120 s: 0:12–0:29) |
| Plan (Wikivoyage, Kyoto) | A two-day Planner you fill yourself, chosen by the model for the goal | Live generation: [result](design/showcase/p14g/b-kyoto-plan/morph.png), [record](design/showcase/p14g/b-kyoto-plan/record.json) · Recorded interaction demonstration, replayed plan: [placing and reordering](media/planner.jpg) · Film 0:27–0:35 (120 s: 0:48–0:59) |
| Shop (IKEA sofas) | Product cards with the listing's photos and prices, local search, filter and sort, and a buying guide | Live: [result](design/showcase/products/morph-light.png), [interaction](design/showcase/products/interaction.png), [record](design/showcase/products/record.json) · Film 0:47 (120 s: 1:19–1:33) |
| Research across tabs (Electron + Tauri docs) | One comparison workspace with columns named by page and an evidence panel | Live: [comparison](design/screenshots/p14-live/workspace-light.png), [evidence](design/screenshots/p14-live/workspace-evidence-light.png); also [Jupiter + Saturn](design/showcase/p14h/compare-jupiter-saturn/workspace.png) · Film 0:35–0:47 (120 s: 0:59–1:19) |
| Everyday browsing | Tabs, Spaces and Original/Morph per tab; results are reused for the session | [Phase 14E captures](design/screenshots/p14e/after/) · P14G: 10 objective switches cost 0 requests ([record](design/showcase/p14g/a-kyoto-understand/switches.json)) |

More live results with full records: [MDN](design/showcase/mdn/), [arXiv](design/showcase/arxiv/), [GitHub issues](design/showcase/github/corrected/) ([manifest](design/showcase/MANIFEST.md)).

## Interface fit

**The answer is the screen, not a chat reply.** MORPH has no chat transcript. The model returns an OpenUI Lang program, which MORPH validates and renders as the page's new interface.

- **The same page, two goals.** On `en.wikivoyage.org/wiki/Kyoto`, "understand" produced an **Explorer** (a district navigator, landmarks and a gallery). "Organize a two-day visit" produced a **Planner** chosen by the model ([records](design/showcase/p14g/)). See [media/kyoto-intents.jpg](media/kyoto-intents.jpg).
- **Interactions you can perform.** In the Planner, Day buttons place items and arrows reorder them. Clear plan resets the board and Undo clear restores it, and every item keeps its citation. In shopping, search, filter and sort run locally on the captured collection. In a workspace, you can search, filter and sort within each source, switch source tabs and open the evidence panel. Any citation opens its source passage.
- **Grounding.** The Planner shows no times, distances or opening hours that the page does not state. A category such as "Temples and Parks" becomes a "Good to know" note, not a placeable item ([P14H §2](engineering/P14H_REPORT.md)).
- **Code.** [Component library](../packages/openui-library/src/library.tsx) (44 registered OpenUI components) · [Planner and Explorer](../packages/openui-library/src/experience.tsx) · [validation](../packages/openui-runtime/src/validate.ts) · [renderer](../packages/openui-runtime/src/renderer.tsx).
- **Reproduce** (replay, no inference; requires `pnpm build` and network):

  ```bash
  MORPH_PUBLIC_COMPAT=1 pnpm exec playwright test tests/e2e/p14g-objectives.spec.ts
  ```

  It opens the real Kyoto page, builds both interfaces, then places, reorders, clears and undoes items in the Planner.

## Polish

| Aspect | Evidence |
| --- | --- |
| Complete browser: tabs, pinned tabs, Spaces, new tab page, settings | [03-tabs-pinned-favorites](design/screenshots/p14e/after/03-tabs-pinned-favorites.png), [11-new-tab](design/screenshots/p14e/after/11-new-tab.png), [12-settings](design/screenshots/p14e/after/12-settings.png) |
| Themes, gradients, light and dark | [06 lavender](design/screenshots/p14e/after/06-theme-lavender-light.png), [07 sage dark](design/screenshots/p14e/after/07-theme-sage-dark.png), [08 ocean gradient](design/screenshots/p14e/after/08-theme-ocean-gradient-light.png), [09 sand dark](design/screenshots/p14e/after/09-theme-sand-dark.png) |
| Command palette, collapsed sidebar | [10](design/screenshots/p14e/after/10-command-palette.png), [13](design/screenshots/p14e/after/13-sidebar-collapsed.png) |
| Skeleton loading, progressive rendering, cancel and failure states | Replay: [skeleton](design/screenshots/p14d-replay/replay-1-skeleton-light.png), [plan skeleton](design/screenshots/p14d-replay/replay-2-skeleton-plan-light.png), [streaming](design/screenshots/p14d-replay/replay-3-streaming-light.png), [cancelled](design/screenshots/p14d-replay/replay-12-cancelled-dark.png), [failed](design/screenshots/p14d-replay/replay-13-failed-light.png) |
| Preserved page imagery | Live: [Photosynthesis figures](design/screenshots/p14d-live/photosynthesis-neon-light.png), [Kyoto](design/showcase/p14g/a-kyoto-understand/morph.png), [IKEA photos](design/showcase/products/morph-light.png) |
| Source inspection | [17-source-inspection](design/screenshots/p14e/after/17-source-inspection.png), [workspace evidence](design/screenshots/p14-live/workspace-evidence-light.png) |
| Responsive layouts | [1024×768](design/screenshots/p14e/after/19-size-1024x768.png), [820×700](design/screenshots/p14e/after/19-size-820x700.png), [narrow result](design/screenshots/p14d-replay/replay-10-result-narrow-light.png) |
| Original/Morph switching and state | E2E suites `p14g-state` and `p14h-state` (switching, navigation and objective changes during generation) |
| A working macOS app | Ad-hoc signed release build (`codesign --verify --deep --strict` passes on the downloaded v1.0.0 ZIP). Fresh `pnpm run package:dir` build, 21 Dec 2026: 4 of 4 packaged tests pass, including "the packaged application bundles no credentials, ledgers or diagnostics" |
| Performance (measured, Phase 14H §5) | Tab switch median 3 ms. 800 streamed records render with a largest frame gap of 19 ms. First content in a live run takes 14–17 s. |

## Verify the engineering

```bash
pnpm install && pnpm run setup:electron
pnpm run build
pnpm test                 # 602 passed (21 Dec 2026)
pnpm run typecheck
pnpm run lint             # 0 errors
pnpm run test:e2e         # 83 passed, 0 failed, 81 skipped (21 Dec 2026)
pnpm run package:dir && pnpm exec playwright test tests/e2e/packaged.spec.ts
```

The 81 skipped tests are the opt-in suites, which a default run does not execute; they are not counted as passed. The real-page replay suites run with `MORPH_PUBLIC_COMPAT=1` (17 passed, 21 Dec 2026), and each live suite runs only when its environment variable enables it and a Gateway key is configured.

Live runs need your own Gateway key (Settings → API connection) and spend Gateway requests. The recorded live runs, including failures, are kept in full in [showcase](design/showcase/MANIFEST.md) and the [Phase 14H report](engineering/P14H_REPORT.md).

## Limitations

Current:

- **Unfamiliar page types.** Generation is less reliable on page types the component library was not tuned for. In the final live check, the BBC Good Food recipe page failed validation. MORPH does not keep a program that fails validation: it leaves the page unchanged, says why, and offers Try again and Back to original. Per-run results: [Phase 14H report §10](engineering/P14H_REPORT.md).
- **Not yet verified live.** Cited images in workspaces and the IKEA price-ranking path are implemented and covered by offline tests only.
- **Session results.** Results are reused within a session and are not saved across restarts.
- **Platform.** macOS 13 or later on Apple silicon only. The app is ad-hoc signed, not notarized by Apple.

Resolved:

- **IKEA live rerun.** It was lost to a defect in the test harness, not in MORPH, and its result was never recorded. The harness is fixed; the rerun itself has not been repeated.
- **Planner categories.** The live Kyoto Planner offered a category ("Temples and Parks") as a placeable item. A validator rule now allows only items named in their evidence to be placed, and categories become notes. The rule is covered by offline tests and has not yet run live.
