"use strict";
/* Auto-Pilot Daily Learning Plan — tracks today's 4 balanced strands
   (Daily reviews, Weakness / ear drill, Graded dialogue, Shadowing),
   manages the research-optimal settings preset, picks the next weakness
   or graded dialogue, checks backup reminders, and exports a recurring
   .ics calendar invite. Works in both browser pages and Node tests.        */
const AutoPilot = (() => {
  const STEPS = ["srs", "drill", "read", "speak"];
  const LABELS = {
    srs: "Daily reviews",
    drill: "Weakness / ear drill",
    read: "Graded dialogue",
    speak: "Shadowing",
  };
  const DEFAULT_URL = "https://quincyforbes.github.io/kana/trainer.html#auto";

  const pad2 = (n) => String(n).padStart(2, "0");

  function localYmd(d = new Date()) {
    if (typeof ymd === "function") return ymd(d);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function emit(detail) {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") {
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent("kana:daily", { detail }));
    } catch {}
  }

  function freshState(day) {
    const steps = {};
    const counts = {};
    for (const k of STEPS) {
      steps[k] = false;
      counts[k] = 0;
    }
    return { day, steps, counts, readIds: [], done: 0, allDone: false };
  }

  function finishState(st) {
    let done = 0;
    for (const k of STEPS) {
      if (st.steps[k]) done++;
    }
    st.done = done;
    st.allDone = done === STEPS.length;
    return st;
  }

  function saveState(st) {
    store.set(KEYS.daily, {
      day: st.day,
      steps: st.steps,
      counts: st.counts,
      readIds: st.readIds,
    });
  }

  function today(day = localYmd()) {
    const saved = store.getObj(KEYS.daily);
    if (!saved || saved.day !== day) return freshState(day);
    const st = freshState(day);
    const savedSteps = saved.steps && typeof saved.steps === "object" ? saved.steps : {};
    const savedCounts = saved.counts && typeof saved.counts === "object" ? saved.counts : {};
    for (const k of STEPS) {
      st.steps[k] = !!savedSteps[k];
      const n = savedCounts[k];
      st.counts[k] = Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
    }
    if (Array.isArray(saved.readIds)) {
      const seen = new Set();
      for (const id of saved.readIds) {
        if (typeof id === "string" && id && !seen.has(id)) {
          seen.add(id);
          st.readIds.push(id);
        }
      }
    }
    return finishState(st);
  }

  function nextStep(state = today()) {
    const s = state && state.steps ? state : today();
    for (const k of STEPS) {
      if (!s.steps[k]) return k;
    }
    return null;
  }

  function record(step, inc = 1, threshold = 1, meta = {}) {
    const day = meta && typeof meta.day === "string" && meta.day ? meta.day : localYmd();
    const st = today(day);
    if (!STEPS.includes(step)) {
      return { state: st, justCompleted: false, nextStep: nextStep(st) };
    }
    const wasDone = !!st.steps[step];
    const delta = Number.isFinite(inc) && inc > 0 ? inc : 1;
    const goal = Number.isFinite(threshold) && threshold > 0 ? threshold : 1;
    st.counts[step] = (st.counts[step] || 0) + delta;
    if (meta && typeof meta.readId === "string" && meta.readId && !st.readIds.includes(meta.readId)) {
      st.readIds.push(meta.readId);
    }
    if (st.counts[step] >= goal) st.steps[step] = true;
    finishState(st);
    saveState(st);
    const justCompleted = !wasDone && !!st.steps[step];
    const next = nextStep(st);
    emit({ state: st, step, justCompleted, nextStep: next });
    if (justCompleted && st.allDone && typeof SyncKit !== "undefined") {
      SyncKit.log("Completed Today's Auto-Plan (4/4)");
    }
    return { state: st, justCompleted, nextStep: next };
  }

  function markDone(step, meta = {}) {
    const day = meta && typeof meta.day === "string" && meta.day ? meta.day : localYmd();
    const st = today(day);
    if (!STEPS.includes(step)) {
      return { state: st, justCompleted: false, nextStep: nextStep(st) };
    }
    const wasDone = !!st.steps[step];
    let addedRead = false;
    if (meta && typeof meta.readId === "string" && meta.readId && !st.readIds.includes(meta.readId)) {
      st.readIds.push(meta.readId);
      addedRead = true;
    }
    st.steps[step] = true;
    if ((st.counts[step] || 0) < 1) st.counts[step] = 1;
    finishState(st);
    const justCompleted = !wasDone;
    const next = nextStep(st);
    if (justCompleted || addedRead) {
      saveState(st);
      emit({ state: st, step, justCompleted, nextStep: next });
      if (justCompleted && st.allDone && typeof SyncKit !== "undefined") {
        SyncKit.log("Completed Today's Auto-Plan (4/4)");
      }
    }
    return { state: st, justCompleted, nextStep: next };
  }

  function optimalPreset() {
    return {
      mode: "mixed",
      dir: "jp",
      newn: 10,
      maxRev: 50,
      retention: 0.9,
      speak: true,
      learn: true,
      fonts: true,
      kanji: true,
      fourGrade: true,
      sibBury: true,
    };
  }

  function isOptimal() {
    const s = store.getObj(KEYS.settings);
    return s.mode === "mixed"
      && s.fourGrade === true
      && s.fonts === true
      && s.sibBury === true
      && Number.isFinite(s.newn) && s.newn >= 5 && s.newn <= 20
      && Number.isFinite(s.maxRev) && s.maxRev > 0
      && Prefs.randVoice() === true;
  }

  function applyOptimal() {
    const cur = store.getObj(KEYS.settings);
    const merged = { ...cur, ...optimalPreset() };
    if (typeof cur.deck === "string" && cur.deck) merged.deck = cur.deck;
    store.set(KEYS.settings, merged);
    Prefs.setRandVoice(true);
    emit({ state: today(), presetApplied: true, settings: merged });
    return merged;
  }

  function pickNextWeakness({ mixes = 0, slow = 0, lapses = 0, day = localYmd() } = {}) {
    if (mixes >= 2) return { kind: "mix", label: "Drill your mix-ups", href: "trainer.html#drill/weak" };
    if (slow >= 3) return { kind: "slow", label: "Speed up slowest recalls", href: "trainer.html#drill/weak" };
    if (lapses >= 3) return { kind: "lapses", label: "Drill cards tripping you up", href: "trainer.html#drill/weak" };
    const m = String(day).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dayNumber = m
      ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5)
      : Math.floor(Date.now() / 864e5);
    if (Math.abs(dayNumber) % 2 === 0) {
      return { kind: "pitch", label: "Pitch accent ear-trainer (5 Qs)", href: "guide.html#/pron" };
    }
    return { kind: "conj", label: "Conjugation drill (5 Qs)", href: "guide.html#/grammar" };
  }

  function pickNextDialogue(dialogues, coverageFn, readIds = []) {
    if (!Array.isArray(dialogues) || !dialogues.length) return null;
    const seenSet = new Set(Array.isArray(readIds) ? readIds : []);
    const scored = dialogues.map((d, idx) => {
      let cov = 0;
      if (typeof coverageFn === "function") {
        const v = coverageFn(d);
        cov = Number.isFinite(v) ? v : (v && Number.isFinite(v.pct) ? v.pct : 0);
      }
      const level = Number.isFinite(d.level) ? d.level : 99;
      return { d, idx, cov, seen: seenSet.has(d.id), level };
    });

    const unreadReady = scored.filter((x) => !x.seen && x.cov >= 75);
    if (unreadReady.length) {
      unreadReady.sort((a, b) => (b.cov - a.cov) || (a.level - b.level) || (a.idx - b.idx));
      return unreadReady[0].d;
    }

    const unread = scored.filter((x) => !x.seen);
    if (unread.length) {
      unread.sort((a, b) => (a.level - b.level) || (b.cov - a.cov) || (a.idx - b.idx));
      return unread[0].d;
    }

    scored.sort((a, b) => (b.cov - a.cov) || (a.level - b.level) || (a.idx - b.idx));
    return scored[0].d;
  }

  function backupDue(daysThreshold = 14, minReviews = 20) {
    const rawDays = store.get(KEYS.days);
    const days = typeof cleanDays === "function"
      ? cleanDays(rawDays)
      : (rawDays && typeof rawDays === "object" && !Array.isArray(rawDays) ? rawDays : {});
    let total = 0;
    for (const v of Object.values(days)) {
      if (Number.isFinite(v) && v > 0) total += Math.round(v);
    }
    if (total < minReviews) return false;
    const ts = store.getRaw(KEYS.backup);
    if (!ts) return true;
    const num = Number(ts);
    const ms = Number.isFinite(num) && num > 0 ? num : Date.parse(ts);
    if (!Number.isFinite(ms)) return true;
    return Date.now() - ms > daysThreshold * 864e5;
  }

  function buildIcs({ hour = 9, minute = 0, url = DEFAULT_URL } = {}) {
    const h = Math.max(0, Math.min(23, Number.isFinite(hour) ? Math.floor(hour) : 9));
    const m = Math.max(0, Math.min(59, Number.isFinite(minute) ? Math.floor(minute) : 0));
    const safeUrl = String(url || DEFAULT_URL).replace(/[\r\n]+/g, "");
    const now = new Date();
    const dtStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;
    const dtStart = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}T${pad2(h)}${pad2(m)}00`;
    const escIcsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,");
    const foldIcsLine = (line) => {
      if (line.length <= 75) return line;
      const parts = [];
      let cur = "";
      let octets = 0;
      for (const ch of line) {
        const len = ch.charCodeAt(0) < 0x80 ? 1 : ch.charCodeAt(0) < 0x800 ? 2 : ch.codePointAt(0) > 0xffff ? 4 : 3;
        const limit = parts.length ? 74 : 75;
        if (octets + len > limit && cur) {
          parts.push(cur);
          cur = ch;
          octets = len;
        } else {
          cur += ch;
          octets += len;
        }
      }
      if (cur) parts.push(cur);
      return parts.join("\r\n ");
    };
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Kana//Daily Auto-Plan//EN",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      "UID:kana-daily-auto-plan@quincyforbes.github.io",
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      "DURATION:PT20M",
      "RRULE:FREQ=DAILY",
      "SUMMARY:Japanese — 20-min Kana Auto-Plan",
      `URL:${safeUrl}`,
      `DESCRIPTION:Daily 20-minute Japanese study plan: SRS reviews\\, weakness / ear drill\\, graded dialogue\\, and shadowing. Start here: ${escIcsText(safeUrl)}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT0M",
      "DESCRIPTION:Time for your 20-min Japanese Kana Auto-Plan",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ];
    return lines.map(foldIcsLine).join("\r\n") + "\r\n";
  }

  function downloadIcs(opts) {
    if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined") {
      return false;
    }
    const ics = buildIcs(opts);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = "kana-daily-reminder.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(href); } catch {} }, 1000);
    return true;
  }

  return {
    STEPS,
    LABELS,
    labels: LABELS,
    today,
    record,
    markDone,
    nextStep,
    optimalPreset,
    isOptimal,
    applyOptimal,
    pickNextWeakness,
    pickNextDialogue,
    backupDue,
    buildIcs,
    downloadIcs,
  };
})();
