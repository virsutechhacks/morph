# MORPH launch films · asset, licence and verification manifest

Source: `video/` (Remotion 4.0.550, isolated npm package; not part of the pnpm workspace).
One timeline (`src/films.ts`) drives the picture and every sound cue for both films.

| Deliverable | Path | Spec |
| --- | --- | --- |
| Submission film | `deliverables/MORPH_Submission_60s.mp4` | 60.00 s · 1920×1080 · 30 fps · H.264 + AAC |
| Extended film | `deliverables/MORPH_Cinematic_Master_120s.mp4` | 120.00 s · 1920×1080 · 30 fps · H.264 + AAC |
| Thumbnail | `deliverables/MORPH_Thumbnail.png` | 1920×1080 |
| Stills | `deliverables/screenshots/` | frames of the 60 s film |
| Stems | `out/audio/<film>/stems/` | music, vo, transitions, ui, impacts, ambience, signature |

## Footage provenance (nothing fabricated)

| Label in film | Meaning | Files |
| --- | --- | --- |
| **Live result** | A real model run recorded in the repo (P14D/P14F/P14G/P14H/P14 live). Generation time is cut, and the film says so. | `public/footage/live/*`, copied from `docs/design/showcase` and `docs/design/screenshots/{p14d-live,p14-live}` |
| **Real app · live page capture** | The built app on the real public page, captured on 21 Dec 2026 by `capture/capture.spec.ts` (no Gateway request). | `public/footage/cap/*` |
| **Real app · Planner on a replayed plan** | The real app's Planner, rendered from the existing P14G replay script `tests/fixtures/replay/kyoto-plan.json`, a hand-written composition over the page's passages. **Not a model result.** The live Planner result is shown before it. | `public/footage/cap/kyoto-plan-p*.jpg` |
| Shell montage | P14E shell screenshots of the real app. | `public/footage/shell/*` |

- **Workspace.** The Electron + Tauri comparison and its evidence panel are the P14 live result. The composer selection was captured on 21 Dec 2026 and was **never submitted**. The Jupiter + Saturn workspace is the P14H live result.
- **Planner.** The product places items with Day buttons and reorders them with arrows. It has no drag-and-drop, so the film shows these real controls instead of a drag gesture.
- **Gateway.** No Gateway request was made. The ledger is unchanged (93 of 94), and the protected reserve is untouched.

## Audio licences

| Asset | Source | Licence |
| --- | --- | --- |
| Music, 60 s film: "Opalescent" (Mixkit #726) | assets.mixkit.co/music/726 | Mixkit Stock Music Free License |
| Music, 120 s film: "The Journey" (Mixkit #770) | assets.mixkit.co/music/770 | Mixkit Stock Music Free License |
| Mixkit SFX #1489, 1492, 166, 2900, 2350, 2589, 3120, 2574, 2568, 2577, 2358, 2356, 1107, 3108, 3114 | mixkit.co/free-sound-effects | Mixkit Sound Effects Free License |
| Remotion SFX: whoosh, whip, mouse-click, switch | remotion.media via `@remotion/sfx` | Remotion SFX library, free to use in Remotion videos |
| Riser, sub hit, ambience bed, marimba note, reverse cymbal | `earshot make` (local, generated) | Original output, no third-party rights |
| MORPH signature | `scripts/mix.py`: riser + sparkle whoosh + sub + crystal chime + interface tone | Derived from the assets above |
| Narration | Kokoro-82M, voice `af_heart`, via `kokoro-onnx` | Apache-2.0 model weights; a synthetic voice, not a real person's |

Licensed recordings, and the MORPH signature mixed from them, are not committed. `scripts/fetch-audio.sh` fetches the recordings again, and `scripts/mix.py` rebuilds the signature.

## Mix and verification

- Mastered by two-pass `loudnorm` to **-14 LUFS**, with a true peak of **≈ -1.45 dBTP**. Music is ducked 10 dB under narration and the ambience 4 dB.
- Every effect is placed on a frame computed by the scene that causes it: reveal seams, clicks, pops on state changes, convergence and the logo.
- Verification, run by `scripts/render-final.sh`: ffprobe stream check, a full decode, loudness, and black-segment detection.
