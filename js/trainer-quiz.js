"use strict";
/* Kana Trainer — Quiz view. Draws whatever state QuizSession
   (js/trainer-session.js) is in and wires the controls around it: the card,
   shortcuts, the sprint clock, backup/import and custom decks.             */
const Quiz = (() => {
  const S = QuizSession, session = S.state, settings = S.settings;
  const { counterpart, clozeOf, listening, hearing, matching, clozing, typedApplies } = S;
  const building = () => session.mode === "build" && !session.intro && typeof S.sentenceChunks === "function" && !!S.sentenceChunks(session.current);
  const FONT_LABEL = { gothic: "Gothic", mincho: "Mincho", hand: "Handwritten" };
  const againMins = Math.max(1, Math.round(CONFIG.againDelay / 60e3));
  const ivLabel = (d) => (d == null ? "" : !d ? `${againMins}m` : d >= 60 ? `${Math.round(d / 30)}mo` : `${d}d`);
  const ivTag = (c, g) => {
    if (S.sprinting()) return "";
    const lbl = ivLabel(S.previewInterval(c, g));
    return lbl ? ` <small>${lbl}</small>` : "";
  };
  const cardNote = (id) => cleanNotes(store.get(KEYS.notes))[id] || "";
  const saveCardNote = (id, text) => {
    const all = cleanNotes(store.get(KEYS.notes));
    const t = String(text || "").trim().slice(0, 160);
    if (t) all[id] = t; else delete all[id];
    store.set(KEYS.notes, all);
  };

  /* memory hook for the 46 base characters, from the guide. Looked up by
     glyph (BASE_LINK), not romaji — を and お share "o", ウォ and を "wo". */
  const mnemOf = (c, ch) => {
    const g = ch || c.char;
    const m = c.type === "char" ? MNEM[BASE_LINK[g]] : null;
    return m ? m[K2H[g] !== undefined ? 1 : 0] : "";
  };
  function speak(c, { slow = false } = {}) {
    const p = Speech.say(speechText(c), hasClip(c), { slow: slow || Prefs.slow() });
    return Promise.resolve(p).then((res) => {
      if (res === "blocked") {
        const rep = $("bReplay");
        if (rep) rep.textContent = "🔊 Tap to play";
      }
      return res;
    });
  }
  /* screen readers hear the prompt and the verdict, not every re-render.
     Clear and re-set after a short tick so consecutive identical prompts still announce. */
  let liveTimer = 0;
  const announce = (html) => {
    const live = $("qlive");
    if (!live) return;
    clearTimeout(liveTimer);
    live.innerHTML = "";
    liveTimer = setTimeout(() => { live.innerHTML = html; }, 30);
  };
  const focusInCard = (el) => {
    if (!el || !document.body.classList.contains("mode-quiz")) return;
    const ae = document.activeElement;
    if (!ae || ae === document.body || ae === $("view-quiz") || $("qarea")?.contains(ae))
      el.focus({ preventScroll: true });
  };

  /* response-time fluency timer + word-tile sentence builder state */
  let cardShownAt = 0, hiddenAt = 0, timedCardKey = "", cardTurn = 0;
  let buildKey = "", buildBank = [], buildPicked = [];
  function resetTurn() {
    cardTurn++;
    timedCardKey = "";
    cardShownAt = 0;
    hiddenAt = 0;
    session.rtMs = null;
    buildKey = "";
    buildBank = [];
    buildPicked = [];
  }
  function captureRT() {
    if (hiddenAt > 0) {
      if (!session.revealed && cardShownAt > 0) cardShownAt += performance.now() - hiddenAt;
      hiddenAt = 0;
    }
    if (cardShownAt > 0 && session.rtMs == null) {
      session.rtMs = Math.max(0, Math.round(performance.now() - cardShownAt));
    }
    return session.rtMs;
  }
  function ensureBuilder(c) {
    const key = `${c.id}|${cardTurn}`;
    const chunks = typeof S.sentenceChunks === "function" ? S.sentenceChunks(c) : null;
    if (!chunks || !chunks.length) { buildKey = ""; buildBank = []; buildPicked = []; return; }
    if (buildKey === key && buildBank.length === chunks.length) {
      buildBank.forEach((tile) => {
        if (chunks[tile.idx]) tile.text = chunks[tile.idx].text;
      });
      return;
    }
    const items = chunks.map((ch, idx) => ({ text: ch.text, kana: ch.kana || ch.text, idx }));
    if (items.length > 1) {
      const target = chunks.map((ch) => ch.kana || ch.text).join("");
      let tries = 0;
      do { shuffle(items); tries++; }
      while (tries < 6 && items.map((x) => x.kana).join("") === target);
      if (items.map((x) => x.kana).join("") === target) {
        const swapIdx = items.findIndex((x, i) => i > 0 && x.kana !== items[0].kana);
        if (swapIdx > 0) [items[0], items[swapIdx]] = [items[swapIdx], items[0]];
      }
    }
    buildKey = key;
    buildBank = items;
    buildPicked = [];
  }
  function chooseOption(glyph) {
    captureRT();
    S.choose(glyph);
    render();
  }

  /* draw the card the session just dealt, warming the clip after it */
  let preAudio = null;
  function show() {
    resetTurn();
    const up = session.queue[0];
    if (up && hasClip(up) && !Prefs.randVoice()) {
      const url = Prefs.voiceDirs()[0] + encodeURIComponent(speechText(up)) + ".mp3";
      if (navigator.serviceWorker?.controller) fetch(url).catch(() => {});
      else {
        if (!preAudio) { preAudio = new Audio(); preAudio.preload = "auto"; }
        preAudio.src = url;
        preAudio.load();
      }
    }
    render();
  }
  /* rebuild the queue from what's due and deal from it */
  const deal = () => { S.buildQueue(); S.next(); show(); };
  function reveal(verdict) { captureRT(); S.reveal(verdict); render(); }
  /* out of an introduction: on to the next card, or straight to "known" */
  function learned() { S.learned(); show(); }
  function recordAutoSrs() {
    if (typeof AutoPilot === "undefined") return;
    let r = AutoPilot.record("srs", 1, 10);
    if (!r?.justCompleted && !AutoPilot.today().steps?.srs && S.stats().due === 0 && !session.current) {
      r = AutoPilot.markDone("srs");
    }
    if (r?.justCompleted) toast("Daily reviews done (1/4) — click Next in Today's Plan!");
  }
  function knowIt() { S.knowIt(); recordAutoSrs(); show(); updateDueBadge(); }

  /* ---- 60s sprint: the session picks and grades, the clock lives here ---- */
  let clock = null, left = 0;
  /* completed: the minute ran out. redeal: false when something else takes
     over next (tab change, reset, drill)                                   */
  function stopSprint(completed, redeal = true) {
    clearInterval(clock);
    clock = null;
    const r = S.endSprint(completed);
    document.body.classList.remove("sprinting");
    $("qsprint").textContent = "60s sprint";
    $("qdeck").disabled = false;
    $("sprint-box").hidden = true;
    $("qsession").hidden = false;
    if (completed) {
      if (typeof AutoPilot !== "undefined") {
        const ap = AutoPilot.markDone("drill");
        if (ap?.justCompleted) toast("Weakness drill done (2/4)!");
      }
      stats();
      $("qarea").innerHTML = `<div class="qcard"><div class="qdone">
        <p><b>Sprint over — ${r.count} correct in 60 seconds.</b>${r.isBest && r.count > 0 ? " New best for this deck!" : ` Best: ${r.best}.`}</p>
        <div class="qbtns"><button class="qb" id="qsprint-again">Again</button><button class="qb ghost" id="qsprint-done">Back to reviews</button></div>
      </div></div>`;
      announce(`Sprint over — ${r.count} correct.`);
      $("qsprint-again").onclick = startSprint;
      $("qsprint-done").onclick = deal;
      focusInCard($("qsprint-again"));
    } else if (redeal) deal();
  }
  function startSprint() {
    if (S.sprinting()) return stopSprint(false);
    if (!S.startSprint()) {
      const empty = S.deckCards().length === 0;
      $("qarea").innerHTML = `<div class="qcard"><div class="qdone">
        <p><b>Nothing to sprint through here.</b> ${empty ? "This deck has no cards yet." : "This deck only has flip-and-grade cards — pick a deck with kana readings."}</p>
        <div class="qbtns"><button class="qb ghost" id="qrefill">Back to reviews</button></div></div></div>`;
      $("qrefill").onclick = deal;
      focusInCard($("qrefill"));
      return;
    }
    left = 60;
    clock = setInterval(() => {
      if (--left <= 0) return stopSprint(true);
      $("sprint-left").textContent = left;
    }, 1000);
    document.body.classList.add("sprinting");
    $("qsprint").textContent = "Stop sprint";
    $("qdeck").disabled = true;
    $("sprint-box").hidden = false;
    $("qsession").hidden = true;
    $("sprint-left").textContent = "60";
    $("sprint-count").textContent = "0";
    resetTurn();
    render();
  }

  function grade(good) {
    if (!session.current) return;
    Speech.stop();
    captureRT();
    const rtMs = session.rtMs;
    const wasSprinting = S.sprinting();
    const wasPractice = session.practice;
    S.grade(good, { rtMs });
    if (wasSprinting) { $("sprint-count").textContent = S.sprintCount(); resetTurn(); render(); }
    else {
      if (typeof AutoPilot !== "undefined") {
        if (!wasPractice) {
          recordAutoSrs();
        } else if (!session.practice) {
          const r = AutoPilot.markDone("drill");
          if (r?.justCompleted) toast("Weakness drill done (2/4)!");
        }
      }
      show();
    }
    updateDueBadge();
  }

  function buryCurrent() {
    const c = session.current;
    if (!c || session.intro || S.sprinting() || typeof S.bury !== "function") return;
    Speech.stop();
    S.bury(c);
    show();
    updateDueBadge();
    toast("Buried until tomorrow");
  }

  function suspendCurrent() {
    const c = session.current;
    if (!c || session.intro || S.sprinting() || typeof S.suspend !== "function") return;
    if (!confirm(`Suspend "${cardJp(c)}"? It won't appear in quizzes until you unsuspend it in Progress.`)) return;
    Speech.stop();
    S.suspend(c);
    show();
    updateDueBadge();
    toast("Card suspended — restore anytime in Progress");
  }

  function undo() {
    if (!S.undo()) return;
    Speech.stop();
    resetTurn();
    render();
    updateDueBadge();
  }

  /* ---- rendering ---- */
  function stats() {
    const s = S.stats();
    $("stNew").textContent = s.unseen;
    $("stLearn").textContent = s.learning;
    $("stKnown").textContent = s.known;
    $("stDue").textContent = s.due;
    $("stLeft").textContent = s.left;
    $("stToday").textContent = s.reviewed;
    $("stAcc").textContent = s.reviewed ? ` · ${Math.round(100 * s.correct / s.reviewed)}% right` : "";
    $("qundo").disabled = !s.canUndo;
    $("qadd").disabled = !session.current || S.sprinting();
  }

  /* One face descriptor per card type: prompt shown up front, answer parts
     revealed together. Keeps all six type×face combinations in one shape.  */
  const kanaBlock = (t, big, hide) =>
    `<div class="qkana${big ? " big" : ""}${session.font ? " font-" + session.font : ""}${hide ? " qhide" : ""}" lang="ja">${t}</div>`;
  const meanBlock = (t, hide) => `<p class="qmean${hide ? " qhide" : ""}">${t}</p>`;
  const romBlock = (t, hide) => `<p class="qrom${hide ? " qhide" : ""}">${t}</p>`;

  /* strip grammar explanations (" — を marks…") before showing a Cloze or Meaning→JP prompt */
  const clozeGloss = (m) => String(m || "").split(" — ")[0];

  /* Cloze sentence with optional kanji+furigana support (PHRASE_KANJI) */
  function clozeSentenceHTML(c, idx, part) {
    const blank = session.revealed
      ? `<span class="qblank filled">${esc(part)}</span>`
      : `<span class="qblank">？</span>`;
    if (settings.kanji && typeof PHRASE_KANJI !== "undefined" && PHRASE_KANJI[c.id]) {
      const charPos = c.kana.slice(0, idx).join("").length;
      const hideRt = !session.revealed;
      let pos = 0, replaced = false;
      const parts = PHRASE_KANJI[c.id].map((seg) => {
        if (seg.length > 1) {
          pos += seg[1].length;
          return `<ruby>${esc(seg[0])}<rt${hideRt ? ' class="qhide"' : ""}>${esc(seg[1])}</rt></ruby>`;
        }
        const txt = seg[0], start = pos;
        pos += txt.length;
        if (!replaced && charPos >= start && charPos < pos) {
          const rel = charPos - start;
          replaced = true;
          return esc(txt.slice(0, rel)) + blank + esc(txt.slice(rel + part.length));
        }
        return esc(txt);
      });
      if (replaced) return parts.join("");
    }
    return c.kana.map((k, i) => (i === idx ? blank : esc(k))).join("");
  }

  function faceHTML(c, face) {
    /* Sentence builder: show English meaning up front; reveal shows full Japanese + romaji */
    if (building()) {
      if (!session.revealed) return meanBlock(esc(clozeGloss(c.mean)), false);
      const jpText = (settings.kanji && renderPhraseRuby(c.id, false)) || esc(c.kana.join(""));
      return kanaBlock(jpText, false, false)
        + meanBlock(esc(c.mean), false)
        + romBlock(esc(spokenRom(c)), false);
    }
    /* Cloze: show the phrase with [ ？ ] for the particle and the meaning
       up front; reveal fills in the particle and shows the romaji. */
    if (clozing() && !session.intro) {
      const [idx, part] = clozeOf(c);
      return kanaBlock(clozeSentenceHTML(c, idx, part), false, false)
        + meanBlock(esc(clozeGloss(c.mean)), false)
        + romBlock(esc(spokenRom(c)), true);
    }
    /* hideQ hides the Japanese side, hideA the answer side. In listen mode
       everything is hidden until reveal — the audio IS the prompt. */
    const listen = listening() || hearing();
    const hideQ = listen || face !== "jp";
    const hideA = listen || face === "jp";
    if (c.type === "char") {
      const cp = matching() && session.revealed && !session.intro ? counterpart(c) : "";
      const glyph = cp ? `${esc(c.char)} ↔ ${esc(cp)}` : esc(c.char);
      return kanaBlock(glyph, true, hideQ) + romBlock(esc(c.rom), hideA);
    }
    if (c.type === "custom")
      return kanaBlock(esc(c.front), c.front.length <= 4, hideQ)
        + (c.reading && c.reading !== c.front ? romBlock(esc(c.reading), hideA) : "")
        + meanBlock(esc(c.mean), hideA);
    if (c.type === "kanji") {
      const ruby = (hideRt) =>
        `<ruby>${esc(c.kanji)}<rt${hideRt ? ' class="qhide"' : ""}>${esc(c.furi)}</rt></ruby>`;
      return kanaBlock(ruby(hideA), false, hideQ)
        + meanBlock(`${esc(c.mean)} <span style="color:var(--muted);font-size:13px">· ${esc(c.where)}</span>`, hideA)
        + romBlock(esc(c.rom), true);
    }
    const jpText = (settings.kanji && renderPhraseRuby(c.id, hideA)) || esc(c.kana.join(""));
    const meanTxt = !session.revealed && face !== "jp" ? clozeGloss(c.mean) : c.mean;
    return kanaBlock(jpText, false, hideQ)
      + meanBlock(esc(meanTxt), hideA)
      + romBlock(esc(spokenRom(c)), true);
  }

  function noteBoxHTML(c) {
    const note = cardNote(c.id);
    const lapses = Srs.record(c.id)?.l || 0;
    return `<div class="qnote-wrap">${note ? `<p class="qnote">Note: ${esc(note)}</p>` : ""}
      <button type="button" class="linkbtn qnote-btn" id="qnote-btn" aria-expanded="false" aria-controls="qnote-edit">${note ? "✎ Edit note" : lapses >= 3 ? `＋ Add a personal hook (missed ×${lapses})` : "＋ Add note"}</button>
      <div class="qnote-edit" id="qnote-edit" hidden><input id="qnote-in" maxlength="160" placeholder="Your memory hook…" aria-label="Personal memory note" value="${esc(note)}"><button type="button" class="minibtn" id="qnote-save">Save</button></div></div>`;
  }

  function wireNoteBox(c) {
    const nb = $("qnote-btn"), ne = $("qnote-edit"), ni = $("qnote-in"), ns = $("qnote-save");
    if (!nb || !ne || !ni || !ns) return;
    nb.onclick = () => {
      ne.hidden = !ne.hidden;
      nb.setAttribute("aria-expanded", String(!ne.hidden));
      if (!ne.hidden) ni.focus();
    };
    const commitNote = () => {
      saveCardNote(c.id, ni.value);
      const wrap = document.querySelector("#qarea .qnote-wrap");
      if (wrap) {
        wrap.outerHTML = noteBoxHTML(c);
        wireNoteBox(c);
      }
      $("qnote-btn")?.focus();
    };
    ns.onclick = commitNote;
    bindImeEnter(ni, (e) => { e.preventDefault(); commitNote(); });
    ni.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { ne.hidden = true; nb.setAttribute("aria-expanded", "false"); nb.focus(); }
    });
  }

  function buildUIHTML() {
    const fontCls = session.font ? ` font-${session.font}` : "";
    const used = new Set(buildPicked);
    const tray = buildPicked.length
      ? buildPicked.map((bi, pos) =>
          `<button type="button" class="btile placed" lang="ja" data-unpick="${pos}" title="Remove tile">${buildBank[bi].text}</button>`).join("")
      : `<span class="build-empty">Tap tiles in order to build the sentence</span>`;
    const bank = buildBank.map((tile, bi) => {
      const isUsed = used.has(bi);
      const keyTag = bi < 9 ? `<kbd aria-hidden="true">${bi + 1}</kbd>` : "";
      return `<button type="button" class="btile${isUsed ? " used" : ""}" lang="ja" data-pick="${bi}"${isUsed ? ' disabled aria-pressed="true"' : ' aria-pressed="false"'}>${tile.text}${keyTag}</button>`;
    }).join("");
    return `<div class="build-tray${fontCls}" role="group" aria-label="Assembled sentence">${tray}</div>
      <div class="build-bank${fontCls}" role="group" aria-label="Word tiles">${bank}</div>
      <div class="qbtns">
        <button type="button" class="qb" id="bBuildCheck"${buildPicked.length ? "" : " disabled"}>Check <kbd>enter</kbd></button>
        <button type="button" class="qb ghost" id="bBuildClear"${buildPicked.length ? "" : " disabled"}>Clear</button>
        <button type="button" class="qb ghost" id="bShow">Give up — show it</button>
      </div>`;
  }

  function submitBuild(c) {
    if (!buildPicked.length) return;
    const assembledKana = buildPicked.map((bi) => buildBank[bi].kana).join("");
    const expected = c.kana.join("");
    const ok = assembledKana === expected;
    reveal({ ok, got: assembledKana });
  }

  function wireBuildUI(c) {
    const wrap = $("build-wrap");
    if (!wrap) return;
    wrap.querySelectorAll("[data-pick]").forEach((b) => {
      b.onclick = () => {
        const bi = +b.dataset.pick;
        if (buildPicked.includes(bi)) return;
        buildPicked.push(bi);
        refreshBuildUI(c);
      };
    });
    wrap.querySelectorAll("[data-unpick]").forEach((b) => {
      b.onclick = () => {
        buildPicked.splice(+b.dataset.unpick, 1);
        refreshBuildUI(c);
      };
    });
    const chk = $("bBuildCheck");
    if (chk) chk.onclick = () => submitBuild(c);
    const clr = $("bBuildClear");
    if (clr) clr.onclick = () => { buildPicked = []; refreshBuildUI(c); };
    const showBtn = $("bShow");
    if (showBtn) showBtn.onclick = () => reveal(null);
  }

  function refreshBuildUI(c) {
    const wrap = $("build-wrap");
    if (!wrap) return;
    const hadFocus = wrap.contains(document.activeElement);
    wrap.innerHTML = buildUIHTML();
    wireBuildUI(c);
    if (hadFocus) {
      const target = (buildPicked.length === buildBank.length ? $("bBuildCheck") : null)
        || wrap.querySelector(".build-bank .btile:not(:disabled)")
        || $("bBuildCheck")
        || wrap.querySelector(".build-tray .btile:last-child")
        || $("bBuildClear");
      if (target && !target.disabled) target.focus({ preventScroll: true });
    }
  }

  function controlsHTML() {
    if (!session.revealed) {
      if (building()) {
        ensureBuilder(session.current);
        return `<div class="build-wrap" id="build-wrap">${buildUIHTML()}</div>`;
      }
      const replay = listening() || hearing()
        ? `<div class="qbtns"><button class="qb ghost" id="bReplay">🔊 play again</button></div>` : "";
      if (matching() || hearing() || clozing()) {
        const fontCls = session.font ? ` font-${session.font}` : "";
        return `${replay}<div class="qchoices${fontCls}">${session.choices.map((g, i) =>
          `<button type="button" class="qc" lang="ja" data-match="${esc(g)}">${esc(g)}<kbd>${i + 1}</kbd></button>`).join("")}</div>`;
      }
      /* personalized cards have no fixed romaji — flip-grade them */
      return typedApplies() && !session.current.custom
        ? `${replay}<div class="qbtns"><input id="qtype" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
             aria-label="${listening() ? "Type what you hear" : "Type the romaji or kana"}"
             placeholder="${listening() ? "type what you hear" : "type the romaji, enter to check"}"></div>
           <div class="qbtns"><button class="qb ghost" id="bShow">Give up — show it</button></div>`
        : `${replay}<div class="qbtns"><button class="qb" id="bShow">Show answer</button></div>`;
    }
    const c = session.current;
    const v = session.verdict;
    const cl = clozing() ? clozeOf(c) : null;
    const bld = building();
    const glyph = cl ? cl[1] : hearing() ? c.char : matching() ? counterpart(c) : "";
    const verdict = v
      ? bld
        ? `<p class="verdict ${v.ok ? "ok" : "no"}">${v.ok ? "Correct!" : `Not quite — you built: <span lang="ja">${esc(v.got)}</span>`}</p>`
        : `<p class="verdict ${v.ok ? "ok" : "no"}">${v.ok ? "Correct" : "Not quite"} — ${glyph ? `<span lang="ja">${esc(glyph)}</span> ` : ""}${matching() || cl ? "" : esc(answerRom(c))}${v.ok ? "" : ` (you answered: ${esc(v.got)})`}</p>`
      : "";
    const hint = cl ? `<p class="qmnem">${esc(cl[2])}</p>` : "";
    const m = matching() ? mnemOf(c, counterpart(c)) : mnemOf(c);
    const mnem = m ? `<p class="qmnem">${m}</p>` : "";
    const isLeech = !S.sprinting() && (typeof S.isLeech === "function" ? S.isLeech(c) : ((Srs.record(c.id)?.l || 0) >= 5));
    const leech = isLeech
      ? `<p class="qleech" role="note">Tricky card (5+ misses) — add a memory note below or bury/suspend it for now.</p>`
      : "";
    const noteBox = noteBoxHTML(c);
    const cardActs = !S.sprinting() && (typeof S.bury === "function" || typeof S.suspend === "function")
      ? `<div class="qcard-actions">${typeof S.bury === "function" ? `<button type="button" class="linkbtn" id="bBury" title="Hide this card until tomorrow (key: b)">Bury today <kbd>b</kbd></button>` : ""}${typeof S.suspend === "function" ? `<button type="button" class="linkbtn danger-link" id="bSuspend" title="Pause this card until you unsuspend it in Progress">Suspend</button>` : ""}</div>`
      : "";
    const four = settings.fourGrade && !S.sprinting();
    const slowEasy = four && Number.isFinite(session.rtMs) && session.rtMs >= 4000 && session.rtMs <= 60000;
    const btns = four
      ? `<div class="qbtns qbtns-4">
          <button class="qb again" id="bAgain">Again${ivTag(c, 1)} <kbd>1</kbd></button>
          <button class="qb ghost" id="bHard">Hard${ivTag(c, 2)} <kbd>2</kbd></button>
          <button class="qb" id="bGood">Good${ivTag(c, 3)} <kbd>3</kbd></button>
          <button class="qb ghost${slowEasy ? " slow-hint" : ""}" id="bEasy"${slowEasy ? ' title="Slow recall (4s+) — Good or Hard may fit better"' : ""}>Easy${ivTag(c, 4)}${slowEasy ? ' <span class="rt-hint" aria-label="slow recall">4s+</span>' : ""} <kbd>4</kbd></button></div>`
      : `<div class="qbtns">
          <button class="qb again" id="bAgain">Again${ivTag(c, 1)} <kbd>1</kbd></button>
          <button class="qb" id="bGood">Got it${ivTag(c, 3)} <kbd>2</kbd></button></div>`;
    return `${verdict}${hint}${mnem}${leech}${noteBox}${btns}${cardActs}`;
  }

  function modeNoteHTML() {
    if (S.sprinting() || session.force) return "";
    const cards = S.deckCards();
    if (!cards.length) return "";
    if (settings.mode === "cloze" && !cards.some((x) => clozeOf(x)))
      return `<p class="qwarn qmode-note">This deck has no particle-cloze phrases — showing regular cards instead.</p>`;
    if (settings.mode === "match" && !cards.some((x) => x.type === "char" && counterpart(x)))
      return `<p class="qwarn qmode-note">This deck has no hiragana ↔ katakana pairs — showing regular cards instead.</p>`;
    if (settings.mode === "build" && (typeof S.sentenceChunks !== "function" || !cards.some((x) => S.sentenceChunks(x))))
      return `<p class="qwarn qmode-note">This deck has no buildable phrases — try <b>Basic grammar</b> or <b>All phrases</b> (showing regular cards instead).</p>`;
    return "";
  }

  function render({ quiet = false } = {}) {
    stats();
    const prevInput = quiet ? $("qtype") : null;
    const savedVal = prevInput ? prevInput.value : null;
    const hadInputFocus = prevInput && document.activeElement === prevInput;

    const kbd = document.querySelector("#view-quiz .kbd");
    if (kbd) {
      const sp = S.sprinting();
      const picking = !session.revealed && !session.intro && session.choices.length > 0;
      const bld = !session.revealed && building();
      const buryHint = sp ? "" : ` &nbsp; <kbd>b</kbd> bury`;
      const undoHint = sp ? "" : ` &nbsp; <kbd>u</kbd> undo`;
      const helpBtn = ` &nbsp; <button type="button" class="kbd-help" data-kbd-open title="All keyboard shortcuts (?)"><kbd>?</kbd> shortcuts</button>`;
      if (bld) {
        kbd.innerHTML = `<kbd>1</kbd>–<kbd>9</kbd> tile &nbsp; <kbd>⌫</kbd> undo tile &nbsp; <kbd>enter</kbd> check &nbsp; <kbd>s</kbd> speak${undoHint}${helpBtn}`;
      } else if (picking) {
        kbd.innerHTML = `<kbd>1</kbd>–<kbd>4</kbd> pick &nbsp; <kbd>space</kbd> reveal &nbsp; <kbd>s</kbd> speak${undoHint}${helpBtn}`;
      } else if (settings.fourGrade && !sp) {
        kbd.innerHTML = `<kbd>space</kbd>/<kbd>enter</kbd> reveal · check &nbsp; <kbd>1</kbd> again &nbsp; <kbd>2</kbd> hard &nbsp; <kbd>3</kbd> good &nbsp; <kbd>4</kbd> easy${buryHint} &nbsp; <kbd>s</kbd> speak${undoHint}${helpBtn}`;
      } else {
        kbd.innerHTML = `<kbd>space</kbd>/<kbd>enter</kbd> reveal · check &nbsp; <kbd>1</kbd> again &nbsp; <kbd>2</kbd> got it${buryHint} &nbsp; <kbd>s</kbd> speak${undoHint}${helpBtn}`;
      }
    }
    const c = session.current;
    if (!c) return renderDone();
    if (session.intro) return renderIntro(c, quiet);
    if (!session.revealed) {
      const tk = `${c.id}|${session.mode}|${session.face}|${cardTurn}`;
      if (tk !== timedCardKey) {
        timedCardKey = tk;
        cardShownAt = performance.now();
        hiddenAt = 0;
        session.rtMs = null;
      }
    }
    const p = Srs.record(c.id);
    const levels = CONFIG.levels.length;
    const level = p
      ? `<span class="dots" role="img" aria-label="Level ${p.b + 1} of ${levels}" title="Level ${p.b + 1} of ${levels} — the further off a card's next review, the higher its level">${
          CONFIG.levels.map((_, i) => `<i${i <= p.b ? ' class="on"' : ""}></i>`).join("")}</span>`
      : `<span class="newtag">new</span>`;
    let speedChip = "";
    if (session.revealed && Number.isFinite(session.rtMs) && session.rtMs >= 100 && session.rtMs <= 60000) {
      const sec = (session.rtMs / 1000).toFixed(1);
      if (session.rtMs < 1500) speedChip = `<span class="qspeed fast" title="Fast recall">${sec}s ⚡</span>`;
      else if (session.rtMs >= 4000) speedChip = `<span class="qspeed slow" title="Slow recall — consider Good or Hard">${sec}s · slow</span>`;
      else speedChip = `<span class="qspeed" title="Response time">${sec}s</span>`;
    }
    const fontTag = session.font && FONT_LABEL[session.font]
      ? `<span class="qfont-tag">${FONT_LABEL[session.font]}</span>` : "";
    const drillLeft = session.queue.length + 1;
    const drillBanner = session.practice && !S.sprinting()
      ? `<div class="drill-banner"><span>Drilling ${drillLeft} card${drillLeft === 1 ? "" : "s"} · practice only</span><button type="button" class="minibtn" id="qexit-drill">Exit drill</button></div>`
      : "";
    $("qarea").innerHTML = `${drillBanner}${modeNoteHTML()}<div class="qcard">
      <span class="tag">${esc(c.deck)}${fontTag}</span>
      <span class="box">${speedChip}${level}</span>
      ${faceHTML(c, session.face)}${controlsHTML()}
    </div>`;
    if ($("qexit-drill")) $("qexit-drill").onclick = deal;
    session.revealed ? wireRevealed(c, quiet) : wirePrompt(c, quiet);
    if (savedVal !== null && $("qtype")) {
      $("qtype").value = savedVal;
      if (hadInputFocus) $("qtype").focus({ preventScroll: true });
    }
    if (quiet) return;
    if (!session.revealed)
      announce(building() ? `Build the sentence. ${esc(clozeGloss(c.mean))}`
        : listening() ? "Listen, then type what you hear." : hearing() ? "Listen, then choose the kana you hear."
        : clozing() ? `Choose the missing particle. ${esc(clozeGloss(c.mean))}`
        : session.face === "jp" ? `<span lang="ja">${esc(cardJp(c))}</span>`
        : esc(c.type === "phrase" ? clozeGloss(c.mean) : cardGloss(c)));
    else {
      const v = session.verdict;
      const cp = matching() ? counterpart(c) : "";
      const jpHtml = cp
        ? `<span lang="ja">${esc(cardJp(c))}</span> matches <span lang="ja">${esc(cp)}</span>`
        : `<span lang="ja">${esc(cardJp(c))}</span>`;
      announce((v ? (v.ok ? "Correct. " : "Not quite. ") : "") + `${jpHtml} — ${esc(answerRom(c))}` + (c.mean ? `, ${esc(c.mean)}` : ""));
    }
  }

  /* Learn, then test: a card you've never seen is laid out in full — glyph,
     reading, meaning, memory hook, audio — and comes back as a question a
     few cards later.                                                      */
  function renderIntro(c, quiet = false) {
    const m = mnemOf(c);
    const note = cardNote(c.id);
    const fontTag = session.font && FONT_LABEL[session.font]
      ? `<span class="qfont-tag">${FONT_LABEL[session.font]}</span>` : "";
    $("qarea").innerHTML = `${modeNoteHTML()}<div class="qcard intro">
      <span class="tag">${esc(c.deck)}${fontTag}</span>
      <span class="box"><span class="newtag">new</span></span>
      <p class="qlearn">New card — take it in. You'll be asked it in a moment.</p>
      ${faceHTML(c, "jp")}${m ? `<p class="qmnem">${m}</p>` : ""}${note ? `<p class="qnote">Note: ${esc(note)}</p>` : ""}
      <div class="qbtns">
        <button class="qb" id="bLearned">Got it — test me <kbd>space</kbd></button>
        <button class="qb ghost" id="bKnow">I already know this</button>
      </div>
    </div>`;
    document.querySelectorAll("#qarea .qhide").forEach((e) => e.classList.remove("qhide"));
    $("bLearned").onclick = learned;
    $("bKnow").onclick = knowIt;
    if (quiet) return;
    focusInCard($("bLearned"));
    if (settings.speak) speak(c);
    announce(`New card. <span lang="ja">${esc(cardJp(c))}</span> — ${esc(answerRom(c))}` + (c.mean ? `, ${esc(c.mean)}` : ""));
  }

  function renderDone() {
    const r = session.reviewed;
    /* session summary: what was missed, with the memory hook and personal note re-shown */
    const missed = S.missed();
    const summary = missed.length
      ? `<div class="qsummary"><h3>Missed this session</h3><ul>${missed.map((c) => {
          const m = mnemOf(c), note = cardNote(c.id);
          return `<li><b lang="ja">${esc(cardJp(c))}</b> ${esc(answerRom(c))}${m ? ` — ${m}` : ""}${note ? ` <span class="qsum-note">(${esc(note)})</span>` : ""}</li>`;
        }).join("")}</ul></div>`
      : "";
    /* unseen cards left once today's allowance is spent: offer a few more
       rather than sending the learner to the settings to raise a number    */
    const unseen = S.unseenCount();
    const more = Math.min(5, unseen);
    const capped = typeof S.revCapped === "function" ? S.revCapped() : 0;
    const deckHasCards = S.deckCards().some((c) => !S.isSuspended(c.id));
    const now = Date.now();
    const allDue = settings.deck !== "All decks"
      ? CARDS.filter((c) => !S.isSuspended(c.id) && !S.isBuried(c.id) && isDueRecord(Srs.record(c.id), now)).length
      : 0;
    $("qarea").innerHTML = `<div class="qcard"><div class="qdone">
      <p><b>${capped ? "Today's review cap reached." : "Nothing due."}</b> ${r ? `You reviewed ${r} card${r > 1 ? "s" : ""} — nice.` : ""}</p>
      ${summary}
      <p>${capped
        ? `${capped} more review${capped === 1 ? "" : "s"} waiting past today's cap.`
        : more
        ? `Today's new cards are done, with ${unseen} still unseen in this deck. Come back later for reviews, or keep going.`
        : settings.deck === "Your mix-ups" ? "This deck fills as you slip up in pick-the-kana questions. Nothing is waiting in it yet."
        : "Come back later for reviews, or pick another deck."}</p>
      <div class="qbtns">${capped ? `<button class="qb" id="qrevmore">Review 10 more</button>` : ""}${more ? `<button class="qb${capped ? " ghost" : ""}" id="qmore">Learn ${more} more</button>` : ""}${allDue ? `<button class="qb${capped || more ? " ghost" : ""}" id="qalldue">Review ${allDue} due in All decks</button>` : ""}${deckHasCards ? `<button class="qb ghost" id="qpractice">Practice deck anyway</button>` : ""}<button class="qb ghost" id="qrefill">Check again</button></div>
    </div></div>`;
    announce(capped ? "Today's review cap reached." : "Nothing due.");
    $("qrefill").onclick = deal;
    if (capped && $("qrevmore")) $("qrevmore").onclick = () => { if (typeof S.reviewMore === "function") { S.reviewMore(10); show(); } };
    if (more) $("qmore").onclick = () => { S.learnMore(more); show(); };
    if (allDue) $("qalldue").onclick = () => { setDeck("All decks"); deal(); };
    if (deckHasCards) $("qpractice").onclick = () => { if (typeof S.practiceDeck === "function" && S.practiceDeck()) show(); };
    focusInCard($("qrevmore") || $("qmore") || $("qalldue") || $("qpractice") || $("qrefill"));
  }

  function wireRevealed(c, quiet = false) {
    document.querySelectorAll(".qhide").forEach((e) => e.classList.remove("qhide"));
    $("bAgain").onclick = () => grade(1);
    if ($("bHard")) $("bHard").onclick = () => grade(2);
    $("bGood").onclick = () => grade(3);
    if ($("bEasy")) $("bEasy").onclick = () => grade(4);
    if ($("bBury")) $("bBury").onclick = buryCurrent;
    if ($("bSuspend")) $("bSuspend").onclick = suspendCurrent;
    wireNoteBox(c);
    if (quiet) return;
    /* focus the grade the verdict suggests (or Good on flip) — Enter then continues */
    const v = session.verdict;
    focusInCard(v ? (v.ok ? $("bGood") : $("bAgain")) : $("bGood"));
    if (settings.speak) speak(c);
  }

  function wirePrompt(c, quiet = false) {
    if (building()) {
      wireBuildUI(c);
      if (!quiet) focusInCard($("build-wrap")?.querySelector(".btile:not(:disabled)") || $("bShow"));
      return;
    }
    document.querySelectorAll("[data-match]").forEach((b) =>
      b.addEventListener("click", () => chooseOption(b.dataset.match)));
    const showBtn = $("bShow");
    if (showBtn) showBtn.onclick = () => reveal(null);
    const rep = $("bReplay");
    if (rep) rep.onclick = () => { rep.textContent = "🔊 play again"; speak(c); };
    if (!quiet && (listening() || hearing())) speak(c);
    const input = $("qtype");
    if (input) {
      if (!quiet) input.focus({ preventScroll: true });
      input.addEventListener("keydown", (e) => {
        if ((e.altKey && e.key.toLowerCase() === "s") || e.key === "F2") {
          e.preventDefault();
          speak(c, { slow: e.shiftKey });
        }
      });
      bindImeEnter(input, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!input.value.trim()) return;
        reveal({ ok: checkTyped(input.value, c, { listen: listening() }), got: input.value.trim() });
      });
    } else if (!quiet) {
      focusInCard(showBtn || $("qarea")?.querySelector(".qc"));
    }
  }

  const updateOptsBadge = () => {
    const retVal = Number(settings.retention);
    const sibDef = S.DEFAULTS && typeof S.DEFAULTS.sibBury === "boolean" ? S.DEFAULTS.sibBury : false;
    const n = (settings.dir !== "jp" ? 1 : 0)
      + (settings.newn !== 10 ? 1 : 0)
      + (settings.speak === false ? 1 : 0)
      + (settings.learn === false ? 1 : 0)
      + (settings.fonts ? 1 : 0)
      + (settings.kanji ? 1 : 0)
      + (settings.fourGrade ? 1 : 0)
      + (Number.isFinite(retVal) && retVal > 0 && Math.abs(retVal - 0.9) > 0.001 ? 1 : 0)
      + ((settings.maxRev || 0) > 0 ? 1 : 0)
      + (!!settings.sibBury !== sibDef ? 1 : 0)
      + (Prefs.randVoice() || Prefs.voice() === "m" ? 1 : 0)
      + (Prefs.slow() ? 1 : 0);
    const btn = $("qopts-btn");
    if (btn) btn.innerHTML = n ? `Options <span class="opt-cnt">${n}</span>` : "Options";
  };

  const syncPresetUI = () => {
    const btn = $("qpreset");
    if (!btn) return;
    if (typeof AutoPilot === "undefined") {
      btn.closest(".opt-preset")?.setAttribute("hidden", "");
      return;
    }
    const on = !!AutoPilot.isOptimal();
    btn.textContent = on ? "✓ Research-optimal settings active" : "Apply research-optimal settings";
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  };

  /* ---- keyboard shortcuts modal (?) ---- */
  let kbdLastFocus = null;
  function openKbdModal() {
    const modal = $("kbd-modal");
    if (!modal) return;
    if (modal.open) { closeKbdModal(); return; }
    kbdLastFocus = document.activeElement;
    if (typeof modal.showModal === "function") modal.showModal();
    else modal.setAttribute("open", "");
  }
  function closeKbdModal() {
    const modal = $("kbd-modal");
    if (!modal || !modal.open) return;
    if (typeof modal.close === "function") modal.close();
    else modal.removeAttribute("open");
    if (kbdLastFocus && typeof kbdLastFocus.focus === "function") {
      try { kbdLastFocus.focus({ preventScroll: true }); } catch {}
    }
    kbdLastFocus = null;
  }

  /* ---- wiring ---- */
  function wire() {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (!session.revealed && cardShownAt > 0) hiddenAt = performance.now();
      } else if (hiddenAt > 0) {
        if (!session.revealed && cardShownAt > 0) cardShownAt += performance.now() - hiddenAt;
        hiddenAt = 0;
      }
    });
    const modal = $("kbd-modal");
    if (modal) {
      if ($("kbd-close")) $("kbd-close").onclick = closeKbdModal;
      modal.addEventListener("click", (e) => { if (e.target === modal) closeKbdModal(); });
      modal.addEventListener("close", () => {
        if (kbdLastFocus && typeof kbdLastFocus.focus === "function") {
          try { kbdLastFocus.focus({ preventScroll: true }); } catch {}
        }
        kbdLastFocus = null;
      });
    }
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-kbd-open]")) openKbdModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector(".deckmenu")) return;
      const t = e.target;
      if (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      e.preventDefault();
      openKbdModal();
    });

    const deckSel = $("qdeck");
    const fillDecks = () => {
      const deckGroups = [
        ["Everything", COMPOSITE_DECKS.filter((d) => d !== "Look-alikes" && d !== "Your mix-ups")],
        ["Characters", ["Hiragana", "Katakana", "Hiragana combos", "Katakana combos", "Look-alikes", "Your mix-ups"]],
        ["Phrases & words", DATA.map((d) => d[0])],
        ["Kanji", ["Survival kanji"]],
        ...(Custom.decks.length ? [["My decks", Custom.decks.map((d) => d.name)]] : []),
      ];
      deckSel.innerHTML = deckGroups.map(([label, items]) =>
        `<optgroup label="${esc(label)}">${items.map((d) => `<option>${esc(d)}</option>`).join("")}</optgroup>`).join("");
      deckSel.value = settings.deck;
    };
    const syncSettingsUI = () => {
      fillDecks();
      $("qdir").value = settings.dir;
      $("qmode").value = settings.mode;
      $("qnewn").value = settings.newn;
      $("qspeak").checked = settings.speak;
      $("qlearn").checked = settings.learn !== false;
      $("qfonts").checked = !!settings.fonts;
      $("qkanji").checked = !!settings.kanji;
      $("q4grade").checked = !!settings.fourGrade;
      if ($("qret")) $("qret").value = Number(settings.retention || 0.9).toFixed(2);
      if ($("qmaxrev")) $("qmaxrev").value = settings.maxRev || 0;
      if ($("qsib")) $("qsib").checked = !!settings.sibBury;
      syncPresetUI();
    };
    syncSettingsUI();

    if ($("qpreset")) {
      on("qpreset", "click", () => {
        if (typeof AutoPilot === "undefined") return;
        if (AutoPilot.isOptimal()) {
          toast("Research-optimal settings are already active");
          return;
        }
        AutoPilot.applyOptimal();
        const preset = typeof AutoPilot.optimalPreset === "function"
          ? AutoPilot.optimalPreset()
          : {
              mode: "mixed",
              fourGrade: true,
              fonts: true,
              sibBury: true,
              kanji: true,
              newn: 10,
              maxRev: 50,
              retention: 0.9,
            };
        S.saveSettings({ ...store.getObj(KEYS.settings), ...preset });
        syncSettingsUI();
        syncPrefs();
        if (S.sprinting()) stopSprint(false, false);
        deal();
        toast("Applied research-optimal settings");
      });
    }

    on("qopts-btn", "click", () => {
      const open = $("qopts").hidden;
      $("qopts").hidden = !open;
      $("qopts-btn").setAttribute("aria-expanded", String(open));
    });

    const saveSettings = () => {
      const newn = Math.min(50, Math.max(0, Math.round(+$("qnewn").value || 0)));
      $("qnewn").value = newn;
      const patch = {
        deck: $("qdeck").value, dir: $("qdir").value, mode: $("qmode").value,
        newn, speak: $("qspeak").checked, learn: $("qlearn").checked,
        fonts: $("qfonts").checked, kanji: $("qkanji").checked, fourGrade: $("q4grade").checked,
      };
      if ($("qret")) patch.retention = Number($("qret").value) || 0.9;
      if ($("qmaxrev")) {
        const maxRev = Math.min(200, Math.max(0, Math.round(+$("qmaxrev").value || 0)));
        $("qmaxrev").value = maxRev;
        patch.maxRev = maxRev;
      }
      if ($("qsib")) patch.sibBury = $("qsib").checked;
      S.saveSettings(patch);
      updateOptsBadge();
      syncPresetUI();
    };
    const rebuildKeepingRequeued = () => {
      if (S.sprinting() || session.practice) return;
      const now = Date.now();
      const requeued = session.queue.filter((c) => {
        if (S.isSuspended(c.id) || S.isBuried(c.id)) return false;
        const p = Srs.record(c.id);
        return p && p.d > now && p.b === 0;
      });
      S.buildQueue(session.current);
      requeued.forEach((c, idx) => {
        if (!session.queue.includes(c))
          session.queue.splice(Math.min(CONFIG.requeueGap + idx, session.queue.length), 0, c);
      });
      if (session.current) stats(); else { S.next(); show(); }
    };
    const onChange = {
      qdeck: () => {
        if (S.sprinting()) stopSprint(false, false);
        S.setDeck($("qdeck").value);
        deal();
      },
      qdir: () => { if (!S.sprinting()) S.repick(); resetTurn(); render(); },
      qmode: () => { S.repick(); resetTurn(); render(); },
      qnewn: rebuildKeepingRequeued,
      qspeak: () => {},
      qlearn: () => {}, /* takes effect from the next new card */
      qfonts: () => { S.repickFont(); render({ quiet: true }); },
      qkanji: () => { render({ quiet: true }); },
      q4grade: () => { render({ quiet: true }); },
      qret: () => { render({ quiet: true }); },
      qmaxrev: rebuildKeepingRequeued,
      qsib: () => {},
    };
    Object.entries(onChange).forEach(([id, fn]) => {
      if ($(id)) on(id, "change", () => { saveSettings(); fn(); });
    });

    /* Space/Enter belong to a control the user Tabbed onto; a button that
       only holds focus because it was just clicked doesn't claim them.
       (:focus-visible can't tell: it turns on with the very keystroke being
       handled.)                                                            */
    let tabbed = false;
    document.addEventListener("keydown", (e) => { if (e.key === "Tab") tabbed = true; }, true);
    document.addEventListener("pointerdown", () => { tabbed = false; }, true);
    const keyboardFocused = (t) => tabbed && /^(BUTTON|A|SUMMARY)$/.test(t.tagName);
    document.addEventListener("keydown", (e) => {
      if (!document.body.classList.contains("mode-quiz")) return;
      if (document.querySelector(".deckmenu") || $("kbd-modal")?.open) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      /* typing anywhere — answer box, deck name, the CSV textarea — or
         operating disclosures/options is never a card shortcut              */
      const t = e.target;
      if (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(t.tagName)) return;
      if (t.closest?.(".panel, .qopts") || t.id === "qopts-btn") return;
      const k = e.key.toLowerCase();
      /* Sentence-builder keyboard controls: 1-9 pick tile, Backspace removes last, Enter checks */
      if (!session.revealed && building()) {
        if (/^[1-9]$/.test(k)) {
          const bi = +k - 1;
          if (buildBank[bi] && !buildPicked.includes(bi)) {
            e.preventDefault();
            buildPicked.push(bi);
            refreshBuildUI(session.current);
          }
          return;
        }
        if (e.key === "Backspace" && buildPicked.length) {
          e.preventDefault();
          buildPicked.pop();
          refreshBuildUI(session.current);
          return;
        }
        if ((e.key === "Enter" || e.key === " ") && !keyboardFocused(t)) {
          e.preventDefault();
          if (buildPicked.length) submitBuild(session.current);
          else reveal(null);
          return;
        }
      }
      if (e.key === " " || e.key === "Enter") {
        if (keyboardFocused(t)) return;
        if (!session.revealed && session.current) { e.preventDefault(); session.intro ? learned() : reveal(null); }
        else if (e.key === " " && session.revealed && !session.verdict) { e.preventDefault(); grade(3); }
      } else if (/^[1-4]$/.test(k) && !session.revealed && !session.intro && session.choices[+k - 1]) {
        e.preventDefault();
        chooseOption(session.choices[+k - 1]);
      }
      else if (k === "1" && session.revealed) { e.preventDefault(); grade(1); }
      else if (k === "2" && session.revealed) { e.preventDefault(); grade(settings.fourGrade && !S.sprinting() ? 2 : 3); }
      else if (k === "3" && session.revealed && settings.fourGrade && !S.sprinting()) { e.preventDefault(); grade(3); }
      else if (k === "4" && session.revealed && settings.fourGrade && !S.sprinting()) { e.preventDefault(); grade(4); }
      else if (k === "b" && session.current && !session.intro && !S.sprinting()) { e.preventDefault(); buryCurrent(); }
      else if (k === "s" && session.current) { e.preventDefault(); speak(session.current, { slow: e.shiftKey }); }
      else if (k === "u") { e.preventDefault(); undo(); }
    });

    on("qundo", "click", undo);
    on("qsprint", "click", startSprint);

    /* voice + speed prefs are global (shared with the guide), not quiz settings */
    syncAudioChecks("qvoice", "qrand", "qslow");
    updateOptsBadge();
    on("qvoice", "change", () => { Prefs.setVoice($("qvoice").checked ? "m" : "f"); updateOptsBadge(); syncPresetUI(); });
    on("qrand", "change", () => {
      Prefs.setRandVoice($("qrand").checked);
      $("qvoice").disabled = Prefs.randVoice();
      QuizPanels.showSaved();
      updateOptsBadge();
      syncPresetUI();
    });
    on("qslow", "change", () => { Prefs.setSlow($("qslow").checked); updateOptsBadge(); syncPresetUI(); });

    /* collect the card on screen into a deck of your own */
    on("qadd", "click", () => {
      if (session.current) DeckMenu.open($("qadd"), { ref: session.current.id }, { reserved: RESERVED_DECKS });
    });

    QuizPanels.wire({
      onDecksChange: () => { fillDecks(); if (!S.sprinting()) stats(); },
      onImport: () => {
        if (S.sprinting()) stopSprint(false, false);
        S.restart();
        syncSettingsUI();
        syncPrefs();
        show();
        updateDueBadge();
      },
      onReset: () => {
        if (S.sprinting()) stopSprint(false, false);
        S.wipe();
        show();
        updateDueBadge();
      },
    });
  }

  /* focused drill on an explicit card list (e.g. the lapse list) */
  function drillCards(cards, opts) {
    if (S.sprinting()) stopSprint(false, false);
    S.drill(cards, opts);
  }

  /* ignores names that aren't decks — the hash can ask for anything */
  function setDeck(name) {
    if (!S.isDeck(name)) return;
    if (S.sprinting()) stopSprint(false, false);
    if (S.setDeck(name)) $("qdeck").value = name;
  }
  function setQuizMode(m) {
    if (S.setMode(m)) {
      $("qmode").value = m;
      if (session.current) { S.repick(); resetTurn(); }
    }
  }
  function syncPrefs() {
    syncAudioChecks("qvoice", "qrand", "qslow");
    updateOptsBadge();
    syncPresetUI();
    QuizPanels.showSaved();
  }

  return {
    wire, drillCards, setDeck, setQuizMode, syncPrefs,
    /* entering the Quiz tab */
    start() {
      syncPrefs();
      const prevCard = session.current;
      const prevRevealed = session.revealed;
      const prevMode = session.mode;
      const prevFace = session.face;
      const prevIntro = session.intro;
      if (S.resume()) {
        const sameCard = prevCard && session.current === prevCard
          && session.mode === prevMode && session.face === prevFace && session.intro === prevIntro;
        if (sameCard && (prevRevealed || building())) render({ quiet: true });
        else show();
      }
    },
    /* leaving the Quiz tab abandons a running sprint */
    leave() { if (S.sprinting()) stopSprint(false, false); },
    /* another tab changed the record: refresh the counts, or re-render if current card was skipped */
    refresh(cardChanged = false) {
      if (cardChanged) resetTurn();
      if (!document.body.classList.contains("mode-quiz") || S.sprinting()) return;
      if (cardChanged) show(); else stats();
    },
  };
})();
