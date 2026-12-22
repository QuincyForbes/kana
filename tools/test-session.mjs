// Tests for the quiz engine (js/trainer-session.js): queue building, the
// daily new-card allowance, grading and undo, practice drills, the sprint,
// deck switching, and the migration of stored progress on load.
//   node tools/test-session.mjs
import { loadApp, fakeStorage, checker } from './load-app.mjs';

const { is, done } = checker();
const { KEYS } = loadApp();
const far = Date.now() + 9e9, past = Date.now() - 1000;
const app = (settings = {}, seed = {}) => loadApp({ storage: fakeStorage({
  [KEYS.settings]: { deck: 'Hiragana', dir: 'jp', mode: 'flip', newn: 3, speak: false, learn: false, ...settings }, ...seed }) });
const cur = (S) => S.state.current && S.state.current.id;

/* ---- queue + allowance ---- */
{
  const { QuizSession: S, Srs } = app();
  S.resume();
  is(cur(S), 'hg-あ', 'new cards arrive in chart order');
  is(S.stats().left, 3, 'the queue holds exactly the day\'s allowance');
  for (let i = 0; i < 6; i++) S.resume();
  is([cur(S), S.stats().left, S.newToday()], ['hg-あ', 3, 0], 're-entering the quiz keeps the card and spends nothing');

  S.grade(true);
  is([cur(S), S.newToday(), Srs.record('hg-あ').iv], ['hg-い', 1, 4], 'a first grade introduces the card and counts it');
  is(S.undo(), true, 'undo reports success');
  is([cur(S), S.newToday(), Srs.record('hg-あ')], ['hg-あ', 0, undefined], 'undo restores the card, the count and the record');
  is(S.undo(), false, 'nothing left to undo');

  S.grade(true); S.grade(true); S.grade(true);
  is([cur(S), S.unseenCount()], [null, 68], 'queue runs dry once the allowance is spent');
  S.buildQueue(); S.next();
  is(cur(S), null, 'rebuilding the queue does not conjure more new cards');
  S.learnMore(5);
  is(S.stats().left, 5, '"learn more" goes past the allowance by exactly what was asked');
  S.saveSettings({ newn: 0 });
  S.learnMore(2);
  is(S.stats().left, 2, '…whatever the allowance has been changed to');
}

/* ---- learn, then test ---- */
{
  const { QuizSession: S, Srs } = app({ learn: true, newn: 6 });
  S.resume();
  is([cur(S), S.state.intro], ['hg-あ', true], 'a card never seen before is introduced, not asked');
  S.grade(true);
  is([cur(S), Srs.record('hg-あ')], ['hg-あ', undefined], 'an introduction cannot be graded');
  const order = [];
  for (let i = 0; i < 8; i++) {
    order.push((S.state.intro ? 'show ' : 'ask ') + cur(S).slice(3));
    if (S.state.intro) S.learned(); else S.grade(true);
  }
  is(order, ['show あ', 'show い', 'show う', 'show え', 'ask あ', 'ask い', 'ask う', 'ask え'],
     'new cards are shown in a small batch, then asked in the same order');
  is([Srs.record('hg-あ').iv, S.newToday()], [1, 4], 'a card learned today returns tomorrow and counts toward the allowance');
  is(S.state.intro, true, 'the next new card is introduced in turn');
  S.knowIt();
  is([Srs.record('hg-お').iv, cur(S)], [4, 'hg-か'], '"I already know this" grades it as known on sight');
  S.resume(); S.resume();
  is([cur(S), S.state.intro], ['hg-か', true], 're-entering the quiz keeps an introduction on screen');
}
{
  const seed = { [KEYS.progress]: { 'hg-あ': { b: 1, d: past, s: 1, l: 0 } } };
  const { QuizSession: S } = app({ learn: true }, seed);
  S.resume();
  const sawIntroOfSeen = [];
  for (let i = 0; i < 6 && S.state.current; i++) {
    if (S.state.intro && cur(S) === 'hg-あ') sawIntroOfSeen.push(1);
    if (S.state.intro) S.learned(); else S.grade(true);
  }
  is(sawIntroOfSeen, [], 'a card with a record is never re-introduced');
}

