"use strict";
/* Kana Trainer — what a card says and whether a typed answer matches it.
   Pure functions over card objects: no DOM, no storage, no data tables
   (tools/test-romaji.mjs loads this file whole).                           */

/* ------------------------------ Romaji ---------------------------------- */
/* spokenRom: what a phrase sounds like — particles resolved (*wa → wa),
   small tsu doubles the next consonant, ー stretches the previous vowel.   */
function spokenRom(c) {
  const out = [];
  c.rom.forEach((r, i) => {
    if (r !== "~") return out.push(r.replace("*", ""));
    if (c.kana[i] === "ー") {
      const v = (out[out.length - 1] || "").match(/[aeiou]$/);
      out.push(v ? v[0] : "");
    } else {
      const next = (c.rom[i + 1] || "").replace("*", "");
      out.push(next && !/^[aeiou]/.test(next) ? next[0] : "");
    }
  });
  return out.join("");
}
const answerRom = (c) => (c.type === "phrase" ? spokenRom(c) : c.type === "custom" ? (c.rom || c.reading || c.front) : c.rom);
const speechText = (c) => (c.type === "phrase" ? c.kana.join("") : c.type === "kanji" ? c.furi : c.type === "custom" ? (c.reading && /[぀-ヿ]/.test(c.reading) ? c.reading : c.front) : c.say);
/* recorded clips cover the built-in content only — custom decks and the
   personalized intro rows are spoken by the browser */
const hasClip = (c) => c.type !== "custom" && !c.custom;
/* the Japanese side and the short gloss of any card, whatever its type */
const cardJp = (c) => (c.type === "char" ? c.char : c.type === "kanji" ? c.kanji : c.type === "custom" ? c.front : c.kana.join(""));
const cardGloss = (c) => (c.type === "char" ? c.rom : c.mean);

/* Typed-answer checking.
   Kunrei→Hepburn and extended IME aliases apply to the INPUT only, in a
   single left-to-right pass (sequential replacement cascades: syu→shu,
   then hu→fu eats the new shu). Guard entries keep Hepburn digraphs intact.
   The stored answer is authoritative, so ティ (ti) never accepts "chi"
   while チ still accepts Kunrei "ti". Character cards are never vowel-
   collapsed; phrases/kanji/custom kana cards match mora-by-mora so real
   long vowels (o+う, u+う) are lenient while cross-word vowels, particles
   (を) and katakana ー are preserved.                                      */
const ALIAS = [
  ["tch", "cch"],
  ["tti", "cchi"], ["ttya", "ccha"], ["ttyu", "cchu"], ["ttyo", "ccho"],
  ["hhu", "ffu"], ["zzi", "jji"], ["zzya", "jja"], ["zzyu", "jju"], ["zzyo", "jjo"],
  ["si", "shi"], ["ti", "chi"], ["tu", "tsu"], ["hu", "fu"], ["zi", "ji"],
  ["sya", "sha"], ["syu", "shu"], ["syo", "sho"], ["sye", "she"],
  ["tya", "cha"], ["tyu", "chu"], ["tyo", "cho"], ["tye", "che"],
  ["zya", "ja"], ["zyu", "ju"], ["zyo", "jo"], ["zye", "je"],
  ["jya", "ja"], ["jyu", "ju"], ["jyo", "jo"], ["jye", "je"],
  ["cya", "cha"], ["cyu", "chu"], ["cyo", "cho"], ["cye", "che"],
  ["thi", "ti"], ["dhi", "di"], ["twu", "tu"], ["dwu", "du"],
  ["whi", "wi"], ["whe", "we"], ["who", "wo"], ["quo", "kwo"], ["qo", "kwo"],
];
const ALIAS_MAP = Object.fromEntries(ALIAS);
["shi", "sha", "shu", "sho", "she", "chi", "cha", "chu", "cho", "che", "tsu"].forEach((g) => (ALIAS_MAP[g] = g));
const ALIAS_RX = new RegExp(Object.keys(ALIAS_MAP).sort((a, b) => b.length - a.length).join("|"), "g");

const normalizeInput = (s) => String(s)
  .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
  .replace(/[\uFF65-\uFF9F]+/g, (m) => m.normalize("NFKC"))
  .normalize("NFC");

const MACRON = {
  "ā": "aa", "ī": "ii", "ū": "uu", "ē": "ee", "ō": "oo",
  "â": "aa", "î": "ii", "û": "uu", "ê": "ee", "ô": "oo",
};
const pre = (s) => normalizeInput(s).toLowerCase()
  .replace(/[āīūēōâîûêô]/g, (m) => MACRON[m]).replace(/[^a-z]/g, "");
