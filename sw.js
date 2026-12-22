/* Service worker — makes the site installable and usable offline.

   What is cached, and how:
     pages   network first, so a deploy shows up on the next load; the cached
             copy is the fallback when offline (or when the network stalls)
     assets  cache first. Every js/css URL carries ?v=N, so a new version is
             a new URL and can't be confused with the old one
     audio   cache first, kept across versions. AUDIO_VERSION is bumped by hand
             only when the clips themselves are regenerated; that drops every
             older audio cache (progress lives in localStorage and is untouched).
             Clips are cached as they are played; the trainer's "Offline"
             panel can fetch a whole voice up front
     fonts   Google Fonts, stale-while-revalidate

   VERSION is bumped by tools/bump.js together with the ?v= in the pages.   */
const VERSION = 33;
const AUDIO_VERSION = 2;
const SHELL = `kana-shell-v${VERSION}`, AUDIO = `kana-audio-v${AUDIO_VERSION}`, FONTS = 'kana-fonts-v1';
const CORE_PAGES = ['./', 'index.html', 'guide.html', 'trainer.html', 'mnemonics.html'];
const OPTIONAL_PAGES = ['404.html'];
const EXTRAS = ['manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

/* Cache each page and everything it loads. Core HTML and core JS/CSS must
   succeed so a broken install never replaces a working offline cache.      */
async function precache() {
  const cache = await caches.open(SHELL);
  const coreAssets = new Set();
  await Promise.all(CORE_PAGES.map(async (page) => {
    const res = await fetch(page, { cache: 'no-cache' });
    if (!res.ok || res.status !== 200) throw new Error(`precache page failed: ${page} (${res.status})`);
    await cache.put(page, res.clone());
    for (const m of (await res.text()).matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)) coreAssets.add(m[1]);
  }));
  await Promise.all(OPTIONAL_PAGES.map(async (page) => {
    try {
      const res = await fetch(page, { cache: 'no-cache' });
      if (res.ok && res.status === 200) await cache.put(page, res.clone());
    } catch {}
  }));
  await Promise.all([...coreAssets].map(async (url) => {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok || res.status !== 200) throw new Error(`precache asset failed: ${url} (${res.status})`);
    await cache.put(url, res);
  }));
  await Promise.all(EXTRAS.map(async (url) => {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (res.ok && res.status === 200) await cache.put(url, res);
    } catch {}
  }));
}

self.addEventListener('install', (e) => e.waitUntil(
  precache().then(() => {
    /* First install activates immediately; upgrades wait for active tabs to
       reload so old HTML never fetches mismatched new-version scripts.      */
    if (!self.registration.active) return self.skipWaiting();
  })
));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const key of await caches.keys())
    if ((key.startsWith('kana-shell-') && key !== SHELL) || (key.startsWith('kana-audio-') && key !== AUDIO))
      await caches.delete(key);
  await self.clients.claim();
})()));

/* network first; fall back to the cache when offline or after 4s of nothing */
async function page(req, e) {
  const cache = await caches.open(SHELL);
  const key = req.url.replace(/[?#].*$/, ''); /* one entry per page, whatever its query */
  const cached = async () => (await cache.match(key)) || (await cache.match('index.html')) || Response.error();
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(req, { cache: 'no-cache', signal: ctrl.signal });
    clearTimeout(tid);
    if (res.ok && res.status === 200 && !res.redirected) {
      e.waitUntil(cache.put(key, res.clone()).catch(() => {}));
    }
    return res;
  } catch {
    clearTimeout(tid);
    return cached();
  }
}

/* network first for manifests like tools/texts.json so clip lists never pin stale */
async function networkFirst(req, e) {
  const cache = await caches.open(SHELL);
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(req, { cache: 'no-cache', signal: ctrl.signal });
    clearTimeout(tid);
    if (res.ok && res.status === 200) e.waitUntil(cache.put(req, res.clone()).catch(() => {}));
    return res;
  } catch {
    clearTimeout(tid);
    return (await cache.match(req)) || Response.error();
  }
}

async function asset(req, e) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) e.waitUntil(cache.put(req, res.clone()).catch(() => {}));
    return res;
  } catch {
    /* Only fall back ignoring query string for unversioned assets, or when
       requested ?v= matches this worker's VERSION (never skew versions).   */
    const v = new URL(req.url).searchParams.get('v');
    if (!v || v === String(VERSION)) {
      return (await cache.match(req, { ignoreSearch: true })) || Response.error();
    }
    return Response.error();
  }
}

/* Media elements ask for byte ranges, and Safari insists on a 206 back. The
   cache only stores whole files, so fetch and keep the whole clip (they are
   10–30 KB) and cut the requested range out of it here.                    */
async function audio(req) {
  const cache = await caches.open(AUDIO);
  let res = await cache.match(req.url);
  if (!res) {
    try {
      res = await fetch(req.url);
    } catch {
      return Response.error();
    }
    if (res.ok && res.status === 200) { try { await cache.put(req.url, res.clone()); } catch {} }
    else return res;
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!range || (!range[1] && !range[2])) return res;
  const buf = await res.arrayBuffer();
  const last = buf.byteLength - 1;
  /* "bytes=A-B", "bytes=A-" (to the end) or "bytes=-N" (the last N) */
  const start = range[1] ? +range[1] : Math.max(0, buf.byteLength - +range[2]);
  const end = range[1] && range[2] ? Math.min(+range[2], last) : last;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${buf.byteLength}` } });
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

async function font(req, e) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(req);
  const fresh = fetch(req).then((res) => {
    if (res.ok || res.type === 'opaque') {
      return cache.put(req, res.clone()).catch(() => {}).then(() => res);
    }
    return res;
  }).catch(() => null);
  e.waitUntil(fresh);
  return hit || (await fresh) || Response.error();
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') e.respondWith(page(req, e));
    else if (url.pathname.includes('/audio/')) e.respondWith(audio(req));
    else if (url.pathname.endsWith('/tools/texts.json')) e.respondWith(networkFirst(req, e));
    else e.respondWith(asset(req, e));
  } else if (/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(font(req, e));
});
