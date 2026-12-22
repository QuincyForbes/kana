// Content checks — the Japanese itself can't be unit-tested, but everything
// mechanical about it can: every reading agrees with its kana, particles and
// modifiers are marked where they should be, and every character has its
// audio, strokes, mnemonic, sketch and example words.
//   node tools/test-content.mjs
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadApp, checker } from './load-app.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const { DATA, KANJI, CARDS, DECK_ORDER, RESERVED_DECKS, kanaToRomaji, spokenRom, PITCH, PHRASE_KANJI, PHRASE_CLOZE, DIALOGUES, esc, kataToHira, splitMorae } = loadApp();
const { GOJU, DAKU, YOON, EXTRA, KANA_INFO, TRICKY } =
  new Function('"use strict";\n' + read('js/kana-data.js') + '\n;\nreturn { GOJU, DAKU, YOON, EXTRA, KANA_INFO, TRICKY };')();
const { ROM2KANA } = new Function('"use strict";\n' + [read('js/kana-data.js'), read('js/guide-data.js'), 'return { ROM2KANA };'].join('\n;\n'))();
const { WORDS, PAIRS } = new Function('"use strict";\n' + read('js/guide-words.js') + '\n;\nreturn { WORDS, PAIRS };')();
const STROKES = new Function('"use strict";\n' + read('js/strokes.js') + '\n;\nreturn STROKES;')();
const SHAPES = new Function('"use strict";\n' + read('js/guide-shapes.js') + '\n;\nreturn SHAPES;')();
const Conj = new Function('esc', 'kataToHira', '"use strict";\n' + read('js/guide-conj.js') + '\n;\nreturn Conj;')(esc, kataToHira);
const { is, done } = checker();
const none = (list, label) => is(list, [], label);

const cells = [GOJU, DAKU, YOON].flatMap((rows) => rows.flatMap(([, row]) => row.filter(Boolean)));
const K2R = Object.fromEntries([...cells.flatMap(([h, k, r]) => [[h, r], [k, r]]), ...EXTRA]);
const base = GOJU.flatMap(([, row]) => row.filter(Boolean));
const keyOf = ([h, , r]) => (h === 'を' ? 'wo' : r); /* the guide keys the particle as wo */
/* compare romaji ignoring how a long vowel is spelt (ō / ou / oo) */
const loose = (s) => s.toLowerCase().replace(/[āâ]/g, 'a').replace(/[īî]/g, 'i').replace(/[ūû]/g, 'u')
  .replace(/[ēê]/g, 'e').replace(/[ōô]/g, 'o').replace(/ou/g, 'o').replace(/([aeiou])\1+/g, '$1');

/* ---- phrases: one romaji per kana box, and each agrees with the chart ---- */
const phrases = DATA.flatMap(([deck, , rows]) => rows.map(([kana, rom, mean]) => ({ deck, kana, rom, mean, text: kana.join('') })));
none(phrases.filter((p) => p.kana.length !== p.rom.length).map((p) => p.text), 'every phrase has one reading per kana box');
none(phrases.flatMap((p) => p.kana.flatMap((k, i) => {
  const r = p.rom[i];
  if (r === '~') return /^[っッー]$/.test(k) ? [] : [`${p.text}: ~ on ${k}`];
  if (r.startsWith('*')) return ({ は: '*wa', へ: '*e', を: '*o' })[k] === r ? [] : [`${p.text}: ${k} marked ${r}`];
  return K2R[k] === r ? [] : [`${p.text}: ${k} read ${r}, chart says ${K2R[k]}`];
})), 'each box reads as the chart says; particles are は→wa へ→e を→o; ~ only on っ and ー');
none(phrases.filter((p) => p.kana.some((k, i) => k === 'を' && p.rom[i] !== '*o')).map((p) => p.text), 'を is always marked as the particle');
none(phrases.filter((p) => !p.mean || !p.mean.trim()).map((p) => p.text), 'every phrase has a meaning');
is(new Set(phrases.map((p) => p.text)).size, phrases.length, 'no phrase appears twice');
none(phrases.filter((p) => /[^a-z]/.test(spokenRom(p))).map((p) => p.text), 'spoken romaji is plain letters');

