# MORPH launch films

```
npm ci                                   # isolated from the pnpm workspace
./scripts/fetch-audio.sh                 # licensed recordings (needs earshot for 5 effects)
node scripts/export-cues.ts              # timeline -> out/cues/*.json
.cache/tts/bin/python -I scripts/tts.py "$PWD"                  # narration (Kokoro, Apache-2.0)
.cache/tts/bin/python -I scripts/mix.py "$PWD" Submission60 Master120   # stems + master
npx remotion studio src/index.ts         # edit
./scripts/render-final.sh                # final MP4s + verification
```

Footage is re-captured with `MORPH_PUBLIC_COMPAT=1 pnpm exec playwright test -c video/capture/playwright.config.ts`
from the repository root (requires `pnpm build`). See `deliverables/MANIFEST.md` for provenance and licences.
