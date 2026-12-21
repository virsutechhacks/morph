<p align="center">
  <img src="docs/media/wordmark.jpg" alt="MORPH" width="100%">
</p>

<h3 align="center">The web was built around pages. MORPH rebuilds it around what you want to do.</h3>

<p align="center">
MORPH is a desktop browser that turns the page you are on into an interactive interface built for your goal: a lesson, a trip planner, a shopping view, a comparison workspace.<br>
It is not a chatbot or a summarizer. The page's own content, images and sources become a new interface you can use, generated with OpenUI.
</p>

<p align="center">
  <b><a href="https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH_Submission_60s.mp4">Watch the demo (60 s)</a></b>
  &nbsp;·&nbsp;
  <b><a href="https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH-macOS-arm64.zip">Download MORPH for macOS</a></b>
  &nbsp;·&nbsp;
  <a href="docs/JUDGING.md">Reviewer guide</a>
  <br>
  <sub>The film and the app are attached to the <a href="https://github.com/virsutechhacks/morph/releases/tag/v1.0.0">v1.0.0 release</a> (publication pending).</sub>
</p>

<a href="https://github.com/virsutechhacks/morph/releases/download/v1.0.0/MORPH_Submission_60s.mp4"><img src="docs/media/hero.jpg" alt="MORPH showing the Wikivoyage Kyoto guide as an explorer of districts and sights. Select to watch the demo." width="100%"></a>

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

## One webpage. Different intentions.

![The same Kyoto page as Original, as an Explorer for "understand" and as a Planner for "plan two days"](docs/media/kyoto-intents.jpg)

Ask to *understand* Kyoto, and the model chooses an **Explorer**. Ask to *organize a two-day visit* to the same page, and it chooses a **Planner**. MORPH does not apply a stored redesign to a website: it reads your objective, plans for it, and builds the interface that fits. Switching back to an objective you already used reuses that result, with no new request.

## Interfaces that work

![The Planner before and after arranging two days](docs/media/planner.jpg)

Generated interfaces are fully usable:

- **Planner.** Place items on a day, reorder them, then clear the board or undo the clear.
- **Shopping view.** Search, filter and sort the products.
- **Citations.** Any citation opens the exact passage it came from.

These actions run locally, with no further model requests. <sub>The Planner captures above use the real app with a plan replayed from the test harness. The live Planner is in the table.</sub>

## Many tabs, one workspace

![Choosing two tabs, the comparison workspace and its evidence panel](docs/media/workspace.jpg)

Choose the tabs to combine and say what you want to compare. MORPH reads only those tabs, builds one comparison, and keeps an evidence panel that traces each point to its source. Workspaces live in the sidebar beside your tabs.

## A complete browser

![Spaces and pinned tabs, a gradient theme, dark mode, source inspection, loading states and the command palette](docs/media/browser.jpg)

Spaces, pinned tabs, light and dark themes with gradients, a command palette, and an **Original / Morph** switch on every tab. You browse normally and use Morph only when it helps.

## Powered by OpenUI

A Morph result *is* an OpenUI program. MORPH does not generate HTML or describe the page in a chat reply. The model writes OpenUI Lang, and OpenUI's renderer turns it into the interface.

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
2. **Compose.** A generation model writes **OpenUI Lang** against MORPH's library of [27 OpenUI components](packages/openui-library/src/library.tsx), including Explorer, Planner, Process, Gallery, Ranking and Tabs.
3. **Validate.** The program is parsed with the official OpenUI parser and checked against the component schemas. Every claim must cite captured evidence, and only allowlisted actions are permitted ([validation](packages/openui-runtime/src/validate.ts)).
4. **Render.** `@openuidev/react-lang` renders the program progressively as it streams in ([renderer](packages/openui-runtime/src/renderer.tsx)).

## Try MORPH

1. **Download** `MORPH-macOS-arm64.zip` from the [v1.0.0 release](https://github.com/virsutechhacks/morph/releases/tag/v1.0.0) and unzip it. It runs on macOS with Apple silicon. The app is unsigned, so macOS blocks the first launch: choose **Open Anyway** in **System Settings → Privacy & Security**.
2. **Add your OpenUI Gateway key** in **Settings → API connection**. The key is encrypted on your Mac and used only by MORPH's local service.
3. **Open a public page**, for example `https://en.wikivoyage.org/wiki/Kyoto`.
4. **Click Morph** and type your goal.

To try the **Planner**, use the goal *Help me organize a two-day visit*, then place sights on Day 1 and Day 2. For a **Workspace**, open two related pages, click **New workspace from tabs**, select both tabs, and describe the comparison you want.

To build from source and run the tests, see [DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Engineering

| Verification | Latest result |
| --- | --- |
| Unit tests | 602 passed (21 Dec 2026) |
| Electron end-to-end | 83 passed, 0 failed on local fixtures (21 Dec 2026); public-page and live suites are opt-in |
| Real-page replays | 17 tests on live Wikipedia and Wikivoyage pages (Phase 14H): real capture and rendering, with a recorded plan |
| Live model runs | Every MORPH result in the comparison table, recorded with model, timing and outcome in the [showcase manifest](docs/design/showcase/MANIFEST.md) |
| Packaged app | 4 of 4 tests pass on a fresh build (21 Dec 2026), including a check that no credentials are bundled |

**Security.**
- Electron runs sandboxed, with context isolation.
- The local service accepts loopback connections only and requires a token for each session.
- The Gateway key never reaches the browser UI.
- Signed-in, private and password pages are never sent.

**Limitations.**
- On unfamiliar page types, generation can fail validation (1 of 3 new workflows completed in the final live check). MORPH then offers the original page.
- Results last for the session only.
- MORPH runs on macOS with Apple silicon only, unsigned.

Evidence for each judging criterion: [docs/JUDGING.md](docs/JUDGING.md). Engineering report: [Phase 14H](docs/engineering/P14H_REPORT.md).
