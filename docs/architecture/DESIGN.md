# MORPH: visual design specification (Phase 1, AD-30)

Status: owner-approved visual direction (2026-12-18). Token values marked _derived_ were added for accessibility and are architect-approved (AD-33). The source of truth for implemented values is `packages/design-system/src/tokens.ts`. Its contrast is checked by unit tests.

## 1. Design intent

MORPH is a premium, AI-native desktop browser. It draws on:

- the sidebar-first organization of Arc;
- the contextual, in-place AI interactions of Dia;
- the visual precision of Linear;
- native macOS behavior.

It must not clone any of them: no copied proportions, assets, icons, gradients, layout details or branding. The signature moment is the seamless move from the real web page to a generated interface.

**Principles:**

- A minimal monochrome interface, with equally polished light and dark modes and a neutral accent.
- Strong typography and clear hierarchy.
- Compact but comfortable controls, 1 px subtle borders and restrained motion.
- Semantic color only where it carries information, and never color as the only signal.

**Prohibited:**

- Decorative gradients, glowing "AI" effects and heavy glassmorphism.
- Gratuitous badges or step numbers, and a generic dashboard aesthetic.
- Fake OS controls.

## 2. Color tokens

| Token                             | Light                                                | Dark                                                 | Use                                                                                                                           |
| --------------------------------- | ---------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `window`                          | #F2F2F0                                              | #151515                                              | Window background behind sidebar/canvas                                                                                       |
| `sidebar`                         | #EAEAE8                                              | #1B1B1B                                              | Sidebar surface                                                                                                               |
| `canvas`                          | #FFFFFF                                              | #202020                                              | Browser/Morph content canvas                                                                                                  |
| `elevated`                        | #F7F7F6                                              | #292929                                              | Popovers, palette, menus, cards                                                                                               |
| `border`                          | #DEDEDC                                              | #343434                                              | All 1 px borders/dividers                                                                                                     |
| `text-primary`                    | #171717                                              | #F5F5F5                                              | Primary text                                                                                                                  |
| `text-secondary`                  | #737373                                              | #A3A3A3                                              | Secondary text on canvas (light 4.74:1 on canvas)                                                                             |
| `text-secondary-chrome` _derived_ | #616161                                              | #A3A3A3                                              | Secondary text on window/sidebar/elevated/hover/selected (≥4.5:1). The approved #737373 drops to 3.94:1 on the light sidebar. |
| `accent`                          | #262626                                              | #E5E5E5                                              | Primary action fill, active indicators                                                                                        |
| `accent-foreground`               | #FFFFFF                                              | #151515                                              | Text/icons on accent (15.1:1 / 14.5:1)                                                                                        |
| `hover`                           | #E4E4E2                                              | #252525                                              | Hover fill on chrome rows/controls                                                                                            |
| `selected`                        | #DDDDDB                                              | #2F2F2F                                              | Selected tab/row fill                                                                                                         |
| `disabled-foreground`             | #A3A3A1                                              | #6B6B6B                                              | Disabled text (exempt from AA; never the only cue)                                                                            |
| `focus-ring`                      | #2563EB                                              | #60A5FA                                              | 2 px focus outline, 2 px offset (≥3:1 non-text)                                                                               |
| `success`                         | #127035 _derived_                                    | #4ADE80                                              | Status text/icons                                                                                                             |
| `warning`                         | #9E4907 _derived_                                    | #FBBF24                                              | Status text/icons                                                                                                             |
| `error`                           | #B91C1C                                              | #F87171                                              | Status text/icons                                                                                                             |
| `info`                            | #1D4ED8                                              | #93C5FD                                              | Status text/icons                                                                                                             |
| `chart-1…6`                       | #262626, #3B6EA8, #2F7D6D, #A86A1F, #A8475A, #6B5CA5 | #E5E5E5, #7FA8D8, #6BB8A6, #D9A35C, #D98496, #A79AE0 | Generated-UI data series. Always paired with labels/patterns.                                                                 |

Contrast rule: text tokens must reach ≥4.5:1 and UI boundaries or focus ≥3:1 on every surface where they are used. `tokens.test.ts` enforces this.

## 3. Typography

- **Typefaces:** Inter for the interface (variable font, `@fontsource-variable/inter`); Geist Mono for URLs, IDs and technical values (`geist`). Both are bundled locally (AD-28), with no runtime font requests.
- **Scale (size/line-height/weight):**

| Role        | Size/line-height | Weight  |
| ----------- | ---------------- | ------- |
| meta        | 11/16            | 400     |
| meta-strong | 12/16            | 500     |
| ui          | 13/18            | 400     |
| ui-strong   | 13/18            | 500     |
| ui-lg       | 14/20            | 400–500 |
| body        | 15/24            | 400     |
| heading-sm  | 20/28            | 600     |
| heading-md  | 24/32            | 600     |
| heading-lg  | 32/40            | 600     |

