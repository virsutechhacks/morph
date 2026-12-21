import type React from "react";
import { AbsoluteFill, Img, interpolate, staticFile } from "remotion";
import type { Scene } from "./films.ts";
import {
  Backdrop,
  C,
  Cursor,
  cam,
  clamp,
  ease,
  easeInOut,
  inter,
  Kinetic,
  Mark,
  MorphReveal,
  mono,
  ramp,
  springAt,
  Tag,
  TitleOver,
  useT,
  WIN_H,
  WIN_W,
  Win,
} from "./kit.tsx";

type Of<K extends Scene["kind"]> = Extract<Scene, { kind: K }>;
const Stage: React.FC<{ children: React.ReactNode; persp?: number }> = ({ children, persp = 2400 }) => (
  <AbsoluteFill style={{ perspective: persp, perspectiveOrigin: "50% 45%" }}>{children}</AbsoluteFill>
);
const centered = (w: number, h: number, dy = 12): React.CSSProperties => ({ left: (1920 - w) / 2, top: (1080 - h) / 2 + dy });

// ---------------- intro ----------------
const Intro: React.FC<{ s: Of<"intro"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const layout = [
    [-560, -250, -380, 22],
    [520, -230, -520, -20],
    [-40, 40, -120, 6],
    [-640, 260, -640, 26],
    [600, 250, -300, -24],
    [80, -330, -900, -8],
    [-80, 330, -1000, 10],
  ];
  const away = ramp(t, s.logoAt - 0.25, s.logoAt + 0.6, easeInOut);
  const dim = ramp(t, 0.3, 1.3) * 0.55 + away * 0.3;
  const mark = springAt(f, fps, s.logoAt, 16);
  const flash = interpolate(t, [s.logoAt - 0.05, s.logoAt + 0.08, s.logoAt + 0.7], [0, 0.55, 0], clamp);
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage persp={1800}>
        {s.pages.map((src, i) => {
          const [x = 0, y = 0, z = 0, ry = 0] = layout[i % layout.length] ?? [];
          const enter = springAt(f, fps, 0.15 + i * 0.16, 22, 1.1);
          const drift = t * (i % 2 ? 9 : -11);
          const out = away * (1 + i * 0.12);
          return (
            <Win
              key={i}
              src={src}
              w={880}
              h={550}
              radius={14}
              style={{
                ...centered(880, 550, 0),
                transform: `translate3d(${x * (1 + out * 1.6) + drift}px, ${y * (1 + out * 1.4) + (1 - enter) * 500}px, ${z - out * 900}px) rotateY(${ry}deg) rotateX(${8 - 4 * enter}deg)`,
                opacity: enter * (1 - away),
                filter: `brightness(${1 - dim}) blur(${away * 6}px)`,
              }}
            />
          );
        })}
      </Stage>
      <AbsoluteFill style={{ background: "#fff", opacity: flash, mixBlendMode: "overlay" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 44 }}>
        {t > s.logoAt - 0.1 && (
          <div style={{ transform: `scale(${0.5 + 0.5 * mark})`, opacity: mark }}>
            <Mark p={ramp(t, s.logoAt, s.logoAt + 0.9)} size={96} />
          </div>
        )}
        <div style={{ position: "relative", width: 1800, height: 220 }}>
          {s.lines.map((l, i) => (
            <div key={i} style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Kinetic text={l.text} at={l.at} out={l.out} size={l.text.length > 34 ? 72 : 92} />
            </div>
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------- transform: Original -> Morph in one window ----------------
const ObjectiveChip: React.FC<{ text: string; at: number }> = ({ text, at }) => {
  const { f, fps, t } = useT();
  const p = springAt(f, fps, at, 18);
  const n = Math.round(interpolate(t, [at + 0.1, at + 0.1 + text.length * 0.035], [0, text.length], clamp));
  return (
    <div
      style={{
        position: "absolute",
        left: "50%",
        top: 46,
        zIndex: 40,
        transform: `translateX(-50%) translateY(${(1 - p) * -30}px)`,
        opacity: p,
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "16px 26px",
        borderRadius: 18,
        background: "rgba(14,14,20,0.82)",
        border: "1px solid rgba(255,255,255,0.14)",
        boxShadow: "0 20px 60px rgba(0,0,0,0.5), 0 0 40px rgba(123,97,255,0.25)",
        backdropFilter: "blur(14px)",
        fontFamily: inter,
        fontSize: 30,
        fontWeight: 500,
        color: C.ink,
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ fontFamily: mono, fontSize: 16, letterSpacing: "0.14em", color: C.cyan }}>GOAL</span>
      <span>
        {text.slice(0, n)}
        <span style={{ opacity: Math.floor(t * 2.5) % 2 ? 0.9 : 0.1, color: C.cyan }}>|</span>
      </span>
    </div>
  );
};

const Transform: React.FC<{ s: Of<"transform"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const enter = springAt(f, fps, 0, 22, 1);
  const titleBlur = s.title ? 1 - ramp(t, s.title.out - 0.2, s.title.out + 0.4) : 0;
  const [fx, fy, fz] = s.focus ?? [0.5, 0.5, 1.04];
  const push = ramp(t, s.at, s.dur + 0.4, easeInOut);
  const z = interpolate(push, [0, 1], [1, fz]);
  const glow = interpolate(t, [s.at - 0.8, s.at, s.at + 1.2], [0, 0.9, 0], clamp);
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage>
        <div
          style={{
            position: "absolute",
            ...centered(WIN_W, WIN_H, 22),
            width: WIN_W,
            height: WIN_H,
            transform: `translateY(${(1 - enter) * 120}px) rotateX(${(1 - enter) * 10}deg) scale(${0.9 + 0.1 * enter - 0.06 * titleBlur})`,
            opacity: Math.min(1, enter * 1.4),
            filter: `blur(${titleBlur * 9}px) brightness(${1 - titleBlur * 0.45})`,
          }}
        >
          <Win src={s.morph} glow={glow} style={{ left: 0, top: 0, background: "transparent" }}>
            <div style={{ position: "absolute", inset: 0, transform: cam(fx, fy, z), background: "#fff" }}>
              <MorphReveal
                at={s.at}
                from={<Img src={staticFile(s.original)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
                to={<Img src={staticFile(s.morph)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
              />
            </div>
          </Win>
        </div>
        {s.objective && <ObjectiveChip text={s.objective.text} at={s.objective.at} />}
      </Stage>
      <ModeBadge at={s.at} />
      <TitleOver title={s.title} center />
      <Tag text={t < s.at ? `Original · ${s.originalLabel}` : s.tag} />
    </AbsoluteFill>
  );
};

/** Original | Morph state indicator at top right, switching on the reveal. */
const ModeBadge: React.FC<{ at: number }> = ({ at }) => {
  const { t } = useT();
  const p = ramp(t, at, at + 0.35);
  const o = ramp(t, 0.3, 0.7);
  const pill = (label: string, on: number) => (
    <span
      style={{
        padding: "8px 18px",
        borderRadius: 999,
        background: on > 0.5 ? (label === "Morph" ? C.iris : "rgba(255,255,255,0.9)") : "transparent",
        color: on > 0.5 ? "#0b0b10" : "rgba(244,244,246,0.6)",
        fontWeight: 600,
      }}
    >
      {label}
    </span>
  );
  return (
    <div
      style={{
        position: "absolute",
        right: 56,
        bottom: 26,
        display: "flex",
        gap: 4,
        padding: 5,
        borderRadius: 999,
        fontFamily: inter,
        fontSize: 18,
        background: "rgba(10,10,14,0.6)",
        border: "1px solid rgba(255,255,255,0.12)",
        opacity: o,
      }}
    >
      {pill("Original", 1 - p)}
      {pill("Morph", p)}
    </div>
  );
};

// ---------------- split: synced scroll ----------------
const Split: React.FC<{ s: Of<"split"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const enter = springAt(f, fps, 0, 22, 1);
  const lw = 640;
  const top = s.title ? 175 : 95;
  const lh = s.title ? 840 : 900;
  const scale = lw / 2372;
  const ys = s.left.keys.map((k) => k[0]);
  const vs = s.left.keys.map((k) => k[1]);
  const y = interpolate(t, ys, vs, { ...clamp, easing: easeInOut });
  const rw = 1140;
  const rh = rw / 1.6;
  const idx = s.right.times.filter((x) => t >= x).length - 1;
  const local = t - (s.right.times[idx] ?? 0);
  const slide = idx > 0 ? 1 - ramp(local, 0, 0.55, ease) : 0;
  const label = (text: string, color = C.dim) => (
    <div style={{ fontFamily: mono, fontSize: 16, letterSpacing: "0.12em", textTransform: "uppercase", color, marginBottom: 14 }}>{text}</div>
  );
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage>
        <div
          style={{
            position: "absolute",
            left: 70,
            top,
            transform: `translateX(${(1 - enter) * -300}px) rotateY(${8 * (1 - enter) + 6}deg)`,
            transformOrigin: "100% 50%",
            opacity: enter,
          }}
        >
          {label(s.left.label)}
          <div style={{ width: lw, height: lh, borderRadius: 16, overflow: "hidden", background: "#fff", boxShadow: "0 40px 100px rgba(0,0,0,0.5)" }}>
            <Img src={staticFile(s.left.src)} style={{ width: lw, transform: `translateY(${-y * scale}px)`, display: "block" }} />
          </div>
        </div>
        <div
          style={{
            position: "absolute",
            left: 740,
            top: top + (lh - rh) / 2,
            transform: `translateX(${(1 - enter) * 300}px) rotateY(${-4 * enter}deg)`,
            transformOrigin: "0% 50%",
            opacity: enter,
          }}
        >
          {label(s.right.label, C.cyan)}
          <div style={{ position: "relative", width: rw, height: rh, borderRadius: 16, overflow: "hidden", background: "#fff", boxShadow: "0 50px 120px rgba(0,0,0,0.55), 0 0 60px rgba(123,97,255,0.18)" }}>
            {idx > 0 && (
              <Img
                src={staticFile(s.right.srcs[idx - 1]!)}
                style={{ position: "absolute", width: rw, height: rh, transform: `translateY(${-(1 - slide) * rh * 0.35}px)`, opacity: slide }}
              />
            )}
            <Img
              src={staticFile(s.right.srcs[idx]!)}
              style={{ position: "absolute", width: rw, height: rh, transform: `translateY(${slide * rh * 0.35}px)`, opacity: 1 - slide * 0.6 }}
            />
          </div>
        </div>
      </Stage>
      <TitleOver title={s.title} />
      <Tag text={s.tag} />
    </AbsoluteFill>
  );
};

// ---------------- focus: camera moves across a window ----------------
const Focus: React.FC<{ s: Of<"focus"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const enter = springAt(f, fps, 0, 24, 1);
  const i = s.shots.filter((x) => t >= x.at).length - 1;
  const cur = s.shots[i]!;
  const prev = s.shots[Math.max(0, i - 1)]!;
  const k = i > 0 ? ramp(t - cur.at, 0, 0.9, easeInOut) : 1;
  const z0 = i === 0 ? 1 : prev.zoom;
  const zStart = i === 0 ? interpolate(enter, [0, 1], [1, cur.zoom]) : cur.zoom;
  const cx = interpolate(k, [0, 1], [prev.cx, cur.cx]);
  const cy = interpolate(k, [0, 1], [prev.cy, cur.cy]);
  const z = i === 0 ? zStart + 0.02 * t : interpolate(k, [0, 1], [z0, cur.zoom]) + 0.02 * (t - cur.at);
  const fade = i > 0 && cur.src !== prev.src ? k : 1;
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage>
        <div style={{ position: "absolute", ...centered(WIN_W, WIN_H, 22), width: WIN_W, height: WIN_H, opacity: Math.min(1, enter * 1.5) }}>
          <Win src={cur.src} style={{ left: 0, top: 0 }}>
            <div style={{ position: "absolute", inset: 0, transform: cam(cx, cy, z) }}>
              {fade < 1 && <Img src={staticFile(prev.src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />}
              <Img src={staticFile(cur.src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: fade }} />
            </div>
          </Win>
        </div>
      </Stage>
      <TitleOver title={s.title} />
      <Tag text={s.tag} />
    </AbsoluteFill>
  );
};

// ---------------- interact: genuine states, cursor and clicks ----------------
const Interact: React.FC<{ s: Of<"interact"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const enter = springAt(f, fps, 0, 24, 1);
  const z = interpolate(enter, [0, 1], [s.zoom * 0.88, s.zoom]) + 0.012 * t;
  const i = s.states.filter((x) => t >= x.at).length - 1;
  const cur = s.states[i]!;
  const prev = s.states[Math.max(0, i - 1)]!;
  const fade = i > 0 ? ramp(t - cur.at, 0, 0.12) : 1;
  const sx = WIN_W / 1440;
  const sy = WIN_H / 900;
  // Cursor path: glide in, arrive 0.25 s before each click.
  const pts = s.clicks.map((c) => ({ t: c.at, x: c.x * sx, y: c.y * sy }));
  const first = pts[0]!;
  const keysT = [first.t - 1.1, ...pts.flatMap((p) => [p.t - 0.25, p.t + 0.1])];
  const keysX = [first.x + 260, ...pts.flatMap((p) => [p.x, p.x])];
  const keysY = [first.y + 220, ...pts.flatMap((p) => [p.y, p.y])];
  const cxp = interpolate(t, keysT, keysX, { ...clamp, easing: easeInOut });
  const cyp = interpolate(t, keysT, keysY, { ...clamp, easing: easeInOut });
  const last = [...s.clicks].reverse().find((c) => t >= c.at);
  const press = last ? ramp(t - last.at, 0, 0.45) : 0;
  const cursorO = ramp(t, first.t - 1.2, first.t - 0.8);
  const cap = s.caption;
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage>
        <div style={{ position: "absolute", ...centered(WIN_W, WIN_H, 10), width: WIN_W, height: WIN_H, opacity: Math.min(1, enter * 1.5) }}>
          <Win src={cur.src} style={{ left: 0, top: 0 }}>
            <div style={{ position: "absolute", inset: 0, transform: cam(s.cx, s.cy, z) }}>
              {fade < 1 && <Img src={staticFile(prev.src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />}
              <Img src={staticFile(cur.src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: fade }} />
              <div style={{ opacity: cursorO }}>
                <Cursor x={cxp} y={cyp} press={press} scale={1 / z} />
              </div>
            </div>
          </Win>
        </div>
      </Stage>
      {cap && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 96, display: "flex", justifyContent: "center", zIndex: 30 }}>
          <div
            style={{
              opacity: ramp(t, cap.at, cap.at + 0.4) * (1 - ramp(t, cap.out, cap.out + 0.35)),
              padding: "16px 30px",
              borderRadius: 16,
              background: "rgba(8,8,12,0.78)",
              border: "1px solid rgba(255,255,255,0.12)",
              fontFamily: inter,
              fontWeight: 600,
              fontSize: 34,
              letterSpacing: "-0.02em",
              color: C.ink,
              backdropFilter: "blur(12px)",
            }}
          >
            {cap.text}
          </div>
        </div>
      )}
      <TitleOver title={s.title} />
      <Tag text={s.tag} />
    </AbsoluteFill>
  );
};

// ---------------- triptych: same page, three interfaces ----------------
const Triptych: React.FC<{ s: Of<"triptych"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const w = 590;
  const h = w / 1.6;
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage persp={1600}>
        {s.items.map((it, i) => {
          const p = springAt(f, fps, 0.1 + i * 0.18, 20, 1);
          const x = (i - 1) * (w + 34);
          const ry = (1 - i) * 14 * (1 - 0.4 * ramp(t, 0.6, s.dur));
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: 960 - w / 2 + x,
                top: 300,
                transform: `translateY(${(1 - p) * 160}px) rotateY(${ry}deg) scale(${1 + 0.03 * ramp(t, 0.6, s.dur)})`,
                opacity: p,
              }}
            >
              <Win src={it.src} w={w} h={h} radius={12} glow={i === 2 ? 0.5 * p : 0} style={{ position: "relative" }} />
              <div
                style={{
                  marginTop: 28,
                  textAlign: "center",
                  fontFamily: inter,
                  fontWeight: 600,
                  fontSize: 38,
                  letterSpacing: "-0.02em",
                  color: i === 0 ? C.dim : C.ink,
                }}
              >
                {it.label}
              </div>
            </div>
          );
        })}
      </Stage>
      <div style={{ position: "absolute", top: 120, left: 0, right: 0, display: "flex", justifyContent: "center" }}>
        <Kinetic text="One page. Two interfaces." at={0.35} out={s.dur - 0.3} size={64} />
      </div>
      <Tag text={s.tag} />
    </AbsoluteFill>
  );
};

// ---------------- dual: two source tabs ----------------
const Dual: React.FC<{ s: Of<"dual"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const w = 800;
  const h = 800;
  const scale = w / 2372;
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage persp={1800}>
        {s.items.map((it, i) => {
          const p = springAt(f, fps, 0.05 + i * 0.3, 22, 1);
          const y = interpolate(t, [0.6, s.dur], [0, it.scroll], { ...clamp, easing: easeInOut });
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: i === 0 ? 120 : 1000,
                top: 210,
                transform: `translateX(${(1 - p) * (i ? 500 : -500)}px) rotateY(${i ? -10 : 10}deg)`,
                transformOrigin: i ? "0% 50%" : "100% 50%",
                opacity: p,
              }}
            >
              <div style={{ fontFamily: mono, fontSize: 17, letterSpacing: "0.1em", textTransform: "uppercase", color: C.dim, marginBottom: 14 }}>{it.label}</div>
              <div style={{ width: w, height: h, borderRadius: 16, overflow: "hidden", background: "#fff", boxShadow: "0 40px 110px rgba(0,0,0,0.55)" }}>
                <Img src={staticFile(it.src)} style={{ width: w, display: "block", transform: `translateY(${-y * scale}px)` }} />
              </div>
            </div>
          );
        })}
      </Stage>
      <TitleOver title={s.title} />
      <Tag text={s.tag} />
    </AbsoluteFill>
  );
};

