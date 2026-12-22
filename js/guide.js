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
  function speakText(text, btn) {
    if (!window.speechSynthesis || !text) return false;
    stopAudio();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.rate = slowAudio ? 0.6 : 0.85;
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
  function playFile(url, btn, seq) {
    return new Promise((res) => {
      if (seq !== playSeq) return res('abort');
      try { audioEl.pause(); } catch {}
      audioEl.src = url;
      audioEl.playbackRate = slowAudio ? 0.75 : 1;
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
  async function playDirs(text, btn) {
    stopAudio();
    const seq = playSeq;
    for (const dir of voiceDirs(true)) {
      const status = await playFile(dir + encodeURIComponent(text) + '.mp3', btn, seq);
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
  async function playWord(text, btn) {
    const status = await playDirs(text, btn);
    if (status !== 'fail') return;
    if (!speakText(text, btn)) warnAudio();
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

  /* ---- tracing canvas: draw over a faint KanjiVG stroke template ---- */
  const Trace = {
    activeRepaint: null,
    themeBound: false,
    open(glyph, triggerBtn) {
      const host = document.getElementById('trace-host');
      if (!host) return;
      host.innerHTML = `<div class="tracebox">
        <canvas id="trace-cv" width="240" height="240" role="img" aria-label="Tracing pad for ${glyph}"></canvas>
        <div class="tracebtns">
          <button type="button" id="trace-clear">clear</button>
          <button type="button" id="trace-close">done</button>
        </div></div>`;
      const cv = document.getElementById('trace-cv');
      const ctx = cv.getContext('2d');
      const SIZE = 240;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      cv.width = SIZE * dpr;
      cv.height = SIZE * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const userStrokes = [];
      let activeStroke = null;
      let drawing = false;

      const cssVar = (name, fallback = '') => getComputedStyle(document.body).getPropertyValue(name).trim() || fallback;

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

        /* faint guide rendered directly from STROKES so handwritten shapes match */
        const paths = typeof STROKES !== 'undefined' && STROKES[glyph];
        ctx.save();
        ctx.globalAlpha = 0.22;
        if (paths && typeof Path2D !== 'undefined') {
          const pad = 22;
          const sc = (SIZE - pad * 2) / 109;
          ctx.translate(pad, pad);
          ctx.scale(sc, sc);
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
        drawUserStrokes();
      };

      this.activeRepaint = () => { if (document.body.contains(cv)) paint(); };
      if (!this.themeBound && window.KanaTheme) {
        this.themeBound = true;
        window.KanaTheme.onChange(() => { if (this.activeRepaint) this.activeRepaint(); });
      }

      paint();

      const pos = (e) => {
        const r = cv.getBoundingClientRect();
        return [(e.clientX - r.left) * SIZE / r.width, (e.clientY - r.top) * SIZE / r.height];
      };
      cv.addEventListener('pointerdown', (e) => {
        drawing = true;
        cv.setPointerCapture(e.pointerId);
        const pt = pos(e);
        activeStroke = [pt];
        userStrokes.push(activeStroke);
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
        if (!drawing || !activeStroke) return;
        const pt = pos(e);
        activeStroke.push(pt);
        ctx.lineTo(pt[0], pt[1]);
        ctx.stroke();
      });
      const finishStroke = () => { drawing = false; activeStroke = null; };
      cv.addEventListener('pointerup', finishStroke);
      cv.addEventListener('pointercancel', finishStroke);
      cv.style.touchAction = 'none';

      document.getElementById('trace-clear').onclick = () => {
        userStrokes.length = 0;
        paint();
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

  /* ---- minimal-pair listening drill: length is the only difference ---- */
  /* PAIRS (the word list) lives in js/guide-words.js so tools/gen_texts.js
     picks the words up for audio generation. */
  const Pairs = {
    pair: null, answer: null, lastPair: null, lastAnswer: null, right: 0, seen: 0, timer: 0,
    els: {
      choices: document.getElementById('pair-choices'),
      verdict: document.getElementById('pair-verdict'),
      play: document.getElementById('pair-play'),
      score: document.getElementById('pair-score'),
    },
    stop() { clearTimeout(this.timer); this.timer = 0; },
    next() {
      this.stop();
      const pool = PAIRS.length > 1 ? PAIRS.filter((p) => p !== this.lastPair) : PAIRS;
      this.pair = pool[Math.floor(Math.random() * pool.length)];
      this.answer = this.pair[Math.floor(Math.random() * 2)];
      this.lastPair = this.pair;
      this.lastAnswer = this.answer;
      this.els.choices.innerHTML = this.pair.map((w, i) =>
        `<button type="button" data-pair="${i}"><b lang="ja">${w[0]}</b> ${w[1]} <em>${w[2]}</em></button>`).join('');
      this.els.verdict.textContent = '';
      this.els.play.textContent = '▶ replay';
      playWord(this.answer[0], this.els.play);
    },
    guess(i) {
      if (!this.pair) {
        /* after answering, tapping either word plays it so learners can compare */
        if (this.lastPair && this.lastPair[i]) {
          this.stop();
          const btn = this.els.choices.querySelector(`[data-pair="${i}"]`);
          playWord(this.lastPair[i][0], btn);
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
      this.els.verdict.innerHTML = ok
        ? `<span class="ok"><span lang="ja">正解</span> — it was <b lang="ja">${this.answer[0]}</b> (${this.answer[1]})</span>`
        : `<span class="no">It was <b lang="ja">${this.answer[0]}</b> (${this.answer[1]}) — tap either word to compare</span>`;
      this.els.score.textContent = `${this.right} / ${this.seen}`;
      this.els.play.textContent = '▶ next pair';
      this.pair = null;
      this.stop();
      this.timer = setTimeout(() => this.next(), ok ? 1400 : 3200);
    },
    replay() {
      const target = this.pair ? this.answer : this.lastAnswer;
      if (target) playWord(target[0], this.els.play);
      else this.next();
    },
  };
  if (Pairs.els.play) {
    Pairs.els.play.addEventListener('click', () => {
      if (Pairs.pair) playWord(Pairs.answer[0], Pairs.els.play);
      else Pairs.next();
    });
    Pairs.els.choices.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pair]');
      if (b) Pairs.guess(+b.dataset.pair);
    });
    document.addEventListener('keydown', (e) => {
      if (panel !== 'pron' || detailModal?.open) return;
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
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
    if (panel === 'pron' && id !== 'pron') Pairs.stop();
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
