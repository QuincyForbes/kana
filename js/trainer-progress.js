"use strict";
/* Kana Trainer — Progress view: totals, the due forecast, the review
   heatmap, per-deck bars and the learned / keeps-tripping lists.           */

/* --------------------------- Progress view ------------------------------- */
const Progress = (() => {
  const li = (c, extra = "") =>
    `<li><span class="jp2" lang="ja">${esc(cardJp(c))}</span><span class="mn">${esc(cardGloss(c))}${extra}</span></li>`;
  const isSusp = (c) => (typeof QuizSession !== "undefined" && QuizSession.isSuspended
    ? QuizSession.isSuspended(c.id) : (typeof Suspend !== "undefined" && Suspend.has(c.id)));
  const isBuried = (c) => (typeof QuizSession !== "undefined" && QuizSession.isBuried
    ? QuizSession.isBuried(c.id) : (typeof Bury !== "undefined" && Bury.has(c.id)));

  function stats() {
    const days = Srs.days();
    const streak = streakOf(days);
    /* due forecast + 7-day load buckets, anchored to local calendar days (DST-safe) */
    const now = Date.now();
    const today = new Date(now);
    const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
    const dayEnds = Array.from({ length: 7 }, (_, i) => new Date(y, m, d + i, 23, 59, 59, 999).getTime());
    const weekBuckets = Array(7).fill(0);
    let dueNow = 0, laterToday = 0;
    CARDS.forEach((c) => {
      if (isSusp(c)) return;
      const p = Srs.record(c.id);
      if (!p) return;
      if (isBuried(c) && (isDueRecord(p, now) || p.d <= dayEnds[0])) {
        weekBuckets[1]++;
      } else if (isDueRecord(p, now)) { dueNow++; weekBuckets[0]++; }
      else if (p.d <= dayEnds[0]) { laterToday++; weekBuckets[0]++; }
      else {
        const idx = dayEnds.findIndex((end) => p.d <= end);
        if (idx >= 1) weekBuckets[idx]++;
      }
    });
    const dueTom = weekBuckets[1];
    const dueWeek = weekBuckets.slice(2).reduce((a, b) => a + b, 0);
    const maxBucket = Math.max(1, ...weekBuckets);
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const forecastLabels = weekBuckets.map((cnt, i) => {
      const dt = new Date(y, m, d + i, 12, 0, 0, 0);
      return `${i === 0 ? "Today" : i === 1 ? "Tomorrow" : dayNames[dt.getDay()]} ${cnt}`;
    }).join(", ");
    const forecastHTML = weekBuckets.map((cnt, i) => {
      const dt = new Date(y, m, d + i, 12, 0, 0, 0);
      const lbl = i === 0 ? "Today" : i === 1 ? "Tmrw" : dayNames[dt.getDay()];
      const h = cnt ? Math.max(10, Math.round((cnt / maxBucket) * 100)) : 0;
      return `<div class="fcol" title="${lbl}: ${cnt} due"><span class="fcnt">${cnt || ""}</span><div class="ftrack"><i style="height:${h}%"></i></div><span class="flbl">${lbl}</span></div>`;
    }).join("");
    /* heatmap: last 12 weeks, one column per week, anchored at local noon to avoid DST skips */
    const todayNoon = new Date(y, m, d, 12, 0, 0, 0);
    const start = new Date(todayNoon);
    start.setDate(start.getDate() - 83);
    let heat = "", heatReviews = 0, heatDays = 0;
    for (let w = 0; w < 12; w++) {
      heat += '<div class="hw">';
      for (let day = 0; day < 7; day++) {
        const dt = new Date(start);
        dt.setDate(start.getDate() + w * 7 + day);
        if (dt > todayNoon) { heat += "<i></i>"; continue; }
        const n = days[ymd(dt)] || 0;
        if (n) { heatReviews += n; heatDays++; }
        heat += `<i class="l${n ? Math.min(4, Math.ceil(n / 10)) : 0}" title="${ymd(dt)}: ${n} reviews"></i>`;
      }
      heat += "</div>";
    }
    let known = 0, learning = 0, activeTotal = 0;
    CARDS.forEach((c) => {
      if (isSusp(c)) return;
      activeTotal++;
      const p = Srs.record(c.id);
      if (p) Srs.isKnown(p) ? known++ : learning++;
    });
    $("pfirst").hidden = known + learning > 0;
    $("pstats").innerHTML = `
      <div class="ptotals">
        <div class="kn"><b>${known}</b><span>known</span></div>
        <div class="ln"><b>${learning}</b><span>learning</span></div>
        <div class="nw"><b>${activeTotal - known - learning}</b><span>unseen</span></div>
        <div class="st"><b>${streak}</b><span>day streak</span></div>
      </div>
      <p class="pdue"><b class="now">${dueNow}</b> due now${laterToday ? ` · <b>${laterToday}</b> later today` : ""} · <b>${dueTom}</b> tomorrow · <b>${dueWeek}</b> later this week${
        dueNow ? ' <button type="button" class="minibtn" id="pgo">review now →</button>' : ""}</p>
      <h2 class="phead">Next 7 days</h2>
      <div class="forecast" role="img" aria-label="Next 7 days due: ${forecastLabels}">${forecastHTML}</div>
      <h2 class="phead">Last 12 weeks</h2>
      <div class="heat" role="img" aria-label="Reviews per day over the last 12 weeks: ${heatReviews} review${heatReviews === 1 ? "" : "s"} across ${heatDays} active day${heatDays === 1 ? "" : "s"}">${heat}</div>`;
    if (dueNow) $("pgo").onclick = () => {
      if (QuizSession.stats().due === 0) Quiz.setDeck("All decks");
      setMode("quiz");
    };
  }

  function render() {
    stats();
    $("pbars").innerHTML = DECK_ORDER.map((deck) => {
      const cards = deckMembers(deck).filter((c) => !isSusp(c));
      let known = 0, learning = 0, unseen = 0;
      cards.forEach((c) => {
        const p = Srs.record(c.id);
        if (!p) unseen++; else if (Srs.isKnown(p)) known++; else learning++;
      });
      const w = (x) => (100 * x / (cards.length || 1)).toFixed(1) + "%";
      const split = `${known} known · ${learning} learning · ${unseen} unseen`;
      return `<div class="pdeck">
        <h3><button type="button" class="pname" data-quizdeck="${esc(deck)}" title="Quiz this deck">${esc(deck)}<i>quiz →</i></button>
          <span class="pcount">${known || learning ? `${known} known${learning ? ` · ${learning} learning` : ""} / ` : "0 / "}${cards.length}</span></h3>
        <div class="pbar" role="img" aria-label="${split}" title="${split}"><i class="kn" style="width:${w(known)}"></i><i class="ln" style="width:${w(learning)}"></i><i class="nw" style="width:${w(unseen)}"></i></div>
      </div>`;
    }).join("");

    const known = CARDS.filter((c) => !isSusp(c) && Srs.isKnown(Srs.record(c.id)));
    const lapsed = CARDS
      .filter((c) => { if (isSusp(c)) return false; const p = Srs.record(c.id); return p && p.l >= 3 && !Srs.isKnown(p); })
      .sort((a, b) => Srs.record(b.id).l - Srs.record(a.id).l);

    $("pknown").innerHTML = known.length
      ? known.map((c) => li(c)).join("")
      : `<li class="pempty">Nothing yet — a card counts as known once its next review is three weeks or more away.</li>`;
    $("plapse").innerHTML = lapsed.length
      ? lapsed.map((c) => li(c, ` · missed ×${Srs.record(c.id).l}`)).join("")
      : `<li class="pempty">No repeat offenders. Cards land here after three misses.</li>`;

    /* slowest recalls (fluency tracking) */
    const slowEl = $("pslow");
    if (slowEl) {
      const slow = QuizSession.slowKnown ? QuizSession.slowKnown(2500).slice(0, 8) : [];
      slowEl.innerHTML = slow.length
        ? slow.map((c) => li(c, ` · ${(Srs.record(c.id).rt / 1000).toFixed(1)}s`)).join("")
        : `<li class="pempty">No slow recalls yet — recalled cards taking 2.5s+ appear here.</li>`;
      const slowBtn = $("pslowDrill");
      if (slowBtn) {
        slowBtn.hidden = !slow.length;
        slowBtn.onclick = () => {
          if (typeof Quiz !== "undefined" && Quiz.drillCards) Quiz.drillCards(slow);
          else QuizSession.drill(slow);
          setMode("quiz");
        };
      }
    }

    /* suspended cards */
    const suspEl = $("psusp");
    const suspWrap = $("psusp-wrap");
    if (suspEl) {
      const susp = QuizSession.suspended ? QuizSession.suspended() : [];
      if (suspWrap) suspWrap.hidden = !susp.length;
      suspEl.innerHTML = susp.length
        ? susp.map((c) => `<li><span class="jp2" lang="ja">${esc(cardJp(c))}</span><span class="mn">${esc(cardGloss(c))}</span><button type="button" class="minibtn" data-unsusp="${esc(c.id)}" aria-label="Unsuspend ${esc(cardJp(c))}">Unsuspend</button></li>`).join("")
        : `<li class="pempty">No suspended cards.</li>`;
    }

    /* the pairs you actually confuse, from the pick-the-kana questions */
    const pairs = Confuse.pairs().slice(0, 8);
    $("pmix").innerHTML = pairs.length
      ? pairs.map((p) => `<li><span class="jp2" lang="ja">${esc(p.a)} ↔ ${esc(p.b)}</span><span class="mn">mixed up ×${p.n}</span></li>`).join("")
      : `<li class="pempty">None recorded yet. Wrong picks in <b>Match</b>, <b>Listen &amp; pick</b> and <b>Mixed</b> questions land here.</li>`;
    const g = Confuse.glyphs();
    const mixCards = CARDS.filter((c) => c.type === "char" && !isSusp(c) && (g.has(c.char) || g.has(H2K[c.char] || K2H[c.char] || "")));
    const mix = $("pmixDrill");
    mix.hidden = !pairs.length || !mixCards.length;
    mix.onclick = () => {
      if (!mixCards.length) return;
      const mode = mixCards.some((c) => H2K[c.char] || K2H[c.char]) ? "match" : "hear";
      Quiz.drillCards(shuffle([...mixCards]), { mode });
      setMode("quiz");
    };

    /* keep the troublemakers as a deck of their own to come back to */
    const keep = $("plapseSave");
    keep.hidden = !lapsed.length;
    keep.onclick = () => {
      const name = "Tricky cards";
      const d = Decks.get(name) || Decks.create(name, RESERVED_DECKS);
      if (!d) return;
      d.refs = [...new Set([...d.refs, ...lapsed.map((c) => c.id)])];
      Decks.save();
      toast(`${lapsed.length} card${lapsed.length === 1 ? "" : "s"} saved to "${name}"`);
      render();
    };
    const btn = $("plapseDrill");
    btn.hidden = !lapsed.length;
    btn.onclick = () => { Quiz.drillCards(lapsed); setMode("quiz"); };
  }

  function wire() {
    on("pstart", "click", () => setMode("quiz"));
    on("pbars", "click", (e) => {
      const b = e.target.closest("[data-quizdeck]");
      if (b) { Quiz.setDeck(b.dataset.quizdeck); setMode("quiz"); }
    });
    if ($("psusp")) {
      on("psusp", "click", (e) => {
        const b = e.target.closest("[data-unsusp]");
        if (!b) return;
        QuizSession.unsuspend(b.dataset.unsusp);
        render();
        updateDueBadge();
        toast("Card unsuspended");
      });
    }
  }

  return { render, wire };
})();
