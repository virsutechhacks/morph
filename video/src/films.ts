/**
 * The single source of truth for both films: scenes (picture) and cues (sound) come from the
 * same builders, so every sound sits on the frame its picture event is computed from.
 * Times are seconds; scenes receive local times. Pure data: no React, so Node can import it
 * (`node scripts/export-cues.ts`) to drive the audio mixer.
 */
export const FPS = 30;
export const W = 1920;
export const H = 1080;

export type Cat = "transitions" | "ui" | "impacts" | "ambience" | "signature" | "music" | "vo";
export interface Cue {
  t: number;
  file: string;
  cat: Cat;
  gain?: number; // dB
  start?: number; // trim start in the source, s
  dur?: number; // trim length, s
  fadeIn?: number;
  fadeOut?: number;
  rate?: number; // playback rate (pitch by resampling)
  pan?: number; // -1..1
}
export interface Title {
  eyebrow: string;
  text: string;
  at: number;
  out: number;
}
export type Click = { at: number; x: number; y: number }; // CSS px of the 1440x900 window
export type Scene =
  | { kind: "intro"; dur: number; pages: string[]; lines: { text: string; at: number; out: number }[]; logoAt: number }
  | {
      kind: "transform";
      dur: number;
      original: string;
      originalLabel: string;
      morph: string;
      at: number;
      objective?: { text: string; at: number };
      tag: string;
      title?: Title;
      focus?: [number, number, number]; // cx, cy (0..1), zoom at the end
    }
  | {
      kind: "split";
      dur: number;
      left: { src: string; label: string; keys: [number, number][] }; // [t, y px in the tall image]
      right: { srcs: string[]; times: number[]; label: string };
      tag: string;
      title?: Title;
    }
  | {
      kind: "focus";
      dur: number;
      shots: { src: string; at: number; cx: number; cy: number; zoom: number }[];
      tag: string;
      title?: Title;
    }
  | {
      kind: "interact";
      dur: number;
      states: { src: string; at: number }[];
      clicks: Click[];
      cx: number;
      cy: number;
      zoom: number;
      tag: string;
      title?: Title;
      caption?: { text: string; at: number; out: number };
    }
  | { kind: "triptych"; dur: number; items: { src: string; label: string }[]; tag: string; title?: Title }
  | {
      kind: "dual";
      dur: number;
      items: { src: string; label: string; scroll: number }[]; // tall source images
      tag: string;
      title?: Title;
    }
  | {
      kind: "converge";
      dur: number;
      sources: string[];
      result: string;
      at: number;
      tag: string;
      title?: Title;
      after?: { src: string; at: number; cx: number; cy: number; zoom: number };
    }
  | { kind: "montage"; dur: number; items: { src: string; label: string }[]; tag: string; title?: Title; dark?: boolean }
  | { kind: "logo"; dur: number; tagline: string; at: number };

export interface Film {
  id: string;
  dur: number;
  scenes: (Scene & { from: number })[];
  cues: Cue[];
  music: { file: string; offset: number; gain: number; fadeIn: number; fadeOutAt: number; fadeOut: number };
}

// ---- sound palette (files under public/audio) ----
const S = {
  air: "sfx/mixkit-1489-air-woosh.wav",
  whoosh: "sfx/mixkit-1492-cinematic-whoosh-fast.wav",
  sweepSmall: "sfx/mixkit-166-small-sweep.wav",
  swish: "sfx/remotion-whoosh.wav",
  whip: "sfx/remotion-whip.wav",
  revCymbal: "sfx/earshot-reverse-cymbal.wav",
  riser: "sfx/earshot-riser.wav",
  down: "sfx/earshot-downlifter.wav",
  sub: "sfx/earshot-subhit.wav",
  logoImpact: "sfx/mixkit-2900-logo-intro-impact.wav",
  signature: "sfx/morph-signature.wav",
  sweep: "sfx/mixkit-3114-sci-fi-transition-sweep.wav",
  resolve: "sfx/mixkit-3108-crystal-chime.wav",
  tick: "sfx/mixkit-2568-interface-click-tone.wav",
  pop: "sfx/mixkit-2356-dry-pop.wav",
  popLong: "sfx/mixkit-2358-long-pop.wav",
  click: "sfx/remotion-mouse-click.wav",
  pick: "sfx/mixkit-2577-interface-device-click.wav",
  converge: "sfx/mixkit-2589-light-energy-flowing.wav",
  theme: "sfx/mixkit-3120-technology-transition-slide.wav",
  toggle: "sfx/remotion-switch.wav",
  amb: "sfx/earshot-ambience.wav",
  chime: "sfx/mixkit-1107-page-forward-chime.wav",
  marimba: "sfx/earshot-marimba.wav",
};