/* ---- kanji, example words, minimal pairs: romaji agrees with the kana ---- */
none(KANJI.filter(([, furi, rom]) => loose(rom) !== loose(kanaToRomaji(furi) || '')).map((k) => k[0]), 'kanji romaji matches the furigana');
none(Object.values(WORDS).flat().filter(([w, r]) => loose(r) !== loose(kanaToRomaji(w) || '')).map((w) => w[0]), 'example-word romaji matches the kana');
none(PAIRS.flat().filter(([w, r]) => r !== kanaToRomaji(w)).map((w) => w[0]), 'minimal-pair romaji matches the kana');
none(PAIRS.filter(([a, b]) => loose(a[1]) !== loose(b[1].replace(/([kstp])\1/, '$1'))).map((p) => p[0][0]), 'each minimal pair differs only in length');
none(Object.entries(WORDS).flatMap(([key, list]) => {
  const h = (base.find((c) => keyOf(c) === key) || [])[0];
  return list.filter(([w]) => !w.includes(h)).map(([w]) => `${key}: ${w}`);
}), 'each example word contains the character it illustrates');

/* ---- every base character has its full set of teaching material ---- */
none(base.filter((c) => !KANA_INFO[keyOf(c)]?.mh || !KANA_INFO[keyOf(c)]?.mk).map((c) => c[0]), 'a mnemonic for both scripts');
none(base.filter((c) => !SHAPES[keyOf(c)]?.h || !SHAPES[keyOf(c)]?.k).map((c) => c[0]), 'a sketch for both scripts');
none(base.flatMap(([h, k]) => [h, k]).filter((g) => !STROKES[g]?.length), 'stroke order for both scripts');
none(base.filter((c) => keyOf(c) !== 'wo' && (WORDS[keyOf(c)] || []).length < 2).map((c) => c[0]), 'two example words (を is only ever a particle)');
none(TRICKY.flatMap((t) => t.g).filter((g) => !K2R[g]), 'look-alike pairs are real characters');
none(TRICKY.filter((t) => t.g.some((g, i) => K2R[g] !== t.l[i])).map((t) => t.g.join('')), 'look-alike labels match the chart');

/* ---- audio: a clip in both voices for everything with a recorded reading ---- */
const want = new Set([...cells.map((c) => c[0]), ...EXTRA.map((e) => e[0]), ...phrases.map((p) => p.text),
  ...KANJI.map((k) => k[1]), ...Object.values(WORDS).flat().map((w) => w[0]), ...PAIRS.flat().map((w) => w[0]),
  ...DIALOGUES.flatMap((d) => d.lines.map((l) => l[2]))]);
const listed = new Set(JSON.parse(read('tools/texts.json')));
is([[...want].filter((t) => !listed.has(t)), [...listed].filter((t) => !want.has(t))], [[], []], 'tools/texts.json is exactly what the app speaks');
for (const dir of ['audio/ja', 'audio/ja-m']) {
  const entries = readdirSync(join(root, dir));
  none(entries.filter((f) => !f.endsWith('.mp3')), `${dir} contains only .mp3 files`);
  const onDisk = new Set(entries.filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4).normalize('NFC')));
  none([...listed].filter((t) => { const f = join(root, dir, t + '.mp3'); return !onDisk.has(t) || !existsSync(f) || statSync(f).size < 500; }), `${dir} has a clip for every text in texts.json`);
  none([...onDisk].filter((t) => !listed.has(t)), `${dir} has no orphaned audio clips`);
}

