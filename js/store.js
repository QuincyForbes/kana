"use strict";
/* Everything the apps keep in this browser goes through here: one registry
   of keys, one safe wrapper (localStorage when it's available, a silent
   in-memory fallback when it's blocked), the shared pure/UI/audio helpers,
   and the audio preferences the guide and the trainer share. Loaded by every
   page that reads or writes state. js/theme.js is the one exception — it has
   to run before anything else loads, so it reads its key directly.         */

const KEYS = {
  progress: "kanaTrainerProgress.v1",   /* SRS record per card id (js/srs.js)        */
  settings: "kanaTrainerSettings.v1",   /* quiz deck, direction, mode, new/day, speak */
  days: "kanaTrainerDays.v1",           /* reviews per day — streak and heatmap      */
  newDay: "kanaTrainerNewDay.v1",       /* new cards introduced today {day, n}       */
  revDay: "kanaTrainerRevDay.v1",       /* scheduled reviews done today {day, n}     */
  custom: "kanaTrainerCustom.v1",       /* custom CSV decks                          */
  you: "kanaTrainerYou.v1",             /* name / country / job for the intro deck   */
  confuse: "kanaTrainerConfuse.v1",     /* glyphs the learner mixes up {right: {wrong: n}} */
  study: "kanaTrainerStudy.v1",         /* Study view: {fade, readable}              */
  sprint: "kanaTrainerSprint.v1",       /* best 60s sprint per deck                  */
  studySec: "kanaTrainerStudySec.v1",   /* last study section                        */
  seenSec: "kanaTrainerSeenSec.v1",     /* study sections already visited            */
  hello: "kanaTrainerHello.v1",         /* first-visit pointer dismissed             */
  offline: "kanaOfflineAudio.v1",       /* voices whose clips were saved for offline */
  notes: "kanaTrainerNotes.v1",         /* user memory notes per card id {id: text}  */
  guidePanel: "kanaGuidePanel.v1",      /* last guide panel (plain string)           */
  guideMode: "kanaGuideMode.v1",        /* guide display mode                        */
  backup: "kanaTrainerBackup.v1",       /* last backup export timestamp              */
  bury: "kanaTrainerBury.v1",           /* cards buried for today {day, ids}         */
  suspend: "kanaTrainerSuspend.v1",     /* permanently suspended card ids            */
  conj: "kanaGuideConj.v1",             /* conjugation weak-form tracker             */
  daily: "kanaDailyPlan.v1",            /* today's 4-step Auto-Plan progress         */
  log: "kanaTrainerLog.v1",             /* hashed progress & sync ledger             */
  voice: "kanaVoice.v1",                /* "f" | "m" (plain string)                  */
  audio: "kanaGuideAudio.v1",           /* {slow, rand}                              */
  theme: "kanaTheme.v1",                /* "light" | "dark" — owned by js/theme.js   */
};

const store = (() => {
  const mem = Object.create(null);
  const writeFailed = Object.create(null);
  const errorListeners = [];
  let ok = false;
  try { localStorage.setItem("__t", "1"); localStorage.removeItem("__t"); ok = true; } catch {}
  const getRaw = (k) => {
    if (ok && !writeFailed[k]) {
      try { return localStorage.getItem(k); } catch {}
    }
    return k in mem ? mem[k] : null;
  };
  const setRaw = (k, v) => {
    mem[k] = v;
    if (!ok) return;
    try {
      localStorage.setItem(k, v);
      delete writeFailed[k];
    } catch (err) {
      writeFailed[k] = true;
      errorListeners.forEach((fn) => { try { fn(err, k); } catch {} });
    }
  };
  const get = (k) => {
    const v = getRaw(k);
    if (v == null || v === "") return null;
    try { return JSON.parse(v); } catch { return null; }
  };
  const getObj = (k) => {
    const v = get(k);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  };
  return {
    get ok() { return ok; },  /* false: nothing survives the tab */
    onWriteError(fn) { if (typeof fn === "function") errorListeners.push(fn); },
    getRaw, setRaw,           /* plain strings */
    /* JSON values; anything unreadable comes back as null */
    get, getObj,
    set(k, v) { setRaw(k, JSON.stringify(v)); },
  };
})();

/* audio preferences, shared by the guide and the trainer */
const Prefs = {
  voice: () => (store.getRaw(KEYS.voice) === "m" ? "m" : "f"),
  setVoice(v) { store.setRaw(KEYS.voice, v === "m" ? "m" : "f"); },
  slow: () => !!store.getObj(KEYS.audio).slow,
  setSlow(on) { store.set(KEYS.audio, { ...store.getObj(KEYS.audio), slow: !!on }); },
  randVoice: () => !!store.getObj(KEYS.audio).rand,
  setRandVoice(on) { store.set(KEYS.audio, { ...store.getObj(KEYS.audio), rand: !!on }); },
  /* clip folders, the preferred voice first; allowRand: true picks 50/50 when randVoice is on */
  voiceDirs: (allowRand = false) => {
    const male = allowRand && Prefs.randVoice() ? Math.random() < 0.5 : Prefs.voice() === "m";
    return male ? ["audio/ja-m/", "audio/ja/"] : ["audio/ja/", "audio/ja-m/"];
  },
};

