# Phase 14E · premium browser experience and interaction design

Recorded on 2026-12-20 under AD-52 (owner instruction). The trusted browser chrome was redesigned on the existing Electron, Next static export and React architecture. The generative pipeline, IPC security boundaries, OpenUI parser and Renderer, Semantic Page Graph, media registry, context engine, Gateway integration, layout memory, per-tab state, source inspection, Original/Morph switching and skeleton loading are preserved. No Gateway request was made and no dependency was added. The ledger is unchanged at combined 42/43, with the reserve intact.

## 1. Method and references

The installed Apple design skill (`~/.claude/skills/apple-design`, release 1.2.3) was loaded, and its review and design-improvement workflow was followed. The before state was captured first, then audited through the five lenses, then implemented and captured again.

The HIG pages actually opened, in focused batches:

- `designing-for-macos.md`, `accessibility.md`, `layout.md`, `typography.md`, `color.md`;
- `sidebars.md`, `toolbars.md`, `windows.md`, `search-fields.md`;
- `materials.md`, `motion.md`, `icons.md`, `settings.md`, `popovers.md`;
- `references/cross-platform.md`, for the Electron translation.

The example stylesheet was not imported. Guidance was translated into the existing token system.

## 2. Audit of the previous shell (`docs/design/screenshots/p14e/before/`)

- **Disconnected panels.** The sidebar (`#EAEAE8`) and toolbar (`#F2F2F0`) were different surfaces, and the canvas sat flush against the sidebar (`01`, `03`). Judgment, under the craft lens.
- **Developer-tool feel.** The address used a monospace face (`01`). `typography.md › Using system fonts`: controls should read like the platform.
- **Spaces footer.** Spaces were letter tiles and a black square, and spaces carried no identity (`03`). `designing-for-macos.md › Best practices`: "Support personalization".
- **Morph header.** It repeated the title and the full URL already shown in the toolbar (`14`).
- **Composer footer.** It permanently used about 210 px of the reading area (`15-16`). `layout.md › Visual hierarchy`: progressive disclosure.
- **Mode switch.** A plain grey segment, with no signature and no cancellation (`03`).
- **Settings.** It opened with a heavy focus ring on the first item, the categories were not the expected ones, and it left large empty space (`12`).
- **No appearance personalization.** No per-space theming existed.

## 3. Visual identity and tokens

- **Shell tokens** (`packages/design-system/src/tokens.ts`, emitted as CSS):
  - neutral chrome `#EDEDEA` / `#171717`;
  - canvas `#FFFFFF` / `#202020`;
  - label `#1A1A19` / `#F2F2F0`;
  - secondary label `#5C5C58` / `#A6A6A2`;
  - overlay `#FBFBFA` / `#262626`;
  - skeleton base and highlight.
- **Per-space chrome** (`appearance.ts`, `spaceChrome`):
  - chrome, gradient stop, hover, pressed, selected, separator, label, secondary label, accent and accent foreground;
  - labels are pushed until they reach 7:1 (primary) and 4.5:1 (secondary) on both gradient stops;
  - the accent keeps 3:1 against the canvas, and the tint is reduced until the focus ring keeps 3:1;
  - extreme custom colours are therefore safe.
