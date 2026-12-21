import type React from "react";
import { AbsoluteFill, Img, Still, staticFile } from "remotion";
import { Backdrop, C, inter, Mark, mono, Win } from "./kit.tsx";

/**
 * README and judging-guide images. Every panel is a genuine, unedited capture of the real app
 * or the original website; the frame only adds labels.
 */
type Panel = { src: string; label: string; note: string; accent?: boolean };

const Label: React.FC<{ p: Panel }> = ({ p }) => (
  <div style={{ marginBottom: 16 }}>
    <div style={{ fontFamily: inter, fontWeight: 650, fontSize: 34, letterSpacing: "-0.02em", color: p.accent ? "transparent" : C.ink, backgroundImage: p.accent ? C.iris : undefined, WebkitBackgroundClip: p.accent ? "text" : undefined, display: "inline-block" }}>
      {p.label}
    </div>
    <div style={{ fontFamily: mono, fontSize: 17, letterSpacing: "0.04em", color: C.dim, marginTop: 6 }}>{p.note}</div>
  </div>
);

const MW = 2400;
const GAP = 40;
const panelW = (n: number) => (MW - 120 - GAP * (n - 1)) / n;
const heightFor = (n: number) => Math.round(panelW(n) / 1.6 + 70 + 108 + 90);
const Row: React.FC<{ panels: Panel[]; foot?: string }> = ({ panels, foot }) => {
  const w = panelW(panels.length);
  const h = w / 1.6;
  return (
    <AbsoluteFill>
      <Backdrop tint={0.7} />
      <div style={{ position: "absolute", left: 60, right: 60, top: 60, display: "flex", gap: GAP }}>
        {panels.map((p, i) => (
          <div key={i} style={{ width: w }}>
            <Label p={p} />
            <Win src={p.src} w={w} h={h} radius={14} glow={p.accent ? 0.45 : 0} style={{ position: "relative" }} />
          </div>
        ))}
      </div>
      {foot && (
        <div style={{ position: "absolute", left: 60, bottom: 34, fontFamily: mono, fontSize: 18, letterSpacing: "0.05em", color: "rgba(244,244,246,0.5)" }}>{foot}</div>
      )}
    </AbsoluteFill>
  );
};


/** A 3x2 grid of labelled native captures. */
const Grid: React.FC<{ panels: Panel[]; foot: string }> = ({ panels, foot }) => {
  const w = panelW(3);
  const h = w / 1.6;
  return (
    <AbsoluteFill>
      <Backdrop tint={0.7} />
      <div style={{ position: "absolute", left: 60, right: 60, top: 56, display: "flex", flexWrap: "wrap", columnGap: GAP, rowGap: 44 }}>
        {panels.map((p, i) => (
          <div key={i} style={{ width: w }}>
            <Label p={p} />
            <Win src={p.src} w={w} h={h} radius={12} style={{ position: "relative" }} />
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 60, bottom: 34, fontFamily: mono, fontSize: 18, letterSpacing: "0.05em", color: "rgba(244,244,246,0.5)" }}>{foot}</div>
    </AbsoluteFill>
  );
};
const gridHeight = Math.round(56 + 2 * (panelW(3) / 1.6 + 108) + 44 + 90);

/** Wordmark banner for the README. */
const Wordmark: React.FC = () => (
  <AbsoluteFill>
    <Backdrop />
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 54 }}>
      <Mark p={1} size={150} />
      <div style={{ fontFamily: inter, fontWeight: 700, fontSize: 200, letterSpacing: "-0.035em", color: C.ink, lineHeight: 1 }}>MORPH</div>
    </AbsoluteFill>
  </AbsoluteFill>
);

