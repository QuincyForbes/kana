"use strict";
/* Kana Trainer — Speak view: shadowing. Hear a native clip, say it along
   with the voice, record yourself and play the two back to back. Supports
   SRS-aware phrase selection (Hamada 2014), speaking-rate variability
   (0.75× / 1.0× / 1.15×, Hirata 2007), and simultaneous dialogue shadowing.
   Nothing here is graded or scheduled and recordings stay in memory only.  */
const Shadow = (() => {
  const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
  const MAX_MS = 8000;
  const DLG_MAX_MS = 45000;

  let cur = null, mine = null, mineAudio = null, recorder = null, stream = null, stopTimer = 0, done = 0, lastId = "";
  let recErr = "", showRom = false, starting = false, recGen = 0, playGen = 0, autoGen = 0, autoLoop = false, autoTimer = 0;
  let source = "phrases", rate = 1, learnedOnly = false, poolMeta = { early: false, learnedActive: false, learnedCount: 0, learnedLow: false };
  let dlgIndex = 0, dlgPlaying = false, dlgShadowing = false, dlgLineIdx = -1, dlgGen = 0, dlgFinishTimer = 0;

  /* the Study view owns the pitch switch; this view reads it off the page */
  const pitchOn = () => document.body.classList.contains("pitch");
  const isRecording = () => recorder?.state === "recording";
  const hasDialogues = () => typeof DIALOGUES !== "undefined" && DIALOGUES.length > 0;
  const pitched = (c) => {
    const pat = pitchPattern(PITCH[c.id][0], c.kana.length);
    return c.kana.map((k, i) => `<span class="pk${pat[i].hi ? " hi" : ""}${pat[i].drop ? " drop" : ""}">${esc(k)}</span>`).join("");
  };

  function syncRateUI() {
    document.querySelectorAll("#sh-rate [data-rate]").forEach((b) => {
      b.setAttribute("aria-pressed", String(Math.abs(Number(b.dataset.rate) - rate) < 0.01));
    });
    const slowBox = $("sh-slow");
    if (slowBox) slowBox.checked = rate < 0.9;
  }

  function syncSourceUI() {
    document.querySelectorAll("#sh-src [data-src]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.src === source));
    });
    const learnedLabel = $("sh-learned")?.closest("label");
    if (learnedLabel) learnedLabel.hidden = source === "dialogues";
  }

  function pool() {
    /* with pitch on, only phrases that have an accent to show */
    const every = CARDS.filter((c) => c.type === "phrase" && !c.custom && hasClip(c));
    const all = pitchOn() && every.some((c) => PITCH[c.id]) ? every.filter((c) => PITCH[c.id]) : every;
    if (learnedOnly) {
      const seen = all.filter((c) => !!Srs.record(c.id));
      if (seen.length >= 5) {
        return { list: seen, early: false, learnedActive: true, learnedCount: seen.length, learnedLow: false };
      }
      const ready = all.filter(readableCard);
      const fallback = ready.length ? ready : all.slice().sort((a, b) => a.kana.length - b.kana.length).slice(0, 12);
      return { list: fallback, early: !ready.length, learnedActive: false, learnedCount: seen.length, learnedLow: true };
    }
    const ready = all.filter(readableCard);
    return ready.length
      ? { list: ready, early: false, learnedActive: false, learnedCount: 0, learnedLow: false }
      : { list: all.slice().sort((a, b) => a.kana.length - b.kana.length).slice(0, 12), early: true, learnedActive: false, learnedCount: 0, learnedLow: false };
  }

  function pick() {
    const p = pool();
    poolMeta = p;
    const { list, early } = p;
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

  function playAtRate(voice, text, isStale) {
    if (typeof Dialogues !== "undefined" && typeof Dialogues.playLine === "function") {
      return Dialogues.playLine(voice, text, { rate, isStale });
    }
    return Speech.say(text, true, { slow: rate < 0.9 });
  }

  const listen = () => {
    const gen = ++playGen;
    stopMine();
    if (typeof Dialogues !== "undefined") Dialogues.stop();
    if (!cur) return Promise.resolve();
    return playAtRate("pref", speechText(cur), () => gen !== playGen);
  };

  const playMine = () => new Promise((res) => {
    if (!mine || isRecording()) return res();
    playGen++;
    Speech.stop();
    if (typeof Dialogues !== "undefined") Dialogues.stop();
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
    if (!autoLoop || !cur || source !== "phrases") return;
    await listen();
    if (gen !== autoGen || !autoLoop || !cur) return;
    const pauseMs = Math.max(2200, (cur.kana?.length || 4) * 320 / rate);
    autoTimer = setTimeout(() => {
      if (gen !== autoGen || !autoLoop || !cur) return;
      const early = pick();
      $("shadow-early").hidden = !early;
      render();
      runAuto();
    }, pauseMs);
  }

  function toggleAuto() {
    if (autoLoop) { stopAuto(); Speech.stop(); if (typeof Dialogues !== "undefined") Dialogues.stop(); render(); return; }
    playGen++;
    stopRecording(true);
    autoLoop = true;
    render();
    runAuto();
  }

  function stopDialogue(discardRec = false) {
    dlgGen++;
    clearTimeout(dlgFinishTimer);
    dlgFinishTimer = 0;
    const wasShadowing = dlgShadowing;
    dlgPlaying = false;
    dlgShadowing = false;
    dlgLineIdx = -1;
    if (discardRec && starting) recGen++;
    if (typeof Dialogues !== "undefined") Dialogues.stop();
    Speech.stop();
    if (wasShadowing || isRecording()) stopRecording(discardRec);
  }

  function stopRecording(discard = false) {
    if (discard) recGen++;
    clearTimeout(stopTimer);
    stopTimer = 0;
    if (recorder && recorder.state !== "inactive") recorder.stop(); /* onstop finishes the job */
  }

  async function startRecorder({ maxMs = MAX_MS, stopAudio = true } = {}) {
    if (starting) return false;
    starting = true;
    recErr = "";
    const gen = ++recGen;
    if (stopAudio) {
      playGen++;
      Speech.stop();
      if (typeof Dialogues !== "undefined") Dialogues.stop();
    }
    stopMine();
    let s;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      starting = false;
      if (gen !== recGen) return false;
      const name = err?.name || "";
      recErr = name === "NotAllowedError" || name === "PermissionDeniedError"
        ? "Microphone permission was denied — allow it in site settings, then tap Record again."
        : name === "NotFoundError" || name === "DevicesNotFoundError"
        ? "No microphone was found on this device — connect one and tap Record again."
        : name === "NotReadableError" || name === "TrackStartError"
        ? "The microphone is in use by another app — close it there and tap Record again."
        : "Couldn't access the microphone — check browser permissions and tap Record again.";
      render();
      return false;
    }
    starting = false;
    const active = source === "dialogues" ? hasDialogues() : !!cur;
    if (gen !== recGen || !active) {
      s.getTracks().forEach((t) => t.stop());
      return false;
    }
    stream = s;
    const chunks = [];
    let mr;
    try {
      const mt = AudioKit.pickRecorderMime();
      mr = mt ? new MediaRecorder(stream, { mimeType: mt }) : new MediaRecorder(stream);
      recorder = mr;
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onerror = () => {
        clearTimeout(stopTimer);
        s.getTracks().forEach((t) => t.stop());
        if (stream === s) stream = null;
        if (recorder === mr) recorder = null;
        dlgShadowing = false;
        if (dlgPlaying) stopDialogue(true);
        recErr = "Recording failed — try tapping Record again.";
        render();
      };
      mr.onstop = () => {
        clearTimeout(stopTimer);
        s.getTracks().forEach((t) => t.stop()); /* release the microphone */
        if (stream === s) stream = null;
        if (recorder === mr) recorder = null;
        const wasDlgShadow = dlgShadowing;
        dlgShadowing = false;
        const stillHere = source === "dialogues" ? hasDialogues() : !!cur;
        if (gen === recGen && stillHere && chunks.length) {
          releaseMine();
          mine = URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || mt || "audio/webm" }));
          done++;
          if (typeof AutoPilot !== "undefined") {
            if (wasDlgShadow || source === "dialogues") {
              const ap = AutoPilot.markDone("speak");
              if (ap?.justCompleted) toast("Dialogue shadowing done (4/4)!");
            } else {
              const ap = AutoPilot.record("speak", 1, 3);
              if (ap?.justCompleted) toast("Shadowing done (4/4)!");
            }
          }
        }
        if (stillHere) render();
      };
      mr.start();
    } catch {
      s.getTracks().forEach((t) => t.stop());
      if (stream === s) stream = null;
      if (recorder === mr) recorder = null;
      recErr = "Couldn't start recording in this browser — tap Record to try again.";
      render();
      return false;
    }
    stopTimer = setTimeout(() => stopRecording(false), maxMs);
    return true;
  }

  async function toggleRecord() {
    if (isRecording()) return stopRecording(false);
    const ok = await startRecorder({ maxMs: MAX_MS, stopAudio: true });
    if (ok) render();
  }

  function updateDlgHighlight(idx) {
    dlgLineIdx = idx;
    const rows = document.querySelectorAll("#sh-dlg-lines .sh-dlg-line");
    rows.forEach((r, i) => r.classList.toggle("speaking", i === idx));
  }

  async function runDialogue({ shadow = false } = {}) {
    if (!hasDialogues()) return;
    if (dlgPlaying || dlgShadowing || isRecording()) {
      const wasShadow = dlgShadowing || isRecording();
      stopDialogue(false);
      if (shadow === wasShadow) { render(); return; }
    }
    stopMine();
    recErr = "";
    const gen = ++dlgGen;
    if (typeof Dialogues !== "undefined") Dialogues.prime?.();
    if (shadow) {
      const started = await startRecorder({ maxMs: DLG_MAX_MS, stopAudio: false });
      if (!started) return;
      if (gen !== dlgGen) { stopRecording(true); return; }
      dlgShadowing = true;
    }
    const dlg = DIALOGUES[dlgIndex];
    dlgPlaying = true;
    dlgLineIdx = 0;
    render();
    let blocked = false;
    for (let i = 0; i < dlg.lines.length; i++) {
      if (gen !== dlgGen) return;
      updateDlgHighlight(i);
      const st = await playAtRate(dlg.lines[i][0], dlg.lines[i][2], () => gen !== dlgGen);
      if (gen !== dlgGen) return;
      if (st === "blocked") { blocked = true; break; }
      await new Promise((r) => setTimeout(r, Math.round(450 / rate)));
      if (gen !== dlgGen) return;
    }
    if (gen !== dlgGen) return;
    dlgPlaying = false;
    updateDlgHighlight(-1);
    if (blocked) {
      dlgShadowing = false;
      recErr = "Browser blocked audio playback — tap Play or Shadow again to allow audio.";
      if (isRecording()) stopRecording(true);
      render();
      return;
    }
    if (shadow && isRecording()) {
      /* brief tail so the learner finishes shadowing the final syllables */
      dlgFinishTimer = setTimeout(() => {
        dlgFinishTimer = 0;
        if (isRecording()) stopRecording(false);
      }, 650);
    } else {
      render();
    }
  }

  function doPlay() {
    if (source === "dialogues") return runDialogue({ shadow: false });
    const wasAuto = autoLoop;
    stopAuto();
    listen();
    if (wasAuto) render();
  }

  function doRecord() {
    if (!canRecord) return;
    if (source === "dialogues") return runDialogue({ shadow: true });
    stopAuto();
    toggleRecord();
  }

  function doMine() {
    if (isRecording() || !mine) return;
    if (source === "dialogues") {
      if (dlgPlaying) { stopDialogue(false); render(); }
      playMine();
      return;
    }
    const wasAuto = autoLoop;
    stopAuto();
    playMine();
    if (wasAuto) render();
  }

  function renderDialogue(card) {
    if (!hasDialogues()) {
      card.innerHTML = `<p class="qdone">No dialogues available.</p>`;
      return;
    }
    const dlg = DIALOGUES[dlgIndex] || DIALOGUES[0];
    const recording = isRecording();
    const canPlayMine = !!mine && !recording;
    const pct = typeof Dialogues !== "undefined" && typeof Dialogues.coverage === "function" ? Dialogues.coverage(dlg) : null;
    card.innerHTML = `<div class="sh-dlg-head">
        <span class="tag">Level ${dlg.level} · ${esc(dlg.topic)}${pct !== null ? ` · ${pct}% readable` : ""}</span>
        <select id="sh-dlg-pick" class="sh-dlg-pick" aria-label="Choose dialogue">${DIALOGUES.map((d, i) =>
          `<option value="${i}"${i === dlgIndex ? " selected" : ""}>L${d.level} · ${esc(d.title)}</option>`).join("")}</select>
      </div>
      <h2 class="sh-dlg-title">${esc(dlg.title)} <span class="dlg-jp" lang="ja">${esc(dlg.jp)}</span></h2>
      <ol class="sh-dlg-lines" id="sh-dlg-lines">${dlg.lines.map(([v, spk, jp, rom, en], li) => `
        <li class="sh-dlg-line${li === dlgLineIdx ? " speaking" : ""}">
          <span class="dlg-spk ${v}">${esc(spk)}</span>
          <button type="button" class="dlg-body" data-sh-line="${li}">
            <span class="dlg-txt" lang="ja">${esc(jp)}</span>
            ${showRom ? `<span class="dlg-rom">${esc(rom)}</span>` : ""}
            <span class="dlg-en">${esc(en)}</span>
          </button>
        </li>`).join("")}</ol>
      <div class="qbtns">
        <button type="button" class="qb${dlgPlaying && !dlgShadowing ? " rec" : ""}" id="sh-dlg-play">${dlgPlaying && !dlgShadowing ? "■ Stop" : "▶ Play dialogue"} <kbd>s</kbd></button>
        ${canRecord ? `<button type="button" class="qb ghost${dlgShadowing ? " rec" : ""}" id="sh-dlg-shadow" aria-pressed="${dlgShadowing}">${dlgShadowing ? "■ Stop shadowing" : "● Shadow while listening"} <kbd>r</kbd></button>` : ""}
        <button type="button" class="qb ghost" id="sh-mine"${canPlayMine ? "" : " disabled"}>▶ Play my shadow <kbd>m</kbd></button>
      </div>
      <div class="qbtns">
        <button type="button" class="qb ghost" id="sh-rom" aria-pressed="${showRom}">${showRom ? "Hide" : "Show"} reading</button>
        <button type="button" class="qb ghost" id="sh-next">Next dialogue → <kbd>n</kbd></button>
      </div>`;
    $("sh-dlg-pick").onchange = (e) => {
      stopDialogue(true);
      releaseMine();
      dlgIndex = Math.max(0, Math.min(DIALOGUES.length - 1, +e.target.value || 0));
      render();
    };
    $("sh-dlg-play").onclick = () => runDialogue({ shadow: false });
    if ($("sh-dlg-shadow")) $("sh-dlg-shadow").onclick = () => runDialogue({ shadow: true });
    $("sh-mine").onclick = doMine;
    $("sh-rom").onclick = () => { showRom = !showRom; render(); };
    $("sh-next").onclick = next;
    card.querySelectorAll("[data-sh-line]").forEach((btn) => {
      btn.onclick = () => {
        const li = +btn.dataset.shLine;
        const line = dlg.lines[li];
        if (!line) return;
        const wasActive = dlgPlaying || dlgShadowing;
        stopDialogue(true);
        stopMine();
        if (wasActive) render();
        const gen = ++dlgGen;
        updateDlgHighlight(li);
        playAtRate(line[0], line[2], () => gen !== dlgGen).then(() => {
          if (gen === dlgGen) updateDlgHighlight(-1);
        });
      };
    });
    $("shadow-note").textContent = !canRecord
      ? "This browser can't record — play the dialogue and shadow both voices out loud."
      : dlgShadowing ? "Shadowing live — speak right along with the dialogue (Esc to cancel)."
      : recErr || (canPlayMine ? "Tap ▶ Play my shadow to compare your timing and intonation alongside the transcript." : "Hit ● Shadow while listening to record yourself speaking alongside the dialogue.");
    const counts = [];
    if (done) counts.push(`${done} recording${done === 1 ? "" : "s"} this visit`);
    counts.push(`dialogue ${dlgIndex + 1} of ${DIALOGUES.length}`);
    $("shadow-count").textContent = counts.join(" · ");
  }

  function render() {
    const card = $("shadow-card");
    if (!card) return;
    const activeId = card.contains(document.activeElement) ? document.activeElement.id : "";
    syncRateUI();
    syncSourceUI();
    if (source === "dialogues") {
      $("shadow-early").hidden = true;
      renderDialogue(card);
      if (activeId) {
        const nextEl = $(activeId);
        if (nextEl && !nextEl.disabled) nextEl.focus({ preventScroll: true });
      }
      return;
    }
    const c = cur;
    if (!c) return;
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
    if ($("sh-rec")) $("sh-rec").onclick = doRecord;
    $("sh-mine").onclick = doMine;
    $("sh-both").onclick = async () => {
      if (isRecording() || !mine) return;
      const wasAuto = autoLoop;
      stopAuto();
      if (wasAuto) render();
      const gen = ++playGen;
      stopMine();
      await playAtRate("pref", speechText(cur), () => gen !== playGen);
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
      : recErr || (poolMeta.learnedLow ? "Learn 5+ phrases in Quiz to unlock learned-only shadowing." : "");
    const counts = [];
    if (poolMeta.learnedActive) counts.push(`shadowing ${poolMeta.learnedCount} learned phrases`);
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
    stopDialogue(true);
    stopRecording(true);
    Speech.stop();
    if (source === "dialogues") {
      if (!hasDialogues()) return;
      dlgIndex = (dlgIndex + 1) % DIALOGUES.length;
      releaseMine();
      render();
      return;
    }
    const early = pick();
    $("shadow-early").hidden = !early;
    render();
    listen();
  }

  function setSource(nextSrc) {
    if (nextSrc !== "phrases" && nextSrc !== "dialogues") return;
    if (nextSrc === source) return;
    playGen++;
    stopAuto();
    stopDialogue(true);
    stopRecording(true);
    Speech.stop();
    releaseMine();
    recErr = "";
    source = nextSrc;
    if (source === "phrases") {
      const early = pick();
      $("shadow-early").hidden = !early;
      render();
      listen();
    } else {
      render();
    }
  }

  return {
    wire() {
      syncAudioChecks("sh-male", "sh-rand", "sh-slow");
      rate = Prefs.slow() ? 0.75 : 1;
      syncRateUI();
      syncSourceUI();
      on("sh-slow", "change", () => {
        const slow = $("sh-slow").checked;
        Prefs.setSlow(slow);
        rate = slow ? 0.75 : 1;
        syncRateUI();
      });
      on("sh-male", "change", () => Prefs.setVoice($("sh-male").checked ? "m" : "f"));
      on("sh-rand", "change", () => { Prefs.setRandVoice($("sh-rand").checked); $("sh-male").disabled = Prefs.randVoice(); });
      on("sh-pitch", "change", () => { $("tP").click(); if (source === "phrases" && pitchOn() && cur && !PITCH[cur.id]) next(); else render(); });
      if ($("sh-learned")) {
        on("sh-learned", "change", () => {
          learnedOnly = $("sh-learned").checked;
          if (source === "phrases") next();
        });
      }
      if ($("sh-src")) {
        $("sh-src").addEventListener("click", (e) => {
          const b = e.target.closest("[data-src]");
          if (b) setSource(b.dataset.src);
        });
      }
      if ($("sh-rate")) {
        $("sh-rate").addEventListener("click", (e) => {
          const b = e.target.closest("[data-rate]");
          if (!b) return;
          rate = Number(b.dataset.rate) || 1;
          Prefs.setSlow(rate < 0.9);
          syncRateUI();
        });
      }
      document.addEventListener("keydown", (e) => {
        if (!document.body.classList.contains("mode-shadow") || e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.querySelector(".deckmenu") || $("kbd-modal")?.open) return;
        if (e.target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
        if (/^(BUTTON|A|SUMMARY)$/.test(e.target.tagName) && (e.key === " " || e.key === "Enter")) return;
        if (e.key === "Escape" && (autoLoop || isRecording() || dlgPlaying || dlgShadowing || dlgLineIdx >= 0)) {
          e.preventDefault();
          if (dlgPlaying || dlgShadowing || dlgLineIdx >= 0) { stopDialogue(true); render(); }
          else if (autoLoop) { stopAuto(); Speech.stop(); if (typeof Dialogues !== "undefined") Dialogues.stop(); render(); }
          else stopRecording(true);
          return;
        }
        const k = e.key.toLowerCase();
        const act = {
          s: doPlay,
          r: canRecord ? doRecord : null,
          m: doMine,
          n: next,
        }[k];
        if (act) { e.preventDefault(); act(); }
      });
    },
    syncPrefs() {
      syncAudioChecks("sh-male", "sh-rand", "sh-slow");
      rate = Prefs.slow() ? 0.75 : (rate === 1.15 ? 1.15 : 1);
      syncRateUI();
    },
    /* entering the view: sync prefs and start fresh */
    start() {
      this.syncPrefs();
      if ($("sh-learned")) learnedOnly = $("sh-learned").checked;
      $("sh-pitch").checked = pitchOn();
      syncSourceUI();
      if (source === "dialogues") render();
      else next();
    },
    /* Auto-Pilot entry: enable learned-first shadowing and start cleanly */
    startAuto(dlgId) {
      if (dlgId && hasDialogues()) {
        const idx = DIALOGUES.findIndex((d) => d.id === dlgId);
        if (idx >= 0) dlgIndex = idx;
      }
      learnedOnly = true;
      if ($("sh-learned")) $("sh-learned").checked = true;
      source = "phrases";
      this.start();
    },
    /* leaving: let go of the microphone and any audio */
    stop() {
      playGen++;
      stopAuto();
      stopDialogue(true);
      stopRecording(true);
      Speech.stop();
      releaseMine();
      cur = null;
    },
  };
})();