// ---- footage ----
const F = {
  photoOrig: "footage/cap/photosynthesis-original.jpg",
  photoTall: "footage/cap/photosynthesis-original-full.jpg",
  photo1: "footage/live/photo-morph-1.jpg",
  photo3: "footage/live/photo-morph-3.jpg",
  photo4: "footage/live/photo-morph-4.jpg",
  photoInteract: "footage/live/photo-interaction.jpg",
  photoMedia: "footage/live/photo-media.jpg",
  photoHydrogen: "footage/live/photo-hydrogen.jpg",
  kyotoOrig: "footage/cap/kyoto-original.jpg",
  kyotoTall: "footage/cap/kyoto-original-full.jpg",
  kyotoExplore: "footage/live/kyoto-explore.jpg",
  kyotoExploreInteract: "footage/live/kyoto-explore-interaction.jpg",
  kyotoPlan: "footage/live/kyoto-plan.jpg",
  kyotoObjective: "footage/cap/kyoto-plan-objective.jpg",
  plan: (n: string) => `footage/cap/kyoto-plan-${n}.jpg`,
  electronOrig: "footage/cap/electron-original.jpg",
  electronTall: "footage/cap/electron-original-full.jpg",
  tauriOrig: "footage/cap/tauri-original.jpg",
  tauriTall: "footage/cap/tauri-original-full.jpg",
  composer: (n: string) => `footage/cap/workspace-composer-${n}.jpg`,
  wsCompare: "footage/live/ws-compare.jpg",
  wsEvidence: "footage/live/ws-evidence.jpg",
  wsJupiter: "footage/live/ws-jupiter-saturn.jpg",
  ikeaOrig: "footage/live/ikea-original.jpg",
  ikeaMorph: "footage/live/ikea-morph.jpg",
  ikeaInteract: "footage/live/ikea-interaction.jpg",
  mdn: "footage/live/mdn-morph.jpg",
  arxiv: "footage/live/arxiv-morph.jpg",
  github: "footage/live/github-morph.jpg",
  shell: (n: string) => `footage/shell/${n}.jpg`,
};

const TAG = {
  live: (what: string) => `Live result · ${what} · recorded Dec 2026 · generation time omitted`,
  replay: "Real app · Planner on a replayed plan (test harness) · not a model result",
  capture: "Real app · live page capture",
};

