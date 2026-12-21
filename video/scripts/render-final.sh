#!/usr/bin/env bash
# Final 1920x1080 30 fps renders with the mastered soundtrack embedded, then verification.
# Runs on any Linux/macOS host with Node 22+ and ffmpeg (e.g. a SageMaker instance).
# Prerequisite: public/audio/mix/{Submission60,Master120}.wav exist (scripts/mix.py output).
set -euo pipefail
CONC=${CONC:-$(( $(nproc 2>/dev/null || sysctl -n hw.ncpu) - 1 ))}
mkdir -p deliverables
npx remotion render src/index.ts Submission60 deliverables/MORPH_Submission_60s.mp4 --concurrency="$CONC" --crf=16 --audio-codec=aac --audio-bitrate=320k
npx remotion render src/index.ts Master120 deliverables/MORPH_Cinematic_Master_120s.mp4 --concurrency="$CONC" --crf=16 --audio-codec=aac --audio-bitrate=320k
for f in deliverables/MORPH_*.mp4; do
  echo "== $f"
  ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration -of compact "$f"
  ffmpeg -nostats -i "$f" -af loudnorm=print_format=summary -f null - 2>&1 | grep -E "Input Integrated|Input True Peak"
  ffmpeg -v error -i "$f" -f null - && echo "decode: ok"
  ffmpeg -nostats -i "$f" -vf blackdetect=d=0.5:pix_th=0.05 -an -f null - 2>&1 | grep -c black_start | sed 's/^/black segments >0.5s: /'
done
