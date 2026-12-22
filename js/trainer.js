"use strict";
/* Kana Trainer — start-up: switches between the Study, Quiz, Speak and
   Progress views, keeps the URL hash in step, and wires the pieces together.

   The app is plain scripts loaded in order by trainer.html, sharing globals:
     store.js          keys + safe storage + audio prefs
     srs.js            scheduler and record helpers (pure)
     kana-data.js, trainer-data.js, legacy-ids.js   data tables
     trainer-romaji.js   answer checking (pure)
     trainer-cards.js    CARDS, decks, custom CSV decks
     trainer-session.js  Srs + QuizSession — the quiz engine, no DOM
     trainer-ui.js       DOM helpers, speech, player
     trainer-study.js / trainer-quiz.js / trainer-shadow.js / trainer-progress.js   the views
     trainer.js          this file                                            */

/* ------------------------------- Tabs ------------------------------------ */
let currentMode = "study";
function syncHash() {
  const sec = StudyView.current();
  const h = currentMode === "study" ? "study" + (sec !== "all" ? "/" + sec : "") : currentMode;
  history.replaceState(null, "", "#" + h);
}
function updateDueBadge(){
  const now = Date.now();
  let due = 0;
  CARDS.forEach((c) => {
    if (typeof Suspend !== "undefined" && Suspend.has(c.id)) return;
    if (typeof Bury !== "undefined" && Bury.has(c.id)) return;
    if (isDueRecord(Srs.record(c.id), now)) due++;
  });
  document.querySelectorAll('.tab[data-mode="quiz"]').forEach((tab) => {
    let b = tab.querySelector('.badge');
    if (!b) { b = document.createElement('i'); b.className = 'badge'; tab.appendChild(b); }
    b.textContent = due > 99 ? '99+' : due;
    b.hidden = !due;
    /* the badge alone would read as "Quiz 3" */
    if (due) tab.setAttribute('aria-label', `Quiz, ${due} due`); else tab.removeAttribute('aria-label');
  });
  window.kanaUpdateNavDue?.();
}

let modeInitialized = false;
/* keepFocus: the switch came from a tab itself (click or arrow keys), so
   focus stays there; any other switch moves it into the new panel.          */
function setMode(mode, { keepFocus = false, force = false, skipStart = false } = {}) {
  if (modeInitialized && mode === currentMode && !force) return;
  if (typeof DeckMenu !== "undefined" && typeof DeckMenu.close === "function") DeckMenu.close();
  currentMode = mode;
  document.body.className = document.body.className.replace(/mode-\w+/g, "").trim();
  document.body.classList.add("mode-" + mode);
  /* two tablists (top bar, phone bottom bar) share the four panels; only
     the selected tab of each is in the Tab order                            */
  document.querySelectorAll(".tab").forEach((t) => {
    const on = t.dataset.mode === mode;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
  });
  Player.stop();
  if (typeof Dialogues !== "undefined") Dialogues.stop();
  if (mode !== "quiz") Quiz.leave();
  if (mode !== "shadow") Shadow.stop();
  if (mode === "quiz" && !skipStart) Quiz.start();
  if (mode === "study") StudyView.refresh();
  if (mode === "shadow" && !skipStart) Shadow.start();
  if (mode === "progress") Progress.render();
  syncHash();
  if (modeInitialized) window.scrollTo({ top: 0, behavior: "instant" });
  /* move keyboard/screen-reader focus into the newly shown panel (unless
     the panel already focused a control, such as the quiz answer box)      */
  const panel = $("view-" + mode);
  if (modeInitialized && !keepFocus && panel && !panel.contains(document.activeElement))
    panel.focus({ preventScroll: true });
  modeInitialized = true;
}

/* ------------------------- Auto-Pilot daily plan ------------------------- */
const AP_BAR_KEY = "kanaAutoBar.v1";
const AP_STEPS = [
  ["srs", "1", "Reviews"],
  ["drill", "2", "Drill"],
  ["read", "3", "Read"],
  ["speak", "4", "Speak"],
];