const aliasize = (s) => s.replace(ALIAS_RX, (m) => ALIAS_MAP[m]).replace(/m(?=[bpm])/g, "n");

/* Split kana text into morae, attaching small combining kana to their base
   (small っ/ッ is its own mora). Used for furigana mora counts & readability. */
const SMALL_MORA = /^[ぁぃぅぇぉゃゅょァィゥェォャュョ]$/;
function splitMorae(str) {
  const out = [];
  for (const ch of String(str || "")) {
    if (out.length && SMALL_MORA.test(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/* Kana input (IME) is also accepted: katakana folds to hiragana on both
   sides, so typing こんにちは or コンニチハ both match. Kanji cards accept
   the kanji itself or its furigana. */
const jpStrip = (s) => String(s).normalize("NFC").replace(/[\s\u3000・、。？！?!.,「」『』〜~]/g, "");
const kataToHira = (s) => s.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
const kanaNorm = (s) => kataToHira(jpStrip(s));
const expectedKana = (c) => (c.type === "phrase" ? c.kana.join("") : c.type === "kanji" ? c.furi : c.type === "custom" ? (c.reading && /[぀-ヿ]/.test(c.reading) ? c.reading : c.front) : c.char);
const phraseKanjiText = (c) =>
  (c.type === "phrase" && typeof PHRASE_KANJI !== "undefined" && PHRASE_KANJI[c.id]
    ? PHRASE_KANJI[c.id].map((s) => s[0]).join("") : "");

function kanaToTokens(str) {
  if (!str || typeof KANA2ROM === "undefined") return null;
  const s = jpStrip(str);
  if (!s) return null;
  const tokens = [];
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (ch === "っ" || ch === "ッ" || ch === "ー") {
      tokens.push({ k: ch, r: "~" });
      i++;
      continue;
    }
    const two = KANA2ROM[s.slice(i, i + 2)];
    if (two) {
      tokens.push({ k: s.slice(i, i + 2), r: two });
      i += 2;
      continue;
    }
    const one = KANA2ROM[ch];
    if (!one) return null;
    tokens.push({ k: ch, r: ch === "を" || ch === "ヲ" ? "*o" : one });
    i++;
  }
  return tokens;
}

function tokensToRegex(tokens) {
  if (!tokens || !tokens.length) return null;
  const parts = [];
  let prevVowel = "";
  let prevRawRom = "";
  let dbl = false;
  for (let i = 0; i < tokens.length; i++) {
    const { k, r } = tokens[i];
    if (r === "~") {
      if (k === "ー") {
        if (prevVowel) parts.push(prevVowel);
        prevRawRom = "~";
      } else {
        dbl = true;
      }
      continue;
    }
    const clean = pre(r.replace(/^\*/, ""));
    if (!clean) { dbl = false; continue; }
    const gem = dbl && !/^[aeiou]/.test(clean) ? clean[0] : "";
    dbl = false;
    if (r === "*o") {
      parts.push(gem + "(?:w?o)");
      prevVowel = "o";
      prevRawRom = r;
      continue;
    }
    if (k === "ん" || k === "ン") {
      parts.push(gem + "nn?");
      prevVowel = "";
      prevRawRom = r;
      continue;
    }
    if (k === "ぢ" || k === "ヂ") {
      parts.push(gem ? "(?:jj|ddz|dd)i" : "(?:j|dz|d)i");
      prevVowel = "i";
      prevRawRom = r;
      continue;
    }
    if (k === "づ" || k === "ヅ") {
      parts.push(gem ? "(?:zz|ddz|dd)u" : "(?:z|dz|d)u");
      prevVowel = "u";
      prevRawRom = r;
      continue;
    }
    if ((k === "う" || k === "ウ") && !gem && prevRawRom !== "*o" && prevRawRom !== "~" && parts.length) {
      if (prevVowel === "o") {
        parts[parts.length - 1] = parts[parts.length - 1].replace(/o$/, "(?:ou|oo|o)");
        prevVowel = "";
        prevRawRom = r;
        continue;
      }
      if (prevVowel === "u") {
        parts[parts.length - 1] = parts[parts.length - 1].replace(/u$/, "uu?");
        prevVowel = "";
        prevRawRom = r;
        continue;
      }
    }
    parts.push(gem + clean);
    const vm = clean.match(/[aeiou]$/);
    prevVowel = vm ? vm[0] : "";
    prevRawRom = r;
  }
  return parts.length ? new RegExp("^" + parts.join("") + "$") : null;
}

function cardRomRegex(card) {
  if (card.type === "phrase" && Array.isArray(card.kana) && Array.isArray(card.rom))
    return tokensToRegex(card.kana.map((k, i) => ({ k, r: card.rom[i] || "" })));
  if (card.type === "kanji" && card.furi)
    return tokensToRegex(kanaToTokens(card.furi));
  if (card.type === "custom")
    return tokensToRegex(kanaToTokens(card.reading) || kanaToTokens(card.front));
  return null;
}

function checkTyped(input, card, opts = {}) {
  const raw = normalizeInput(input).trim();
  if (/[぀-ヿ一-鿿]/.test(raw)) {
    const clean = jpStrip(raw);
    if (card.type === "kanji" && clean === jpStrip(card.kanji)) return true;
    if (card.type === "custom" && /[぀-ヿ一-鿿]/.test(card.front) && clean === jpStrip(card.front)) return true;
    const pk = phraseKanjiText(card);
    if (pk && clean === jpStrip(pk)) return true;
    let got = kanaNorm(raw), want = kanaNorm(expectedKana(card));
    if (opts.listen && card.type === "char") {
      const fold = (s) => s.replace(/ぢ/g, "じ").replace(/づ/g, "ず").replace(/を/g, "お");
      got = fold(got);
      want = fold(want);
    }
    return got === want;
  }
  const inP = pre(raw);
  if (!inP) return false;
  const typed = [inP, aliasize(inP)];
  if (card.type === "char") {
    return [answerRom(card), ...(card.alt || [])].some((a) => typed.includes(pre(a)));
  }
  const rx = cardRomRegex(card);
  if (rx && typed.some((t) => rx.test(t))) return true;
  const alts = rx ? (card.alt || []) : [answerRom(card), ...(card.alt || [])];
  return alts.some((a) => { const p = pre(a); return !!p && typed.includes(p); });
}

/* ------------------------------ Pitch accent ----------------------------- */
/* An accent is the number of the mora after which the pitch falls (0: it
   never does). Tokyo pattern: the first mora is low unless the fall comes
   right after it, then high up to the fall, then low.  pitchPattern gives,
   for a word of n morae, which are high and which one the fall follows.   */
function pitchPattern(accent, n) {
  return Array.from({ length: n }, (_, i) => ({
    hi: accent === 1 ? i === 0 : i > 0 && (accent === 0 || i < accent),
    drop: accent > 0 && i === accent - 1,
  }));
}
const pitchLabel = (a, n) => (
  a === 0 ? "heiban — rises then stays high (no drop)"
    : n && a === n ? "tail-high (odaka) — drops on a following particle"
    : a === 1 ? "falls after the first mora"
    : `falls after mora ${a}`
);

/* --------------------------- Number readings ---------------------------- */
const numDigits = ["", "ichi", "ni", "san", "yon", "go", "roku", "nana", "hachi", "kyuu"];
function numToRomaji(n) {
  n = Math.floor(Number(n));
  if (!Number.isFinite(n) || n < 0 || n >= 100000) return "";
  if (n === 0) return "zero";
  let s = "";
  const man = Math.floor(n / 10000);
  if (man) s += numDigits[man] + "man";
  n %= 10000;
  const sen = Math.floor(n / 1000);
  if (sen) s += sen === 1 ? (man ? "issen" : "sen") : sen === 3 ? "sanzen" : sen === 8 ? "hassen" : numDigits[sen] + "sen";
  n %= 1000;
  const hyaku = Math.floor(n / 100);
  if (hyaku) s += hyaku === 1 ? "hyaku" : hyaku === 3 ? "sanbyaku" : hyaku === 6 ? "roppyaku" : hyaku === 8 ? "happyaku" : numDigits[hyaku] + "hyaku";
  n %= 100;
  const juu = Math.floor(n / 10);
  if (juu) s += (juu === 1 ? "" : numDigits[juu]) + "juu";
  if (n % 10) s += numDigits[n % 10];
  return s;
}
function numNorm(s) {
  let raw = normalizeInput(s).trim();
  if (/[぀-ヿ]/.test(raw) && typeof kanaToRomaji !== "undefined") {
    const r = kanaToRomaji(raw);
    if (r) raw = r;
  }
  const p = aliasize(pre(raw));
  return p.replace(/([aeiou])\1+/g, "$1").replace(/ou/g, "o").replace(/(^|man)issen/g, "$1sen");
}
