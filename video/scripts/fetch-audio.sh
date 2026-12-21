#!/usr/bin/env bash
# Re-fetches the licensed recordings the films use (see deliverables/MANIFEST.md) and remakes the
# earshot effects. Run from video/.
set -euo pipefail
mkdir -p public/audio/music public/audio/sfx
for id in 726 770; do curl -sfL -o public/audio/music/mixkit-$id.mp3 https://assets.mixkit.co/music/$id/$id.mp3; done
for pair in 1489:air-woosh 1492:cinematic-whoosh-fast 166:small-sweep 2900:logo-intro-impact 2350:magic-sparkle-whoosh \
  2589:light-energy-flowing 3120:technology-transition-slide 2574:software-interface-start 2568:interface-click-tone \
  2577:interface-device-click 2358:long-pop 2356:dry-pop 1107:page-forward-chime 3108:crystal-chime 3114:sci-fi-transition-sweep; do
  id=${pair%%:*}; curl -sfL -o "public/audio/sfx/mixkit-$id-${pair#*:}.wav" "https://assets.mixkit.co/active_storage/sfx/$id/$id.wav"; sleep 0.3
done
for n in whoosh whip mouse-click switch; do curl -sfL -o public/audio/sfx/remotion-$n.wav https://remotion.media/$n.wav; done
earshot make "a cinematic riser, 2 seconds, building into a hit" -o public/audio/sfx/earshot-riser.wav
earshot make "a soft sub bass hit, deep and short" -o public/audio/sfx/earshot-subhit.wav
earshot make "a soft airy atmospheric ambience bed, 30 seconds" -o public/audio/sfx/earshot-ambience.wav
earshot make "a soft marimba note, single, warm" -o public/audio/sfx/earshot-marimba.wav
earshot make "a crash cymbal played backwards swelling up" -o public/audio/sfx/earshot-reverse-cymbal.wav
