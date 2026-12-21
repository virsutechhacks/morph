# MORPH

**The browser that rebuilds the web around what you want to do.**

Browsers show you pages, and you do the work: scroll, read, copy, compare, keep track. MORPH is a desktop browser that turns the page you are on into an interactive interface built for your goal. A Wikipedia article becomes a visual lesson. A travel guide becomes a trip planner. A product listing becomes a shopping view you can filter and sort. Several documentation tabs become one comparison workspace. Every element cites the page it came from, and the original is always one click away.

[![Watch the 60-second MORPH demo](docs/media/demo-poster.jpg)](https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH_Submission_60s.mp4)

**[Watch the 60-second demo](https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH_Submission_60s.mp4)** · [120-second film](https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH_Cinematic_Master_120s.mp4) · [Download for macOS (Apple silicon)](https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH-macOS-arm64.zip) · [Reviewer guide](docs/JUDGING.md)

![MORPH turning the Wikivoyage Kyoto article into an explorer of districts and sights](docs/media/hero.jpg)

## See MORPH in action

Every screenshot below is a capture of the real app. Each one is labelled live result (a real model run, recorded), page capture, or replay.

### Learn: a Wikipedia article becomes a visual lesson

![Original Photosynthesis article next to the Morph lesson](docs/media/wikipedia.jpg)

Asked to explain photosynthesis, MORPH reorganizes the article into its stages, where they happen in the cell, and why they matter. It keeps the article's own figures, and every point links back to its passage. [Film 0:06](#watch)

### Compare: several tabs become one workspace

![Workspace composer, comparison and source inspection for Electron and Tauri](docs/media/workspace.jpg)

