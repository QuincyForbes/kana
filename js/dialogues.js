"use strict";
/* Mini-dialogues — 4 short everyday conversations built from the trainer's
   recorded phrases, playing Speaker A (Nanami) and Speaker B (Keita) in
   sequence with a 1-question comprehension check each.                     */
const DIALOGUES = [
  {
    id: "dlg-konbini", title: "At the convenience store", jp: "コンビニで",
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
    id: "dlg-ramen", title: "At a ramen shop", jp: "ラーメンやさんで",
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
    id: "dlg-station", title: "At the station", jp: "えきで",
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
    id: "dlg-meet", title: "Meeting someone", jp: "はじめまして",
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
];

const Dialogues = (() => {
  let run = 0, activeBtn = null, sharedAudio = null;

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

  function tryFile(url, myRun) {
    return new Promise((res) => {
      if (myRun !== run) return res("stopped");
      if (!sharedAudio) sharedAudio = new Audio();
      const a = sharedAudio;
      a.onended = a.onpause = a.onerror = null;
      try { a.pause(); } catch {}
      a.src = url;
      a.playbackRate = Prefs.slow() ? 0.75 : 1;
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
      a.play().catch((err) => finish(err?.name === "NotAllowedError" ? "blocked" : "err"));
    });
  }

  async function playLine(voice, text, myRun) {
    const dirs = voice === "m" ? ["audio/ja-m/", "audio/ja/"] : ["audio/ja/", "audio/ja-m/"];
    const file = encodeURIComponent(text) + ".mp3";
    for (const dir of dirs) {
      const st = await tryFile(dir + file, myRun);
      if (st === "blocked") return "blocked";
      if (st === "ok" || st === "stopped" || myRun !== run) return st;
    }
    if (myRun === run && typeof Speech !== "undefined") return await Speech.say(text, false);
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

  function html() {
    return `<div class="dlg-grid">${DIALOGUES.map((d, di) => `
      <article class="dlg-card" data-dlg="${di}">
        <div class="dlg-head">
          <div><h3>${esc(d.title)}</h3><span class="dlg-jp" lang="ja">${esc(d.jp)}</span></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
            <button type="button" class="minibtn dlg-hide" data-dlg-hide="${di}" aria-pressed="false">Hide lines</button>
            <button type="button" class="minibtn dlg-play" data-dlg-play="${di}">▶ Play dialogue</button>
          </div>
        </div>
        <ol class="dlg-lines">${d.lines.map(([v, spk, jp, rom, en], li) => {
          const khtml = typeof renderPhraseRuby === "function" ? renderPhraseRuby("p:" + jp) : null;
          return `
          <li class="dlg-line" data-dlg-line="${di}:${li}">
            <span class="dlg-spk ${v}">${esc(spk)}</span>
            <button type="button" class="dlg-body" data-dlg-say="${di}:${li}">
              <span class="dlg-txt" lang="ja">${esc(jp)}</span>
              ${khtml ? `<span class="kline" lang="ja">${khtml}</span>` : ""}
              <span class="dlg-rom">${esc(rom)}</span>
              <span class="dlg-en">${esc(en)}</span>
            </button>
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
      </article>`).join("")}</div>`;
  }

  function wire() {
    document.addEventListener("click", (e) => {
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

  return { html, wire, stop };
})();
