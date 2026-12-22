// Tests for the trainer's number converter, the FSRS scheduling step, and the
// storage helpers (record validation, id migration, custom-deck ids).
//   node tools/test-trainer.mjs
import { loadApp, fakeStorage, checker } from './load-app.mjs';

const { CONFIG, FSRS, levelOf, numToRomaji, numNorm, nextRecord, practiceRecord, cleanProg, cleanDays, cleanNotes,
        mergeProg, mergeDays, mergeNotes, cleanSuspend, cleanBury, migrateIds, streakOf, ymd,
        customIds, cleanDecks, kanaToRomaji, LEGACY_IDS, pitchPattern, pitchLabel, Decks, Custom,
        esc, kataToHira, splitMorae, AudioKit } = loadApp();
const { is, done } = checker();

/* number readings, including the irregulars */
is(numToRomaji(1), 'ichi', '1');
is(numToRomaji(10), 'juu', '10 is bare juu');
is(numToRomaji(11), 'juuichi', '11');
is(numToRomaji(100), 'hyaku', '100 is bare hyaku');
is(numToRomaji(300), 'sanbyaku', '300 irregular');
is(numToRomaji(600), 'roppyaku', '600 irregular');
is(numToRomaji(800), 'happyaku', '800 irregular');
is(numToRomaji(1000), 'sen', '1000 is bare sen');
is(numToRomaji(3000), 'sanzen', '3000 irregular');
is(numToRomaji(8000), 'hassen', '8000 irregular');
is(numToRomaji(10000), 'ichiman', '10000 keeps ichi');
is(numToRomaji(8766), 'hassennanahyakurokujuuroku', '8766 compound');
is(numToRomaji(30000), 'sanman', '30000');
is(numNorm('juu ichi'), numNorm('juuichi'), 'spacing ignored');
is(numNorm('kyuu'), numNorm('kyu'), 'long vowel lenient');

/* ---- scheduler: FSRS-4.5 ---- */
const T = 1_700_000_000_000, DAYMS = 864e5;
const topBox = CONFIG.levels.length - 1;
is([FSRS.retrievability(10, 10).toFixed(4), FSRS.interval(10).toFixed(4)], ['0.9000', '10.0000'],
   'stability is the interval at which recall is 90%');
is([0, 0.5, 1, 2, 3, 6, 7, 20, 21, 44, 45, 365].map(levelOf), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5], 'display levels by interval');

const fresh = nextRecord(null, true, T);
is([fresh.st, fresh.df], [CONFIG.w[2], CONFIG.w[4]], 'first "got it": the published initial stability and difficulty');
is([fresh.iv, fresh.d, fresh.b], [4, T + 4 * DAYMS, 2], 'known on sight comes back in 4 days');
is([fresh.s, fresh.l, fresh.lr], [1, 0, T], 'seen count, lapses and review time are recorded');

const firstMiss = nextRecord(null, false, T);
is([firstMiss.st, firstMiss.b, firstMiss.l, firstMiss.d], [CONFIG.w[0], 0, 1, T + CONFIG.againDelay],
   'a first miss is relearned within minutes');
const relearned = nextRecord(firstMiss, true, T + 3 * 60e3);
is([relearned.iv, relearned.b], [1, 1], 'learned today, back tomorrow');

/* on-time reviews: the curve from the published parameters */
const path = (from, n) => { const ivs = [from.iv]; let r = from; for (let i = 0; i < n; i++) { r = nextRecord(r, true, r.d); ivs.push(r.iv); } return [ivs, r]; };
const [easy, mature] = path(fresh, 5);
is(easy, [4, 15, 49, 146, 365, 365], 'known on sight: 4, 15, 49, 146 days, then the yearly cap');
is(path(relearned, 6)[0], [1, 2, 6, 16, 39, 89, 194], 'a card that started with a miss climbs more slowly');
is(mature.b, topBox, 'long intervals sit at the top level');

/* timing matters: recalling something late is stronger evidence than on time */
const onTime = nextRecord(fresh, true, fresh.d), late = nextRecord(fresh, true, fresh.d + 10 * DAYMS);
is(late.st > onTime.st, true, 'a late success earns more stability than an on-time one');

/* lapses */
const m3 = path(fresh, 2)[1];
const lapse = nextRecord(m3, false, m3.d);
is([lapse.b, lapse.l, lapse.iv, lapse.d], [0, 1, 0, m3.d + CONFIG.againDelay], 'a miss drops to level 0 and comes back in minutes');
is([lapse.st < m3.st, lapse.df > m3.df], [true, true], 'forgetting shrinks stability and raises difficulty');
const back = nextRecord(lapse, true, lapse.d + 60e3);
is(back.iv >= 1 && back.iv < m3.iv, true, 'after relearning, the next gap is shorter than before the lapse');
let worst = firstMiss;
for (let i = 0; i < 25; i++) worst = nextRecord(worst, false, worst.d);
is([worst.df, worst.st >= 0.1], [10, true], 'difficulty tops out at 10; stability keeps a floor');

