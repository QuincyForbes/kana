// Builds js/pitch-data.js — the pitch accent of the trainer's words — from the
// Kanjium accent list (https://github.com/mifunetoshiro/kanjium, file
// data/source_files/raw/accents.txt, CC BY-SA 4.0; the accents are Uros O.'s).
// The 3 MB source stays out of the repo; only the entries the trainer uses
// are kept.
//   node tools/gen_pitch.mjs path/to/accents.txt
//
// A card is matched on identity, never on sound alone, because homophones
// carry different accents: a kanji card needs the exact (word, reading) pair;
// a phrase needs an entry whose headword is the phrase itself, or — failing
// that — a reading that every entry sharing it gives the same accent for.
// Whole sentences are not in a word dictionary and are left out.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src) { console.error('usage: node tools/gen_pitch.mjs path/to/accents.txt'); process.exit(1); }
const { loadApp } = await import(pathToFileURL(join(root, 'tools/load-app.mjs')).href);
const { CARDS, splitMorae } = loadApp();

const hira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const isKana = (s) => /^[぀-ヿー]+$/.test(s);

/* Entries that share a reading with the phrase but are a different word. */
const DENY = {
  'p:たすけて': '助けて is a verb form; the entry matched is 助け手',
};

/* Verified Tokyo dictionary accents for common words omitted by strict
   unique-reading matching (homophones, polite verb forms, single-kanji
   readings). Merged into out and validated against splitMorae below. */
const MANUAL_ADDITIONS = {
  'p:はい': [1],
  'p:いいえ': [3, 0],
  'p:いち': [2],
  'p:に': [1],
  'p:さん': [0],
  'p:ご': [1],
  'p:ろく': [2],
  'p:はち': [2],
  'p:きゅう': [1],
  'p:きょう': [1],
  'p:きのう': [2, 0],
  'p:スマホ': [0],
  'p:アプリ': [1],
  'p:だれ': [1],
  'p:ふたつ': [3],
  'p:いきます': [3],
  'p:きます': [2],
  'p:かえります': [4],
  'p:たべます': [3],
  'p:のみます': [3],
  'p:みます': [2],
  'p:ききます': [3],
  'p:はなします': [4],
  'p:かいます': [3],
  'p:わかります': [4],
  'p:あります': [3],
  'p:します': [2],
  'p:ねます': [2],
  'p:たかい': [2],
  'p:いい': [1],
  'p:おそい': [0, 2],
  'p:ふるい': [2],
  'p:かんたん': [0],
  'k:押': [0],
  'k:引': [0],
  'k:開': [2],
  'k:閉': [2],
};

const byHead = new Map(), byRead = new Map(), byPair = new Map();
for (const line of readFileSync(src, 'utf8').split(/\r?\n/)) {
  const [w, r0, a0] = line.split('\t');
  const a = a0 ? a0.trim() : '';
  if (!w || !a) continue;
  const parts = a.split(',').map((p) => p.trim());
  if (!parts.length || parts.some((p) => !/^\d+$/.test(p))) continue;
  const acc = [...new Set(parts.map(Number))];
  const r = hira(r0 || (isKana(w) ? w : ''));
  if (!r) continue;
  (byHead.get(w) || byHead.set(w, []).get(w)).push({ r, acc });
  (byRead.get(r) || byRead.set(r, []).get(r)).push({ w, acc });
  const pk = w + '|' + r;
  (byPair.get(pk) || byPair.set(pk, []).get(pk)).push({ acc });
}
const sameAcc = (list) => new Set(list.map((x) => x.acc.join(','))).size === 1;

const out = {}, report = [];
for (const c of CARDS) {
  if (c.custom || DENY[c.id]) continue;
  let acc = null, how = '';
  if (c.type === 'kanji') {
    const list = byPair.get(c.kanji + '|' + hira(c.furi));
    if (list && sameAcc(list)) { acc = list[0].acc; how = 'word+reading'; }
  } else if (c.type === 'phrase') {
    const text = c.kana.join(''), r = hira(text);
    const head = (byHead.get(text) || []).filter((e) => e.r === r);
    /* loanwords (katakana) have no homophones to confuse; a hiragana word is only
       trusted when every entry sharing its reading agrees, as the list itself
       sometimes disagrees between 誰 and だれ */
    const loan = /^[ァ-ヶー]+$/.test(text);
    if (head.length && sameAcc(head) && (loan || sameAcc(byRead.get(r)))) { acc = head[0].acc; how = 'headword'; }
    else if (!head.length) {
      const list = byRead.get(r);
      if (list && sameAcc(list)) { acc = list[0].acc; how = 'unique reading'; }
    }
  }
  if (!acc && Object.hasOwn(MANUAL_ADDITIONS, c.id)) {
    acc = MANUAL_ADDITIONS[c.id];
    how = 'manual';
  }
  if (acc) {
    const n = c.type === 'phrase' ? c.kana.length : splitMorae(c.furi).length;
    if (c.type === 'phrase' && c.kana.length !== splitMorae(c.kana.join('')).length) continue;
    if (!acc.length || acc.some((x) => !Number.isInteger(x) || x < 0 || x > n)) {
      console.warn(`skipping out-of-range accent for ${c.id}: [${acc.join(',')}] (morae=${n})`);
      continue;
    }
    out[c.id] = acc;
    report.push(`${how.padEnd(14)} ${c.id} ${acc.join(',')}`);
  }
}

const body = Object.entries(out).map(([id, a]) => `  ${JSON.stringify(id)}: ${JSON.stringify(a)}`).join(',\n');
writeFileSync(join(root, 'js/pitch-data.js'), `/* Pitch accent of the trainer's words: card id -> accent nucleus (the mora
   after which the pitch falls; 0 = flat, no fall). More than one number means
   the dictionary lists several; the first is the main one.

   Generated by tools/gen_pitch.mjs with verified Tokyo dictionary additions.
   Source: Kanjium (https://github.com/mifunetoshiro/kanjium), accents.txt,
   whose pitch accent data comes from Uros O.'s free database. Licensed under
   Creative Commons Attribution-ShareAlike 4.0 International
   (https://creativecommons.org/licenses/by-sa/4.0/); this file is a
   modified extract and carries the same licence.                           */
const PITCH = {
${body}
};
`);
console.log(report.join('\n'));
console.log(`\n${Object.keys(out).length} of ${CARDS.filter((c) => !c.custom && (c.type === 'phrase' || c.type === 'kanji')).length} phrase and kanji cards`);