/* ---- personal decks: own cards plus cards collected from the built-ins ---- */
{
  const decks = [{ name: 'Mine', cards: [{ f: '水', r: 'みず', m: 'water' }], refs: ['p:こんにちは', 'k:出口', 'gone'] }];
  const { QuizSession: S, Srs, Decks, deckMembers, DECK_ORDER } = app({ deck: 'Mine', newn: 10 }, { [KEYS.custom]: decks });
  is(deckMembers('Mine').map((c) => c.id), ['c:Mine:水', 'p:こんにちは', 'k:出口'], 'a deck is its own cards plus what it collected; dead refs are ignored');
  S.resume();
  is(S.stats().left, 3, 'the quiz deals from the whole deck');
  while (cur(S) !== 'p:こんにちは') S.grade(true);
  S.grade(true);
  is(!!Srs.record('p:こんにちは'), true, 'a collected card keeps its one record');
  S.setDeck('Greetings');
  is(S.stats().unseen, 15, '…so its home deck sees it as started too');

  Decks.toggleRef('Mine', 'hg-あ');
  is(deckMembers('Mine').length, 4, 'collecting a card adds it');
  Decks.toggleRef('Mine', 'hg-あ');
  is(deckMembers('Mine').length, 3, '…and collecting it again takes it back out');
  is(Decks.create('Greetings', ['Greetings']), null, 'a new deck cannot take a built-in name');
  is([!!Decks.create('Travel'), DECK_ORDER.includes('Travel'), S.setDeck('Travel')], [true, true, true],
     'a deck created on the fly is usable at once');
  Decks.toggleCard('Travel', { f: 'えき', r: 'えき', m: 'station' });
  is([Decks.hasCard('Travel', 'えき'), Decks.list.find((d) => d.name === 'Travel').cards.length], [true, 1], 'a new card of its own can be added to it');
}

/* ---- misses come back; the summary lists each once ---- */
{
  const { QuizSession: S, Srs, CONFIG } = app({ newn: 6 });
  S.resume();
  const first = S.state.current;
  S.grade(false);
  is(S.state.queue[CONFIG.requeueGap - 1] === first || S.state.queue.indexOf(first) === CONFIG.requeueGap, true,
     'a missed card is re-queued a few cards later');
  is(Srs.record(first.id).l, 1, 'the miss is recorded as a lapse');
  while (S.state.current !== first) S.grade(true);
  S.grade(false);
  is(S.missed().map((c) => c.id), [first.id], 'missed twice, listed once');
}

/* ---- a drill is practice: no early promotion, then back to the schedule ---- */
{
  const seed = { [KEYS.progress]: { 'hg-か': { b: 2, d: far, s: 3, l: 3 }, 'hg-き': { b: 1, d: past, s: 2, l: 0 } } };
  const { QuizSession: S, Srs, CARDS } = app({}, seed);
  S.drill([CARDS.find((c) => c.id === 'hg-か')]);
  S.resume();
  is([cur(S), S.state.practice], ['hg-か', true], 'the drill queue waits for the quiz to open');
  S.grade(true);
  is(Srs.record('hg-か'), { b: 2, d: far, s: 3, l: 3 }, 'a drill hit on a card that is not due leaves its record alone');
  is([S.state.practice, cur(S)], [false, 'hg-き'], 'a finished drill flows into the scheduled queue');
  S.grade(true);
  is(Srs.record('hg-き').d > Date.now() + 864e5, true, 'scheduled reviews still push the card out');
}

/* ---- sprint ---- */
{
  const { QuizSession: S, Srs } = app({ deck: 'Days of the week' });
  is(S.startSprint(), true, 'sprint starts on a deck with typeable cards');
  let repeats = 0, last = null;
  for (let i = 0; i < 40; i++) { if (S.state.current === last) repeats++; last = S.state.current; S.grade(true); }
  is([S.sprintCount(), Object.keys(Srs.all()).length, repeats], [40, 0, 0],
     '40 sprint hits: counted, nothing introduced, never the same card twice running');
  is(S.undo(), false, 'no undo mid-sprint');
  is(S.endSprint(true), { count: 40, best: 40, isBest: true }, 'a completed sprint sets the best');
  S.startSprint(); S.grade(true);
  is(S.endSprint(false), { count: 1, best: 40, isBest: false }, 'an abandoned sprint never does');
  is(S.sprinting(), false, 'sprint is over');
}
{
  const decks = [{ name: 'Kanji only', cards: [{ f: '水', r: '', m: 'water' }] }];
  const { QuizSession: S } = app({ deck: 'Kanji only' }, { [KEYS.custom]: decks });
  is(S.settings.deck, 'Kanji only', 'a custom deck can be the stored deck');
  is(S.startSprint(), false, 'no sprint on a deck with nothing typeable');
}