/* records written before FSRS (a Leitner box, maybe an ease factor) carry over */
const oldBox = nextRecord({ b: 3, d: T, s: 4, l: 0 }, true, T);
is([oldBox.st > 7, oldBox.iv > 7, oldBox.lr], [true, true, T], 'a box-3 card is read as 7 days of stability and grows from there');
const oldEase = nextRecord({ b: 5, d: T, s: 9, l: 0, e: 2.5, iv: 300 }, true, T);
is([oldEase.iv, 'e' in oldEase], [CONFIG.maxIntervalDays, false], 'an eased record keeps its interval (capped) and drops the ease field');
is(nextRecord({ b: 4, d: T, s: 6, l: 3 }, true, T).df > oldBox.df, true, 'past lapses count toward difficulty');

/* learn-then-test: a first hit after an introduction comes back tomorrow */
const taught = nextRecord(null, true, T, true);
is([taught.iv, taught.b, taught.st], [1, 1, CONFIG.w[2]], 'learned today: one day, same starting stability');
is(path(taught, 4)[0], [1, 7, 25, 79, 224], '…then the curve picks up from there');
is(nextRecord(null, false, T, true).d, T + CONFIG.againDelay, 'a miss after an introduction is relearned as usual');
is(nextRecord(fresh, true, fresh.d, true).iv, onTime.iv, 'the flag only matters for a first grade');

const input = { b: 2, d: 5, s: 3, l: 0 };
nextRecord(input, true, T);
is(input, { b: 2, d: 5, s: 3, l: 0 }, 'nextRecord does not mutate its input');

/* practice grades (sprint, lapse drill) never run ahead of the schedule */
is(practiceRecord(undefined, true, T), undefined, 'practice hit leaves an unseen card unseen');
is(practiceRecord(undefined, false, T), undefined, 'practice miss leaves an unseen card unseen');
const notDue = { b: 2, d: T + 5000, s: 3, l: 0 };
is(practiceRecord(notDue, true, T) === notDue, true, 'practice hit on a not-yet-due card changes nothing');
is(practiceRecord({ b: 2, d: T - 1, s: 3, l: 0 }, true, T).b, 3, 'practice hit on a due card is a real review');
const pMiss = practiceRecord(notDue, false, T);
is([pMiss.b, pMiss.l], [0, 1], 'practice miss on a seen card still lapses it');
let rec;
for (let i = 0; i < 40; i++) rec = practiceRecord(rec, true, T);
is(rec, undefined, '40 sprint hits on an unseen card introduce nothing');

/* streak */
const day = (back) => { const d = new Date(2026, 4, 20); d.setDate(d.getDate() - back); return ymd(d); };
const today = new Date(2026, 4, 20);
is(streakOf({}, today), 0, 'no history, no streak');
is(streakOf({ [day(0)]: 3, [day(1)]: 1, [day(2)]: 9 }, today), 3, 'streak counts back from today');
is(streakOf({ [day(1)]: 1, [day(2)]: 9 }, today), 2, 'an unfinished today does not break the streak');
is(streakOf({ [day(2)]: 9 }, today), 0, 'a skipped day breaks it');

/* record validation (imports, storage) */
is(cleanProg(null), null, 'null is not a record map');
is(cleanProg([1, 2]), null, 'an array is not a record map');
is(cleanProg('x'), null, 'a string is not a record map');
is(cleanProg({ a: { b: 2, d: 5, s: 3, l: 1 }, bad: 7, worse: { b: 'x', d: 1 }, none: null }),
   { a: { b: 2, d: 5, s: 3, l: 1 } }, 'malformed records are dropped, good ones kept');
const sorted = (o) => Object.fromEntries(Object.entries(o).sort());
is(sorted(cleanProg({ a: fresh }).a), sorted(fresh), 'an FSRS record survives validation whole');
is(cleanProg({ a: { b: 1, d: 5, st: 3, df: 99, lr: 1, e: 2.5 } }).a, { b: 1, d: 5, s: 1, l: 0, st: 3, df: 10, lr: 1 },
   'difficulty is clamped and the old ease field is dropped');
is(cleanProg({ a: { b: 99, d: 5 } }).a, { b: topBox, d: 5, s: 1, l: 0 }, 'box clamps, missing counters default');

/* id migration */
const [moved, changed] = migrateIds({ s0r2: { b: 1 }, 'hg-あ': { b: 2 }, k0: { b: 3 } }, LEGACY_IDS);
is(changed, true, 'legacy ids are detected');
is(Object.keys(moved).sort(), ['hg-あ', 'k:出口', 'p:こんにちは'], 'positional ids become content ids');
is(migrateIds({ 'p:こんにちは': { b: 5 }, s0r2: { b: 1 } }, LEGACY_IDS)[0], { 'p:こんにちは': { b: 5 } },
   'a record already under the new id wins');
is(migrateIds({ 'hg-あ': { b: 2 } }, LEGACY_IDS)[1], false, 'nothing to migrate, nothing changed');
is(migrateIds({ constructor: { b: 1 } }, LEGACY_IDS)[0], { constructor: { b: 1 } }, 'prototype names pass through');
const targets = Object.values(LEGACY_IDS);
is([targets.length, new Set(targets).size], [273, 273], 'legacy table: 273 ids, no two share a target');

/* custom decks */
is(customIds({ name: 'D', cards: [{ f: '水' }, { f: '日' }, { f: '水' }, { f: 'constructor' }] }),
   ['c:D:水', 'c:D:日', 'c:D:水#2', 'c:D:constructor'], 'ids follow the front text; repeats are numbered');