/** Two original documentation tabs, cascaded, on the light browser canvas (1440x900 cell). */
const TabsPair: React.FC = () => {
  const win = (src: string, left: number, top: number) => (
    <div style={{ position: "absolute", left, top, width: 1040, height: 650, borderRadius: 14, overflow: "hidden", boxShadow: "0 30px 70px rgba(20,24,40,0.28), 0 0 0 1px rgba(20,24,40,0.12)" }}>
      <Img src={staticFile(src)} style={{ width: "100%", height: "100%", display: "block" }} />
    </div>
  );
  const tag = (text: string, left: number, top: number) => (
    <div style={{ position: "absolute", left, top, fontFamily: mono, fontSize: 26, color: "#3b3f4c", letterSpacing: "0.02em" }}>{text}</div>
  );
  return (
    <AbsoluteFill style={{ background: "linear-gradient(160deg, #f3f4f7, #e6e8ee)" }}>
      {tag("Tab 1 · electronjs.org", 56, 34)}
      {win("footage/cap/electron-original.jpg", 56, 84)}
      {tag("Tab 2 · v2.tauri.app", 1040, 34)}
      {win("footage/cap/tauri-original.jpg", 344, 220)}
    </AbsoluteFill>
  );
};

const Hero: React.FC = () => (
  <AbsoluteFill>
    <Backdrop />
    <Win src="footage/live/kyoto-explore.jpg" w={2160} h={1350} radius={20} glow={0.5} style={{ left: 120, top: 60 }} />
  </AbsoluteFill>
);

const media: Record<string, [React.FC, number]> = {
  "media-hero": [Hero, 1470],
  "media-wordmark": [Wordmark, 420],
  "media-kyoto-intents": [() => (
    <Row
      panels={[
        { src: "footage/cap/kyoto-original.jpg", label: "Original", note: "en.wikivoyage.org/wiki/Kyoto" },
        { src: "footage/live/kyoto-explore.jpg", label: "Goal: understand", note: "Explorer of districts and sights", accent: true },
        { src: "footage/live/kyoto-plan.jpg", label: "Goal: plan two days", note: "Two-day Planner", accent: true },
      ]}
      foot="Explorer and Planner: live results (Phase 14G) · the same page, two objectives, two different interfaces"
    />
  ), heightFor(3)],
  "media-planner": [() => (
    <Row
      panels={[
        { src: "footage/cap/kyoto-plan-p0.jpg", label: "Nothing placed for you", note: "Every item starts unplaced" },
        { src: "footage/cap/kyoto-plan-p4-kinkaku-up.jpg", label: "Your two days", note: "Placed by Day, reordered with arrows", accent: true },
      ]}
      foot="Real app on the live Kyoto page · Planner rendered from a replayed plan (P14G test harness), not a model result"
    />
  ), heightFor(2)],
  "media-workspace": [() => (
    <Row
      panels={[
        { src: "footage/cap/workspace-composer-ready.jpg", label: "Choose the tabs", note: "Electron + Tauri docs, explicit selection" },
        { src: "footage/live/ws-compare.jpg", label: "One workspace", note: "Side-by-side comparison", accent: true },
        { src: "footage/live/ws-evidence.jpg", label: "Inspect sources", note: "Every point cited to its tab", accent: true },
      ]}
      foot="Composer: real app capture, 21 Dec 2026 (not submitted) · Comparison and evidence: live result (Phase 14)"
    />
  ), heightFor(3)],
  "media-browser": [() => (
    <Grid
      panels={[
        { src: "footage/shell/03-tabs-pinned-favorites.jpg", label: "Spaces & pinned tabs", note: "Sidebar-first browsing" },
        { src: "footage/shell/08-theme-ocean-gradient-light.jpg", label: "Themes & gradients", note: "Ocean gradient · light" },
        { src: "footage/shell/07-theme-sage-dark.jpg", label: "Dark mode", note: "Sage · dark" },
        { src: "footage/shell/17-source-inspection.jpg", label: "Source inspection", note: "Every citation opens its passage" },
        { src: "footage/shell/replay-1-skeleton-light.jpg", label: "Loading states", note: "A skeleton while the page is read" },
        { src: "footage/shell/10-command-palette.jpg", label: "Command palette", note: "Keyboard-first" },
      ]}
      foot="Real app · native window captures (Phase 14E) · loading state from the replay harness (Phase 14D)"
    />
  ), gridHeight],
};

export const MediaStills: React.FC = () => (
  <>
    {Object.entries(media).map(([id, [Comp, height]]) => (
      <Still key={id} id={id} component={Comp} width={MW} height={height} />
    ))}
    <Still id="media-tabs-pair" component={TabsPair} width={1440} height={900} />
  </>
);
