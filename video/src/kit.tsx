import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import type React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const inter = loadInter("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;

export const C = {
  bg: "#050608",
  ink: "#F4F4F6",
  dim: "rgba(244,244,246,0.62)",
  violet: "#7B61FF",
  cyan: "#38D3F2",
  pearl: "#F2E9DC",
  iris: "linear-gradient(100deg,#7B61FF 0%,#38D3F2 48%,#F2E9DC 100%)",
};
// Window footage is 16:10 (1440x900 CSS at 2x).
export const WIN_W = 1500;
export const WIN_H = 937.5;

export const ease = Easing.bezier(0.22, 1, 0.36, 1); // expo-like out
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const useT = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return { f, fps, t: f / fps };
};
export const ramp = (t: number, a: number, b: number, e = ease) => interpolate(t, [a, b], [0, 1], { ...clamp, easing: e });
export const springAt = (f: number, fps: number, at: number, damping = 18, mass = 0.9) =>
  spring({ frame: f - at * fps, fps, config: { damping, mass, stiffness: 120 } });

export const Backdrop: React.FC<{ tint?: number }> = ({ tint = 1 }) => {
  const { t } = useT();
  const a = Math.sin(t * 0.21) * 120;
  const b = Math.cos(t * 0.17) * 140;
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <AbsoluteFill
        style={{
          opacity: 0.55 * tint,
          background: `radial-gradient(900px 620px at ${560 + a}px ${300 + b * 0.5}px, rgba(123,97,255,0.30), transparent 70%), radial-gradient(1000px 700px at ${1420 - b}px ${820 + a * 0.4}px, rgba(56,211,242,0.20), transparent 70%), radial-gradient(1200px 500px at 960px 1180px, rgba(242,233,220,0.08), transparent 70%)`,
        }}
      />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.65) 100%)" }} />
    </AbsoluteFill>
  );
};

/** A floating window of genuine footage. */
export const Win: React.FC<{
  src: string;
  w?: number;
  h?: number;
  style?: React.CSSProperties;
  radius?: number;
  glow?: number;
  children?: React.ReactNode;
}> = ({ src, w = WIN_W, h = WIN_H, style, radius = 18, glow = 0, children }) => (
  <div
    style={{
      position: "absolute",
      width: w,
      height: h,
      borderRadius: radius,
      overflow: "hidden",
      background: "#fff",
      boxShadow: `0 60px 140px rgba(0,0,0,0.55), 0 18px 40px rgba(0,0,0,0.35), 0 0 0 1px rgba(255,255,255,0.10)${glow ? `, 0 0 ${80 * glow}px ${10 * glow}px rgba(123,97,255,${0.35 * glow}), 0 0 ${160 * glow}px rgba(56,211,242,${0.25 * glow})` : ""}`,
      ...style,
    }}
  >
    <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
    {children}
  </div>
);

/** Words rise out of a mask, sharpen, and leave upward. */
export const Kinetic: React.FC<{
  text: string;
  at: number;
  out: number;
  size?: number;
  weight?: number;
  style?: React.CSSProperties;
  accent?: string[];
}> = ({ text, at, out, size = 84, weight = 650, style, accent = ["Morph", "MORPH"] }) => {
  const { f, fps, t } = useT();
  if (t < at - 0.1 || t > out + 0.6) return null;
  const words = text.split(" ");
  const leave = ramp(t, out, out + 0.45, easeInOut);
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        gap: `0 ${size * 0.26}px`,
        fontFamily: inter,
        fontSize: size,
        fontWeight: weight,
        letterSpacing: "-0.035em",
        lineHeight: 1.08,
        color: C.ink,
        opacity: 1 - leave,
        transform: `translateY(${-28 * leave}px)`,
        filter: `blur(${leave * 8}px)`,
        ...style,
      }}
    >
      {words.map((w, i) => {
        const p = springAt(f, fps, at + i * 0.06, 20, 0.8);
        const isAccent = accent.some((a) => w.replace(/[.,]/g, "") === a);
        return (
          <span key={i} style={{ display: "inline-block", overflow: "hidden", paddingBottom: size * 0.12 }}>
            <span
              style={{
                display: "inline-block",
                transform: `translateY(${(1 - p) * 105}%)`,
                filter: `blur(${(1 - p) * 10}px)`,
                ...(isAccent
                  ? { backgroundImage: C.iris, WebkitBackgroundClip: "text", color: "transparent" }
                  : {}),
              }}
            >
              {w}
            </span>
          </span>
        );
      })}
    </div>
  );
};

export const Tag: React.FC<{ text: string; dark?: boolean }> = ({ text }) => {
  const { t } = useT();
  const o = ramp(t, 0.2, 0.7);
  return (
    <div
      style={{
        position: "absolute",
        left: 56,
        bottom: 30,
        display: "flex",
        alignItems: "center",
        gap: 10,
        fontFamily: mono,
        fontSize: 15,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        color: "rgba(244,244,246,0.66)",
        opacity: o,
        padding: "8px 14px",
        borderRadius: 999,
        background: "rgba(10,10,14,0.55)",
        border: "1px solid rgba(255,255,255,0.10)",
        backdropFilter: "blur(8px)",
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: 7, background: C.cyan, boxShadow: `0 0 10px ${C.cyan}` }} />
      {text}
    </div>
  );
};

