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
function setMode(mode, { keepFocus = false, force = false } = {}) {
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
  if (mode === "quiz") Quiz.start();
  if (mode === "study") StudyView.refresh();
  if (mode === "shadow") Shadow.start();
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

/* ------------------------------- Init ------------------------------------ */
/* #quiz, #quiz/<deck>, #progress, #study/s5 — read before wiring, which
   rewrites the hash                                                         */
/* The app restores its own place (view, section, card), so the browser must
   not also restore a scroll offset — or jump to an element named by the
   hash, which is why the view panels are #view-quiz, not #quiz.            */
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
const MODES = ["study", "quiz", "shadow", "progress"];
const readHash = () => location.hash.slice(1).split("/").map(safeDecode);
const [hashMode, hashArg, hashSub] = readHash();
const hashSec = hashMode === "study" ? hashArg : null;
if (hashMode === "quiz" && hashArg) Quiz.setDeck(hashArg);
if (hashMode === "quiz" && hashSub) Quiz.setQuizMode(hashSub);
StudyView.render();
StudyView.wire();
if (typeof Dialogues !== "undefined") Dialogues.wire();
Quiz.wire();
Progress.wire();
Shadow.wire();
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
if (hashSec) StudyView.go(hashSec);
setMode(MODES.includes(hashMode) ? hashMode : "study");
updateDueBadge();
document.addEventListener("visibilitychange", () => { if (!document.hidden) updateDueBadge(); });
window.addEventListener("hashchange", () => {
  const [m, arg, sub] = readHash();
  if (!MODES.includes(m)) return;
  if (m === "quiz" && arg) Quiz.setDeck(arg);
  if (m === "quiz" && sub) Quiz.setQuizMode(sub);
  if (m !== currentMode || (m === "quiz" && (arg || sub))) setMode(m, { force: m === "quiz" && !!(arg || sub) });
  if (m === "study" && arg && arg !== StudyView.current()) StudyView.go(arg);
});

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
  if (e.key === KEYS.confuse) {
    if (typeof Confuse.reload === "function") Confuse.reload();
    if (currentMode === "progress") Progress.render();
    return;
  }
  if (e.key === KEYS.custom) {
    syncCustomDeckOrder();
    if (currentMode === "progress") Progress.render();
    return;
  }
  if (e.key === KEYS.days) {
    if (currentMode === "progress") Progress.render();
    return;
  }
  if (e.key === KEYS.bury || e.key === KEYS.suspend) {
    if (typeof Bury !== "undefined" && typeof Bury.reload === "function") Bury.reload();
    if (typeof Suspend !== "undefined" && typeof Suspend.reload === "function") Suspend.reload();
    const changed = typeof QuizSession.pruneSkipped === "function" ? QuizSession.pruneSkipped() : false;
    updateDueBadge();
    Quiz.refresh(changed);
    if (currentMode === "progress") Progress.render();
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
    return;
  }
  if (e.key !== KEYS.progress) return;
  Srs.reload();
  updateDueBadge();
  Quiz.refresh();
  if (currentMode === "study") StudyView.refresh();
  if (currentMode === "progress") Progress.render();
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