is(cleanDecks('nope'), [], 'non-array storage yields no decks');
is(cleanDecks([{ name: ' A ', cards: [{ f: ' x ', m: 'y' }, { r: 'no front' }, null] }, { name: '', cards: [] }, { cards: 3 }, null]),
   [{ name: 'A', cards: [{ f: 'x', r: '', m: 'y' }], refs: [] }], 'malformed decks and cards are dropped, fields trimmed');
is(cleanDecks([{ name: 'B', cards: [], refs: ['hg-あ', ' k:出口 ', 'hg-あ', 7, ''] }]),
   [{ name: 'B', cards: [], refs: ['hg-あ', 'k:出口'] }], 'a deck of collected cards is kept; refs are trimmed and de-duplicated');
is(cleanDecks([{ name: 'Hiragana', cards: [{ f: 'x' }] }, { name: 'Mine', cards: [{ f: 'y' }] }, { name: 'Mine', cards: [{ f: 'z' }] }], ['Hiragana'])
     .map((d) => d.name), ['Hiragana (2)', 'Mine', 'Mine (2)'], 'a taken name is suffixed, never merged');

/* kana -> romaji converter (drives typed answers for custom decks) */
is(kanaToRomaji('はしる'), 'hashiru', 'plain kana');
is(kanaToRomaji('きゃく'), 'kyaku', 'yoon combo');
is(kanaToRomaji('がっこう'), 'gakkou', 'small tsu doubles');
is(kanaToRomaji('ざっし'), 'zasshi', 'small tsu before digraph');
is(kanaToRomaji('コーヒー'), 'koohii', 'long-vowel bar');
is(kanaToRomaji('ニュース'), 'nyuusu', 'katakana combo + bar');
is(kanaToRomaji('走る'), null, 'kanji returns null (flip-grade fallback)');

/* pitch contours: low-high-high.. then low after the fall; heiban never falls */
const shape = (a, n) => pitchPattern(a, n).map((m) => (m.hi ? 'H' : 'L') + (m.drop ? '↓' : '')).join('');
is([shape(0, 4), shape(1, 4), shape(2, 4), shape(3, 4), shape(4, 4)], ['LHHH', 'H↓LLL', 'LH↓LL', 'LHH↓L', 'LHHH↓'], 'accent number to high/low pattern');
is([shape(0, 1), shape(1, 1), shape(1, 2)], ['L', 'H↓', 'H↓L'], 'one- and two-mora words');
is([pitchLabel(0), pitchLabel(1), pitchLabel(3), pitchLabel(3, 3)],
   ['heiban — rises then stays high (no drop)', 'falls after the first mora', 'falls after mora 3', 'tail-high (odaka) — drops on a following particle'], 'labels');

/* cleanProg & cleanDays ignore prototype-polluting or malformed keys */
{
  const parsed = JSON.parse('{"__proto__":{"b":1,"d":1},"constructor":{"b":1,"d":1},"hg-あ":{"b":1,"d":1}}');
  const cleaned = cleanProg(parsed);
  is(Object.keys(cleaned), ['hg-あ'], 'cleanProg drops __proto__ and constructor keys');
  is(Object.getPrototypeOf(cleaned), null, 'cleanProg returns a null-prototype map');
  const clamped = cleanProg({ a: { b: 2, d: 5, s: -3, l: -7, iv: -2, st: 999999, df: 5, lr: 1 } }).a;
  is([clamped.s, clamped.l, clamped.iv, clamped.st], [0, 0, 0, 36500], 'cleanProg clamps negative s/l/iv and huge stability');
  is(cleanDays({ '2026-08-15': 12, 'bad': 5, '2026-08-16': 0, '2026-08-17': 'x' }), { '2026-08-15': 12 }, 'cleanDays keeps valid dates with positive counts');
  const notes = cleanNotes(JSON.parse('{"__proto__":"x","hg-あ":"  looks like an apple  ","empty":"   ","num":5}'));
  is(Object.keys(notes), ['hg-あ'], 'cleanNotes keeps trimmed strings and drops __proto__/empty');
  is(notes['hg-あ'], 'looks like an apple', 'cleanNotes trims note text');
  is(Object.getPrototypeOf(migrateIds({ 'hg-あ': { b: 1 } }, LEGACY_IDS)[0]), null, 'migrateIds returns a null-prototype map');
}

