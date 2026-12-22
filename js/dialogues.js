"use strict";
/* Mini-dialogues — 10 graded everyday conversations (Levels 1–3) built
   exclusively from the trainer's recorded clips (tools/texts.json), playing
   Speaker A (Nanami) and Speaker B (Keita) in sequence with live
   comprehension coverage, line-level deck mining, and a comprehension check. */
const DIALOGUES = [
  {
    id: "dlg-konbini", level: 1, topic: "Shopping",
    title: "At the convenience store", jp: "コンビニで",
    lines: [
      ["f", "Staff", "いらっしゃいませ", "irasshaimase", "Welcome!"],
      ["f", "Staff", "あたためますか", "atatamemasu ka", "Shall I heat it up?"],
      ["m", "You", "おねがいします", "onegaishimasu", "Yes, please"],
      ["f", "Staff", "ふくろにいれますか", "fukuro ni iremasu ka", "Shall I put it in a bag?"],
      ["m", "You", "ふくろはいりません", "fukuro wa irimasen", "I don't need a bag"],
    ],
    q: "Did the customer want a bag?",
    opts: ["No, they declined one", "Yes, a large bag", "They asked for chopsticks instead"],
    ans: 0,
  },
  {
    id: "dlg-ramen", level: 1, topic: "Dining",
    title: "At a ramen shop", jp: "ラーメンやさんで",
    lines: [
      ["f", "Staff", "いらっしゃいませ", "irasshaimase", "Welcome!"],
      ["m", "You", "ひとりです", "hitori desu", "Table for one"],
      ["f", "Staff", "おまたせしました", "omatase shimashita", "Sorry to keep you waiting"],
      ["m", "You", "いただきます", "itadakimasu", "Thank you for the meal (before eating)"],
      ["m", "You", "このラーメンはおいしいです", "kono raamen wa oishii desu", "This ramen is delicious"],
      ["m", "You", "ごちそうさまでした", "gochisousama deshita", "Thank you for the meal"],
    ],
    q: "What did the diner say about the ramen?",
    opts: ["It's too expensive", "They loved the taste", "They don't eat meat"],
    ans: 1,
  },
  {
    id: "dlg-cafe", level: 1, topic: "Dining",
    title: "Ordering at a café", jp: "カフェで",
    lines: [
      ["f", "Staff", "いらっしゃいませ", "irasshaimase", "Welcome!"],
      ["m", "You", "メニューをおねがいします", "menyuu o onegaishimasu", "Menu, please"],
      ["m", "You", "これをください", "kore o kudasai", "This one, please"],
      ["f", "Staff", "こちらでおめしあがりですか", "kochira de omeshiagari desu ka", "For here?"],
      ["m", "You", "もちかえりです", "mochikaeri desu", "To go (takeout)"],
      ["f", "Staff", "ありがとうございます", "arigatou gozaimasu", "Thank you very much"],
    ],
    q: "Where will the customer have their order?",
    opts: ["Inside the café", "To go (takeout)", "At the station"],
    ans: 1,
  },
  {
    id: "dlg-meet", level: 1, topic: "Social",
    title: "Meeting someone", jp: "はじめまして",
    lines: [
      ["f", "Nanami", "はじめまして", "hajimemashite", "Nice to meet you"],
      ["m", "Keita", "カナダからきました", "kanada kara kimashita", "I'm from Canada"],
      ["m", "Keita", "にほんごをべんきょうしています", "nihongo o benkyou shite imasu", "I'm studying Japanese"],
      ["f", "Nanami", "ほんとうですか", "hontou desu ka", "Really?"],
      ["m", "Keita", "よろしくおねがいします", "yoroshiku onegaishimasu", "Looking forward to getting to know you"],
    ],
    q: "Where is Keita from?",
    opts: ["Japan", "Canada", "He didn't say"],
    ans: 1,
  },
  {
    id: "dlg-station", level: 2, topic: "Travel",
    title: "At the station", jp: "えきで",
    lines: [
      ["m", "You", "すみません", "sumimasen", "Excuse me"],
      ["m", "You", "きっぷをかいたいです", "kippu o kaitai desu", "I'd like to buy a ticket"],
      ["m", "You", "とうきょうまでおねがいします", "toukyou made onegaishimasu", "To Tokyo, please"],
      ["f", "Staff", "どうぞ", "douzo", "Here you go"],
      ["m", "You", "ありがとうございます", "arigatou gozaimasu", "Thank you"],
      ["f", "Staff", "ありがとうございます", "arigatou gozaimasu", "Thank you very much"],
    ],
    q: "What did the traveller ask to do?",
    opts: ["Find a hotel", "Order coffee", "Buy a ticket"],
    ans: 2,
  },
  {
    id: "dlg-directions", level: 2, topic: "Travel",
    title: "Asking directions", jp: "みちをきく",
    lines: [
      ["m", "You", "すみません", "sumimasen", "Excuse me"],
      ["m", "You", "えきはどこですか", "eki wa doko desu ka", "Where is the station?"],
      ["f", "Local", "まっすぐ", "massugu", "Straight ahead"],
      ["m", "You", "ちかいですか", "chikai desu ka", "Is it close?"],
      ["m", "You", "あるいていけますか", "aruite ikemasu ka", "Can I walk there?"],
      ["f", "Local", "はい", "hai", "Yes"],
      ["m", "You", "ありがとうございます", "arigatou gozaimasu", "Thank you"],
    ],
    q: "How should the traveller get to the station?",
    opts: ["Take a taxi", "Walk straight ahead", "Turn left at the bank"],
    ans: 1,
  },
  {
    id: "dlg-hotel", level: 2, topic: "Stay",
    title: "Hotel check-in", jp: "ホテルで",
    lines: [
      ["f", "Staff", "いらっしゃいませ", "irasshaimase", "Welcome!"],
      ["m", "You", "チェックイン", "chekkuin", "Check-in"],
      ["m", "You", "よやくしていません", "yoyaku shite imasen", "I don't have a reservation"],
      ["f", "Staff", "だいじょうぶです", "daijoubu desu", "That's no problem"],
      ["f", "Staff", "なまえをかいてください", "namae o kaite kudasai", "Please write your name"],
      ["m", "You", "インターネットはありますか", "intaanetto wa arimasu ka", "Do you have internet?"],
      ["f", "Staff", "はい", "hai", "Yes"],
      ["m", "You", "ありがとうございます", "arigatou gozaimasu", "Thank you"],
    ],
    q: "Did the guest have a reservation?",
    opts: ["Yes, booked online", "No, they walked in without one", "They were checking out"],
    ans: 1,
  },
  {
    id: "dlg-shop", level: 2, topic: "Shopping",
    title: "Browsing & paying", jp: "かいもの",
    lines: [
      ["f", "Staff", "いらっしゃいませ", "irasshaimase", "Welcome!"],
      ["m", "You", "みているだけです", "mite iru dake desu", "I'm just looking"],
      ["m", "You", "これはいくらですか", "kore wa ikura desu ka", "How much is this?"],
      ["m", "You", "ふたつください", "futatsu kudasai", "Two of these, please"],
      ["f", "Staff", "いじょうでよろしいですか", "ijou de yoroshii desu ka", "Will that be all?"],
      ["m", "You", "はい", "hai", "Yes"],
      ["m", "You", "カードでいいですか", "kaado de ii desu ka", "Is paying by card okay?"],
      ["f", "Staff", "はい", "hai", "Yes"],
    ],
    q: "How many items did the shopper ask to buy?",
    opts: ["One", "Two", "None — they didn't buy anything"],
    ans: 1,
  },
  {
    id: "dlg-plans", level: 3, topic: "Daily life",
    title: "Plans for Friday", jp: "きんようびのよてい",
    lines: [
      ["f", "Nanami", "きのうはあめでした", "kinou wa ame deshita", "It rained yesterday"],
      ["m", "Keita", "あついですね", "atsui desu ne", "It's hot, isn't it?"],
      ["f", "Nanami", "きょうはなんようびですか", "kyou wa nan'youbi desu ka", "What day of the week is today?"],
      ["m", "Keita", "きんようび", "kin'youbi", "Friday"],
      ["f", "Nanami", "とうきょうにいきます", "toukyou ni ikimasu", "I'm going to Tokyo"],
      ["m", "Keita", "わたしもいきます", "watashi mo ikimasu", "I'll go too"],
      ["f", "Nanami", "でんしゃでいきます", "densha de ikimasu", "I'll go by train"],
    ],
    q: "How is Nanami going?",
    opts: ["By bus", "By train", "On foot"],
    ans: 1,
  },
  {
    id: "dlg-help", level: 3, topic: "Emergency",
    title: "Getting help when lost", jp: "こまったとき",
    lines: [
      ["m", "You", "すみません", "sumimasen", "Excuse me"],
      ["m", "You", "みちにまよいました", "michi ni mayoimashita", "I'm lost"],
      ["m", "You", "ここはどこですか", "koko wa doko desu ka", "Where am I?"],
      ["f", "Local", "だいじょうぶです", "daijoubu desu", "It's okay, don't worry"],
      ["m", "You", "にほんごがすこしわかります", "nihongo ga sukoshi wakarimasu", "I understand a little Japanese"],
      ["f", "Local", "まっすぐ", "massugu", "Straight ahead"],
      ["m", "You", "ゆっくりおねがいします", "yukkuri onegaishimasu", "Slowly, please"],
      ["m", "You", "わかりました", "wakarimashita", "I understand"],
    ],
    q: "Why did the traveller stop a local?",
    opts: ["They lost their wallet", "They got lost and asked where they were", "They needed a hospital"],
    ans: 1,
  },
];

