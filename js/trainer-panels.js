"use strict";
/* Kana Trainer — the Quiz tab's collapsible management panels:
   Backup & reset (export/import/wipe), My decks (CSV editor + list), and
   Offline audio (pre-fetching voice clips through sw.js).                  */
const QuizPanels = (() => {
  const savedVoices = () => store.get(KEYS.offline) || {};

  function showSaved() {
    const el = $("off-status");
    if (!el) return;
    const sv = savedVoices();
    if (Prefs.randVoice()) {
      el.textContent = sv.f && sv.m ? "both voices saved ✓"
        : sv.f ? "female saved — tap Save for both"
        : sv.m ? "male saved — tap Save for both" : "";
    } else {
      el.textContent = sv[Prefs.voice()] ? `${Prefs.voice() === "m" ? "male" : "female"} voice saved ✓` : "";
    }
  }

  function wire({ onReset, onImport, onDecksChange }) {
    /* ---- Backup & reset ---- */
    on("qexport", "click", () => {
      const payload = { v: 5, when: new Date().toISOString(), prog: Srs.all(), custom: Custom.decks,
        confuse: Confuse.all(), days: Srs.days(), you: store.get(KEYS.you) || {},
        notes: cleanNotes(store.get(KEYS.notes)) };
      download("kana-trainer-progress.json", JSON.stringify(payload, null, 1), "application/json");
      toast("Backup saved to your downloads");
    });
    on("qimport", "click", () => $("qfile").click());
    on("qfile", "change", (e) => {
      const f = e.target.files[0];
      e.target.value = ""; /* so choosing the same file again still fires */
      if (!f) return;
      f.text().then((t) => {
        /* validate everything first — nothing is touched until the file
           has parsed, checked out, and the learner has agreed to replace   */
        let j = null;
        try { j = JSON.parse(t); } catch {}
        const prog = j && cleanProg(j.prog);
        if (!prog) { alert("That file isn't a Kana Trainer export — nothing was changed."); return; }
        const decks = Array.isArray(j.custom) ? cleanDecks(j.custom, RESERVED_DECKS) : null;
        const n = Object.keys(prog).length;
        const what = `${n} card record${n === 1 ? "" : "s"}`
          + (decks ? ` and ${decks.length} custom deck${decks.length === 1 ? "" : "s"}` : "");
        if ((Object.keys(Srs.all()).length || Custom.decks.length)
            && !confirm(`Replace what's saved in this browser with the file's ${what}?\n\nExport first if you want a backup of what's here now.`)) return;
        if (decks) Custom.decks = decks; /* first: old custom ids migrate through the file's decks */
        Srs.replace(prog);
        if (j.confuse) Confuse.replace(j.confuse);
        if (j.days) store.set(KEYS.days, cleanDays(j.days));
        store.set(KEYS.notes, j.notes ? cleanNotes(j.notes) : {});
        let youChanged = false;
        if (j.you && typeof j.you === "object" && !Array.isArray(j.you)) {
          const cleanYou = {};
          for (const k of ["name", "country", "job"]) if (typeof j.you[k] === "string" && j.you[k].trim()) cleanYou[k] = j.you[k].trim();
          const prevYou = store.get(KEYS.you) || {};
          youChanged = JSON.stringify(cleanYou) !== JSON.stringify(prevYou);
          store.set(KEYS.you, cleanYou);
        }
        if (decks) { toast.afterReload(`Imported ${what}`); return Custom.commit(); } /* decks changed the card list — reloads */
        if (youChanged) { toast.afterReload(`Imported ${what}`); return location.reload(); }
        toast(`Imported ${what}`);
        onImport();
      });
    });

    on("qreset", "click", () => {
      if (!confirm("Wipe all quiz progress? This can't be undone (export first if unsure).")) return;
      onReset();
      toast("Progress reset");
    });

    /* ---- My decks (CSV) ---- */
    const SAMPLE = "日本, にほん, Japan\n水, みず, water\nはしります, , to run (polite)";
    function renderCustomList() {
      const ul = $("md-list");
      if (!ul) return;
      ul.innerHTML = Custom.decks.length
        ? Custom.decks.map((d, i) => {
            const typed = Custom.cardsOf(d).filter((c) => !c.custom).length;
            const picked = d.refs.length ? ` + ${d.refs.length} collected` : "";
            return `<li><b>${esc(d.name)}</b> · ${d.cards.length} card${d.cards.length === 1 ? "" : "s"}${typed ? ` (${typed} typeable)` : ""}${picked}
              <span class="mdacts">
                <button type="button" class="minibtn" data-editdeck="${i}">edit</button>
                <button type="button" class="minibtn" data-dldeck="${i}">download</button>
                <button type="button" class="minibtn" data-deldeck="${i}">remove</button>
              </span></li>`;
          }).join("")
        : '<li class="pempty">No custom decks yet — paste some lines above, or <button type="button" class="minibtn" id="md-sample">insert a sample</button>.</li>';
    }
    renderCustomList();
    Decks.onChange(() => { renderCustomList(); onDecksChange(); });

    const mdCount = () => {
      const n = Custom.parse($("md-csv").value).length;
      $("md-count").textContent = n ? `${n} card${n > 1 ? "s" : ""} ready` : "";
    };
    on("md-csv", "input", mdCount);
    on("md-import", "click", () => {
      const name = $("md-name").value.trim();
      const cards = Custom.parse($("md-csv").value);
      const existing = Decks.get(name);
      if (!name || (!cards.length && !existing?.refs.length)) {
        alert("Give the deck a name and at least one line: front, reading, meaning");
        return;
      }
      if (RESERVED_DECKS.includes(name)) { alert(`"${name}" is one of the built-in decks — pick another name.`); return; }
      const total = cards.length + (existing?.refs.length || 0);
      toast.afterReload(`Saved "${name}" — ${total} card${total === 1 ? "" : "s"}`);
      Custom.upsert(name, cards);
    });
    on("md-load", "click", () => $("md-fileinput").click());
    on("md-fileinput", "change", (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (f) f.text().then((txt) => {
        $("md-csv").value = txt;
        if (!$("md-name").value) $("md-name").value = f.name.replace(/\.[^.]+$/, "");
        mdCount();
      });
    });
    on("md-list", "click", (e) => {
      const act = (attr) => { const b = e.target.closest(`[data-${attr}]`); return b ? +b.dataset[attr] : null; };
      if (e.target.id === "md-sample") { $("md-csv").value = SAMPLE; $("md-name").value ||= "Sample deck"; mdCount(); return; }
      const del = act("deldeck");
      if (del !== null) {
        const name = Custom.decks[del].name;
        if (confirm(`Remove "${name}" from the trainer? Its cards and their progress go with it.`)) {
          toast.afterReload(`Removed "${name}"`);
          Custom.remove(del);
        }
        return;
      }
      const ed = act("editdeck");
      if (ed !== null) {
        const d = Custom.decks[ed];
        $("md-name").value = d.name;
        $("md-csv").value = Custom.toCSV(d);
        mdCount();
        if (!d.cards.length && d.refs.length)
          $("md-count").textContent = `${d.refs.length} collected card${d.refs.length === 1 ? "" : "s"} — add lines above, or uncheck via ＋ on any card`;
        $("mydecks").open = true;
        $("md-csv").focus();
        return;
      }
      const dl = act("dldeck");
      if (dl !== null) {
        const d = Custom.decks[dl];
        download(d.name + ".csv", Custom.toCSV(d, true), "text/csv");
      }
    });

    /* ---- Offline audio: pull clips through sw.js, which keeps what passes through it ---- */
    const offStatus = (t) => { $("off-status").textContent = t; };
    showSaved();
    /* the audio cache can be dropped under us (sw.js AUDIO_VERSION bump, or the browser
       clearing site data); forget a "saved" voice whose clips are no longer cached */
    const verifySavedVoices = async () => {
      if (!("caches" in window)) return;
      const saved = savedVoices();
      for (const [v, dir] of [["f", "audio/ja/"], ["m", "audio/ja-m/"]]) {
        if (saved[v] && !(await caches.match(dir + encodeURIComponent("あ") + ".mp3"))) delete saved[v];
      }
      if (Object.keys(saved).length !== Object.keys(savedVoices()).length) { store.set(KEYS.offline, saved); showSaved(); }
    };
    verifySavedVoices();
    navigator.serviceWorker?.addEventListener("controllerchange", verifySavedVoices);
    on("qvoice", "change", showSaved);
    on("off-save", "click", async () => {
      if (!("caches" in window) || !navigator.serviceWorker?.controller) {
        offStatus("Offline storage isn't ready in this browser — reload the page once and try again.");
        return;
      }
      const btn = $("off-save");
      const targets = Prefs.randVoice()
        ? [["f", "audio/ja/"], ["m", "audio/ja-m/"]]
        : [[Prefs.voice(), Prefs.voiceDirs()[0]]];
      btn.disabled = true;
      try {
        /* the list gen_audio.py generated the clips from */
        const texts = await (await fetch("tools/texts.json")).json();
        const todo = targets.flatMap(([, dir]) => texts.map((t) => dir + encodeURIComponent(t) + ".mp3"));
        const total = todo.length;
        let done = 0, failed = 0;
        const worker = async () => {
          for (let url; (url = todo.pop()) !== undefined;) {
            try { if (!(await fetch(url)).ok) failed++; } catch { failed++; }
            offStatus(`saving… ${++done} / ${total}`);
          }
        };
        await Promise.all(Array.from({ length: 6 }, worker));
        if (failed) offStatus(`${total - failed} of ${total} clips saved — ${failed} failed; try again on a steadier connection`);
        else {
          const next = { ...savedVoices() };
          targets.forEach(([v]) => { next[v] = Date.now(); });
          store.set(KEYS.offline, next);
          showSaved();
          toast("Audio saved for offline use");
        }
      } catch { offStatus("Couldn't fetch the clip list — are you online?"); }
      btn.disabled = false;
    });
  }

  return { wire, showSaved };
})();
