"use strict";
/* Theme — loaded in <head> ahead of the stylesheets so a page never flashes
   the wrong palette. The choice ("light" | "dark") is stored per browser;
   with nothing stored the page follows the system setting, live.
   Stylesheets key their dark palette off :root[data-theme="dark"].         */
(() => {
  const KEY = 'kanaTheme.v1';
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const listeners = [];
  function stored() {
    try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : null; } catch { return null; }
  }
  function current() { return stored() || (mq && mq.matches ? 'dark' : 'light'); }
  function apply() {
    const t = current();
    document.documentElement.setAttribute('data-theme', t);
    /* browser / installed-app chrome follows the page (the meta tag sits above this script) */
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', meta.getAttribute(t === 'dark' ? 'data-dark' : 'data-light') || meta.getAttribute('content'));
    listeners.forEach((fn) => fn(t));
  }
  apply();
  if (mq) { if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply); }
  /* a toggle in another tab applies here too */
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) apply(); });

  window.KanaTheme = {
    get: current,
    set(t) {
      if (t == null) {
        try { localStorage.removeItem(KEY); } catch {}
      } else if (t === 'light' || t === 'dark') {
        try { localStorage.setItem(KEY, t); } catch {}
      } else {
        return;
      }
      apply();
    },
    toggle() { this.set(current() === 'dark' ? 'light' : 'dark'); },
    onChange(fn) { listeners.push(fn); },
  };
})();
