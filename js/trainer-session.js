"use strict";
/* Kana Trainer — the quiz engine, with no DOM in it: the stored progress
   record (Srs) and the session state machine (QuizSession) that the Quiz
   view drives. Runs under node as-is — see tools/test-session.mjs.         */

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/* --------------------------- SRS scheduler ------------------------------- */
const Srs = (() => {
  const load = () => cleanProg(store.get(KEYS.progress)) || Object.create(null);
  let prog = load(); /* id -> {b,d,s,l,e?,iv?} */

  const record = (id) => prog[id];
  const isKnown = (p) => !!p && p.b >= CONFIG.knownBox;
  const save = () => store.set(KEYS.progress, prog);

  /* Records written before ids became content-based — in storage or in an
     old export file — are renamed on the way in. Custom decks used
     u:<deck>:<line>; the frozen phrase/kanji table is js/legacy-ids.js.     */
  const adopt = (raw) => {
    const map = { ...LEGACY_IDS };
    Custom.decks.forEach((d) => customIds(d).forEach((id, i) => { map[`u:${d.name}:${i}`] = id; }));
    return migrateIds(raw, map);
  };
  {
    const [moved, changed] = adopt(prog);
    if (changed) { prog = moved; save(); }
  }

  /* practice: an extra rep (sprint, lapse drill) — see practiceRecord.
     learnedToday: a first grade that follows an introduction — see nextRecord.
     val: boolean (false=Again, true=Good) or FSRS grade 1..4.
     @returns true if the card should resurface this session */
  function grade(card, val, { practice = false, learnedToday = false, now = Date.now() } = {}) {
    const good = typeof val === "number" ? val > 1 : !!val;
    const before = prog[card.id];
    const after = practice ? practiceRecord(before, val, now) : nextRecord(before, val, now, learnedToday);
    if (after !== before) { prog[card.id] = after; save(); }
    const todayKey = ymd(new Date(now));
    const days = cleanDays(store.get(KEYS.days));
    days[todayKey] = (days[todayKey] || 0) + 1;
    store.set(KEYS.days, days);
    return !good;
  }

  /* undo support: put a card's record back exactly as it was (null = unseen) */
  function restore(id, rec) {
    if (rec) prog[id] = rec; else delete prog[id];
    save();
  }

  return {
    record, isKnown, grade, restore,
    days: () => cleanDays(store.get(KEYS.days)),
    all: () => prog,
    replace(next) { prog = adopt(next || {})[0]; save(); },
    reset() { prog = Object.create(null); save(); },
    reload() { prog = load(); }, /* another tab wrote the record */
  };
})();

/* A character counts as learned once it has been answered right at least
   once (its next review is a day or more away). Glyphs that are not cards —
   small っ, ー, a fill-in box — never hold anything back.                   */
const learnedChar = (g) => {
  const id = CHAR_ID[g];
  if (!id) return true;
  const p = Srs.record(id);
  return !!p && p.b >= 1;
};
/* a phrase or kanji card the learner can already read, kana by kana */
const readableCard = (c) => (c.type === "phrase" ? c.kana : c.type === "kanji" ? splitMorae(c.furi) : []).every(learnedChar);

/* ---------------------------- Remembered mix-ups -------------------------- */
/* Every wrong pick in a choice question is kept as "you answered X for Y".
   They feed the distractors (so the options trap you where you actually
   slip), the "Your mix-ups" deck and the Progress list.                    */
const Confuse = (() => {
  let data = cleanConfuse(store.get(KEYS.confuse));
  const save = () => store.set(KEYS.confuse, data);
  const count = (a, b) => (data[a]?.[b] || 0) + (data[b]?.[a] || 0);
  return {
    note(right, wrong) {
      if (!right || !wrong || right === wrong) return;
      (data[right] ||= Object.create(null))[wrong] = Math.min(999, (data[right][wrong] || 0) + 1);
      save();
    },
    unnote(right, wrong) {
      if (!right || !wrong || !data[right]?.[wrong]) return;
      if (--data[right][wrong] <= 0) delete data[right][wrong];
      if (!Object.keys(data[right]).length) delete data[right];
      save();
    },
    /* glyphs mixed up with g, most often first */
    related(g) {
      const seen = new Set();
      Object.keys(data[g] || {}).forEach((w) => seen.add(w));
      Object.entries(data).forEach(([r, ws]) => { if (g in ws) seen.add(r); });
      return [...seen].sort((a, b) => count(g, b) - count(g, a));
    },
    /* unordered pairs [{a, b, n}], most mixed up first */
    pairs() {
      const out = new Map();
      Object.entries(data).forEach(([r, ws]) => Object.keys(ws).forEach((w) => {
        const [a, b] = [r, w].sort(), k = a + "|" + b;
        if (!out.has(k)) out.set(k, { a, b, n: count(a, b) });
      }));
      return [...out.values()].sort((x, y) => y.n - x.n);
    },
    glyphs() { return new Set(Object.entries(data).flatMap(([r, ws]) => [r, ...Object.keys(ws)])); },
    all: () => data,
    replace(next) { data = cleanConfuse(next); save(); },
    reload() { data = cleanConfuse(store.get(KEYS.confuse)); },
    reset() { data = Object.create(null); save(); },
  };
})();