/* 4-grade FSRS: Hard < Good < Easy stability and intervals */
{
  const now = Date.UTC(2026, 7, 15);
  const hard = nextRecord(null, 2, now);
  const good = nextRecord(null, 3, now);
  const easy = nextRecord(null, 4, now);
  is(hard.st < good.st && good.st < easy.st, true, '4-grade initial stability orders Hard < Good < Easy');
  is(hard.iv <= good.iv && good.iv < easy.iv, true, '4-grade initial intervals order Hard <= Good < Easy');
  const due = good.d;
  const rHard = nextRecord(good, 2, due);
  const rGood = nextRecord(good, 3, due);
  const rEasy = nextRecord(good, 4, due);
  is(rHard.st < rGood.st && rGood.st < rEasy.st, true, '4-grade review stability orders Hard < Good < Easy');

  /* intra-session relearning: repeat misses do not compound lapses; graduation distinguishes Hard < Good < Easy */
  const lapsed = nextRecord(rGood, 1, rGood.d);
  const repeatMiss = nextRecord(lapsed, 1, lapsed.d + 30e3);
  is([repeatMiss.l, repeatMiss.st, repeatMiss.df > lapsed.df], [lapsed.l, lapsed.st, true],
     'intra-session repeat miss does not compound lapses or crush stability');
  const gHard = nextRecord(lapsed, 2, lapsed.d + 30e3);
  const gGood = nextRecord(lapsed, 3, lapsed.d + 30e3);
  const gEasy = nextRecord(lapsed, 4, lapsed.d + 30e3);
  is(gHard.st < gGood.st && gGood.st < gEasy.st && gHard.iv >= 1, true,
     'intra-session graduation orders Hard < Good < Easy stability');

  /* practiceRecord graduates a lapsed/relearning card even when its 2-min delay hasn't elapsed */
  const relearnFuture = { ...lapsed, d: now + 60e3 };
  const practiced = practiceRecord(relearnFuture, true, now);
  is(practiced !== relearnFuture && practiced.iv >= 1 && practiced.b >= 1, true,
     'practiceRecord graduates a relearning card (iv === 0, d > now)');
}

/* store.getObj() safely rejects arrays, primitives, and malformed JSON */
{
  const { store } = loadApp({ storage: fakeStorage({
    arr: '[1,2]', num: '42', str: '"hi"', nil: 'null', bad: '{oops', ok: '{"a":1}',
  }) });
  is([store.getObj('missing'), store.getObj('arr'), store.getObj('num'), store.getObj('str'), store.getObj('nil'), store.getObj('bad'), store.getObj('ok')],
     [{}, {}, {}, {}, {}, {}, { a: 1 }], 'store.getObj returns {} for non-objects and parses plain objects');
}

/* Decks: blocks prototype names, distinguishes homographs by meaning */
{
  is(cleanDecks([{ name: '__proto__', cards: [{ f: 'a' }] }, { name: 'constructor', cards: [{ f: 'b' }] }, { name: 'prototype', cards: [{ f: 'c' }] }]),
     [], 'cleanDecks rejects prototype-polluting deck names');
  is([Decks.create('__proto__'), Decks.create('constructor'), Decks.create('prototype')], [null, null, null],
     'Decks.create blocks prototype-polluting names');
  Decks.create('Homographs');
  Decks.toggleCard('Homographs', { f: 'はし', r: 'はし', m: 'bridge' });
  Decks.toggleCard('Homographs', { f: 'はし', r: 'はし', m: 'chopsticks' });
  is([Decks.get('Homographs').cards.length,
      Decks.hasCard('Homographs', { f: 'はし', m: 'bridge' }),
      Decks.hasCard('Homographs', { f: 'はし', m: 'chopsticks' }),
      Decks.hasCard('Homographs', { f: 'はし', m: 'edge' })],
     [2, true, true, false], 'Decks keeps homographs with distinct meanings separate');
  Decks.toggleCard('Homographs', { f: 'はし', r: 'はし', m: 'bridge' });
  is(Decks.get('Homographs').cards.map((c) => c.m), ['chopsticks'], 'Decks.toggleCard removes only the matching homograph');
}

/* Custom.parse / Custom.toCSV comma and quote round-trip */
{
  const orig = {
    name: 'CSVTest',
    cards: [
      { f: 'こんにちは', r: 'こんにちは', m: 'hello, good afternoon' },
      { f: '「はい」', r: 'はい', m: '"yes", indeed' },
    ],
  };
  is(Custom.parse(Custom.toCSV(orig)), orig.cards, 'Custom.toCSV -> Custom.parse round-trips commas and quotes');
}

/* desired retention ordering: 0.85 -> longer interval than 0.90 -> longer than 0.95 */
{
  const r85 = nextRecord(null, 3, T, false, 0.85);
  const r90 = nextRecord(null, 3, T, false, 0.90);
  const r95 = nextRecord(null, 3, T, false, 0.95);
  is(r85.iv > r90.iv && r90.iv > r95.iv, true, 'initial nextRecord interval orders retention 0.85 > 0.90 > 0.95');
  const due = r90.d;
  const n85 = nextRecord(r90, 3, due, false, 0.85);
  const n90 = nextRecord(r90, 3, due, false, 0.90);
  const n95 = nextRecord(r90, 3, due, false, 0.95);
  is(n85.iv > n90.iv && n90.iv > n95.iv, true, 'review nextRecord interval orders retention 0.85 > 0.90 > 0.95');
}

