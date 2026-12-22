"use strict";
/* Kana Trainer — the cards: every character, phrase and kanji from the data
   tables (js/kana-data.js, js/trainer-data.js), the personalised intro rows,
   and the learner's own decks (js/decks.js). No DOM; storage through
   js/store.js.                                                             */

/* ------------------------------ Cards ----------------------------------- */
/* Card shapes:
     char   {id, deck, char, rom, say, alt?}      alt: other accepted spellings
     phrase {id, deck, kana[], rom[], mean, slot?} rom: "*x" = particle, "~" = modifier
     kanji  {id, deck, kanji, furi, rom, mean, where}
     custom {id, deck, front, reading, mean, rom, custom}
   Ids are built from content, never position — hg-あ, p:こんにちは, k:出口 —
   so adding or reordering rows in the data files can't move anyone's
   progress onto a different card. (Positional ids from before v22 are
   carried across by migrateIds + js/legacy-ids.js.)

   The ORDER of this list is the order new cards are introduced in, so it
   follows the guide's advice: all of hiragana before any katakana, then
   phrases, then kanji.                                                      */
const CARDS = [];

(function buildCharCards() {
  /* を is "o" when spoken but "wo" on most charts and every keyboard; ん is
     typed "nn" in an IME; ぢ/づ have IME spellings di/dzi and du/dzu that
     shouldn't leak onto じ/ず.                                              */
  const ALT = {
    "を": ["wo"], "ん": ["nn"],
    "ぢ": ["di", "dzi"], "づ": ["du", "dzu"],
    "ヂ": ["di", "dzi"], "ヅ": ["du", "dzu"],
  };
  const cells = [GOJU, DAKU, YOON].flatMap((rows) => rows.flatMap(([, row]) => row.filter(Boolean)));
  for (const [h, , r] of cells)
    CARDS.push({ id: "hg-" + h, deck: h.length > 1 ? "Hiragana combos" : "Hiragana", char: h, rom: r, say: h, alt: ALT[h], type: "char" });
  for (const [h, k, r] of cells)
    /* speak the hiragana twin — TTS reads a lone ヲ/ヅ badly */
    CARDS.push({ id: "kt-" + k, deck: k.length > 1 ? "Katakana combos" : "Katakana", char: k, rom: r, say: h, alt: ALT[k] || ALT[h], type: "char" });
  for (const [k, r] of EXTRA)
    CARDS.push({ id: "kx-" + k, deck: "Katakana combos", char: k, rom: r, say: k, type: "char" });
})();

/* a 4th field on a DATA row names a personalization slot (see below) */
DATA.forEach(([deck, , rows]) =>
  rows.forEach(([kana, rom, mean, slot]) =>
    CARDS.push({ id: slot ? "p:you-" + slot : "p:" + kana.join(""), deck, kana, rom, mean, slot, type: "phrase" })));

KANJI.forEach(([kanji, furi, rom, mean, where]) =>
  CARDS.push({ id: "k:" + kanji, deck: "Survival kanji", kanji, furi, rom, mean, where, type: "kanji" }));

/* ---- personalization: the intro deck fills in YOUR details --------------
   Custom boxes can't be romaji-checked, so those cards flip-grade only.   */
const YOU = store.getObj(KEYS.you);
(function personalizeIntro() {
  const fill = (slot, pre, post, preR, postR, val, mean) => {
    const c = CARDS.find((x) => x.slot === slot);
    if (!c) return;
    const v = typeof val === "string" ? val.trim() : "";
    c.kana = [...pre, v || "○○", ...post];
    c.rom = [...preR, (v && kanaToRomaji(v)) || v || "___", ...postR];
    c.mean = mean;
    c.custom = true;
  };
  const an = (s) => (/^[aeiou]/i.test(s) ? "an" : "a");
  fill("name", ["わ", "た", "し", "は"], ["で", "す"], ["wa", "ta", "shi", "*wa"], ["de", "su"],
    YOU.name, YOU.name ? `I'm ${YOU.name}` : "I'm ___ — fill in your details under Study → Introducing yourself");
  fill("country", [], ["か", "ら", "き", "ま", "し", "た"], [], ["ka", "ra", "ki", "ma", "shi", "ta"],
    YOU.country, YOU.country ? `I'm from ${YOU.country}` : "I'm from ___");
  fill("job", [], ["で", "す"], [], ["de", "su"],
    YOU.job, YOU.job ? (/^[a-z]/i.test(YOU.job) ? `I'm ${an(YOU.job)} ${YOU.job}` : `I'm ${YOU.job}`) : "I'm a ___ (occupation)");
})();

