"use strict";
/* Kana Trainer — the Quiz tab's collapsible management panels:
   Backup & reset (export/import/wipe), My decks (CSV editor + list), and
   Offline audio (pre-fetching voice clips through sw.js).                  */
const QuizPanels = (() => {
  const savedVoices = () => (store.getObj ? store.getObj(KEYS.offline) : (store.get(KEYS.offline) || {}));
  let onImportCb = null;
  let renderCustomListFn = null;

  function showBackupDate() {
    const el = $("qbackup-status");
    if (!el) return;
    const ts = store.get(KEYS.backup);
    el.textContent = Number.isFinite(ts) && ts > 0
      ? `Last backup: ${new Date(ts).toLocaleDateString()}`
      : "";
  }

  function formatLogDate(ts) {
    const d = new Date(ts);
    if (!Number.isFinite(d.getTime())) return "";
    try {
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return ts.slice(0, 10);
    }
  }

  function renderSyncPanel() {
    if (typeof SyncKit === "undefined") return;
    const hashEl = $("qsync-hash");
    if (hashEl) hashEl.textContent = SyncKit.fingerprint();
    const list = $("qlog-list");
    if (!list) return;
    const rows = SyncKit.entries().slice(0, 12);
    list.innerHTML = rows.length
      ? rows.map((e) => {
          const when = formatLogDate(e.ts);
          const stats = `${e.cards} card${e.cards === 1 ? "" : "s"} (${e.known} known)`
            + (e.streak ? ` · ${e.streak}d streak` : "");
          return `<li><code class="log-hash">${esc(e.h)}</code><span class="log-why">${esc(e.why)}</span><span class="log-meta">${esc(when)} · ${esc(stats)}</span></li>`;
        }).join("")
      : '<li class="pempty">No checkpoints yet — save a milestone above, or export/sync to record one.</li>';
  }

  function copyText(text, promptTitle) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => {
        window.prompt(promptTitle, text);
        return false;
      });
    }
    window.prompt(promptTitle, text);
    return Promise.resolve(false);
  }

  function buildBackupPayload() {
    return {
      v: 7,
      when: new Date().toISOString(),
      prog: Srs.all(),
      custom: Custom.decks,
      confuse: Confuse.all(),
      days: Srs.days(),
      you: store.getObj(KEYS.you),
      notes: cleanNotes(store.get(KEYS.notes)),
      suspend: cleanSuspend(store.get(KEYS.suspend)),
      sprint: store.getObj(KEYS.sprint),
      settings: store.getObj(KEYS.settings),
      study: store.getObj(KEYS.study),
      seenSec: store.getObj(KEYS.seenSec),
      log: typeof SyncKit !== "undefined" ? SyncKit.entries() : [],
      prefs: {
        voice: Prefs.voice(),
        slow: Prefs.slow(),
        rand: Prefs.randVoice(),
        theme: window.KanaTheme ? window.KanaTheme.get() : (store.getRaw(KEYS.theme) || null),
      },
    };
  }

  function showSaved() {
    const size = $("off-size");
    if (size) size.textContent = Prefs.randVoice() ? "about 12 MB for both voices" : "about 6 MB";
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

  const cleanSprint = (raw) => {
    const out = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
        if (Number.isFinite(v) && v >= 0) out[k] = Math.round(v);
      }
    }
    return out;
  };

  const parseBackupFile = (t) => {
    let j = null;
    try { j = JSON.parse(t); } catch {}
    const validVersion = j && typeof j === "object" && !Array.isArray(j)
      && Number.isInteger(j.v) && j.v >= 1 && j.v <= 7;
    const rawProgKeys = validVersion && j.prog && typeof j.prog === "object" && !Array.isArray(j.prog)
      ? Object.keys(j.prog).length : 0;
    const prog = validVersion ? cleanProg(j.prog) : null;
    if (!prog || (rawProgKeys > 0 && Object.keys(prog).length === 0)) return null;
    const decks = Array.isArray(j.custom) ? cleanDecks(j.custom, RESERVED_DECKS) : null;
    const n = Object.keys(prog).length;
    const what = `${n} card record${n === 1 ? "" : "s"}`
      + (decks ? ` and ${decks.length} custom deck${decks.length === 1 ? "" : "s"}` : "");
    return { j, prog, decks, what };
  };

  const mergeDecks = (base, incoming) => {
    const out = (base || []).map((d) => ({
      name: d.name,
      cards: (d.cards || []).map((c) => ({ f: c.f, r: c.r || "", m: c.m || "" })),
      refs: [...(d.refs || [])],
    }));
    const byName = new Map(out.map((d) => [d.name, d]));
    const idMap = Object.create(null);
    const pendingRefs = [];
    for (const inc of incoming || []) {
      const incIds = customIds(inc);
      let target = byName.get(inc.name);
      const cardPos = [];
      if (!target) {
        target = {
          name: inc.name,
          cards: (inc.cards || []).map((c) => ({ f: c.f, r: c.r || "", m: c.m || "" })),
          refs: [],
        };
        out.push(target);
        byName.set(target.name, target);
        (inc.cards || []).forEach((_, i) => cardPos.push(i));
      } else {
        const existingIdx = new Map();
        target.cards.forEach((c, idx) => {
          const k = `${c.f}\0${c.m}`;
          if (!existingIdx.has(k)) existingIdx.set(k, idx);
        });
        for (const c of inc.cards || []) {
          const key = `${c.f}\0${c.m}`;
          if (existingIdx.has(key)) {
            const idx = existingIdx.get(key);
            if (!target.cards[idx].r && c.r) target.cards[idx].r = c.r;
            cardPos.push(idx);
          } else {
            const idx = target.cards.length;
            target.cards.push({ f: c.f, r: c.r || "", m: c.m || "" });
            existingIdx.set(key, idx);
            cardPos.push(idx);
          }
        }
      }
      const finalIds = customIds(target);
      incIds.forEach((oldId, i) => {
        const finalId = finalIds[cardPos[i]];
        if (!finalId) return;
        if (oldId !== finalId) idMap[oldId] = finalId;
        idMap[`u:${inc.name}:${i}`] = finalId;
      });
      if (Array.isArray(inc.refs) && inc.refs.length) pendingRefs.push([target, inc.refs]);
    }
    const mapId = (id) => (Object.hasOwn(idMap, id) ? idMap[id] : id);
    for (const [target, refs] of pendingRefs) {
      target.refs = [...new Set([...target.refs, ...refs.map(mapId)])];
    }
    return { decks: out, idMap };
  };
  const remapId = (id, idMap) => (Object.hasOwn(idMap, id) ? idMap[id] : id);
  const remapProg = (prog, idMap) => {
    const out = Object.create(null);
    for (const [id, rec] of Object.entries(prog || {})) {
      const to = remapId(id, idMap);
      if (!Object.hasOwn(out, to)) out[to] = rec;
      else out[to] = mergeProg({ [to]: out[to] }, { [to]: rec })[to];
    }
    return out;
  };
  const remapNotes = (notes, idMap) => {
    const cleaned = cleanNotes(notes);
    const out = Object.create(null);
    for (const [id, txt] of Object.entries(cleaned)) out[remapId(id, idMap)] = txt;
    return out;
  };

  function applyImportedBackup(j, { merge = false, why = "" } = {}) {
    if (!j || typeof j !== "object" || Array.isArray(j)) return false;
    const rawProgKeys = j.prog && typeof j.prog === "object" && !Array.isArray(j.prog)
      ? Object.keys(j.prog).length : 0;
    const prog = cleanProg(j.prog);
    if (!prog || (rawProgKeys > 0 && Object.keys(prog).length === 0)) return false;
    const decks = Array.isArray(j.custom) ? cleanDecks(j.custom, RESERVED_DECKS) : null;
    const n = Object.keys(prog).length;
    const what = `${n} card record${n === 1 ? "" : "s"}`
      + (decks ? ` and ${decks.length} custom deck${decks.length === 1 ? "" : "s"}` : "");

    if (merge) {
      let idMap = Object.create(null);
      if (decks) {
        const mergedDecks = mergeDecks(Custom.decks, decks);
        idMap = mergedDecks.idMap;
        Custom.decks = mergedDecks.decks;
        store.set(KEYS.custom, mergedDecks.decks);
      }
      Srs.merge(remapProg(prog, idMap));
      store.set(KEYS.days, mergeDays(Srs.days(), j.days));
      store.set(KEYS.notes, mergeNotes(store.get(KEYS.notes), remapNotes(j.notes, idMap)));
      if (typeof Suspend !== "undefined") {
        const incSusp = Array.isArray(j.suspend) ? j.suspend.map((id) => remapId(id, idMap)) : [];
        const mergedSusp = cleanSuspend([...Suspend.all(), ...incSusp]);
        Suspend.replace(mergedSusp);
      }
      if (j.confuse) {
        const out = cleanConfuse(Confuse.all());
        const inc = cleanConfuse(j.confuse);
        for (const [r, ws] of Object.entries(inc)) {
          for (const [w, cnt] of Object.entries(ws)) {
            (out[r] ||= Object.create(null))[w] = Math.min(999, Math.max(out[r][w] || 0, cnt));
          }
        }
        Confuse.replace(out);
      }
      if (j.sprint) {
        const curSp = cleanSprint(store.getObj(KEYS.sprint));
        const incSp = cleanSprint(j.sprint);
        for (const [k, v] of Object.entries(incSp)) curSp[k] = Math.max(curSp[k] || 0, v);
        store.set(KEYS.sprint, curSp);
      }
      if (j.you && typeof j.you === "object" && !Array.isArray(j.you)) {
        const curYou = store.getObj(KEYS.you);
        const nextYou = { ...curYou };
        let youChanged = false;
        for (const k of ["name", "country", "job"]) {
          if (!nextYou[k] && typeof j.you[k] === "string" && j.you[k].trim()) {
            nextYou[k] = j.you[k].trim();
            youChanged = true;
          }
        }
        if (youChanged) store.set(KEYS.you, nextYou);
      }
      if (typeof SyncKit !== "undefined") {
        if (Array.isArray(j.log)) {
          store.set(KEYS.log, SyncKit.mergeLog(SyncKit.entries(), j.log));
        }
        SyncKit.log(why || "Merged backup");
      }
    } else {
      const prevDecksJson = JSON.stringify(Custom.decks);
      const decksChanged = decks !== null && JSON.stringify(decks) !== prevDecksJson;
      if (decks) {
        Custom.decks = decks; /* first: old custom ids migrate through the file's decks */
        if (decksChanged) store.set(KEYS.custom, decks);
      }
      Srs.replace(prog);
      if (j.confuse) Confuse.replace(j.confuse); else Confuse.reset();
      if (typeof Bury !== "undefined") Bury.reset();
      if (typeof Suspend !== "undefined") {
        if (Array.isArray(j.suspend)) Suspend.replace(j.suspend); else Suspend.reset();
      }
      store.set(KEYS.days, j.days ? cleanDays(j.days) : {});
      store.set(KEYS.notes, j.notes ? cleanNotes(j.notes) : {});
      store.set(KEYS.sprint, cleanSprint(j.sprint));
      store.set(KEYS.newDay, null);
      store.set(KEYS.revDay, null);
      const cleanYou = {};
      if (j.you && typeof j.you === "object" && !Array.isArray(j.you)) {
        for (const k of ["name", "country", "job"])
          if (typeof j.you[k] === "string" && j.you[k].trim()) cleanYou[k] = j.you[k].trim();
      }
      store.set(KEYS.you, cleanYou);
      if (j.settings && typeof j.settings === "object" && !Array.isArray(j.settings)) {
        const patch = {};
        if (typeof j.settings.deck === "string" && (QuizSession.isDeck(j.settings.deck) || (decks && decks.some((x) => x.name === j.settings.deck)))) patch.deck = j.settings.deck;
        if (["jp", "en", "mix"].includes(j.settings.dir)) patch.dir = j.settings.dir;
        if (["flip", "type", "listen", "match", "hear", "cloze", "mixed", "build"].includes(j.settings.mode)) patch.mode = j.settings.mode;
        if (Number.isFinite(j.settings.newn)) patch.newn = Math.min(50, Math.max(0, Math.round(j.settings.newn)));
        if (Number.isFinite(j.settings.retention)) patch.retention = +Math.min(0.95, Math.max(0.80, j.settings.retention)).toFixed(2);
        if (Number.isFinite(j.settings.maxRev)) patch.maxRev = Math.min(200, Math.max(0, Math.round(j.settings.maxRev)));
        for (const b of ["speak", "learn", "fonts", "kanji", "fourGrade", "sibBury"])
          if (typeof j.settings[b] === "boolean") patch[b] = j.settings[b];
        QuizSession.saveSettings(patch);
      }
      if (j.study && typeof j.study === "object" && !Array.isArray(j.study)) {
        const st = {};
        for (const b of ["fade", "readable", "pitch", "kanji", "romaji", "meaning", "furi"])
          if (typeof j.study[b] === "boolean") st[b] = j.study[b];
        store.set(KEYS.study, { ...store.getObj(KEYS.study), ...st });
      }
      if (j.seenSec && typeof j.seenSec === "object" && !Array.isArray(j.seenSec)) {
        const seen = {};
        for (const [k, v] of Object.entries(j.seenSec)) {
          if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
          if (v) seen[k] = 1;
        }
        store.set(KEYS.seenSec, seen);
      }
      if (j.prefs && typeof j.prefs === "object" && !Array.isArray(j.prefs)) {
        if (j.prefs.voice === "m" || j.prefs.voice === "f") Prefs.setVoice(j.prefs.voice);
        if (typeof j.prefs.slow === "boolean") Prefs.setSlow(j.prefs.slow);
        if (typeof j.prefs.rand === "boolean") Prefs.setRandVoice(j.prefs.rand);
        if ((j.prefs.theme === "light" || j.prefs.theme === "dark") && window.KanaTheme) window.KanaTheme.set(j.prefs.theme);
      }
      if (typeof SyncKit !== "undefined") {
        if (Array.isArray(j.log)) store.set(KEYS.log, SyncKit.cleanLog(j.log));
        SyncKit.log(why || "Replaced from backup");
      }
    }

    const verb = merge ? "Merged" : "Imported";
    if (store.ok) {
      toast.afterReload(`${verb} ${what}`);
      location.reload();
      return true;
    }
    if (typeof Custom.syncRuntime === "function") Custom.syncRuntime();
    if (typeof renderCustomListFn === "function") renderCustomListFn();
    renderSyncPanel();
    toast(`${verb} ${what}`);
    if (typeof onImportCb === "function") onImportCb();
    return true;
  }

  async function handleSyncHash(rawCode) {
    if (typeof SyncKit === "undefined" || !rawCode) return;
    const res = await SyncKit.decodeSync(rawCode);
    if (!res.ok) {
      alert(`Couldn't import sync link: ${res.error}`);
      return;
    }
    const { summary: s, hash, payload } = res;
    const details = `${s.cards} card${s.cards === 1 ? "" : "s"}, ${s.days} active day${s.days === 1 ? "" : "s"}, ${s.notes} note${s.notes === 1 ? "" : "s"}`
      + (s.decks ? `, ${s.decks} custom deck${s.decks === 1 ? "" : "s"}` : "");
    if (!confirm(`Merge incoming device sync [${hash}]?\n\nContains: ${details}.\n\nNewer reviews win per card; daily counts, notes, suspended cards and custom decks combine.`)) {
      toast("Sync link cancelled");
      return;
    }
    applyImportedBackup(payload, { merge: true, why: `Merged sync link [${hash}]` });
  }

  function wire({ onReset, onImport, onDecksChange }) {
    onImportCb = onImport;
    /* ---- Backup, sync & reset ---- */
    showBackupDate();
    renderSyncPanel();
    if ($("qdata")) {
      on("qdata", "toggle", () => { if ($("qdata").open) renderSyncPanel(); });
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("kana:log", renderSyncPanel);
      window.addEventListener("kana:daily", renderSyncPanel);
    }

    on("qexport", "click", () => {
      const payload = buildBackupPayload();
      download(`kana-trainer-backup-${ymd()}.json`, JSON.stringify(payload, null, 1), "application/json");
      store.set(KEYS.backup, Date.now());
      showBackupDate();
      if (typeof SyncKit !== "undefined") SyncKit.log("Exported backup");
      renderSyncPanel();
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("kana:daily"));
      }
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
        const parsed = parseBackupFile(t);
        if (!parsed) {
          alert("That file isn't a Kana Trainer export — nothing was changed.");
          return;
        }
        const { j, what } = parsed;
        const hasExisting = Object.keys(Srs.all()).length
          || Custom.decks.length
          || Object.keys(cleanNotes(store.get(KEYS.notes))).length
          || Object.keys(store.getObj(KEYS.you)).length
          || Object.keys(Srs.days()).length;
        if (hasExisting
            && !confirm(`Replace what's saved in this browser with the file's ${what}?\n\nExport first if you want a backup of what's here now.`)) return;
        applyImportedBackup(j, { merge: false, why: "Replaced from backup" });
      }).catch(() => alert("Couldn't read that file — try again."));
    });

    const mergeBtn = $("qmerge"), mergeFile = $("qfile-merge");
    if (mergeBtn && mergeFile) {
      mergeBtn.addEventListener("click", () => mergeFile.click());
      mergeFile.addEventListener("change", (e) => {
        const f = e.target.files[0];
        e.target.value = "";
        if (!f) return;
        f.text().then((t) => {
          const parsed = parseBackupFile(t);
          if (!parsed) {
            alert("That file isn't a Kana Trainer export — nothing was changed.");
            return;
          }
          const { j, what } = parsed;
          if (!confirm(`Merge the file's ${what} with what's saved in this browser?\n\nNewer reviews win per card; daily counts, notes, suspended cards and custom decks combine.`)) return;
          applyImportedBackup(j, { merge: true, why: "Merged backup" });
        }).catch(() => alert("Couldn't read that file — try again."));
      });
    }

    if ($("qsync-link")) {
      on("qsync-link", "click", async () => {
        if (typeof SyncKit === "undefined") return;
        try {
          const { url, hash } = await SyncKit.buildSyncLink(buildBackupPayload());
          const copied = await copyText(url, "Copy your sync link:");
          SyncKit.log("Copied sync link");
          renderSyncPanel();
          toast(copied ? `Sync link copied [${hash}]` : `Sync link ready [${hash}]`);
        } catch {
          alert("Couldn't generate a sync link — try Export progress instead.");
        }
      });
    }
    if ($("qsync-code")) {
      on("qsync-code", "click", async () => {
        if (typeof SyncKit === "undefined") return;
        try {
          const payload = buildBackupPayload();
          const code = await SyncKit.encodeSync(payload);
          const hash = SyncKit.fingerprint(payload);
          const copied = await copyText(code, "Copy your sync code:");
          SyncKit.log("Copied sync code");
          renderSyncPanel();
          toast(copied ? `Sync code copied [${hash}]` : `Sync code ready [${hash}]`);
        } catch {
          alert("Couldn't generate a sync code — try Export progress instead.");
        }
      });
    }

    const applyPastedSync = async (merge) => {
      if (typeof SyncKit === "undefined") return;
      const input = $("qsync-in");
      const raw = input ? input.value.trim() : "";
      if (!raw) {
        toast("Paste a sync link or KANA1 code first");
        if (input) input.focus();
        return;
      }
      const res = await SyncKit.decodeSync(raw);
      if (!res.ok) {
        alert(res.error);
        return;
      }
      const { summary: s, hash, payload } = res;
      const details = `${s.cards} card${s.cards === 1 ? "" : "s"}, ${s.days} active day${s.days === 1 ? "" : "s"}, ${s.notes} note${s.notes === 1 ? "" : "s"}`
        + (s.decks ? `, ${s.decks} custom deck${s.decks === 1 ? "" : "s"}` : "");
      const msg = merge
        ? `Merge sync [${hash}] (${details}) with what's saved in this browser?\n\nNewer reviews win per card; daily counts, notes, suspended cards and custom decks combine.`
        : `Replace what's saved in this browser with sync [${hash}] (${details})?\n\nExport first if you want a backup of what's here now.`;
      if (!confirm(msg)) return;
      if (input) input.value = "";
      applyImportedBackup(payload, {
        merge,
        why: merge ? `Merged sync code [${hash}]` : `Replaced from sync code [${hash}]`,
      });
    };
    if ($("qsync-merge")) on("qsync-merge", "click", () => applyPastedSync(true));
    if ($("qsync-replace")) on("qsync-replace", "click", () => applyPastedSync(false));

    const saveCheckpoint = () => {
      if (typeof SyncKit === "undefined") return;
      const input = $("qlog-why");
      const why = input ? input.value.trim() : "";
      const entry = SyncKit.log(why || "Manual checkpoint");
      if (input) input.value = "";
      renderSyncPanel();
      toast(`Checkpoint saved [${entry.h}]`);
    };
    if ($("qlog-save")) on("qlog-save", "click", saveCheckpoint);
    if ($("qlog-why") && typeof bindImeEnter === "function") {
      bindImeEnter($("qlog-why"), (e) => { e.preventDefault(); saveCheckpoint(); });
    }

    on("qreset", "click", () => {
      const recs = Object.keys(Srs.all()).length;
      const notes = Object.keys(cleanNotes(store.get(KEYS.notes))).length;
      const days = Object.keys(Srs.days()).length;
      const details = `${recs} card record${recs === 1 ? "" : "s"}, ${notes} personal note${notes === 1 ? "" : "s"}, ${days} active day${days === 1 ? "" : "s"}`;
      if (!confirm(`Wipe all quiz progress (${details})? This can't be undone (export first if unsure).`)) return;
      onReset();
      if (typeof SyncKit !== "undefined") SyncKit.log("Reset all progress");
      renderSyncPanel();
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
            const parts = [];
            if (d.cards.length) parts.push(`${d.cards.length} card${d.cards.length === 1 ? "" : "s"}${typed ? ` (${typed} typeable)` : ""}`);
            if (d.refs.length) parts.push(`${d.refs.length} collected`);
            const summary = parts.length ? parts.join(" + ") : "0 cards";
            return `<li><b>${esc(d.name)}</b> · ${summary}
              <span class="mdacts">
                <button type="button" class="minibtn" data-editdeck="${i}">edit</button>
                <button type="button" class="minibtn" data-dldeck="${i}">CSV</button>
                <button type="button" class="minibtn" data-act="obs" data-obsdeck="${i}">Obsidian .md</button>
                <button type="button" class="minibtn" data-deldeck="${i}">remove</button>
              </span></li>`;
          }).join("")
        : '<li class="pempty">No custom decks yet — paste some lines above, or <button type="button" class="minibtn" id="md-sample">insert a sample</button>.</li>';
    }
    renderCustomListFn = renderCustomList;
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
        alert("Give the deck a name and at least one line: front, reading, meaning (or front::meaning)");
        return;
      }
      if (typeof BAD_DECK_NAMES !== "undefined" && BAD_DECK_NAMES.has(name)) { alert(`"${name}" isn't allowed — pick another name.`); return; }
      if (RESERVED_DECKS.includes(name)) { alert(`"${name}" is one of the built-in decks — pick another name.`); return; }
      const total = cards.length + (existing?.refs.length || 0);
      toast.afterReload(`Saved "${name}" — ${total} card${total === 1 ? "" : "s"}`);
      Custom.upsert(name, cards);
    });
    const mdFile = $("md-fileinput");
    if (mdFile && mdFile.accept && !mdFile.accept.includes(".md")) mdFile.accept += ",.md";
    on("md-load", "click", () => $("md-fileinput").click());
    on("md-fileinput", "change", (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (f) f.text().then((txt) => {
        $("md-csv").value = txt;
        if (!$("md-name").value) $("md-name").value = f.name.replace(/\.[^.]+$/, "");
        mdCount();
      }).catch(() => alert("Couldn't read that file — try again."));
    });
    on("md-list", "click", (e) => {
      const act = (attr) => { const b = e.target.closest(`[data-${attr}]`); return b ? +b.dataset[attr] : null; };
      if (e.target.id === "md-sample") { $("md-csv").value = SAMPLE; $("md-name").value ||= "Sample deck"; mdCount(); return; }
      const del = act("deldeck");
      if (del !== null) {
        const d = Custom.decks[del];
        const name = d.name;
        const msg = d.cards.length === 0
          ? `Remove "${name}" from the trainer? Your collected cards stay in their original decks with their progress intact.`
          : `Remove "${name}" from the trainer? Its ${d.cards.length} custom card${d.cards.length === 1 ? "" : "s"} and their progress go with it.`;
        if (confirm(msg)) {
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
      const obsBtn = e.target.closest('[data-act="obs"]');
      if (obsBtn) {
        const idx = +obsBtn.dataset.obsdeck;
        const d = Custom.decks[idx];
        if (d) download(`${deckSlug(d.name)}.md`, Custom.toObsidian(d), "text/markdown");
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
    if ($("ap-ics")) {
      on("ap-ics", "click", () => {
        if (typeof AutoPilot !== "undefined" && typeof AutoPilot.downloadIcs === "function") {
          AutoPilot.downloadIcs();
          toast("Downloaded daily calendar reminder (.ics)");
        }
      });
    }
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
        const texts = await (await fetch("tools/texts.json", { cache: "no-cache" })).json();
        const todo = targets.flatMap(([, dir]) => texts.map((t) => dir + encodeURIComponent(t) + ".mp3"));
        const total = todo.length;
        let done = 0, failed = 0;
        const worker = async () => {
          for (let url; (url = todo.pop()) !== undefined;) {
            try {
              const res = await fetch(url);
              if (!res.ok || !(await caches.match(url))) failed++;
            } catch { failed++; }
            offStatus(`saving… ${++done} / ${total}`);
          }
        };
        await Promise.all(Array.from({ length: 6 }, worker));
        if (failed) offStatus(`${total - failed} of ${total} clips saved — ${failed} failed; try again on a steadier connection or check storage space`);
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

  return { wire, showSaved, buildBackupPayload, applyImportedBackup, handleSyncHash, refreshSync: renderSyncPanel };
})();
