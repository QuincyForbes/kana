"use strict";
/* Kana Trainer — Quiz view. Draws whatever state QuizSession
   (js/trainer-session.js) is in and wires the controls around it: the card,
   shortcuts, the sprint clock, backup/import and custom decks.             */
const Quiz = (() => {
  const S = QuizSession, session = S.state, settings = S.settings;
  const { counterpart, clozeOf, listening, hearing, matching, clozing, typedApplies } = S;
  const FONT_LABEL = { gothic: "Gothic", mincho: "Mincho", hand: "Handwritten" };
  const ivLabel = (d) => (!d ? "2m" : d >= 60 ? `${Math.round(d / 30)}mo` : `${d}d`);
  const cardNote = (id) => cleanNotes(store.get(KEYS.notes))[id] || "";
  const saveCardNote = (id, text) => {
    const all = cleanNotes(store.get(KEYS.notes));
    const t = String(text || "").trim().slice(0, 160);
    if (t) all[id] = t; else delete all[id];
    store.set(KEYS.notes, all);
  };

  /* memory hook for the 46 base characters, from the guide. Looked up by
     glyph (BASE_LINK), not romaji — を and お share "o", ウォ and を "wo". */
  const mnemOf = (c) => {
    const m = c.type === "char" ? MNEM[BASE_LINK[c.char]] : null;
    return m ? m[K2H[c.char] !== undefined ? 1 : 0] : "";
  };
  const speak = (c) => Speech.say(speechText(c), hasClip(c));
  /* screen readers hear the prompt and the verdict, not every re-render */
  const announce = (text) => { const live = $("qlive"); if (live) live.textContent = text; };

  /* draw the card the session just dealt, warming the clip after it */
  function show() {
    const up = session.queue[0];
    if (up && hasClip(up) && !Prefs.randVoice()) {
      const pre = new Audio();
      pre.preload = "auto";
      pre.src = Prefs.voiceDirs()[0] + encodeURIComponent(speechText(up)) + ".mp3";
    }
    render();
  }
  /* rebuild the queue from what's due and deal from it */
  const deal = () => { S.buildQueue(); S.next(); show(); };
  function reveal(verdict) { S.reveal(verdict); render(); }
  /* out of an introduction: on to the next card, or straight to "known" */
  function learned() { S.learned(); show(); }
  function knowIt() { S.knowIt(); show(); updateDueBadge(); }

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
    $("sprint-box").hidden = true;
    $("qsession").hidden = false;
    if (completed) {
      stats();
      $("qarea").innerHTML = `<div class="qcard"><div class="qdone">
        <p><b>Sprint over — ${r.count} correct in 60 seconds.</b>${r.isBest && r.count > 0 ? " New best for this deck!" : ` Best: ${r.best}.`}</p>
        <div class="qbtns"><button class="qb" id="qsprint-again">Again</button><button class="qb ghost" id="qsprint-done">Back to reviews</button></div>
      </div></div>`;
      announce(`Sprint over — ${r.count} correct.`);
      $("qsprint-again").onclick = startSprint;
      $("qsprint-done").onclick = deal;
    } else if (redeal) deal();
  }
  function startSprint() {
    if (S.sprinting()) return stopSprint(false);
    if (!S.startSprint()) {
      $("qarea").innerHTML = `<div class="qcard"><div class="qdone">
        <p><b>Nothing to sprint through here.</b> This deck only has flip-and-grade cards — pick a deck with kana readings.</p>
        <div class="qbtns"><button class="qb ghost" id="qrefill">Back to reviews</button></div></div></div>`;
      $("qrefill").onclick = deal;
      return;
    }
    left = 60;
    clock = setInterval(() => {
      if (--left <= 0) return stopSprint(true);
      $("sprint-left").textContent = left;
    }, 1000);
    document.body.classList.add("sprinting");
    $("qsprint").textContent = "Stop sprint";
    $("sprint-box").hidden = false;
    $("qsession").hidden = true;
    $("sprint-left").textContent = "60";
    $("sprint-count").textContent = "0";
    render();
  }

  function grade(good) {
    if (!session.current) return;
    S.grade(good);
    if (S.sprinting()) { $("sprint-count").textContent = S.sprintCount(); render(); }
    else show();
    updateDueBadge();
  }

  function undo() {
    if (!S.undo()) return;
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

  /* strip grammar explanations (" — を marks…") before showing a Cloze prompt */
  const clozeGloss = (m) => String(m || "").split(" — ")[0];

  function faceHTML(c, face) {
    /* Cloze: show the phrase with [ ？ ] for the particle and the meaning
       up front; reveal fills in the particle and shows the romaji. */
    if (clozing() && !session.intro) {
      const [idx, part] = clozeOf(c);
      const sent = c.kana.map((k, i) =>
        (i === idx
          ? (session.revealed ? `<span class="qblank filled">${esc(part)}</span>` : `<span class="qblank">？</span>`)
          : esc(k))
      ).join("");
      return kanaBlock(sent, false, false)
        + meanBlock(esc(clozeGloss(c.mean)), false)
        + romBlock(esc(spokenRom(c)), true);
    }
    /* hideQ hides the Japanese side, hideA the answer side. In listen mode
       everything is hidden until reveal — the audio IS the prompt. */
    const listen = listening() || hearing();
    const hideQ = listen || face !== "jp";
    const hideA = listen || face === "jp";
    if (c.type === "char")
      return kanaBlock(esc(c.char), true, hideQ) + romBlock(esc(c.rom), hideA);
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
    return kanaBlock(jpText, false, hideQ)
      + meanBlock(esc(c.mean), hideA)
      + romBlock(esc(spokenRom(c)), true);
  }

  function controlsHTML() {
    if (!session.revealed) {
      const replay = listening() || hearing()
        ? `<div class="qbtns"><button class="qb ghost" id="bReplay">🔊 play again</button></div>` : "";
      if (matching() || hearing() || clozing())
        return `${replay}<div class="qchoices">${session.choices.map((g, i) =>
          `<button type="button" class="qc" lang="ja" data-match="${esc(g)}">${esc(g)}<kbd>${i + 1}</kbd></button>`).join("")}</div>`;
      /* personalized cards have no fixed romaji — flip-grade them */
      return typedApplies() && !session.current.custom
        ? `${replay}<div class="qbtns"><input id="qtype" autocomplete="off" autocapitalize="off" spellcheck="false"
             placeholder="${listening() ? "type what you hear" : "type the romaji, enter to check"}"></div>
           <div class="qbtns"><button class="qb ghost" id="bShow">Give up — show it</button></div>`
        : `${replay}<div class="qbtns"><button class="qb" id="bShow">Show answer</button></div>`;
    }
    const c = session.current;
    const v = session.verdict;
    const cl = clozing() ? clozeOf(c) : null;
    const glyph = cl ? cl[1] : hearing() ? c.char : matching() ? counterpart(c) : "";
    const verdict = v
      ? `<p class="verdict ${v.ok ? "ok" : "no"}">${v.ok ? "Correct" : "Not quite"} — ${glyph ? `<span lang="ja">${esc(glyph)}</span> ` : ""}${matching() || cl ? "" : esc(answerRom(c))}${v.ok ? "" : ` (you answered: ${esc(v.got)})`}</p>`
      : "";
    const hint = cl ? `<p class="qmnem">${esc(cl[2])}</p>` : "";
    const m = mnemOf(c);
    const mnem = m ? `<p class="qmnem">${m}</p>` : "";
    const note = cardNote(c.id);
    const lapses = Srs.record(c.id)?.l || 0;
    const noteBox = `<div class="qnote-wrap">${note ? `<p class="qnote">Note: ${esc(note)}</p>` : ""}
      <button type="button" class="linkbtn qnote-btn" id="qnote-btn" aria-expanded="false">${note ? "✎ Edit note" : lapses >= 3 ? `＋ Add a personal hook (missed ×${lapses})` : "＋ Add note"}</button>
      <div class="qnote-edit" id="qnote-edit" hidden><input id="qnote-in" maxlength="160" placeholder="Your memory hook…" aria-label="Personal memory note" value="${esc(note)}"><button type="button" class="minibtn" id="qnote-save">Save</button></div></div>`;
    const four = settings.fourGrade && !S.sprinting();
    const btns = four
      ? `<div class="qbtns qbtns-4">
          <button class="qb again" id="bAgain">Again <small>${ivLabel(S.previewInterval(c, 1))}</small> <kbd>1</kbd></button>
          <button class="qb ghost" id="bHard">Hard <small>${ivLabel(S.previewInterval(c, 2))}</small> <kbd>2</kbd></button>
          <button class="qb" id="bGood">Good <small>${ivLabel(S.previewInterval(c, 3))}</small> <kbd>3</kbd></button>
          <button class="qb ghost" id="bEasy">Easy <small>${ivLabel(S.previewInterval(c, 4))}</small> <kbd>4</kbd></button></div>`
      : `<div class="qbtns">
          <button class="qb again" id="bAgain">Again <kbd>1</kbd></button>
          <button class="qb" id="bGood">Got it <kbd>2</kbd></button></div>`;
    return `${verdict}${hint}${mnem}${noteBox}${btns}`;
  }

  function render({ quiet = false } = {}) {
    stats();
    const kbd = document.querySelector("#view-quiz .kbd");
    if (kbd) {
      kbd.innerHTML = settings.fourGrade && !S.sprinting()
        ? `<kbd>space</kbd>/<kbd>enter</kbd> reveal · check &nbsp; <kbd>1</kbd> again &nbsp; <kbd>2</kbd> hard &nbsp; <kbd>3</kbd> good &nbsp; <kbd>4</kbd> easy &nbsp; <kbd>s</kbd> speak &nbsp; <kbd>u</kbd> undo`
        : `<kbd>space</kbd>/<kbd>enter</kbd> reveal · check &nbsp; <kbd>1</kbd> again &nbsp; <kbd>2</kbd> got it &nbsp; <kbd>s</kbd> speak &nbsp; <kbd>u</kbd> undo`;
    }
    const c = session.current;
    if (!c) return renderDone();
    if (session.intro) return renderIntro(c);
    const p = Srs.record(c.id);
    const levels = CONFIG.levels.length;
    const level = p
      ? `<span class="dots" role="img" aria-label="Level ${p.b + 1} of ${levels}" title="Level ${p.b + 1} of ${levels} — the further off a card's next review, the higher its level">${
          CONFIG.levels.map((_, i) => `<i${i <= p.b ? ' class="on"' : ""}></i>`).join("")}</span>`
      : `<span class="newtag">new</span>`;
    const fontTag = session.font && FONT_LABEL[session.font]
      ? `<span class="qfont-tag">${FONT_LABEL[session.font]}</span>` : "";
    $("qarea").innerHTML = `<div class="qcard">
      <span class="tag">${esc(c.deck)}${fontTag}</span>
      <span class="box">${level}</span>
      ${faceHTML(c, session.face)}${controlsHTML()}
    </div>`;
    session.revealed ? wireRevealed(c, quiet) : wirePrompt(c);
    if (quiet) return;
    if (!session.revealed)
      announce(listening() ? "Listen, then type what you hear." : hearing() ? "Listen, then choose the kana you hear."
        : clozing() ? `Choose the missing particle. ${clozeGloss(c.mean)}`
        : session.face === "jp" ? cardJp(c) : cardGloss(c));
    else {
      const v = session.verdict;
      announce((v ? (v.ok ? "Correct. " : "Not quite. ") : "") + `${cardJp(c)} — ${answerRom(c)}` + (c.mean ? `, ${c.mean}` : ""));
    }
  }

  /* Learn, then test: a card you've never seen is laid out in full — glyph,
     reading, meaning, memory hook, audio — and comes back as a question a
     few cards later.                                                      */
  function renderIntro(c) {
    const m = mnemOf(c);
    $("qarea").innerHTML = `<div class="qcard intro">
      <span class="tag">${esc(c.deck)}</span>
      <span class="box"><span class="newtag">new</span></span>
      <p class="qlearn">New card — take it in. You'll be asked it in a moment.</p>
      ${faceHTML(c, "jp")}${m ? `<p class="qmnem">${m}</p>` : ""}
      <div class="qbtns">
        <button class="qb" id="bLearned">Got it — test me <kbd>space</kbd></button>
        <button class="qb ghost" id="bKnow">I already know this</button>
      </div>
    </div>`;
    document.querySelectorAll("#qarea .qhide").forEach((e) => e.classList.remove("qhide"));
    $("bLearned").onclick = learned;
    $("bKnow").onclick = knowIt;
    if (settings.speak) speak(c);
    announce(`New card. ${cardJp(c)} — ${answerRom(c)}` + (c.mean ? `, ${c.mean}` : ""));
  }

  function renderDone() {
    const r = session.reviewed;
    /* session summary: what was missed, with the memory hook re-shown */
    const missed = S.missed();
    const summary = missed.length
      ? `<div class="qsummary"><h3>Missed this session</h3><ul>${missed.map((c) => {
          const m = mnemOf(c);
          return `<li><b lang="ja">${esc(cardJp(c))}</b> ${esc(answerRom(c))}${m ? ` — ${m}` : ""}</li>`;
        }).join("")}</ul></div>`
      : "";
    /* unseen cards left once today's allowance is spent: offer a few more
       rather than sending the learner to the settings to raise a number    */
    const unseen = S.unseenCount();
    const more = Math.min(5, unseen);
    $("qarea").innerHTML = `<div class="qcard"><div class="qdone">
      <p><b>Nothing due.</b> ${r ? `You reviewed ${r} card${r > 1 ? "s" : ""} — nice.` : ""}</p>
      ${summary}
      <p>${more
        ? `Today's new cards are done, with ${unseen} still unseen in this deck. Come back later for reviews, or keep going.`
        : settings.deck === "Your mix-ups" ? "This deck fills as you slip up in pick-the-kana questions. Nothing is waiting in it yet."
        : "Come back later for reviews, or pick another deck."}</p>
      <div class="qbtns">${more ? `<button class="qb" id="qmore">Learn ${more} more</button>` : ""}<button class="qb ghost" id="qrefill">Check again</button></div>
    </div></div>`;
    announce("Nothing due.");
    $("qrefill").onclick = deal;
    if (more) $("qmore").onclick = () => { S.learnMore(more); show(); };
  }

  function wireRevealed(c, quiet = false) {
    document.querySelectorAll(".qhide").forEach((e) => e.classList.remove("qhide"));
    $("bAgain").onclick = () => grade(1);
    if ($("bHard")) $("bHard").onclick = () => grade(2);
    $("bGood").onclick = () => grade(3);
    if ($("bEasy")) $("bEasy").onclick = () => grade(4);
    const nb = $("qnote-btn"), ne = $("qnote-edit"), ni = $("qnote-in"), ns = $("qnote-save");
    if (nb && ne && ni && ns) {
      nb.onclick = () => {
        ne.hidden = !ne.hidden;
        nb.setAttribute("aria-expanded", String(!ne.hidden));
        if (!ne.hidden) ni.focus();
      };
      const commitNote = () => {
        saveCardNote(c.id, ni.value);
        render({ quiet: true });
        $("qnote-btn")?.focus();
      };
      ns.onclick = commitNote;
      ni.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); commitNote(); }
        if (e.key === "Escape") { ne.hidden = true; nb.setAttribute("aria-expanded", "false"); nb.focus(); }
      });
    }
    if (quiet) return;
    /* focus the grade the verdict suggests — Enter then continues */
    const v = session.verdict;
    if (v) (v.ok ? $("bGood") : $("bAgain")).focus();
    if (settings.speak) speak(c);
  }

  function wirePrompt(c) {
    document.querySelectorAll("[data-match]").forEach((b) =>
      b.addEventListener("click", () => { S.choose(b.dataset.match); render(); }));
    const show = $("bShow");
    if (show) show.onclick = () => reveal(null);
    const rep = $("bReplay");
    if (rep) rep.onclick = () => speak(c);
    if (listening() || hearing()) speak(c);
    const input = $("qtype");
    if (input) {
      input.focus();
      input.addEventListener("keydown", (e) => {
        /* Enter that confirms an IME conversion is not "submit" */
        if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
        /* reveal moves focus to a grade button; unprevented, this same
           keystroke would go on to press it before the verdict is read  */
        e.preventDefault();
        e.stopPropagation();
        reveal({ ok: checkTyped(input.value, c), got: input.value.trim() || "—" });
      });
    }
  }

  /* ---- wiring ---- */
  function wire() {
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
    fillDecks();
    $("qdir").value = settings.dir;
    $("qmode").value = settings.mode;
    $("qnewn").value = settings.newn;
    $("qspeak").checked = settings.speak;
    $("qlearn").checked = settings.learn !== false;
    $("qfonts").checked = !!settings.fonts;
    $("qkanji").checked = !!settings.kanji;
    $("q4grade").checked = !!settings.fourGrade;

    on("qopts-btn", "click", () => {
      const open = $("qopts").hidden;
      $("qopts").hidden = !open;
      $("qopts-btn").setAttribute("aria-expanded", String(open));
    });

    /* mid-sprint, a settings change deals a fresh sprint card instead of
       dropping back into the review queue                                  */
    const saveSettings = () => S.saveSettings({
      deck: $("qdeck").value, dir: $("qdir").value, mode: $("qmode").value,
      newn: Math.min(50, Math.max(0, +$("qnewn").value || 0)), speak: $("qspeak").checked, learn: $("qlearn").checked,
      fonts: $("qfonts").checked, kanji: $("qkanji").checked, fourGrade: $("q4grade").checked,
    });
    const onChange = {
      qdeck: () => {
        if (!S.sprinting()) { S.setDeck($("qdeck").value); return deal(); }
        if (!S.sprintCards().length) return stopSprint(false);
        S.nextSprintCard();
        render();
      },
      qdir: () => { if (!S.sprinting()) S.repick(); render(); },
      qmode: () => { S.repick(); render(); },
      qnewn: () => {
        if (S.sprinting()) return;
        S.buildQueue(session.current);
        if (session.current) stats(); else { S.next(); show(); }
      },
      qspeak: () => {},
      qlearn: () => {}, /* takes effect from the next new card */
      qfonts: () => { S.repickFont(); render(); },
      qkanji: () => { render(); },
      q4grade: () => { render(); },
    };
    Object.entries(onChange).forEach(([id, fn]) =>
      on(id, "change", () => { saveSettings(); fn(); }));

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
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      /* typing anywhere — answer box, deck name, the CSV textarea — is
         never a shortcut                                                   */
      const t = e.target;
      if (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      if (e.key === " " || e.key === "Enter") {
        if (keyboardFocused(t)) return;
        if (!session.revealed && session.current) { e.preventDefault(); session.intro ? learned() : reveal(null); }
      } else if (/^[1-4]$/.test(e.key) && !session.revealed && !session.intro && session.choices[+e.key - 1]) { S.choose(session.choices[+e.key - 1]); render(); }
      else if (e.key === "1" && session.revealed) grade(1);
      else if (e.key === "2" && session.revealed) grade(settings.fourGrade && !S.sprinting() ? 2 : 3);
      else if (e.key === "3" && session.revealed && settings.fourGrade && !S.sprinting()) grade(3);
      else if (e.key === "4" && session.revealed && settings.fourGrade && !S.sprinting()) grade(4);
      else if (e.key === "s" && session.current) speak(session.current);
      else if (e.key === "u") undo();
    });

    on("qundo", "click", undo);
    on("qsprint", "click", startSprint);

    /* voice + speed prefs are global (shared with the guide), not quiz settings */
    syncAudioChecks("qvoice", "qrand", "qslow");
    on("qvoice", "change", () => Prefs.setVoice($("qvoice").checked ? "m" : "f"));
    on("qrand", "change", () => {
      Prefs.setRandVoice($("qrand").checked);
      $("qvoice").disabled = Prefs.randVoice();
      QuizPanels.showSaved();
    });
    on("qslow", "change", () => Prefs.setSlow($("qslow").checked));

    /* collect the card on screen into a deck of your own */
    on("qadd", "click", () => {
      if (session.current) DeckMenu.open($("qadd"), { ref: session.current.id }, { reserved: RESERVED_DECKS });
    });

    QuizPanels.wire({
      onDecksChange: () => { fillDecks(); if (!S.sprinting()) stats(); },
      onImport: () => {
        if (S.sprinting()) stopSprint(false, false);
        S.restart();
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
    if (S.setMode(m)) $("qmode").value = m;
  }
  function syncPrefs() {
    syncAudioChecks("qvoice", "qrand", "qslow");
    QuizPanels.showSaved();
  }

  return {
    wire, drillCards, setDeck, setQuizMode, syncPrefs,
    /* entering the Quiz tab */
    start() { syncPrefs(); if (S.resume()) show(); },
    /* leaving the Quiz tab abandons a running sprint */
    leave() { if (S.sprinting()) stopSprint(false, false); },
    /* another tab changed the record: refresh the counts, keep the card */
    refresh() { if (document.body.classList.contains("mode-quiz") && !S.sprinting()) stats(); },
  };
})();