/* ---- decks ---- */
{
  const { QuizSession: S } = app();
  S.resume();
  is(S.setDeck('constructor'), false, 'a prototype name is not a deck');
  is(S.setDeck('No such deck'), false, 'an unknown name is not a deck');
  is(cur(S), 'hg-あ', '…and the card on screen is untouched');
  is([S.setDeck('Katakana'), S.settings.deck, cur(S)], [true, 'Katakana', null], 'switching decks clears the old card');
  S.resume();
  is(cur(S), 'kt-ア', 'the new deck deals its own cards');
  is(app({ deck: 'Deleted deck' }).QuizSession.settings.deck, 'All decks', 'a stored deck that no longer exists falls back');
}

/* ---- stored progress from before content ids migrates on load ---- */
{
  const storage = fakeStorage({
    [KEYS.custom]: [{ name: 'Mine', cards: [{ f: '日本', r: 'にほん', m: 'Japan' }, { f: '水', r: '', m: 'water' }] }],
    [KEYS.progress]: { 'hg-あ': { b: 1, d: past, s: 1, l: 0 }, s0r2: { b: 2, d: far, s: 2, l: 0 },
                       k0: { b: 5, d: far, s: 6, l: 0 }, 'u:Mine:1': { b: 0, d: far, s: 4, l: 3 }, junk: 5 },
  });
  const { Srs, CARDS } = loadApp({ storage });
  const ids = Object.keys(Srs.all()).sort();
  is(ids, ['c:Mine:水', 'hg-あ', 'k:出口', 'p:こんにちは'], 'positional ids become content ids; junk is dropped');
  is(ids.every((id) => CARDS.some((c) => c.id === id)), true, 'every migrated record belongs to a real card');
  is(Object.keys(storage.json(KEYS.progress)).sort(), ids, 'the migrated record is written back');
}

/* ---- every card id is unique, and the personalised rows have stable ones ---- */
{
  const { CARDS } = loadApp();
  is(new Set(CARDS.map((c) => c.id)).size, CARDS.length, 'no two cards share an id');
  const firstKata = CARDS.findIndex((c) => c.id.startsWith('kt-'));
  is(CARDS.slice(0, firstKata).every((c) => c.id.startsWith('hg-')) && firstKata === 104, true,
     'new cards run through all of hiragana before any katakana');
  is(CARDS.filter((c) => c.slot).map((c) => c.id), ['p:you-name', 'p:you-country', 'p:you-job'], 'intro slots keep fixed ids');
}

