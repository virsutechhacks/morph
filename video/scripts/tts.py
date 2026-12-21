"""Narration with Kokoro-82M (Apache-2.0) via kokoro-onnx. Writes public/audio/vo/<id>.wav and durations.json."""
import json, sys
from pathlib import Path
import soundfile as sf
from kokoro_onnx import Kokoro

root = Path(sys.argv[1])
cfg = json.loads((root / "scripts/narration.json").read_text())
k = Kokoro(str(root / ".cache/kokoro/kokoro-v1.0.onnx"), str(root / ".cache/kokoro/voices-v1.0.bin"))
out = root / "public/audio/vo"; out.mkdir(parents=True, exist_ok=True)
only = set(sys.argv[2:])
durs = json.loads((out / "durations.json").read_text()) if (out / "durations.json").exists() else {}
for key, text in cfg["lines"].items():
    if only and key not in only: continue
    audio, sr = k.create(text, voice=cfg["voice"], speed=cfg["speed"], lang="en-us")
    sf.write(out / f"{key}.wav", audio, sr)
    durs[key] = round(len(audio) / sr, 3)
    print(key, durs[key])
(out / "durations.json").write_text(json.dumps(durs, indent=2))