Letter-spacing is −0.01em at 20 px and above. Interface text is 13–14 px and metadata 11–12 px.

## 4. Geometry and spacing

- **Sidebar:** 248 px default, resizable 200–340 px, collapsible. Below a 900 px window width it auto-collapses instead of covering controls.
- **Fixed heights and radii:** tab row 36 px, toolbar 44 px. Browser canvas radius 12 px; components 6 px (controls), 8 px (menus/cards), 10 px (palette/dialogs).
- **Icons and borders:** Lucide icons at 16, 18 and 20 px with a 1.5 stroke; borders 1 px.
- **Spacing scale:** 4, 8, 12, 16, 20, 24, 32 and 48 px.
- **Minimum window:** 800×560.

## 5. Motion

| Interaction          | Duration |
| -------------------- | -------- |
| hover/press          | 100 ms   |
| popover              | 150 ms   |
| tab selection        | 160 ms   |
| sidebar collapse     | 220 ms   |
| Original ↔ Morph     | 240 ms   |
| workspace transition | 280 ms   |

- **Easing:** standard `cubic-bezier(0.2, 0, 0, 1)`; exit `cubic-bezier(0.4, 0, 1, 1)`.
- **Reduced motion:** `prefers-reduced-motion: reduce` sets every duration to 0 ms (opacity changes only).
- **No delays:** animation never delays navigation, website rendering or the attachment of a native view.

## 6. Native view layering rule

The website is a native `WebContentsView` that main lays out inside the measured canvas rectangle. Renderer CSS (z-index, overlays) **cannot** draw above it. Any surface that must cover the canvas, such as the palette, menus or dialogs, makes a typed request to main to hide or detach the view (or to shrink its bounds), and main restores it on close. Popovers anchored in the sidebar or toolbar stay outside the canvas rectangle.

Implemented (browser batch): before an overlay detaches the view, the shell asks main for a still JPEG of the attached page and paints it, dimmed by the overlay scrim, in the canvas. The page therefore does not flash away. The frame stays in renderer memory only and is dropped when the view is reattached. Context menus are native Electron menus and need no detachment.

## 7. Screens

### S01: Browser shell

- **Window:** native macOS traffic lights (hidden-inset title bar). The sidebar sits on the left; the toolbar and content canvas on the right.
- **Sidebar, top to bottom:**
  - traffic-light inset;
  - space switcher;
  - favorites grid (icon tiles);
  - pinned tabs;
  - a divider;
  - ordinary tabs (36 px rows: favicon, title, close on hover/focus, Morph glyph when a generation exists);
  - "New tab" row;
  - settings entry and spaces footer.
  - Tabs reorder by drag. Spaces separate tab sets.
- **Toolbar (44 px):** back, forward, reload/stop, address field (URL shown in Geist Mono, editable, security state), Original/Morph segmented toggle, and a workspace action.
- **Canvas:** rounded, 12 px. In Original mode the native Chromium view fills it. In Morph mode the trusted renderer draws the generated interface and the native view is detached but keeps running.
- **States:** loading (thin progress line under the toolbar), load failure (inline message with Retry), disconnected desktop bridge (controls disabled, with the reason given).

### S02: New tab and command palette

- **New tab:** a centered MORPH wordmark and search/URL field. Below them, recent websites from real history and saved workspaces from real persistence. Empty states say so plainly. No widgets, news or invented destinations.
- **Command palette (⌘K / ⌘T / ⌘L):** a 10 px-radius elevated panel with grouped results: navigate/open URL, switch tab (search titles and URLs), spaces, settings, "Morph this page". Only wired commands are enabled. It is keyboard-first and restores focus on close. While it is open, the native view is hidden (section 6).

### S03: Morph View

- **Source header:** favicon, title and URL (mono), capture time and coverage, Original toggle, Inspect sources.
- **Intent controls:** suggested intents derived from the validated plan, plus a free-text objective.
- **Body:** the dynamic OpenUI interface, made only of registered components. There is no fixed or universal dashboard layout.
- **Source inspection:** a side panel listing evidence with links to the exact source location.
- **Refinement input:** pinned at the bottom of the canvas.
- **States:**