/* ---- pitch accent: only real cards, and an accent that fits the word ---- */
const byId = new Map(CARDS.map((c) => [c.id, c]));
none(Object.keys(PITCH).filter((id) => !['phrase', 'kanji'].includes(byId.get(id)?.type) || byId.get(id).custom), 'every pitch entry belongs to a built-in phrase or kanji card');
none(Object.entries(PITCH).filter(([id, a]) => {
  const c = byId.get(id), n = c.type === 'phrase' ? c.kana.length : splitMorae(c.furi).length;
  return !a.length || a.some((x) => !Number.isInteger(x) || x < 0 || x > n);
}).map(([id]) => id), 'every accent falls within its word (0 = flat, else a mora of it)');
none(Object.keys(PITCH).filter((id) => byId.get(id).type === 'phrase' && byId.get(id).kana.length !== splitMorae(byId.get(id).kana.join('')).length), 'a phrase with a pitch has one box per mora');
is(Object.keys(PITCH).length > 80, true, 'the accent list covers the common words');
is([PITCH['p:おはよう'], PITCH['p:ありがとう'], PITCH['k:水']], [[0], [2], [0]], 'spot checks against the dictionary: おはよう flat, ありがとう falls after り, 水 flat');

/* ---- phrase kanji + furigana: every entry matches a real phrase and its exact kana ---- */
none(Object.keys(PHRASE_KANJI).filter((id) => byId.get(id)?.type !== 'phrase' || byId.get(id).custom), 'every PHRASE_KANJI entry belongs to a built-in phrase');
none(Object.entries(PHRASE_KANJI).filter(([id, segs]) =>
  !Array.isArray(segs) || !segs.length || segs.some((s) =>
    !Array.isArray(s) || (s.length !== 1 && s.length !== 2) || s.some((x) => typeof x !== 'string' || !x.length)
  )
).map(([id]) => id), 'every PHRASE_KANJI segment has arity 1 or 2 with non-empty strings');
none(Object.entries(PHRASE_KANJI).filter(([id, segs]) => {
  const c = byId.get(id);
  return !c || segs.map((s) => s[1] || s[0]).join('') !== c.kana.join('');
}).map(([id]) => id), 'every PHRASE_KANJI reading matches the phrase kana exactly');

/* ---- phrase cloze: every entry points to the exact particle box in a real phrase ---- */
const CLOZE_POOL = ['は', 'が', 'を', 'に', 'で', 'の', 'も'];
none(Object.keys(PHRASE_CLOZE).filter((id) => byId.get(id)?.type !== 'phrase' || byId.get(id).custom), 'every PHRASE_CLOZE entry belongs to a built-in phrase');
none(Object.entries(PHRASE_CLOZE).filter(([id, [idx, part, hint, ban = []]]) => {
  const c = byId.get(id);
  const distractors = CLOZE_POOL.filter((p) => p !== part && !ban.includes(p));
  return !c || c.kana[idx] !== part || !hint || !hint.trim() || distractors.length < 3;
}).map(([id]) => id), 'every PHRASE_CLOZE index matches the exact particle and has >=3 unambiguous distractors');

/* ---- mini-dialogues: structure + recorded clips in both voices ---- */
is(DIALOGUES.length >= 10, true, `DIALOGUES has at least 10 graded scenes (${DIALOGUES.length})`);
none(DIALOGUES.filter((d) => ![1, 2, 3].includes(d.level)).map((d) => `${d.id}:${d.level}`),
  'every DIALOGUES scene has level in [1, 2, 3]');
is(new Set(DIALOGUES.map((d) => d.id)).size, DIALOGUES.length, 'DIALOGUES ids are unique');
none(DIALOGUES.filter((d) => !d.id || !Array.isArray(d.opts) || !Number.isInteger(d.ans) || d.ans < 0 || d.ans >= d.opts.length).map((d) => d.id),
  'every DIALOGUES entry has a valid answer index');
none(DIALOGUES.flatMap((d) => d.lines.filter((l) => l[0] !== 'f' && l[0] !== 'm').map((l) => `${d.id}:${l[0]}`)),
  'every DIALOGUES line uses voice f or m');
none(DIALOGUES.flatMap((d) => d.lines.map((l) => l[2])).filter((t) => !listed.has(t)), 'every dialogue line has a recorded audio clip');