/* cleanProg preserves valid rt/rtc and clamps or drops out-of-range values; cleanSuspend / cleanBury */
{
  const cleaned = cleanProg({
    valid: { b: 2, d: T, s: 3, l: 0, rt: 1850, rtc: 4 },
    low: { b: 2, d: T, s: 1, l: 0, rt: 40, rtc: 1 },
    high: { b: 2, d: T, s: 1, l: 0, rt: 999999, rtc: 500000 },
    bad: { b: 2, d: T, s: 1, l: 0, rt: -10, rtc: 0 },
    zero: { b: 2, d: T, s: 1, l: 0, rt: 0, rtc: -3 },
    str: { b: 2, d: T, s: 1, l: 0, rt: 'fast', rtc: 'many' },
  });
  is([cleaned.valid.rt, cleaned.valid.rtc], [1850, 4], 'cleanProg preserves valid rt and rtc');
  is([cleaned.low.rt, cleaned.high.rt, cleaned.high.rtc], [100, 60000, 100000], 'cleanProg clamps out-of-range positive rt/rtc');
  is(['rt' in cleaned.bad, 'rtc' in cleaned.bad, 'rt' in cleaned.zero, 'rtc' in cleaned.zero, 'rt' in cleaned.str, 'rtc' in cleaned.str],
     [false, false, false, false, false, false], 'cleanProg drops non-positive or non-numeric rt/rtc');
  is(cleanSuspend([' hg-あ ', 'hg-あ', '', 7, 'kt-ア']), ['hg-あ', 'kt-ア'], 'cleanSuspend trims, deduplicates, and drops non-strings');
  is(cleanBury({ day: '2026-12-23', ids: [' hg-あ ', 'hg-あ', 9] }), { day: '2026-12-23', ids: ['hg-あ'] }, 'cleanBury keeps valid day and cleaned ids');
  is(cleanBury({ day: 'bad-day', ids: ['hg-あ'] }), { day: '', ids: [] }, 'cleanBury rejects invalid day format');
}

/* multi-device backup merge helpers: mergeProg, mergeDays, mergeNotes */
{
  const base = {
    onlyA: { b: 2, d: T, s: 2, l: 0, st: 4, df: 5, lr: T - 2 * DAYMS },
    newerB: { b: 1, d: T, s: 2, l: 0, st: 2, df: 5, lr: T - 2 * DAYMS },
    newerA: { b: 3, d: T, s: 5, l: 0, st: 12, df: 4, lr: T },
    tieB: { b: 2, d: T, s: 3, l: 0, st: 4, df: 5, lr: T },
    tieA: { b: 2, d: T, s: 6, l: 0, st: 6, df: 5, lr: T },
  };
  const incoming = {
    onlyB: { b: 1, d: T, s: 1, l: 0, st: 1, df: 5, lr: T },
    newerB: { b: 3, d: T + DAYMS, s: 4, l: 0, st: 10, df: 4, lr: T },
    newerA: { b: 1, d: T, s: 2, l: 1, st: 1, df: 6, lr: T - DAYMS },
    tieB: { b: 3, d: T, s: 5, l: 0, st: 9, df: 4, lr: T },
    tieA: { b: 1, d: T, s: 4, l: 1, st: 2, df: 6, lr: T },
  };
  const merged = mergeProg(base, incoming);
  is(Object.getPrototypeOf(merged), null, 'mergeProg returns a null-prototype map');
  is(Object.keys(merged).sort(), ['newerA', 'newerB', 'onlyA', 'onlyB', 'tieA', 'tieB'], 'mergeProg keeps union of cards');
  is([merged.newerB.b, merged.newerA.b], [3, 3], 'mergeProg keeps the record with newer lr');
  is([merged.tieB.s, merged.tieA.s], [5, 6], 'mergeProg breaks lr ties by higher seen count s');

  const days = mergeDays({ '2026-12-20': 10, '2026-12-21': 4, bad: 99 }, { '2026-12-21': 12, '2026-12-22': 7, '2026-12-23': 0 });
  is(days, { '2026-12-20': 10, '2026-12-21': 12, '2026-12-22': 7 }, 'mergeDays takes Math.max per valid date');

  const notes = mergeNotes(
    { 'hg-あ': 'apple', 'hg-い': 'two eels', empty: '   ' },
    { 'hg-い': 'eels updated', 'hg-う': 'ooh', empty2: '' },
  );
  is(Object.getPrototypeOf(notes), null, 'mergeNotes returns a null-prototype map');
  is(notes, { 'hg-あ': 'apple', 'hg-い': 'eels updated', 'hg-う': 'ooh' }, 'mergeNotes merges non-empty notes');
}

/* Obsidian Spaced Repetition :: / ::: Markdown import & export round-trip */
{
  const md = [
    '---',
    'title: JLPT N5 Vocab',
    'tags: [japanese, flashcards]',
    '---',
    '# JLPT N5 Vocab',
    'Regular prose note line that should be skipped in Obsidian mode.',
    '---',
    '#flashcards/jp/vocab/n5',
    '<!-- review later -->',
    '食べる::たべる — to eat #verb #n5',
    '水 #noun ::: みず — water #vocab/nature',
    'ありがとう::thanks #polite',
    '駅::えき (station) #travel',
    '行く::go (verb) #n5',
    '二番::にばん — #2 #rank',
  ].join('\n');
  const parsed = Custom.parse(md);
  is(parsed, [
    { f: '食べる', r: 'たべる', m: 'to eat' },
    { f: '水', r: 'みず', m: 'water' },
    { f: 'ありがとう', r: '', m: 'thanks' },
    { f: '駅', r: 'えき', m: 'station' },
    { f: '行く', r: '', m: 'go (verb)' },
    { f: '二番', r: 'にばん', m: '#2' },
  ], 'Custom.parse skips YAML frontmatter/prose, keeps kana-front r empty, preserves #2, and does not misparse go (verb)');

  const deck = {
    name: 'My N5 Deck',
    cards: [
      { f: '日本', r: 'にほん', m: 'Japan' },
      { f: '水', r: 'みず', m: 'water' },
      { f: '走る', r: '', m: 'to run' },
    ],
  };
  const exported = Custom.toObsidian(deck);
  is(exported.startsWith('#flashcards/jp/custom/my-n5-deck\n\n'), true, 'Custom.toObsidian emits #flashcards/jp/custom/<slug> header');
  is(Custom.parse(exported), deck.cards, 'Custom.toObsidian -> Custom.parse round-trips cleanly');
}

