"use strict";
/* Interactive conjugation drill for guide.html#grammar:
   verbs (ます-stem -> past, negative, past negative, want to, て-form) and
   adjectives (い / な -> negative, past, past negative), including key
   exceptions (いい, きれい, きます, いく→いって). Accepts romaji, kana, or
   standard kanji IME conversions.                                          */
const Conj = (() => {
  const uniq = (arr) => [...new Set(arr.filter(Boolean))];

  const vForms = (base, mean, stemH, stemK, rom, teH, teK, teRom, teRule) => {
    const stems = uniq([stemH, stemK]);
    const mk = (suf) => stems.map((s) => s + suf);
    return [
      { base, mean, target: "past", kana: stemH + "ました", rom: rom + "mashita",
        altKana: mk("ました"), altRom: [], rule: "Drop ます and add ました for polite past." },
      { base, mean, target: "negative", kana: stemH + "ません", rom: rom + "masen",
        altKana: mk("ません"), altRom: [], rule: "Drop ます and add ません for polite negative." },
      { base, mean, target: "past negative", kana: stemH + "ませんでした", rom: rom + "masen deshita",
        altKana: mk("ませんでした"), altRom: [], rule: "Drop ます and add ませんでした for polite past negative." },
      { base, mean, target: `want to ${mean.split(" / ")[0]}`, kana: stemH + "たいです", rom: rom + "tai desu",
        altKana: mk("たいです"), altRom: [], rule: "Drop ます and add たいです to say 'want to …'." },
      { base, mean, target: "て-form", kana: teH, rom: teRom,
        altKana: uniq([teH, teK]), altRom: [], rule: teRule },
    ];
  };

  const iAdjForms = (base, mean, stemH, stemK, rom, customRule) => {
    const stems = uniq([stemH, ...(Array.isArray(stemK) ? stemK : [stemK])]);
    const mk = (sufs) => stems.flatMap((s) => sufs.map((sf) => s + sf));
    const baseRule = customRule || "Drop the final い from an い-adjective before adding the ending.";
    return [
      { base, mean, target: `negative (not ${mean})`, kana: stemH + "くないです", rom: rom + "kunai desu",
        altKana: mk(["くないです", "くありません"]), altRom: [rom + "ku arimasen"],
        rule: `${baseRule} Negative: stem + くないです (or くありません).` },
      { base, mean, target: `past (was ${mean})`, kana: stemH + "かったです", rom: rom + "katta desu",
        altKana: mk(["かったです"]), altRom: [],
        rule: `${baseRule} Past: stem + かったです.` },
      { base, mean, target: `past negative (wasn't ${mean})`, kana: stemH + "くなかったです", rom: rom + "kunakatta desu",
        altKana: mk(["くなかったです", "くありませんでした"]), altRom: [rom + "ku arimasen deshita"],
        rule: `${baseRule} Past negative: stem + くなかったです (or くありませんでした).` },
    ];
  };

  const naAdjForms = (base, mean, stemH, stemK, rom, customRule) => {
    const stems = uniq([stemH, stemK]);
    const mk = (sufs) => stems.flatMap((s) => sufs.map((sf) => s + sf));
    const baseRule = customRule || "な-adjectives conjugate like nouns with です.";
    return [
      { base, mean, target: `negative (not ${mean.replace(/ \(.*\)$/, "")})`, kana: stemH + "じゃないです", rom: rom + " janai desu",
        altKana: mk(["じゃないです", "じゃありません", "ではありません", "ではないです"]),
        altRom: [rom + " ja arimasen", rom + " dewa arimasen", rom + " dewa nai desu", rom + " deha arimasen", rom + " deha nai desu"],
        rule: `${baseRule} Negative: + じゃないです / じゃありません / ではありません.` },
      { base, mean, target: `past (was ${mean.replace(/ \(.*\)$/, "")})`, kana: stemH + "でした", rom: rom + " deshita",
        altKana: mk(["でした"]), altRom: [],
        rule: `${baseRule} Past: + でした.` },
      { base, mean, target: `past negative (wasn't ${mean.replace(/ \(.*\)$/, "")})`, kana: stemH + "じゃなかったです", rom: rom + " janakatta desu",
        altKana: mk(["じゃなかったです", "じゃありませんでした", "ではありませんでした", "ではなかったです"]),
        altRom: [rom + " ja arimasen deshita", rom + " dewa arimasen deshita", rom + " dewa nakatta desu", rom + " deha arimasen deshita", rom + " deha nakatta desu"],
        rule: `${baseRule} Past negative: + じゃなかったです / じゃありませんでした.` },
    ];
  };

  /* Flattened pool of (item, form) pairs so every form has equal weight */
  const POOL = [
    ...vForms("たべます", "eat", "たべ", "食べ", "tabe", "たべて", "食べて", "tabete", "Ichidan verb (たべる): drop ます and add て."),
    ...vForms("のみます", "drink", "のみ", "飲み", "nomi", "のんで", "飲んで", "nonde", "Godan む-verb (のむ): み becomes んで."),
    ...vForms("いきます", "go", "いき", "行き", "iki", "いって", "行って", "itte", "Exception! いく takes って → いって (never *いいて)."),
    ...vForms("きます", "come", "き", "来", "ki", "きて", "来て", "kite", "Irregular verb くる: stem き + て → きて."),
    ...vForms("みます", "see / watch", "み", "見", "mi", "みて", "見て", "mite", "Ichidan verb (みる): drop ます and add て."),
    ...vForms("かいます", "buy", "かい", "買い", "kai", "かって", "買って", "katte", "Godan う-verb (かう): い becomes って."),
    ...vForms("します", "do", "し", "し", "shi", "して", "して", "shite", "Irregular verb する: stem し + て → して."),
    ...iAdjForms("たかい", "expensive", "たか", "高", "taka"),
    ...iAdjForms("やすい", "cheap", "やす", "安", "yasu"),
    ...iAdjForms("おいしい", "delicious", "おいし", "美味し", "oishi", "Drop the final い (おいしい → おいし-), never *おいしいかった."),
    ...iAdjForms("さむい", "cold", "さむ", "寒", "samu"),
    ...iAdjForms("いい", "good", "よ", ["良", "好"], "yo", "Irregular! いい conjugates from its older stem よい → よ- (never *いくない or *いかった)."),
    ...naAdjForms("かんたん", "easy (な-adj)", "かんたん", "簡単", "kantan"),
    ...naAdjForms("しずか", "quiet (な-adj)", "しずか", "静か", "shizuka"),
    ...naAdjForms("げんき", "fine / healthy (な-adj)", "げんき", "元気", "genki"),
    ...naAdjForms("きれい", "clean / pretty (な-adj)", "きれい", "綺麗", "kirei", "Watch out: きれい ends in い, but it is a な-adjective (never *きれくない)."),
  ];

  /* Single-pass Kunrei/Hepburn alias normalization — does NOT collapse doubled
     vowels so *oishiikattadesu / *oishiikunaidesu are properly rejected.    */
  const ALIAS = {
    si: "shi", ti: "chi", tu: "tsu", hu: "fu", zi: "ji", di: "ji", du: "zu",
    sya: "sha", syu: "shu", syo: "sho", tya: "cha", tyu: "chu", tyo: "cho",
    zya: "ja", zyu: "ju", zyo: "jo", jya: "ja", jyu: "ju", jyo: "jo",
    cya: "cha", cyu: "chu", cyo: "cho",
    shi: "shi", sha: "sha", shu: "shu", sho: "sho",
    chi: "chi", cha: "cha", chu: "chu", cho: "cho", tsu: "tsu",
  };
  const ALIAS_RX = new RegExp(Object.keys(ALIAS).sort((a, b) => b.length - a.length).join("|"), "g");
  const MACRON = { "ā": "aa", "ī": "ii", "ū": "uu", "ē": "ee", "ō": "ou", "â": "aa", "î": "ii", "û": "uu", "ê": "ee", "ô": "ou" };

  const normRom = (s) => String(s)
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .toLowerCase()
    .replace(/[āīūēōâîûêô]/g, (m) => MACRON[m])
    .replace(/[^a-z]/g, "")
    .replace(ALIAS_RX, (m) => ALIAS[m])
    .replace(/nn(?=$|[^aeiouyn])/g, "n");

  const normKana = (s) => String(s)
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[。、！？!?.,\s\u3000]/g, "");

  /* Exact forms that have recorded clips in audio/ja/ (avoids 404s on others) */
  const RECORDED = new Set(["たかくないです", "かんたんじゃないです", "きて"]);

  let cur = null, lastIdx = -1, right = 0, seen = 0, timer = 0;
  let composing = false, justEnded = 0;
  const el = (id) => document.getElementById(id);

  function clearTimer() {
    if (timer) { clearTimeout(timer); timer = 0; }
  }

  /* Called on tab switch: if a verdict timer was running, advance cleanly
     without stealing focus so returning to #grammar never re-scores it. */
  function stop() {
    if (timer) {
      clearTimer();
      next(false);
    }
  }

  function next(focusInput = false) {
    clearTimer();
    let idx = Math.floor(Math.random() * POOL.length);
    if (POOL.length > 1 && idx === lastIdx) idx = (idx + 1 + Math.floor(Math.random() * (POOL.length - 1))) % POOL.length;
    lastIdx = idx;
    cur = POOL[idx];
    const q = el("conj-q"), inp = el("conj-in"), v = el("conj-verdict");
    if (q) q.innerHTML = `<b lang="ja">${cur.base}</b> <span>(${cur.mean})</span> → <em>${cur.target}</em>`;
    if (inp) { inp.value = ""; if (focusInput) inp.focus(); }
    if (v) v.textContent = "";
  }

  function matches(raw, item) {
    if (/[\u3040-\u30FF\u4E00-\u9FFF]/.test(raw)) {
      const k = normKana(raw);
      return [item.kana, ...item.altKana].some((a) => normKana(a) === k);
    }
    const r = normRom(raw);
    return [item.rom, ...item.altRom].some((a) => normRom(a) === r);
  }

  function speakAnswer(text) {
    const ga = typeof window !== "undefined" ? window.GuideAudio : null;
    if (RECORDED.has(text) && ga?.playWord) ga.playWord(text);
    else if (ga?.speakText) ga.speakText(text);
  }

  function check() {
    if (!cur || timer) return;
    const inp = el("conj-in");
    const raw = inp ? inp.value.trim() : "";
    if (!raw) return;
    const ok = matches(raw, cur);
    seen++;
    if (ok) right++;
    el("conj-verdict").innerHTML = ok
      ? `<span class="ok"><span lang="ja">正解</span> — <b lang="ja">${cur.kana}</b> (${cur.rom})</span>`
      : `<span class="no">It's <b lang="ja">${cur.kana}</b> (${cur.rom})</span> — ${cur.rule}`;
    el("conj-score").textContent = `${right} / ${seen}`;
    speakAnswer(cur.kana);
    timer = setTimeout(() => { timer = 0; next(true); }, ok ? 1000 : 3200);
  }

  if (typeof document !== "undefined" && el("conj-check")) {
    const inp = el("conj-in");
    el("conj-check").addEventListener("click", check);
    el("conj-skip").addEventListener("click", () => next(true));
    inp.addEventListener("compositionstart", () => { composing = true; });
    inp.addEventListener("compositionend", () => { composing = false; justEnded = Date.now(); });
    inp.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      if (e.isComposing || e.keyCode === 229 || composing || Date.now() - justEnded < 50) return;
      if (timer) { e.preventDefault(); next(true); }
      else check();
    });
    next(false);
  }

  return { stop, next, normRom, normKana, matches, POOL };
})();