/* ---- guide.html play buttons & conjugation drill ---- */
{
  const guideHtml = read('guide.html');
  const plays = [...guideHtml.matchAll(/data-play="([^"]+)"/g)].map((m) => m[1]);
  const playWords = [...guideHtml.matchAll(/data-play-word="([^"]+)"/g)].map((m) => m[1]);
  is(plays.length > 0 && playWords.length > 0, true, 'guide.html has data-play and data-play-word buttons');
  none(plays.filter((k) => !Object.hasOwn(ROM2KANA, k)), 'every guide.html data-play exists in ROM2KANA');
  none(playWords.filter((w) => !listed.has(w)), 'every guide.html data-play-word exists in tools/texts.json');

  const oishiiPast = Conj.POOL.find((x) => x.base === 'おいしい' && x.target.startsWith('polite past ('));
  const oishiiNeg = Conj.POOL.find((x) => x.base === 'おいしい' && x.target.startsWith('polite negative'));
  const tabePast = Conj.POOL.find((x) => x.base === 'たべます' && x.target === 'past');
  const tabeNeg = Conj.POOL.find((x) => x.base === 'たべます' && x.target === 'negative');
  const kireiNeg = Conj.POOL.find((x) => x.base === 'きれい' && x.target.startsWith('polite negative'));
  const kaeruTe = Conj.POOL.find((x) => x.base === 'かえる' && x.target === 'て-form');
  const hashiruTe = Conj.POOL.find((x) => x.base === 'はしる' && x.target === 'て-form');
  const ikuTe = Conj.POOL.find((x) => x.base === 'いく' && x.target === 'て-form');
  const kuruTe = Conj.POOL.find((x) => x.base === 'くる' && x.target === 'て-form');
  const kuruNai = Conj.POOL.find((x) => x.base === 'くる' && x.target === 'plain negative (ない)');
  const iiPast = Conj.POOL.find((x) => x.base === 'いい' && x.target.startsWith('polite past ('));
  none(Conj.POOL.filter((x) => x.cat === 'adj' && !x.target.includes('polite')).map((x) => `${x.base}:${x.target}`),
    'every guide-conj adjective target explicitly specifies polite');
  is(Conj.RECORDED.has('しりません'), true, 'guide-conj RECORDED includes しりません');
  none([...Conj.RECORDED].filter((w) => !listed.has(w)), 'every guide-conj RECORDED form exists in tools/texts.json');
  is(Conj.matches('oishiikattadesu', oishiiPast), false, 'guide-conj rejects *oishiikattadesu');
  is(Conj.matches('oishiikunaidesu', oishiiNeg), false, 'guide-conj rejects *oishiikunaidesu');
  is(Conj.matches('oishikattadesu', oishiiPast), true, 'guide-conj accepts oishikattadesu');
  is(Conj.matches('美味しかったです', oishiiPast), true, 'guide-conj accepts kanji 美味しかったです');
  is(Conj.matches('おいしくありません', oishiiNeg), true, 'guide-conj accepts polite おいしくありません');
  is(Conj.matches('食べました', tabePast), true, 'guide-conj accepts kanji 食べました');
  is(Conj.matches('tabemasenn', tabeNeg), true, 'guide-conj accepts IME nn (tabemasenn)');
  is(Conj.matches('kirei dewa arimasen', kireiNeg), true, 'guide-conj accepts kirei dewa arimasen');
  is([kaeruTe?.kana, Conj.matches('かえって', kaeruTe), Conj.matches('かえて', kaeruTe)],
     ['かえって', true, false], 'guide-conj deceptive godan かえる -> かえって');
  is([hashiruTe?.kana, Conj.matches('はしって', hashiruTe), Conj.matches('はして', hashiruTe)],
     ['はしって', true, false], 'guide-conj deceptive godan はしる -> はしって');
  is([ikuTe?.kana, Conj.matches('いって', ikuTe), Conj.matches('いいて', ikuTe)],
     ['いって', true, false], 'guide-conj irregular いく -> いって');
  is([kuruTe?.kana, kuruNai?.kana, Conj.matches('こない', kuruNai), Conj.matches('きない', kuruNai)],
     ['きて', 'こない', true, false], 'guide-conj irregular くる -> きて & こない');
  is([iiPast?.kana, Conj.matches('よかったです', iiPast), Conj.matches('いかったです', iiPast)],
     ['よかったです', true, false], 'guide-conj irregular いい -> よかったです');
  is([kireiNeg?.kana, Conj.matches('きれいじゃないです', kireiNeg), Conj.matches('きれくないです', kireiNeg)],
     ['きれいじゃないです', true, false], 'guide-conj deceptive な-adj きれい -> きれいじゃないです');

  const guideJs = read('js/guide.js');
  const resMatch = guideJs.match(/const GUIDE_RESERVED_DECKS = (\[[\s\S]*?\]);/);
  const guideReserved = resMatch ? new Function('return ' + resMatch[1])() : [];
  none(DECK_ORDER.filter((d) => !guideReserved.includes(d)), 'GUIDE_RESERVED_DECKS covers every built-in DECK_ORDER deck');
  none(RESERVED_DECKS.filter((d) => !guideReserved.includes(d)), 'GUIDE_RESERVED_DECKS covers every built-in RESERVED_DECKS entry');

  const pitchMatch = guideJs.match(/const PITCH_CURATED = (\[[\s\S]*?\]);/);
  const pitchCurated = pitchMatch ? new Function('return ' + pitchMatch[1])() : [];
  is(pitchCurated.length, 30, 'PITCH_CURATED has all 30 HVPT pitch words');
  none(pitchCurated.filter(([id]) => !Array.isArray(PITCH[id]) || !PITCH[id].length).map(([id]) => id),
    'every PITCH_CURATED word exists in PITCH');
  none(pitchCurated.filter(([, kana]) => !listed.has(kana)).map(([, kana]) => kana),
    'every PITCH_CURATED word exists in tools/texts.json');
}

