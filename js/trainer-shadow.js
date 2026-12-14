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
  let cur = null, mine = null, mineAudio = null, recorder = null, stream = null, stopTimer = 0, done = 0, lastId = "";
  let blocked = false, showRom = false, starting = false, recGen = 0, autoLoop = false, autoTimer = 0;

  /* the Study view owns the pitch switch; this view reads it off the page */
  const pitchOn = () => document.body.classList.contains("pitch");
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
  const listen = () => { stopMine(); return Speech.say(speechText(cur), hasClip(cur)); };
  const playMine = () => new Promise((res) => {
    if (!mine) return res();
    Speech.stop();
    stopMine();
    const a = new Audio(mine);
    mineAudio = a;
    a.onended = a.onpause = a.onerror = () => { if (mineAudio === a) mineAudio = null; res(); };
    a.play().catch(() => { if (mineAudio === a) mineAudio = null; res(); });
  });

  function stopAuto() {
    autoLoop = false;
    clearTimeout(autoTimer);
    autoTimer = 0;
  }
  async function runAuto() {
    if (!autoLoop || !cur) return;
    await listen();
    if (!autoLoop || !cur) return;
    autoTimer = setTimeout(() => {
      if (!autoLoop || !cur) return;
      const early = pick();
      $("shadow-early").hidden = !early;
      render();
      runAuto();
    }, 3000);
  }
  function toggleAuto() {
    if (autoLoop) { stopAuto(); Speech.stop(); render(); return; }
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
    if (recorder && recorder.state === "recording") return stopRecording();
    if (starting) return;
    starting = true;
    const gen = ++recGen;
    Speech.stop();
    stopMine();
    let s;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch { starting = false; blocked = true; return render(); }
    starting = false;
    if (gen !== recGen || !cur) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    const chunks = [];
    let mr;
    try {
      mr = new MediaRecorder(stream);
      recorder = mr;
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        clearTimeout(stopTimer);
        s.getTracks().forEach((t) => t.stop()); /* release the microphone */
        if (stream === s) stream = null;
        if (recorder === mr) recorder = null;
        if (gen === recGen && cur && chunks.length) {
          releaseMine();
          mine = URL.createObjectURL(new Blob(chunks, { type: mr.mimeType }));
          done++;
        }
        if (cur) render();
      };
      mr.start();
    } catch {
      s.getTracks().forEach((t) => t.stop());
      if (stream === s) stream = null;
      if (recorder === mr) recorder = null;
      blocked = true;
      return render();
    }
    stopTimer = setTimeout(stopRecording, MAX_MS);
    render();
  }

  function render() {
    const c = cur;
    if (!c) return;
    const recording = recorder?.state === "recording";
    $("shadow-card").innerHTML = `<span class="tag">${esc(c.deck)}</span>
      <div class="qkana" lang="ja">${pitchOn() && PITCH[c.id] ? pitched(c) : esc(c.kana.join(""))}</div>
      ${pitchOn() && PITCH[c.id] ? `<p class="qrom pt">pitch: ${pitchLabel(PITCH[c.id][0])}</p>` : ""}
      <p class="qmean">${esc(c.mean)}</p>
      ${showRom ? `<p class="qrom">${esc(spokenRom(c))}</p>` : ""}
      <div class="qbtns">
        <button type="button" class="qb" id="sh-play">▶ Listen <kbd>s</kbd></button>
        ${canRecord && !blocked ? `<button type="button" class="qb ghost${recording ? " rec" : ""}" id="sh-rec">${recording ? "■ Stop" : "● Record"} <kbd>r</kbd></button>` : ""}
        <button type="button" class="qb ghost" id="sh-mine"${mine ? "" : " disabled"}>▶ You <kbd>m</kbd></button>
        <button type="button" class="qb ghost" id="sh-both"${mine ? "" : " disabled"}>Voice, then you</button>
      </div>
      <div class="qbtns">
        <button type="button" class="qb ghost" id="sh-rom">${showRom ? "Hide" : "Show"} reading</button>
        <button type="button" class="qb ghost${autoLoop ? " rec" : ""}" id="sh-auto" aria-pressed="${autoLoop}" title="Hands-free commute loop: hear phrase, pause 3s to repeat aloud, advance">${autoLoop ? "■ Stop loop" : "↻ Auto-loop"}</button>
        <button type="button" class="qb ghost" id="sh-next">Next phrase → <kbd>n</kbd></button>
      </div>`;
    $("sh-play").onclick = () => { stopAuto(); listen(); render(); };
    if ($("sh-rec")) $("sh-rec").onclick = () => { stopAuto(); toggleRecord(); };
    $("sh-mine").onclick = () => { stopAuto(); playMine(); render(); };
    $("sh-both").onclick = async () => { stopAuto(); render(); await listen(); await new Promise((r) => setTimeout(r, 250)); await playMine(); };
    $("sh-rom").onclick = () => { showRom = !showRom; render(); };
    $("sh-auto").onclick = toggleAuto;
    $("sh-next").onclick = next;
    $("shadow-note").textContent = !canRecord ? "This browser can't record — listen, then say it out loud along with the voice."
      : blocked ? "The microphone is blocked — you can still listen and say it out loud; allow it in the site settings to record."
      : "";
    $("shadow-count").textContent = done ? `${done} recording${done === 1 ? "" : "s"} this visit` : "";
  }
  function next() {
    stopAuto();
    stopRecording(true);
    Speech.stop();
    const early = pick();
    $("shadow-early").hidden = !early;
    render();
    listen();
  }

  document.addEventListener("keydown", (e) => {
    if (!document.body.classList.contains("mode-shadow") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (/^(BUTTON|A|SUMMARY)$/.test(e.target.tagName) && (e.key === " " || e.key === "Enter")) return;
    if (e.key === "Escape" && autoLoop) { e.preventDefault(); stopAuto(); Speech.stop(); render(); return; }
    const act = {
      s: () => { stopAuto(); listen(); render(); },
      r: canRecord && !blocked ? () => { stopAuto(); toggleRecord(); } : null,
      m: () => { stopAuto(); playMine(); render(); },
      n: next,
    }[e.key];
    if (act) { e.preventDefault(); act(); }
  });

  return {
    wire() {
      syncAudioChecks("sh-male", "sh-rand", "sh-slow");
      on("sh-slow", "change", () => Prefs.setSlow($("sh-slow").checked));
      on("sh-male", "change", () => Prefs.setVoice($("sh-male").checked ? "m" : "f"));
      on("sh-rand", "change", () => { Prefs.setRandVoice($("sh-rand").checked); $("sh-male").disabled = Prefs.randVoice(); });
      on("sh-pitch", "change", () => { $("tP").click(); if (pitchOn() && cur && !PITCH[cur.id]) next(); else render(); });
    },
    /* entering the view: a fresh phrase, said once so the ear has it */
    start() { syncAudioChecks("sh-male", "sh-rand", "sh-slow"); $("sh-pitch").checked = pitchOn(); next(); },
    /* leaving: let go of the microphone and any audio */
    stop() {
      stopAuto();
      stopRecording(true);
      Speech.stop();
      releaseMine();
      cur = null;
    },
  };
})();