/* ---- pick-the-kana questions: options, remembered mix-ups ---- */
{
  const { QuizSession: S, Confuse, Srs } = app({ mode: 'hear', learn: false, newn: 5 });
  S.resume();
  const st = S.state;
  is([st.mode, S.hearing(), st.choices.length, st.choices.includes(st.current.char)], ['hear', true, 4, true],
     'hear mode: four options, one of them the character heard');
  is(new Set(st.choices).size, 4, '…all different');
  is(st.choices.every((g) => /^[ぁ-ゟ]+$/.test(g) && g.length === st.current.char.length), true, '…all hiragana of the same length');
  const right = st.current.char, wrong = st.choices.find((g) => g !== right);
  S.choose(wrong);
  is([st.revealed, st.verdict.ok, Confuse.related(right)], [true, false, [wrong]], 'a wrong pick is shown as a miss and remembered');
  S.choose(right);
  is(st.verdict.ok, false, 'a second pick cannot overwrite the answer');
  S.grade(false);
  is(S.undo(), true, 'undo after a wrong pick succeeds');
  is([Confuse.related(right), Object.keys(Srs.days())], [[], []], 'undo reverts the recorded mix-up and daily review count');
  /* the mix-up now shows up among the options for that character */
  Confuse.note(right, wrong);
  const again = app({ mode: 'hear', learn: false }, { [KEYS.confuse]: { [right]: { [wrong]: 3 } } });
  again.Srs.replace({}); again.QuizSession.state.queue = [again.CARDS.find((c) => c.char === right)];
  again.QuizSession.next();
  is(again.QuizSession.state.choices.includes(wrong), true, 'a character you have mixed up is offered as an option next time');
}
{
  const { QuizSession: S, Confuse, cleanConfuse } = app({ deck: 'Your mix-ups' });
  is(S.deckCards().length, 0, 'the mix-ups deck is empty until something is mixed up');
  Confuse.note('シ', 'ツ'); Confuse.note('ツ', 'シ'); Confuse.note('め', 'ぬ');
  is(Confuse.pairs().map((p) => [p.a + p.b, p.n]), [['シツ', 2], ['ぬめ', 1]], 'pairs are merged both ways and ranked');
  is(S.deckCards().map((c) => c.char).sort(), ['し', 'つ', 'シ', 'ツ', 'ぬ', 'め', 'ヌ', 'メ'].sort(), 'the mix-ups deck holds both scripts of every glyph involved');
  is(cleanConfuse({ a: { b: 2, a: 5, c: -1, d: 'x' }, long12345: { a: 1 }, z: [] }), { a: { b: 2 } }, 'stored mix-ups are cleaned like progress');
}

/* ---- mixed: the format follows the card ---- */
{
  const { QuizSession: S, Srs, CARDS } = app({ mode: 'mixed', learn: false, newn: 20 });
  S.resume();
  is(S.state.mode, 'match', 'mixed: a card with no history is asked by recognition first');
  const seen = new Set();
  for (let i = 0; i < 80; i++) { Srs.replace({ 'hg-あ': { b: 5, d: past, s: 1, l: 0 } }); S.state.current = CARDS.find((c) => c.id === 'hg-あ'); S.repick(); seen.add(S.state.mode); }
  is([...seen].sort(), ['hear', 'listen', 'match', 'type'], 'mixed: a well-known character is asked in every format');
  const ph = CARDS.find((c) => c.type === 'phrase' && !c.custom);
  S.state.current = ph; S.repick();
  is(['flip', 'type', 'listen'].includes(S.state.mode) && !S.matching() && !S.hearing(), true, 'mixed: a phrase is never asked by picking a kana');
}
{
  const { QuizSession: S, CARDS, Srs } = app({ mode: 'hear' });
  S.state.current = CARDS.find((c) => c.type === 'phrase'); S.repick();
  is([S.state.mode, S.listening(), S.hearing()], ['listen', true, false], 'hear mode on a phrase falls back to listen-and-type');
  Srs.replace({}); S.drill(CARDS.filter((c) => c.char === 'あ' || c.char === 'ア'), { mode: 'match' }); S.resume();
  is([S.state.mode, S.matching() ? 1 : 0, S.state.choices.length], ['match', 1, 4], 'a drill can force its own format');
  S.setDeck('Hiragana');
  is(S.state.force, null, 'and it lets go when the deck changes');
  is(S.setMode('match'), true, 'setMode accepts valid quiz modes');
  is(S.setMode('cloze'), true, 'setMode accepts cloze');
  is(S.setMode('nope'), false, 'setMode rejects unknown modes');
}

