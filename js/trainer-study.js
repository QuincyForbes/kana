"use strict";
/* Kana Trainer — Study view: phrases one kana per box, the kanji cards and
   the kana charts, with the section picker, search and play-all.           */

/* ---------------------------- Study view --------------------------------- */
const StudyView = (() => {
  const modLabel = (k) => (k === "ー" ? "(long)" : "(stop)");
  const sections = []; /* {id, label, group} in reading order */
  let sec = "all";
  const seenSec = store.getObj ? store.getObj(KEYS.seenSec) : (store.get(KEYS.seenSec) || {});

  const foldMacrons = (s) => String(s).toLowerCase()
    .replace(/[āâ]/g, "a").replace(/[īî]/g, "i").replace(/[ūû]/g, "u").replace(/[ēê]/g, "e").replace(/[ōô]/g, "o");
  const normQuery = (s) => kataToHira(foldMacrons(s));
  const flatRom = (s) => foldMacrons(s).replace(/ou/g, "o").replace(/([aeiou])\1+/g, "$1");

  const phraseRow = (c) => {
    const ids = c.kana.map((k) => CHAR_ID[k]).filter(Boolean);
    /* pitch: boxes are morae one for one, so the contour maps straight on */
    const acc = PITCH[c.id], pat = acc && acc[0] <= c.kana.length ? pitchPattern(acc[0], c.kana.length) : null;
    const cells = c.kana.map((k, i) => {
      let r = c.rom[i] || "", cls = "";
      if (r.startsWith("*")) { cls = " p"; r = r.slice(1); }
      else if (r === "~") { cls = " m"; r = modLabel(k); }
      if (k.length > 1) cls += " wide"; /* personalized fill-in boxes */
      if (pat) cls += (pat[i].hi ? " hi" : "") + (pat[i].drop ? " drop" : "");
      const cid = CHAR_ID[k] ? ` data-cid="${esc(CHAR_ID[k])}"` : "";
      const inner = `<div class="k" lang="ja">${esc(k)}</div><div class="r">${esc(r)}</div>`;
      /* base-46 boxes link to that character's guide entry */
      return BASE_LINK[k]
        ? `<a class="c${cls}"${cid} href="guide.html#c=${esc(BASE_LINK[k])}" title="${esc(k)} in the guide">${inner}</a>`
        : `<div class="c${cls}"${cid}>${inner}</div>`;
    }).join("");
    const rom = spokenRom(c);
    const key = normQuery(`${c.kana.join("")} ${rom} ${flatRom(rom)} ${c.mean} ${phraseKanjiText(c)}`);
    const khtml = renderPhraseRuby(c.id);
    const kline = khtml ? `<div class="kline" lang="ja">${khtml}</div>` : "";
    const meaning = ids.length
      ? `<button type="button" class="meaning" aria-pressed="false" title="Tap to peek at the reading">${esc(c.mean)}</button>`
      : `<p class="meaning">${esc(c.mean)}</p>`;
    const pt = pat
      ? `<span class="pt">pitch ${acc.join(" / ")} · ${esc(pitchLabel(acc[0], pat.length))}</span>`
      : "";
    return `<div class="row" data-k="${esc(key)}" data-ids="${esc(ids.join(" "))}"${pat ? ` data-pitch="${acc[0]}"` : ""}>
      <div class="rmain"><div class="cells">${cells}</div>${kline}${meaning}${pt}</div>
      <div class="ract">
        <button class="spk" type="button" data-say="${esc(c.kana.join(""))}"${hasClip(c) ? "" : " data-tts"} title="Listen" aria-label="Listen">🔊</button>
        <button class="addbtn" type="button" data-add="${esc(c.id)}" title="Add to a deck" aria-label="Add to a deck">＋</button>
      </div>
    </div>`;
  };

  /* trim matching leading/trailing hiragana outside <ruby> (お湯 → お<ruby>湯<rt>ゆ</rt></ruby>) */
  const kanjiRuby = (c, pat) => {
    const kCh = [...c.kanji], fCh = [...c.furi];
    const lead = [], trail = [];
    const isHira = (ch) => /[\u3041-\u3096]/.test(ch);
    while (kCh.length > 1 && fCh.length > 1 && kCh[0] === fCh[0] && isHira(kCh[0])) {
      lead.push(kCh.shift());
      fCh.shift();
    }
    while (kCh.length > 1 && fCh.length > 1 && kCh[kCh.length - 1] === fCh[fCh.length - 1] && isHira(kCh[kCh.length - 1])) {
      trail.unshift(kCh.pop());
      fCh.pop();
    }
    const leadM = splitMorae(lead.join(""));
    const coreM = splitMorae(fCh.join(""));
    const rtHtml = pat
      ? coreM.map((m, i) => {
          const p = pat[leadM.length + i];
          return p ? `<span class="pk${p.hi ? " hi" : ""}${p.drop ? " drop" : ""}">${esc(m)}</span>` : esc(m);
        }).join("")
      : esc(fCh.join(""));
    return `<span class="kjword" lang="ja">${esc(lead.join(""))}<ruby>${esc(kCh.join(""))}<rt>${rtHtml}</rt></ruby>${esc(trail.join(""))}</span>`;
  };

  const kanjiCard = (c) => {
    const kRom = typeof kanaToRomaji === "function" ? (kanaToRomaji(c.furi) || "") : "";
    const key = normQuery(`${c.kanji} ${c.furi} ${c.rom} ${kRom} ${flatRom(c.rom)} ${c.mean}`);
    const morae = splitMorae(c.furi);
    const ids = morae.map((k) => CHAR_ID[k]).filter(Boolean);
    const acc = PITCH[c.id];
    const pat = acc && acc[0] <= morae.length ? pitchPattern(acc[0], morae.length) : null;
    return `<div class="row" data-k="${esc(key)}" data-ids="${esc(ids.join(" "))}" style="display:block"><div class="kjcard">
      <div class="kjact">
        <button class="spk" type="button" data-say="${esc(speechText(c))}"${hasClip(c) ? "" : " data-tts"} title="Listen" aria-label="Listen">🔊</button>
        <button class="addbtn" type="button" data-add="${esc(c.id)}" title="Add to a deck" aria-label="Add to a deck">＋</button>
      </div>
      ${kanjiRuby(c, pat)}
      <span class="en">${esc(c.mean)}</span><span class="whr">${esc(c.where)}</span>
      ${pat ? `<span class="pt" title="Pitch: ${esc(pitchLabel(acc[0], morae.length))}">pitch ${acc.join(" / ")} · ${esc(pitchLabel(acc[0], morae.length))}</span>` : ""}
    </div></div>`;
  };

  /* script: "both" = hiragana·katakana pairs, "h"/"k" = one script, larger glyphs */
  const chartTable = (rows, heads, script = "both") => {
    const head = heads.map((h) => `<th>${h}</th>`).join("");
    const body = rows.map(([label, cells]) => {
      const tds = cells.map((c) => {
        if (!c) return `<td class="nil"></td>`;
        const glyphs = script === "both" ? `${c[0]} ${c[1]}` : script === "h" ? c[0] : c[1];
        return `<td class="${c[3] ? "odd" : ""}"><div class="pair" lang="ja">${glyphs}</div><div class="rom">${c[0] === "を" ? "(w)o" : c[2]}</div></td>`;
      }).join("");
      return `<tr><th>${label}</th>${tds}</tr>`;
    }).join("");
    return `<div class="chartwrap"><table class="chart${script === "both" ? "" : " solo"}"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  };

  const section = (id, n, jp, en, body, filterable = false) => {
    const playall = filterable && id !== "kanji"
      ? `<button class="playall" data-playall="${id}" title="Play the whole section" aria-label="Play section">▶</button>` : "";
    return `<section id="${id}"${filterable ? " data-filterable" : ""}>
      <div class="shead"><span class="n">${n}</span><h2 lang="ja">${jp}</h2>${playall}<span class="en">${en}</span></div>${body}
    </section>`;
  };

  function render() {
    let out = "", charts = "", nav = "", n = 0;
    const num = () => String(++n).padStart(2, "0");

    DATA.forEach(([title, jp]) => {
      const rows = CARDS.filter((c) => c.deck === title);
      const nn = num(), id = "s" + n;
      sections.push({ id, label: title, group: "Phrases" });
      nav += `<a href="#${id}">${nn} ${esc(title)}</a>`;
      const youForm = title === "Introducing yourself" ? `
        <form class="youform" id="you-form">
          <p>Make these phrases yours — the ○○ boxes fill in with your details:</p>
          <label>name (katakana) <input id="you-name" value="${esc(YOU.name || "")}" placeholder="サム"></label>
          <label>country <input id="you-country" value="${esc(YOU.country || "")}" placeholder="カナダ"></label>
          <label>occupation <input id="you-job" value="${esc(YOU.job || "")}" placeholder="エンジニア"></label>
          <button type="submit" id="you-save">Save</button>
        </form>` : "";
      const numDrill = title === "Numbers and time" ? `
        <div class="youform numdrill">
          <p>Random number practice — type the reading in romaji (use yon / nana / kyuu):</p>
          <span class="numq" id="num-q">247</span>
          <label style="flex:1;min-width:150px"><input id="num-in" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Number reading in romaji" placeholder="nihyaku yonjuu nana"></label>
          <button type="button" id="num-check">Check</button>
          <span id="num-verdict" role="status" aria-live="polite"></span>
        </div>` : "";
      out += section(id, nn, jp, `${esc(title)} · ${rows.length}`, youForm + rows.map(phraseRow).join("") + numDrill, true);
    });

    if (typeof Dialogues !== "undefined") {
      const nn = num();
      sections.push({ id: "dialogues", label: "Mini-dialogues", group: "Reading" });
      nav += `<a href="#dialogues">${nn} Mini-dialogues</a>`;
      out += section("dialogues", nn, "かいわ",
        `Graded mini-dialogues — comprehensible reading & listening · ${DIALOGUES.length}`,
        Dialogues.html(), false);
    }

    {
      const nn = num();
      sections.push({ id: "kanji", label: "Survival kanji", group: "Kanji" });
      nav += `<a href="#kanji">${nn} Survival kanji</a>`;
      const cards = CARDS.filter((c) => c.type === "kanji");
      out += section("kanji", nn, "漢字",
        `Survival kanji — signs you'll actually meet · ${cards.length}`,
        `<div class="kj">${cards.map(kanjiCard).join("")}</div>
         <p class="legend">The red furigana above each kanji is its reading — hide it with the <b>Furigana</b>
         toggle. These thirty cover most doors, tills, platforms and warning signs; turn on <b>Kanji</b> above
         to see natural kanji on phrases too.</p>`, true);
    }

    const V = ["a", "i", "u", "e", "o"], Y = ["ya", "yu", "yo"];
    const sub = (t) => `<h3 class="subhead">${t}</h3>`;
    const extraTable =
      `<div class="chartwrap"><table class="chart solo"><tbody><tr>${EXTRA.map(([k, r], i) =>
        `<td><div class="pair" lang="ja">${k}</div><div class="rom">${r}</div></td>` + ((i + 1) % 8 === 0 ? "</tr><tr>" : "")
      ).join("")}</tr></tbody></table></div>`;
    [
      ["hira", "Kana", "ひらがな", "Hiragana — the full syllabary",
        sub("Base — 46 characters") + chartTable(GOJU, V, "h")
        + sub("Voiced — add ゛or ゜") + chartTable(DAKU, V, "h")
        + sub("Combos — kana + small ゃゅょ") + chartTable(YOON, Y, "h"),
        "Hiragana only — native words and all the grammar. Red romaji breaks the row pattern — say it as written."],
      ["kata", "Kana", "カタカナ", "Katakana — the full syllabary",
        sub("Base — 46 characters") + chartTable(GOJU, V, "k")
        + sub("Voiced — add ゛or ゜") + chartTable(DAKU, V, "k")
        + sub("Combos — kana + small ャュョ") + chartTable(YOON, Y, "k")
        + sub("Foreign sounds — katakana only") + extraTable,
        "Katakana only — loanwords, menus, brand names. The foreign-sound rows exist only in this script."],
      ["c1", "Kana charts — both scripts", "ごじゅうおん", "Base chart — hiragana / katakana", chartTable(GOJU, V),
        "Each cell reads <b>hiragana · katakana · romaji</b>. Red values break the row pattern — say them as written."],
      ["c2", "Kana charts — both scripts", "だくおん", "Voiced — add ゛or ゜", chartTable(DAKU, V),
        "Two ticks turn か into が. A small circle turns は into ぱ. Same shape, new sound."],
      ["c3", "Kana charts — both scripts", "ようおん", "Combos — kana + small ゃゅょ", chartTable(YOON, Y),
        "The small kana rides on the <b>i</b>-row character before it. き + ゃ is one beat, not two."],
      ["c4", "Kana charts — both scripts", "がいらいおん", "Katakana-only — foreign sounds", extraTable,
        "Built for sounds Japanese didn't originally have. Constant in menus, brand names and tech."],
    ].forEach(([id, group, jp, en, table, legend]) => {
      const nn = num();
      sections.push({ id, label: en.split(" — ")[0], group });
      nav += `<a href="#${id}">${nn} ${en.split(" — ")[0]}</a>`;
      charts += section(id, nn, jp, en, `${table}<p class="legend">${legend}</p>`);
    });

    $("out").innerHTML = out;
    $("charts").innerHTML = charts;
    $("idx").innerHTML = nav;
  }

  function wire() {
    const total = document.querySelectorAll("#out .row, #kanji .row").length;
    $("count").textContent = total + " items";

    document.addEventListener("click", (e) => {
      const add = e.target.closest("[data-add]");
      if (add) return DeckMenu.open(add, { ref: add.dataset.add }, { reserved: RESERVED_DECKS });
      const b = e.target.closest(".spk");
      if (b) { Player.stop(); if (typeof Dialogues !== "undefined") Dialogues.stop(); Speech.say(b.dataset.say, !("tts" in b.dataset)); } /* a tapped row takes over from play-all */
    });

    /* ---- section picker ----
       One section at a time with prev/next, "all" restores the full scroll.
       A non-empty search always searches everything — a filter that silently
       ignored other sections would read as "no results". */
    /* fade: hide the romaji under characters you have learned. readable:
       only phrases made entirely of characters you have learned.            */
    const sp = Object.assign(
      { fade: true, readable: false, pitch: false, kanji: false, romaji: true, meaning: true, furi: true },
      store.getObj ? store.getObj(KEYS.study) : (store.get(KEYS.study) || {})
    );
    const rowReadable = (r) => (r.dataset.ids || "").split(" ").filter(Boolean).every((id) => {
      const p = Srs.record(id);
      return !!p && p.b >= 1;
    });
    function apply() {
      const t = normQuery($("q").value.trim());
      const filtering = !!t || sp.readable;
      const focus = !filtering && sec !== "all";
      document.querySelectorAll(".mast, .rules, .howto").forEach((el) => (el.hidden = focus));
      let shown = 0;
      document.querySelectorAll("section[data-filterable]").forEach((s) => {
        let any = 0;
        s.querySelectorAll(".row").forEach((r) => {
          const hit = (!t || r.dataset.k.includes(t)) && (!sp.readable || rowReadable(r));
          r.hidden = !hit;
          if (hit) any++;
        });
        s.hidden = filtering ? !any : (focus && s.id !== sec);
        if (!s.hidden) shown += any;
      });
      if (Player.btn && Player.btn.closest("section")?.hidden) Player.stop();
      let anyDlg = 0;
      const dlgSec = $("dialogues");
      if (dlgSec) {
        const filtersEl = dlgSec.querySelector(".dlg-filters");
        if (filtersEl) filtersEl.hidden = !!t;
        if (sp.readable) {
          dlgSec.hidden = true;
        } else if (t) {
          dlgSec.querySelectorAll(".dlg-card").forEach((card) => {
            const hit = (card.dataset.k || "").includes(t);
            card.hidden = !hit;
            if (hit) anyDlg++;
          });
          dlgSec.hidden = !anyDlg;
        } else {
          if (typeof Dialogues !== "undefined" && typeof Dialogues.applyFilter === "function") Dialogues.applyFilter();
          dlgSec.hidden = focus && sec !== "dialogues";
        }
        if (typeof Dialogues !== "undefined") {
          const hiddenActive = dlgSec.hidden
            || [...dlgSec.querySelectorAll(".dlg-line.speaking, .dlg-play.on")].some((el) => el.closest(".dlg-card")?.hidden);
          if (hiddenActive) Dialogues.stop();
        }
      }
      document.querySelectorAll("#charts section").forEach((s) => {
        s.classList.toggle("dim", !!t);
        s.hidden = (sp.readable && !t) || (focus && s.id !== sec);
      });
      const cur = sections.find((x) => x.id === sec);
      const totalHits = shown + anyDlg;
      $("count").textContent = t
        ? `${shown} of ${total}${anyDlg ? ` · ${anyDlg} scene${anyDlg === 1 ? "" : "s"}` : ""}`
        : sp.readable ? `${shown} readable of ${total}` : focus ? cur.label : `${total} items`;
      $("empty").hidden = !filtering || totalHits > 0;
      $("empty").textContent = t ? "No phrases match — the kana charts below stay put for reference."
        : "Nothing you can read yet — learn some hiragana in the Quiz and phrases made from it appear here.";
      $("qsec").disabled = filtering;
      /* search mode: the input takes the row, other controls step aside */
      document.body.classList.toggle("searching", !!t);
      document.body.classList.toggle("reading", sp.readable);
      $("q-clear").hidden = !t;

      const nav = $("secnav");
      nav.hidden = !focus;
      if (focus) {
        const i = sections.indexOf(cur), prev = sections[i - 1], next = sections[i + 1];
        const deckBtn = DECK_ORDER.includes(cur.label)
          ? `<button class="sn quizsec" data-quizdeck="${esc(cur.label)}">Quiz this section →</button>` : "";
        nav.innerHTML =
          (prev ? `<button class="sn" data-sec="${prev.id}">← ${esc(prev.label)}</button>` : "<span></span>") +
          `<span class="snmid"><span class="sni">${i + 1} / ${sections.length}</span>${deckBtn}</span>` +
          (next ? `<button class="sn" data-sec="${next.id}">${esc(next.label)} →</button>` : "<span></span>");
      }
    }

    /* which boxes show their romaji follows what the Quiz has taught you */
    function refresh() {
      document.querySelectorAll(".c[data-cid]").forEach((el) => {
        const p = Srs.record(el.dataset.cid);
        el.classList.toggle("kn", !!p && p.b >= 1);
      });
      if (typeof Dialogues !== "undefined" && typeof Dialogues.refreshCoverage === "function") {
        Dialogues.refreshCoverage();
      }
      if (sp.readable) apply();
    }
    const syncToggles = () => {
      $("tR").setAttribute("aria-pressed", String(sp.romaji));
      $("tM").setAttribute("aria-pressed", String(sp.meaning));
      if ($("tFuri")) $("tFuri").setAttribute("aria-pressed", String(sp.furi));
      $("tF").setAttribute("aria-pressed", String(sp.fade));
      $("tD").setAttribute("aria-pressed", String(sp.readable));
      $("tP").setAttribute("aria-pressed", String(sp.pitch));
      $("tK").setAttribute("aria-pressed", String(sp.kanji));
      document.body.classList.toggle("no-r", !sp.romaji);
      document.body.classList.toggle("no-m", !sp.meaning);
      document.body.classList.toggle("no-furi", !sp.furi);
      document.body.classList.toggle("pitch", sp.pitch);
      document.body.classList.toggle("fade-r", sp.fade);
      document.body.classList.toggle("kanji-on", sp.kanji);
    };
    ["tR:romaji", "tM:meaning", "tFuri:furi", "tF:fade", "tD:readable", "tP:pitch", "tK:kanji"].forEach((pair) => {
      const [id, key] = pair.split(":");
      if (!$(id)) return;
      on(id, "click", () => {
        sp[key] = !sp[key];
        store.set(KEYS.study, sp);
        syncToggles();
        if (key === "readable") apply();
      });
    });
    api.refresh = refresh;
    api.refreshFade = refresh;
    on("out", "click", (e) => {
      const m = e.target.closest("button.meaning");
      if (!m) return;
      const peeking = m.closest(".row").classList.toggle("peek");
      m.setAttribute("aria-pressed", String(peeking));
    });

    function tickLabels() {
      [...$("qsec").options].forEach((o) => {
        if (o.value !== "all") {
          const s = sections.find((x) => x.id === o.value);
          if (s) o.textContent = (seenSec[o.value] ? "✓ " : "") + s.label;
        }
      });
    }

    function setSec(id) {
      Player.stop();
      if (typeof Dialogues !== "undefined") Dialogues.stop();
      sec = sections.some((s) => s.id === id) ? id : "all";
      store.set(KEYS.studySec, sec);
      if (sec !== "all" && !seenSec[sec]) { seenSec[sec] = 1; store.set(KEYS.seenSec, seenSec); }
      tickLabels();
      $("qsec").value = sec;
      apply();
      window.scrollTo({ top: 0 });
      syncHash(); /* hoisted from the tabs section */
    }
    api.go = setSec;

    let dlgFocusTimer = 0;
    function focusDialogue(id) {
      if ($("q") && $("q").value) $("q").value = "";
      if (sp.readable) {
        sp.readable = false;
        store.set(KEYS.study, sp);
        syncToggles();
      }
      if (typeof Dialogues !== "undefined" && typeof Dialogues.setLevel === "function") {
        Dialogues.setLevel("all");
      }
      setSec("dialogues");
      const rawId = id == null ? "" : String(id);
      const safeId = typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(rawId) : rawId.replace(/["\\]/g, "\\$&");
      const card = (rawId ? document.querySelector(`.dlg-card[data-dlg="${safeId}"]`) : null)
        || document.querySelector("#dialogues .dlg-card:not([hidden])");
      if (!card) return;
      const lines = card.querySelector(".dlg-lines");
      const hideBtn = card.querySelector("[data-dlg-hide]");
      if (lines && lines.hidden) {
        lines.hidden = false;
        if (hideBtn) {
          hideBtn.setAttribute("aria-pressed", "false");
          hideBtn.textContent = "Hide lines";
        }
      }
      document.querySelectorAll(".dlg-card.ap-focus").forEach((el) => el.classList.remove("ap-focus"));
      card.classList.add("ap-focus");
      clearTimeout(dlgFocusTimer);
      dlgFocusTimer = setTimeout(() => card.classList.remove("ap-focus"), 2800);
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      requestAnimationFrame(() => {
        card.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
      });
    }
    api.focusDialogue = focusDialogue;

    /* build the dropdown: All, then optgroups in reading order */
    const groups = [...new Set(sections.map((s) => s.group))];
    $("qsec").innerHTML =
      `<option value="all">All sections</option>` +
      groups.map((g) =>
        `<optgroup label="${g}">` +
        sections.filter((s) => s.group === g)
          .map((s) => `<option value="${s.id}">${esc(s.label)}</option>`).join("") +
        `</optgroup>`).join("");
    on("qsec", "change", () => setSec($("qsec").value));

    /* header index links focus a section instead of anchor-scrolling */
    on("idx", "click", (e) => {
      const a = e.target.closest("a");
      if (!a) return;
      e.preventDefault();
      setSec(a.getAttribute("href").slice(1));
    });

    on("secnav", "click", (e) => {
      const qd = e.target.closest("[data-quizdeck]");
      if (qd) { Quiz.setDeck(qd.dataset.quizdeck); setMode("quiz"); return; }
      const b = e.target.closest("[data-sec]");
      if (b) setSec(b.dataset.sec);
    });

    on("q", "input", apply);
    on("q-clear", "click", () => { $("q").value = ""; apply(); $("q").focus(); });
    on("q", "keydown", (e) => {
      if (e.key === "Escape") { $("q").value = ""; apply(); $("q").blur(); }
    });
    /* press / anywhere in Study to jump into search */
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey
          && document.body.classList.contains("mode-study")
          && !document.querySelector(".deckmenu")
          && !$("kbd-modal")?.open
          && !e.target.isContentEditable && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) {
        e.preventDefault();
        $("q").focus();
      }
    });

    /* number sprint: random number → typed reading */
    let numCur = 247;
    function numNext() {
      /* weighted small: plenty of 2-3 digit numbers, occasional big ones */
      const r = Math.random();
      numCur = r < 0.4 ? 1 + Math.floor(Math.random() * 99)
        : r < 0.75 ? 100 + Math.floor(Math.random() * 900)
        : r < 0.92 ? 1000 + Math.floor(Math.random() * 9000)
        : 10000 + Math.floor(Math.random() * 89999);
      $("num-q").textContent = numCur.toLocaleString();
      $("num-in").value = "";
      $("num-verdict").textContent = "";
    }
    if ($("num-check")) {
      let pending = 0; /* a second Enter while the verdict shows must not skip a number */
      const check = () => {
        if (pending) return;
        const want = numToRomaji(numCur);
        const ok = numNorm($("num-in").value) === numNorm(want);
        $("num-verdict").innerHTML = ok
          ? `<b style="color:var(--green)"><span lang="ja">正解</span></b>`
          : `<b style="color:var(--shu)">Incorrect — ${esc(want)}</b>`;
        pending = setTimeout(() => { pending = 0; numNext(); }, ok ? 600 : 2400);
      };
      on("num-check", "click", check);
      bindImeEnter($("num-in"), (e) => { e.preventDefault(); check(); });
      numNext();
    }

    /* personalization form */
    const youFormEl = $("you-form");
    if (youFormEl) youFormEl.addEventListener("submit", (e) => {
      e.preventDefault();
      store.set(KEYS.you, {
        name: $("you-name").value.trim(),
        country: $("you-country").value.trim(),
        job: $("you-job").value.trim(),
      });
      toast.afterReload("Saved — your phrases are updated");
      location.reload(); /* cards and rows rebuild from the new values */
    });

    /* play a whole section in sequence */
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-playall]");
      if (!b) return;
      if (typeof Dialogues !== "undefined") Dialogues.stop();
      const items = [...document.querySelectorAll(`#${b.dataset.playall} .row:not([hidden]) .spk`)]
        .map((s) => [s.dataset.say, !("tts" in s.dataset)]);
      Player.toggle(items, b);
    });

    syncToggles();
    refresh();
    setSec(store.get(KEYS.studySec) || "all"); /* returning users land where they left off */
  }

  const api = { render, wire, current: () => sec, refresh() {}, refreshFade() {}, focusDialogue() {} };
  return api;
})();