/* glyph → card id for every kana card, so a box in a phrase can be tied to
   the progress made on that character                                      */
const CHAR_ID = Object.create(null);
CARDS.forEach((c) => { if (c.type === "char") CHAR_ID[c.char] = c.id; });

/* base-46 lookup for cross-links into the guide's chart detail */
const BASE_LINK = Object.create(null);
GOJU.forEach(([, cells]) => cells.forEach((c) => { if (c) { BASE_LINK[c[0]] = c[2]; BASE_LINK[c[1]] = c[2]; } }));
BASE_LINK["を"] = BASE_LINK["ヲ"] = "wo"; /* the guide keys the particle as wo */

const DECK_ORDER = [
  "Hiragana", "Hiragana combos", "Katakana", "Katakana combos",
  ...DATA.map((d) => d[0]), "Survival kanji",
];
/* virtual decks the quiz builds from the others */
const COMPOSITE_DECKS = ["All decks", "All characters", "All phrases", "Look-alikes", "Your mix-ups"];
/* names a personal deck can't take */
const RESERVED_DECKS = [...COMPOSITE_DECKS, ...DECK_ORDER];

/* ---- personal decks (js/decks.js) as the trainer sees them ---------------
   Own cards become trainer cards here (ids from customIds: deck name +
   front text, so editing a deck keeps the record of every line whose front
   is unchanged). Collected cards — refs — are looked up by deckMembers.    */
{
  const before = Decks.list.map((d) => d.name).join("\0");
  const cleaned = cleanDecks(Decks.list, RESERVED_DECKS); /* a name the guide allowed may clash here */
  Decks.replace(cleaned);
  if (cleaned.map((d) => d.name).join("\0") !== before) store.set(KEYS.custom, cleaned);
}
const csvCell = (v) => {
  const s = String(v ?? "");
  return /[,"\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const splitCSVLine = (line) => {
  const out = [];
  let i = 0, n = line.length;
  while (i <= n) {
    while (i < n && line[i] === " ") i++;
    if (line[i] === '"') {
      i++;
      let val = "";
      while (i < n) {
        if (line[i] === '"') {
          if (line[i + 1] === '"') { val += '"'; i += 2; }
          else { i++; break; }
        } else { val += line[i++]; }
      }
      out.push(val.trim());
      while (i < n && line[i] !== ",") i++;
      if (line[i] === ",") { i++; if (i === n) out.push(""); }
      else break;
    } else {
      const comma = line.indexOf(",", i);
      if (comma === -1) { out.push(line.slice(i).trim()); break; }
      out.push(line.slice(i, comma).trim());
      i = comma + 1;
      if (i === n) { out.push(""); break; }
    }
  }
  return out;
};
const pruneCardOrphans = (ids) => {
  if (!ids.length) return;
  const drop = new Set(ids);
  for (const key of [KEYS.progress, KEYS.notes]) {
    const map = store.get(key);
    if (map && typeof map === "object" && !Array.isArray(map)) {
      let changed = false;
      for (const id of drop) {
        if (Object.hasOwn(map, id)) { delete map[id]; changed = true; }
      }
      if (changed) store.set(key, map);
    }
  }
  const susp = store.get(KEYS.suspend);
  if (Array.isArray(susp) && susp.some((id) => drop.has(id))) {
    const next = susp.filter((id) => !drop.has(id));
    if (typeof Suspend !== "undefined" && typeof Suspend.replace === "function") Suspend.replace(next);
    else store.set(KEYS.suspend, next);
  }
  const bury = store.get(KEYS.bury);
  if (bury && typeof bury === "object" && Array.isArray(bury.ids) && bury.ids.some((id) => drop.has(id))) {
    store.set(KEYS.bury, { ...bury, ids: bury.ids.filter((id) => !drop.has(id)) });
    if (typeof Bury !== "undefined" && typeof Bury.reload === "function") Bury.reload();
  }
  Decks.list.forEach((d) => {
    if (Array.isArray(d.refs) && d.refs.some((r) => drop.has(r)))
      d.refs = d.refs.filter((r) => !drop.has(r));
  });
};
const deckSlug = (name) => String(name || "deck")
  .toLowerCase()
  .trim()
  .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, "-")
  .replace(/^-+|-+$/g, "") || "deck";
