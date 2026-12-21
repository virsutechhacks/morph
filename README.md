<p align="center">
  <img src="docs/media/wordmark.jpg" alt="MORPH" width="100%">
</p>

<p align="center"><b>Built by Vinay Vora · Vinisha Bhagwani · Daksh Jain</b></p>

<h3 align="center">The web was built around pages. MORPH rebuilds it around what you want to do.</h3>

<p align="center">
MORPH is a desktop browser that turns the page you are on into an interactive interface built for your goal: a lesson, a trip planner, a shopping view, a comparison workspace.<br>
Every interface is an OpenUI program, composed from the page's own content, images and sources, and cited back to them.
</p>

<p align="center">
  <a href="https://youtu.be/_NA7j0-l1UI"><b>▶&nbsp;Watch the demo</b></a>
</p>

<a href="https://youtu.be/_NA7j0-l1UI"><img src="docs/media/demo-thumbnail.jpg" alt="MORPH demo film: the same Kyoto page as the original website, an Explorer and a two-day Planner. Select to watch on YouTube." width="100%"></a>

<p align="center">
  <a href="../../releases/download/v1.0.0/MORPH-macOS-arm64.zip">Download for macOS</a>
  &nbsp;·&nbsp;
  <a href="docs/JUDGING.md">Reviewer guide</a>
  &nbsp;·&nbsp;
  <a href="../../releases/tag/v1.0.0">v1.0.0 release</a>
  <br>
  <sub>macOS on Apple silicon. The release also includes the 60 s and 120 s films and SHA-256 checksums.</sub>
</p>

## Original vs. MORPH

Each row shows the same page in MORPH's browser, first as the website and then as the interface MORPH built for one goal. All MORPH results here are live model runs with recorded output.

<table>
  <tr>
    <th width="50%">Original webpage</th>
    <th width="50%">MORPH experience</th>
  </tr>
  <tr>
    <td valign="top"><a href="docs/media/compare/wikipedia-original.jpg"><img src="docs/media/compare/wikipedia-original.jpg" alt="Wikipedia Photosynthesis article" width="100%"></a><br><sub>Wikipedia · Photosynthesis</sub></td>
    <td valign="top"><a href="docs/media/compare/wikipedia-morph.jpg"><img src="docs/media/compare/wikipedia-morph.jpg" alt="Morph lesson on how photosynthesis works" width="100%"></a><br><sub><b>Learn.</b> The stages of photosynthesis, where they happen and why they matter, using the article's own figures. Every point is cited.</sub></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/media/compare/kyoto-original.jpg"><img src="docs/media/compare/kyoto-original.jpg" alt="Wikivoyage Kyoto guide" width="100%"></a><br><sub>Wikivoyage · Kyoto</sub></td>
    <td valign="top"><a href="docs/media/compare/kyoto-explorer.jpg"><img src="docs/media/compare/kyoto-explorer.jpg" alt="Kyoto Explorer of districts and sights" width="100%"></a><br><sub><b>Explore.</b> Districts, landmarks and a gallery of sights, using the guide's own photos.</sub></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/media/compare/kyoto-original.jpg"><img src="docs/media/compare/kyoto-original.jpg" alt="The same Wikivoyage Kyoto guide" width="100%"></a><br><sub>The same Kyoto page</sub></td>
    <td valign="top"><a href="docs/media/compare/kyoto-planner.jpg"><img src="docs/media/compare/kyoto-planner.jpg" alt="Two-day Kyoto Planner" width="100%"></a><br><sub><b>Plan.</b> A two-day board you fill yourself. MORPH invents no times or distances.</sub></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/media/compare/ikea-original.jpg"><img src="docs/media/compare/ikea-original.jpg" alt="IKEA sofa listing" width="100%"></a><br><sub>IKEA · Sofas &amp; sectionals</sub></td>
    <td valign="top"><a href="docs/media/compare/ikea-morph.jpg"><img src="docs/media/compare/ikea-morph.jpg" alt="Morph shopping view with product cards" width="100%"></a><br><sub><b>Shop.</b> Product cards with real photos and prices. Search, filter and sort run on your device.</sub></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/media/compare/workspace-original.jpg"><img src="docs/media/compare/workspace-original.jpg" alt="Electron and Tauri process-model documentation in two tabs" width="100%"></a><br><sub>Electron + Tauri docs · two tabs</sub></td>
    <td valign="top"><a href="docs/media/compare/workspace-morph.jpg"><img src="docs/media/compare/workspace-morph.jpg" alt="Unified comparison workspace" width="100%"></a><br><sub><b>Compare.</b> One workspace built from the tabs you choose. Every point is traced to its source tab.</sub></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/media/compare/arxiv-original.jpg"><img src="docs/media/compare/arxiv-original.jpg" alt="arXiv abstract page for Attention Is All You Need" width="100%"></a><br><sub>arXiv · Attention Is All You Need</sub></td>
    <td valign="top"><a href="docs/media/compare/arxiv-morph.jpg"><img src="docs/media/compare/arxiv-morph.jpg" alt="Morph research briefing" width="100%"></a><br><sub><b>Understand.</b> A briefing of the main idea, how it works and why it matters, with the paper's exact figures.</sub></td>
  </tr>
