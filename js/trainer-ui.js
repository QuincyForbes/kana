"use strict";
/* Kana Trainer — what every view leans on: small DOM helpers, speech (clip
   first, browser voice as fallback) and the play-a-list player.            */

/* ----------------------------- DOM helpers ------------------------------ */
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
const download = (name, text, type) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
/* quiet confirmations, from js/site.js */
const toast = (msg, ms) => window.kanaToast?.(msg, ms);
toast.afterReload = (msg) => window.kanaToast?.afterReload(msg);
/* a hand-edited hash can hold a bare % — never let that take the page down */
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
/* render PHRASE_KANJI segments as <ruby> HTML; null when the phrase has none */
const renderPhraseRuby = (id, hideRt = false) => {
  const segs = typeof PHRASE_KANJI !== "undefined" ? PHRASE_KANJI[id] : null;
  if (!segs) return null;
  return segs.map((s) =>
    (s.length > 1 ? `<ruby>${esc(s[0])}<rt${hideRt ? ' class="qhide"' : ""}>${esc(s[1])}</rt></ruby>` : esc(s[0]))
  ).join("");
};
/* keep voice / random-voice / slow checkboxes in step with Prefs */
const syncAudioChecks = (voiceId, randId, slowId) => {
  $(voiceId).checked = Prefs.voice() === "m";
  $(voiceId).disabled = Prefs.randVoice();
  $(randId).checked = Prefs.randVoice();
  $(slowId).checked = Prefs.slow();
};

/* ------------------------------ Speech ---------------------------------- */
/* Local neural-TTS clips first — audio/ja/ is Nanami (female), audio/ja-m/
   is Keita (male); the preferred dir is tried first, then the other, then
   the browser's own Japanese voice. The voice and slow-audio preferences
   are shared with the guide (Prefs, js/store.js).                          */
/* play the clip for `text` from the first voice dir that has it; resolves
   to the playing Audio, "blocked" when autoplay is disallowed, or null when
   neither file plays                                                        */
/* Reuse one gesture-unlocked <audio> element so iOS Safari allows sequential
   playback (play-all, shadowing loops) without re-prompting for a gesture. */
let sharedAudio = null;
let audioOwner = 0;
function playClip(text, isStale = () => false, owner = 0, slow = Prefs.slow()) {
  const from = (dir) => {
    if (isStale()) return Promise.resolve(null);
    if (!sharedAudio) sharedAudio = new Audio();
    const a = sharedAudio;
    audioOwner = owner;
    a.onended = a.onpause = a.onerror = null;
    a.pause();
    a.src = dir + encodeURIComponent(text) + ".mp3";
    a.playbackRate = slow ? 0.75 : 1;
    a.preservesPitch = true;
    if ("webkitPreservesPitch" in a) a.webkitPreservesPitch = true;
    return a.play().then(() => a);
  };
  const [pref, alt] = Prefs.voiceDirs(true);
  return from(pref)
    .catch((err) => {
      if (err?.name === "NotAllowedError") return "blocked";
      if (isStale()) return null;
      return from(alt);
    })
    .catch((err) => (err?.name === "NotAllowedError" ? "blocked" : null));
}
const Speech = (() => {
  const supported = "speechSynthesis" in window;
  let jaVoices = [];
  const pick = () => {
    jaVoices = speechSynthesis.getVoices().filter((v) => v.lang?.startsWith("ja"));
  };
  const selectVoice = () => {
    if (!jaVoices.length) pick();
    const male = Prefs.voice() === "m";
    const want = male
      ? /Keita|Otoya|Ichiro|Hattori|Male/i
      : /Nanami|Kyoko|Haruka|Sayaka|Google 日本語|Female/i;
    return jaVoices.find((v) => want.test(v.name)) || jaVoices[0] || null;
  };
  if (supported) { pick(); speechSynthesis.onvoiceschanged = pick; }
  let playing = null, turn = 0, curUtt = null, uttTimer = 0, finish = null;
  const tts = (text, mine, slow = Prefs.slow()) => new Promise((res) => {
    if (!supported || mine !== turn) return res();
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(uttTimer);
      uttTimer = 0;
      if (curUtt === u) curUtt = null;
      if (finish === done) finish = null;
      res();
    };
    let u = null;
    try {
      speechSynthesis.cancel();
      u = new SpeechSynthesisUtterance(text);
      u.lang = "ja-JP";
      const v = selectVoice();
      if (v) u.voice = v;
      u.rate = slow ? 0.6 : 0.85;
      /* keep a strong reference so Chrome doesn't GC the utterance mid-speech */
      curUtt = u;
      finish = done;
      u.onend = u.onerror = done;
      uttTimer = setTimeout(done, Math.max(4000, text.length * 450));
      speechSynthesis.speak(u);
    } catch { done(); }
  });
  function stop() {
    turn++;
    clearTimeout(uttTimer);
    uttTimer = 0;
    curUtt = null;
    if (playing) {
      playing.onended = playing.onpause = playing.onerror = null;
      try { playing.pause(); } catch {}
      playing = null;
    } else if (sharedAudio) {
      try { sharedAudio.pause(); } catch {}
    }
    try { if (supported) speechSynthesis.cancel(); } catch {}
    if (finish) { const fn = finish; finish = null; fn(); }
  }
  /* speak one text, cutting off whatever was playing. clip: false goes
     straight to browser TTS (text no recorded clip exists for). Resolves to
     "blocked" if autoplay was disallowed, or undefined once finished/stopped. */
  function say(text, clip = true, opts = {}) {
    if (!text) return Promise.resolve();
    stop();
    const mine = turn;
    const slow = opts.slow !== undefined ? !!opts.slow : Prefs.slow();
    return (clip ? playClip(text, () => mine !== turn, mine, slow) : Promise.resolve(null)).then((a) => {
      if (a === "blocked") return "blocked";
      if (mine !== turn) {
        if (a && audioOwner === mine) { try { a.pause(); } catch {} }
        return;
      }
      if (!a) return tts(text, mine, slow);
      playing = a;
      return new Promise((res) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          if (playing === a) {
            a.onended = a.onpause = a.onerror = null;
            playing = null;
          }
          if (finish === done) finish = null;
          res();
        };
        finish = done;
        a.onended = a.onpause = a.onerror = done;
      });
    });
  }
  return { say, stop };
})();

/* ------------------------- sequential player ----------------------------- */
/* Plays a list through Speech, one text after another. `run` is bumped by
   every stop, so a loop that was mid-flight sees it changed and bows out.  */
const Player = {
  btn: null, run: 0,
  stop() {
    this.run++;
    Speech.stop();
    if (this.btn) {
      this.btn.classList.remove("on");
      this.btn.textContent = "▶";
      this.btn.setAttribute("aria-label", "Play section");
      this.btn.setAttribute("title", "Play the whole section");
    }
    this.btn = null;
  },
  /* items: [text, hasClip] pairs */
  async toggle(items, btn) {
    const same = this.btn === btn;
    this.stop();
    if (same) return;
    const run = this.run;
    this.btn = btn;
    btn.classList.add("on");
    btn.textContent = "■";
    btn.setAttribute("aria-label", "Stop playing section");
    btn.setAttribute("title", "Stop playing");
    for (const [text, clip] of items) {
      const res = await Speech.say(text, clip);
      if (run !== this.run) return;
      if (res === "blocked") break;
      await new Promise((r) => setTimeout(r, 500));
      if (run !== this.run) return;
    }
    this.stop();
  },
};
