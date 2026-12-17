# MORPH — premium browser visual direction

## Design intent
A premium desktop browser with sidebar-first navigation and organized workspaces, inspired by the interaction principles of Arc while retaining a distinctive MORPH identity. Do not reproduce Arc's precise proportions, assets, logos, icons, gradients, layout details, branding or proprietary interface. The key product signature is seamless switching from the web to a generated experience; prioritize this over decorative chrome.

## Proposed initial design system (architect-selected; owner may revise before implementation)
- Light theme: warm porcelain canvas #F7F7F4; graphite text #20232A; restrained borders #E3E5E7; muted violet accent #6558C9; semantic colors for status only. Dark theme: near-black #17191E, raised surface #23262D, text #F0F1F4, muted violet #A39AF5. Contrast and readability take precedence over exact colors; actual token values must pass accessibility checks.
- Modern neutral sans typography (Inter or approved local/packaged equivalent), 12–13 px metadata, 13–14 px UI controls, 15–16 px regular text, clear generated content hierarchies. No unnecessary captions/badges/step numbers or ornamental headings.
- Sidebar: approximately 252 px initial width, adjustable 224–320 px and collapsible. Tab rows ~36 px, title/favicon, close on hover/focus, clearly selected state, drag reorder, pinned section, workspace groups. A compact workspace switcher and search/command launcher. Distinct Morph state glyph; distinguish source tabs from saved workspaces.
- Main: real browsing canvas with rounded, restrained frame and top controls; URL/search, back, forward, reload/stop, Original/Morph toggle, source status and workspace action. Keep URL visible/trustworthy on all page modes. Native window controls remain platform-correct; no fake OS controls. No persistent AI chat panel.
- New-tab screen: minimal input and useful shortcuts from allowed local settings; no invented destinations, marketing filler or dummy recent history. Empty and disconnected states explicit.
- Morph View: true application-like interface occupying main canvas; clear current source(s), objective control, compact Original toggle, progressive streaming and data/interaction states. Content layouts determined by registered components and model output, not hardcoded domain pages.
- Workspace View: selected-source list, source coverage/freshness, intent, generated content and direct source navigation. Tab selection visibly controls what is sent to models. No implicit collection from other tabs.
- Command palette: keyboard-first search/new tab/navigate/switch/Morph/workspace operations, with only genuinely wired commands enabled. The palette must not be accidentally covered by native WebContentsViews; temporary main-owned view detachment or approved overlay.
- Motion: subtle 140–220ms easing, no unending spring effects, no unnecessary animation of website content. Respect reduced-motion. Smooth open/close, tab selection, sidebar collapse and Morph transitions; correctness before visual animation. Do not imitate Arc pixel-for-pixel.
- Accessibility: keyboard navigation and focus restoration, correct semantics, screen reader labels, contrast checks, platform shortcuts, no color-only status. Readable at laptop and large desktop widths. Minimum supported window size documented; gracefully collapse sidebar at smaller sizes rather than cover essential controls.

## Frontend surface list
1. Shell: window-aligned sidebar, workspace switcher, tab list, toolbar, canvas and status feedback.
2. New tab and command palette: navigation and intent entry, real history/saved context only after backend connection.
3. Original: empty/loading/ready/error with native view layout; source URL and original webpage remain visible.
4. Morph: not-generated, capture/analysis/generation progress, streaming, complete, stale, unsupported, failed, cancellation, retry, source inspection. No fake results.
5. Workspace: source selection, source-set confirmation, objective, generation, stale/closed source indicators and source navigation.
6. Settings: appearance, Auto Morph toggle, capture/rate policy information, privacy and clear local context; only genuinely connected settings enabled and persist via approved contracts.

## Component boundary
Design primitives and tokens in packages/design-system; browser shell UI in apps/browser-ui; generated component contracts and functionality in packages/openui-library. Do not conflate product chrome with website-derived generated content. No proprietary copied assets; use standard icons, original assets or permitted media.

## Reference direction
Arc's official help describes vertical/organized tabs, Spaces and pinned tabs: https://start.arc.net/cure-tab-overload. The project borrows organizational concepts, not its exact visual design. The initial visual token values and dimensions above are design proposals, not user-supplied pixel specifications.
