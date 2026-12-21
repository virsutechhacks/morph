#!/usr/bin/env bash
# Entry point of the SageMaker Processing job that renders the final films.
# Input:  /opt/ml/processing/input/pkg/{video.tgz,sagemaker-run.sh}   Output: /opt/ml/processing/output
set -euxo pipefail
IN=/opt/ml/processing/input/pkg; OUT=/opt/ml/processing/output; mkdir -p "$OUT" /work
export DEBIAN_FRONTEND=noninteractive
(apt-get update -qq && apt-get install -y -qq libnss3 libdbus-1-3 libatk1.0-0 libgbm1 libasound2 libxrandr2 \
  libxkbcommon0 libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 \
  fonts-liberation xz-utils curl >/dev/null) || (yum install -y -q nss atk at-spi2-atk cups-libs libdrm libXcomposite \
  libXdamage libXrandr mesa-libgbm pango alsa-lib libxkbcommon xz >/dev/null)
cd /work
curl -sfL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | tar -xJ
export PATH=/work/node-v22.12.0-linux-x64/bin:$PATH
tar -xzf "$IN/video.tgz" -C /work && cd /work/video
npm ci --no-audit --no-fund
npx remotion browser ensure
CONC=$(( $(nproc) - 1 ))
mkdir -p deliverables
for id in Submission60:MORPH_Submission_60s Master120:MORPH_Cinematic_Master_120s; do
  npx remotion render src/index.ts "${id%%:*}" "deliverables/${id#*:}.mp4" --concurrency="$CONC" --crf=16 \
    --audio-codec=aac --audio-bitrate=320k --log=info 2>&1 | grep -vE "Rendered [0-9]+/" | tail -20
  cp "deliverables/${id#*:}.mp4" "$OUT/"
done
ls -la "$OUT"
