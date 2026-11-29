// The update line (spec docs/superpowers/specs/2026-11-29-update-line-design.md): an open page or app finds out when a newer
// version is live and says so in one quiet line above the tabs, with what changed and a Reload button. It never reloads by
// itself (a reload ends the share and closes the overlay) and it can't be dismissed.
// version.json at the site root (npm run boss:version writes it with CONFIG.version) is asked for one minute after load, then
// every 5 minutes, and when the tab comes into view with the last check (or the load) over a minute old. Never while the tab
// is hidden, but for a Grind run or share going on: then the pop-out or overlay over the game is all the player sees.
// A failed or odd answer changes nothing and the checks go on; once the line shows they carry on only to keep the note fresh.
// A new app release ready to install (the app's own check) takes the line, with no button, since reopening the app does both.
// window.UpdateLine = { pick, words, overlayWords, parse, start({ mine, el, busy, inApp, askApp }), setApp(r), current(), FETCH }
//   askApp() (the app only) asks the app's own update check again with every check and hands its answer to setApp, so a
//   release that finishes downloading while the app is open takes the line.
//   the page's Grind panel listens for 'bt-update' on window (detail: the line or null) and shows overlayWords in its strip.
// window.BT_UPDATE_MS = { first, every, stale } shortens the waits for tests.
(function () {
const FETCH = { cache: 'no-store' };
const okVersion = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[a-z]{1,2}$/.test(v);
// version.json's text as an object, or null
function parse(text) { try { return JSON.parse(text); } catch (e) { return null; } }
// which line shows: null, { kind: 'app', version } or { kind: 'site', version, note }. mine is CONFIG.version, answer
// version.json as parsed, app the app's checkUpdate answer ({ state, version })
function pick({ mine, answer, app } = {}) {
  if (app && app.state === 'ready') return { kind: 'app', version: typeof app.version === 'string' ? app.version : '' };
  if (!answer || typeof answer !== 'object' || Array.isArray(answer) || !okVersion(answer.version) || answer.version === mine) return null;
  const n = typeof answer.note === 'string' ? answer.note.trim() : '';
  return { kind: 'site', version: answer.version, note: n.length <= 120 && !/[\r\n]/.test(n) ? n : '' };
}
// the main line's words: { text, small, button } (small: the run's small print, '' for none), or null
function words(line, { busy = false, inApp = false } = {}) {
  if (!line) return null;
  if (line.kind === 'app') return { text: 'App ' + (line.version || 'update') + ' is ready. Close and reopen the app to get it.', small: '', button: false };
  const note = line.note ? ' ' + line.note + (/[.!?]$/.test(line.note) ? '' : '.') : '';
  return { text: 'New version ready.' + note, small: busy ? "Your run carries on. You'll press " + (inApp ? 'Start' : 'Share') + ' again.' : '', button: true };
}
// the overlay and pop-out's words (no button there: it's small and clicks can pass through it)
function overlayWords(line) {
  if (!line) return '';
  return line.kind === 'app' ? 'App ' + (line.version || 'update') + ' is ready, close and reopen the app' : 'New version ready, reload in the main window';
}

let S = null;
function current() { return S ? S.line : null; }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function draw() {
  if (!S) return;
  const w = words(S.line, { busy: !!(S.busy && S.busy()), inApp: S.inApp }), el = S.el;
  if (!el) return;
  el.hidden = !w;
  if (!w) return;
  const t = el.querySelector('#upd-t'), b = el.querySelector('#upd-reload'), sm = el.querySelector('#upd-small');
  if (t.textContent !== w.text) t.textContent = w.text;
  b.hidden = !w.button;
  if (sm.textContent !== w.small) sm.textContent = w.small;
  sm.hidden = !w.small;
}
function set(line) {
  if (same(line, S.line)) return draw();
  S.line = line; draw();
  try { window.dispatchEvent(new CustomEvent('bt-update', { detail: line })); } catch (e) { /* an old browser: the strip asks current() */ }
}
function recompute() { set(pick({ mine: S.mine, answer: S.answer, app: S.app })); }
function check() {
  S.last = Date.now();
  if (S.askApp) { try { Promise.resolve(S.askApp()).catch(() => {}); } catch (e) { /* the app's check failing changes nothing */ } }
  return fetch('version.json?t=' + Date.now(), FETCH).then(r => r.ok ? r.text() : null, () => null).then(t => {
    const a = t == null ? null : parse(t);
    // a failed or odd answer changes nothing
    if (a && typeof a === 'object' && !Array.isArray(a) && okVersion(a.version)) { S.answer = a; recompute(); }
  }, () => {});
}
function start({ mine, el, busy, inApp = false, askApp = null } = {}) {
  if (S) return;
  const ms = Object.assign({ first: 60000, every: 5 * 60000, stale: 60000 }, window.BT_UPDATE_MS || {});
  S = { mine, el, busy, inApp, askApp, line: null, answer: null, app: null, last: Date.now() };   // last: the load is as good as a check
  if (el) el.querySelector('#upd-reload').addEventListener('click', () => location.reload());
  const tick = () => { if (!document.hidden || (S.busy && S.busy())) check(); setTimeout(tick, ms.every); };
  setTimeout(() => { tick(); }, ms.first);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - S.last > ms.stale) check(); });
  // the run's small print follows the run while the line shows
  setInterval(() => { if (S.line) draw(); }, 1000);
}
// the app's own update check, when it answers
function setApp(r) { if (!S) return; S.app = r && typeof r === 'object' ? r : null; recompute(); }

const api = { pick, words, overlayWords, parse, start, setApp, current, FETCH };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.UpdateLine = api;
})();