function computeWeaknesses() {
  const g = Confuse.glyphs();
  const active = (c) => !QuizSession.isSuspended(c.id) && !QuizSession.isBuried(c.id);
  const mixCards = CARDS.filter((c) =>
    c.type === "char" && active(c)
    && (g.has(c.char) || g.has(H2K[c.char] || K2H[c.char] || ""))
  );
  const mixPairs = typeof Confuse.top === "function" ? Confuse.top(10) : Confuse.pairs().slice(0, 10);
  const mixes = mixCards.length ? mixPairs.length : 0;
  const slowCards = (typeof QuizSession.slowKnown === "function" ? QuizSession.slowKnown(2500) : []).filter(active);
  const lapsedCards = CARDS
    .filter((c) => (Srs.record(c.id)?.l || 0) >= 3 && active(c))
    .sort((a, b) => (Srs.record(b.id)?.l || 0) - (Srs.record(a.id)?.l || 0));
  return {
    mixes,
    slow: slowCards.length,
    lapses: lapsedCards.length,
    mixCards,
    slowCards,
    lapsedCards,
  };
}

function renderAutoBar() {
  const bar = $("ap-bar");
  if (!bar) return;
  if (typeof AutoPilot === "undefined") {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const state = AutoPilot.today();
  const next = AutoPilot.nextStep(state);
  const sum = $("ap-summary");
  if (sum) sum.textContent = state.allDone ? "Today's plan · 4/4 ✓" : `Today's plan · ${state.done}/4`;

  for (const [step, num, label] of AP_STEPS) {
    const chip = bar.querySelector(`[data-ap-step="${step}"]`);
    if (!chip) continue;
    const isDone = !!state.steps?.[step];
    const isNext = step === next;
    chip.classList.toggle("done", isDone);
    chip.classList.toggle("next", isNext);
    if (isNext) chip.setAttribute("aria-current", "step");
    else chip.removeAttribute("aria-current");
    chip.setAttribute("aria-label", `${num}. ${label}${isDone ? " — completed" : isNext ? " — up next" : ""}`);
    const mark = chip.querySelector(".ap-mark");
    if (mark) mark.textContent = isDone ? "✓" : num;
  }

  const go = $("ap-go");
  if (go) {
    let goText = "✓ Today's plan done";
    if (next === "srs") {
      goText = state.done === 0 ? "Start: Daily reviews →" : "Next: Daily reviews →";
    } else if (next === "drill") {
      const { mixes, slow, lapses } = computeWeaknesses();
      const pick = AutoPilot.pickNextWeakness({ mixes, slow, lapses });
      const drillLabel = {
        mix: "Next: Drill mix-ups →",
        slow: "Next: Drill slow recalls →",
        lapses: "Next: Drill lapses →",
        pitch: "Next: Pitch drill →",
        conj: "Next: Conjugation drill →",
      }[pick?.kind];
      goText = drillLabel || "Next: Weakness drill →";
    } else if (next === "read") {
      goText = "Next: Read dialogue →";
    } else if (next === "speak") {
      goText = "Next: Shadowing →";
    }
    go.textContent = goText;
    go.classList.toggle("all-done", !next);
  }

  const backup = $("ap-backup");
  if (backup) backup.hidden = !AutoPilot.backupDue();
}

function runAutoStep(step) {
  if (step === "next") {
    if (typeof AutoPilot === "undefined") { setMode("quiz"); return; }
    const next = AutoPilot.nextStep(AutoPilot.today());
    if (!next) {
      toast("Today's 4-step plan is complete!");
      if (!modeInitialized) setMode("progress");
      return;
    }
    return runAutoStep(next);
  }
  if (step === "srs") {
    let switched = false;
    if (QuizSession.stats().due === 0 && QuizSession.settings.deck !== "All decks") {
      const now = Date.now();
      const allDue = CARDS.some((c) =>
        !QuizSession.isSuspended(c.id) && !QuizSession.isBuried(c.id) && isDueRecord(Srs.record(c.id), now)
      );
      if (allDue) {
        Quiz.setDeck("All decks");
        switched = true;
      }
    }
    const wasPractice = QuizSession.state.practice;
    if (wasPractice) {
      QuizSession.state.practice = false;
      QuizSession.state.force = null;
      QuizSession.state.current = null;
    }
    setMode("quiz", { force: switched || wasPractice || !QuizSession.state.current });
    return;
  }
  if (step === "drill") {
    const { mixes, slow, lapses, mixCards, slowCards, lapsedCards } = computeWeaknesses();
    const pick = typeof AutoPilot !== "undefined"
      ? AutoPilot.pickNextWeakness({ mixes, slow, lapses })
      : { kind: mixes ? "mix" : slow ? "slow" : lapses ? "lapses" : "pitch", href: "guide.html#/pron" };
    if (pick?.kind === "mix" && mixCards.length) {
      const mode = mixCards.some((c) => H2K[c.char] || K2H[c.char]) ? "match" : "hear";
      Quiz.drillCards(shuffle([...mixCards]), { mode });
      setMode("quiz", { force: true });
      return;
    }
    if (pick?.kind === "slow" && slowCards.length) {
      Quiz.drillCards(slowCards.slice(0, 12));
      setMode("quiz", { force: true });
      return;
    }
    if (pick?.kind === "lapses" && lapsedCards.length) {
      Quiz.drillCards(lapsedCards.slice(0, 15));
      setMode("quiz", { force: true });
      return;
    }
    if (pick?.href) {
      if (!modeInitialized || /^#(auto|drill\/weak)$/i.test(location.hash)) {
        history.replaceState(null, "", "#quiz");
      }
      location.href = pick.href;
      return;
    }
    setMode("quiz");
    return;
  }
  if (step === "read") {
    const readIds = typeof AutoPilot !== "undefined" ? (AutoPilot.today().readIds || []) : [];
    const dlg = typeof AutoPilot !== "undefined" && typeof DIALOGUES !== "undefined" && typeof Dialogues !== "undefined"
      ? AutoPilot.pickNextDialogue(DIALOGUES, Dialogues.coverage, readIds)
      : (typeof DIALOGUES !== "undefined" ? DIALOGUES[0] : null);
    setMode("study");
    if (dlg && typeof StudyView.focusDialogue === "function") StudyView.focusDialogue(dlg.id);
    else StudyView.go("dialogues");
    return;
  }
  if (step === "speak") {
    const readIds = typeof AutoPilot !== "undefined" ? (AutoPilot.today().readIds || []) : [];
    const dlg = typeof AutoPilot !== "undefined" && typeof DIALOGUES !== "undefined" && typeof Dialogues !== "undefined"
      ? AutoPilot.pickNextDialogue(DIALOGUES, Dialogues.coverage, readIds)
      : null;
    setMode("shadow", { skipStart: true });
    if (typeof Shadow.startAuto === "function") Shadow.startAuto(dlg?.id);
    else Shadow.start();
  }
}

function wireAutoBar() {
  const bar = $("ap-bar");
  if (!bar) return;
  const setCollapsed = (min) => {
    bar.classList.toggle("collapsed", min);
    const tog = $("ap-toggle");
    if (tog) {
      tog.setAttribute("aria-expanded", String(!min));
      tog.setAttribute("aria-label", min ? "Show today's plan" : "Hide today's plan");
      tog.title = min ? "Expand today's plan" : "Collapse today's plan";
      tog.textContent = min ? "+" : "−";
    }
  };
  setCollapsed(store.getRaw(AP_BAR_KEY) === "min");
  bar.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-ap-step]");
    if (chip) {
      runAutoStep(chip.dataset.apStep);
      return;
    }
    if (e.target.closest("#ap-go")) {
      runAutoStep("next");
      return;
    }
    if (e.target.closest("#ap-backup")) {
      setMode("quiz");
      const panel = $("qdata");
      if (panel) panel.open = true;
      const exp = $("qexport");
      if (exp) {
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        requestAnimationFrame(() => {
          exp.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
          exp.focus({ preventScroll: true });
        });
      }
      return;
    }
    if (e.target.closest("#ap-toggle")) {
      const nextMin = !bar.classList.contains("collapsed");
      setCollapsed(nextMin);
      store.setRaw(AP_BAR_KEY, nextMin ? "min" : "");
    }
  });
  window.addEventListener("kana:daily", renderAutoBar);
}