/* shared store.js utilities: esc, kataToHira, splitMorae, AudioKit */
{
  is(esc(`<b class="x">'&'</b>`), '&lt;b class=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;', 'esc escapes &, <, >, ", and \'');
  is(esc(42), '42', 'esc coerces non-strings');
  is(kataToHira('コンニチハ・ティ'), 'こんにちは・てぃ', 'kataToHira converts katakana to hiragana');
  is(kataToHira('東京あいうABCー'), '東京あいうABCー', 'kataToHira leaves non-katakana intact');
  is(kataToHira(null), '', 'kataToHira handles nullish input');
  is(splitMorae('きょう'), ['きょ', 'う'], 'splitMorae attaches small ょ to preceding mora');
  is(splitMorae('がっこう'), ['が', 'っ', 'こ', 'う'], 'splitMorae keeps small っ as its own mora');
  is(splitMorae('パーティ'), ['パ', 'ー', 'ティ'], 'splitMorae attaches katakana small combining vowel');
  is(splitMorae('カップ'), ['カ', 'ッ', 'プ'], 'splitMorae keeps katakana small ッ as its own mora');
  is([splitMorae(''), splitMorae(null), splitMorae(undefined)], [[], [], []], 'splitMorae handles empty and nullish inputs');
  is(AudioKit.pickRecorderMime(), '', 'AudioKit.pickRecorderMime returns empty string when MediaRecorder is unavailable');
  is(AudioKit.pickJaVoice('m'), null, 'AudioKit.pickJaVoice returns null when speechSynthesis is unavailable');
  const mockAudio = { preservesPitch: false, webkitPreservesPitch: false };
  AudioKit.applyPitchPreserve(mockAudio);
  is(mockAudio, { preservesPitch: true, webkitPreservesPitch: true }, 'AudioKit.applyPitchPreserve sets preservesPitch and webkitPreservesPitch');
}