const stripObsTags = (s) => String(s || "")
  .replace(/(?:^|\s)#(?![0-9]+(?:\s|$))[a-zA-Z0-9_\-\/\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
  .replace(/\s+/g, " ")
  .trim();
const isKanaReading = (s) => /[ぁ-ゟァ-ヶ]/.test(s) && /^[ぁ-ゟァ-ヶー・\s\u3000]+$/.test(s);
const isRomajiReading = (s) => {
  if (!s || !/[a-zāīūēōâîûêô]/i.test(s) || !/^[a-zāīūēōâîûêô\s'-]+$/i.test(s) || /[lqvx]/i.test(s)) return false;
  const norm = s.toLowerCase().replace(/tch/g, "ch").replace(/([kstpgdbzfjc])\1/g, "$1");
  return /^(?:(?:sh|ch|ts|ky|gy|ny|hy|by|py|my|ry|[kstnhmyrwgzdbpfj])?[aeiouāīūēōâîûêô]|n(?![aeiouāīūēōâîûêô])|['\s-])+$/.test(norm);
};
const Custom = {
  get decks() { return Decks.list; },
  set decks(next) { Decks.replace(next); },
  syncRuntime() {
    for (let i = CARDS.length - 1; i >= 0; i--) {
      if (CARDS[i].type === "custom") CARDS.splice(i, 1);
    }
    for (let i = DECK_ORDER.length - 1; i >= 0; i--) {
      if (!RESERVED_DECKS.includes(DECK_ORDER[i])) DECK_ORDER.splice(i, 1);
    }
    Decks.list.forEach((d) => {
      CARDS.push(...this.cardsOf(d));
      if (!DECK_ORDER.includes(d.name)) DECK_ORDER.push(d.name);
    });
  },
  /* CSV edits and removals change the card list itself — save and start over */
  commit() {
    store.set(KEYS.custom, Decks.list);
    if (!store.ok) {
      this.syncRuntime();
      Decks.save();
      if (typeof window !== "undefined" && window.kanaToast)
        window.kanaToast("Storage is blocked — custom deck edits apply for this tab only.");
      return;
    }
    location.reload();
  },
  cardsOf(d) {
    const ids = customIds(d);
    return d.cards.map((c, i) => {
      /* a kana reading (or kana front) yields romaji, enabling typed answers */
      const rom = kanaToRomaji(c.r) || kanaToRomaji(c.f);
      return { id: ids[i], deck: d.name, type: "custom",
        front: c.f, reading: c.r || "", mean: c.m, rom: rom || "", custom: !rom };
    });
  },
  parse(text) {
    const cleaned = String(text)
      .replace(/^\uFEFF/, "")
      .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")
      .replace(/<!--[\s\S]*?-->/g, "");
    const rawLines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const isObsLine = (line) => line.includes("::") && !/^"/.test(line) && !/,\s*"/.test(line);
    const lines = rawLines.filter((line) => {
      if (/^#{1,6}\s/.test(line)) return false;
      if (/^(?:---+|\*\*\*+|___+)$/.test(line)) return false;
      if (/^#flashcards\b/i.test(line)) return false;
      return true;
    });
    const obsMode = rawLines.some((line) => /(?:^|\s)#flashcards\b/i.test(line)) || lines.some(isObsLine);
    return lines.map((line) => {
      if (obsMode) {
        if (!isObsLine(line)) return null;
        const m = line.match(/^([\s\S]*?):::?([\s\S]*)$/);
        if (!m) return null;
        const front = stripObsTags(m[1]);
        const back = stripObsTags(m[2]);
        if (!front) return null;
        const dash = back.indexOf(" — ");
        if (dash > 0) {
          const p1 = back.slice(0, dash).trim();
          const p2 = back.slice(dash + 3).trim();
          if (p2 && (isKanaReading(p1) || isRomajiReading(p1))) return { f: front, r: p1, m: p2 };
        }
        const pm = back.match(/^(.+?)\s+\(([^)]+)\)\s*$/);
        if (pm) {
          const p1 = pm[1].trim(), p2 = pm[2].trim();
          if (p2 && isKanaReading(p1)) return { f: front, r: p1, m: p2 };
        }
        return { f: front, r: "", m: back };
      }
      const parts = line.includes("\t") && !line.includes('"') ? line.split("\t") : splitCSVLine(line);
      const f = (parts[0] || "").trim();
      if (!f) return null;
      if (parts.length >= 3) return { f, r: (parts[1] || "").trim(), m: parts.slice(2).join(", ").trim() };
      return { f, r: "", m: (parts[1] || "").trim() };
    }).filter(Boolean);
  },
  toCSV(d, includeRefs = false) {
    const lines = d.cards.map((c) => [c.f, c.r, c.m].map(csvCell).join(", "));
    if (includeRefs && d.refs?.length) {
      const want = new Set(d.refs);
      CARDS.forEach((c) => {
        if (!want.has(c.id)) return;
        const r = c.type === "kanji" ? c.furi : c.type === "phrase" ? c.kana.join("") : c.type === "custom" ? c.reading : c.char;
        lines.push([cardJp(c), r, cardGloss(c)].map(csvCell).join(", "));
      });
    }
    return lines.join("\n");
  },
  toObsidian(d) {
    const slug = deckSlug(d?.name);
    const oneLine = (s) => String(s ?? "").replace(/\r?\n/g, " ").trim();
    const fmt = (front, reading, meaning) => {
      const f = oneLine(front), r = oneLine(reading), m = oneLine(meaning);
      const showR = r && r !== f ? r : "";
      return `${f}::${showR ? showR + " — " : ""}${m}`;
    };
    const lines = (d?.cards || []).map((c) => fmt(c.f, c.r, c.m));
    if (d?.refs?.length) {
      const want = new Set(d.refs);
      CARDS.forEach((c) => {
        if (!want.has(c.id)) return;
        const r = c.type === "kanji" ? c.furi
          : c.type === "custom" ? c.reading : "";
        lines.push(fmt(cardJp(c), r, cardGloss(c)));
      });
    }
    return `#flashcards/jp/custom/${slug}\n\n` + lines.join("\n");
  },
  /* replace a deck's own cards (the CSV editor); what it has collected stays */
  upsert(name, cards) {
    if (BAD_DECK_NAMES.has(name)) return;
    const old = Decks.get(name);
    const oldIds = old ? customIds(old) : [];
    if (old) old.cards = cards; else Decks.list.push({ name, cards, refs: [] });
    const nextDeck = Decks.get(name);
    const nextIds = new Set(customIds(nextDeck));
    pruneCardOrphans(oldIds.filter((id) => !nextIds.has(id)));
    this.commit();
  },
  remove(i) {
    const [removed] = Decks.list.splice(i, 1);
    if (removed) {
      pruneCardOrphans(customIds(removed));
      const sprint = store.getObj(KEYS.sprint);
      if (Object.hasOwn(sprint, removed.name)) {
        delete sprint[removed.name];
        store.set(KEYS.sprint, sprint);
      }
    }
    this.commit();
  },
};
Custom.decks.forEach((d) => { CARDS.push(...Custom.cardsOf(d)); DECK_ORDER.push(d.name); });
/* a deck started from the "add to a deck" menu appears without a reload */
Decks.onChange(() => Decks.list.forEach((d) => { if (!DECK_ORDER.includes(d.name)) DECK_ORDER.push(d.name); }));

/* the cards of a deck: its own, plus any existing cards collected into it */
function deckMembers(name) {
  const own = CARDS.filter((c) => c.deck === name);
  const refs = Decks.get(name)?.refs;
  if (!refs || !refs.length) return own;
  const want = new Set(refs);
  return own.concat(CARDS.filter((c) => want.has(c.id) && c.deck !== name));
}
