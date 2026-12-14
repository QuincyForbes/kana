/* ---- audio: local neural-TTS clips (audio/ja/<kana>.mp3, ja-JP-NanamiNeural),
        with the browser's own Japanese voice as fallback ---- */

const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
let audioWarned = false;

/* global audio prefs: slow (0.75× files, slower TTS) and voice (f = Nanami,
   m = Keita), shared with the trainer through Prefs (js/store.js). */
let slowAudio = Prefs.slow();
const voicePref = Prefs.voice;
const voiceDirs = Prefs.voiceDirs;

const slowBtn = document.getElementById('slow-audio');
slowBtn.setAttribute('aria-pressed', String(slowAudio));
slowBtn.addEventListener('click', ()=>{
  slowAudio = !slowAudio;
  slowBtn.setAttribute('aria-pressed', String(slowAudio));
  Prefs.setSlow(slowAudio);
});
const voiceBtn = document.getElementById('voice-audio');
voiceBtn.setAttribute('aria-pressed', String(voicePref() === 'm'));
voiceBtn.addEventListener('click', ()=>{
  const m = voicePref() !== 'm';
  Prefs.setVoice(m ? 'm' : 'f');
  voiceBtn.setAttribute('aria-pressed', String(m));
});

function flash(btn, ms){
  if(!btn) return;
  btn.classList.add('on');
  setTimeout(()=>btn.classList.remove('on'), Math.max(180, ms));
}
function speakText(text, btn){
  if(!window.speechSynthesis || !text) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP'; u.rate = slowAudio ? 0.6 : 0.85;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
  flash(btn, 500);
  return true;
}
function speakFallback(key, btn){
  return speakText(ROM2KANA[key], btn);
}
function warnAudio(){
  if(audioWarned) return;
  audioWarned = true;
  const n = document.getElementById('audio-warn');
  if(n) n.hidden = false;
}
function playFile(url, btn){
  return new Promise(res=>{
    const a = new Audio(url);
    a.playbackRate = slowAudio ? 0.75 : 1;
    a.play().then(()=>{ flash(btn, 600); res(true); }).catch(()=>res(false));
  });
}
async function playDirs(text, btn){
  for(const dir of voiceDirs())
    if(await playFile(dir + encodeURIComponent(text) + '.mp3', btn)) return true;
  return false;
}
async function play(key, btn){
  const kana = ROM2KANA[key];
  if(kana && await playDirs(kana, btn)) return;
  if(!speakFallback(key, btn)) warnAudio();
}
async function playWord(text, btn){
  if(await playDirs(text, btn)) return;
  if(!speakText(text, btn)) warnAudio();
}

document.addEventListener('click', e=>{
  const el = e.target;
  const w = el && el.closest ? el.closest('[data-play-word]') : null;
  if(w){ playWord(w.dataset.playWord, w); return; }
  const r = el && el.closest ? el.closest('[data-rec]') : null;
  if(r){ Rec.toggle(r); return; }
  const rp = el && el.closest ? el.closest('[data-rec-play]') : null;
  if(rp){ Rec.compare(rp.dataset.recPlay, rp); return; }
  const t = el && el.closest ? el.closest('[data-play]') : null;
  if(t) play(t.dataset.play, t.classList.contains('speak') ? t : null);
});