/* ----------------------------- Quiz session ------------------------------ */
/* The state machine behind the Quiz tab: which deck, what's queued, the
   card in play, grading, undo, the daily new-card allowance and the sprint.
   The view (js/trainer-quiz.js) calls in, then draws whatever state it finds. */
const QuizSession = (() => {
  const DEFAULTS = { deck: "All decks", dir: "jp", mode: "flip", newn: 10, speak: true, learn: true, fonts: false, kanji: false, fourGrade: false };
  const VALID_DIRS = ["jp", "en", "mix"];
  const VALID_MODES = ["flip", "type", "listen", "match", "hear", "cloze", "mixed"];
  /* modes: flip · type · listen · match · hear (hear a sound, pick its kana) · cloze · mixed */
  const settings = Object.assign({}, DEFAULTS, store.getObj(KEYS.settings));
  if (!VALID_DIRS.includes(settings.dir)) settings.dir = DEFAULTS.dir;
  if (!VALID_MODES.includes(settings.mode)) settings.mode = DEFAULTS.mode;
  settings.newn = typeof settings.newn === "number" && Number.isFinite(settings.newn)
    ? Math.max(0, Math.min(50, Math.round(settings.newn)))
    : DEFAULTS.newn;
  settings.speak = !!settings.speak;
  settings.learn = settings.learn !== false;
  settings.fonts = !!settings.fonts;
  settings.kanji = !!settings.kanji;
  settings.fourGrade = !!settings.fourGrade;
  /* intro: the card in play is being shown, not asked (learn-then-test).
     practice: the queue is an extra-reps drill, graded via practiceRecord.
     bonusNew / bonusDay: new cards asked for on top of today's allowance.
     pending: a drill is loaded and waits for the Quiz tab to open.
     mode: how the card in play is asked — the chosen mode, or for "mixed"
       whichever format suits it. force: a drill's own format.
     choices: the options of a pick-one question, fixed for the card.
     font: typeface class when vary-fonts is enabled ("gothic"|"mincho"|"hand"|""). */
  const session = { queue: [], current: null, face: "jp", revealed: false, verdict: null, intro: false,
                    reviewed: 0, correct: 0, missed: [], pending: false,
                    practice: false, bonusNew: 0, bonusDay: "", mode: "flip", force: null, choices: [], font: "" };
  const introduced = new Set(); /* ids shown as an introduction this session */
  const undoStack = []; /* up to 20 grades deep */
  let sprint = null;    /* {count} while a 60s sprint runs — the view owns the clock */
  let lastConfuse = null; /* [right, wrong] noted on the current card, for undo */

  const TRICKY_CHARS = new Set(TRICKY.flatMap((p) => p.g));
  const COMPOSITE = {
    "All decks": () => CARDS,
    "All characters": () => CARDS.filter((c) => c.type === "char"),
    "All phrases": () => CARDS.filter((c) => c.type === "phrase"),
    "Look-alikes": () => CARDS.filter((c) => c.type === "char" && TRICKY_CHARS.has(c.char)),
    /* the characters you have actually confused, and their other script */
    "Your mix-ups": () => {
      const g = Confuse.glyphs();
      return CARDS.filter((c) => c.type === "char" && (g.has(c.char) || g.has(counterpart(c))));
    },
  };
  /* own-property checks: a deck name can arrive from the URL hash, and
     "constructor" must not resolve to Object.prototype's                    */
  const isDeck = (name) => Object.hasOwn(COMPOSITE, name) || DECK_ORDER.includes(name);
  const deckCards = () =>
    (Object.hasOwn(COMPOSITE, settings.deck) ? COMPOSITE[settings.deck]() : deckMembers(settings.deck));
  if (!isDeck(settings.deck)) settings.deck = DEFAULTS.deck; /* a stored deck that no longer exists */

  /* The new-card allowance is per day, counted when a card is first graded
     — so reloading, switching tabs or peeking at a card never spends it.   */
  const newToday = (day = ymd()) => { const r = store.get(KEYS.newDay); return r && r.day === day && Number.isFinite(r.n) ? r.n : 0; };
  const addNewToday = (by, day = ymd()) => store.set(KEYS.newDay, { day, n: Math.max(0, newToday(day) + by) });
  const newBudget = () => {
    const today = ymd();
    const bonus = session.bonusDay === today ? session.bonusNew : 0;
    return Math.max(0, settings.newn + bonus - newToday(today));
  };

  const counterpart = (c) => H2K[c.char] || K2H[c.char] || "";
  const clozeOf = (c) => (c && c.type === "phrase" && typeof PHRASE_CLOZE !== "undefined" ? PHRASE_CLOZE[c.id] || null : null);
  const pickFace = (c = session.current) => {
    const raw = session.force || settings.mode;
    const m = c && raw !== "mixed" ? modeFor(c, "jp", !!sprint) : raw;
    return m === "listen" || m === "hear" || m === "match" || m === "cloze" ? "jp"
      : settings.dir === "mix" ? (Math.random() < 0.5 ? "jp" : "en") : settings.dir;
  };
  const listening = () => session.mode === "listen" && session.face === "jp";
  const hearing = () => session.mode === "hear" && session.current?.type === "char" && session.face === "jp";
  const matching = () => session.mode === "match" && session.current?.type === "char" && counterpart(session.current);
  const clozing = () => session.mode === "cloze" && !!clozeOf(session.current);
  const typedApplies = () => (session.mode === "type" || session.mode === "listen") && session.face === "jp";

  /* Mixed: harder ways of recalling a card as it settles in. Recognising
     among options comes first, typing it from memory last — the retrieval
     that is hardest at the time is the one that lasts.                     */
  const canListen = (c) => hasClip(c) && c.type !== "kanji";
  const ladder = (c) => (c.type === "char"
    ? [counterpart(c) && "match", "hear", "type", canListen(c) && "listen"].filter(Boolean)
    : c.custom ? ["flip"] : ["flip", clozeOf(c) && "cloze", "type", canListen(c) && "listen"].filter(Boolean));
  function modeFor(c, face, racing = false) {
    const m = session.force || settings.mode;
    if (m === "match" && (c.type !== "char" || !counterpart(c))) return c.type === "char" ? "hear" : "flip";
    if (m === "hear" && c.type !== "char") return c.custom ? "flip" : "listen"; /* nothing to pick between */
    if (m === "cloze" && !clozeOf(c)) return c.custom ? "flip" : "type";
    if (m !== "mixed") return m;
    if (face !== "jp") return "flip";
    if (racing) return c.type === "char" && counterpart(c) ? "match" : "type";
    const rungs = ladder(c), level = Srs.record(c.id)?.b || 0;
    const pool = rungs.slice(0, Math.min(rungs.length, 1 + level));
    const fresh = pool.filter((x) => x !== session.mode); /* not the same question twice running */
    const from = fresh.length ? fresh : pool;
    return from[Math.floor(Math.random() * from.length)];
  }

  /* options for a pick-one question: the right glyph, then the ones you have
     actually confused it with, then its look-alikes, then random fill       */
  const KATA = /^[ァ-ヶー]+$/;
  const PARTICLES = ["は", "が", "を", "に", "で", "の", "も"];
  const FONTS = ["gothic", "mincho", "hand"];
  const CHAR_ROM = Object.assign(Object.create(null), Object.fromEntries(CARDS.filter((x) => x.type === "char").map((x) => [x.char, x.rom])));
  function makeChoices(c) {
    if (clozing()) {
      const [, right, , ban = []] = clozeOf(c);
      const others = shuffle(PARTICLES.filter((p) => p !== right && !ban.includes(p))).slice(0, 3);
      return shuffle([right, ...others]);
    }
    const hear = hearing(), right = hear ? c.char : counterpart(c);
    const kata = KATA.test(right), opts = [right];
    const add = (g) => {
      if (!g || opts.length >= 4 || opts.includes(g)) return;
      if (!CHAR_ROM[g] || g.length !== right.length || KATA.test(g) !== kata) return;
      if (!hear && !H2K[g] && !K2H[g]) return;
      /* in Hear mode, never offer homophones (じ/ぢ, ず/づ, お/を) — by ear they are identical */
      if (hear && opts.some((o) => CHAR_ROM[o] === CHAR_ROM[g])) return;
      opts.push(g);
    };
    const inScript = (g) => (kata ? (K2H[g] !== undefined ? g : H2K[g]) : (H2K[g] !== undefined ? g : K2H[g]));
    Confuse.related(right).forEach(add);
    const trickyOpts = [];
    TRICKY.forEach((p) => {
      if (p.g.includes(c.char) || p.g.includes(right)) p.g.forEach((g) => trickyOpts.push(inScript(g)));
    });
    shuffle(trickyOpts).forEach(add);
    const pool = CARDS.filter((x) =>
      x.type === "char" && x.char.length === right.length && KATA.test(x.char) === kata && (hear || counterpart(x))
    ).map((x) => x.char);
    for (let i = 0; opts.length < 4 && i < 200; i++) add(pool[Math.floor(Math.random() * pool.length)]);
    return shuffle(opts);
  }
  /* settle how the card in play is asked; call whenever it or its face changes */
  function arrange() {
    const c = session.current;
    session.mode = c ? modeFor(c, session.face, !!sprint) : settings.mode;
    session.choices = c && (matching() || hearing() || clozing()) ? makeChoices(c) : [];
    session.font = c && settings.fonts ? FONTS[Math.floor(Math.random() * FONTS.length)] : "";
  }
  /* the learner picked an option: right, or one more mix-up to remember */
  function choose(glyph) {
    const c = session.current;
    if (!c || session.revealed || !session.choices.includes(glyph)) return;
    const cl = clozing();
    const right = cl ? clozeOf(c)[1] : hearing() ? c.char : counterpart(c), ok = glyph === right;
    if (!ok && !cl) { Confuse.note(right, glyph); lastConfuse = [right, glyph]; }
    else lastConfuse = null;
    reveal({ ok, got: glyph });
  }

  function saveSettings(patch) {
    Object.assign(settings, patch);
    if (!VALID_DIRS.includes(settings.dir)) settings.dir = DEFAULTS.dir;
    if (!VALID_MODES.includes(settings.mode)) settings.mode = DEFAULTS.mode;
    if (typeof settings.newn !== "number" || !Number.isFinite(settings.newn)) settings.newn = DEFAULTS.newn;
    else settings.newn = Math.max(0, Math.min(50, Math.round(settings.newn)));
    store.set(KEYS.settings, settings);
  }

  const isDueRecord = (p, now) => !!p && (p.d <= now || (p.b === 0 && p.iv === 0));

  /* keep: the card already on screen — left out of the queue so it doesn't
     come straight back, and counted against the allowance if it's new      */
  function buildQueue(keep = null) {
    const now = Date.now(), cards = deckCards().filter((c) => c !== keep);
    const due = shuffle(cards.filter((c) => isDueRecord(Srs.record(c.id), now)));
    const budget = Math.max(0, newBudget() - (keep && !Srs.record(keep.id) ? 1 : 0));
    /* new cards arrive in pedagogical order (chart/deck order), not shuffled */
    const fresh = cards.filter((c) => !Srs.record(c.id)).slice(0, budget);
    session.practice = false;
    session.force = null;
    session.queue = [...due];
    fresh.forEach((c, i) =>
      session.queue.splice(Math.min(session.queue.length, (i + 1) * CONFIG.interleaveEvery + i), 0, c));
  }

  /* deal the next card (null when the queue has run dry) */
  function next() {
    session.current = session.queue.shift() || null;
    /* a finished drill flows straight back into the scheduled queue */
    if (!session.current && session.practice) { buildQueue(); session.current = session.queue.shift() || null; }
    session.face = pickFace();
    arrange();
    session.revealed = false;
    session.verdict = null;
    lastConfuse = null;
    /* Learn, then test: a card never seen before is shown in full first and
       asked a few cards later, instead of being a question you can only
       fail. Practice drills only hold cards that already have a record.   */
    const c = session.current;
    session.intro = !!c && settings.learn !== false && !session.practice
      && !Srs.record(c.id) && !introduced.has(c.id);
    return c;
  }

  /* the learner has taken the new card in: bring it back as a question */
  function learned() {
    const c = session.current;
    if (!c || !session.intro) return;
    introduced.add(c.id);
    session.queue.splice(Math.min(CONFIG.requeueGap, session.queue.length), 0, c);
    next();
  }
  /* "I already know this": skip the introduction and grade it as known */
  function knowIt() {
    if (!session.intro) return;
    session.intro = false;
    grade(true, { wasIntro: true });
  }

  function reveal(verdict) {
    session.revealed = true;
    session.verdict = verdict;
  }

  /* ---- 60s sprint: random cards against the clock. Speed practice, not
     review — grades go through practiceRecord, so a streak of hits can't
     push cards weeks ahead of schedule.                                    */
  const sprintCards = () => deckCards().filter((c) => !c.custom);
  function nextSprintCard() {
    const cards = sprintCards();
    /* avoid showing the same card twice running when there's a choice */
    let c;
    do { c = cards[Math.floor(Math.random() * cards.length)]; }
    while (cards.length > 1 && c === session.current);
    session.current = c;
    session.face = "jp";
    arrange();
    session.revealed = false;
    session.verdict = null;
    session.intro = false;
  }
  /* @returns false when the deck has nothing a sprint can use */
  function startSprint() {
    if (!sprintCards().length) return false;
    sprint = { count: 0 };
    nextSprintCard();
    return true;
  }
  /* completed: the minute ran out, so the score can stand as a best.
     @returns {count, best, isBest} */
  function endSprint(completed) {
    const count = sprint ? sprint.count : 0;
    sprint = null;
    session.current = null;
    const bests = Object.assign(Object.create(null), store.getObj(KEYS.sprint));
    const before = Object.hasOwn(bests, settings.deck) ? bests[settings.deck] : 0;
    const isBest = completed && count > before;
    if (isBest) { bests[settings.deck] = count; store.set(KEYS.sprint, bests); }
    return { count, best: isBest ? count : before, isBest };
  }

  function grade(val, { wasIntro = false } = {}) {
    const c = session.current;
    if (!c || session.intro) return;
    const good = typeof val === "number" ? val > 1 : !!val;
    if (sprint) {
      if (good) sprint.count++;
      Srs.grade(c, val, { practice: true });
      nextSprintCard();
      return;
    }
    const now = Date.now(), today = ymd(new Date(now));
    const prev = Srs.record(c.id);
    const step = {
      card: c,
      prevProg: prev ? { ...prev } : null,
      queue: [...session.queue],
      reviewed: session.reviewed,
      correct: session.correct,
      practice: session.practice,
      force: session.force,
      wasNew: false,
      wasMissed: !good,
      wasIntro,
      face: session.face,
      mode: session.mode,
      choices: [...session.choices],
      day: today,
      confuse: lastConfuse,
    };
    undoStack.push(step);
    if (undoStack.length > 20) undoStack.shift();
    if (!good) session.missed.push(c);
    if (good) session.correct++;
    if (Srs.grade(c, val, { practice: session.practice, learnedToday: introduced.has(c.id), now }))
      session.queue.splice(Math.min(CONFIG.requeueGap, session.queue.length), 0, c);
    if (!prev && Srs.record(c.id)) { step.wasNew = true; addNewToday(1, today); }
    session.reviewed++;
    next();
  }

  /* @returns true when a grade was taken back */
  function undo() {
    if (sprint) return false;
    const u = undoStack.pop();
    if (!u) return false;
    Srs.restore(u.card.id, u.prevProg);
    if (u.wasNew && u.day === ymd()) addNewToday(-1);
    if (u.confuse) Confuse.unnote(u.confuse[0], u.confuse[1]);
    if (u.day) {
      const days = cleanDays(store.get(KEYS.days));
      if (days[u.day] > 1) days[u.day]--;
      else delete days[u.day];
      store.set(KEYS.days, days);
    }
    session.queue = u.queue;
    session.current = u.card;
    session.practice = u.practice;
    session.force = u.force;
    session.face = u.face;
    session.mode = u.mode;
    session.choices = u.choices;
    session.revealed = false;
    session.verdict = null;
    session.intro = u.wasIntro;
    lastConfuse = null;
    session.reviewed = u.reviewed;
    session.correct = u.correct;
    if (u.wasMissed && session.missed[session.missed.length - 1]?.id === u.card.id) session.missed.pop();
    return true;
  }

  /* counts for the current deck, plus where the session stands */
  function stats() {
    const now = Date.now();
    let unseen = 0, learning = 0, known = 0, due = 0;
    deckCards().forEach((c) => {
      const p = Srs.record(c.id);
      if (!p) return unseen++;
      Srs.isKnown(p) ? known++ : learning++;
      if (isDueRecord(p, now)) due++;
    });
    return { unseen, learning, known, due,
      left: sprint ? 0 : session.queue.length + (session.current ? 1 : 0),
      reviewed: session.reviewed, correct: session.correct,
      canUndo: undoStack.length > 0 && !sprint };
  }

  /* cards missed this session, each once, for the end-of-queue summary */
  const missed = () => [...new Map(session.missed.map((c) => [c.id, c])).values()].slice(0, 15);
  const unseenCount = () => deckCards().filter((c) => !Srs.record(c.id)).length;

  /* past today's allowance on request — sized so exactly n fit, whatever
     the allowance is set to now                                            */
  function learnMore(n) {
    const today = ymd();
    session.bonusDay = today;
    session.bonusNew = n + newToday(today) - settings.newn;
    buildQueue();
    next();
  }

  /* focused drill on an explicit card list (e.g. the lapse list) */
  function drill(cards, { mode = null } = {}) {
    sprint = null;
    undoStack.length = 0;
    session.queue = [...cards];
    session.practice = true;
    session.force = mode;
    session.pending = true;
  }

  /* unscheduled practice drill of the current deck */
  function practiceDeck(limit) {
    const pool = shuffle([...deckCards()]);
    const cards = Number.isFinite(limit) && limit > 0 ? pool.slice(0, limit) : pool;
    if (!cards.length) return false;
    sprint = null;
    undoStack.length = 0;
    session.queue = cards;
    session.practice = true;
    session.force = null;
    session.pending = false;
    next();
    return true;
  }

  /* ignores names that aren't decks — the hash can ask for anything.
     @returns true when the deck changed hands */
  function setDeck(name) {
    if (!isDeck(name)) return false;
    saveSettings({ deck: name });
    undoStack.length = 0;
    session.current = null; /* the card on screen belongs to the old deck */
    session.force = null;
    session.pending = false;
    return true;
  }

  /* Entering the quiz: pick up newly due cards, but keep the card that was
     on screen rather than dealing a new one every visit.
     @returns false while a sprint owns the screen */
  function resume() {
    if (sprint) return false;
    if (session.pending) { session.pending = false; next(); }
    else if (session.current) {
      if (!session.practice) {
        /* keep freshly missed / re-queued cards in their original order */
        const now = Date.now();
        const requeued = session.queue.filter((c) => {
          const p = Srs.record(c.id);
          return p && p.d > now && p.b === 0;
        });
        buildQueue(session.current);
        requeued.forEach((c, idx) => {
          if (!session.queue.includes(c))
            session.queue.splice(Math.min(CONFIG.requeueGap + idx, session.queue.length), 0, c);
        });
      }
    } else { buildQueue(); next(); }
    return true;
  }

  /* start over from the stored record (after an import) */
  function restart() {
    sprint = null;
    undoStack.length = 0;
    introduced.clear();
    session.reviewed = 0;
    session.correct = 0;
    session.missed = [];
    session.bonusNew = 0;
    session.bonusDay = "";
    buildQueue();
    next();
  }
  /* forget everything learned */
  function wipe() {
    Srs.reset();
    Confuse.reset();
    store.set(KEYS.newDay, null);
    store.set(KEYS.days, {});
    store.set(KEYS.sprint, {});
    store.set(KEYS.notes, {});
    restart();
  }
  /* preview the next interval (days, 0 for relearn, or null when unchanged) */
  function previewInterval(c, g, now = Date.now()) {
    if (!c) return null;
    const prev = Srs.record(c.id);
    const rec = session.practice
      ? practiceRecord(prev, g, now)
      : nextRecord(prev, g, now, introduced.has(c.id));
    if (rec === prev) return null;
    return rec ? rec.iv : 0;
  }

  return {
    settings, state: session,
    isDeck, deckCards, counterpart, clozeOf, listening, hearing, matching, clozing, typedApplies, choose,
    saveSettings, buildQueue, next, reveal, learned, knowIt,
    setMode(m) {
      if (!VALID_MODES.includes(m)) return false;
      session.force = null;
      saveSettings({ mode: m });
      return true;
    },
    repick() { session.face = sprint ? "jp" : pickFace(); arrange(); session.revealed = false; session.verdict = null; },
    repickFont() { session.font = session.current && settings.fonts ? FONTS[Math.floor(Math.random() * FONTS.length)] : ""; },
    sprinting: () => !!sprint, sprintCount: () => (sprint ? sprint.count : 0),
    sprintCards, nextSprintCard, startSprint, endSprint,
    grade, undo, previewInterval, stats, missed, unseenCount, newToday, learnMore,
    drill, practiceDeck, setDeck, resume, restart, wipe,
  };
})();