/* ---- cloze mode, vary fonts, and kanji phrase typing ---- */
{
  const { QuizSession: S, CARDS, checkTyped, Prefs } = app({ deck: 'Basic grammar', mode: 'cloze', learn: false, fonts: true });
  S.resume();
  const st = S.state;
  is([st.mode, S.clozing(), st.choices.length, st.choices.includes(S.clozeOf(st.current)[1])], ['cloze', true, 4, true],
     'cloze mode: offers 4 particle choices including the right one');
  is(['gothic', 'mincho', 'hand'].includes(st.font), true, 'vary fonts picks a font style per card');
  const right = S.clozeOf(st.current)[1];
  S.choose(right);
  is([st.revealed, st.verdict.ok], [true, true], 'picking the right particle marks correct');
  /* banned particles never appear as distractors */
  const eigo = CARDS.find((c) => c.id === 'p:えいごをはなせますか');
  for (let i = 0; i < 20; i++) {
    st.current = eigo; st.revealed = false; S.repick();
    if (st.choices.includes('が') || st.choices.includes('は')) throw new Error('banned particle offered');
  }
  is(true, true, 'cloze excludes ambiguous banned particles from distractors');
  const prevMode = st.mode, prevChoices = [...st.choices];
  S.repickFont();
  is([st.mode, st.choices], [prevMode, prevChoices], 'repickFont does not re-roll mode or choices');
  const tokyo = CARDS.find((c) => c.id === 'p:とうきょうにいきます');
  is(checkTyped('東京に行きます', tokyo), true, 'typing the kanji form of a phrase is accepted');
  Prefs.setRandVoice(true);
  is([Prefs.randVoice(), Prefs.voiceDirs(false)[0]], [true, 'audio/ja/'], 'random voice persists while deterministic voiceDirs stays stable');
  /* 4-grade interval preview & grading */
  const c = CARDS.find((x) => x.id === 'hg-あ');
  const iv2 = S.previewInterval(c, 2), iv3 = S.previewInterval(c, 3), iv4 = S.previewInterval(c, 4);
  is(iv2 <= iv3 && iv3 < iv4, true, 'previewInterval orders Hard <= Good < Easy');
}

/* ---- what the learner can already read ---- */
{
  const { learnedChar, readableCard, Srs, CARDS } = app();
  const ph = CARDS.find((c) => c.type === 'phrase' && c.kana.join('') === 'はい');
  is([learnedChar('っ'), learnedChar('は'), readableCard(ph)], [true, false, false], 'a character with no history is not yet learned');
  Srs.replace({ 'hg-は': { b: 1, d: far, s: 1, l: 0 }, 'hg-い': { b: 0, d: far, s: 1, l: 1 } });
  is(readableCard(ph), false, 'a miss on the first try does not count as learned');
  Srs.replace({ 'hg-は': { b: 1, d: far, s: 1, l: 0 }, 'hg-い': { b: 2, d: far, s: 1, l: 0 } });
  is(readableCard(ph), true, 'a phrase is readable once every character in it has been answered');

  /* yoon kanji: 電車 (でんしゃ) requires hg-しゃ, not hg-し + hg-や */
  const densha = CARDS.find((c) => c.id === 'k:電車');
  Srs.replace({
    'hg-で': { b: 1, d: far, s: 1, l: 0 }, 'hg-ん': { b: 1, d: far, s: 1, l: 0 },
    'hg-し': { b: 1, d: far, s: 1, l: 0 }, 'hg-や': { b: 1, d: far, s: 1, l: 0 },
  });
  is(readableCard(densha), false, 'readableCard on yoon kanji 電車 rejects し+や without しゃ');
  Srs.replace({
    'hg-で': { b: 1, d: far, s: 1, l: 0 }, 'hg-ん': { b: 1, d: far, s: 1, l: 0 },
    'hg-しゃ': { b: 1, d: far, s: 1, l: 0 },
  });
  is(readableCard(densha), true, 'readableCard on yoon kanji 電車 passes once hg-しゃ is learned');
}

/* ---- Look-alikes deck: true TRICKY confusables only ---- */
{
  const { QuizSession: S, TRICKY } = app({ deck: 'Look-alikes' });
  const expected = new Set(TRICKY.flatMap((p) => p.g));
  const got = new Set(S.deckCards().map((c) => c.char));
  is([got.size, got.has('ソ'), got.has('そ')], [expected.size, true, false],
     'Look-alikes contains only true TRICKY glyphs, not opposite-script non-confusables');
}

