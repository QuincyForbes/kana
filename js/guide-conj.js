"use strict";
/* Interactive conjugation drill for guide.html#grammar:
   verbs (ます-stem -> past, negative, past negative, want to) and
   adjectives (い / な -> negative, past). Accepts romaji or hiragana.      */
const Conj = (() => {
  const ITEMS = [
    /* verbs: [base, meaning, forms: [label, kana, romaji]] */
    ["たべます", "eat", [
      ["past (ate)", "たべました", "tabemashita"],
      ["negative (don't eat)", "たべません", "tabemasen"],
      ["past negative (didn't eat)", "たべませんでした", "tabemasendeshita"],
      ["want to eat", "たべたいです", "tabetaidesu"],
    ]],
    ["のみます", "drink", [
      ["past (drank)", "のみました", "nomimashita"],
      ["negative (don't drink)", "のみません", "nomimasen"],
      ["want to drink", "のみたいです", "nomitaidesu"],
    ]],
    ["いきます", "go", [
      ["past (went)", "いきました", "ikimashita"],
      ["negative (don't go)", "いきません", "ikimasen"],
      ["want to go", "いきたいです", "ikitaidesu"],
    ]],
    ["みます", "see / watch", [
      ["past (saw)", "みました", "mimashita"],
      ["negative (don't see)", "みません", "mimasen"],
      ["want to see", "みたいです", "mitaidesu"],
    ]],
    ["かいます", "buy", [
      ["past (bought)", "かいました", "kaimashita"],
      ["negative (don't buy)", "かいません", "kaimasen"],
      ["want to buy", "かいたいです", "kaitaidesu"],
    ]],
    ["します", "do", [
      ["past (did)", "しました", "shimashita"],
      ["negative (don't do)", "しません", "shimasen"],
      ["past negative (didn't do)", "しませんでした", "shimasendeshita"],
    ]],
    /* い-adjectives */
    ["たかい", "expensive", [
      ["negative (not expensive)", "たかくないです", "takakunaidesu"],
      ["past (was expensive)", "たかかったです", "takakattadesu"],
    ]],
    ["やすい", "cheap", [
      ["negative (not cheap)", "やすくないです", "yasukunaidesu"],
      ["past (was cheap)", "やすかったです", "yasukattadesu"],
    ]],
    ["おいしい", "delicious", [
      ["negative (not delicious)", "おいしくないです", "oishikunaidesu"],
      ["past (was delicious)", "おいしかったです", "oishikattadesu"],
    ]],
    ["さむい", "cold", [
      ["negative (not cold)", "さむくないです", "samukunaidesu"],
      ["past (was cold)", "さむかったです", "samukattadesu"],
    ]],
    /* な-adjectives */
    ["かんたん", "easy (な-adj)", [
      ["negative (not easy)", "かんたんじゃないです", "kantanjanaidesu"],
      ["past (was easy)", "かんたんでした", "kantandeshita"],
    ]],
    ["しずか", "quiet (な-adj)", [
      ["negative (not quiet)", "しずかじゃないです", "shizukajanaidesu"],
      ["past (was quiet)", "しずかでした", "shizukadeshita"],
    ]],
  ];

  const normRom = (s) => String(s).toLowerCase()
    .replace(/si/g, "shi").replace(/ti/g, "chi").replace(/tu/g, "tsu").replace(/hu/g, "fu")
    .replace(/[^a-z]/g, "").replace(/([aeiou])\1+/g, "$1").replace(/ou/g, "o");
  const normKana = (s) => String(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s/g, "");

  let cur = null, right = 0, seen = 0, timer = 0;
  const el = (id) => document.getElementById(id);

  function stop() { clearTimeout(timer); timer = 0; }

  function next() {
    stop();
    const item = ITEMS[Math.floor(Math.random() * ITEMS.length)];
    const form = item[2][Math.floor(Math.random() * item[2].length)];
    cur = { base: item[0], mean: item[1], target: form[0], kana: form[1], rom: form[2] };
    el("conj-q").innerHTML = `<b lang="ja">${cur.base}</b> <span>(${cur.mean})</span> → <em>${cur.target}</em>`;
    el("conj-in").value = "";
    el("conj-verdict").textContent = "";
  }

  function check() {
    if (!cur || timer) return;
    const raw = el("conj-in").value.trim();
    if (!raw) return;
    const ok = /[぀-ヿ]/.test(raw)
      ? normKana(raw) === cur.kana
      : normRom(raw) === normRom(cur.rom);
    seen++;
    if (ok) right++;
    el("conj-verdict").innerHTML = ok
      ? `<span class="ok">正解 — <b lang="ja">${cur.kana}</b> (${cur.rom})</span>`
      : `<span class="no">It's <b lang="ja">${cur.kana}</b> (${cur.rom})</span>`;
    el("conj-score").textContent = `${right} / ${seen}`;
    timer = setTimeout(() => { timer = 0; next(); }, ok ? 1000 : 2600);
  }

  if (el("conj-check")) {
    el("conj-check").addEventListener("click", check);
    el("conj-skip").addEventListener("click", next);
    el("conj-in").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) check();
    });
    next();
  }

  return { stop, next };
})();