/** Chapter title: eyebrow + headline, top-left. */
export const TitleOver: React.FC<{ title?: { eyebrow: string; text: string; at: number; out: number }; center?: boolean }> = ({
  title,
  center,
}) => {
  const { t } = useT();
  if (!title) return null;
  const o = ramp(t, title.at, title.at + 0.35) * (1 - ramp(t, title.out, title.out + 0.4));
  return (
    <div
      style={
        center
          ? { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 30 }
          : { position: "absolute", left: 96, top: 64, zIndex: 30 }
      }
    >
      <div
        style={{
          fontFamily: mono,
          fontSize: center ? 24 : 18,
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          color: C.cyan,
          textShadow: "0 0 18px rgba(56,211,242,0.55)",
          opacity: o,
          marginBottom: 14,
          transform: `translateY(${(1 - o) * 10}px)`,
        }}
      >
        {title.eyebrow}
      </div>
      <Kinetic text={title.text} at={title.at + 0.08} out={title.out} size={center ? 104 : 60} style={center ? {} : { justifyContent: "flex-start" }} />
    </div>
  );
};

export const Cursor: React.FC<{ x: number; y: number; press: number; scale?: number }> = ({ x, y, press, scale = 1 }) => (
  <div style={{ position: "absolute", left: x, top: y, zIndex: 50, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
    {press > 0 && press < 1 && (
      <div
        style={{
          position: "absolute",
          left: -28 * (0.4 + press),
          top: -28 * (0.4 + press),
          width: 56 * (0.4 + press),
          height: 56 * (0.4 + press),
          borderRadius: 999,
          border: `3px solid rgba(123,97,255,${0.9 * (1 - press)})`,
          background: `rgba(56,211,242,${0.18 * (1 - press)})`,
        }}
      />
    )}
    <svg
      width={30}
      height={40}
      viewBox="0 0 30 40"
      style={{
        transform: `scale(${press > 0 && press < 0.5 ? 0.86 : 1})`,
        filter: "drop-shadow(0 4px 8px rgba(0,0,0,0.45))",
      }}
    >
      <path d="M2 2 L2 31 L9.5 24.5 L14.5 36 L19.5 33.8 L14.6 22.6 L24.5 22.6 Z" fill="#111" stroke="#fff" strokeWidth={2.2} strokeLinejoin="round" />
    </svg>
  </div>
);

/** The MORPH transformation: an iridescent seam sweeps across and the new interface resolves. */
export const MorphReveal: React.FC<{ from: React.ReactNode; to: React.ReactNode; at: number; dur?: number; w?: number; h?: number }> = ({
  from,
  to,
  at,
  dur = 0.95,
  w = WIN_W,
  h = WIN_H,
}) => {
  const { t } = useT();
  const p = ramp(t, at, at + dur, easeInOut);
  const pre = ramp(t, at - 0.9, at, Easing.in(Easing.quad)) * (1 - p);
  const skew = 0.12;
  const edge = -skew * 100 + p * (100 + 2 * skew * 100);
  const clip = `polygon(0% 0%, ${edge + skew * 100}% 0%, ${edge - skew * 100}% 100%, 0% 100%)`;
  return (
    <div style={{ position: "absolute", inset: 0, width: w, height: h }}>
      <div style={{ position: "absolute", inset: 0, filter: `saturate(${1 - 0.6 * p}) brightness(${1 - 0.12 * p + 0.08 * pre})`, transform: `scale(${1 - 0.015 * p})` }}>
        {from}
      </div>
      {p > 0 && (
        <div style={{ position: "absolute", inset: 0, clipPath: clip, filter: `brightness(${1 + 0.25 * (1 - p)})` }}>{to}</div>
      )}
      {p > 0 && p < 1 && (
        <div
          style={{
            position: "absolute",
            top: "-10%",
            height: "120%",
            left: `${edge}%`,
            width: 120,
            marginLeft: -60,
            transform: `skewX(${-Math.atan((2 * skew * w) / h) * (180 / Math.PI)}deg)`,
            background: "linear-gradient(90deg, transparent, rgba(123,97,255,0.55) 35%, rgba(255,255,255,0.95) 50%, rgba(56,211,242,0.6) 65%, transparent)",
            filter: "blur(10px)",
            mixBlendMode: "screen",
          }}
        />
      )}
      {pre > 0 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            boxShadow: `inset 0 0 ${120 * pre}px rgba(123,97,255,${0.5 * pre})`,
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
};

/** Camera that keeps a focus point centred as it zooms. */
export const cam = (cx: number, cy: number, z: number, w = WIN_W, h = WIN_H) =>
  `translate(${(0.5 - cx) * w * (z - 1)}px, ${(0.5 - cy) * h * (z - 1)}px) scale(${z})`;

/** The MORPH mark: two forms that merge into one. */
export const Mark: React.FC<{ p: number; size?: number }> = ({ p, size = 120 }) => {
  const off = (1 - p) * size * 0.55;
  const rot = (1 - p) * 14;
  const r = 0.22 + p * 0.12;
  const sq = (dx: number, dr: number, fill: boolean) => (
    <div
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: size,
        height: size,
        borderRadius: size * r,
        transform: `translateX(${dx}px) rotate(${dr}deg)`,
        border: fill ? "none" : `${size * 0.07}px solid rgba(244,244,246,${0.9 - 0.9 * p})`,
        background: fill ? C.iris : "transparent",
        opacity: fill ? p : 1,
        boxShadow: fill ? `0 0 ${60 * p}px rgba(123,97,255,${0.55 * p}), 0 0 ${120 * p}px rgba(56,211,242,${0.3 * p})` : "none",
      }}
    />
  );
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      {sq(-off, -rot, false)}
      {sq(off, rot, false)}
      {sq(0, 0, true)}
      <div
        style={{
          position: "absolute",
          left: size * 0.3,
          top: size * 0.3,
          width: size * 0.4,
          height: size * 0.4,
          borderRadius: size * 0.4,
          background: C.bg,
          opacity: p,
          transform: `scale(${0.6 + 0.4 * p})`,
        }}
      />
    </div>
  );
};