const Dialogues = (() => {
  let run = 0, activeBtn = null, sharedAudio = null, activeLevel = "all", primed = false;
  const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

  const moraeOf = (s) => (typeof splitMorae === "function" ? splitMorae(s) : [...String(s)]);
  const normSearch = (s) => {
    const lo = String(s || "").toLowerCase()
      .replace(/[āâ]/g, "a").replace(/[īî]/g, "i").replace(/[ūû]/g, "u").replace(/[ēê]/g, "e").replace(/[ōô]/g, "o");
    return typeof kataToHira === "function" ? kataToHira(lo) : lo;
  };
  const phraseCardIds = () => {
    const ids = new Set();
    if (typeof CARDS !== "undefined") {
      CARDS.forEach((c) => { if (c.type === "phrase") ids.add(c.id); });
    }
    return ids;
  };

  /* Nation's comprehensible-input coverage: percentage of tokens in a scene
     that the learner already knows (either the line's phrase card p:<jp> is
     learned, or the kana morae in the line are learned via CHAR_ID).        */
  function coverage(dlg) {
    const prog = typeof Srs !== "undefined" ? Srs.all() : {};
    const hasCharMap = typeof CHAR_ID !== "undefined";
    let known = 0, total = 0;
    for (const line of dlg.lines) {
      const jp = line[2];
      const morae = moraeOf(jp);
      const cids = hasCharMap ? morae.map((m) => CHAR_ID[m]).filter(Boolean) : [];
      const weight = Math.max(1, cids.length);
      total += weight;
      const pRec = prog["p:" + jp];
      if (pRec && pRec.b >= 1) {
        known += weight;
      } else if (cids.length) {
        for (const id of cids) {
          const r = prog[id];
          if (r && r.b >= 1) known++;
        }
      }
    }
    return total ? Math.round((100 * known) / total) : 100;
  }

  function stop() {
    run++;
    if (sharedAudio) {
      sharedAudio.onended = sharedAudio.onpause = sharedAudio.onerror = null;
      try { sharedAudio.pause(); } catch {}
    }
    if (typeof Speech !== "undefined") Speech.stop();
    if (activeBtn) { activeBtn.classList.remove("on"); activeBtn.textContent = "▶ Play dialogue"; }
    activeBtn = null;
    document.querySelectorAll(".dlg-line.speaking").forEach((el) => el.classList.remove("speaking"));
  }

  function prime() {
    if (primed) return;
    if (!sharedAudio) sharedAudio = new Audio();
    const a = sharedAudio;
    if (a.src && !a.paused) { primed = true; return; }
    a.onended = a.onpause = a.onerror = null;
    a.muted = true;
    a.src = SILENT_WAV;
    const p = a.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        primed = true;
        if (a.src === SILENT_WAV) { try { a.pause(); } catch {} a.muted = false; }
      }).catch(() => { a.muted = false; });
    } else {
      a.muted = false;
    }
  }

  function tryFile(url, stale, rate) {
    return new Promise((res) => {
      if (stale()) return res("stopped");
      if (!sharedAudio) sharedAudio = new Audio();
      const a = sharedAudio;
      a.onended = a.onpause = a.onerror = null;
      try { a.pause(); } catch {}
      a.muted = false;
      a.src = url;
      a.defaultPlaybackRate = rate;
      a.playbackRate = rate;
      a.preservesPitch = true;
      if ("webkitPreservesPitch" in a) a.webkitPreservesPitch = true;
      let settled = false;
      const finish = (status) => {
        if (settled) return;
        settled = true;
        if (sharedAudio === a) a.onended = a.onpause = a.onerror = null;
        res(status);
      };
      a.onended = () => finish("ok");
      a.onpause = () => finish("stopped");
      a.onerror = () => finish("err");
      a.play().then(() => {
        primed = true;
        if (sharedAudio === a && !settled) a.playbackRate = rate;
      }).catch((err) => finish(err?.name === "NotAllowedError" ? "blocked" : "err"));
    });
  }

  /* Play one recorded line. Third arg may be an internal run number or an
     options object `{ rate, isStale }` for callers like Shadow.             */
  async function playLine(voice, text, optsOrRun) {
    const isNum = typeof optsOrRun === "number";
    const myRun = isNum ? optsOrRun : run;
    const extStale = !isNum && typeof optsOrRun?.isStale === "function" ? optsOrRun.isStale : null;
    const stale = () => (extStale ? extStale() : myRun !== run);
    const rate = !isNum && Number.isFinite(optsOrRun?.rate)
      ? optsOrRun.rate
      : (typeof Prefs !== "undefined" && Prefs.slow() ? 0.75 : 1);
    const dirs = voice === "pref" && typeof Prefs !== "undefined"
      ? Prefs.voiceDirs(true)
      : voice === "m" ? ["audio/ja-m/", "audio/ja/"] : ["audio/ja/", "audio/ja-m/"];
    const file = encodeURIComponent(text) + ".mp3";
    for (const dir of dirs) {
      const st = await tryFile(dir + file, stale, rate);
      if (st === "blocked") return "blocked";
      if (st === "ok" || st === "stopped" || stale()) return st;
    }
    if (!stale() && typeof Speech !== "undefined") return await Speech.say(text, false, { slow: rate < 0.9 });
  }

  async function togglePlay(dlg, btn) {
    const same = activeBtn === btn;
    stop();
    if (same) return;
    Player.stop();
    const myRun = run;
    activeBtn = btn;
    btn.classList.add("on");
    btn.textContent = "■ Stop";
    const card = btn.closest(".dlg-card");
    const rows = card ? [...card.querySelectorAll(".dlg-line")] : [];
    for (let i = 0; i < dlg.lines.length; i++) {
      if (myRun !== run) return;
      rows.forEach((r, idx) => r.classList.toggle("speaking", idx === i));
      const st = await playLine(dlg.lines[i][0], dlg.lines[i][2], myRun);
      if (myRun !== run) return;
      if (st === "blocked") break;
      await new Promise((r) => setTimeout(r, 420));
      if (myRun !== run) return;
    }
    if (myRun === run) stop();
  }

  function applyFilter() {
    document.querySelectorAll("#dialogues .dlg-card").forEach((card) => {
      const hide = activeLevel !== "all" && card.dataset.dlgLevel !== activeLevel;
      card.hidden = hide;
    });
    if ((activeBtn && activeBtn.closest(".dlg-card")?.hidden)
        || [...document.querySelectorAll("#dialogues .dlg-line.speaking")].some((el) => el.closest(".dlg-card")?.hidden)) {
      stop();
    }
  }

  function refreshCoverage() {
    document.querySelectorAll("[data-dlg-cov]").forEach((el) => {
      const d = DIALOGUES[+el.dataset.dlgCov];
      if (!d) return;
      const pct = coverage(d);
      el.textContent = `Level ${d.level} · ${pct}% readable`;
      el.classList.toggle("cov-ready", pct >= 85);
      el.classList.toggle("ready", pct >= 85);
    });
  }

  function html() {
    const pIds = phraseCardIds();
    const counts = { 1: 0, 2: 0, 3: 0 };
    DIALOGUES.forEach((d) => { counts[d.level] = (counts[d.level] || 0) + 1; });
    const filters = `<div class="dlg-filters" role="group" aria-label="Filter dialogues by level">
      <button type="button" class="dlg-fbtn" data-dlg-lvl="all" aria-pressed="true">All (${DIALOGUES.length})</button>
      <button type="button" class="dlg-fbtn" data-dlg-lvl="1" aria-pressed="false">Level 1 (${counts[1]})</button>
      <button type="button" class="dlg-fbtn" data-dlg-lvl="2" aria-pressed="false">Level 2 (${counts[2]})</button>
      <button type="button" class="dlg-fbtn" data-dlg-lvl="3" aria-pressed="false">Level 3 (${counts[3]})</button>
    </div>`;
    return `${filters}<div class="dlg-grid">${DIALOGUES.map((d, di) => {
      const pct = coverage(d);
      const searchText = normSearch([
        d.title, d.jp, d.topic, `level ${d.level}`,
        ...d.lines.flatMap(([, , jp, rom, en]) => [jp, rom, en]),
      ].join(" "));
      return `
      <article class="dlg-card" data-dlg="${di}" data-dlg-level="${d.level}" data-k="${esc(searchText)}">
        <div class="dlg-head">
          <div class="dlg-titlewrap">
            <div class="dlg-meta">
              <span class="dlg-cov${pct >= 85 ? " cov-ready ready" : ""}" data-dlg-cov="${di}" title="Estimated readability from your Quiz progress (85%+ = ready to read)">Level ${d.level} · ${pct}% readable</span>
              <span class="dlg-topic">${esc(d.topic)}</span>
            </div>
            <h3>${esc(d.title)}</h3>
            <span class="dlg-jp" lang="ja">${esc(d.jp)}</span>
          </div>
          <div class="dlg-head-acts">
            <button type="button" class="minibtn dlg-hide" data-dlg-hide="${di}" aria-pressed="false">Hide lines</button>
            <button type="button" class="minibtn dlg-play" data-dlg-play="${di}">▶ Play dialogue</button>
          </div>
        </div>
        <ol class="dlg-lines">${d.lines.map(([v, spk, jp, rom, en], li) => {
          const refId = "p:" + jp;
          const khtml = typeof renderPhraseRuby === "function" ? renderPhraseRuby(refId) : null;
          const addBtn = pIds.has(refId)
            ? `<button type="button" class="dlg-add" data-add-ref="${esc(refId)}" title="Add line to a deck" aria-label="Add line to a deck">＋</button>`
            : "";
          return `
          <li class="dlg-line" data-dlg-line="${di}:${li}">
            <span class="dlg-spk ${v}">${esc(spk)}</span>
            <button type="button" class="dlg-body" data-dlg-say="${di}:${li}">
              <span class="dlg-txt" lang="ja">${esc(jp)}</span>
              ${khtml ? `<span class="kline" lang="ja">${khtml}</span>` : ""}
              <span class="dlg-rom">${esc(rom)}</span>
              <span class="dlg-en">${esc(en)}</span>
            </button>
            ${addBtn}
          </li>`;
        }).join("")}
        </ol>
        <div class="dlg-q">
          <p><b>Check:</b> ${esc(d.q)}</p>
          <div class="dlg-opts">${d.opts.map((o, oi) =>
            `<button type="button" class="minibtn" data-dlg-ans="${di}:${oi}" aria-pressed="false">${esc(o)}</button>`).join("")}
          </div>
          <p class="dlg-verdict" aria-live="polite"></p>
        </div>
      </article>`;
    }).join("")}</div>`;
  }

  function wire() {
    document.addEventListener("click", (e) => {
      const lvl = e.target.closest("[data-dlg-lvl]");
      if (lvl) {
        activeLevel = lvl.dataset.dlgLvl;
        document.querySelectorAll("[data-dlg-lvl]").forEach((b) =>
          b.setAttribute("aria-pressed", String(b === lvl)));
        applyFilter();
        return;
      }
      const addRef = e.target.closest("[data-add-ref]");
      if (addRef && typeof DeckMenu !== "undefined") {
        DeckMenu.open(addRef, { ref: addRef.dataset.addRef }, { reserved: RESERVED_DECKS });
        return;
      }
      const h = e.target.closest("[data-dlg-hide]");
      if (h) {
        const lines = h.closest(".dlg-card")?.querySelector(".dlg-lines");
        if (!lines) return;
        const hide = !lines.hidden;
        lines.hidden = hide;
        h.setAttribute("aria-pressed", String(hide));
        h.textContent = hide ? "Show lines" : "Hide lines";
        return;
      }
      const p = e.target.closest("[data-dlg-play]");
      if (p) return togglePlay(DIALOGUES[+p.dataset.dlgPlay], p);
      const s = e.target.closest("[data-dlg-say]");
      if (s) {
        const [di, li] = s.dataset.dlgSay.split(":").map(Number);
        const line = DIALOGUES[di]?.lines[li];
        if (!line) return;
        stop();
        Player.stop();
        Speech.stop();
        const myRun = run;
        const row = s.closest(".dlg-line");
        if (row) row.classList.add("speaking");
        playLine(line[0], line[2], myRun).then(() => {
          if (myRun === run) row?.classList.remove("speaking");
        });
        return;
      }
      const a = e.target.closest("[data-dlg-ans]");
      if (a) {
        const [di, oi] = a.dataset.dlgAns.split(":").map(Number);
        const d = DIALOGUES[di];
        if (!d) return;
        const q = a.closest(".dlg-q");
        q.querySelectorAll("[data-dlg-ans]").forEach((b) => {
          b.classList.remove("ok", "no");
          b.setAttribute("aria-pressed", "false");
          b.style.borderColor = "";
          b.style.color = "";
        });
        const ok = oi === d.ans;
        a.classList.add(ok ? "ok" : "no");
        a.setAttribute("aria-pressed", "true");
        a.style.borderColor = ok ? "var(--rule)" : "var(--shu)";
        a.style.color = ok ? "var(--rule)" : "var(--shu)";
        const v = q.querySelector(".dlg-verdict");
        v.innerHTML = ok
          ? `<span class="ok"><span lang="ja">正解</span> — that's right.</span>`
          : `<span class="no">Not quite — listen again or check the lines above.</span>`;
      }
    });
  }

  return { html, wire, stop, prime, playLine, coverage, refreshCoverage, applyFilter };
})();
