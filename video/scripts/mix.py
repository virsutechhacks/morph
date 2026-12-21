"""Deterministic soundtrack mixer for the MORPH films.

Reads out/cues/<id>.json (exported from src/films.ts), places every licensed recording on its cue,
writes one stem per category (music, vo, transitions, ui, impacts, ambience, signature), ducks the
music and ambience under narration, and masters to -14 LUFS / -1.5 dBTP with ffmpeg loudnorm.
Code only selects, trims, places, levels, pans, resamples and masters; it never synthesizes sound.

usage: python -I scripts/mix.py <video dir> Submission60 [Master120 ...]
"""
import json, subprocess, sys, hashlib
from pathlib import Path
import numpy as np
import soundfile as sf

SR = 48000
root = Path(sys.argv[1])
pub = root / "public/audio"
cache = root / ".cache/decoded"; cache.mkdir(parents=True, exist_ok=True)


def run(cmd):
    subprocess.run(cmd, check=True, capture_output=True)


def load(rel, rate=1.0, start=0.0, dur=None):
    """Decode a file (any format) to 48 kHz stereo float, optionally resampled for pitch."""
    key = hashlib.md5(f"{rel}|{rate}|{start}|{dur}".encode()).hexdigest()[:12]
    out = cache / f"{key}.wav"
    if not out.exists():
        af = f"asetrate={int(SR * rate)},aresample={SR}" if rate != 1.0 else f"aresample={SR}"
        cmd = ["ffmpeg", "-y", "-v", "error"]
        if start: cmd += ["-ss", str(start)]
        cmd += ["-i", str(pub / rel)]
        if dur: cmd += ["-t", str(dur)]
        cmd += ["-af", af, "-ac", "2", "-ar", str(SR), "-c:a", "pcm_f32le", str(out)]
        run(cmd)
    a, sr = sf.read(out, dtype="float32", always_2d=True)
    return a


def db(x):
    return 10 ** (x / 20)


def fade(a, fi, fo):
    n = len(a)
    if fi:
        k = min(n, int(fi * SR)); a[:k] *= np.linspace(0, 1, k)[:, None]
    if fo:
        k = min(n, int(fo * SR)); a[n - k:] *= np.linspace(1, 0, k)[:, None]
    return a


def place(bus, a, t, gain=0.0, pan=0.0):
    i = int(round(t * SR))
    if i >= len(bus): return
    a = a[: len(bus) - i] * db(gain)
    if pan:
        a = a.copy(); a[:, 0] *= np.sqrt((1 - pan) / 2) * np.sqrt(2); a[:, 1] *= np.sqrt((1 + pan) / 2) * np.sqrt(2)
    bus[i : i + len(a)] += a


def build_signature():
    """MORPH's signature: an air riser resolving on a sub, a crystal chime and an interface tone at 1.05 s."""
    n = int(3.6 * SR); s = np.zeros((n, 2), np.float32)
    place(s, fade(load("sfx/earshot-riser.wav", start=0.38), 0.25, 0.05), 0.0, -6)
    place(s, fade(load("sfx/mixkit-2350-magic-sparkle-whoosh.wav", dur=1.6), 0.4, 0.5), 0.15, -16)
    place(s, load("sfx/earshot-subhit.wav"), 1.05, -5)
    place(s, load("sfx/mixkit-3108-crystal-chime.wav"), 1.05, -9)
    place(s, fade(load("sfx/mixkit-2574-software-interface-start.wav"), 0, 0.6), 1.0, -14)
    peak = np.abs(s).max(); s *= db(-3) / peak
    sf.write(pub / "sfx/morph-signature.wav", s, SR, subtype="PCM_24")


def envelope(x, win=0.05):
    m = np.abs(x).max(axis=1)
    hop = int(win * SR); n = len(m) // hop + 1
    e = np.array([m[i * hop:(i + 1) * hop].max() if i * hop < len(m) else 0 for i in range(n)])
    return e, hop


def duck_curve(vo, n, depth_db, attack=0.15, release=0.45):
    e, hop = envelope(vo)
    active = (e > db(-40)).astype(float)
    g = np.ones_like(active); cur = 1.0; target_low = db(depth_db)
    up = hop / (release * SR); down = hop / (attack * SR)
    # look-ahead so the dip starts before the first word
    look = int(0.2 * SR / hop)
    act = np.convolve(active, np.ones(look + 1), "full")[look:len(active) + look] > 0
    for i, a in enumerate(act):
        tgt = target_low if a else 1.0
        cur = max(tgt, cur - down * (1 - target_low)) if tgt < cur else min(tgt, cur + up * (1 - target_low))
        g[i] = cur
    curve = np.interp(np.arange(n), np.arange(len(g)) * hop, g).astype(np.float32)
    return curve[:, None]