/* ---- match excludes EXTRA katakana; hear excludes homophones ---- */
{
  const { QuizSession: S, CARDS, EXTRA, Confuse } = app({ mode: 'match', learn: false });
  const extraChars = new Set(EXTRA.map((e) => e[0]));
  const sha = CARDS.find((c) => c.id === 'hg-しゃ');
  let sawExtra = false;
  for (let i = 0; i < 60; i++) {
    S.state.current = sha; S.repick();
    if (S.state.choices.some((ch) => extraChars.has(ch))) sawExtra = true;
  }
  is(sawExtra, false, 'match mode never offers EXTRA katakana distractors');

  S.setMode('hear');
  Confuse.note('じ', 'ぢ'); Confuse.note('ず', 'づ'); Confuse.note('お', 'を');
  const romOf = new Map(CARDS.filter((c) => c.type === 'char').map((c) => [c.char, c.rom]));
  let dupRom = false;
  for (const id of ['hg-じ', 'hg-ぢ', 'hg-ず', 'hg-づ', 'hg-お', 'hg-を']) {
    const card = CARDS.find((c) => c.id === id);
    for (let i = 0; i < 30; i++) {
      S.state.current = card; S.repick();
      if (new Set(S.state.choices.map((ch) => romOf.get(ch))).size !== S.state.choices.length) dupRom = true;
    }
  }
  is(dupRom, false, 'hear mode never offers two same-reading distractors');
}

/* ---- undo preserves practice, force, wasMissed, wasIntro ---- */
{
  const { QuizSession: S, CARDS, Srs } = app({ learn: true, newn: 4 });
  S.resume();
  /* wasIntro: knowIt() on intro card -> undo restores intro */
  is(S.state.intro, true, 'starts on an intro card');
  const introId = cur(S);
  S.knowIt();
  is([S.state.intro, !!Srs.record(introId)], [true, true], 'knowIt records card and moves on');
  S.undo();
  is([cur(S), S.state.intro, Srs.record(introId)], [introId, true, undefined], 'undo restores wasIntro and removes record');

  /* wasMissed: miss then undo removes card from missed() */
  const { QuizSession: S2 } = app({ learn: false, newn: 4 });
  S2.resume();
  const mId = cur(S2);
  S2.grade(false);
  is(S2.missed().map((c) => c.id), [mId], 'missed card appears in missed()');
  S2.undo();
  is(S2.missed(), [], 'undo removes wasMissed entry from missed()');

  /* practice + force: grading the last drill card exits drill; undo restores practice + force */
  const { QuizSession: S3, CARDS: C3 } = app({ learn: false, newn: 3 });
  S3.drill([C3.find((c) => c.id === 'hg-あ')], { mode: 'match' });
  S3.resume();
  is([S3.state.practice, S3.state.force], [true, 'match'], 'drill starts with practice=true and force=match');
  S3.grade(true);
  is([S3.state.practice, S3.state.force], [false, null], 'finishing drill leaves practice mode');
  S3.undo();
  is([cur(S3), S3.state.practice, S3.state.force], ['hg-あ', true, 'match'], 'undo restores practice and force flags');
}

/* ---- relearning cards (b === 0 && iv === 0) stay in buildQueue() ---- */
{
  const seed = { [KEYS.progress]: { 'hg-あ': { b: 0, iv: 0, d: Date.now() + 120e3, s: 2, l: 1, st: 0.5, df: 6, lr: Date.now() } } };
  const { QuizSession: S } = app({ newn: 0 }, seed);
  S.buildQueue();
  is([S.state.queue.some((c) => c.id === 'hg-あ'), S.stats().due], [true, 1],
     'relearning card (b === 0, iv === 0, d > now) stays queued and counted as due');
}

/* ---- practiceDeck() ---- */
{
  const { QuizSession: S, Srs } = app({ deck: 'Hiragana', newn: 0 });
  is(S.practiceDeck(5), true, 'practiceDeck starts an unscheduled drill');
  is([S.state.practice, S.stats().left, !!S.state.current], [true, 5, true], 'practiceDeck queues requested limit');
  S.grade(true);
  is(Object.keys(Srs.all()).length, 0, 'practiceDeck hit does not introduce unseen cards');

  const { QuizSession: Sempty } = app({ deck: 'Your mix-ups' });
  is(Sempty.practiceDeck(5), false, 'practiceDeck returns false on an empty deck');
}