/* ------------------------------- Init ------------------------------------ */
/* #quiz, #quiz/<deck>, #progress, #study/s5, #auto, #drill/weak, #read/next,
   #shadow/ready — read before wiring, which rewrites the hash               */
/* The app restores its own place (view, section, card), so the browser must
   not also restore a scroll offset — or jump to an element named by the
   hash, which is why the view panels are #view-quiz, not #quiz.            */
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
const MODES = ["study", "quiz", "shadow", "progress"];
const parseHash = () => {
  const raw = location.hash.slice(1);
  if (raw.startsWith("sync=")) {
    return { sync: raw };
  }
  const [mode, arg, sub] = raw.split("/").map(safeDecode);
  if (mode === "auto") return { auto: "next" };
  if (mode === "drill" && arg === "weak") return { auto: "drill" };
  if (mode === "read" && arg === "next") return { auto: "read" };
  if (mode === "shadow" && arg === "ready") return { auto: "speak" };
  return { mode, arg, sub };
};
const initialHash = parseHash();
if (initialHash.mode === "quiz" && initialHash.arg) Quiz.setDeck(initialHash.arg);
if (initialHash.mode === "quiz" && initialHash.sub) Quiz.setQuizMode(initialHash.sub);
StudyView.render();
StudyView.wire();
if (typeof Dialogues !== "undefined") Dialogues.wire();
Quiz.wire();
Progress.wire();
Shadow.wire();
wireAutoBar();
document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => setMode(t.dataset.mode, { keepFocus: true })));
/* arrow keys walk the tabs, Home/End jump to the ends */
document.querySelectorAll('[role="tablist"]').forEach((list) => list.addEventListener("keydown", (e) => {
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const i = tabs.indexOf(document.activeElement);
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (i < 0 || to === undefined) return;
  e.preventDefault();
  const t = tabs[(to + tabs.length) % tabs.length];
  setMode(t.dataset.mode, { keepFocus: true });
  t.focus();
}));
function applyHash(parsed, { initial = false } = {}) {
  if (parsed.sync) {
    history.replaceState(null, "", "#quiz");
    setMode("quiz");
    if (typeof QuizPanels !== "undefined" && typeof QuizPanels.handleSyncHash === "function") {
      QuizPanels.handleSyncHash(parsed.sync);
    }
    return;
  }
  if (parsed.auto) {
    runAutoStep(parsed.auto);
    return;
  }
  const { mode: m, arg, sub } = parsed;
  if (initial) {
    if (m === "study" && arg) StudyView.go(arg);
    setMode(MODES.includes(m) ? m : "study");
    return;
  }
  if (!MODES.includes(m)) return;
  if (m === "quiz" && arg) Quiz.setDeck(arg);
  if (m === "quiz" && sub) Quiz.setQuizMode(sub);
  if (m !== currentMode || (m === "quiz" && (arg || sub))) setMode(m, { force: m === "quiz" && !!(arg || sub) });
  if (m === "study" && arg && arg !== StudyView.current()) StudyView.go(arg);
}
applyHash(initialHash, { initial: true });
renderAutoBar();
updateDueBadge();
document.addEventListener("visibilitychange", () => { if (!document.hidden) { updateDueBadge(); renderAutoBar(); } });
window.addEventListener("hashchange", () => applyHash(parseHash()));