Open Electron's and Tauri's process-model docs. Then choose exactly those two tabs and create a workspace. MORPH reads only those tabs and builds one comparison. Its columns are named by page, and related points are marked as related, not proven equivalent. An evidence panel traces every point to its source tab. [Film 0:35](#watch)

### Shop: a listing becomes products you can compare

![IKEA sofa listing next to the Morph shopping view and its local search](docs/media/ikea.jpg)

The listing's own photos and prices sit on product cards, followed by a buying guide. Search, filter and sort run on your device over the captured listing. [Film 0:47](#watch)

## One webpage. Different intentions.

MORPH does not apply a fixed redesign to a site. The interface depends on what you ask for.

![The same Kyoto page as Original, as an Explorer for "understand" and as a Planner for "plan two days"](docs/media/kyoto-intents.jpg)

| Your goal on en.wikivoyage.org/wiki/Kyoto | The interface MORPH builds |
| --- | --- |
| Understand Kyoto's districts, attractions and sites | **Explorer**: a hero image from the guide, a district navigator, landmarks and a gallery of sights |
| Organize a two-day visit | **Planner**: day lanes you fill yourself, with each place carrying its photo and citation. Categories and tips go to "Good to know" notes. Nothing is scheduled for you. |

Both are live results on the same page. Switching between the two objectives reuses each result without a new request.

![The Planner before and after arranging two days](docs/media/planner.jpg)

The Planner works. Use the Day buttons to place a temple on Day 1 and a shopping street on Day 2, and the arrows to reorder a day. Clear plan resets the board, and Undo clear brings your arrangement back. Every place keeps its citation. It states no times, distances or opening hours, because the page gives none. *These interaction captures use the real app with a replayed plan from the test harness; the live Planner is shown above.* [Film 0:17–0:35](#watch)

## Why MORPH is useful

- **Students** get the structure of a topic instead of a wall of text. They see stages, sites and figures, and can open any claim's source passage.
- **Travelers** turn a guide into their own itinerary without retyping it into a notes app.
- **Shoppers** compare the products on a listing by what matters to them, with real prices and photos.
- **Developers** compare frameworks or APIs across documentation tabs in one view, with every point traceable.

It is your everyday browser, too: you browse normally and Morph a page only when that helps. Each result is remembered per page and objective for the session, so switching back is instant.

## A complete browser

![Spaces and pinned tabs, a gradient theme, dark mode and the command palette](docs/media/browser.jpg)

- **Tabs and Spaces.** A sidebar with pinned tabs and favorites, plus Spaces you can create and rename.
- **Original / Morph.** A toolbar switch flips between the website and its Morph interface for each tab.
- **Appearance.** Light and dark modes, accent themes and gradients.
- **Keyboard.** A command palette and a collapsible sidebar.
- **Loading and states.** Skeleton loading while a page is read, then progressive rendering as the interface streams in. Cancellation and failure have their own states, and a failure offers Show Original.
- **Source inspection.** Every citation opens the exact passage it came from.
- **Workspaces.** Multi-tab workspaces live in the sidebar.
- **Layouts.** Responsive layouts down to narrow windows.

## Powered by OpenUI

OpenUI is how MORPH turns understanding into an interface. Without it there is no Morph result: the model's answer *is* an OpenUI program, and MORPH renders that program as the screen.

1. **Semantic understanding.** MORPH captures the public page, builds its page graph, and sends a compact, source-labelled context pack through the **OpenUI Gateway** to an analysis model (`google/gemini-3.6-flash-free`). The model returns a **Semantic Intent Plan**: what kind of page this is, what you are trying to do, and which evidence and interactions matter.
2. **Intent-driven composition.** A generation model (`google/gemini-4-neon-free`), also behind the OpenUI Gateway, writes **OpenUI Lang** against MORPH's component library: 27 registered components including Hero, Explorer, Planner, Process, Gallery, Ranking and Tabs. It chooses the composition that fits the plan.
3. **Validation.** The program is parsed with the official OpenUI parser, then checked against the component schemas and MORPH's grounding rules: every claim must cite captured evidence, and only allowlisted, typed actions are allowed. An invalid program gets exactly one bounded repair. MORPH never executes model-written HTML or JavaScript.
4. **Rendering.** The validated program renders through the official OpenUI React renderer (`@openuidev/react-lang`) progressively as it streams. Searching, sorting, placing and comparing then run locally, with no further requests.

Code: [library](packages/openui-library/src/library.tsx) · [validation](packages/openui-runtime/src/validate.ts) · [renderer](packages/openui-runtime/src/renderer.tsx) · [generation](packages/ai-orchestrator/src/generation.ts) · [Gateway client](packages/ai-orchestrator/src/gateway.ts) · [models](apps/api/src/config.ts)

## How it works

```mermaid
flowchart LR
  A[Public webpage] --> B[Secure capture<br/>eligible HTTPS pages only]
  B --> C[Semantic Page Graph<br/>passages, records, images]
  C --> D[Context Engine<br/>source-labelled pack]
  D --> E[Semantic Intent Plan<br/>analysis via OpenUI Gateway]
  E --> F[OpenUI Lang program<br/>generation via OpenUI Gateway]
  F --> G[Validated OpenUI<br/>schemas, citations, allowlisted actions]
  G --> H[Interactive Morph interface<br/>official OpenUI renderer]
  T[Selected tabs] --> W[Per-tab capture] --> D
```

For a workspace, each selected tab is captured separately. The Context Engine combines them into one pack whose evidence is labelled by source, and the same plan → generate → validate → render path builds the comparison. Credentials stay in the local backend: the browser UI never sees the Gateway key, and signed-in or private pages are never sent. See [SYSTEM.md](docs/architecture/SYSTEM.md) and [BOUNDARIES.md](docs/contracts/BOUNDARIES.md).

## Try MORPH

**Download.** Get `MORPH-macOS-arm64.zip` from the [v1.0.0 release](https://github.com/virsutechhacks/morph/releases/tag/v1.0.0) (macOS on Apple silicon only). The app is **unsigned and not notarized**. After unzipping, right-click MORPH.app and choose Open, or run:

```bash
xattr -dr com.apple.quarantine MORPH.app
```

**Build from source** (macOS arm64, pnpm installed; the project pins Node 24.24.0 through pnpm):

```bash
pnpm install
pnpm run setup:electron
pnpm run package:dir
open apps/desktop/release/mac-arm64/MORPH.app
```

**First Morph**

1. Open **Settings → API connection** and add your own OpenUI Gateway key. It is kept by Electron `safeStorage` and handed only to the local backend.
2. Open a public HTTPS article, for example `https://en.wikivoyage.org/wiki/Kyoto`.
3. Click **Morph** in the toolbar, type a goal such as *Help me organize a two-day visit*, and press **Morph**. A first result takes about 25–40 s; switching back to a result you have already made is instant.
4. Place items in the Planner, click a citation to inspect its source, or flip back to **Original**.

**Workspace.** Open two related pages, for example Electron's and Tauri's process-model docs. Click **New workspace from tabs** in the toolbar, select both tabs, describe what to compare, and choose **Create workspace**.

Pages with password fields, private or signed-in content, and non-HTTPS addresses are not sent, by design.

## Engineering quality

| Check | Result | Kind |
| --- | --- | --- |
| Unit tests (Vitest) | 602 passed in 54 files, 21 Dec 2026 | Deterministic |
| Typecheck · lint (Biome) | Pass · 0 errors (54 style warnings) | Deterministic |
| Electron end-to-end (Playwright) | 83 passed, 0 failed (Phase 14H) | Deterministic, local fixtures |
| Public-page replay suites | 17 tests on the real Wikipedia and Wikivoyage pages | Real capture and rendering; plan from a recorded script, no inference |
| Packaged app | 4 of 4 pass on a fresh build, 21 Dec 2026, including the check that no credentials, ledgers or diagnostics are bundled | Deterministic |
| Live Gateway runs | Recorded in [the showcase manifest](docs/design/showcase/MANIFEST.md) and the [Phase 14H report](docs/engineering/P14H_REPORT.md) | Real inference |
| Dependency audit | No known vulnerabilities in production dependencies (Phase 14H) | |

**Security boundaries.** Electron runs with context isolation and sandboxing. A loopback-only backend uses a random per-session token. The Gateway key is backend-only. Page eligibility is checked before anything is read. Generated programs are schema-validated, cite their sources and may use only allowlisted actions.

**Known limitations.** Live generation can fail validation on unfamiliar page types; 1 of 3 new workflows completed in the final live check, and a failure offers Show Original. Results last for the session and do not survive a restart. The build is macOS arm64 only, unsigned and not notarized. Free Gateway models may use requests for training, and Settings says so.

## Technical stack

Electron 45 (Chromium) · Next.js static export and React for the browser UI · Fastify local backend · **OpenUI**: Gateway, OpenUI Lang, `@openuidev/react-lang` · Zod schemas · TypeScript monorepo (pnpm) · Vitest and Playwright.

## Repository

| Path | Contents |
| --- | --- |
| [`apps/desktop`](apps/desktop) | Electron main process, tab views, capture and the managed backend |
| [`apps/browser-ui`](apps/browser-ui) | Browser shell, Morph view, workspace and settings |
| [`apps/api`](apps/api) | Local backend: analysis and generation through the OpenUI Gateway |
| [`packages/`](packages) | Capture engine, page graph, context engine, AI orchestrator, OpenUI library and runtime, action engine, contracts |
| [`docs/JUDGING.md`](docs/JUDGING.md) | Reviewer guide with evidence for each judging criterion |
| [`docs/design/showcase`](docs/design/showcase) | Live results with their full records |
| [`docs/engineering`](docs/engineering) | Phase reports and verification |
| [`video/`](video) | Source for the launch films (Remotion) |

Contributors to the codebase follow [AGENTS.md](AGENTS.md).

<a id="watch"></a>Timestamps refer to the [60-second film](https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH_Submission_60s.mp4). Live results in the films are recorded runs with generation time cut. The Planner interaction uses a replayed plan and is labelled on screen.