| State                      | Behavior                                              |
| -------------------------- | ----------------------------------------------------- |
| not generated              | explains Morph; primary "Morph this page"             |
| capturing                  | progress with stage text; cancellable                 |
| analyzing                  | progress with stage text; cancellable                 |
| streaming                  | partial UI renders progressively, with a stop control |
| complete                   | full interface                                        |
| partial / unknown coverage | labelled                                              |
| stale                      | the page changed, so offer refresh                    |
| unsupported                | explains why, and offers Original                     |
| provider error             | Gateway message shown verbatim plus guidance          |
| quota reached              | free-model limit, with reset time if given            |
| cancelled                  | —                                                     |
| Original fallback          | always one click away; browsing is never blocked      |

### S04: Multi-tab workspace

- **Source selection:** an explicit list of chosen tabs with checkboxes. The exact source set is always visible, and unselected tabs are never sent.
- **Body:** user objective field; generated workspace; per-item provenance chips that open the exact source tab or location.
- **Refresh:** per source or for all.
- **Source status:** stale or closed sources are labelled (closed sources keep their saved snapshot, marked as historical).

### S05: Settings

- **Sections:**

| Section        | Contents                                                               |
| -------------- | ---------------------------------------------------------------------- |
| General        | default view, Auto Morph opt-in                                        |
| Appearance     | system/light/dark                                                      |
| Intelligence   | model IDs read-only from the backend; free-model notice                |
| Privacy        | AI-processing disclosure, public-pages-only rule, clear local context  |
| API connection | key status: configured/missing/unprotected; set key via secure storage |
| Shortcuts      | —                                                                      |
| About          | —                                                                      |

- **Honesty:** a setting without a working backend is rendered disabled with the reason, never as a working control.

## 8. AI disclosure and user control (AD-18)

- **Before the first Morph:** a one-time disclosure explains that eligible public-page content is sent to OpenUI Gateway free models, and that their request data may be used for training. Sensitive, private and signed-in content is excluded.
- **Ongoing control:** per-tab indicators and settings let the user turn Auto Morph off and clear stored context.

## 9. Component boundary

- `packages/design-system`: tokens, themes, fonts, primitives.
- `apps/browser-ui`: shell UI.
- `packages/openui-library`: generated-UI components, kept separate from browser chrome. Generated components still consume the design tokens.
- Icons are Lucide only. No proprietary or copied assets.

## 10. Phase 14 presentation (AD-50)

Use the existing locally bundled Inter and Geist Mono, neutral tokens, native menus and clear focus rings. Keep page controls aligned with the address bar. Give active tabs and selected modes distinct surfaces. Keep the new-tab search field dominant and group settings by purpose. Native views still move immediately. Motion belongs to the surrounding interface, yields to reduced motion and never gates an operation.

- Size the generated layout against its available canvas, including sidebar and inspector space. Stack ordinary reading sections and collections at narrow widths. Above 760 px of usable space allow independent items to share a row. A comparison may preserve adjacent source columns inside its own scroll area.
- Keep prose near 68 characters per line. If a Heading binds more than 110 characters, use a short heading from the same record or its pinned source title and put the original text in a keyboard-accessible disclosure. Without either, render the excerpt at body size.
- Lead with the record title. Keep explicit markup labels and supported units. Use neutral fallbacks for ambiguous fields. In compact lists expose generic fallback labels on hover and to assistive technology. Keep detached separators out of whole-record layouts. Exact evidence remains in the source inspector.
- Keep search, filter, sort and reset together. Show local coverage separately from model samples. Give structured tables separate columns, numeric alignment and row citations. Mark related comparisons explicitly and group other points by source. Identify chart subjects, units and values without depending on color. Place a citation with its claim.
- Show only observed stages, with cancellation, concise recovery and separate technical detail. No percentage estimates. Preserve browsing and keyboard access throughout.

See the [verification gallery and limitations](../engineering/P14_REPORT.md).

## 11. Generative experience (AD-51, morph-design-v2)

The browser chrome stays neutral; the generated content may be expressive within the design system. The model composes from registered components and never supplies styles.

- **First view.** A `Hero` gives the subject a short title (two to eight words, never a copied paragraph), a one-to-three-sentence summary bound to cited evidence and, when relevant source media exists, the lead image. On narrow canvases the image stacks first and is bounded so the title and introduction stay in view.
- **Media.** Registered source images only, with verbatim captions, credit when present, a citation and an inspector (Escape closes and returns focus). Diagrams sit on a white plate in both themes. An image that cannot be retrieved says so and offers View in source. Images are never decoration.
- **Structure follows content.** `Process` only for stages the evidence orders (a rail of stages with a detail panel, arrow-key navigation, Previous/Next). `Explorer` for several concepts that deserve detail (list beside a panel, chips at narrow widths). `Cards` for comparable items. `Facts` for short attributes with exact values. `Relations` only for stated relationships. `Disclosure` for secondary detail. `Coverage` shows the user's own requirement wording with covered, partly covered or "Not in the captured page".
- **Text.** Synthesized text is plain prose: specific section labels, no generic words, no repeated metadata, numbers only from cited passages. Citations are compact numbered chips matching the Sources panel (S-prefixed in workspaces), one per record.
- **Colour.** Semantic tones only: note (info), key (chart-3), caution (warning). Stage accents cycle the chart palette (chart-2 to chart-6). Every accent has light and dark values from the existing tokens.