</table>

<sub>Captured December 2026. The Wikipedia pair is from an earlier build (Phase 14D) with an older toolbar. Run records: <a href="docs/design/showcase/MANIFEST.md">showcase manifest</a>.</sub>

## One page, different goals

![The same Kyoto page as Original, as an Explorer for "understand" and as a Planner for "plan two days"](docs/media/kyoto-intents.jpg)

The interface follows your goal, not the website. On the same Kyoto guide, *understand Kyoto's districts and sights* produced an **Explorer**, and *organize a two-day visit* produced a **Planner**. Both were chosen by the model in live runs. Returning to a goal you already used shows that result again without a new request.

## Interfaces you can use

![The Planner before and after arranging two days](docs/media/planner.jpg)

The Kyoto Planner in the table above is a live generation, built from the guide's own sights. Generated interfaces respond to you directly:

- **Planner.** Place items on a day, reorder them, then clear the board or undo the clear.
- **Shopping view.** Search, filter and sort the products.
- **Citations.** Any citation opens the exact passage it came from.

These actions run locally, with no further model requests. <sub>The image above is a recorded interaction demonstration: the real app on the live Kyoto page, with the Planner rendered from a replayed plan in the test harness rather than a model run.</sub>

## Many tabs, one workspace

![Choosing two tabs, the comparison workspace and its evidence panel](docs/media/workspace.jpg)

Choose the tabs to combine and say what you want to compare. MORPH reads only those tabs, builds one comparison, and keeps an evidence panel that traces each point to its source. Workspaces live in the sidebar beside your tabs.

## A complete browser

![Spaces and pinned tabs, a gradient theme, dark mode, source inspection, loading states and the command palette](docs/media/browser.jpg)

Spaces, pinned tabs, light and dark themes with gradients, a command palette, and an **Original / Morph** switch on every tab. You browse normally and use Morph when it helps.

## Built on OpenUI

Every Morph result is an OpenUI program. The model writes **OpenUI Lang**, MORPH validates it, and OpenUI's renderer turns it into the interface you use. No HTML is generated, and there is no chat transcript.

```mermaid
flowchart TB
  subgraph U [Understand]
    direction LR
    A[Webpage or<br/>selected tabs] --> B[Secure<br/>capture] --> C[Semantic<br/>Page Graph] --> D[Semantic<br/>Intent Plan]
  end
  subgraph G [Generate with OpenUI]
    direction LR
    E[OpenUI Lang via<br/>OpenUI Gateway] --> F[Validated<br/>OpenUI] --> H[Interactive<br/>interface]
  end
  U --> G
```