/* ---- Confuse.reload() picks up storage updates from another tab ---- */
{
  const storage = fakeStorage({});
  const { Confuse } = loadApp({ storage });
  is(Confuse.related('シ'), [], 'Confuse starts empty');
  storage.setItem(KEYS.confuse, JSON.stringify({ 'シ': { 'ツ': 4 } }));
  Confuse.reload();
  is([Confuse.related('シ'), Confuse.pairs()], [['ツ'], [{ a: 'シ', b: 'ツ', n: 4 }]], 'Confuse.reload reads external storage changes');
}

/* ---- bury hides a card for today from buildQueue and stats ---- */
{
  const seed = {
    [KEYS.progress]: {
      'hg-あ': { b: 2, iv: 3, d: past, s: 2, l: 0, st: 4, df: 5, lr: past },
      'hg-い': { b: 2, iv: 3, d: past, s: 2, l: 0, st: 4, df: 5, lr: past },
    },
  };
  const { QuizSession: S } = app({ deck: 'Hiragana', newn: 0 }, seed);
  is(S.stats().due, 2, 'two due cards before burying');
  S.resume();
  const buriedId = cur(S);
  is(S.bury(), true, 'bury hides the current card for today');
  is([S.isBuried(buriedId), S.stats().due], [true, 1], 'buried card disappears from stats().due');
  S.buildQueue();
  is(S.state.queue.some((c) => c.id === buriedId), false, 'buried card is omitted from buildQueue()');
}

/* ---- suspend / unsuspend / suspended ---- */
{
  const { QuizSession: S } = app({ deck: 'Hiragana', newn: 3 });
  const beforeUnseen = S.stats().unseen;
  S.resume();
  is(cur(S), 'hg-あ', 'starts on hg-あ');
  is(S.suspend(), true, 'suspend hides current card and advances');
  is([S.isSuspended('hg-あ'), S.suspended().map((c) => c.id), S.stats().unseen],
     [true, ['hg-あ'], beforeUnseen - 1], 'suspended card is listed in suspended() and excluded from stats');
  S.buildQueue();
  is(S.state.queue.some((c) => c.id === 'hg-あ'), false, 'suspended card is omitted from buildQueue()');
  is(S.unsuspend('hg-あ'), true, 'unsuspend restores suspended card');
  is([S.isSuspended('hg-あ'), S.suspended(), S.stats().unseen],
     [false, [], beforeUnseen], 'unsuspended card returns to stats and suspended() is empty');
  S.buildQueue();
  is(S.state.queue.some((c) => c.id === 'hg-あ'), true, 'unsuspended card returns to buildQueue()');
}

/* ---- sibBury buries the opposite-script twin and undo() reverses it ---- */
{
  const seed = {
    [KEYS.progress]: {
      'hg-あ': { b: 2, iv: 3, d: past, s: 2, l: 0, st: 4, df: 5, lr: past },
      'kt-ア': { b: 2, iv: 3, d: past, s: 2, l: 0, st: 4, df: 5, lr: past },
    },
  };
  const { QuizSession: S, CARDS } = app({ deck: 'All characters', newn: 0, sibBury: true, learn: false }, seed);
  S.state.queue = [CARDS.find((c) => c.id === 'hg-あ'), CARDS.find((c) => c.id === 'kt-ア')];
  S.next();
  is(cur(S), 'hg-あ', 'sibling test starts on hg-あ');
  S.grade(true);
  is([S.isBuried('kt-ア'), cur(S)], [true, null], 'sibBury buries kt-ア and removes it from the queue when hg-あ is graded');
  is(S.undo(), true, 'undo after sibBury succeeds');
  is([cur(S), S.isBuried('kt-ア'), S.state.queue.some((c) => c.id === 'kt-ア')],
     ['hg-あ', false, true], 'undo reverses sibBury and puts kt-ア back in the queue');
}