// ---- per-scene sound choreography (local times) ----
function sceneCues(s: Scene): Cue[] {
  const c: Cue[] = [];
  const reveal = (at: number) => {
    c.push({ t: at - 1.05, file: S.signature, cat: "signature", gain: -4 });
    c.push({ t: at - 0.15, file: S.sweep, cat: "transitions", gain: -12 });
    c.push({ t: at + 0.42, file: S.resolve, cat: "impacts", gain: -16 });
    for (let i = 0; i < 4; i++)
      c.push({ t: at + 0.55 + i * 0.11, file: S.tick, cat: "ui", gain: -20 - i, rate: 1 + i * 0.06 });
  };
  switch (s.kind) {
    case "intro":
      c.push({ t: 0.15, file: S.air, cat: "transitions", gain: -6 });
      s.pages.forEach((_, i) => c.push({ t: 0.35 + i * 0.22, file: S.sweepSmall, cat: "transitions", gain: -18 - i, pan: i % 2 ? 0.4 : -0.4 }));
      c.push({ t: s.logoAt - 1.95, file: S.revCymbal, cat: "impacts", gain: -10, start: 3.0, dur: 2.0 });
      c.push({ t: s.logoAt, file: S.sub, cat: "impacts", gain: -6 });
      c.push({ t: s.logoAt, file: S.marimba, cat: "signature", gain: -16 });
      break;
    case "transform":
      c.push({ t: 0.05, file: S.air, cat: "transitions", gain: -10 });
      if (s.objective) {
        const n = Math.min(14, Math.ceil(s.objective.text.length / 6));
        for (let i = 0; i < n; i++) c.push({ t: s.objective.at + 0.12 + i * 0.075, file: S.tick, cat: "ui", gain: -26, rate: 1.3 });
      }
      reveal(s.at);
      break;
    case "split":
      c.push({ t: 0.0, file: S.whoosh, cat: "transitions", gain: -12 });
      s.right.times.slice(1).forEach((t) => c.push({ t: t - 0.05, file: S.swish, cat: "transitions", gain: -22 }));
      break;
    case "focus":
      c.push({ t: 0.0, file: S.swish, cat: "transitions", gain: -16 });
      s.shots.slice(1).forEach((sh) => c.push({ t: sh.at, file: S.pop, cat: "ui", gain: -14 }));
      break;
    case "interact":
      c.push({ t: 0.0, file: S.swish, cat: "transitions", gain: -16 });
      s.clicks.forEach((k) => {
        c.push({ t: k.at, file: S.pick, cat: "ui", gain: -12 });
        c.push({ t: k.at + 0.17, file: S.popLong, cat: "ui", gain: -14 });
      });
      break;
    case "triptych":
      c.push({ t: 0.0, file: S.whoosh, cat: "transitions", gain: -10 });
      s.items.forEach((_, i) => c.push({ t: 0.25 + i * 0.18, file: S.tick, cat: "ui", gain: -16, rate: 1 + i * 0.1 }));
      break;
    case "dual":
      c.push({ t: 0.05, file: S.air, cat: "transitions", gain: -8, pan: -0.3 });
      c.push({ t: 0.35, file: S.air, cat: "transitions", gain: -10, pan: 0.3 });
      break;
    case "converge":
      c.push({ t: s.at - 1.6, file: S.converge, cat: "signature", gain: -10, start: 0.4, dur: 2.2, fadeOut: 0.6 });
      reveal(s.at);
      if (s.after) c.push({ t: s.after.at, file: S.popLong, cat: "ui", gain: -14 });
      break;
    case "montage": {
      const per = s.dur / s.items.length;
      s.items.forEach((_, i) => c.push({ t: i * per, file: i % 2 ? S.toggle : S.theme, cat: "transitions", gain: i % 2 ? -16 : -18 }));
      break;
    }
    case "logo":
      c.push({ t: s.at - 1.9, file: S.revCymbal, cat: "impacts", gain: -8, start: 3.0, dur: 1.9 });
      c.push({ t: s.at, file: S.logoImpact, cat: "impacts", gain: -9, dur: 4.5, fadeOut: 1.5 });
      c.push({ t: s.at, file: S.signature, cat: "signature", gain: -6, start: 1.05 });
      c.push({ t: s.at + 1.3, file: S.chime, cat: "signature", gain: -14 });
      break;
  }
  return c;
}

function build(id: string, scenes: Scene[], vo: [string, number][], music: Film["music"]): Film {
  let from = 0;
  const placed = scenes.map((s) => {
    const p = { ...s, from };
    from += s.dur;
    return p;
  });
  const cues: Cue[] = [];
  for (const s of placed) for (const c of sceneCues(s)) cues.push({ ...c, t: +(c.t + s.from).toFixed(3) });
  for (const [line, t] of vo) cues.push({ t, file: `vo/${line}.wav`, cat: "vo", gain: 0 });
  cues.push({ t: 0, file: S.amb, cat: "ambience", gain: -14, fadeIn: 1.5, fadeOut: 3 });
  return { id, dur: from, scenes: placed, cues: cues.filter((c) => c.t >= 0).sort((a, b) => a.t - b.t), music };
}