/* ---- AutoPilot ---- */
{
  const app = loadApp();
  const { AutoPilot, SyncKit, KEYS, store } = app;
  const d0 = '2026-12-23';

  const st0 = AutoPilot.today(d0);
  is([st0.day, st0.done, st0.allDone, AutoPilot.nextStep(st0)], [d0, 0, false, 'srs'],
     'AutoPilot.today starts fresh with 0/4 done and nextStep = srs');

  const r1 = AutoPilot.record('srs', 1, 2, { day: d0 });
  is([r1.state.counts.srs, r1.state.steps.srs, r1.justCompleted, r1.nextStep], [1, false, false, 'srs'],
     'AutoPilot.record increments toward threshold without prematurely completing');
  const r2 = AutoPilot.record('srs', 1, 2, { day: d0 });
  is([r2.state.steps.srs, r2.justCompleted, r2.nextStep], [true, true, 'drill'],
     'AutoPilot.record completes step at threshold and advances nextStep');

  const m2 = AutoPilot.markDone('drill', { day: d0 });
  is([m2.state.steps.drill, m2.justCompleted, m2.nextStep], [true, true, 'read'],
     'AutoPilot.markDone marks drill complete and advances to read');
  const m3 = AutoPilot.markDone('read', { day: d0, readId: 'd-cafe' });
  is([m3.state.readIds, m3.nextStep], [['d-cafe'], 'speak'],
     'AutoPilot.markDone records readId and advances to speak');
  const m4 = AutoPilot.markDone('speak', { day: d0 });
  is([m4.state.done, m4.state.allDone, m4.justCompleted, m4.nextStep], [4, true, true, null],
     'AutoPilot completes all 4 steps and nextStep becomes null');
  is(SyncKit.entries()[0]?.why, "Completed Today's Auto-Plan (4/4)",
     'AutoPilot auto-logs checkpoint when Today\'s Auto-Plan reaches 4/4');
  const logCountAfter4 = SyncKit.entries().length;
  AutoPilot.markDone('speak', { day: d0 });
  is(SyncKit.entries().length, logCountAfter4,
     'AutoPilot does not duplicate 4/4 log entry when already complete');

  /* optimalPreset / isOptimal / applyOptimal */
  const preset = AutoPilot.optimalPreset();
  is([preset.mode, preset.fourGrade, preset.fonts, preset.sibBury, preset.newn, preset.maxRev],
     ['mixed', true, true, true, 10, 50], 'AutoPilot.optimalPreset returns research-optimal defaults');
  is(AutoPilot.isOptimal(), false, 'AutoPilot.isOptimal is false before applying preset');
  store.set(KEYS.settings, { deck: 'Katakana' });
  const applied = AutoPilot.applyOptimal();
  is([applied.deck, AutoPilot.isOptimal()], ['Katakana', true],
     'AutoPilot.applyOptimal preserves chosen deck and makes isOptimal() true');

  /* pickNextWeakness */
  is(AutoPilot.pickNextWeakness({ mixes: 2, slow: 5, lapses: 5 }).kind, 'mix', 'pickNextWeakness prioritizes mixes >= 2');
  is(AutoPilot.pickNextWeakness({ mixes: 1, slow: 3, lapses: 5 }).kind, 'slow', 'pickNextWeakness picks slow >= 3 next');
  is(AutoPilot.pickNextWeakness({ mixes: 0, slow: 2, lapses: 3 }).kind, 'lapses', 'pickNextWeakness picks lapses >= 3 next');
  is([AutoPilot.pickNextWeakness({ day: '2026-12-22' }).kind, AutoPilot.pickNextWeakness({ day: '2026-12-23' }).kind].sort(),
     ['conj', 'pitch'], 'pickNextWeakness alternates pitch and conj across consecutive days');

  /* pickNextDialogue */
  const dlgs = [
    { id: 'd1', level: 1 },
    { id: 'd2', level: 1 },
    { id: 'd3', level: 2 },
  ];
  const covMap = { d1: 60, d2: 85, d3: 90 };
  is(AutoPilot.pickNextDialogue(dlgs, (d) => ({ pct: covMap[d.id] }), [])?.id, 'd3',
     'pickNextDialogue picks highest-coverage unread dialogue >= 75%');
  is(AutoPilot.pickNextDialogue(dlgs, (d) => ({ pct: covMap[d.id] }), ['d3', 'd2'])?.id, 'd1',
     'pickNextDialogue falls back to lowest-level unread when none >= 75%');
  is(AutoPilot.pickNextDialogue(dlgs, (d) => ({ pct: covMap[d.id] }), ['d1', 'd2', 'd3'])?.id, 'd3',
     'pickNextDialogue falls back to highest-coverage dialogue when all read');

  /* backupDue: accepts BOTH numeric epoch strings AND ISO strings */
  store.set(KEYS.days, { '2026-12-20': 10 });
  is(AutoPilot.backupDue(14, 20), false, 'backupDue is false below minReviews threshold');
  store.set(KEYS.days, { '2026-12-20': 25 });
  is(AutoPilot.backupDue(14, 20), true, 'backupDue is true when never backed up and reviews >= minReviews');

  const recentEpoch = String(Date.now() - 2 * DAYMS);
  store.setRaw(KEYS.backup, recentEpoch);
  is(AutoPilot.backupDue(14, 20), false, 'backupDue accepts recent numeric epoch string (not due)');

  const staleEpoch = String(Date.now() - 20 * DAYMS);
  store.setRaw(KEYS.backup, staleEpoch);
  is(AutoPilot.backupDue(14, 20), true, 'backupDue flags stale numeric epoch string (>14d)');

  /* explicit historic numeric epoch string parsing check */
  store.setRaw(KEYS.backup, '1766500000000');
  const daysSinceRef = (Date.now() - 1766500000000) / DAYMS;
  is(AutoPilot.backupDue(14, 20), daysSinceRef > 14, 'backupDue parses explicit numeric epoch "1766500000000"');

  const recentIso = new Date(Date.now() - 3 * DAYMS).toISOString();
  store.setRaw(KEYS.backup, recentIso);
  is(AutoPilot.backupDue(14, 20), false, 'backupDue accepts recent ISO timestamp string');

  const staleIso = new Date(Date.now() - 30 * DAYMS).toISOString();
  store.setRaw(KEYS.backup, staleIso);
  is(AutoPilot.backupDue(14, 20), true, 'backupDue flags stale ISO timestamp string');

  /* buildIcs: CRLF line endings, RRULE:FREQ=DAILY, #auto URL */
  const ics = AutoPilot.buildIcs({ hour: 8, minute: 30 });
  is([ics.includes('\r\n'), !/(?<!\r)\n/.test(ics)], [true, true], 'buildIcs uses strict CRLF line endings');
  is([ics.includes('RRULE:FREQ=DAILY'), ics.includes('trainer.html#auto'), ics.includes('T083000')],
     [true, true, true], 'buildIcs includes RRULE:FREQ=DAILY, #auto URL, and requested time');
}