/* ---- index.html milestone totals match CARDS ---- */
{
  const idxHtml = read('index.html');
  const stageNums = [...idxHtml.matchAll(/stageStats\([^,]+,\s*(\d+)\)/g)].map((m) => Number(m[1]));
  const cardCounts = [
    CARDS.filter((c) => c.id.startsWith('hg-')).length,
    CARDS.filter((c) => c.id.startsWith('kt-') || c.id.startsWith('kx-')).length,
    CARDS.filter((c) => c.id.startsWith('p:')).length,
    CARDS.filter((c) => c.id.startsWith('k:')).length,
  ];
  is(stageNums, cardCounts, 'index.html milestone totals match CARDS counts (104, 120, 255, 30)');
}

/* ---- cache-bust versions & local js/css assets across all HTML files and sw.js ---- */
{
  const swMatch = read('sw.js').match(/const VERSION = (\d+);/);
  is(!!swMatch, true, 'sw.js declares const VERSION = N;');
  const ver = swMatch ? swMatch[1] : '';
  const htmlFiles = readdirSync(root).filter((f) => f.endsWith('.html')).sort();
  is(htmlFiles.length >= 5, true, 'all site HTML files discovered');
  const badTags = [];
  const missingFiles = [];
  for (const f of htmlFiles) {
    const src = read(f);
    const tags = [...src.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
    if (!tags.length) badTags.push(`${f}: no local js/css tags`);
    for (const url of tags) {
      const m = url.match(/^((?:js|css)\/[^?]+)\?v=(\d+)$/);
      if (!m) { badTags.push(`${f}: unversioned ${url}`); continue; }
      if (m[2] !== ver) badTags.push(`${f}: ${url} != ?v=${ver}`);
      if (!existsSync(join(root, m[1]))) missingFiles.push(`${f}: missing ${m[1]}`);
    }
  }
  none(badTags, `all HTML js/css tags carry ?v=${ver} matching sw.js`);
  none(missingFiles, 'every referenced js/css file exists on disk');
}

/* ---- cards ---- */
is(CARDS.length, 2 * cells.length + EXTRA.length + phrases.length + KANJI.length, 'one card per character, phrase and kanji');

done();