1. **Understand.** MORPH captures the page and sends a compact context pack, with every passage labelled by source, through the **OpenUI Gateway**. An analysis model returns a **Semantic Intent Plan**: what the page is, what you want, and which evidence matters.
2. **Compose.** A generation model writes **OpenUI Lang** against MORPH's library of [44 registered OpenUI components](packages/openui-library/src/library.tsx), including Explorer, Planner, Process, Gallery, Ranking and Tabs.
3. **Validate.** The program is parsed with the official OpenUI parser and checked against the component schemas. Every claim must cite captured evidence, and only allowlisted actions are permitted ([validation](packages/openui-runtime/src/validate.ts)).
4. **Render.** `@openuidev/react-lang` renders the program progressively as it streams in ([renderer](packages/openui-runtime/src/renderer.tsx)).

## Try MORPH

You need a Mac with Apple silicon running macOS 13 or later, and an OpenUI Gateway key from [console.thesys.dev](https://console.thesys.dev/keys).

1. **Download** `MORPH-macOS-arm64.zip` from the [v1.0.0 release](../../releases/tag/v1.0.0) and unzip it. The app is ad-hoc signed but not notarized by Apple, so macOS blocks the first launch: choose **Open Anyway** in **System Settings → Privacy & Security**.
2. **Add your key** in **Settings → API connection**. It is encrypted on your Mac and used only by MORPH's local service.
3. **Open a public page**, for example `https://en.wikivoyage.org/wiki/Kyoto`.
4. **Click Morph.** The first time, MORPH explains what it sends to the OpenUI Gateway; choose **Continue**. From then on, one click builds an interface for what the page is about.
5. **Refine** to change the goal. Open the **Refine** bar at the bottom of the result and type what you want, for example *Help me organize a two-day visit*. Your current result stays on screen until the refined one is complete and validated.

To try the **Planner**, refine the Kyoto page with the goal above, then place sights on Day 1 and Day 2. For a **Workspace**, open two related pages, click **New workspace from tabs**, select both tabs, and describe the comparison you want.

To build from source and run the tests, see [DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Engineering

| Verification | Latest result |
| --- | --- |
| Unit tests | 602 passed (21 Dec 2026) |
| Electron end-to-end | 83 passed, 0 failed on local fixtures (21 Dec 2026). The 81 opt-in public-page and live tests are skipped in a default run and not counted. |
| Real-page replays | 17 passed on live Wikipedia and Wikivoyage pages (21 Dec 2026, opt-in): real capture, validation and rendering, with a recorded plan and no model requests |
| Live model runs | Every MORPH result in the comparison table, recorded with model, timing and outcome in the [showcase manifest](docs/design/showcase/MANIFEST.md) |
| Packaged app | 4 of 4 tests pass on a fresh build (21 Dec 2026), including a check that no credentials are bundled |

**Security.**
- Electron runs sandboxed, with context isolation.
- The local service accepts loopback connections only and requires a token for each session.
- The Gateway key is held by the local service and is not passed to the browser UI.
- Only public HTTPS pages are captured. Pages with password, one-time-code or payment fields, signs of a signed-in session, authenticated requests or private-network addresses are excluded, and a page whose eligibility is uncertain is treated as ineligible ([policy](packages/capture-engine/src/eligibility.ts)).

**Limitations.**
- **Validated fallback.** Every program is checked against the component schemas and citation rules before MORPH keeps it as a result. Generation is less reliable on unfamiliar page types; when a program fails validation, MORPH discards it, says why and offers **Try again** or **Back to original**, which returns the tab to the Original view. Per-run live results are in the [Phase 14H report](docs/engineering/P14H_REPORT.md).
- **Session results.** Results are kept for the current session, so switching tabs or returning to an earlier goal reuses them without a new request. They are not saved across restarts.
- **Platform.** macOS 13 or later on Apple silicon. The app is ad-hoc signed, not notarized.

Evidence for each judging criterion: [docs/JUDGING.md](docs/JUDGING.md).
