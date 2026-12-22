"use strict";
/* Kana Trainer — Speak view: shadowing. Hear a native clip, say it along
   with the voice, record yourself and play the two back to back. Nothing
   here is graded or scheduled and the recording never leaves the device —
   it lives in memory until the next phrase.

   It draws from phrases made only of characters the learner has already
   learned (readableCard), so what they say is what they can read; until
   there are any, the shortest phrases.                                      */
const Shadow = (() => {
  const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
  const MAX_MS = 8000;
  const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  const pickMime = () => (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
    ? MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || ""
    : "");

  let cur = null, mine = null, mineAudio = null, recorder = null, stream = null, stopTimer = 0, done = 0, lastId = "";
  let recErr = "", showRom = false, starting = false, recGen = 0, playGen = 0, autoGen = 0, autoLoop = false, autoTimer = 0;

  /* the Study view owns the pitch switch; this view reads it off the page */
  const pitchOn = () => document.body.classList.contains("pitch");
  const isRecording = () => recorder?.state === "recording";
  const pitched = (c) => {
    const pat = pitchPattern(PITCH[c.id][0], c.kana.length);
    return c.kana.map((k, i) => `<span class="pk${pat[i].hi ? " hi" : ""}${pat[i].drop ? " drop" : ""}">${esc(k)}</span>`).join("");
  };

  function pool() {
    /* with pitch on, only phrases that have an accent to show */
    const every = CARDS.filter((c) => c.type === "phrase" && !c.custom && hasClip(c));
    const all = pitchOn() && every.some((c) => PITCH[c.id]) ? every.filter((c) => PITCH[c.id]) : every;
    const ready = all.filter(readableCard);
    return ready.length ? { list: ready, early: false }
      : { list: all.slice().sort((a, b) => a.kana.length - b.kana.length).slice(0, 12), early: true };
  }
  function pick() {
    const { list, early } = pool();
    const from = list.filter((c) => c.id !== lastId);
    cur = (from.length ? from : list)[Math.floor(Math.random() * (from.length || list.length))];
    lastId = cur.id;
    releaseMine();
    showRom = false;
    return early;
  }
  function stopMine() {
    try { mineAudio?.pause(); } catch {}
    mineAudio = null;
  }
  function releaseMine() {
    stopMine();
    if (mine) URL.revokeObjectURL(mine);
    mine = null;
  }
  const listen = () => { playGen++; stopMine(); return Speech.say(speechText(cur), hasClip(cur)); };
  const playMine = () => new Promise((res) => {
    if (!mine || isRecording()) return res();
    playGen++;
    Speech.stop();
    stopMine();
    const a = new Audio(mine);
    mineAudio = a;
    a.onended = a.onpause = a.onerror = () => { if (mineAudio === a) mineAudio = null; res(); };
    a.play().catch(() => { if (mineAudio === a) mineAudio = null; res(); });
  });

  function stopAuto() {
    autoGen++;
    autoLoop = false;
    clearTimeout(autoTimer);
    autoTimer = 0;
  }
  async function runAuto() {
    const gen = ++autoGen;
    if (!autoLoop || !cur) return;
    await listen();
    if (gen !== autoGen || !autoLoop || !cur) return;
    const pauseMs = Math.max(2200, (cur.kana?.length || 4) * 320 * (Prefs.slow() ? 1.3 : 1));
    autoTimer = setTimeout(() => {
      if (gen !== autoGen || !autoLoop || !cur) return;
      const early = pick();
      $("shadow-early").hidden = !early;
      render();
      runAuto();
    }, pauseMs);
  }
  function toggleAuto() {
    if (autoLoop) { stopAuto(); Speech.stop(); render(); return; }
    playGen++;
    stopRecording(true);
    autoLoop = true;
    render();
    runAuto();
  }
  function stopRecording(discard = false) {
    if (discard) recGen++;
    clearTimeout(stopTimer);
    if (recorder && recorder.state !== "inactive") recorder.stop(); /* onstop finishes the job */
  }
  async function toggleRecord() {
    if (isRecording()) return stopRecording();
    if (starting) return;
    starting = true;
    recErr = "";
    playGen++;
    const gen = ++recGen;
    Speech.stop();
    stopMine();
    let s;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      starting = false;
      const name = err?.name || "";
      recErr = name === "NotAllowedError" || name === "PermissionDeniedError"
        ? "Microphone permission was denied — allow it in site settings, then tap Record again."
        : name === "NotFoundError" || name === "DevicesNotFoundError"
        ? "No microphone was found on this device — connect one and tap Record again."
        : name === "NotReadableError" || name === "TrackStartError"
        ? "The microphone is in use by another app — close it there and tap Record again."
        : "Couldn't access the microphone — check browser permissions and tap Record again.";
      return render();
    }
    starting = false;
    if (gen !== recGen || !cur) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    const chunks = [];
    let mr;
    try {
      const mt = pickMime();
      mr = mt ? new MediaRecorder(stream, { mimeType: mt }) : new MediaRecorder(stream);
      recorder = mr;
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onerror = () => {
        clearTimeout(stopTimer);
        s.getTracks().forEach((t) => t.stop());
        if (stream === s) stream = null;
        if (recorder === mr) recorder = null;
        recErr = "Recording failed — try tapping Record again.";
        if (cur) render();
      };
      mr.onstop = () => {
        clearTimeout(stopTimer);
        s.getTracks().forEach((t) => t.stop()); /* release the microphone */
        if (stream === s) stream = null;
        if (recorder === mr) recorder = null;
        if (gen === recGen && cur && chunks.length) {
          releaseMine();
          mine = URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || mt || "audio/webm" }));
          done++;
        }
        if (cur) render();
      };
      mr.start();
    } catch {
      s.getTracks().forEach((t) => t.stop());
      if (stream === s) stream = null;
      if (recorder === mr) recorder = null;
      recErr = "Couldn't start recording in this browser — tap Record to try again.";
      return render();
    }
    stopTimer = setTimeout(stopRecording, MAX_MS);
    render();
  }

  function doPlay() {
    const wasAuto = autoLoop;
    stopAuto();
    listen();
    if (wasAuto) render();
  }
  function doMine() {
    if (isRecording() || !mine) return;
    const wasAuto = autoLoop;
    stopAuto();
    playMine();
    if (wasAuto) render();
  }

  function render() {
    const c = cur;
    if (!c) return;
    const card = $("shadow-card");
    const activeId = card?.contains(document.activeElement) ? document.activeElement.id : "";
    const recording = isRecording();
    const canPlayMine = !!mine && !recording;
    card.innerHTML = `<span class="tag">${esc(c.deck)}</span>
      <div class="qkana" lang="ja">${pitchOn() && PITCH[c.id] ? pitched(c) : esc(c.kana.join(""))}</div>
      ${pitchOn() && PITCH[c.id] ? `<p class="qrom pt">pitch: ${esc(pitchLabel(PITCH[c.id][0], c.kana.length))}</p>` : ""}
      <p class="qmean">${esc(c.mean)}</p>
      ${showRom ? `<p class="qrom">${esc(spokenRom(c))}</p>` : ""}
      <div class="qbtns">
        <button type="button" class="qb" id="sh-play">▶ Listen <kbd>s</kbd></button>
        ${canRecord ? `<button type="button" class="qb ghost${recording ? " rec" : ""}" id="sh-rec" aria-pressed="${recording}">${recording ? "■ Stop" : "● Record"} <kbd>r</kbd></button>` : ""}
        <button type="button" class="qb ghost" id="sh-mine"${canPlayMine ? "" : " disabled"}>▶ You <kbd>m</kbd></button>
        <button type="button" class="qb ghost" id="sh-both"${canPlayMine ? "" : " disabled"}>Voice, then you</button>
      </div>
      <div class="qbtns">
        <button type="button" class="qb ghost" id="sh-rom" aria-pressed="${showRom}">${showRom ? "Hide" : "Show"} reading</button>
        <button type="button" class="qb ghost${autoLoop ? " rec" : ""}" id="sh-auto" aria-pressed="${autoLoop}" title="Hands-free commute loop: hear phrase, pause to repeat aloud, advance">${autoLoop ? "■ Stop loop" : "↻ Auto-loop"}</button>
        <button type="button" class="qb ghost" id="sh-next">Next phrase → <kbd>n</kbd></button>
      </div>`;
    $("sh-play").onclick = doPlay;
    if ($("sh-rec")) $("sh-rec").onclick = () => { stopAuto(); toggleRecord(); };
    $("sh-mine").onclick = doMine;
    $("sh-both").onclick = async () => {
      if (isRecording() || !mine) return;
      const wasAuto = autoLoop;
      stopAuto();
      if (wasAuto) render();
      const gen = ++playGen;
      stopMine();
      await Speech.say(speechText(cur), hasClip(cur));
      if (gen !== playGen || !cur || isRecording()) return;
      await new Promise((r) => setTimeout(r, 250));
      if (gen !== playGen || !cur || isRecording()) return;
      await playMine();
    };
    $("sh-rom").onclick = () => { showRom = !showRom; render(); };
    $("sh-auto").onclick = toggleAuto;
    $("sh-next").onclick = next;
    $("shadow-note").textContent = !canRecord ? "This browser can't record — listen, then say it out loud along with the voice."
      : recording ? "Recording… tap Stop or press Escape to cancel."
      : recErr || "";
    const counts = [];
    if (done) counts.push(`${done} recording${done === 1 ? "" : "s"} this visit`);
    if (pitchOn()) {
      const n = pool().list.length;
      counts.push(`${n} pitched phrase${n === 1 ? "" : "s"}`);
    }
    $("shadow-count").textContent = counts.join(" · ");
    if (activeId) {
      const nextEl = $(activeId);
      if (nextEl && !nextEl.disabled) nextEl.focus({ preventScroll: true });
    }
  }
  function next() {
    playGen++;
    stopAuto();
    stopRecording(true);
    Speech.stop();
    const early = pick();
    $("shadow-early").hidden = !early;
    render();
    listen();
  }

  return {
    wire() {
      syncAudioChecks("sh-male", "sh-rand", "sh-slow");
      on("sh-slow", "change", () => Prefs.setSlow($("sh-slow").checked));
      on("sh-male", "change", () => Prefs.setVoice($("sh-male").checked ? "m" : "f"));
      on("sh-rand", "change", () => { Prefs.setRandVoice($("sh-rand").checked); $("sh-male").disabled = Prefs.randVoice(); });
      on("sh-pitch", "change", () => { $("tP").click(); if (pitchOn() && cur && !PITCH[cur.id]) next(); else render(); });
      document.addEventListener("keydown", (e) => {
        if (!document.body.classList.contains("mode-shadow") || e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.querySelector(".deckmenu")) return;
        if (e.target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
        if (/^(BUTTON|A|SUMMARY)$/.test(e.target.tagName) && (e.key === " " || e.key === "Enter")) return;
        if (e.key === "Escape" && (autoLoop || isRecording())) {
          e.preventDefault();
          if (autoLoop) { stopAuto(); Speech.stop(); render(); }
          else stopRecording(true);
          return;
        }
        const k = e.key.toLowerCase();
        const act = {
          s: doPlay,
          r: canRecord ? () => { stopAuto(); toggleRecord(); } : null,
          m: doMine,
          n: next,
        }[k];
        if (act) { e.preventDefault(); act(); }
      });
    },
    /* entering the view: a fresh phrase, said once so the ear has it */
    start() { syncAudioChecks("sh-male", "sh-rand", "sh-slow"); $("sh-pitch").checked = pitchOn(); next(); },
    /* leaving: let go of the microphone and any audio */
    stop() {
      playGen++;
      stopAuto();
      stopRecording(true);
      Speech.stop();
      releaseMine();
      cur = null;
    },
  };
})();
