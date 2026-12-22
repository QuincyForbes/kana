/* Kana Guide — interactive chart, detail modal, stroke order, tracing pad,
   audio playback, record & compare, minimal-pair drill, and paneled nav.   */
(() => {
  /* ---- audio: local neural-TTS clips (audio/ja/<kana>.mp3, ja-JP-NanamiNeural),
          with the browser's own Japanese voice as fallback ---- */
  const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  let audioWarned = false;

  /* single reusable audio element so iOS Safari allows sequential playback
     and a new play always interrupts the previous clip cleanly */
  const audioEl = new Audio();
  let activeAudio = null;
  let playSeq = 0;

  function stopAudio() {
    playSeq++;
    try { audioEl.pause(); audioEl.currentTime = 0; } catch {}
    activeAudio = null;
    try { speechSynthesis.cancel(); } catch {}
  }

  /* global audio prefs: slow (0.75×), voice (f = Nanami, m = Keita), and
     random voice (50/50 per clip), shared with the trainer via Prefs.       */
  let slowAudio = Prefs.slow();
  const voicePref = Prefs.voice;
  const voiceDirs = Prefs.voiceDirs;

  const slowBtn = document.getElementById('slow-audio');
  const voiceBtn = document.getElementById('voice-audio');
  const randBtn = document.getElementById('rand-audio');

  function syncAudioButtons() {
    slowAudio = Prefs.slow();
    if (slowBtn) slowBtn.setAttribute('aria-pressed', String(slowAudio));
    if (voiceBtn) voiceBtn.setAttribute('aria-pressed', String(voicePref() === 'm'));
    if (randBtn) randBtn.setAttribute('aria-pressed', String(Prefs.randVoice()));
  }
  syncAudioButtons();

  if (slowBtn) {
    slowBtn.addEventListener('click', () => {
      Prefs.setSlow(!Prefs.slow());
      syncAudioButtons();
    });
  }
  if (voiceBtn) {
    voiceBtn.addEventListener('click', () => {
      const m = voicePref() !== 'm';
      Prefs.setVoice(m ? 'm' : 'f');
      if (Prefs.randVoice()) Prefs.setRandVoice(false);
      syncAudioButtons();
    });
  }
  if (randBtn) {
    randBtn.addEventListener('click', () => {
      Prefs.setRandVoice(!Prefs.randVoice());
      syncAudioButtons();
    });
  }

  function flash(btn, ms) {
    if (!btn) return;
    btn.classList.add('on');
    setTimeout(() => btn.classList.remove('on'), Math.max(180, ms));
  }
  function speakText(text, btn, rate) {
    if (!window.speechSynthesis || !text) return false;
    stopAudio();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.rate = typeof rate === 'number' ? rate : (slowAudio ? 0.6 : 0.85);
    speechSynthesis.speak(u);
    flash(btn, 500);
    return true;
  }
  function speakFallback(key, btn) {
    return speakText(ROM2KANA[key], btn);
  }
  function warnAudio() {
    if (audioWarned) return;
    audioWarned = true;
    const n = document.getElementById('audio-warn');
    if (n) n.hidden = false;
  }
  function playFile(url, btn, seq, rate) {
    return new Promise((res) => {
      if (seq !== playSeq) return res('abort');
      try { audioEl.pause(); } catch {}
      audioEl.src = url;
      audioEl.playbackRate = typeof rate === 'number' ? rate : (slowAudio ? 0.75 : 1);
      audioEl.preservesPitch = true;
      audioEl.webkitPreservesPitch = true;
      activeAudio = audioEl;
      audioEl.play().then(() => {
        if (seq !== playSeq) return res('abort');
        flash(btn, 600);
        res('ok');
      }).catch((err) => {
        if (seq !== playSeq || err?.name === 'AbortError') return res('abort');
        if (err?.name === 'NotAllowedError') return res('blocked');
        res('fail');
      });
    });
  }
  async function playDirs(text, btn, opts) {
    stopAudio();
    const seq = playSeq;
    const dirs = opts?.voice
      ? (opts.voice === 'm' ? ['audio/ja-m/', 'audio/ja/'] : ['audio/ja/', 'audio/ja-m/'])
      : voiceDirs(true);
    for (const dir of dirs) {
      const status = await playFile(dir + encodeURIComponent(text) + '.mp3', btn, seq, opts?.rate);
      if (status === 'ok' || status === 'abort' || status === 'blocked') return status;
    }
    return 'fail';
  }
  async function play(key, btn) {
    const kana = ROM2KANA[key];
    if (kana) {
      const status = await playDirs(kana, btn);
      if (status !== 'fail') return;
    }
    if (!speakFallback(key, btn)) warnAudio();
  }
  async function playWord(text, btn, opts) {
    const status = await playDirs(text, btn, opts);
    if (status !== 'fail') return;
    if (!speakText(text, btn, opts?.rate)) warnAudio();
  }
  window.GuideAudio = { playWord, speakText };

  document.addEventListener('click', (e) => {
    const el = e.target;
    const w = el && el.closest ? el.closest('[data-play-word]') : null;
    if (w) { playWord(w.dataset.playWord, w); return; }
    const r = el && el.closest ? el.closest('[data-rec]') : null;
    if (r) { Rec.toggle(r); return; }
    const rp = el && el.closest ? el.closest('[data-rec-play]') : null;
    if (rp) { Rec.compare(rp.dataset.recPlay, rp); return; }
    const t = el && el.closest ? el.closest('[data-play]') : null;
    if (t) play(t.dataset.play, t);
  });

  /* ---- record & compare: your voice, then the native clip ---- */
  const Rec = {
    MAX_MS: 8000,
    mr: null, url: null, audio: null, gen: 0, starting: false, capTimer: 0,
    setRecBtnState(btn, recording) {
      if (!btn) return;
      btn.classList.toggle('rec', recording);
      btn.setAttribute('aria-pressed', String(recording));
      btn.setAttribute('aria-label', recording ? 'Stop recording' : 'Record yourself');
    },
    stop(discard = false) {
      clearTimeout(this.capTimer);
      this.capTimer = 0;
      if (discard) {
        this.gen++;
        if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
      }
      try { this.audio?.pause(); } catch {}
      this.audio = null;
      if (this.mr && this.mr.state !== 'inactive') {
        try { this.mr.stop(); } catch {}
      }
    },
    async toggle(btn) {
      if (this.mr && this.mr.state === 'recording') { this.stop(false); return; }
      if (this.starting) return;
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        btn.disabled = true;
        btn.title = 'Recording is not supported in this browser';
        window.kanaToast?.('Recording is not supported in this browser.');
        return;
      }
      stopAudio();
      this.starting = true;
      const gen = ++this.gen;
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        this.starting = false;
        const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
        btn.title = denied ? 'Microphone permission was denied' : 'Could not access microphone';
        window.kanaToast?.(denied ? 'Microphone access was denied.' : 'Could not start microphone recording.');
        return;
      }
      this.starting = false;
      if (gen !== this.gen) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const chunks = [];
      let mr;
      try {
        mr = new MediaRecorder(stream);
        this.mr = mr;
        mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        mr.onstop = () => {
          clearTimeout(this.capTimer);
          this.capTimer = 0;
          stream.getTracks().forEach((t) => t.stop());
          if (this.mr === mr) this.mr = null;
          this.setRecBtnState(btn, false);
          if (gen !== this.gen || !chunks.length) return;
          if (this.url) URL.revokeObjectURL(this.url);
          this.url = URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }));
          const p = document.querySelector('[data-rec-play]');
          if (p) p.hidden = false;
        };
        mr.start();
        this.setRecBtnState(btn, true);
        this.capTimer = setTimeout(() => { if (this.mr === mr && mr.state === 'recording') this.stop(false); }, this.MAX_MS);
      } catch {
        clearTimeout(this.capTimer);
        this.capTimer = 0;
        stream.getTracks().forEach((t) => t.stop());
        if (this.mr === mr) this.mr = null;
        this.setRecBtnState(btn, false);
        window.kanaToast?.('Recording failed in this browser.');
      }
    },
    compare(key, btn) {
      if (this.mr && this.mr.state === 'recording') this.stop(false);
      if (!this.url) return;
      stopAudio();
      try { this.audio?.pause(); } catch {}
      const gen = this.gen;
      const mine = new Audio(this.url);
      this.audio = mine;
      mine.onended = () => {
        if (this.audio === mine) this.audio = null;
        if (gen === this.gen) play(key, btn);
      };
      mine.onerror = () => { if (this.audio === mine) this.audio = null; };
      mine.play().catch(() => {});
      flash(btn, 400);
    },
  };

  /* built-in deck names that personal decks created from the guide cannot shadow */
  const GUIDE_RESERVED_DECKS = [
    'All decks', 'All characters', 'All phrases', 'Look-alikes', 'Your mix-ups',
    'Hiragana', 'Hiragana combos', 'Katakana', 'Katakana combos', 'Survival kanji',
    'Greetings', 'Please and thank you', 'Yes, no, say that again', 'Introducing yourself',
    'Shops and food', 'Getting around', 'Numbers and time', 'Renting and daily life',
    'If something goes wrong', 'Reacting like a human', 'Katakana you already know',
    'Reading practice', 'Question words', "Phrases you'll hear", 'Counting things',
    'Days of the week', 'Essential verbs', 'Essential adjectives', 'Basic grammar',
    'Sentence structure',
  ];

  const HAND_NOTE = {
    'き': 'In print the bottom loop connects; in handwriting (above) the bottom curve is usually a separate stroke.',
    'さ': 'In print the bottom loop connects; in handwriting (above) the bottom curve is usually a separate stroke.',
    'そ': 'Often printed as one zigzag stroke; in handwriting it is also commonly written as two separate strokes.',
    'ふ': 'In print the four strokes sit clearly apart; in handwriting they often flow together.',
    'り': 'In print the two vertical strokes may connect; in handwriting they are written as two separate strokes.',
  };

  const flat = [];
  K.forEach((row) => row.c.forEach((c) => { if (c) flat.push(c); }));

  const GUIDE_MODE_KEY = (typeof KEYS !== 'undefined' && KEYS.guideMode) || 'kanaGuideMode.v1';
  let mode = 'both';
  {
    const savedMode = store.getRaw(GUIDE_MODE_KEY);
    if (savedMode === 'both' || savedMode === 'hira' || savedMode === 'kata') mode = savedMode;
  }
  let current = flat[0];

  function syncModeButtons() {
    document.querySelectorAll('[data-mode]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  }
  syncModeButtons();

  /* ---- chart ---- */
  const grid = document.getElementById('grid');
  function buildGrid() {
    const prog = cleanProg(store.get(KEYS.progress)) || {};
    const known = (r) => r && r.b >= CONFIG.knownBox;
    const stateOf = (c) => {
      const h = prog['hg-' + c.h], k = prog['kt-' + c.k];
      if (mode === 'hira') return known(h) ? 'known' : h ? 'learn' : '';
      if (mode === 'kata') return known(k) ? 'known' : k ? 'learn' : '';
      if (known(h) && known(k)) return 'known';
      if (h || k) return 'learn';
      return '';
    };
    grid.innerHTML = '';
    grid.appendChild(Object.assign(document.createElement('div'), { className: 'colhead' }));
    ['a', 'i', 'u', 'e', 'o'].forEach((v) => {
      const h = document.createElement('div');
      h.className = 'colhead';
      h.textContent = v;
      grid.appendChild(h);
    });
    K.forEach((row) => {
      const lab = document.createElement('div');
      lab.className = 'rowlab';
      lab.textContent = row.r;
      grid.appendChild(lab);
      row.c.forEach((c) => {
        if (!c) { grid.appendChild(Object.assign(document.createElement('div'), { className: 'empty' })); return; }
        const st = stateOf(c);
        const b = document.createElement('button');
        b.className = 'sq k-cell' + (st ? ' st-' + st : '');
        b.type = 'button';
        b.dataset.r = c.r;
        b.setAttribute('aria-current', c === current ? 'true' : 'false');
        b.setAttribute('aria-label', st ? `${c.d}, ${st === 'known' ? 'known' : 'learning'}` : c.d);
        let inner = '';
        if (st) inner += `<span class="st-mark" aria-hidden="true">${st === 'known' ? '✓' : '•'}</span>`;
        if (mode === 'both' || mode === 'hira') inner += `<span class="gh" lang="ja">${c.h}</span>`;
        if (mode === 'both' || mode === 'kata') inner += `<span class="gk" lang="ja">${c.k}</span>`;
        inner += `<span class="gr">${c.d}</span>`;
        b.innerHTML = inner;
        b.addEventListener('click', () => {
          current = c;
          syncCurrent();
          renderDetail();
          openDetail();
          play(c.r);
        });
        grid.appendChild(b);
      });
    });
  }
  function syncCurrent() {
    grid.querySelectorAll('.k-cell').forEach((b) =>
      b.setAttribute('aria-current', b.dataset.r === current.r ? 'true' : 'false'));
  }

  const detail = document.getElementById('detail');

  /* the character detail opens as a modal over the chart — no scrolling */
  const detailModal = document.getElementById('detail-modal');
  function focusDetailTitle() {
    const title = document.getElementById('detail-title');
    if (title) title.focus({ preventScroll: true });
  }
  function openDetail(syncHash = true) {
    if (!detailModal) return;
    if (!detailModal.open) detailModal.showModal();
    detailModal.scrollTop = 0;
    focusDetailTitle();
    if (syncHash && location.hash !== '#c=' + current.r) {
      history.replaceState(null, '', '#c=' + current.r);
    }
  }
  function navDetail(d) {
    DeckMenu.close();
    Rec.stop(true);
    stopAudio();
    const i = flat.indexOf(current);
    current = flat[(i + d + flat.length) % flat.length];
    syncCurrent();
    renderDetail();
    if (detailModal) detailModal.scrollTop = 0;
    if (location.hash !== '#c=' + current.r) history.replaceState(null, '', '#c=' + current.r);
    focusDetailTitle();
    play(current.r);
  }
  if (detailModal) {
    document.getElementById('detail-close').addEventListener('click', () => detailModal.close());
    document.getElementById('detail-prev').addEventListener('click', () => navDetail(-1));
    document.getElementById('detail-next').addEventListener('click', () => navDetail(1));
    document.addEventListener('keydown', (e) => {
      if (!detailModal.open) return;
      if (e.target.closest?.('.deckmenu') || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); navDetail(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); navDetail(1); }
      else if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        play(current.r, detail.querySelector('.speak'));
      }
    });
    detailModal.addEventListener('click', (e) => {
      if (e.target === detailModal) detailModal.close(); /* backdrop click */
    });
    detailModal.addEventListener('close', () => {
      DeckMenu.close();
      Rec.stop(true);
      stopAudio();
      if (panel === 'chart' && location.hash.startsWith('#c=')) {
        history.replaceState(null, '', '#/chart');
      }
      if (panel === 'chart') {
        const activeCell = grid.querySelector('.k-cell[aria-current="true"]');
        if (activeCell) activeCell.focus({ preventScroll: true });
      }
    });
  }

  /* ---- stroke order (KanjiVG data, js/strokes.js) ---- */
  function strokeSVG(glyph, colorVar) {
    const paths = typeof STROKES !== 'undefined' && STROKES[glyph];
    if (!paths) return '';
    /* de-overlap numbered start markers when two strokes begin close together */
    const placed = [];
    const clamp = (v) => Math.max(7, Math.min(102, v));
    const marks = paths.map((d, i) => {
      const m = d.match(/^M\s*([\d.]+)[,\s]+([\d.]+)/i);
      if (!m) return '';
      let x = +m[1], y = +m[2];
      for (let step = 0; step < 8; step++) {
        const clash = placed.find(([px, py]) => Math.hypot(x - px, y - py) < 12);
        if (!clash) break;
        const angle = (step * Math.PI) / 4;
        x = clamp(+m[1] + Math.cos(angle) * 12.5);
        y = clamp(+m[2] + Math.sin(angle) * 12.5);
      }
      placed.push([x, y]);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.5" fill="var(--shu)" opacity=".95"/>` +
        `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="600" fill="var(--on-shu)" font-family="var(--body)" aria-hidden="true">${i + 1}</text>`;
    }).join('');
    const countLabel = `${paths.length} ${paths.length === 1 ? 'stroke' : 'strokes'}`;
    return `<svg class="strokes" viewBox="0 0 109 109" role="img" aria-label="Stroke order for ${glyph} (${countLabel})">
      <g stroke="var(--rule)" stroke-width="0.9" stroke-dasharray="3 3" opacity=".45" aria-hidden="true">
        <line x1="54.5" y1="4" x2="54.5" y2="105"/><line x1="4" y1="54.5" x2="105" y2="54.5"/>
      </g>
      <g fill="none" stroke="${colorVar}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity=".18" aria-hidden="true">
        ${paths.map((d) => `<path d="${d}"/>`).join('')}
      </g>
      <g fill="none" stroke="${colorVar}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
        ${paths.map((d) => `<path class="st" d="${d}"/>`).join('')}
      </g>${marks}
    </svg>`;
  }

  /* animate: strokes draw themselves in order (or step-reveal under reduced motion) */
  function animateStrokes(svg) {
    const paths = [...svg.querySelectorAll('.st')];
    if (svg._animTimers) {
      svg._animTimers.forEach((id) => clearTimeout(id));
      svg._animTimers = [];
    }
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      svg._animTimers = [];
      paths.forEach((p) => {
        p.style.transition = 'none';
        p.style.strokeDasharray = '';
        p.style.strokeDashoffset = '';
        p.style.opacity = '0';
      });
      paths.forEach((p, i) => {
        svg._animTimers.push(setTimeout(() => { p.style.opacity = '1'; }, i * 400 + 80));
      });
      return;
    }
    const lens = paths.map((p) => {
      const len = p.getTotalLength();
      p.style.opacity = '1';
      p.style.transition = 'none';
      p.style.strokeDasharray = len;
      p.style.strokeDashoffset = len;
      return len;
    });
    svg.getBoundingClientRect(); /* single batched reflow */
    let delay = 0;
    paths.forEach((p, i) => {
      const dur = Math.max(0.35, lens[i] / 120);
      p.style.transition = `stroke-dashoffset ${dur}s ease ${delay}s`;
      p.style.strokeDashoffset = 0;
      delay += dur + 0.15;
    });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-anim]');
    if (!b) return;
    const svg = b.closest('.strokebox')?.querySelector('.strokes');
    if (svg) animateStrokes(svg);
  });

  /* ---- tracing canvas: draw over a faint KanjiVG template or from memory,
          with live stroke direction & count coaching ---- */
  function parseRefStroke(d) {
    const m = d.match(/^M\s*(-?[\d.]+)[,\s]+(-?[\d.]+)/i);
    if (!m) return null;
    const x0 = +m[1], y0 = +m[2];
    let x = x0, y = y0, arcLen = 0, initDx = 0, initDy = 0;
    const segs = d.slice(m[0].length).split(/c/i).slice(1);
    for (const seg of segs) {
      const nums = seg.match(/-?[\d.]+/g);
      if (!nums) continue;
      for (let k = 0; k + 5 < nums.length; k += 6) {
        const c1x = +nums[k], c1y = +nums[k + 1];
        const c2x = +nums[k + 2], c2y = +nums[k + 3];
        const ex = +nums[k + 4], ey = +nums[k + 5];
        if (!initDx && !initDy) {
          if (Math.hypot(ex, ey) > 1) { initDx = ex; initDy = ey; }
          else if (Math.hypot(c1x, c1y) > 0.5) { initDx = c1x; initDy = c1y; }
        }
        let px = 0, py = 0;
        for (let step = 1; step <= 4; step++) {
          const t = step / 4, mt = 1 - t;
          const bx = 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * ex;
          const by = 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * ey;
          arcLen += Math.hypot(bx - px, by - py);
          px = bx; py = by;
        }
        x += ex;
        y += ey;
      }
    }
    const dx = x - x0, dy = y - y0, len = Math.hypot(dx, dy);
    if (!initDx && !initDy) { initDx = dx; initDy = dy; }
    return { x0, y0, x1: x, y1: y, dx, dy, len, arcLen: arcLen || len, initDx, initDy };
  }

  function strokeDirHint(dx, dy) {
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (deg >= -22.5 && deg < 22.5) return 'left to right';
    if (deg >= 22.5 && deg < 67.5) return 'down and right';
    if (deg >= 67.5 && deg < 112.5) return 'top to bottom';
    if (deg >= 112.5 && deg < 157.5) return 'down and left (top-right to bottom-left)';
    if (deg >= 157.5 || deg < -157.5) return 'right to left';
    if (deg >= -157.5 && deg < -112.5) return 'up and left';
    if (deg >= -112.5 && deg < -67.5) return 'bottom to top';
    return 'up and right (bottom-left to top-right)';
  }

  const Trace = {
    activeRepaint: null,
    themeBound: false,
    open(glyph, triggerBtn) {
      const host = document.getElementById('trace-host');
      if (!host) return;
      host.innerHTML = `<div class="tracebox">
        <canvas id="trace-cv" width="240" height="240" role="img" aria-label="Tracing pad for ${glyph}"></canvas>
        <p class="trace-fb" id="trace-fb" role="status" aria-live="polite"></p>
        <div class="tracebtns">
          <button type="button" id="trace-mem" aria-pressed="false">From memory</button>
          <button type="button" id="trace-undo">Undo</button>
          <button type="button" id="trace-clear">Clear</button>
          <button type="button" id="trace-close">Done</button>
        </div></div>`;
      const cv = document.getElementById('trace-cv');
      const fb = document.getElementById('trace-fb');
      const memBtn = document.getElementById('trace-mem');
      const undoBtn = document.getElementById('trace-undo');
      const ctx = cv.getContext('2d');
      const SIZE = 240;
      const PAD = 22;
      const SC = (SIZE - PAD * 2) / 109;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      cv.width = SIZE * dpr;
      cv.height = SIZE * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const paths = (typeof STROKES !== 'undefined' && STROKES[glyph]) || null;
      const refStrokes = paths ? paths.map(parseRefStroke).filter(Boolean) : [];
      const isDirTrap = /[シツソン]/.test(glyph);

      const userStrokes = [];
      const strokeEval = [];
      let activeStroke = null;
      let activePtr = null;
      let drawing = false;
      let fromMemory = false;

      const cssVar = (name, fallback = '') => getComputedStyle(document.body).getPropertyValue(name).trim() || fallback;
      const syncUndo = () => { if (undoBtn) undoBtn.disabled = !userStrokes.length; };

      const setFeedback = (cls, msg) => {
        if (!fb) return;
        fb.className = 'trace-fb' + (cls ? ' ' + cls : '');
        fb.textContent = msg;
      };

      const scoreStroke = (i, pts) => {
        if (!refStrokes.length) return { cls: '', msg: '' };
        const total = refStrokes.length;
        if (i >= total) {
          return {
            cls: 'warn',
            msg: `↻ ${glyph} has ${total} ${total === 1 ? 'stroke' : 'strokes'} — tap Undo or Clear to retry.`,
          };
        }
        const ref = refStrokes[i];
        let pxArc = 0;
        for (let k = 1; k < pts.length; k++) {
          pxArc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        }
        const arcLen = pxArc / SC;
        if (ref.len > 12 && arcLen < Math.min(12, ref.len * 0.35)) {
          return { cls: 'warn', msg: '↻ Stroke too short — try drawing the full stroke.' };
        }
        const p0 = pts[0], p1 = pts[pts.length - 1];
        const ux0 = (p0[0] - PAD) / SC, uy0 = (p0[1] - PAD) / SC;
        const ux1 = (p1[0] - PAD) / SC, uy1 = (p1[1] - PAD) / SC;
        const udx = ux1 - ux0, udy = uy1 - uy0;
        const ulen = Math.hypot(udx, udy);
        const startDist = Math.hypot(ux0 - ref.x0, uy0 - ref.y0);
        const cos = (ulen > 1 && ref.len > 1)
          ? (udx * ref.dx + udy * ref.dy) / (ulen * ref.len)
          : 1;
        const initLen = Math.hypot(ref.initDx, ref.initDy);
        const cosInit = (ulen > 1 && initLen > 1)
          ? (udx * ref.initDx + udy * ref.initDy) / (ulen * initLen)
          : cos;
        const isCurved = ref.arcLen / Math.max(1, ref.len) > 2.2;
        const hint = strokeDirHint(ref.dx, ref.dy);

        if (ref.len > 10 && ulen > 5 && cos < -0.25 && cosInit < -0.25) {
          return {
            cls: 'warn',
            msg: isCurved
              ? `↻ Stroke ${i + 1}: start near #${i + 1} and follow the curve.`
              : `↻ Stroke ${i + 1}: wrong direction — try sweeping ${hint}!`,
          };
        }
        if (isDirTrap && ref.len > 30 && ulen > 5 && cos < 0.25) {
          return { cls: 'warn', msg: `↻ Stroke ${i + 1}: wrong direction — try sweeping ${hint}!` };
        }
        if (ref.len > 10 && ulen > 5 && startDist > 48 && cos < 0.35) {
          return {
            cls: 'warn',
            msg: isCurved
              ? `↻ Stroke ${i + 1}: start near #${i + 1} and follow the curve.`
              : `↻ Stroke ${i + 1}: start near #${i + 1} and move ${hint}.`,
          };
        }
        const prevAllOk = strokeEval.slice(0, i).every((r) => r && r.cls === 'ok');
        if (i + 1 === total && prevAllOk) {
          return { cls: 'ok', msg: `✓ Complete! ${total}/${total} strokes ✓` };
        }
        return { cls: 'ok', msg: `✓ Stroke ${i + 1}/${total} ✓` };
      };

      const drawUserStrokes = () => {
        ctx.save();
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = cssVar('--shu', '#BE3A22');
        ctx.fillStyle = cssVar('--shu', '#BE3A22');
        for (const pts of userStrokes) {
          if (!pts.length) continue;
          if (pts.length === 1) {
            ctx.beginPath();
            ctx.arc(pts[0][0], pts[0][1], 3.5, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      const paint = () => {
        ctx.clearRect(0, 0, SIZE, SIZE);
        /* dashed quadrant guides */
        ctx.save();
        ctx.strokeStyle = cssVar('--rule', '#AFC0B2');
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(SIZE / 2, 12); ctx.lineTo(SIZE / 2, SIZE - 12);
        ctx.moveTo(12, SIZE / 2); ctx.lineTo(SIZE - 12, SIZE / 2);
        ctx.stroke();
        ctx.restore();

        /* faint guide rendered directly from STROKES unless From memory is active */
        if (!fromMemory) {
          ctx.save();
          ctx.globalAlpha = 0.22;
          if (paths && typeof Path2D !== 'undefined') {
            ctx.translate(PAD, PAD);
            ctx.scale(SC, SC);
            ctx.strokeStyle = cssVar('--ink', '#1B221E');
            ctx.lineWidth = 6.5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (const d of paths) ctx.stroke(new Path2D(d));
          } else {
            ctx.fillStyle = cssVar('--ink', '#1B221E');
            ctx.font = `190px ${cssVar('--kana', 'sans-serif')}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(glyph, SIZE / 2, SIZE / 2 + 12);
          }
          ctx.restore();
        }
        drawUserStrokes();
      };

      this.activeRepaint = () => { if (document.body.contains(cv)) paint(); };
      if (!this.themeBound && window.KanaTheme) {
        this.themeBound = true;
        window.KanaTheme.onChange(() => { if (this.activeRepaint) this.activeRepaint(); });
      }

      paint();
      syncUndo();
      if (refStrokes.length) {
        setFeedback('', `0/${refStrokes.length} ${refStrokes.length === 1 ? 'stroke' : 'strokes'} — draw stroke 1`);
      }

      const pos = (e) => {
        const r = cv.getBoundingClientRect();
        return [(e.clientX - r.left) * SIZE / r.width, (e.clientY - r.top) * SIZE / r.height];
      };
      cv.addEventListener('pointerdown', (e) => {
        if (drawing) return;
        drawing = true;
        activePtr = e.pointerId;
        cv.setPointerCapture(e.pointerId);
        const pt = pos(e);
        activeStroke = [pt];
        userStrokes.push(activeStroke);
        syncUndo();
        ctx.save();
        ctx.fillStyle = cssVar('--shu', '#BE3A22');
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = cssVar('--shu', '#BE3A22');
        ctx.beginPath();
        ctx.moveTo(pt[0], pt[1]);
        e.preventDefault();
      });
      cv.addEventListener('pointermove', (e) => {
        if (!drawing || !activeStroke || e.pointerId !== activePtr) return;
        const pt = pos(e);
        activeStroke.push(pt);
        ctx.lineTo(pt[0], pt[1]);
        ctx.stroke();
      });
      const finishStroke = (e) => {
        if (!drawing || !activeStroke || e.pointerId !== activePtr) return;
        const idx = userStrokes.length - 1;
        const pts = activeStroke;
        drawing = false;
        activePtr = null;
        activeStroke = null;
        const res = scoreStroke(idx, pts);
        strokeEval[idx] = res;
        setFeedback(res.cls, res.msg);
        syncUndo();
      };
      cv.addEventListener('pointerup', finishStroke);
      cv.addEventListener('pointercancel', finishStroke);
      cv.style.touchAction = 'none';

      memBtn.onclick = () => {
        fromMemory = !fromMemory;
        memBtn.setAttribute('aria-pressed', String(fromMemory));
        paint();
      };
      undoBtn.onclick = () => {
        if (!userStrokes.length) return;
        userStrokes.pop();
        strokeEval.pop();
        syncUndo();
        paint();
        if (strokeEval.length) {
          const prev = strokeEval[strokeEval.length - 1];
          setFeedback(prev.cls, prev.msg);
        } else if (refStrokes.length) {
          setFeedback('', `0/${refStrokes.length} ${refStrokes.length === 1 ? 'stroke' : 'strokes'} — draw stroke 1`);
        } else {
          setFeedback('', '');
        }
      };
      document.getElementById('trace-clear').onclick = () => {
        drawing = false;
        activePtr = null;
        activeStroke = null;
        userStrokes.length = 0;
        strokeEval.length = 0;
        syncUndo();
        paint();
        if (refStrokes.length) {
          setFeedback('', `0/${refStrokes.length} ${refStrokes.length === 1 ? 'stroke' : 'strokes'} — draw stroke 1`);
        } else {
          setFeedback('', '');
        }
      };
      document.getElementById('trace-close').onclick = () => {
        this.activeRepaint = null;
        host.innerHTML = '';
        const target = (triggerBtn && document.body.contains(triggerBtn))
          ? triggerBtn
          : detail.querySelector(`[data-trace="${glyph}"]`) || detail.querySelector('[data-trace]');
        if (target) target.focus({ preventScroll: true });
      };
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      host.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
    },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-trace]');
    if (b) Trace.open(b.dataset.trace, b);
  });

  /* ---- build a deck as you go: a character, or one of its example words ---- */
  document.addEventListener('click', (e) => {
    const ch = e.target.closest('[data-add-char]');
    if (ch) return DeckMenu.open(ch, { ref: ch.dataset.addChar }, { reserved: GUIDE_RESERVED_DECKS });
    const w = e.target.closest('[data-add-word]');
    if (w) DeckMenu.open(w, { card: { f: w.dataset.addWord, r: w.dataset.addWord, m: w.dataset.mean } }, { reserved: GUIDE_RESERVED_DECKS });
  });

  /* one aligned card per script: strokes · shape drawing · mnemonic text */
  function scriptCard(c, s) {
    const glyph = s === 'h' ? c.h : c.k;
    const note = HAND_NOTE[glyph] ? `<p class="handnote">${HAND_NOTE[glyph]}</p>` : '';
    return `<div class="mnem scriptcard${s === 'k' ? ' k' : ''}">
      <h3 class="card-kicker">${s === 'h' ? 'Hiragana' : 'Katakana'} <span lang="ja">${glyph}</span></h3>
      <div class="scriptrow">
        <div class="strokebox">${strokeSVG(glyph, s === 'h' ? 'var(--hira)' : 'var(--kata)')}
          <div class="strokebtns"><button type="button" data-anim>▶ draw</button><button type="button" data-trace="${glyph}">✎ trace</button><button type="button" data-add-char="${s === 'h' ? 'hg-' : 'kt-'}${glyph}" title="Add this character to a deck of your own">＋ deck</button></div>
        </div>
        ${shapeSVG(c, s)}
        <p class="mnemtext">${s === 'h' ? c.mh : c.mk}</p>
      </div>
      ${note}
    </div>`;
  }

  /* drawn mnemonic: the glyph with the memory image sketched over it */
  function shapeSVG(c, script) {
    const glyph = script === 'h' ? c.h : c.k;
    const s = typeof SHAPES !== 'undefined' && SHAPES[c.r]?.[script];
    /* drawn from the stroke data, not the font, so the sketch (authored on
       the same 109-unit grid) lines up whatever typeface is in use */
    const strokes = typeof STROKES !== 'undefined' && STROKES[glyph];
    if (!s || !strokes) return '';
    const col = script === 'h' ? 'var(--hira)' : 'var(--kata)';
    return `<svg class="shape" viewBox="-7 -7 123 123" aria-hidden="true">
      <g fill="none" stroke="${col}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">
        ${strokes.map((d) => `<path d="${d}"/>`).join('')}
      </g>
      <g fill="none" stroke="var(--shu)" stroke-width="2.2" stroke-linecap="round"
        stroke-linejoin="round" opacity=".62">${s}</g>
    </svg>`;
  }

  function renderDetail() {
    const c = current;
    const showH = mode !== 'kata', showK = mode !== 'hira';
    const glyph = showH ? c.h : c.k;
    const col = showH ? 'var(--hira)' : 'var(--kata)';
    detail.innerHTML = `
      <div class="sq bigcell"><span lang="ja" style="color:${col}">${glyph}</span></div>
      <div>
        <div class="romaji-row">
          <h2 id="detail-title" class="romaji-big" tabindex="-1">${c.d}</h2>
          <button class="speak" type="button" data-play="${c.r}" aria-label="Play ${c.r}">${SPK}</button>
          <button class="speak mic" type="button" data-rec="${c.r}" aria-pressed="false" title="Record yourself, then compare" aria-label="Record yourself">●</button>
          <button class="speak" type="button" data-rec-play="${c.r}" title="Your take, then the native clip" aria-label="Play your recording then the native clip" hidden>you→native</button>
          <a class="human" href="https://forvo.com/word/${encodeURIComponent(c.h)}/#ja" target="_blank" rel="noopener noreferrer">native speakers ↗</a>
        </div>
        <p class="sound">${c.s || 'regular — consonant + vowel, one even beat'}</p>
        <div class="pair">
          <span class="chip h"><em>hiragana</em><b lang="ja">${c.h}</b></span>
          <span class="chip k"><em>katakana</em><b lang="ja">${c.k}</b></span>
        </div>
        ${showH ? scriptCard(c, 'h') : ''}
        ${showK ? scriptCard(c, 'k') : ''}
        <div id="trace-host"></div>
        ${(WORDS[c.r] || []).length ? `<div class="words"><h3 class="card-kicker">In the wild</h3>${WORDS[c.r].map((w) =>
          `<span class="wordpair"><button type="button" class="word" data-play-word="${w[0]}"><b lang="ja">${w[0]}</b> ${w[1]} <em>${w[2]}</em></button><button type="button" class="wordadd" data-add-word="${w[0]}" data-mean="${w[2]}" title="Add to a deck" aria-label="Add ${w[0]} to a deck">＋</button></span>`).join('')}</div>` : ''}
      </div>`;
  }

  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      store.setRaw(GUIDE_MODE_KEY, mode);
      syncModeButtons();
      buildGrid();
      renderDetail();
    });
  });

  /* ---- tricky look-alikes: clickable glyphs open the character modal ---- */
  const trickyHost = document.getElementById('tricky-cards');
  if (trickyHost) {
    trickyHost.innerHTML = TRICKY.map((t) => `
      <div class="tcard">
        <div class="glyphs">${t.g.map((g, i) => {
          const entry = flat.find((c) => c.h === g || c.k === g);
          const scriptCls = entry && g === entry.k ? 'gk' : 'gh';
          const rom = entry ? entry.r : '';
          return `<button type="button" class="tglyph ${scriptCls}" data-open-char="${rom}" aria-label="${t.l[i]} — open character detail"><span lang="ja">${g}</span><i>${t.l[i]}</i></button>`;
        }).join('')}</div>
        <p>${t.p}</p>
      </div>`).join('');
    trickyHost.addEventListener('click', (e) => {
      const b = e.target.closest('[data-open-char]');
      if (!b || !b.dataset.openChar) return;
      const f = flat.find((x) => x.r === b.dataset.openChar);
      if (!f) return;
      current = f;
      setPanel('chart', true);
      buildGrid();
      renderDetail();
      openDetail();
      play(f.r);
    });
  }

  /* ---- HVPT listening drills (#pron): minimal pairs + active pitch accent ---- */
  let activePronDrill = 'pairs';
  const voiceName = (v) => (v === 'm' ? 'Keita' : 'Nanami');
  const rateTag = (r) => `${Number(r).toFixed(Math.abs(r * 10 - Math.round(r * 10)) < 1e-6 ? 1 : 2)}×`;

  /* ---- minimal-pair listening drill: length is the only difference (HVPT) ---- */
  /* PAIRS (the word list) lives in js/guide-words.js so tools/gen_texts.js
     picks the words up for audio generation. */
  const PAIR_RATES = [0.8, 1.0, 1.2];
  const Pairs = {
    pair: null, answer: null, lastPair: null, lastAnswer: null,
    voice: 'f', rate: 1.0, right: 0, seen: 0, timer: 0,
    els: {
      choices: document.getElementById('pair-choices'),
      verdict: document.getElementById('pair-verdict'),
      play: document.getElementById('pair-play'),
      score: document.getElementById('pair-score'),
      vary: document.getElementById('pair-vary'),
    },
    stop() { clearTimeout(this.timer); this.timer = 0; },
    next() {
      activePronDrill = 'pairs';
      PitchDrill.stop();
      this.stop();
      const pool = PAIRS.length > 1 ? PAIRS.filter((p) => p !== this.lastPair) : PAIRS;
      this.pair = pool[Math.floor(Math.random() * pool.length)];
      this.answer = this.pair[Math.floor(Math.random() * 2)];
      this.lastPair = this.pair;
      this.lastAnswer = this.answer;
      this.voice = Math.random() < 0.5 ? 'f' : 'm';
      this.rate = this.els.vary?.checked
        ? PAIR_RATES[Math.floor(Math.random() * PAIR_RATES.length)]
        : (slowAudio ? 0.75 : 1.0);
      this.els.choices.innerHTML = this.pair.map((w, i) =>
        `<button type="button" data-pair="${i}"><b lang="ja">${w[0]}</b> ${w[1]} <em>${w[2]}</em></button>`).join('');
      this.els.verdict.textContent = '';
      this.els.play.textContent = '▶ replay';
      playWord(this.answer[0], this.els.play, { voice: this.voice, rate: this.rate });
    },
    guess(i) {
      activePronDrill = 'pairs';
      if (!this.pair) {
        /* after answering, tapping either word plays it in the same voice/speed to compare */
        if (this.lastPair && this.lastPair[i]) {
          this.stop();
          const btn = this.els.choices.querySelector(`[data-pair="${i}"]`);
          playWord(this.lastPair[i][0], btn, { voice: this.voice, rate: this.rate });
        }
        return;
      }
      const ok = this.pair[i] === this.answer;
      const ansIdx = this.pair.indexOf(this.answer);
      this.seen++;
      if (ok) this.right++;
      const btns = this.els.choices.querySelectorAll('[data-pair]');
      if (btns[ansIdx]) btns[ansIdx].classList.add('is-right');
      if (!ok && btns[i]) btns[i].classList.add('is-wrong');
      const meta = `<span class="pair-meta">${voiceName(this.voice)} · ${rateTag(this.rate)}</span>`;
      this.els.verdict.innerHTML = ok
        ? `<span class="ok"><span lang="ja">正解</span> — it was <b lang="ja">${this.answer[0]}</b> (${this.answer[1]})</span>${meta}`
        : `<span class="no">It was <b lang="ja">${this.answer[0]}</b> (${this.answer[1]}) — tap either word to compare</span>${meta}`;
      this.els.score.textContent = `${this.right} / ${this.seen}`;
      this.els.play.textContent = '▶ next pair';
      this.pair = null;
      this.stop();
      this.timer = setTimeout(() => this.next(), ok ? 1500 : 3400);
    },
    replay() {
      activePronDrill = 'pairs';
      if (!this.pair) this.stop();
      const target = this.pair ? this.answer : this.lastAnswer;
      if (target) playWord(target[0], this.els.play, { voice: this.voice, rate: this.rate });
      else this.next();
    },
  };

  /* ---- active pitch accent ear-trainer (HVPT, Shport 2015/2016) ---- */
  /* Every word is verified against both PITCH (js/pitch-data.js) and tools/texts.json,
     with unambiguous single-pattern Tokyo accent (10 Head-high, 10 Mid-high, 10 Flat).
     Optional 5th element = true for nouns (only nouns display the ghost particle が). */
  const PITCH_CURATED = [
    /* Head-high (1) — atamadaka: H↓L L… */
    ['p:きょう', 'きょう', 'kyou', 'today', true],
    ['k:駅', 'えき', 'eki', 'station', true],
    ['k:出口', 'でぐち', 'deguchi', 'exit', true],
    ['p:ビール', 'ビール', 'biiru', 'beer', true],
    ['p:ホテル', 'ホテル', 'hoteru', 'hotel', true],
    ['p:タクシー', 'タクシー', 'takushii', 'taxi', true],
    ['p:トイレ', 'トイレ', 'toire', 'restroom', true],
    ['p:スーパー', 'スーパー', 'suupaa', 'supermarket', true],
    ['p:どうぞ', 'どうぞ', 'douzo', 'please / go ahead'],
    ['p:カード', 'カード', 'kaado', 'card', true],
    /* Mid-high (2+) — nakadaka (internal drop): L H↓L… */
    ['p:たかい', 'たかい', 'takai', 'expensive / tall'],
    ['p:やすい', 'やすい', 'yasui', 'cheap'],
    ['p:すごい', 'すごい', 'sugoi', 'amazing'],
    ['p:はやい', 'はやい', 'hayai', 'fast / early'],
    ['p:ふるい', 'ふるい', 'furui', 'old'],
    ['p:コーヒー', 'コーヒー', 'koohii', 'coffee', true],
    ['p:おおきい', 'おおきい', 'ookii', 'big'],
    ['p:ちいさい', 'ちいさい', 'chiisai', 'small'],
    ['p:かわいい', 'かわいい', 'kawaii', 'cute'],
    ['p:たべます', 'たべます', 'tabemasu', 'eat'],
    /* Flat / Heiban (0) — unaccented: L H H… (no drop) */
    ['k:水', 'みず', 'mizu', 'water', true],
    ['p:みぎ', 'みぎ', 'migi', 'right', true],
    ['p:ひだり', 'ひだり', 'hidari', 'left', true],
    ['p:おはよう', 'おはよう', 'ohayou', 'good morning'],
    ['p:コンビニ', 'コンビニ', 'konbini', 'convenience store', true],
    ['p:パソコン', 'パソコン', 'pasokon', 'PC / laptop', true],
    ['p:スマホ', 'スマホ', 'sumaho', 'smartphone', true],
    ['p:かんたん', 'かんたん', 'kantan', 'easy'],
    ['k:入口', 'いりぐち', 'iriguchi', 'entrance', true],
    ['k:銀行', 'ぎんこう', 'ginkou', 'bank', true],
  ];
  const PITCH_RATES = [0.85, 1.0, 1.15];
  const PITCH_LABELS = {
    head: 'Head-high (1)',
    mid: 'Mid-high (2+)',
    flat: 'Flat / Heiban (0)',
  };

  function splitMorae(kana) {
    const out = [];
    for (const ch of kana) {
      if (/[ゃゅょャュョぁぃぅぇぉァィゥェォ]/.test(ch) && out.length) out[out.length - 1] += ch;
      else out.push(ch);
    }
    return out;
  }

  function renderPitchContour(item) {
    const ms = splitMorae(item.kana);
    const acc = item.acc;
    const boxes = ms.map((m, idx) => {
      const pos = idx + 1;
      const hi = acc === 0 ? pos > 1 : (acc === 1 ? pos === 1 : (pos > 1 && pos <= acc));
      const drop = acc > 0 && pos === acc;
      const rise = acc !== 1 && pos === 2;
      return `<span class="pmora ${hi ? 'is-h' : 'is-l'}${drop ? ' is-drop' : ''}${rise ? ' is-rise' : ''}" aria-hidden="true">` +
        `<span class="pmora-ch" lang="ja">${m}${drop ? '<i class="pmora-down" aria-hidden="true">↓</i>' : ''}</span>` +
        `<span class="pmora-hl">${hi ? 'H' : 'L'}</span></span>`;
    });
    /* show ghost particle (が) on nouns so flat vs tail-drop is unmistakably clear */
    if (item.noun) {
      const partHi = acc === 0;
      boxes.push(`<span class="pmora is-part ${partHi ? 'is-h' : 'is-l'}" aria-hidden="true">` +
        `<span class="pmora-ch" lang="ja">(が)</span><span class="pmora-hl">${partHi ? 'H' : 'L'}</span></span>`);
    }
    return `<div class="pitch-morae" role="img" aria-label="Pitch contour for ${item.kana}: ${PITCH_LABELS[item.cat]}">${boxes.join('')}</div>` +
      `<div class="pitch-word"><b lang="ja">${item.kana}</b> <span>${item.rom}</span> — <em>${item.mean}</em></div>`;
  }

  const PITCH_POOL = PITCH_CURATED
    .filter(([id]) => typeof PITCH !== 'undefined' && Array.isArray(PITCH[id]) && PITCH[id].length)
    .map(([id, kana, rom, mean, noun]) => {
      const acc = PITCH[id][0];
      const cat = acc === 0 ? 'flat' : acc === 1 ? 'head' : 'mid';
      return { id, kana, rom, mean, acc, cat, noun: !!noun };
    });

  const PitchDrill = {
    item: null, lastItem: null, voice: 'f', rate: 1.0, right: 0, seen: 0, timer: 0,
    els: {
      choices: document.getElementById('pitch-choices'),
      contour: document.getElementById('pitch-contour'),
      verdict: document.getElementById('pitch-verdict'),
      play: document.getElementById('pitch-play'),
      score: document.getElementById('pitch-score'),
    },
    stop() { clearTimeout(this.timer); this.timer = 0; },
    clearMarks() {
      this.els.choices?.querySelectorAll('[data-pitch]').forEach((b) =>
        b.classList.remove('is-right', 'is-wrong'));
    },
    next() {
      if (!PITCH_POOL.length) return;
      activePronDrill = 'pitch';
      Pairs.stop();
      this.stop();
      const pool = PITCH_POOL.length > 1 ? PITCH_POOL.filter((x) => x !== this.lastItem) : PITCH_POOL;
      this.item = pool[Math.floor(Math.random() * pool.length)];
      this.lastItem = this.item;
      this.voice = Math.random() < 0.5 ? 'f' : 'm';
      this.rate = PITCH_RATES[Math.floor(Math.random() * PITCH_RATES.length)];
      this.clearMarks();
      if (this.els.contour) this.els.contour.innerHTML = '';
      if (this.els.verdict) this.els.verdict.textContent = '';
      if (this.els.play) this.els.play.textContent = '▶ replay';
      playWord(this.item.kana, this.els.play, { voice: this.voice, rate: this.rate });
    },
    guess(cat) {
      activePronDrill = 'pitch';
      if (!this.item) {
        if (this.lastItem) this.replay();
        else this.next();
        return;
      }
      const cur = this.item;
      const ok = cur.cat === cat;
      this.seen++;
      if (ok) this.right++;
      this.clearMarks();
      const rightBtn = this.els.choices?.querySelector(`[data-pitch="${cur.cat}"]`);
      const pickedBtn = this.els.choices?.querySelector(`[data-pitch="${cat}"]`);
      if (rightBtn) rightBtn.classList.add('is-right');
      if (!ok && pickedBtn) pickedBtn.classList.add('is-wrong');
      if (this.els.contour) this.els.contour.innerHTML = renderPitchContour(cur);
      const meta = `<span class="pair-meta">${voiceName(this.voice)} · ${rateTag(this.rate)}</span>`;
      const accDesc = cur.acc === 0 ? 'flat [0]' : `drops after mora ${cur.acc} [${cur.acc}]`;
      if (this.els.verdict) {
        this.els.verdict.innerHTML = ok
          ? `<span class="ok"><span lang="ja">正解</span> — ${PITCH_LABELS[cur.cat]} (${accDesc})</span>${meta}`
          : `<span class="no">It's ${PITCH_LABELS[cur.cat]} (${accDesc})</span>${meta}`;
      }
      if (this.els.score) this.els.score.textContent = `${this.right} / ${this.seen}`;
      if (this.els.play) this.els.play.textContent = '▶ next word';
      this.item = null;
      this.stop();
      this.timer = setTimeout(() => this.next(), ok ? 2000 : 3800);
    },
    replay() {
      activePronDrill = 'pitch';
      if (!this.item) this.stop();
      const target = this.item || this.lastItem;
      if (target) playWord(target.kana, this.els.play, { voice: this.voice, rate: this.rate });
      else this.next();
    },
  };

  if (Pairs.els.play) {
    Pairs.els.play.addEventListener('click', () => {
      if (Pairs.pair) Pairs.replay();
      else Pairs.next();
    });
    Pairs.els.choices.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pair]');
      if (b) Pairs.guess(+b.dataset.pair);
    });
  }
  if (PitchDrill.els.play) {
    PitchDrill.els.play.addEventListener('click', () => {
      if (PitchDrill.item) PitchDrill.replay();
      else PitchDrill.next();
    });
    PitchDrill.els.choices.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pitch]');
      if (b) PitchDrill.guess(b.dataset.pitch);
    });
  }
  if (Pairs.els.play || PitchDrill.els.play) {
    document.addEventListener('keydown', (e) => {
      if (panel !== 'pron' || detailModal?.open) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input:not([type="checkbox"]):not([type="radio"]), select, textarea')) return;
      const inPitch = !!e.target.closest?.('#pitch-drill');
      const inPair = !!e.target.closest?.('#pair-drill');
      const usePitch = inPitch || (!inPair && activePronDrill === 'pitch');
      if (usePitch) {
        if (e.key === 'r' || e.key === 'R') { e.preventDefault(); PitchDrill.replay(); }
        else if (PitchDrill.item || PitchDrill.lastItem) {
          if (e.key === '1') { e.preventDefault(); PitchDrill.guess('head'); }
          else if (e.key === '2') { e.preventDefault(); PitchDrill.guess('mid'); }
          else if (e.key === '3') { e.preventDefault(); PitchDrill.guess('flat'); }
        }
        return;
      }
      if (e.key === '1' && (Pairs.pair || Pairs.lastPair)) { e.preventDefault(); Pairs.guess(0); }
      else if (e.key === '2' && (Pairs.pair || Pairs.lastPair)) { e.preventDefault(); Pairs.guess(1); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); Pairs.replay(); }
    });
  }

  /* ---- panels: one section at a time instead of a 9,000px scroll ---- */
  const PANELS = ['chart', 'tricky', 'rules', 'grammar', 'pron', 'drill-sec', 'plan'];
  let panel = 'chart';
  { const s = store.getRaw(KEYS.guidePanel); if (PANELS.includes(s)) panel = s; }

  /* The panel ids double as URL hashes, and a browser scrolls to a hash's
     target on load — straight past the site header. So the hash is written
     as #/id, which matches no element; the bare form from older links is
     still read, and scroll is reset on load only when a bare hash scrolled it. */
  const panelFromHash = () => location.hash.replace(/^#\/?/, '');
  const hadBarePanelHash = /^#[a-z-]+$/i.test(location.hash) && PANELS.includes(location.hash.slice(1));
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (hadBarePanelHash) {
    window.addEventListener('load', () => window.scrollTo({ top: 0, behavior: 'instant' }));
  }

  function setPanel(id, updateHash = true, push = false) {
    if (!PANELS.includes(id)) return;
    if (detailModal?.open) detailModal.close();
    stopAudio();
    if (panel === 'pron' && id !== 'pron') { Pairs.stop(); PitchDrill.stop(); }
    if (panel === 'grammar' && id !== 'grammar' && typeof Conj !== 'undefined') Conj.stop();
    panel = id;
    store.setRaw(KEYS.guidePanel, id);
    PANELS.forEach((p) => { document.getElementById(p).hidden = p !== id; });
    document.body.dataset.panel = id;
    document.querySelectorAll('.jumpnav a[href^="#"]').forEach((a) => {
      const t = a.getAttribute('href').slice(1);
      if (!PANELS.includes(t)) return;
      a.setAttribute('aria-current', String(t === id));
      /* on phones the strip scrolls sideways — bring the active chip into view */
      if (t === id && a.scrollIntoView) a.scrollIntoView({ block: 'nearest', inline: 'center' });
    });
    if (updateHash) {
      const targetHash = '#/' + id;
      if (location.hash !== targetHash) {
        if (push) history.pushState(null, '', targetHash);
        else history.replaceState(null, '', targetHash);
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  document.querySelector('.jumpnav').addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(1);
    if (PANELS.includes(id)) { e.preventDefault(); setPanel(id, true, true); }
  });

  /* handle in-body cross-panel links like <a href="#/plan"> */
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(2);
    if (PANELS.includes(id)) { e.preventDefault(); setPanel(id, true, true); }
  });

  /* deep link from the trainer: guide.html#c=<romaji> opens that character */
  function applyCharHash() {
    const m = location.hash.match(/^#c=([a-z]+)/);
    if (!m) return false;
    const f = flat.find((x) => x.r === m[1]);
    if (!f) return false;
    current = f;
    setPanel('chart', false);
    buildGrid();
    renderDetail();
    openDetail(false);
    return true;
  }

  function syncFromLocation() {
    if (applyCharHash()) return;
    const id = panelFromHash();
    if (PANELS.includes(id)) {
      if (detailModal?.open) detailModal.close();
      if (id !== panel) setPanel(id, false);
    }
  }
  window.addEventListener('hashchange', syncFromLocation);
  window.addEventListener('popstate', syncFromLocation);
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === KEYS.progress) buildGrid();
    if (e.key === null || e.key === KEYS.voice || e.key === KEYS.audio) syncAudioButtons();
    if (e.key === null || e.key === GUIDE_MODE_KEY) {
      const savedMode = store.getRaw(GUIDE_MODE_KEY);
      mode = (savedMode === 'hira' || savedMode === 'kata') ? savedMode : 'both';
      syncModeButtons();
      buildGrid();
      renderDetail();
    }
  });

  document.querySelectorAll('.jp,.ex,.beat,table.mini:not(.mini-en) td:first-child,h1 .jp').forEach((e) => e.setAttribute('lang', 'ja'));

  buildGrid();
  renderDetail();
  {
    const initial = panelFromHash();
    if (!applyCharHash()) setPanel(PANELS.includes(initial) ? initial : panel, PANELS.includes(initial), false);
  }
})();
