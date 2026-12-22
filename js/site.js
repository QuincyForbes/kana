"use strict";
/* Shared site chrome — one header (brand, page links, light/dark toggle)
   rendered into the #sitebar element each page places at its top, plus the
   toast helper. Styles live in css/site.css; the theme itself is applied
   earlier by js/theme.js.                                                  */
(function () {
  const bar = document.getElementById('sitebar');
  if (bar) {
    const raw = location.pathname.split('/').pop() || 'index.html';
    const here = raw.includes('.') ? raw : raw + '.html';
    const links = [
      ['guide.html', 'Guide'],
      ['trainer.html', 'Trainer'],
      ['mnemonics.html', 'Sheet'],
    ];
    const SUN = '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>';
    const MOON = '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.2A8 8 0 0 1 9.8 4a8 8 0 1 0 10.2 10.2z"/></svg>';
    bar.innerHTML =
      `<a class="brand" href="./"${here === 'index.html' ? ' aria-current="page"' : ''} aria-label="Kana — home"><span lang="ja">か<span class="accent">な</span></span></a>` +
      '<nav aria-label="Site">' +
      links.map(([href, label]) =>
        `<a href="${href}"${href === here ? ' aria-current="page"' : ''}>${label}${href === 'trainer.html' ? '<span class="nav-due" id="nav-due" hidden></span>' : ''}</a>`).join('') +
      '</nav>' +
      `<button class="themebtn" id="themebtn" type="button">${SUN}${MOON}</button>`;

    const btn = document.getElementById('themebtn');
    const theme = window.KanaTheme;
    if (!theme) btn.hidden = true;
    else {
      const label = (t) => {
        const to = t === 'dark' ? 'light' : 'dark';
        btn.setAttribute('aria-label', `Switch to ${to} theme`);
        btn.title = `Switch to ${to} theme`;
      };
      label(theme.get());
      theme.onChange(label);
      btn.addEventListener('click', () => theme.toggle());
    }

    /* subtle due-count badge on the Trainer nav link */
    const dueBadge = document.getElementById('nav-due');
    const trainerLink = dueBadge && dueBadge.closest('a');
    const PROG_FALLBACK = 'kanaTrainerProgress.v1';
    const BURY_FALLBACK = 'kanaTrainerBury.v1';
    const SUSP_FALLBACK = 'kanaTrainerSuspend.v1';
    const readKey = (name, fallback) => {
      try {
        const k = typeof KEYS !== 'undefined' && KEYS[name] ? KEYS[name] : fallback;
        if (typeof store !== 'undefined') return store.get(k);
        const rawVal = localStorage.getItem(k);
        return rawVal ? JSON.parse(rawVal) : null;
      } catch { return null; }
    };
    const todayYmd = () => {
      if (typeof ymd === 'function') return ymd();
      const d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    };
    const updateNavDue = () => {
      if (!dueBadge) return;
      const prog = readKey('progress', PROG_FALLBACK);
      const suspRaw = readKey('suspend', SUSP_FALLBACK);
      const susp = new Set(typeof cleanSuspend === 'function' ? cleanSuspend(suspRaw) : (Array.isArray(suspRaw) ? suspRaw : []));
      const buryRaw = readKey('bury', BURY_FALLBACK);
      const buryClean = typeof cleanBury === 'function'
        ? cleanBury(buryRaw)
        : (buryRaw && typeof buryRaw === 'object' && Array.isArray(buryRaw.ids) ? buryRaw : { day: '', ids: [] });
      const bury = new Set(buryClean.day === todayYmd() ? buryClean.ids : []);
      const isDue = typeof isDueRecord === 'function'
        ? isDueRecord
        : (r, now) => !!r && (r.d <= now || (r.b === 0 && r.iv === 0));
      let due = 0;
      if (prog && typeof prog === 'object' && !Array.isArray(prog)) {
        const now = Date.now();
        for (const [id, r] of Object.entries(prog)) {
          if (susp.has(id) || bury.has(id)) continue;
          if (r && typeof r === 'object' && Number.isFinite(r.d) && isDue(r, now)) due++;
        }
      }
      if (due > 0) {
        dueBadge.textContent = due > 99 ? '99+' : String(due);
        dueBadge.hidden = false;
        if (trainerLink) trainerLink.setAttribute('aria-label', `Trainer (${due} due)`);
      } else {
        dueBadge.textContent = '';
        dueBadge.hidden = true;
        if (trainerLink) trainerLink.removeAttribute('aria-label');
      }
    };
    window.kanaUpdateNavDue = updateNavDue;
    updateNavDue();
    document.addEventListener('DOMContentLoaded', updateNavDue);
    window.addEventListener('pageshow', updateNavDue);
    window.addEventListener('storage', (e) => {
      const kProg = typeof KEYS !== 'undefined' ? KEYS.progress : PROG_FALLBACK;
      const kBury = typeof KEYS !== 'undefined' ? KEYS.bury : BURY_FALLBACK;
      const kSusp = typeof KEYS !== 'undefined' ? KEYS.suspend : SUSP_FALLBACK;
      if (e.key === null || e.key === kProg || e.key === kBury || e.key === kSusp) updateNavDue();
    });
  }

  /* ---- offline support (sw.js) ----
     Skipped on localhost so edits show up without a version bump; add ?sw
     to the URL to exercise it there.                                       */
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')
      && (!local || new URLSearchParams(location.search).has('sw')))
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

  /* ---- install: any [data-install] button appears once the browser offers it ---- */
  let offer = null;
  const installButtons = (show) => document.querySelectorAll('[data-install]').forEach((b) => { b.hidden = !show; });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; installButtons(true); });
  window.addEventListener('appinstalled', () => { offer = null; installButtons(false); });
  document.addEventListener('click', (e) => {
    if (!offer || !e.target.closest || !e.target.closest('[data-install]')) return;
    offer.prompt();
    offer = null;
    installButtons(false);
  });

  /* ---- toasts ----
     kanaToast("Saved") shows now; kanaToast.afterReload("Saved") shows it
     once the page comes back, for actions that end in location.reload().   */
  const FLASH = 'kanaFlash';
  let host = null;
  function toast(msg, ms = 2600) {
    if (!host) {
      host = document.createElement('div');
      host.className = 'toasts';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    host.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  }
  toast.afterReload = (msg) => { try { sessionStorage.setItem(FLASH, msg); } catch {} };
  window.kanaToast = toast;
  try {
    const pending = sessionStorage.getItem(FLASH);
    if (pending) { sessionStorage.removeItem(FLASH); toast(pending); }
  } catch {}
})();