// ---- shared scene recipes ----
const photoSplit = (dur: number, k: number): Scene => ({
  kind: "split",
  dur,
  left: { src: F.photoTall, label: "Original · en.wikipedia.org/wiki/Photosynthesis", keys: [[0, 0], [0.6, 0], [k * 0.36, 3250], [k * 0.66, 7050], [dur, 7350]] },
  right: { srcs: [F.photo1, F.photo3, F.photo4], times: [0, k * 0.36, k * 0.66], label: "Morph" },
  tag: TAG.live("Wikipedia"),
});
const planClicks = (t0: number, gap: number): { states: { src: string; at: number }[]; clicks: Click[] } => {
  const names = ["p1-kiyomizu-day1", "p2-teramachi-day2", "p3-kinkaku-day1", "p4-kinkaku-up"];
  const pts: [number, number][] = [[445, 537], [1173, 632], [445, 634], [761, 547]];
  const states = [{ src: F.plan("p0"), at: 0 }];
  const clicks: Click[] = [];
  names.forEach((n, i) => {
    const at = t0 + i * gap;
    if (i > 0) states.push({ src: F.plan(`${n}-before`), at: at - 0.6 });
    clicks.push({ at, x: pts[i]![0], y: pts[i]![1] });
    states.push({ src: F.plan(n), at: at + 0.2 });
  });
  return { states, clicks };
};