- **Loading (amendment).**
  - Loading is a content-aware skeleton shaped like the interface to come, never a pipeline dashboard: no stage list, timer, status copy or capture metadata in the reading area.
  - Geometry comes from the page's remembered structure, otherwise from the plan and pack. Validated blocks replace placeholders in place.
  - Stop is a compact toolbar pill (Esc).
  - Failure, cancellation and staleness are calm statements with Try again or Refresh, and Back to original.
  - Shimmer is subtle in both themes and off under reduced motion.
- **Editorial restraint (amendment).**
  - Insight is a pull statement with a hairline, never a labelled card.
  - Citations are muted superscript numerals.
  - Frames follow the image's proportions and never letterbox; an unavailable image costs one quiet line.
  - Grids fill their row.
  - Synthesized text keeps the source's language.

See the [Phase 14D report](../engineering/P14D_REPORT.md).

## 12. Browser experience (AD-52, Phase 14E)

The browser is quiet, precise and personal; the page or Morph result is the focus.

- **Frame.** Real macOS window controls, never drawn. One continuous tinted chrome (`--shell-chrome`, with an optional two-stop gradient, never animated) frames an inset canvas: 8 px spacing, a 14 px radius (the native view uses the same radius), a hairline and restrained elevation.
- **Tokens.** Neutral chrome `#EDEDEA` / `#171717`, labels `#1A1A19` / `#F2F2F0`, secondary labels `#5C5C58` / `#A6A6A2`. A space palette tints the chrome only, and `spaceChrome` keeps primary labels at 7:1 and secondary at 4.5:1 on both stops, the focus ring at 3:1 and the accent at 3:1 against the canvas. Radius: control 6, menu 8, tab 9, popover and dialog 12, canvas 14. Motion: hover 120, press 90, selection 160, reveal 150, popover 180, sidebar and space 220, theme 300 ms; reduced motion sets 0.
- **Type.** Chrome controls use the system font stack at 13–14 px (400/500/600); content keeps Inter and Geist Mono.
- **Sidebar.** Window-control clearance; then the space name with an accent dot and an appearance control; a favourites grid; pinned tabs (pin mark); a separator; open tabs (34 px rows, 9 px radius, a reserved trailing area so Close never shifts the title); New Tab; and space dots in each space's accent. Width 244, resizable 210–320.
- **Toolbar.** 18 px icons; an address field showing the true origin in full weight and the path secondary; the Original / Morph signature control with a sliding thumb and a space-accent diamond; compact Stop while generating.
- **Personalization.** Seven palettes (Mist, Lavender, Sage, Ocean, Sand, Rose, Graphite) plus a custom colour from the native colour well, gradient, intensity and reset. Changes preview live and save when the popover closes.
- **Morph.** A compact source header; Morph starts without a form after a one-time notice; refinement rests as one row and opens in flow with the disclosure visible.
- **Materials.** Translucent blur only on transient overlays (palette, popover, notices) above the detached native view; opaque under reduced transparency and increased contrast. Everything else is solid.
- **Accessibility.** Native radios and switches, named icon controls with tooltips, visible focus, no state carried by colour alone, light plates behind favicons in dark mode, and Increase Contrast support.

See the [Phase 14E report](../engineering/P14E_REPORT.md).

## 13. Benchmark-driven design policy (AD-53, morph-design-v3)

- **Examples.** The generation prompt carries validated examples fitted to the plan: collections, documentation, research briefings and discussions, alongside the explainer and comparison examples. The structure is chosen from page semantics, never from the domain.
- **Images.** Record images (products, posters) appear only on the component that cites their record, with their own proportions.
- **Code.** Captured code renders as a monospaced, scrollable block.
- **Evidence.** Live results and captures are in the [showcase](../design/showcase/MANIFEST.md).
- **Collections (AD-54, morph-design-v4).** Page-wide figures appear only through `Stat` and `Ranking`, which the renderer computes over every captured record. Sampled cards and lists carry a locally computed scope note: all records, partial capture, a sample of N of M, or filtered. Prose citing a sample may not make page-wide claims, and nothing may assert what its source negates.
- **Appearance (AD-54).** Original websites are never restyled. A dark capture of a website exists only when the website renders dark by itself.