/* ---- maxRev caps regular due cards while keeping relearning cards; reviewMore(10) unlocks more ---- */
{
  const { CARDS: baseCards } = loadApp();
  const hira = baseCards.filter((c) => c.deck === 'Hiragana');
  const prog = {};
  /* 2 relearning cards (b === 0, iv === 0, future due) + 15 regular due cards */
  prog[hira[0].id] = { b: 0, iv: 0, d: Date.now() + 60e3, s: 2, l: 1, st: 0.5, df: 6, lr: Date.now() };
  prog[hira[1].id] = { b: 0, iv: 0, d: Date.now() + 60e3, s: 2, l: 1, st: 0.5, df: 6, lr: Date.now() };
  for (let i = 2; i < 17; i++) {
    prog[hira[i].id] = { b: 2, iv: 3, d: past, s: 3, l: 0, st: 4, df: 5, lr: past };
  }
  const { QuizSession: S } = app({ deck: 'Hiragana', newn: 0, maxRev: 5 }, { [KEYS.progress]: prog });
  S.buildQueue();
  const qIds = new Set(S.state.queue.map((c) => c.id));
  is([qIds.has(hira[0].id), qIds.has(hira[1].id), S.state.queue.length, S.revCapped()],
     [true, true, 7, 10], 'maxRev keeps both relearning cards and caps regular due cards at 5 (10 capped)');
  S.reviewMore(10);
  is([S.stats().left, S.revCapped()], [17, 0], 'reviewMore(10) unlocks the remaining 10 due reviews');
}

/* ---- RT fluency tracking (rtMs, slowKnown) and isLeech ---- */
{
  const { QuizSession: S, Srs, CARDS } = app({ deck: 'Hiragana', newn: 3, learn: false });
  S.resume();
  const c1 = S.state.current;
  S.grade(true, { rtMs: 3200 });
  is([Srs.record(c1.id).rt, Srs.record(c1.id).rtc], [3200, 1], 'grade({ rtMs: 3200 }) stores rt and rtc');
  is([S.slowKnown(2500).map((c) => c.id), S.slowKnown(4000)], [[c1.id], []], 'slowKnown(2500) surfaces slow recalled cards');
  /* isLeech flags l >= 5 */
  const c4 = CARDS.find((c) => c.id === 'hg-い');
  const c5 = CARDS.find((c) => c.id === 'hg-う');
  Srs.replace({
    [c4.id]: { b: 1, iv: 1, d: past, s: 6, l: 4, st: 1, df: 8, lr: past },
    [c5.id]: { b: 1, iv: 1, d: past, s: 7, l: 5, st: 1, df: 9, lr: past },
  });
  is([S.isLeech(c4), S.isLeech(c5)], [false, true], 'isLeech flags cards with lapses >= 5');
}

/* ---- sentenceChunks and mode: "build" across all buildable built-in phrases ---- */
{
  const { QuizSession: S, CARDS, sentenceChunks } = app({ deck: 'Basic grammar', mode: 'build', learn: false });
  is(S.setMode('build'), true, 'setMode accepts build');
  const tokyo = CARDS.find((c) => c.id === 'p:とうきょうにいきます');
  S.state.current = tokyo;
  S.repick();
  is([S.state.mode, S.building()], ['build', true], 'build mode activates on buildable phrase cards');

  const phrases = CARDS.filter((c) => c.type === 'phrase' && !c.custom);
  const buildable = [];
  const bad = [];
  for (const p of phrases) {
    const chunks = sentenceChunks(p);
    if (!chunks) continue;
    buildable.push(p.id);
    if (chunks.length < 3 || chunks.length > 8) bad.push(`${p.id}: len=${chunks.length}`);
    if (chunks.map((x) => x.kana).join('') !== p.kana.join('')) bad.push(`${p.id}: mismatch`);
    if (chunks.some((x) => !x.kana || !x.text)) bad.push(`${p.id}: empty chunk`);
  }
  is(buildable.length >= 50, true, `many built-in phrases are buildable (${buildable.length})`);
  is(bad, [], 'every buildable phrase yields 3-8 chunks whose joined .kana equals c.kana.join("")');

  /* verify kanji mode preserves exact kana concatenation */
  S.saveSettings({ kanji: true });
  const badKanji = [];
  for (const p of phrases) {
    const chunks = sentenceChunks(p);
    if (!chunks) continue;
    if (chunks.map((x) => x.kana).join('') !== p.kana.join('')) badKanji.push(p.id);
  }
  is(badKanji, [], 'sentenceChunks with kanji=true still joins to exact c.kana.join("")');
}

done();