// ---------------- converge: sources merge into a workspace ----------------
const Converge: React.FC<{ s: Of<"converge"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const m = ramp(t, s.at - 1.2, s.at + 0.1, easeInOut);
  const res = springAt(f, fps, s.at - 0.1, 18, 1);
  const w = 760;
  const h = w / 1.6;
  const a = s.after;
  const k = a ? ramp(t, a.at, a.at + 0.9, easeInOut) : 0;
  const z = a ? interpolate(k, [0, 1], [1.0, a.zoom]) : 1 + 0.03 * ramp(t, s.at, s.dur);
  const fade = a ? ramp(t, a.at, a.at + 0.25) : 0;
  const flash = interpolate(t, [s.at - 0.1, s.at + 0.05, s.at + 0.6], [0, 0.6, 0], clamp);
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage persp={1800}>
        {t < s.at + 0.2 &&
          s.sources.map((src, i) => {
            const side = i ? 1 : -1;
            const enter = springAt(f, fps, i * 0.15, 22, 1);
            return (
              <Win
                key={i}
                src={src}
                w={w}
                h={h}
                radius={14}
                style={{
                  ...centered(w, h, 0),
                  transform: `translate3d(${side * (430 * (1 - m) + (1 - enter) * 600)}px, ${(1 - m) * 10}px, ${-260 * m}px) rotateY(${-side * 16 * (1 - m)}deg) scale(${1 - 0.35 * m})`,
                  opacity: enter * (1 - ramp(t, s.at - 0.2, s.at + 0.15)),
                  filter: `blur(${m * 4}px) brightness(${1 + m * 0.6})`,
                }}
              />
            );
          })}
        {t >= s.at - 0.15 && (
          <div
            style={{
              position: "absolute",
              ...centered(WIN_W, WIN_H, 22),
              width: WIN_W,
              height: WIN_H,
              transform: `scale(${0.82 + 0.18 * res})`,
              opacity: Math.min(1, res * 1.6),
            }}
          >
            <Win src={s.result} glow={0.8 * (1 - ramp(t, s.at, s.at + 1.4))} style={{ left: 0, top: 0 }}>
              <div style={{ position: "absolute", inset: 0, transform: a ? cam(a.cx, a.cy, z) : `scale(${z})` }}>
                <Img src={staticFile(s.result)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
                {a && fade > 0 && <Img src={staticFile(a.src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: fade }} />}
              </div>
            </Win>
          </div>
        )}
      </Stage>
      <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 50%, rgba(255,255,255,0.9), rgba(123,97,255,0.4) 30%, transparent 60%)", opacity: flash, mixBlendMode: "screen" }} />
      <Tag text={t < s.at ? "Real app · two selected tabs" : s.tag} />
    </AbsoluteFill>
  );
};

