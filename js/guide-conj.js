"use strict";
/* Rule-based interactive conjugation engine for guide.html#grammar:
   - Ichidan (-る), Godan (-う, incl. deceptive -iru/-eru), irregulars (いく, する, くる)
   - い-adjectives (incl. irregular いい) and な-adjectives (incl. deceptive -い)
   - Generates polite (ます/ました/ません/ませんでした/たいです), て-form, plain (ない/た),
     and adjective forms with standard kanji IME variants, category filters, rule hints,
     and localStorage weak-form SRS persistence.                                     */
const Conj = (() => {
  const uniq = (arr) => [...new Set(arr.filter(Boolean))];
  const asArr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const wrapJa = (s) => escHtml(s).replace(/([\u3040-\u30FF\u4E00-\u9FFFー〜]+)/g, '<span lang="ja">$1</span>');

  /* Godan ending transformation table (dictionary-form ending -> stems & forms) */
  const GODAN = {
    "う": { i: "い", a: "わ", te: "って", ta: "った", iRom: "i", aRom: "wa", teRom: "tte", taRom: "tta",
      masuRule: "う → います", teRule: "う → って", naiRule: "う → わない", taRule: "う → った" },
    "く": { i: "き", a: "か", te: "いて", ta: "いた", iRom: "ki", aRom: "ka", teRom: "ite", taRom: "ita",
      masuRule: "く → きます", teRule: "く → いて", naiRule: "く → かない", taRule: "く → いた" },
    "ぐ": { i: "ぎ", a: "が", te: "いで", ta: "いだ", iRom: "gi", aRom: "ga", teRom: "ide", taRom: "ida",
      masuRule: "ぐ → ぎます", teRule: "ぐ → いで", naiRule: "ぐ → がない", taRule: "ぐ → いだ" },
    "す": { i: "し", a: "さ", te: "して", ta: "した", iRom: "shi", aRom: "sa", teRom: "shite", taRom: "shita",
      masuRule: "す → します", teRule: "す → して", naiRule: "す → さない", taRule: "す → した" },
    "つ": { i: "ち", a: "た", te: "って", ta: "った", iRom: "chi", aRom: "ta", teRom: "tte", taRom: "tta",
      masuRule: "つ → ちます", teRule: "つ → って", naiRule: "つ → たない", taRule: "つ → った" },
    "ぬ": { i: "に", a: "な", te: "んで", ta: "んだ", iRom: "ni", aRom: "na", teRom: "nde", taRom: "nda",
      masuRule: "ぬ → にます", teRule: "ぬ → んで", naiRule: "ぬ → なない", taRule: "ぬ → んだ" },
    "ぶ": { i: "び", a: "ば", te: "んで", ta: "んだ", iRom: "bi", aRom: "ba", teRom: "nde", taRom: "nda",
      masuRule: "ぶ → びます", teRule: "ぶ → んで", naiRule: "ぶ → ばない", taRule: "ぶ → んだ" },
    "む": { i: "み", a: "ま", te: "んで", ta: "んだ", iRom: "mi", aRom: "ma", teRom: "nde", taRom: "nda",
      masuRule: "む → みます", teRule: "む → んで", naiRule: "む → まない", taRule: "む → んだ" },
    "る": { i: "り", a: "ら", te: "って", ta: "った", iRom: "ri", aRom: "ra", teRom: "tte", taRom: "tta",
      masuRule: "る → ります", teRule: "る → って", naiRule: "る → らない", taRule: "る → った" },
  };

  /* Rule-based verb conjugator */
  function conjugateVerb(v) {
    const shortMean = v.mean.split(" / ")[0];
    let masuStemH, masuStemK, masuStemRom;
    let teH, teK, teRom, naiH, naiK, naiRom, taH, taK, taRom;
    let masuHint, teHint, naiHint, taHint;
    let dictExc = !!v.deceptive;
    let teExc = !!v.deceptive;
    let taExc = !!v.deceptive;
    let naiExc = !!v.deceptive;

    if (v.type === "ichidan") {
      const stemH = v.dict.slice(0, -1);
      const stemsK = asArr(v.kanjiStem);
      masuStemH = stemH;
      masuStemK = stemsK;
      masuStemRom = v.romStem;
      teH = stemH + "て";
      teK = stemsK.map((s) => s + "て");
      teRom = v.romStem + "te";
      naiH = stemH + "ない";
      naiK = stemsK.map((s) => s + "ない");
      naiRom = v.romStem + "nai";
      taH = stemH + "た";
      taK = stemsK.map((s) => s + "た");
      taRom = v.romStem + "ta";
      masuHint = `Ichidan (-る) verb: drop る and add ます.`;
      teHint = `Ichidan (-る) verb: drop る and add て.`;
      naiHint = `Ichidan (-る) verb: drop る and add ない.`;
      taHint = `Ichidan (-る) verb: drop る and add た.`;
    } else if (v.type === "godan") {
      const end = v.dict.slice(-1);
      const g = GODAN[end];
      const stemH = v.dict.slice(0, -1);
      const stemsK = asArr(v.kanjiStem);
      const isIku = v.dict === "いく";
      const label = v.deceptive
        ? `Deceptive Godan -る verb (looks like -iru/-eru, conjugates as Godan)`
        : `Godan -${end} verb`;

      masuStemH = stemH + g.i;
      masuStemK = stemsK.map((s) => s + g.i);
      masuStemRom = v.romStem + g.iRom;

      if (isIku) {
        teH = "いって"; teK = ["行って"]; teRom = "itte";
        taH = "いった"; taK = ["行った"]; taRom = "itta";
        teExc = true; taExc = true;
        teHint = `Godan -く verb: く → いて (Exception: いく → いって, never *いいて).`;
        taHint = `Godan -く verb: く → いた (Exception: いく → いった, never *いいた).`;
      } else {
        teH = stemH + g.te;
        teK = stemsK.map((s) => s + g.te);
        teRom = v.romStem + g.teRom;
        taH = stemH + g.ta;
        taK = stemsK.map((s) => s + g.ta);
        taRom = v.romStem + g.taRom;
        teHint = `${label}: ${g.teRule}.`;
        taHint = `${label}: ${g.taRule}.`;
      }
      naiH = stemH + g.a + "ない";
      naiK = stemsK.map((s) => s + g.a + "ない");
      naiRom = v.romStem + g.aRom + "nai";
      masuHint = `${label}: ${g.masuRule}.`;
      naiHint = `${label}: ${g.naiRule}.`;
    } else if (v.type === "suru") {
      masuStemH = "し"; masuStemK = []; masuStemRom = "shi";
      teH = "して"; teK = []; teRom = "shite";
      naiH = "しない"; naiK = []; naiRom = "shinai";
      taH = "した"; taK = []; taRom = "shita";
      dictExc = teExc = naiExc = taExc = true;
      masuHint = `Irregular verb する: stem becomes し + ます.`;
      teHint = `Irregular verb する: stem becomes し + て.`;
      naiHint = `Irregular verb する: stem becomes し + ない.`;
      taHint = `Irregular verb する: stem becomes し + た.`;
    } else if (v.type === "kuru") {
      masuStemH = "き"; masuStemK = ["来"]; masuStemRom = "ki";
      teH = "きて"; teK = ["来て"]; teRom = "kite";
      naiH = "こない"; naiK = ["来ない"]; naiRom = "konai";
      taH = "きた"; taK = ["来た"]; taRom = "kita";
      dictExc = teExc = naiExc = taExc = true;
      masuHint = `Irregular verb くる: stem changes to き + ます.`;
      teHint = `Irregular verb くる: stem changes to き + て.`;
      naiHint = `Irregular verb くる: vowel shifts to こ + ない (never *きない).`;
      taHint = `Irregular verb くる: stem changes to き + た.`;
    }

    const politeBase = masuStemH + "ます";
    const mStems = uniq([masuStemH, ...masuStemK]);
    const mkM = (suf) => mStems.map((s) => s + suf);

    return [
      { base: v.dict, mean: v.mean, target: "polite (ます)", cat: "polite", exc: dictExc,
        kana: politeBase, rom: masuStemRom + "masu", altKana: mkM("ます"), altRom: [],
        hint: masuHint, rule: masuHint },
      { base: politeBase, mean: v.mean, target: "past", cat: "polite", exc: false,
        kana: masuStemH + "ました", rom: masuStemRom + "mashita", altKana: mkM("ました"), altRom: [],
        hint: "Polite past: drop ます and add ました.", rule: "Drop ます and add ました for polite past." },
      { base: politeBase, mean: v.mean, target: "negative", cat: "polite", exc: false,
        kana: masuStemH + "ません", rom: masuStemRom + "masen", altKana: mkM("ません"), altRom: [],
        hint: "Polite negative: drop ます and add ません.", rule: "Drop ます and add ません for polite negative." },
      { base: politeBase, mean: v.mean, target: "past negative", cat: "polite", exc: false,
        kana: masuStemH + "ませんでした", rom: masuStemRom + "masen deshita", altKana: mkM("ませんでした"), altRom: [],
        hint: "Polite past negative: drop ます and add ませんでした.", rule: "Drop ます and add ませんでした for polite past negative." },
      { base: politeBase, mean: v.mean, target: `want to ${shortMean}`, cat: "polite", exc: false,
        kana: masuStemH + "たいです", rom: masuStemRom + "tai desu", altKana: mkM("たいです"), altRom: [],
        hint: "Desire form: drop ます and add たいです.", rule: "Drop ます and add たいです to say 'want to …'." },
      { base: v.dict, mean: v.mean, target: "て-form", cat: "te", exc: teExc,
        kana: teH, rom: teRom, altKana: uniq([teH, ...teK]), altRom: [],
        hint: teHint, rule: teHint },
      { base: v.dict, mean: v.mean, target: "plain negative (ない)", cat: "plain", exc: naiExc,
        kana: naiH, rom: naiRom, altKana: uniq([naiH, ...naiK]), altRom: [],
        hint: naiHint, rule: naiHint },
      { base: v.dict, mean: v.mean, target: "plain past (た)", cat: "plain", exc: taExc,
        kana: taH, rom: taRom, altKana: uniq([taH, ...taK]), altRom: [],
        hint: taHint, rule: taHint },
    ];
  }

  /* Rule-based い-adjective conjugator */
  function conjugateIAdj(a) {
    const stemH = a.stemH || a.base.slice(0, -1);
    const stems = uniq([stemH, ...asArr(a.kanjiStem)]);
    const mk = (sufs) => stems.flatMap((s) => sufs.map((sf) => s + sf));
    const roms = uniq([a.romStem, ...asArr(a.altRomStem)]);
    const mkRom = (sufs) => roms.flatMap((r) => sufs.map((sf) => r + sf));
    const baseRule = a.customRule || "い-adjective: drop the final い before adding the ending.";
    const exc = !!a.exc;
    return [
      { base: a.base, mean: a.mean, target: `polite negative (not ${a.mean})`, cat: "adj", exc,
        kana: stemH + "くないです", rom: a.romStem + "kunai desu",
        altKana: mk(["くないです", "くありません"]),
        altRom: mkRom(["kunai desu", "ku arimasen"]),
        hint: `${baseRule} Negative: stem + くないです (or くありません).`,
        rule: `${baseRule} Negative: stem + くないです (or くありません).` },
      { base: a.base, mean: a.mean, target: `polite past (was ${a.mean})`, cat: "adj", exc,
        kana: stemH + "かったです", rom: a.romStem + "katta desu",
        altKana: mk(["かったです"]),
        altRom: mkRom(["katta desu"]),
        hint: `${baseRule} Past: stem + かったです.`,
        rule: `${baseRule} Past: stem + かったです.` },
      { base: a.base, mean: a.mean, target: `polite past negative (wasn't ${a.mean})`, cat: "adj", exc,
        kana: stemH + "くなかったです", rom: a.romStem + "kunakatta desu",
        altKana: mk(["くなかったです", "くありませんでした"]),
        altRom: mkRom(["kunakatta desu", "ku arimasen deshita"]),
        hint: `${baseRule} Past negative: stem + くなかったです (or くありませんでした).`,
        rule: `${baseRule} Past negative: stem + くなかったです (or くありませんでした).` },
    ];
  }

  /* Rule-based な-adjective conjugator */
  function conjugateNaAdj(a) {
    const stems = uniq([a.base, ...asArr(a.kanji)]);
    const mk = (sufs) => stems.flatMap((s) => sufs.map((sf) => s + sf));
    const cleanMean = a.mean.replace(/ \(.*\)$/, "");
    const baseRule = a.deceptive
      ? "Deceptive な-adjective ending in い: treat like a noun with です (never drop い)."
      : "な-adjective: conjugates like a noun with です.";
    const exc = !!a.deceptive;
    return [
      { base: a.base, mean: a.mean, target: `polite negative (not ${cleanMean})`, cat: "adj", exc,
        kana: a.base + "じゃないです", rom: a.rom + " janai desu",
        altKana: mk(["じゃないです", "じゃありません", "ではありません", "ではないです"]),
        altRom: [a.rom + " ja arimasen", a.rom + " dewa arimasen", a.rom + " dewa nai desu", a.rom + " deha arimasen", a.rom + " deha nai desu"],
        hint: `${baseRule} Negative: + じゃないです / じゃありません / ではありません.`,
        rule: `${baseRule} Negative: + じゃないです / じゃありません / ではありません.` },
      { base: a.base, mean: a.mean, target: `polite past (was ${cleanMean})`, cat: "adj", exc,
        kana: a.base + "でした", rom: a.rom + " deshita",
        altKana: mk(["でした"]),
        altRom: [],
        hint: `${baseRule} Past: + でした.`,
        rule: `${baseRule} Past: + でした.` },
      { base: a.base, mean: a.mean, target: `polite past negative (wasn't ${cleanMean})`, cat: "adj", exc,
        kana: a.base + "じゃなかったです", rom: a.rom + " janakatta desu",
        altKana: mk(["じゃなかったです", "じゃありませんでした", "ではありませんでした", "ではなかったです"]),
        altRom: [a.rom + " ja arimasen deshita", a.rom + " dewa arimasen deshita", a.rom + " dewa nakatta desu", a.rom + " deha arimasen deshita", a.rom + " deha nakatta desu"],
        hint: `${baseRule} Past negative: + じゃなかったです / じゃありませんでした.`,
        rule: `${baseRule} Past negative: + じゃなかったです / じゃありませんでした.` },
    ];
  }

  const VERBS = [
    /* Ichidan (-る) */
    { dict: "たべる", mean: "eat", type: "ichidan", kanjiStem: "食べ", romStem: "tabe" },
    { dict: "みる", mean: "see / watch", type: "ichidan", kanjiStem: "見", romStem: "mi" },
    { dict: "ねる", mean: "sleep", type: "ichidan", kanjiStem: "寝", romStem: "ne" },
    { dict: "おきる", mean: "wake up", type: "ichidan", kanjiStem: "起き", romStem: "oki" },
    { dict: "あける", mean: "open", type: "ichidan", kanjiStem: "開け", romStem: "ake" },
    /* Godan (-う) */
    { dict: "のむ", mean: "drink", type: "godan", kanjiStem: "飲", romStem: "no" },
    { dict: "かう", mean: "buy", type: "godan", kanjiStem: "買", romStem: "ka" },
    { dict: "かく", mean: "write", type: "godan", kanjiStem: "書", romStem: "ka" },
    { dict: "はなす", mean: "speak", type: "godan", kanjiStem: "話", romStem: "hana" },
    { dict: "まつ", mean: "wait", type: "godan", kanjiStem: "待", romStem: "ma" },
    { dict: "よむ", mean: "read", type: "godan", kanjiStem: "読", romStem: "yo" },
    /* Deceptive Godan (-iru / -eru) */
    { dict: "かえる", mean: "return home", type: "godan", kanjiStem: "帰", romStem: "kae", deceptive: true },
    { dict: "はしる", mean: "run", type: "godan", kanjiStem: "走", romStem: "hashi", deceptive: true },
    { dict: "しる", mean: "know", type: "godan", kanjiStem: "知", romStem: "shi", deceptive: true },
    { dict: "はいる", mean: "enter", type: "godan", kanjiStem: "入", romStem: "hai", deceptive: true },
    /* Irregulars & Exceptions */
    { dict: "いく", mean: "go", type: "godan", kanjiStem: "行", romStem: "i" },
    { dict: "する", mean: "do", type: "suru" },
    { dict: "くる", mean: "come", type: "kuru" },
  ];

  const I_ADJS = [
    { base: "たかい", mean: "expensive", kanjiStem: "高", romStem: "taka" },
    { base: "やすい", mean: "cheap", kanjiStem: "安", romStem: "yasu" },
    { base: "おいしい", mean: "delicious", kanjiStem: "美味し", romStem: "oishi",
      customRule: "Drop the final い (おいしい → おいし-), never *おいしいかった." },
    { base: "あつい", mean: "hot", kanjiStem: ["暑", "熱"], romStem: "atsu" },
    { base: "さむい", mean: "cold", kanjiStem: "寒", romStem: "samu" },
    { base: "おおきい", mean: "big", kanjiStem: "大き", romStem: "ooki", altRomStem: "ouki",
      customRule: "Drop the final い (おおきい → おおき-), never *おおきいかった." },
    { base: "いい", mean: "good", stemH: "よ", kanjiStem: ["良", "好"], romStem: "yo", exc: true,
      customRule: "Irregular! いい conjugates from its older stem よい → よ- (never *いくない or *いかった)." },
  ];

  const NA_ADJS = [
    { base: "かんたん", mean: "easy (な-adj)", kanji: "簡単", rom: "kantan" },
    { base: "しずか", mean: "quiet (な-adj)", kanji: "静か", rom: "shizuka" },
    { base: "げんき", mean: "fine / healthy (な-adj)", kanji: "元気", rom: "genki" },
    { base: "きれい", mean: "clean / pretty (な-adj)", kanji: "綺麗", rom: "kirei", deceptive: true },
    { base: "ゆうめい", mean: "famous (な-adj)", kanji: "有名", rom: "yuumei", deceptive: true },
    { base: "きらい", mean: "disliked (な-adj)", kanji: "嫌い", rom: "kirai", deceptive: true },
  ];

  const POOL = [
    ...VERBS.flatMap(conjugateVerb),
    ...I_ADJS.flatMap(conjugateIAdj),
    ...NA_ADJS.flatMap(conjugateNaAdj),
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

  /* Exact forms verified to exist in tools/texts.json (audio/ja/ & audio/ja-m/) */
  const RECORDED = new Set([
    "たべます", "みます", "ねます", "のみます", "かいます", "はなします",
    "かえります", "いきます", "します", "きます", "しりません",
    "たかくないです", "かんたんじゃないです", "きて", "かった",
  ]);

  /* Weak-form persistence in localStorage via store */
  const CONJ_KEY = (typeof KEYS !== "undefined" && KEYS.conj) || "kanaGuideConj.v1";
  const hasStore = () => typeof store !== "undefined" && store && typeof store.getObj === "function";
  const itemKey = (item) => `${item.base}|${item.target}`;

  function loadWeak() {
    if (!hasStore()) return {};
    const raw = store.getObj(CONJ_KEY);
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (Number.isFinite(v) && v > 0) out[k] = Math.min(6, Math.round(v));
    }
    return out;
  }
  function saveWeak(map) {
    if (hasStore()) store.set(CONJ_KEY, map);
  }

  let weak = loadWeak();
  let filter = "all";
  let cur = null, right = 0, seen = 0, timer = 0;
  let composing = false, justEnded = 0;
  const el = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);

  function filteredPool() {
    if (filter === "all") return POOL;
    if (filter === "exc") return POOL.filter((x) => x.exc);
    return POOL.filter((x) => x.cat === filter);
  }

  function syncWeakUI() {
    const bar = el("conj-weak");
    const txt = el("conj-weak-text");
    if (!bar || !txt) return;
    const inFilter = filteredPool().filter((x) => weak[itemKey(x)] > 0);
    const total = Object.keys(weak).length;
    if (total === 0) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    txt.textContent = inFilter.length
      ? `Practicing weak forms (${inFilter.length} in this filter)`
      : `Weak forms saved (${total} across other filters)`;
  }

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
    const list = filteredPool();
    if (!list.length) return;
    const weakList = list.filter((x) => weak[itemKey(x)] > 0);
    const weakOther = weakList.filter((x) => x !== cur);
    let source = list;
    if (weakOther.length && Math.random() < 0.4) {
      source = weakOther;
    }
    const candidates = source.length > 1 ? source.filter((x) => x !== cur) : source;
    cur = candidates[Math.floor(Math.random() * candidates.length)];

    const q = el("conj-q"), inp = el("conj-in"), v = el("conj-verdict"), hb = el("conj-hint-box"), hbtn = el("conj-hint");
    if (q) q.innerHTML = `<b lang="ja">${escHtml(cur.base)}</b> <span>(${wrapJa(cur.mean)})</span> → <em>${wrapJa(cur.target)}</em>`;
    if (inp) { inp.value = ""; if (focusInput) inp.focus(); }
    if (v) v.textContent = "";
    if (hb) { hb.hidden = true; hb.textContent = ""; }
    if (hbtn) hbtn.setAttribute("aria-expanded", "false");
    syncWeakUI();
  }

  function setFilter(f) {
    filter = f;
    const host = el("conj-filters");
    if (host) {
      host.querySelectorAll("[data-conj-filter]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.conjFilter === f)));
    }
    next(false);
  }

  function showHint() {
    if (!cur) return;
    const hb = el("conj-hint-box"), hbtn = el("conj-hint");
    if (!hb) return;
    const opening = hb.hidden;
    hb.hidden = !opening;
    if (opening) hb.innerHTML = `Rule: ${wrapJa(cur.hint)}`;
    else hb.textContent = "";
    if (hbtn) hbtn.setAttribute("aria-expanded", String(opening));
  }

  function resetWeak() {
    weak = {};
    saveWeak(weak);
    syncWeakUI();
    el("conj-in")?.focus();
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

    const k = itemKey(cur);
    if (ok) {
      if (weak[k]) {
        weak[k]--;
        if (weak[k] <= 0) delete weak[k];
        saveWeak(weak);
      }
    } else {
      weak[k] = Math.min(6, (weak[k] || 0) + 2);
      saveWeak(weak);
    }
    syncWeakUI();

    el("conj-verdict").innerHTML = ok
      ? `<span class="ok"><span lang="ja">正解</span> — <b lang="ja">${escHtml(cur.kana)}</b> (${escHtml(cur.rom)})</span>`
      : `<span class="no">It's <b lang="ja">${escHtml(cur.kana)}</b> (${escHtml(cur.rom)})</span> — ${wrapJa(cur.rule)}`;
    el("conj-score").textContent = `${right} / ${seen}`;
    speakAnswer(cur.kana);
    timer = setTimeout(() => { timer = 0; next(true); }, ok ? 1000 : 3200);
  }

  if (typeof document !== "undefined" && el("conj-check")) {
    const inp = el("conj-in");
    el("conj-check").addEventListener("click", check);
    el("conj-skip").addEventListener("click", () => next(true));
    const hintBtn = el("conj-hint");
    if (hintBtn) hintBtn.addEventListener("click", showHint);
    const resetBtn = el("conj-reset");
    if (resetBtn) resetBtn.addEventListener("click", resetWeak);
    const filters = el("conj-filters");
    if (filters) {
      filters.addEventListener("click", (e) => {
        const b = e.target.closest("[data-conj-filter]");
        if (b) setFilter(b.dataset.conjFilter);
      });
    }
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

  return { stop, next, setFilter, showHint, resetWeak, normRom, normKana, matches, POOL, RECORDED };
})();