/* Prune removed custom deck names from DECK_ORDER after another tab updates
   KEYS.custom (decks.js already reloaded Decks on the same storage event). */
function syncCustomDeckOrder() {
  const validCustom = new Set(Custom.decks.map((d) => d.name));
  for (let i = DECK_ORDER.length - 1; i >= 0; i--) {
    if (!RESERVED_DECKS.includes(DECK_ORDER[i]) && !validCustom.has(DECK_ORDER[i])) {
      DECK_ORDER.splice(i, 1);
    }
  }
  Custom.decks.forEach((d) => { if (!DECK_ORDER.includes(d.name)) DECK_ORDER.push(d.name); });
  if (!QuizSession.isDeck(QuizSession.settings.deck)) {
    Quiz.setDeck("All decks");
    if (currentMode === "quiz") Quiz.start();
  }
}

/* A second trainer tab writes the same record. Take its version instead
   of overwriting it with this tab's stale copy on the next grade.          */
window.addEventListener("storage", (e) => {
  if (e.key === KEYS.voice || e.key === KEYS.audio) {
    Quiz.syncPrefs();
    syncAudioChecks("sh-male", "sh-rand", "sh-slow");
    Shadow.syncPrefs?.();
    return;
  }
  if ((KEYS.daily && e.key === KEYS.daily) || e.key === KEYS.backup) {
    renderAutoBar();
    return;
  }
  if ((KEYS.log && e.key === KEYS.log) || e.key === KEYS.notes || e.key === KEYS.you) {
    if (typeof QuizPanels !== "undefined") QuizPanels.refreshSync?.();
    return;
  }
  if (e.key === KEYS.confuse) {
    if (typeof Confuse.reload === "function") Confuse.reload();
    if (currentMode === "progress") Progress.render();
    renderAutoBar();
    return;
  }
  if (e.key === KEYS.custom) {
    syncCustomDeckOrder();
    if (currentMode === "progress") Progress.render();
    if (typeof QuizPanels !== "undefined") QuizPanels.refreshSync?.();
    return;
  }
  if (e.key === KEYS.days) {
    if (currentMode === "progress") Progress.render();
    renderAutoBar();
    if (typeof QuizPanels !== "undefined") QuizPanels.refreshSync?.();
    return;
  }
  if (e.key === KEYS.bury || e.key === KEYS.suspend) {
    if (typeof Bury !== "undefined" && typeof Bury.reload === "function") Bury.reload();
    if (typeof Suspend !== "undefined" && typeof Suspend.reload === "function") Suspend.reload();
    const changed = typeof QuizSession.pruneSkipped === "function" ? QuizSession.pruneSkipped() : false;
    updateDueBadge();
    Quiz.refresh(changed);
    if (currentMode === "progress") Progress.render();
    renderAutoBar();
    if (typeof QuizPanels !== "undefined") QuizPanels.refreshSync?.();
    return;
  }
  if (e.key === null) {
    Quiz.syncPrefs();
    syncAudioChecks("sh-male", "sh-rand", "sh-slow");
    Shadow.syncPrefs?.();
    if (typeof Confuse.reload === "function") Confuse.reload();
    if (typeof Bury !== "undefined" && typeof Bury.reload === "function") Bury.reload();
    if (typeof Suspend !== "undefined" && typeof Suspend.reload === "function") Suspend.reload();
    syncCustomDeckOrder();
    Srs.reload();
    const changed = typeof QuizSession.pruneSkipped === "function" ? QuizSession.pruneSkipped() : false;
    updateDueBadge();
    Quiz.refresh(changed);
    if (currentMode === "study") StudyView.refresh();
    if (currentMode === "progress") Progress.render();
    renderAutoBar();
    if (typeof QuizPanels !== "undefined") QuizPanels.refreshSync?.();
    return;
  }
  if (e.key !== KEYS.progress) return;
  Srs.reload();
  updateDueBadge();
  Quiz.refresh();
  if (currentMode === "study") StudyView.refresh();
  if (currentMode === "progress") Progress.render();
  renderAutoBar();
  if (typeof QuizPanels !== "undefined") QuizPanels.refreshSync?.();
});