/* ---- SyncKit: deterministic fingerprint, self-verifying sync codes, hashed ledger ---- */
{
  const app = loadApp();
  const { SyncKit, KEYS, store } = app;

  const payloadA = {
    v: 7,
    when: '2026-12-23T01:00:00.000Z',
    prog: {
      'hg-あ': { b: 4, d: T + 30 * DAYMS, s: 5, l: 0, st: 25, df: 4.5, lr: T },
      'kt-ア': { b: 2, d: T + 4 * DAYMS, s: 2, l: 1, st: 4, df: 5.5, lr: T },
    },
    custom: [{ name: 'MyDeck', cards: [{ f: '日本', r: 'にほん', m: 'Japan' }], refs: ['hg-あ'] }],
    days: { '2026-12-22': 12, '2026-12-23': 8 },
    notes: { 'hg-あ': 'apple', 'kt-ア': 'axe' },
    suspend: ['kt-ア', 'hg-あ'],
    you: { name: 'Aki', country: 'Japan' },
  };
  const payloadB = {
    v: 7,
    when: '2026-12-23T23:59:59.000Z',
    you: { country: 'Japan', name: 'Aki', job: '   ' },
    suspend: ['hg-あ', 'kt-ア'],
    notes: { 'kt-ア': 'axe', 'hg-あ': 'apple' },
    days: { '2026-12-23': 8, '2026-12-22': 12 },
    custom: [{ name: 'MyDeck', cards: [{ m: 'Japan', f: '日本', r: 'にほん' }], refs: ['hg-あ'] }],
    prog: {
      'kt-ア': { lr: T, df: 5.5, st: 4, l: 1, s: 2, d: T + 4 * DAYMS, b: 2 },
      'hg-あ': { lr: T, df: 4.5, st: 25, l: 0, s: 5, d: T + 30 * DAYMS, b: 4 },
    },
  };
  const hA = SyncKit.fingerprint(payloadA);
  const hB = SyncKit.fingerprint(payloadB);
  is([/^[0-9a-f]{8}$/.test(hA), hA === hB], [true, true],
     'SyncKit.fingerprint returns deterministic 8-char hex invariant to key order and timestamps');

  const payloadDiff = { ...payloadA, notes: { 'hg-あ': 'changed' } };
  is(SyncKit.fingerprint(payloadDiff) !== hA, true,
     'SyncKit.fingerprint changes when state content changes');

  /* encodeSync -> decodeSync round-trip (bare code + full URL) */
  const code = await SyncKit.encodeSync(payloadA);
  is(/^KANA1\.(z1|u1)\.[0-9a-f]{8}\.[A-Za-z0-9_-]+$/.test(code), true,
     'SyncKit.encodeSync emits KANA1.<mode>.<chk>.<b64url>');
  const decBare = await SyncKit.decodeSync(code);
  is([decBare.ok, decBare.hash, decBare.summary], [true, hA, { cards: 2, days: 2, notes: 2, decks: 1 }],
     'SyncKit.decodeSync round-trips bare KANA1 code with matching hash and summary');

  const built = await SyncKit.buildSyncLink(payloadA, 'https://quincyforbes.github.io/kana/trainer.html');
  is([built.hash, built.url.startsWith('https://quincyforbes.github.io/kana/trainer.html#sync=KANA1.')],
     [hA, true], 'SyncKit.buildSyncLink builds #sync= URL with matching hash');
  const decUrl = await SyncKit.decodeSync(built.url);
  is([decUrl.ok, decUrl.hash, decUrl.summary], [true, hA, { cards: 2, days: 2, notes: 2, decks: 1 }],
     'SyncKit.decodeSync extracts and verifies full https://...#sync=... URL');

  /* tampered checksum rejection */
  const parts = code.split('.');
  const badChk = (parts[2][0] === '0' ? '1' : '0') + parts[2].slice(1);
  const decBadChk = await SyncKit.decodeSync(`${parts[0]}.${parts[1]}.${badChk}.${parts[3]}`);
  is(decBadChk.ok, false, 'SyncKit.decodeSync rejects tampered checksum');

  const badBody = parts[3].slice(0, -1) + (parts[3].slice(-1) === 'A' ? 'B' : 'A');
  const decBadBody = await SyncKit.decodeSync(`${parts[0]}.${parts[1]}.${parts[2]}.${badBody}`);
  is(decBadBody.ok, false, 'SyncKit.decodeSync rejects corrupted payload body');

  /* malformed payload rejection */
  is((await SyncKit.decodeSync('not-a-code')).ok, false, 'SyncKit.decodeSync rejects non-KANA1 strings');
  const badJsonB64 = Buffer.from('{"hello":"world"}', 'utf8').toString('base64url');
  const badJsonCode = `KANA1.u1.${SyncKit.hashStr('u1.' + badJsonB64)}.${badJsonB64}`;
  is((await SyncKit.decodeSync(badJsonCode)).ok, false, 'SyncKit.decodeSync rejects non-Kana JSON payloads');

  /* hashed progress ledger: log(), entries(), mergeLog() dedup & cap */
  store.set(KEYS.progress, payloadA.prog);
  store.set(KEYS.days, payloadA.days);
  const e1 = SyncKit.log('Finished Hiragana', { streak: 4 });
  is([e1.h, e1.why, e1.cards, e1.known, e1.streak], [SyncKit.fingerprint(), 'Finished Hiragana', 2, 1, 4],
     'SyncKit.log records fingerprint, reason, card/known counts and streak');
  is(SyncKit.entries().length, 1, 'SyncKit.entries reads persisted ledger');

  const bulkA = Array.from({ length: 45 }, (_, i) => ({
    h: SyncKit.hashStr('a' + i),
    ts: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    why: `Milestone A${i}`,
    cards: i,
    known: 0,
    streak: 1,
  }));
  const bulkB = [
    bulkA[0],
    bulkA[1],
    ...Array.from({ length: 30 }, (_, i) => ({
      h: SyncKit.hashStr('b' + i),
      ts: new Date(Date.UTC(2026, 11, 2, 0, i)).toISOString(),
      why: `Milestone B${i}`,
      cards: i + 10,
      known: 2,
      streak: 2,
    })),
  ];
  const mergedLog = SyncKit.mergeLog(bulkA, bulkB);
  is([mergedLog.length, mergedLog[0].why, Date.parse(mergedLog[0].ts) >= Date.parse(mergedLog[mergedLog.length - 1].ts)],
     [60, 'Milestone B29', true], 'SyncKit.mergeLog deduplicates, sorts newest-first, and caps at 60');
  is(SyncKit.mergeLog([bulkA[0]], [bulkA[0]]).length, 1, 'SyncKit.mergeLog deduplicates identical entries');
}

done();