/* ------------------------- Shared pure & UI utils ------------------------ */
const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);

const kataToHira = (s) => String(s ?? "").replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));

/* Split kana text into morae, attaching small combining kana to their base
   (small っ/ッ stays its own mora). Used for pitch accent, furigana & readability. */
const SMALL_MORA = /^[ぁぃぅぇぉゃゅょァィゥェォャュョ]$/;
function splitMorae(str) {
  const out = [];
  for (const ch of String(str || "")) {
    if (out.length && SMALL_MORA.test(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/* Safari-safe IME Enter handler: tracks compositionstart/compositionend plus a
   100ms grace window so Enter confirming Japanese IME conversion never submits. */
function bindImeEnter(input, onEnter) {
  if (!input || typeof onEnter !== "function") return { isComposing: () => false };
  let composing = false;
  let compEndAt = -Infinity;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const isComposing = (e) =>
    composing || !!e?.isComposing || e?.keyCode === 229 || (now() - compEndAt < 100);
  input.addEventListener("compositionstart", () => { composing = true; });
  input.addEventListener("compositionend", () => { composing = false; compEndAt = now(); });
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || isComposing(e)) return;
    onEnter(e);
  });
  return { isComposing };
}

/* ------------------------------ AudioKit --------------------------------- */
const AudioKit = (() => {
  const MIME_CANDIDATES = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];
  const activePlays = new WeakMap();

  const pickRecorderMime = () => (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
    ? MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || ""
    : "");

  const pickJaVoice = (gender = Prefs.voice()) => {
    if (typeof speechSynthesis === "undefined" || typeof speechSynthesis.getVoices !== "function") return null;
    const ja = speechSynthesis.getVoices().filter((v) => v.lang?.startsWith("ja"));
    if (!ja.length) return null;
    const want = gender === "m"
      ? /Keita|Otoya|Ichiro|Hattori|Male/i
      : /Nanami|Kyoko|Haruka|Sayaka|Google 日本語|Female/i;
    return ja.find((v) => want.test(v.name)) || ja[0] || null;
  };
  /* trigger async voice list population early in Chromium */
  if (typeof speechSynthesis !== "undefined" && typeof speechSynthesis.getVoices === "function") {
    try { speechSynthesis.getVoices(); } catch {}
  }

  const applyPitchPreserve = (el) => {
    if (!el) return;
    el.preservesPitch = true;
    if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = true;
  };

  function stopAudio(el) {
    if (!el) return;
    const cancel = activePlays.get(el);
    if (cancel) cancel();
    try { el.pause(); } catch {}
  }

  function playAudioUrl(el, url, { rate = 1, isStale = () => false, onStart } = {}) {
    return new Promise((res) => {
      if (!el || isStale()) return res("stopped");
      const prevCancel = activePlays.get(el);
      if (prevCancel) prevCancel();
      el.onended = el.onpause = el.onerror = null;
      try { el.pause(); } catch {}
      el.muted = false;
      el.src = url;
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
      applyPitchPreserve(el);
      let settled = false;
      const finish = (status) => {
        if (settled) return;
        settled = true;
        if (activePlays.get(el) === cancel) activePlays.delete(el);
        if (el.onended === onEnd) el.onended = null;
        if (el.onpause === onPause) el.onpause = null;
        if (el.onerror === onErr) el.onerror = null;
        res(status);
      };
      const cancel = () => finish("stopped");
      const onEnd = () => finish("ok");
      const onPause = () => finish("stopped");
      const onErr = () => finish(isStale() ? "stopped" : "error");
      activePlays.set(el, cancel);
      el.onended = onEnd;
      el.onpause = onPause;
      el.onerror = onErr;
      let p;
      try {
        p = el.play();
      } catch (err) {
        finish(isStale() || err?.name === "AbortError" ? "stopped" : err?.name === "NotAllowedError" ? "blocked" : "error");
        return;
      }
      Promise.resolve(p).then(() => {
        if (settled) return;
        if (isStale()) {
          try { el.pause(); } catch {}
          finish("stopped");
          return;
        }
        el.playbackRate = rate;
        if (typeof onStart === "function") onStart();
      }).catch((err) => {
        if (isStale() || err?.name === "AbortError") finish("stopped");
        else if (err?.name === "NotAllowedError") finish("blocked");
        else finish("error");
      });
    });
  }

  return { pickRecorderMime, pickJaVoice, applyPitchPreserve, stopAudio, playAudioUrl };
})();
