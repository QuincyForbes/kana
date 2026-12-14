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
      ["f", "Staff", "どうぞ", "douzo", "Here you go"],
      ["m", "You", "ありがとうございます", "arigatou gozaimasu", "Thank you"],
      ["f", "Staff", "どういたしまして", "douitashimashite", "You're welcome"],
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
      ["f", "Nanami", "すごい", "sugoi", "Wow, awesome"],
      ["m", "Keita", "よろしくおねがいします", "yoroshiku onegaishimasu", "Looking forward to getting to know you"],
    ],
    q: "Where is Keita from?",
    opts: ["Japan", "Canada", "He didn't say"],
    ans: 1,
  },
];

const Dialogues = (() => {
  let run = 0, activeBtn = null, curAudio = null;

  function stop() {
    run++;
    try { curAudio?.pause(); } catch {}
    curAudio = null;
    if (activeBtn) { activeBtn.classList.remove("on"); activeBtn.textContent = "▶ Play dialogue"; }
    activeBtn = null;
    document.querySelectorAll(".dlg-line.speaking").forEach((el) => el.classList.remove("speaking"));
  }

  function playLine(voice, text) {
    return new Promise((res) => {
      const dir = voice === "m" ? "audio/ja-m/" : "audio/ja/";
      const a = new Audio(dir + encodeURIComponent(text) + ".mp3");
      a.playbackRate = Prefs.slow() ? 0.75 : 1;
      curAudio = a;
      a.onended = a.onpause = a.onerror = () => { if (curAudio === a) curAudio = null; res(); };
      a.play().catch(() => { if (curAudio === a) curAudio = null; res(); });
    });
  }

  async function togglePlay(dlg, btn) {
    const same = activeBtn === btn;
    stop();
    if (same) return;
    Player.stop();
    Speech.stop();
    const myRun = run;
    activeBtn = btn;
    btn.classList.add("on");
    btn.textContent = "■ Stop";
    const card = btn.closest(".dlg-card");
    const rows = card ? [...card.querySelectorAll(".dlg-line")] : [];
    for (let i = 0; i < dlg.lines.length; i++) {
      if (myRun !== run) return;
      rows.forEach((r, idx) => r.classList.toggle("speaking", idx === i));
      await playLine(dlg.lines[i][0], dlg.lines[i][2]);
      if (myRun !== run) return;
      await new Promise((r) => setTimeout(r, 420));
    }
    stop();
  }

  function html() {
    return `<div class="dlg-grid">${DIALOGUES.map((d, di) => `
      <article class="dlg-card" data-dlg="${di}">
        <div class="dlg-head">
          <div><h3>${esc(d.title)}</h3><span class="dlg-jp" lang="ja">${esc(d.jp)}</span></div>
          <button type="button" class="minibtn dlg-play" data-dlg-play="${di}">▶ Play dialogue</button>
        </div>
        <ol class="dlg-lines">${d.lines.map(([v, spk, jp, rom, en], li) => `
          <li class="dlg-line" data-dlg-line="${di}:${li}">
            <span class="dlg-spk ${v}">${esc(spk)}</span>
            <button type="button" class="dlg-body" data-dlg-say="${di}:${li}">
              <span class="dlg-txt" lang="ja">${esc(jp)}</span>
              <span class="dlg-rom">${esc(rom)}</span>
              <span class="dlg-en">${esc(en)}</span>
            </button>
          </li>`).join("")}
        </ol>
        <div class="dlg-q">
          <p><b>Check:</b> ${esc(d.q)}</p>
          <div class="dlg-opts">${d.opts.map((o, oi) =>
            `<button type="button" class="minibtn" data-dlg-ans="${di}:${oi}">${esc(o)}</button>`).join("")}
          </div>
          <p class="dlg-verdict" aria-live="polite"></p>
        </div>
      </article>`).join("")}</div>`;
  }

  function wire() {
    document.addEventListener("click", (e) => {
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
        const row = s.closest(".dlg-line");
        if (row) row.classList.add("speaking");
        playLine(line[0], line[2]).then(() => row?.classList.remove("speaking"));
        return;
      }
      const a = e.target.closest("[data-dlg-ans]");
      if (a) {
        const [di, oi] = a.dataset.dlgAns.split(":").map(Number);
        const d = DIALOGUES[di];
        if (!d) return;
        const v = a.closest(".dlg-q").querySelector(".dlg-verdict");
        const ok = oi === d.ans;
        v.innerHTML = ok ? `<span class="ok">正解 — that's right.</span>` : `<span class="no">Not quite — listen again or check the lines above.</span>`;
      }
    });
  }

  return { html, wire, stop };
})();