def mix(film_id):
    spec = json.loads((root / f"out/cues/{film_id}.json").read_text())
    n = int(spec["dur"] * SR) + SR // 2
    cats = ["music", "vo", "transitions", "ui", "impacts", "ambience", "signature"]
    bus = {c: np.zeros((n, 2), np.float32) for c in cats}
    for c in spec["cues"]:
        if c["cat"] == "ambience":
            a = load(c["file"]); reps = int(np.ceil(n / len(a))) + 1
            xf = int(2 * SR); out = a.copy()
            for _ in range(reps):  # crossfaded loop
                ramp = np.linspace(0, 1, xf)[:, None]
                out = np.concatenate([out[:-xf], out[-xf:] * (1 - ramp) + a[:xf] * ramp, a[xf:]])
                if len(out) > n: break
            a = fade(out[:n - int(c["t"] * SR)].copy(), c.get("fadeIn", 0), c.get("fadeOut", 0))
        else:
            a = load(c["file"], c.get("rate", 1.0), c.get("start", 0.0), c.get("dur"))
            a = fade(a.copy(), c.get("fadeIn", 0), c.get("fadeOut", 0.02 if c.get("dur") else 0))
        place(bus[c["cat"]], a, c["t"], c.get("gain", 0.0), c.get("pan", 0.0))
    m = spec["music"]
    mu = load(m["file"], start=m["offset"], dur=spec["dur"] + 1)[:n]
    mu = fade(mu.copy(), m["fadeIn"], 0)
    fo0 = int(m["fadeOutAt"] * SR); fo1 = min(n, int((m["fadeOutAt"] + m["fadeOut"]) * SR))
    if fo0 < len(mu):
        mu[fo0:fo1] *= np.linspace(1, 0, fo1 - fo0)[:, None] ** 1.5; mu[fo1:] = 0
    place(bus["music"], mu, 0.0, m["gain"])
    # narration sits forward: duck the bed under every word
    bus["music"] *= duck_curve(bus["vo"], n, -10)
    bus["ambience"] *= duck_curve(bus["vo"], n, -4)
    outdir = root / f"out/audio/{film_id}/stems"; outdir.mkdir(parents=True, exist_ok=True)
    for c in cats:
        sf.write(outdir / f"{c}.wav", bus[c], SR, subtype="PCM_24")
    pre = sum(bus.values())
    pre *= 0.5 / max(1e-6, np.abs(pre).max())
    tmp = outdir.parent / "premaster.wav"; sf.write(tmp, pre, SR, subtype="FLOAT")
    # two-pass loudness normalisation to -14 LUFS, true peak -1.5 dBTP
    p = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(tmp), "-af", "loudnorm=I=-14:TP=-1.5:LRA=9:print_format=json", "-f", "null", "-"], capture_output=True, text=True)
    meas = json.loads(p.stderr[p.stderr.rindex("{"):p.stderr.rindex("}") + 1])
    final = pub / f"mix/{film_id}.wav"; final.parent.mkdir(parents=True, exist_ok=True)
    af = (f"loudnorm=I=-14:TP=-1.5:LRA=9:measured_I={meas['input_i']}:measured_TP={meas['input_tp']}:"
          f"measured_LRA={meas['input_lra']}:measured_thresh={meas['input_thresh']}:offset={meas['target_offset']}:linear=true")
    run(["ffmpeg", "-y", "-v", "error", "-i", str(tmp), "-af", af + f",atrim=0:{spec['dur']}", "-ar", str(SR), "-c:a", "pcm_s24le", str(final)])
    p = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(final), "-af", "loudnorm=print_format=json", "-f", "null", "-"], capture_output=True, text=True)
    chk = json.loads(p.stderr[p.stderr.rindex("{"):p.stderr.rindex("}") + 1])
    report = {"film": film_id, "lufs": chk["input_i"], "true_peak_dbtp": chk["input_tp"], "lra": chk["input_lra"], "cues": len(spec["cues"])}
    (outdir.parent / "report.json").write_text(json.dumps(report, indent=2))
    print(report)


build_signature()
for fid in sys.argv[2:]:
    mix(fid)