- **Radius:** control 6, menu 8, tab 9, dialog and popover 12, canvas 14 (the native view uses the same radius).
- **Geometry:** sidebar default 244, offered range 210–320 (stored widths from earlier versions display clamped), tab rows 34, toolbar 44, canvas inset 8.
- **Motion:** hover 120, press 90, tab selection 160, reveal 150, popover 180, sidebar 220, space 220, theme 300 ms. All are zeroed under reduced motion.
- **Type:** chrome controls use the system font stack (`-apple-system`, so no font file is shipped), at 13–14 px with 400/500/600 weights. Content keeps Inter.
- **Signature:** the Original / Morph control, with a sliding thumb and a small space-accent diamond. It is the one place the brand is spent (`branding.md`, via the skill's craft lens).

### Contrast, computed from the implemented token values

| Palette      | Scheme | Chrome  | Label           | Secondary      | Accent vs canvas | Focus vs chrome |
| ------------ | ------ | ------- | --------------- | -------------- | ---------------- | --------------- |
| Neutral (0%) | light  | #EDEDEA | #1A1A19 14.85:1 | #5C5C58 5.73:1 | #3A3A3A 11.37:1  | 4.41:1          |
| Mist 55%     | light  | #DCE2E7 | #1A1A19 13.33:1 | #5C5C58 5.14:1 | #3D6189 6.42:1   | 3.96:1          |
| Lavender 55% | light  | #E2DEED | #1A1A19 13.19:1 | #5C5C58 5.09:1 | #6247B3 6.84:1   | 3.91:1          |
| Sage 55%     | light  | #DDE6DA | #1A1A19 13.61:1 | #5C5C58 5.25:1 | #3F7349 5.59:1   | 4.04:1          |
| Ocean 55%    | light  | #D9E6EA | #1A1A19 13.65:1 | #5C5C58 5.26:1 | #176F8E 5.67:1   | 4.05:1          |
| Sand 55%     | light  | #EBE4D6 | #1A1A19 13.77:1 | #5C5C58 5.31:1 | #85622A 5.56:1   | 4.09:1          |
| Rose 55%     | light  | #EDDEDF | #1A1A19 13.37:1 | #5C5C58 5.15:1 | #A3405A 6.11:1   | 3.97:1          |
| Graphite 55% | light  | #E1E1DF | #1A1A19 13.30:1 | #5C5C58 5.13:1 | #3A3A3A 11.37:1  | 3.95:1          |
| Neutral (0%) | dark   | #171717 | #F2F2F0 15.99:1 | #A6A6A2 7.34:1 | #D6D6D6 11.21:1  | 7.05:1          |
| Mist 55%     | dark   | #242B31 | #F2F2F0 12.79:1 | #A6A6A2 5.87:1 | #9EC1E6 8.71:1   | 5.64:1          |
| Lavender 55% | dark   | #292535 | #F2F2F0 13.28:1 | #A6A6A2 6.10:1 | #BBA9F5 7.84:1   | 5.86:1          |
| Sage 55%     | dark   | #222D24 | #F2F2F0 12.75:1 | #A6A6A2 5.85:1 | #9BD2A6 9.44:1   | 5.62:1          |
| Ocean 55%    | dark   | #1E2D33 | #F2F2F0 12.67:1 | #A6A6A2 5.82:1 | #7FCBE6 8.99:1   | 5.59:1          |
| Sand 55%     | dark   | #312B21 | #F2F2F0 12.51:1 | #A6A6A2 5.74:1 | #E0BE7E 9.18:1   | 5.51:1          |
| Rose 55%     | dark   | #322327 | #F2F2F0 13.33:1 | #A6A6A2 6.12:1 | #F0A3B4 8.23:1   | 5.88:1          |
| Graphite 55% | dark   | #242424 | #F2F2F0 13.85:1 | #A6A6A2 6.36:1 | #D6D6D6 11.21:1  | 6.11:1          |

All palettes are additionally checked by the unit tests at intensities 0, 25, 55, 80 and 100, solid and gradient. The same tests cover the selected, hover and pressed surfaces, and seven extreme custom colours (`appearance.test.ts`, 52 tests).

## 4. Implemented experience

- **Window frame.** The window keeps its real macOS controls, with no drawn imitation. One continuous tinted chrome surrounds an inset 14 px canvas with a hairline and restrained elevation. Main's native view radius was updated to 14 to match (`controller.ts`). The native view stays positioned by main from the measured canvas, and the geometry tests still require the exact 1 px inset.
- **Sidebar.**
  - Window-control clearance, then the space name with an accent dot and the appearance control.
  - A compact favourites grid with real favicons; the active site's tile is ringed.
  - Pinned tabs show a pin mark, then a separator, then open tabs.
  - Rows are 34 px with a 9 px radius and a reserved trailing area, so Close replaces the pin mark without moving the title. Hover, selection and keyboard focus each look different.
  - Reordering glides using transforms only, over main's authoritative order. New rows reveal; space changes slide in.
  - Spaces are coloured dots in each space's own accent.
  - All existing behaviour is preserved: drag and keyboard reorder, pinning, favourites, menus, cross-space moves and renaming.
- **Toolbar.**
  - Icons are 18 px with consistent hit areas.
  - The address field shows the true origin in full weight, with the path de-emphasised. Editing reveals the full URL, and the Not secure indicator is kept. The display label is derived only from the parsed URL, never from page content.
  - The workspace action folds away under 760 px of toolbar width and stays reachable from the palette and the menu.
- **Mode switch.** It is keyboard accessible, with tooltips and availability rules. While a generation runs, a compact Stop sits beside it (Escape also cancels in Morph). Switching sends only the existing view command: no reload, no generation and no scroll loss (`morph.spec.ts` still proves document identity).
- **Appearance popover.**
  - Mode: System, Light or Dark.
  - Seven original palettes (Mist, Lavender, Sage, Ocean, Sand, Rose, Graphite) and a custom colour via the native colour well (`color.md`: prefer system colour controls).
  - Gradient switch, intensity slider, and Reset to Default.
  - It previews live on the chrome and saves through main's validated preferences when it closes (`popovers.md`: always save when a nonmodal popover closes).
  - It states plainly that spaces share cookies and sign-ins. Opaque under reduced transparency and increased contrast.
- **Morph header and composer.**
  - The header shows the favicon, the title and Sources only.
  - The composer rests as one row ("Refine" plus the current objective). It opens in flow, never covering content, with a multiline objective, the Gateway disclosure, Refine, Cancel and the Auto Morph controls. Escape closes it.
- **Starting Morph (owner decision, this phase).**
  - There is no objective form. Morph starts when opened, using an objective built from the page's own title.
  - The first time ever, a one-line Gateway notice with Continue and Choose Focus appears. The acknowledgement is stored in main's validated preferences and is revocable in Settings › Morph.
  - The disclosure stays visible in the composer.
  - A race in which the acknowledgement triggered a second, automatic request was found and fixed. The replay test proves a single request.
- **Command palette.** It uses the existing registry, adding real commands: Customize Space Appearance, Show Original or Morph This Page, Refine This Experience, and Create Workspace from Tabs (previously listed as unavailable although it works). It uses the overlay material, opaque under reduced transparency.
- **Settings.**
  - Categories: General (startup and search engine), Appearance, Tabs and Spaces, Morph, Privacy and Security, API connection, Keyboard Shortcuts, About.
  - Grouped rows, no focus ring flash on open, and every existing control preserved. The credential stays masked and is never rendered.
- **New tab.** A restrained identity, the search field (Google by default), real favourites and recent sites, and "Opens in ⟨space⟩".
- **Menu bar.** View › Switch Original / Morph (⇧⌘M), New Workspace from Tabs…, and Customize Space Appearance… are added. `toolbars.md › Desktop (macOS)`: every toolbar item is also a menu command.
- **Source inspector.** Compact source cards in the same geometry.

## 5. Accessibility

- **Contrast:** the table above covers both schemes.
- **Increase Contrast:** secondary labels become primary, controls gain outlines, and overlays turn opaque (tested).
- **Motion and transparency:** reduced motion zeroes all transitions and animations (tested); reduced transparency gives opaque overlays.
- **Keyboard:** tab rows (arrows, Home, End, ⌥⇧ reorder), the resizer (arrows, Home, End), native radios in the palette picker, Escape for popovers and the composer, and palette arrows, Enter and Escape with focus restoration.
- **Semantics:** every icon-only control has an accessible name and tooltip. State is never colour alone: pinned tabs have a pin glyph, the Morph tab has a dot with text for screen readers, and the selected tab is raised.
- **Favicons in dark mode:** a light plate keeps dark icons visible against dark surfaces (found in self-review).
- **Hit areas:** chrome controls are 28 px, above the 20 px desktop minimum.

## 6. Responsive and native-view checks

- Captures at 1440×900, 1280×800, 1024×768 and 820×700 show no horizontal overflow (`19-*`, `20-*`). Below 900 px the sidebar hides, as `sidebars.md` suggests.
- The existing geometry tests prove the view stays exactly inset in the canvas through collapse, expand, resize and window resizing.

## 7. Verification

- 562 unit tests in 49 files.
- 80 offline Electron tests, including 7 new Phase 14E interaction tests: persistence and restart, per-space themes and Reset, invalid values rejected by main, no reload, view swap or Morph work on visual changes, reduced motion, increased contrast, and palette and settings coverage.
- 11 public smoke tests; 4 packaged tests on a freshly built unsigned app; production audit with no known vulnerabilities.
- Real-app replay, 4/4: the first notice, no-form start, composer collapse and expand, and toolbar Stop.
- Capture harness, 6/6 (`p14e-shell.spec.ts`). One run hit a transient visibility timeout on the live article and passed on rerun.
- Typecheck is clean, and lint has warnings only.
- Unit tests caught three real defects, all fixed:
  - extreme custom colours could break focus contrast;
  - the v2 preference migration would have dropped stored settings;
  - the duplicate automatic Morph request.

## 8. Screenshots

- `docs/design/screenshots/p14e/before/` holds 16 composited captures. Screen capture permission was unavailable then, so macOS's window controls are absent.
- `docs/design/screenshots/p14e/after/` holds 22 real native-window captures, including macOS's own controls. Inactive windows show grey controls.
- Morph results (`14`–`18`) are deterministic replay, not live inference.
- No interaction recording was made: no capture tooling for video is available here.

## 9. Design review findings left as trade-offs

- **Medium.** The Refine row and the spaces row sit at the bottom of the canvas and sidebar. `layout.md › Desktop (macOS)` and `sidebars.md › Desktop (macOS)` advise against critical actions at the bottom. Both are secondary and also reachable from the palette and the menu bar, and the owner's reference places Refine at the bottom.
- **Low.** System, Light and Dark is an app-level appearance switch, which the skill discourages. The brief requires it, and the default follows the system.
- **Low.** Settings and the palette render outside the tinted shell root, so they use neutral accents.

## 10. Limitations

- Closing a tab removes its row immediately; there is no exit animation, by design, so main's lifecycle is never delayed. Creation, selection, reorder, space changes, popovers, the composer and theme changes animate.
- The workspace composer keeps its per-request consent checkbox (a separate feature, AD-46), and its styling was only lightly aligned.
- Performance was not profiled. Appearance is CSS variables computed once per change. There is no continuous animation, and blur appears only on transient overlays above the detached native view.
- Generated quality still needs a live run, which needs an owner allowance.
- The packaged archive from Phase 14D predates this phase. The unsigned `release/mac-arm64/MORPH.app` was rebuilt for the packaged tests.

## 11. Commits

- `52c9242` feat(design-system): add browser shell tokens and a space chrome solver
- `79ef952` feat(contracts): add per-space appearance and the Morph notice preference
- `ce98ab2` feat(desktop): match the canvas radius and add View menu commands
- `dda8883` feat(browser-ui): redesign the browser frame with per-space appearance
- `705de1f` feat(browser-ui): start Morph without a form and add the Refine composer
- `192b820` feat(browser-ui): refine the palette, settings and new tab page
- `8c2ec18` test: cover P14E interactions and capture the shell
- `aef7785` docs(design): add P14E before and after captures and refresh replay captures
- `afc9946` docs: record Phase 14E under AD-52 with report, decisions and handoff
