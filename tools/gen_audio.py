"""Generate mp3 clips for every text in tools/texts.json with Edge neural TTS.

Usage (after: node tools/gen_texts.js):
  pip install edge-tts
  python tools/gen_audio.py                                # female voice -> audio/ja/
  python tools/gen_audio.py --voice ja-JP-KeitaNeural --out audio/ja-m
Existing non-empty files are skipped, so reruns only fill gaps.
Sentences are sent with a closing 。 (statements) or ？ (questions) so the voice picks a
falling or rising ending instead of guessing; the file name stays the bare text.
Add --redo-sentences to regenerate just the existing sentence clips.
"""
import argparse, asyncio, json, os, re, sys
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument("--voice", default="ja-JP-NanamiNeural")
ap.add_argument("--rate", default="-10%")
ap.add_argument("--out", default="audio/ja")
ap.add_argument("--redo-sentences", action="store_true")
ap.add_argument("--since", type=float, default=float("inf"), help="with --redo-sentences, skip clips already written after this epoch time")
args = ap.parse_args()

# Whole sentences end in a verb/copula form; single words and kana are spoken bare.
SENTENCE_END = re.compile(r"(です|ます|ません|ました|ませんでした|でした|ください|ありません|ないです|いません|おねがいします|いたします|か|ね|て|ない|ている|てください|だけです)$")
QUESTION_END = re.compile(r"(か|どうやって|どうして)$")

def is_sentence(text):
    return len(text) >= 4 and bool(SENTENCE_END.search(text) or QUESTION_END.search(text))

# Phrases where the default 。 still gave Nanami a rising ending (measured with pyin on the
# final voiced stretch); these use the punctuation that measured flattest.
SUFFIX_OVERRIDE = {
    "ごちそうさまでした": "",      # 。 raised the ending ~4 semitones
    "とうきょうまでおねがいします": "",
    "てんないでたべます": ".",
    "にほんごがすこしわかります": ".",
    "ペットをかっています": ".",
}

# Keita renders some bare single kana almost silent; tools/fix_quiet.py records the closing
# mark that fixed each one.
_vo = Path(__file__).parent / "voice_overrides.json"
VOICE_OVERRIDE = json.loads(_vo.read_text(encoding="utf8")) if _vo.exists() and "Keita" in args.voice else {}

def spoken(text):
    if text in VOICE_OVERRIDE:
        return text + VOICE_OVERRIDE[text]
    if "Nanami" in args.voice and text in SUFFIX_OVERRIDE:
        return text + SUFFIX_OVERRIDE[text]
    if not is_sentence(text):
        return text
    return text + ("？" if QUESTION_END.search(text) else "。")

OUT = ROOT / args.out
TEXTS = json.loads((Path(__file__).parent / "texts.json").read_text(encoding="utf8"))

async def gen(text, sem):
    dest = OUT / f"{text}.mp3"
    if dest.exists() and dest.stat().st_size >= 500 and not (args.redo_sentences and is_sentence(text) and dest.stat().st_mtime < args.since):
        return "skip"
    tmp = OUT / f"{text}.mp3.tmp"
    async with sem:
        for attempt in range(3):
            try:
                await edge_tts.Communicate(spoken(text), args.voice, rate=args.rate).save(str(tmp))
                if not tmp.exists() or tmp.stat().st_size < 500:
                    raise RuntimeError(f"empty or truncated audio ({tmp.stat().st_size if tmp.exists() else 0} bytes)")
                os.replace(tmp, dest)
                return "ok"
            except Exception as e:
                if tmp.exists():
                    try:
                        tmp.unlink()
                    except OSError:
                        pass
                if attempt == 2:
                    print(f"FAIL {text}: {e}", file=sys.stderr)
                    return "fail"
                await asyncio.sleep(2 * (attempt + 1))

async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(4)
    r = await asyncio.gather(*(gen(t, sem) for t in TEXTS))
    failed = r.count('fail')
    print(f"{args.voice} -> {OUT}: ok={r.count('ok')} skipped={r.count('skip')} failed={failed} of {len(TEXTS)}")
    if failed > 0:
        sys.exit(1)

asyncio.run(main())