/* the study bar wraps to two rows on narrow screens — section headings
   stick directly beneath it, whatever its height                          */
if (window.ResizeObserver)
  new ResizeObserver(() =>
    document.documentElement.style.setProperty("--bar-h", $("bar").offsetHeight + "px")).observe($("bar"));

/* first-visit pointer */
if (!store.get(KEYS.hello) && !Object.keys(Srs.all()).length) {
  const hello = $("hello");
  if (hello) {
    hello.hidden = false;
    $("hello-x").onclick = () => { store.set(KEYS.hello, 1); hello.hidden = true; };
  }
}

function showStorageBanner(html) {
  let el = document.querySelector(".storage-warn");
  if (!el) {
    el = document.createElement("p");
    el.className = "qwarn storage-warn";
    el.setAttribute("role", "alert");
    const anchor = $("main") || $("bar");
    if (anchor === $("main")) anchor.before(el);
    else if (anchor) anchor.after(el);
  }
  el.innerHTML = html;
}

if (!store.ok) {
  showStorageBanner(
    "<b>This browser is blocking storage</b>, so quiz progress lasts only until you close the tab — use Export progress (under Quiz → Backup &amp; reset) to keep it."
  );
}

let writeWarned = false;
if (typeof store.onWriteError === "function") {
  store.onWriteError((err) => {
    if (writeWarned) return;
    writeWarned = true;
    const quota = err?.name === "QuotaExceededError" || err?.code === 22;
    toast(quota
      ? "Browser storage is full — export a backup so you don't lose progress."
      : "Couldn't save to browser storage — export a backup to keep your progress.", 5000);
    showStorageBanner(
      `<b>${quota ? "Browser storage is full" : "Storage write failed"}</b> — export a backup (under Quiz → Backup &amp; reset) so you don't lose progress.`
    );
  });
}
