"""Re-synthesise clips that came out near-silent (Keita's bare single kana).

For each clip below the peak threshold, try a few closing marks and keep the loudest one.
Chosen suffixes are written to tools/voice_overrides.json, which gen_audio.py reads, so a
later regeneration produces the same clips.
  uv run --with edge-tts --with librosa --with soundfile --with numpy --with lameenc python tools/fix_quiet.py
"""
import asyncio, json, sys, tempfile
from pathlib import Path
import numpy as np, librosa, soundfile as sf, lameenc, edge_tts

ROOT = Path(__file__).resolve().parent.parent
VOICE, OUT = "ja-JP-KeitaNeural", ROOT / "audio/ja-m"
OVR = Path(__file__).parent / "voice_overrides.json"
THRESH, GOOD = 0.15, 0.25
# no "ー": it lengthens the vowel, which is the wrong sound for a kana clip
SUFFIXES = ["…", "、", "。", "…。"]
SPECIAL = {"ん": ["ー"]}  # nothing else gives ん any level; it is a held nasal, so ー is harmless
TARGET, MAXGAIN = 0.6, 20.0  # after synthesis, scale any clip with peak < NORM_BELOW up to TARGET
NORM_BELOW = 0.4

texts = json.loads((Path(__file__).parent / "texts.json").read_text(encoding="utf8"))
overrides = json.loads(OVR.read_text(encoding="utf8")) if OVR.exists() else {}
REDO = {k for k, v in overrides.items() if v == "ー" and k not in SPECIAL}  # earlier runs used ー; redo those
overrides = {k: v for k, v in overrides.items() if k not in REDO}

def peak(p):
    y, _ = librosa.load(str(p), sr=16000)
    return float(np.abs(y).max())

async def synth(text, dest):
    last_err = None
    for a in range(8):
        try:
            await edge_tts.Communicate(text, VOICE, rate="-10%").save(str(dest)); return True
        except Exception as e:
            last_err = e
            await asyncio.sleep(2 * (a + 1))
    print(f"SYNTH FAIL {text!r}: {last_err}", file=sys.stderr)
    return False

async def main():
    quiet = [t for t in texts if (OUT / f"{t}.mp3").exists() and (t in REDO or peak(OUT / f"{t}.mp3") < THRESH)]
    print(len(quiet), "quiet clips")
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        for t in quiet:
            best = (0.0 if t in REDO else peak(OUT / f"{t}.mp3"), None, None)
            for s in SPECIAL.get(t, SUFFIXES):
                d = tmp / "t.mp3"
                if not await synth(t + s, d): continue
                pk = peak(d)
                if pk > best[0]: best = (pk, s, d.read_bytes())
                if pk >= GOOD: break
            if best[1] is None:
                print("STILL QUIET", t, round(best[0], 3)); continue
            (OUT / f"{t}.mp3").write_bytes(best[2]); overrides[t] = best[1]
            OVR.write_text(json.dumps(overrides, ensure_ascii=False, indent=1), encoding="utf8")
            print(t, repr(best[1]), round(best[0], 2), "" if best[0] >= GOOD else "(weak)")
    OVR.write_text(json.dumps(overrides, ensure_ascii=False, indent=1), encoding="utf8")

def normalise():
    n = 0
    for f in sorted(OUT.glob("*.mp3")):
        y, sr = sf.read(str(f), dtype="float32")
        if y.ndim > 1:
            y = y.mean(axis=1)
        pk = float(np.abs(y).max())
        if pk <= 0 or pk >= NORM_BELOW: continue
        y = np.clip(y * min(TARGET / pk, MAXGAIN), -1, 1)
        enc = lameenc.Encoder(); enc.set_bit_rate(48); enc.set_in_sample_rate(sr)
        enc.set_channels(1); enc.set_quality(2)
        pcm = (y.reshape(-1) * 32767).astype(np.int16).tobytes()
        f.write_bytes(bytes(enc.encode(pcm) + enc.flush())); n += 1
        print("normalised", f.stem, round(pk, 2), "->", round(min(pk * MAXGAIN, TARGET), 2))
    print(n, "clips normalised")

asyncio.run(main())
normalise()