// ---------------- montage ----------------
const Montage: React.FC<{ s: Of<"montage"> }> = ({ s }) => {
  const { t } = useT();
  const per = s.dur / s.items.length;
  const i = Math.min(s.items.length - 1, Math.floor(t / per));
  const local = t - i * per;
  const inP = ramp(local, 0, 0.42, ease);
  const it = s.items[i]!;
  const vel = 1 - inP;
  const w = 1300;
  const h = w / 1.6;
  return (
    <AbsoluteFill>
      <Backdrop />
      <Stage>
        <div
          style={{
            position: "absolute",
            ...centered(w, h, s.title ? 86 : 40),
            width: w,
            height: h,
            transform: `translateX(${(1 - inP) * 380}px) rotateY(${-10 * (1 - inP) - 3}deg) scale(${1 + 0.035 * (local / per)})`,
            filter: `blur(${vel * 10}px)`,
            opacity: Math.min(1, inP * 2),
          }}
        >
          <Win src={it.src} w={w} h={h} radius={16} />
        </div>
      </Stage>
      <div
        style={{
          position: "absolute",
          right: 96,
          top: 74,
          fontFamily: inter,
          fontWeight: 600,
          fontSize: 34,
          letterSpacing: "-0.02em",
          color: C.ink,
          opacity: ramp(local, 0.1, 0.4),
          transform: `translateY(${(1 - ramp(local, 0.1, 0.5)) * 14}px)`,
        }}
      >
        {it.label}
      </div>
      <TitleOver title={s.title} />
      <Tag text={s.tag} />
    </AbsoluteFill>
  );
};

