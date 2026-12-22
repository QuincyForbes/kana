"use strict";
/* Hash-Based Device Sync & Hashed Progress Ledger — zero external dependencies,
   runs identically in browsers and Node tests. Generates a deterministic state
   fingerprint, encodes/decodes self-verifying KANA1 sync links & codes, and
   maintains a 60-entry milestone ledger under KEYS.log.                       */
const SyncKit = (() => {
  const MAX_DECOMPRESSED = 512 * 1024;
  const MAX_LOG = 60;
  const CODE_RE = /^KANA1\.(z1|u1)\.([0-9a-f]{8})\.([A-Za-z0-9_-]+)$/;
  const HASH_RE = /^[0-9a-f]{8}$/;

  function toBytes(str) {
    const s = String(str ?? "");
    if (typeof TextEncoder === "function") return new TextEncoder().encode(s);
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const next = s.charCodeAt(++i);
        const cp = 0x10000 + (((c & 0x3ff) << 10) | (next & 0x3ff));
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(out);
  }

  function fromBytes(bytes) {
    if (typeof TextDecoder === "function") return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  /* Deterministic FNV-1a 32-bit hash -> 8-char zero-padded lowercase hex */
  function hashStr(s) {
    const bytes = toBytes(s);
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  /* Canonical JSON with recursively sorted object keys */
  function canonicalJson(val) {
    if (val === null || typeof val !== "object") return JSON.stringify(val);
    if (Array.isArray(val)) {
      return "[" + val.map((v) =>
        (v === undefined || typeof v === "function" || typeof v === "symbol" ? "null" : canonicalJson(v))
      ).join(",") + "]";
    }
    const keys = Object.keys(val).sort();
    const parts = [];
    for (const k of keys) {
      const v = val[k];
      if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
      parts.push(JSON.stringify(k) + ":" + canonicalJson(v));
    }
    return "{" + parts.join(",") + "}";
  }

  function cleanYou(raw) {
    const out = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const k of ["name", "country", "job"]) {
        if (typeof raw[k] === "string" && raw[k].trim()) out[k] = raw[k].trim();
      }
    }
    return out;
  }

  function stateSlice(payload) {
    const useLive = !payload || typeof payload !== "object";
    const rawProg = useLive ? store.get(KEYS.progress) : payload.prog;
    const rawCustom = useLive ? store.get(KEYS.custom) : payload.custom;
    const rawDays = useLive ? store.get(KEYS.days) : payload.days;
    const rawNotes = useLive ? store.get(KEYS.notes) : payload.notes;
    const rawSuspend = useLive ? store.get(KEYS.suspend) : payload.suspend;
    const rawYou = useLive ? store.getObj(KEYS.you) : payload.you;

    const prog = (typeof cleanProg === "function" ? cleanProg(rawProg) : null) || {};
    const rawCustomList = Array.isArray(rawCustom)
      ? (typeof cleanDecks === "function"
          ? cleanDecks(rawCustom, typeof RESERVED_DECKS !== "undefined" ? RESERVED_DECKS : [])
          : rawCustom)
      : [];
    const custom = rawCustomList
      .map((d) => ({
        name: d.name,
        cards: Array.isArray(d.cards) ? d.cards : [],
        refs: Array.isArray(d.refs) ? d.refs.slice().sort() : [],
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const days = typeof cleanDays === "function"
      ? cleanDays(rawDays)
      : (rawDays && typeof rawDays === "object" && !Array.isArray(rawDays) ? rawDays : {});
    const notes = typeof cleanNotes === "function"
      ? cleanNotes(rawNotes)
      : (rawNotes && typeof rawNotes === "object" && !Array.isArray(rawNotes) ? rawNotes : {});
    const suspend = (typeof cleanSuspend === "function"
      ? cleanSuspend(rawSuspend)
      : (Array.isArray(rawSuspend) ? [...new Set(rawSuspend.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()))] : [])
    ).slice().sort();
    const you = cleanYou(rawYou);
    return { prog, custom, days, notes, suspend, you };
  }

  function fingerprint(payload) {
    return hashStr(canonicalJson(stateSlice(payload)));
  }

  function livePayload() {
    const slice = stateSlice();
    return {
      v: 7,
      when: new Date().toISOString(),
      ...slice,
      log: entries(),
    };
  }

  function bytesToB64Url(bytes) {
    let b64;
    if (typeof btoa === "function") {
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      b64 = btoa(bin);
    } else if (typeof Buffer !== "undefined") {
      b64 = Buffer.from(bytes).toString("base64");
    } else {
      throw new Error("Base64 encoding unavailable");
    }
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function b64UrlToBytes(b64u) {
    let b64 = b64u.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(b64, "base64"));
    }
    throw new Error("Base64 decoding unavailable");
  }

  async function compressRaw(bytes) {
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    let writeErr = null;
    const writeP = writer.write(bytes).then(() => writer.close()).catch((err) => { writeErr = err; });
    const reader = cs.readable.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    await writeP;
    if (writeErr) throw writeErr;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  async function decompressRaw(bytes, maxBytes = MAX_DECOMPRESSED) {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    let writeErr = null;
    const writeP = writer.write(bytes).then(() => writer.close()).catch((err) => { writeErr = err; });
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new Error("Sync payload exceeds 512 KB limit.");
      }
      chunks.push(value);
    }
    await writeP;
    if (writeErr) throw writeErr;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  async function encodeSync(payload) {
    const src = payload && typeof payload === "object" ? payload : livePayload();
    const rawBytes = toBytes(JSON.stringify(src));
    let mode = "u1";
    let bodyBytes = rawBytes;
    if (typeof CompressionStream === "function") {
      try {
        bodyBytes = await compressRaw(rawBytes);
        mode = "z1";
      } catch {
        mode = "u1";
        bodyBytes = rawBytes;
      }
    }
    const b64 = bytesToB64Url(bodyBytes);
    const chk = hashStr(mode + "." + b64);
    return `KANA1.${mode}.${chk}.${b64}`;
  }

  async function buildSyncLink(payload, baseUrl) {
    const src = payload && typeof payload === "object" ? payload : livePayload();
    const code = await encodeSync(src);
    const hash = fingerprint(src);
    const fallbackBase = typeof location !== "undefined" && location && location.origin && location.pathname
      ? location.origin + location.pathname
      : "https://quincyforbes.github.io/kana/trainer.html";
    const base = String(baseUrl || fallbackBase).split("#")[0];
    return { code, hash, url: `${base}#sync=${code}` };
  }

  function extractCode(input) {
    if (typeof input !== "string") return "";
    let s = input.trim();
    if (!s) return "";
    const idx = s.indexOf("#sync=");
    if (idx !== -1) {
      s = s.slice(idx + 6);
      const stop = s.search(/[&#\s]/);
      if (stop !== -1) s = s.slice(0, stop);
      try { s = decodeURIComponent(s); } catch {}
    } else if (s.startsWith("sync=")) {
      s = s.slice(5);
      const stop = s.search(/[&#\s]/);
      if (stop !== -1) s = s.slice(0, stop);
      try { s = decodeURIComponent(s); } catch {}
    }
    return s.trim();
  }

  async function decodeSync(input) {
    const code = extractCode(input);
    const m = CODE_RE.exec(code);
    if (!m) return { ok: false, error: "Not a valid KANA1 sync code or link." };
    const [, mode, chk, b64] = m;
    if (hashStr(mode + "." + b64) !== chk) {
      return { ok: false, error: "Sync code checksum failed — it may be truncated or corrupted." };
    }
    let bytes;
    try {
      bytes = b64UrlToBytes(b64);
    } catch {
      return { ok: false, error: "Sync code could not be decoded." };
    }
    let plainBytes;
    if (mode === "z1") {
      if (typeof DecompressionStream !== "function") {
        return { ok: false, error: "This browser cannot decompress z1 sync codes." };
      }
      try {
        plainBytes = await decompressRaw(bytes, MAX_DECOMPRESSED);
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : "Could not decompress sync payload." };
      }
    } else {
      if (bytes.byteLength > MAX_DECOMPRESSED) {
        return { ok: false, error: "Sync payload exceeds 512 KB limit." };
      }
      plainBytes = bytes;
    }
    let j = null;
    try {
      j = JSON.parse(fromBytes(plainBytes));
    } catch {
      return { ok: false, error: "Sync payload is not valid JSON." };
    }
    if (!j || typeof j !== "object" || Array.isArray(j)) {
      return { ok: false, error: "Sync payload is not a Kana Trainer backup." };
    }
    if (j.v !== undefined && (!Number.isInteger(j.v) || j.v < 1 || j.v > 7)) {
      return { ok: false, error: "Unsupported Kana Trainer backup version." };
    }
    const rawProgKeys = j.prog && typeof j.prog === "object" && !Array.isArray(j.prog)
      ? Object.keys(j.prog).length : 0;
    const prog = typeof cleanProg === "function" ? cleanProg(j.prog) : null;
    if (!prog || (rawProgKeys > 0 && Object.keys(prog).length === 0)) {
      return { ok: false, error: "Sync payload does not contain valid Kana progress." };
    }
    const hash = fingerprint(j);
    const days = typeof cleanDays === "function" ? cleanDays(j.days) : {};
    const notes = typeof cleanNotes === "function" ? cleanNotes(j.notes) : {};
    const decks = Array.isArray(j.custom)
      ? (typeof cleanDecks === "function"
          ? cleanDecks(j.custom, typeof RESERVED_DECKS !== "undefined" ? RESERVED_DECKS : []).length
          : j.custom.length)
      : 0;
    return {
      ok: true,
      payload: j,
      hash,
      summary: {
        cards: Object.keys(prog).length,
        days: Object.keys(days).length,
        notes: Object.keys(notes).length,
        decks,
      },
    };
  }

  /* ---------------- Hashed Progress & Activity Ledger ---------------- */
  function cleanLog(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const h = typeof item.h === "string" ? item.h.trim().toLowerCase() : "";
      if (!HASH_RE.test(h)) continue;
      const ts = typeof item.ts === "string" ? item.ts.trim() : "";
      if (!ts || !Number.isFinite(Date.parse(ts))) continue;
      const why = typeof item.why === "string" ? item.why.trim().slice(0, 120) : "";
      if (!why) continue;
      out.push({
        h,
        ts,
        why,
        cards: Number.isFinite(item.cards) && item.cards >= 0 ? Math.round(item.cards) : 0,
        known: Number.isFinite(item.known) && item.known >= 0 ? Math.round(item.known) : 0,
        streak: Number.isFinite(item.streak) && item.streak >= 0 ? Math.round(item.streak) : 0,
      });
      if (out.length >= MAX_LOG) break;
    }
    return out;
  }

  function entries() {
    return cleanLog(store.get(KEYS.log));
  }

  function emitLog(entry) {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") {
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent("kana:log", { detail: entry }));
    } catch {}
  }

  function log(why, statsOverride) {
    const h = fingerprint();
    const prog = (typeof cleanProg === "function" ? cleanProg(store.get(KEYS.progress)) : null) || {};
    const days = typeof cleanDays === "function" ? cleanDays(store.get(KEYS.days)) : {};
    const knownBox = typeof CONFIG !== "undefined" && Number.isFinite(CONFIG.knownBox) ? CONFIG.knownBox : 4;
    const progVals = Object.values(prog);
    let cards = progVals.length;
    let known = progVals.filter((r) => (r.b || 0) >= knownBox).length;
    let streak = typeof streakOf === "function" ? streakOf(days) : 0;
    if (statsOverride && typeof statsOverride === "object") {
      if (Number.isFinite(statsOverride.cards) && statsOverride.cards >= 0) cards = Math.round(statsOverride.cards);
      if (Number.isFinite(statsOverride.known) && statsOverride.known >= 0) known = Math.round(statsOverride.known);
      if (Number.isFinite(statsOverride.streak) && statsOverride.streak >= 0) streak = Math.round(statsOverride.streak);
    }
    const cleanWhy = String(why || "Checkpoint").trim().slice(0, 120) || "Checkpoint";
    const entry = {
      h,
      ts: new Date().toISOString(),
      why: cleanWhy,
      cards,
      known,
      streak,
    };
    const next = [entry, ...entries()].slice(0, MAX_LOG);
    store.set(KEYS.log, next);
    emitLog(entry);
    return entry;
  }

  function mergeLog(a, b) {
    const combined = [...cleanLog(a), ...cleanLog(b)];
    const seen = new Set();
    const dedup = [];
    for (const e of combined) {
      const k = `${e.ts}|${e.h}|${e.why}`;
      if (seen.has(k)) continue;
      seen.add(k);
      dedup.push(e);
    }
    dedup.sort((x, y) => Date.parse(y.ts) - Date.parse(x.ts));
    return dedup.slice(0, MAX_LOG);
  }

  return {
    hashStr,
    canonicalJson,
    fingerprint,
    encodeSync,
    decodeSync,
    buildSyncLink,
    cleanLog,
    entries,
    log,
    mergeLog,
  };
})();
