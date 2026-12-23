// The analytics choice (2026-12-23, the Privacy page). Google Tag Manager and its cookie load only after a Yes
// (bt.analytics = 'yes' in localStorage); No is remembered too. The same two buttons, the same size, so No is as easy as Yes.
// Not shown in the Overlay's own window (window.sixPathApp), which doesn't load analytics at all.
(function () {
  var KEY = 'bt.analytics';
  var get = function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  var set = function (v) { try { localStorage.setItem(KEY, v); } catch (e) { /* storage blocked: it asks next visit */ } };
  if (window.sixPathApp) return;
  var bar;
  function close() { if (bar) { bar.remove(); bar = null; } }
  function choose(v) { set(v); if (v === 'yes' && window.btLoadGtm) window.btLoadGtm(); close(); }
  function show() {
    if (bar) return;
    var css = document.createElement('style');
    css.textContent = '#bt-consent{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483000;width:min(640px,calc(100% - 24px));box-sizing:border-box;padding:12px 16px;border-radius:14px;background:var(--surface,#0c2621);color:var(--ink,#f0fff6);border:1px solid var(--div,#3f5a4b);box-shadow:0 6px 24px rgba(0,0,0,.45);font:600 14px/1.4 var(--font-body,"Segoe UI",system-ui,sans-serif);display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center}'
      + '#bt-consent p{margin:0;flex:1 1 260px}#bt-consent a{color:inherit;text-decoration:underline}'
      + '#bt-consent button{flex:0 0 auto;min-width:110px;padding:8px 14px;border-radius:10px;border:1px solid var(--div,#3f5a4b);background:var(--card-lo,#101814);color:inherit;font:inherit;cursor:pointer}'
      + '#bt-consent button:hover{border-color:var(--accent,#f7b53f)}#bt-consent button:focus-visible{outline:2px solid var(--focus,#9be3ea);outline-offset:2px}';
    bar = document.createElement('div'); bar.id = 'bt-consent'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'Cookies');
    bar.innerHTML = '<p>Can we count visits with Google Analytics? It sets a cookie and shows us which tabs get used. No ads, nothing sold. <a href="/privacy.html">Privacy</a></p>'
      + '<button type="button" data-v="no">No thanks</button><button type="button" data-v="yes">Yes, count me</button>';
    bar.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) choose(b.dataset.v); });
    document.head.appendChild(css); document.body.appendChild(bar);
  }
  window.btCookieChoice = show;   // the footer's Cookies link opens it again
  function start() { if (get() === null) show(); }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