// ---------------- logo ----------------
const Logo: React.FC<{ s: Of<"logo"> }> = ({ s }) => {
  const { f, fps, t } = useT();
  const p = ramp(t, s.at - 0.4, s.at + 0.5, easeInOut);
  const pop = springAt(f, fps, s.at - 0.4, 14);
  const word = "MORPH";
  const sheen = interpolate(t, [s.at + 0.6, s.at + 2.0], [-40, 140], clamp);
  const end = ramp(t, s.dur - 0.7, s.dur, easeInOut);
  return (
    <AbsoluteFill style={{ opacity: 1 - end }}>
      <Backdrop tint={0.8} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column" }}>
        <div style={{ transform: `scale(${0.7 + 0.3 * pop})`, marginBottom: 54 }}>
          <Mark p={p} size={150} />
        </div>
        <div style={{ display: "flex", fontFamily: inter, fontWeight: 700, fontSize: 168, letterSpacing: "-0.03em", lineHeight: 1 }}>
          {word.split("").map((ch, i) => {
            const q = springAt(f, fps, s.at + 0.15 + i * 0.07, 20);
            return (
              <span
                key={i}
                style={{
                  display: "inline-block",
                  transform: `translateY(${(1 - q) * 40}px)`,
                  opacity: q,
                  filter: `blur(${(1 - q) * 12}px)`,
                  backgroundImage: `linear-gradient(100deg, ${C.ink} ${sheen - 30}%, #ffffff ${sheen - 8}%, ${C.cyan} ${sheen}%, ${C.ink} ${sheen + 22}%)`,
                  backgroundSize: `${word.length * 100}% 100%`,
                  backgroundPosition: `${(i / (word.length - 1)) * 100}% 0`,
                  WebkitBackgroundClip: "text",
                  color: "transparent",
                }}
              >
                {ch}
              </span>
            );
          })}
        </div>
        <div style={{ marginTop: 34 }}>
          <Kinetic text={s.tagline} at={s.at + 1.0} out={s.dur + 5} size={46} weight={500} style={{ color: C.dim }} />
        </div>
        <div
          style={{
            marginTop: 40,
            fontFamily: mono,
            fontSize: 17,
            letterSpacing: "0.2em",
            color: "rgba(244,244,246,0.45)",
            opacity: ramp(t, s.at + 1.8, s.at + 2.4),
          }}
        >
          A BROWSER BUILT ON OPENUI · BURN THE CHAT
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const SceneView: React.FC<{ s: Scene }> = ({ s }) => {
  switch (s.kind) {
    case "intro":
      return <Intro s={s} />;
    case "transform":
      return <Transform s={s} />;
    case "split":
      return <Split s={s} />;
    case "focus":
      return <Focus s={s} />;
    case "interact":
      return <Interact s={s} />;
    case "triptych":
      return <Triptych s={s} />;
    case "dual":
      return <Dual s={s} />;
    case "converge":
      return <Converge s={s} />;
    case "montage":
      return <Montage s={s} />;
    case "logo":
      return <Logo s={s} />;
  }
};