/* ---- record & compare: your voice, then the native clip ---- */
const Rec = {
  mr: null, url: null, audio: null, gen: 0, starting: false,
  stop(discard = false){
    if(discard) this.gen++;
    try{ this.audio?.pause(); }catch{}
    this.audio = null;
    if(this.mr && this.mr.state !== 'inactive') this.mr.stop();
  },
  async toggle(btn){
    if(this.mr && this.mr.state === 'recording'){ this.stop(false); return; }
    if(this.starting) return;
    if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder){
      btn.disabled = true; btn.title = 'Recording is not supported in this browser'; return;
    }
    this.starting = true;
    const gen = ++this.gen;
    let stream;
    try{
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
    }catch{
      this.starting = false;
      btn.disabled = true; btn.title = 'Microphone permission was denied';
      return;
    }
    this.starting = false;
    if(gen !== this.gen){
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    const chunks = [];
    let mr;
    try{
      mr = new MediaRecorder(stream);
      this.mr = mr;
      mr.ondataavailable = e => { if(e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if(this.mr === mr) this.mr = null;
        btn.classList.remove('rec');
        if(gen !== this.gen || !chunks.length) return;
        if(this.url) URL.revokeObjectURL(this.url);
        this.url = URL.createObjectURL(new Blob(chunks, {type: mr.mimeType || 'audio/webm'}));
        const p = document.querySelector('[data-rec-play]');
        if(p) p.hidden = false;
      };
      mr.start();
      btn.classList.add('rec');
    }catch{
      stream.getTracks().forEach(t => t.stop());
      if(this.mr === mr) this.mr = null;
      btn.disabled = true; btn.title = 'Recording failed in this browser';
    }
  },
  compare(key, btn){
    if(!this.url) return;
    try{ this.audio?.pause(); }catch{}
    const mine = new Audio(this.url);
    this.audio = mine;
    mine.onended = () => { if(this.audio === mine) this.audio = null; play(key, btn); };
    mine.onerror = () => { if(this.audio === mine) this.audio = null; };
    mine.play().catch(()=>{});
    flash(btn, 400);
  },
};

const flat = [];
K.forEach(row => row.c.forEach(c => { if (c) flat.push(c); }));

let mode = 'both', current = flat[0];

/* ---- chart ---- */
const grid = document.getElementById('grid');
function buildGrid(){
  const prog = cleanProg(store.get(KEYS.progress)) || {};
  const known = r => r && r.b >= CONFIG.knownBox;
  const stateOf = c => {
    const h = prog['hg-'+c.h], k = prog['kt-'+c.k];
    if(known(h) && known(k)) return ' st-known';
    if(h || k) return ' st-learn';
    return '';
  };
  grid.innerHTML = '';
  grid.appendChild(Object.assign(document.createElement('div'),{className:'colhead'}));
  ['a','i','u','e','o'].forEach(v=>{
    const h=document.createElement('div'); h.className='colhead'; h.textContent=v; grid.appendChild(h);
  });
  K.forEach(row=>{
    const lab=document.createElement('div'); lab.className='rowlab'; lab.textContent=row.r; grid.appendChild(lab);
    row.c.forEach(c=>{
      if(!c){ grid.appendChild(Object.assign(document.createElement('div'),{className:'empty'})); return; }
      const b=document.createElement('button');
      b.className='sq k-cell' + stateOf(c); b.type='button';
      b.dataset.r = c.r;
      b.setAttribute('aria-current', c===current ? 'true':'false');
      b.setAttribute('aria-label', c.d);
      let inner='';
      if(mode==='both'||mode==='hira') inner+=`<span class="gh" lang="ja">${c.h}</span>`;
      if(mode==='both'||mode==='kata') inner+=`<span class="gk" lang="ja">${c.k}</span>`;
      inner+=`<span class="gr">${c.d}</span>`;
      b.innerHTML=inner;
      b.addEventListener('click',()=>{current=c;syncCurrent();renderDetail();openDetail();play(c.r);});
      grid.appendChild(b);
    });
  });
}
function syncCurrent(){
  grid.querySelectorAll('.k-cell').forEach(b =>
    b.setAttribute('aria-current', b.dataset.r === current.r ? 'true' : 'false'));
}

const detail=document.getElementById('detail');

/* the character detail opens as a modal over the chart — no scrolling */
const detailModal = document.getElementById('detail-modal');
function openDetail(){
  if(detailModal && !detailModal.open) detailModal.showModal();
}
function navDetail(d){
  DeckMenu.close();
  Rec.stop(true);
  const i = flat.indexOf(current);
  current = flat[(i + d + flat.length) % flat.length];
  syncCurrent(); renderDetail(); play(current.r);
}
if(detailModal){
  document.getElementById('detail-close').addEventListener('click', ()=>detailModal.close());
  document.getElementById('detail-prev').addEventListener('click', ()=>navDetail(-1));
  document.getElementById('detail-next').addEventListener('click', ()=>navDetail(1));
  document.addEventListener('keydown', e=>{
    if(!detailModal.open) return;
    if(e.target.closest?.('.deckmenu') || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if(e.key==='ArrowLeft'){ e.preventDefault(); navDetail(-1); }
    if(e.key==='ArrowRight'){ e.preventDefault(); navDetail(1); }
  });
  detailModal.addEventListener('click', e=>{
    if(e.target === detailModal) detailModal.close(); /* backdrop click */
  });
  detailModal.addEventListener('close', ()=>{
    Rec.stop(true);
    try{ speechSynthesis.cancel(); }catch{}
  });
}

/* ---- stroke order (KanjiVG data, js/strokes.js) ---- */
function strokeSVG(glyph, colorVar){
  const paths = typeof STROKES !== 'undefined' && STROKES[glyph];
  if(!paths) return '';
  /* every stroke light; numbered dots mark each stroke's start point */
  const marks = paths.map((d, i) => {
    const m = d.match(/^M\s*([\d.]+)[,\s]+([\d.]+)/i);
    if(!m) return '';
    return `<circle cx="${m[1]}" cy="${m[2]}" r="7" fill="var(--shu)" opacity=".85"/>
      <text x="${m[1]}" y="${+m[2] + 3.5}" text-anchor="middle" font-size="9" fill="var(--on-shu)" font-family="var(--body)">${i + 1}</text>`;
  }).join('');
  return `<svg class="strokes" viewBox="0 0 109 109" aria-label="Stroke order for ${glyph}">
    <g fill="none" stroke="${colorVar}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      ${paths.map(d => `<path class="st" d="${d}"/>`).join('')}
    </g>${marks}
  </svg>`;
}

/* animate: strokes draw themselves in order */
function animateStrokes(svg){
  const paths = svg.querySelectorAll('.st');
  let delay = 0;
  paths.forEach(p => {
    const len = p.getTotalLength();
    p.style.transition = 'none';
    p.style.strokeDasharray = len;
    p.style.strokeDashoffset = len;
    p.getBoundingClientRect(); /* flush */
    const dur = Math.max(0.35, len / 120);
    p.style.transition = `stroke-dashoffset ${dur}s ease ${delay}s`;
    p.style.strokeDashoffset = 0;
    delay += dur + 0.15;
  });
}
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-anim]');
  if(!b) return;
  const svg = b.closest('.strokebox')?.querySelector('.strokes');
  if(svg) animateStrokes(svg);
});

