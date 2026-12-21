import type React from "react";
import { AbsoluteFill } from "remotion";
import { Backdrop, C, inter, Mark, mono, Win } from "./kit.tsx";

/** Thumbnail: the same Kyoto page as Explorer and Planner, under the mark. */
export const Thumbnail: React.FC = () => (
  <AbsoluteFill>
    <Backdrop />
    <AbsoluteFill style={{ perspective: 1800 }}>
      <Win src="footage/cap/kyoto-original.jpg" w={760} h={475} radius={14} style={{ left: 120, top: 470, transform: "rotateY(16deg)", filter: "brightness(0.55)" }} />
      <Win src="footage/live/kyoto-explore.jpg" w={820} h={512} radius={14} style={{ left: 560, top: 430, transform: "translateZ(80px)" }} />
      <Win src="footage/live/kyoto-plan.jpg" w={760} h={475} radius={14} glow={0.7} style={{ left: 1040, top: 470, transform: "rotateY(-16deg)" }} />
    </AbsoluteFill>
    <div style={{ position: "absolute", left: 120, top: 110, display: "flex", alignItems: "center", gap: 36 }}>
      <Mark p={1} size={120} />
      <div style={{ fontFamily: inter, fontWeight: 700, fontSize: 150, letterSpacing: "-0.03em", color: C.ink, lineHeight: 1 }}>MORPH</div>
    </div>
    <div style={{ position: "absolute", left: 124, top: 300, fontFamily: inter, fontWeight: 600, fontSize: 58, letterSpacing: "-0.03em", color: C.ink }}>
      Same page. <span style={{ backgroundImage: C.iris, WebkitBackgroundClip: "text", color: "transparent" }}>Different interface.</span>
    </div>
    <div style={{ position: "absolute", right: 120, top: 140, fontFamily: mono, fontSize: 22, letterSpacing: "0.18em", color: "rgba(244,244,246,0.55)" }}>
      BURN THE CHAT
    </div>
  </AbsoluteFill>
);