// ================= 60-second submission =================
const p60 = planClicks(1.4, 1.45);
export const submission = build(
  "Submission60",
  [
    {
      kind: "intro",
      dur: 6,
      pages: [F.kyotoOrig, F.photoOrig, F.electronOrig, F.ikeaOrig, F.tauriOrig],
      lines: [
        { text: "The web was built around pages.", at: 0.45, out: 2.55 },
        { text: "Morph rebuilds it around what you want to do.", at: 2.7, out: 5.75 },
      ],
      logoAt: 2.65,
    },
    {
      kind: "transform",
      dur: 3.2,
      original: F.photoOrig,
      originalLabel: "en.wikipedia.org/wiki/Photosynthesis",
      morph: F.photo1,
      at: 1.6,
      tag: TAG.live("Wikipedia"),
      title: { eyebrow: "01 · Learn", text: "Pages become lessons.", at: 0.1, out: 1.5 },
    },
    photoSplit(5.0, 5.0),
    {
      kind: "focus",
      dur: 2.8,
      shots: [
        { src: F.photoInteract, at: 0, cx: 0.42, cy: 0.55, zoom: 1.25 },
        { src: F.photoMedia, at: 1.3, cx: 0.5, cy: 0.5, zoom: 1.12 },
      ],
      tag: TAG.live("Wikipedia"),
    },
    {
      kind: "transform",
      dur: 3.6,
      original: F.kyotoOrig,
      originalLabel: "en.wikivoyage.org/wiki/Kyoto",
      morph: F.kyotoExplore,
      at: 1.5,
      objective: { text: "Understand Kyoto's districts and sights", at: 0.35 },
      tag: TAG.live("Wikivoyage"),
      title: { eyebrow: "02 · Same page", text: "Different goal.", at: 0.1, out: 1.4 },
    },
    {
      kind: "transform",
      dur: 3.6,
      original: F.kyotoExplore,
      originalLabel: "en.wikivoyage.org/wiki/Kyoto",
      morph: F.kyotoPlan,
      at: 1.45,
      objective: { text: "Plan a two-day visit", at: 0.2 },
      tag: TAG.live("Wikivoyage"),
    },
    {
      kind: "triptych",
      dur: 3.0,
      items: [
        { src: F.kyotoOrig, label: "Original" },
        { src: F.kyotoExplore, label: "Explore" },
        { src: F.kyotoPlan, label: "Plan" },
      ],
      tag: TAG.live("Wikivoyage"),
    },
    {
      kind: "interact",
      dur: 7.8,
      ...p60,
      cx: 0.56,
      cy: 0.66,
      zoom: 1.16,
      tag: TAG.replay,
      caption: { text: "You arrange it. Nothing is scheduled for you.", at: 0.6, out: 7.3 },
    },
    {
      kind: "dual",
      dur: 3.0,
      items: [
        { src: F.electronTall, label: "Tab 1 · Electron · Process Model", scroll: 1400 },
        { src: F.tauriTall, label: "Tab 2 · Tauri · Process Model", scroll: 1400 },
      ],
      tag: TAG.capture,
      title: { eyebrow: "03 · Workspace", text: "Many pages. One answer.", at: 0.15, out: 2.6 },
    },
    {
      kind: "interact",
      dur: 3.2,
      states: [
        { src: F.composer("0"), at: 0 },
        { src: F.composer("1"), at: 0.75 },
        { src: F.composer("2"), at: 1.45 },
        { src: F.composer("ready"), at: 2.0 },
      ],
      clicks: [
        { at: 0.6, x: 545, y: 227 },
        { at: 1.3, x: 545, y: 320 },
      ],
      cx: 0.4,
      cy: 0.27,
      zoom: 2.1,
      tag: TAG.capture,
      caption: { text: "Select the sources. Morph reads only those tabs.", at: 0.2, out: 3.0 },
    },
    {
      kind: "converge",
      dur: 5.8,
      sources: [F.electronOrig, F.tauriOrig],
      result: F.wsCompare,
      at: 1.25,
      tag: TAG.live("Electron + Tauri workspace"),
      after: { src: F.wsEvidence, at: 3.3, cx: 0.64, cy: 0.5, zoom: 1.2 },
    },
    {
      kind: "transform",
      dur: 3.4,
      original: F.ikeaOrig,
      originalLabel: "ikea.com/us/en/cat/sofas",
      morph: F.ikeaMorph,
      at: 1.0,
      tag: TAG.live("IKEA"),
      title: { eyebrow: "04 · Shop", text: "Real products. Real prices.", at: 0.15, out: 3.2 },
      focus: [0.5, 0.62, 1.12],
    },
    {
      kind: "montage",
      dur: 4.6,
      items: [
        { src: F.shell("08-theme-ocean-gradient-light"), label: "Themes & gradients" },
        { src: F.shell("10-command-palette"), label: "Command palette" },
        { src: F.shell("03-tabs-pinned-favorites"), label: "Spaces & pinned tabs" },
        { src: F.shell("07-theme-sage-dark"), label: "Light & dark" },
        { src: F.mdn, label: "Docs" },
        { src: F.arxiv, label: "Research" },
      ],
      tag: "Real app · MORPH desktop browser",
      title: { eyebrow: "05 · The browser", text: "Built for what you do.", at: 0.1, out: 4.4 },
    },
    { kind: "logo", dur: 5.0, tagline: "The interface is the answer.", at: 0.55 },
  ],
  [
    ["s1", 0.5],
    ["s2", 6.35],
    ["s3", 17.3],
    ["s4", 35.4],
    ["s5", 47.35],
    ["s6", 56.2],
  ],
  { file: "music/mixkit-726.mp3", offset: 7.0, gain: -6, fadeIn: 0.8, fadeOutAt: 54.6, fadeOut: 2.2 },
);