/* ---- tracing canvas: draw over a faint template ---- */
const Trace = {
  open(glyph){
    const host = document.getElementById('trace-host');
    if(!host) return;
    host.innerHTML = `<div class="tracebox">
      <canvas id="trace-cv" width="240" height="240"></canvas>
      <div class="tracebtns">
        <button type="button" id="trace-clear">clear</button>
        <button type="button" id="trace-close">done</button>
      </div></div>`;
    const cv = document.getElementById('trace-cv'), ctx = cv.getContext('2d');
    const paint = () => {
      ctx.clearRect(0, 0, 240, 240);
      ctx.save();
      ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--rule');
      ctx.setLineDash([5, 5]); ctx.lineWidth = 1; ctx.globalAlpha = .55;
      ctx.beginPath(); ctx.moveTo(120, 12); ctx.lineTo(120, 228); ctx.moveTo(12, 120); ctx.lineTo(228, 120); ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = .18;
      ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--ink');
      ctx.font = `190px ${getComputedStyle(document.body).getPropertyValue('--kana') || 'sans-serif'}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(glyph, 120, 132);
      ctx.restore();
    };
    paint();
    ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--shu');
    let drawing = false;
    const pos = (e) => {
      const r = cv.getBoundingClientRect();
      return [(e.clientX - r.left) * 240 / r.width, (e.clientY - r.top) * 240 / r.height];
    };
    cv.addEventListener('pointerdown', e => { drawing = true; cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); e.preventDefault(); });
    cv.addEventListener('pointermove', e => { if(drawing){ ctx.lineTo(...pos(e)); ctx.stroke(); } });
    cv.addEventListener('pointerup', () => drawing = false);
    cv.addEventListener('pointercancel', () => drawing = false);
    cv.style.touchAction = 'none';
    document.getElementById('trace-clear').onclick = () => {
      paint();
      ctx.lineWidth = 7; ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--shu');
    };
    document.getElementById('trace-close').onclick = () => { host.innerHTML = ''; };
  },
};
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-trace]');
  if(b) Trace.open(b.dataset.trace);
});

/* ---- build a deck as you go: a character, or one of its example words ---- */
document.addEventListener('click', e=>{
  const ch = e.target.closest('[data-add-char]');
  if(ch) return DeckMenu.open(ch, {ref: ch.dataset.addChar});
  const w = e.target.closest('[data-add-word]');
  if(w) DeckMenu.open(w, {card: {f: w.dataset.addWord, r: w.dataset.addWord, m: w.dataset.mean}});
});

/* one aligned card per script: strokes · shape drawing · mnemonic text */
function scriptCard(c, s){
  const glyph = s === 'h' ? c.h : c.k;
  return `<div class="mnem scriptcard${s === 'k' ? ' k' : ''}">
    <dt>${s === 'h' ? 'Hiragana' : 'Katakana'} <span lang="ja">${glyph}</span></dt>
    <div class="scriptrow">
      <div class="strokebox">${strokeSVG(glyph, s === 'h' ? 'var(--hira)' : 'var(--kata)')}
        <div class="strokebtns"><button type="button" data-anim>▶ draw</button><button type="button" data-trace="${glyph}">✎ trace</button><button type="button" data-add-char="${s === 'h' ? 'hg-' : 'kt-'}${glyph}" title="Add this character to a deck of your own">＋ deck</button></div>
      </div>
      ${shapeSVG(c, s)}
      <p class="mnemtext">${s === 'h' ? c.mh : c.mk}</p>
    </div>
  </div>`;
}

/* drawn mnemonic: the glyph with the memory image sketched over it */
function shapeSVG(c, script){
  const glyph = script==='h' ? c.h : c.k;
  const s = typeof SHAPES !== 'undefined' && SHAPES[c.r]?.[script];
  /* drawn from the stroke data, not the font, so the sketch (authored on
     the same 109-unit grid) lines up whatever typeface is in use */
  const strokes = typeof STROKES !== 'undefined' && STROKES[glyph];
  if(!s || !strokes) return '';
  const col = script==='h' ? 'var(--hira)' : 'var(--kata)';
  return `<svg class="shape" viewBox="-7 -7 123 123" aria-hidden="true">
    <g fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
      ${strokes.map(d => `<path d="${d}"/>`).join('')}
    </g>
    <g fill="none" stroke="var(--shu)" stroke-width="2.6" stroke-linecap="round"
      stroke-linejoin="round" opacity=".9">${s}</g>
  </svg>`;
}
function renderDetail(){
  const c=current;
  const showH = mode!=='kata', showK = mode!=='hira';
  const glyph = showH ? c.h : c.k;
  const col = showH ? 'var(--hira)' : 'var(--kata)';
  detail.innerHTML = `
    <div class="sq bigcell"><span lang="ja" style="color:${col}">${glyph}</span></div>
    <div>
      <div class="romaji-row">
        <p class="romaji-big">${c.d}</p>
        <button class="speak" type="button" data-play="${c.r}" aria-label="Play ${c.r}">${SPK}</button>
        <button class="speak mic" type="button" data-rec="${c.r}" title="Record yourself, then compare" aria-label="Record yourself">●</button>
        <button class="speak" type="button" data-rec-play="${c.r}" title="Your take, then the native clip" aria-label="Play your recording then the native clip" hidden>you→native</button>
        <a class="human" href="https://forvo.com/word/${encodeURIComponent(c.h)}/#ja" target="_blank" rel="noopener noreferrer">native speakers ↗</a>
      </div>
      <p class="sound">${c.s || 'regular — consonant + vowel, one even beat'}</p>
      <div class="pair">
        <span class="chip h"><em>hiragana</em><b lang="ja">${c.h}</b></span>
        <span class="chip k"><em>katakana</em><b lang="ja">${c.k}</b></span>
      </div>
      ${showH?scriptCard(c,'h'):''}
      ${showK?scriptCard(c,'k'):''}
      <div id="trace-host"></div>
      ${(WORDS[c.r]||[]).length?`<div class="words"><dt>In the wild</dt>${WORDS[c.r].map(w=>
        `<span class="wordpair"><button type="button" class="word" data-play-word="${w[0]}"><b lang="ja">${w[0]}</b> ${w[1]} <em>${w[2]}</em></button><button type="button" class="wordadd" data-add-word="${w[0]}" data-mean="${w[2]}" title="Add to a deck" aria-label="Add ${w[0]} to a deck">＋</button></span>`).join('')}</div>`:''}
    </div>`;
}

document.querySelectorAll('[data-mode]').forEach(btn=>{
  btn.addEventListener('click',()=>{
    mode=btn.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
    buildGrid(); renderDetail();
  });
});

/* ---- tricky ---- */
document.getElementById('tricky-cards').innerHTML = TRICKY.map(t=>`
  <div class="tcard">
    <div class="glyphs">${t.g.map((g,i)=>`<span lang="ja">${g}<i lang="en"> ${t.l[i]}</i></span>`).join('')}</div>
    <p>${t.p}</p>
  </div>`).join('');

/* ---- minimal-pair listening drill: length is the only difference ---- */
/* PAIRS (the word list) lives in js/guide-words.js so tools/gen_texts.js
   picks the words up for audio generation. */
const Pairs = {
  pair: null, answer: null, right: 0, seen: 0, timer: 0,
  els: { choices: document.getElementById('pair-choices'),
         verdict: document.getElementById('pair-verdict'),
         play: document.getElementById('pair-play'),
         score: document.getElementById('pair-score') },
  stop(){ clearTimeout(this.timer); this.timer = 0; },
  next(){
    this.stop();
    this.pair = PAIRS[Math.floor(Math.random()*PAIRS.length)];
    this.answer = this.pair[Math.floor(Math.random()*2)];
    this.els.choices.innerHTML = this.pair.map((w,i) =>
      `<button type="button" data-pair="${i}"><b lang="ja">${w[0]}</b> ${w[1]} <em>${w[2]}</em></button>`).join('');
    this.els.verdict.textContent = '';
    playWord(this.answer[0], this.els.play);
  },
  guess(i){
    if(!this.pair) return;
    const ok = this.pair[i] === this.answer;
    this.seen++; if(ok) this.right++;
    this.els.verdict.innerHTML = ok
      ? `<span class="ok">正解 — it was <b lang="ja">${this.answer[0]}</b> (${this.answer[1]})</span>`
      : `<span class="no">It was <b lang="ja">${this.answer[0]}</b> (${this.answer[1]}) — listen for the extra beat</span>`;
    this.els.score.textContent = `${this.right} / ${this.seen}`;
    this.pair = null;
    this.stop();
    this.timer = setTimeout(()=>this.next(), ok ? 1100 : 2400);
  },
};
if(Pairs.els.play){
  Pairs.els.play.addEventListener('click', ()=>{
    if(Pairs.pair) playWord(Pairs.answer[0], Pairs.els.play);
    else Pairs.next();
  });
  Pairs.els.choices.addEventListener('click', e=>{
    const b = e.target.closest('[data-pair]');
    if(b) Pairs.guess(+b.dataset.pair);
  });
}

/* ---- panels: one section at a time instead of a 9,000px scroll ---- */
const PANELS = ['chart','tricky','rules','grammar','pron','drill-sec','plan'];
let panel = 'chart';
{ const s = store.getRaw(KEYS.guidePanel); if(PANELS.includes(s)) panel = s; }

/* The panel ids double as URL hashes, and a browser scrolls to a hash's
   target on load — straight past the site header. So the hash is written
   as #/id, which matches no element; the bare form from older links is
   still read, and the page is put back at the top once it has loaded.    */
const panelFromHash = () => location.hash.replace(/^#\/?/, '');
if('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('load', () => window.scrollTo({top: 0, behavior: 'instant'}));

function setPanel(id, updateHash = true){
  if(!PANELS.includes(id)) return;
  if(panel === 'pron' && id !== 'pron') Pairs.stop();
  if(panel === 'grammar' && id !== 'grammar' && typeof Conj !== 'undefined') Conj.stop();
  panel = id;
  store.setRaw(KEYS.guidePanel, id);
  PANELS.forEach(p => { document.getElementById(p).hidden = p !== id; });
  document.body.dataset.panel = id;
  document.querySelectorAll('.jumpnav a[href^="#"]').forEach(a => {
    const t = a.getAttribute('href').slice(1);
    if(!PANELS.includes(t)) return;
    a.setAttribute('aria-current', String(t === id));
    /* on phones the strip scrolls sideways — bring the active chip into view */
    if(t === id && a.scrollIntoView) a.scrollIntoView({block: 'nearest', inline: 'center'});
  });
  if(updateHash) history.replaceState(null, '', '#/' + id);
  window.scrollTo({top: 0, behavior: 'instant'});
}

document.querySelector('.jumpnav').addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if(!a) return;
  const id = a.getAttribute('href').slice(1);
  if(PANELS.includes(id)){ e.preventDefault(); setPanel(id); }
});

/* deep link from the trainer: guide.html#c=<romaji> opens that character */
function applyCharHash(){
  const m = location.hash.match(/^#c=([a-z]+)/);
  if(!m) return false;
  const f = flat.find(x => x.r === m[1]);
  if(!f) return false;
  current = f;
  setPanel('chart', false);
  buildGrid(); renderDetail(); openDetail();
  return true;
}
window.addEventListener('hashchange', () => {
  if(applyCharHash()) return;
  const id = panelFromHash();
  if(PANELS.includes(id) && id !== panel) setPanel(id, false);
});
window.addEventListener('storage', (e) => {
  if(e.key === KEYS.progress) buildGrid();
  if(e.key === KEYS.voice) voiceBtn.setAttribute('aria-pressed', String(voicePref() === 'm'));
  if(e.key === KEYS.audio){ slowAudio = Prefs.slow(); slowBtn.setAttribute('aria-pressed', String(slowAudio)); }
});

document.querySelectorAll('.jp,.ex,.beat,.mini td:first-child,h1 .jp').forEach(e=>e.setAttribute('lang','ja'));

buildGrid(); renderDetail();
{
  const initial = panelFromHash();
  if(!applyCharHash()) setPanel(PANELS.includes(initial) ? initial : panel, PANELS.includes(initial));
}