// ================= 120-second cinematic master =================
const p120 = planClicks(2.0, 2.1);
export const master = build(
  "Master120",
  [
    {
      kind: "intro",
      dur: 12.5,
      pages: [F.kyotoOrig, F.photoOrig, F.electronOrig, F.ikeaOrig, F.tauriOrig, F.kyotoOrig, F.photoOrig],
      lines: [
        { text: "Page after page.", at: 0.6, out: 2.6 },
        { text: "Scroll. Search. Compare. Keep track.", at: 3.4, out: 7.3 },
        { text: "The web was built around pages.", at: 7.8, out: 9.9 },
        { text: "Morph rebuilds it around what you want to do.", at: 10.0, out: 12.3 },
      ],
      logoAt: 9.95,
    },
    {
      kind: "transform",
      dur: 4.0,
      original: F.photoOrig,
      originalLabel: "en.wikipedia.org/wiki/Photosynthesis",
      morph: F.photo1,
      at: 2.2,
      objective: { text: "Learn how photosynthesis works", at: 0.6 },
      tag: TAG.live("Wikipedia"),
      title: { eyebrow: "01 · Learn", text: "Pages become lessons.", at: 0.1, out: 2.0 },
    },
    photoSplit(7.5, 7.5),
    {
      kind: "focus",
      dur: 5.0,
      shots: [
        { src: F.photoInteract, at: 0, cx: 0.4, cy: 0.58, zoom: 1.3 },
        { src: F.photoMedia, at: 2.4, cx: 0.5, cy: 0.5, zoom: 1.15 },
      ],
      tag: TAG.live("Wikipedia"),
    },
    {
      kind: "split",
      dur: 4.5,
      left: { src: F.kyotoTall, label: "Original · en.wikivoyage.org/wiki/Kyoto", keys: [[0, 0], [0.5, 0], [4.5, 2600]] },
      right: { srcs: [F.kyotoOrig], times: [0], label: "Original in MORPH" },
      tag: TAG.capture,
      title: { eyebrow: "02 · Same page", text: "Different goals.", at: 0.2, out: 3.6 },
    },
    {
      kind: "transform",
      dur: 4.5,
      original: F.kyotoOrig,
      originalLabel: "en.wikivoyage.org/wiki/Kyoto",
      morph: F.kyotoExplore,
      at: 2.0,
      objective: { text: "Understand Kyoto's districts, attractions and sites", at: 0.4 },
      tag: TAG.live("Wikivoyage"),
      focus: [0.55, 0.45, 1.08],
    },
    {
      kind: "focus",
      dur: 2.5,
      shots: [{ src: F.kyotoExploreInteract, at: 0, cx: 0.62, cy: 0.55, zoom: 1.22 }],
      tag: TAG.live("Wikivoyage"),
    },
    {
      kind: "transform",
      dur: 4.5,
      original: F.kyotoExplore,
      originalLabel: "en.wikivoyage.org/wiki/Kyoto",
      morph: F.kyotoPlan,
      at: 2.2,
      objective: { text: "Help me organize a two-day visit", at: 0.4 },
      tag: TAG.live("Wikivoyage"),
    },
    {
      kind: "triptych",
      dur: 3.5,
      items: [
        { src: F.kyotoOrig, label: "Original" },
        { src: F.kyotoExplore, label: "Explore" },
        { src: F.kyotoPlan, label: "Plan" },
      ],
      tag: TAG.live("Wikivoyage"),
    },
    {
      kind: "interact",
      dur: 11.0,
      ...p120,
      cx: 0.56,
      cy: 0.66,
      zoom: 1.16,
      tag: TAG.replay,
      caption: { text: "You arrange it. Nothing is scheduled for you.", at: 0.8, out: 10.5 },
    },
    {
      kind: "dual",
      dur: 4.5,
      items: [
        { src: F.electronTall, label: "Tab 1 · Electron · Process Model", scroll: 2600 },
        { src: F.tauriTall, label: "Tab 2 · Tauri · Process Model", scroll: 2600 },
      ],
      tag: TAG.capture,
      title: { eyebrow: "03 · Workspace", text: "Many pages. One answer.", at: 0.2, out: 4.2 },
    },
    {
      kind: "interact",
      dur: 4.5,
      states: [
        { src: F.composer("0"), at: 0 },
        { src: F.composer("1"), at: 1.25 },
        { src: F.composer("2"), at: 2.25 },
        { src: F.composer("ready"), at: 3.1 },
      ],
      clicks: [
        { at: 1.1, x: 545, y: 227 },
        { at: 2.1, x: 545, y: 320 },
      ],
      cx: 0.4,
      cy: 0.27,
      zoom: 2.1,
      tag: TAG.capture,
      caption: { text: "Explicit source selection: Morph reads only the tabs you choose.", at: 0.3, out: 4.3 },
    },
    {
      kind: "converge",
      dur: 6.0,
      sources: [F.electronOrig, F.tauriOrig],
      result: F.wsCompare,
      at: 1.6,
      tag: TAG.live("Electron + Tauri workspace"),
      after: { src: F.wsEvidence, at: 3.8, cx: 0.66, cy: 0.5, zoom: 1.22 },
    },
    {
      kind: "focus",
      dur: 5.0,
      shots: [{ src: F.wsJupiter, at: 0, cx: 0.6, cy: 0.42, zoom: 1.12 }],
      tag: TAG.live("Jupiter + Saturn workspace"),
      title: { eyebrow: "Also live", text: "Jupiter and Saturn, compared.", at: 0.3, out: 4.6 },
    },
    {
      kind: "transform",
      dur: 6.5,
      original: F.ikeaOrig,
      originalLabel: "ikea.com/us/en/cat/sofas",
      morph: F.ikeaMorph,
      at: 1.8,
      tag: TAG.live("IKEA"),
      title: { eyebrow: "04 · Shop", text: "Real products. Real prices.", at: 0.2, out: 1.7 },
      focus: [0.5, 0.66, 1.18],
    },
    {
      kind: "focus",
      dur: 7.0,
      shots: [
        { src: F.ikeaInteract, at: 0, cx: 0.48, cy: 0.35, zoom: 1.3 },
        { src: F.ikeaInteract, at: 3.5, cx: 0.48, cy: 0.72, zoom: 1.3 },
      ],
      tag: TAG.live("IKEA"),
    },
    {
      kind: "montage",
      dur: 14.0,
      items: [
        { src: F.shell("03-tabs-pinned-favorites"), label: "Spaces & pinned tabs" },
        { src: F.shell("05-appearance-popover"), label: "Appearance" },
        { src: F.shell("06-theme-lavender-light"), label: "Lavender" },
        { src: F.shell("08-theme-ocean-gradient-light"), label: "Ocean gradient" },
        { src: F.shell("07-theme-sage-dark"), label: "Sage · dark" },
        { src: F.shell("09-theme-sand-dark"), label: "Sand · dark" },
        { src: F.shell("10-command-palette"), label: "Command palette" },
        { src: F.kyotoOrig, label: "Original" },
        { src: F.kyotoExplore, label: "Morph" },
        { src: F.shell("13-sidebar-collapsed"), label: "Focus mode" },
      ],
      tag: "Real app · MORPH desktop browser",
      title: { eyebrow: "05 · The browser", text: "A complete browser.", at: 0.2, out: 13.6 },
    },
    {
      kind: "montage",
      dur: 6.0,
      items: [
        { src: F.mdn, label: "MDN · learn an API" },
        { src: F.arxiv, label: "arXiv · brief a paper" },
        { src: F.github, label: "GitHub · triage issues" },
        { src: F.photoHydrogen, label: "Wikipedia · a second engine" },
      ],
      tag: "Live results · recorded Dec 2026",
      dark: true,
    },
    { kind: "logo", dur: 7.0, tagline: "The interface is the answer.", at: 0.8 },
  ],
  [
    ["l1", 0.5],
    ["l2", 7.75],
    ["l3", 13.0],
    ["l4", 29.4],
    ["l5", 37.6],
    ["l6", 59.7],
    ["l7", 81.0],
    ["l8", 95.0],
    ["l9", 115.0],
  ],
  { file: "music/mixkit-770.mp3", offset: 0, gain: -7, fadeIn: 1.5, fadeOutAt: 111.5, fadeOut: 3.5 },
);

export const films = { submission, master };
