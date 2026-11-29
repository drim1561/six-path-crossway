// chat-strip.js: Maple Chat in the overlay, the strip in the app's Grind window (task 6 of
// docs/superpowers/specs/2026-11-29-maple-chat-overlay-design.md). App only, behind a closed switch (grind.js: window.BT_CHAT
// or localStorage bt.chat = 'on').
// - The Chat button (an icon square in the bar) turns it on and off, kept on this PC.
// - Files missing: a card with what it does, the replies tick (on by default) and Get Chat with the size, then a progress line.
//   A stopped download picks up where it left off (chat-models.js).
// - On: the last 3 Korean lines from the game's chat box, each with its name and time, the English, the Korean small under it.
//   A line fades away 2 minutes after it came. Under them the reply box: English in, Enter, the Korean shows and is copied.
//   Korean over the game's chat limit comes back in parts split at a space ("1 of 2"), each Enter copies the next part; a
//   counter by the box shows how close the Korean is to the limit while typing.
// - Replies left off: a quiet "Get replies" line where the box would be.
// - Nothing is saved: no chat line, no reply, ever goes to storage or a report.
// window.ChatStrip = { LIMIT, byteLen, split, build(o) }
//   o = { el, lineIcon, models (ChatModels.create(list), else made from data/chat-models.json), open (engines, tests swap it),
//         reader (eng -> the chat reader, tests), now (the clock, tests), rect (frame RGBA -> the game's client area or null),
//         onBuilt(api) (tests) }
//   build -> { btn, el, on(), feed(src, info), removeFiles(), size() }
(function (root) {
'use strict';

// The game's chat box takes 70 bytes, a Korean letter being 3 (Rimmah, 2026-11-29: 70 f's, 23 가's). UTF-8 counts the same.
const LIMIT = 70;
const SHOWN = 3, FADE_MS = 120000, MB = 1e6;
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const byteLen = s => enc ? enc.encode(String(s || '')).length : unescape(encodeURIComponent(String(s || ''))).length;

// text cut into parts of at most limit bytes, each cut at a space; a word too long for one part is cut between letters
function split(text, limit = LIMIT) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  if (byteLen(t) <= limit) return [t];
  const parts = [];
  let cur = '';
  const push = () => { if (cur) parts.push(cur); cur = ''; };
  for (let w of t.split(' ')) {
    if (byteLen(cur ? cur + ' ' + w : w) <= limit) { cur = cur ? cur + ' ' + w : w; continue; }
    push();
    while (byteLen(w) > limit) {   // one long word: as many letters as fit
      let n = 0, b = 0;
      for (const ch of w) { const l = byteLen(ch); if (b + l > limit) break; b += l; n += ch.length; }
      parts.push(w.slice(0, n)); w = w.slice(n);
    }
    cur = w;
  }
  push();
  return parts;
}

const PREF_ON = 'grind.chat', PREF_REPLIES = 'grind.chat.replies';
const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
const mb = n => Math.max(1, Math.round(n / MB)) + ' MB';

// the real engines: the reader (PP-OCR on onnxruntime-web, from the read pack) and the translator (Bergamot, translate and replies)
async function openReal(models) {
  const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('chat: the reader runtime did not load')); document.head.append(s); });
  const urls = [], url = async n => { const u = await models.url(n); urls.push(u); return u; };
  if (!window.ort) await script(await url('ort.wasm.min.js'));
  const ort = window.ort;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { mjs: await url('ort-wasm-simd-threaded.mjs'), wasm: await url('ort-wasm-simd-threaded.wasm') };
  const dict = JSON.parse(new TextDecoder().decode(await models.bytes('korean_PP-OCRv5_rec_mobile.dict.json')));
  const ocr = await window.ChatOcr.open(ort, await models.bytes('korean_PP-OCRv5_rec_mobile.onnx'), dict);
  const rules = await (await fetch('data/slang.json')).json();
  let engine;
  // close: the worker, the reading session and the blob addresses go (Remove Chat files), so nothing holds the removed files
  const close = () => { try { if (engine) engine.close(); } catch (e) { /* gone */ } try { ocr.release(); } catch (e) { /* gone */ } urls.forEach(u => URL.revokeObjectURL(u)); };
  try { engine = await window.ChatTranslate.openEngine({ bytes: n => models.bytes(n) }); } catch (e) { close(); throw e; }
  return { ocr, translate: window.ChatTranslate.create({ engine, rules }), close };
}

// what Chat ships and under which licence, one small print line (the Get Chat card and Settings' Chat row)
const CREDIT_LINKS = {
  'PP-OCRv5': 'https://github.com/PaddlePaddle/PaddleOCR',
  'Apache 2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
  'onnxruntime-web': 'https://github.com/microsoft/onnxruntime',
  'MIT': 'https://github.com/microsoft/onnxruntime/blob/main/LICENSE',
  'Bergamot': 'https://github.com/mozilla/translations',
  'MPL 2.0': 'https://www.mozilla.org/MPL/2.0/',
};
function credits(el) {
  const a = t => el('a', { href: CREDIT_LINKS[t], target: '_blank', rel: 'noopener' }, t);
  return el('p', { class: 'gc-credits' }, 'Reads with PaddleOCR\'s ', a('PP-OCRv5'), ' (', a('Apache 2.0'), ') on ', a('onnxruntime-web'), ' (', a('MIT'), '). ',
    'Translates with Firefox\'s ', a('Bergamot'), ' and its models (', a('MPL 2.0'), '). The slang rules are ours.');
}

function build(o) {
  const el = o.el, now = o.now || (() => Date.now());
  let models = o.models || null;
  const getModels = async () => models || (models = window.ChatModels.create(await (await fetch('data/chat-models.json')).json()));

  const btn = el('button', { type: 'button', id: 'g-chat', class: 'k-btn ga-ico', title: 'Chat', 'aria-label': 'Chat', 'aria-pressed': 'false', onclick: () => toggle() },
    o.lineIcon ? el('i', { 'aria-hidden': 'true' }, o.lineIcon('chat')) : null, el('span', {}, 'Chat'));

  // the card: what it does, the replies tick, Get Chat
  const tick = el('input', { type: 'checkbox', id: 'gc-replies', onchange: () => { set(PREF_REPLIES, tick.checked ? '1' : '0'); drawCard(); } });
  tick.checked = get(PREF_REPLIES, '1') === '1';
  const tickWords = el('span', {});
  const getBtn = el('button', { type: 'button', id: 'gc-get', class: 'k-btn key', onclick: () => getFiles(tick.checked ? ['read', 'translate', 'replies'] : ['read', 'translate']) });
  const cardSay = el('p', { class: 'gc-say', id: 'gc-cardsay', 'aria-live': 'polite' });
  const card = el('div', { class: 'gc-card', id: 'gc-card', hidden: '' },
    el('p', { class: 'gc-what' }, "Chat reads Korean lines in the game's chat box and shows them in English."),
    el('label', { class: 'gc-tick', for: 'gc-replies' }, tick, tickWords),
    el('div', { class: 'gc-getrow' }, getBtn, cardSay), credits(el));

  // on: the lines, a quiet line while it looks or starts, then the reply box (or Get replies)
  const lines = el('div', { class: 'gc-lines', id: 'gc-lines', 'aria-live': 'polite' });
  const note = el('p', { class: 'gc-note', id: 'gc-note', hidden: '' });
  const input = el('input', { type: 'text', id: 'gc-in', class: 'gc-in', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Reply in English', placeholder: 'Reply in English, then Enter',
    onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); reply(); } }, oninput: () => typed() });
  const count = el('span', { class: 'gc-count', id: 'gc-count', hidden: '' });
  const outKo = el('p', { class: 'gc-ko', id: 'gc-out', hidden: '' });
  const copied = el('p', { class: 'gc-copied', id: 'gc-copied', 'aria-live': 'polite', hidden: '' });
  const box = el('div', { class: 'gc-reply', id: 'gc-reply' }, el('div', { class: 'gc-inrow' }, input, count), outKo, copied);
  const getReplies = el('button', { type: 'button', id: 'gc-getreplies', class: 'linkish', hidden: '', onclick: () => getFiles(['replies']) });
  const live = el('div', { class: 'gc-live', id: 'gc-live', hidden: '' }, lines, note, box, getReplies);
  const strip = el('section', { class: 'ga-chat', id: 'ga-chat', 'aria-label': 'Chat', 'data-report': 'no', hidden: '' }, card, live);

  let on = get(PREF_ON, '0') === '1', st = null, eng = null, opening = null, abort = null, busy = false, reader = null;
  let shown = [], fadeT = null, geoKey = '', geo = null, feeds = 0, cv = null, gen = 0;
  const S = { got: 0, size: 0, err: '', card: false };

  function size(packs) { return models ? models.size(packs) : 0; }
  function drawCard() {
    const r = size('replies'), all = size(['read', 'translate', 'replies']), base = size(['read', 'translate']);
    tickWords.textContent = 'Also reply in Korean' + (r ? ', ' + mb(r) : '');
    getBtn.textContent = 'Get Chat' + (base ? ', ' + mb(tick.checked ? all : base) : '');
    getBtn.hidden = !!abort;
    cardSay.textContent = abort ? 'Getting Chat, ' + Math.round(S.got / MB) + ' of ' + mb(S.size) : S.err;
  }
  const have = p => !!(st && st.packs[p] && st.packs[p].have);
  function draw() {
    btn.setAttribute('aria-pressed', String(on));
    strip.hidden = !on;
    if (!on) return;
    const ready = have('read') && have('translate');
    card.hidden = ready && !(abort && S.card); live.hidden = !card.hidden;
    if (!card.hidden) { drawCard(); return; }
    const replies = have('replies');
    box.hidden = !replies;
    getReplies.hidden = replies;
    getReplies.textContent = abort ? 'Getting replies, ' + Math.round(S.got / MB) + ' of ' + mb(S.size) : (S.err ? S.err + ' ' : '') + 'Get replies, ' + mb(size('replies'));
    getReplies.disabled = !!abort;
  }
  const say = t => { note.hidden = !t; if (note.textContent !== t) note.textContent = t || ''; };

  async function refresh() {
    const m = await getModels();
    st = await m.status();
    draw();
    if (on && have('read') && have('translate')) start();
  }
  function toggle() {
    on = !on; set(PREF_ON, on ? '1' : '0');
    if (!on && abort) abort.abort();
    draw();
    if (on) refresh().catch(() => { S.err = "Chat couldn't look at its files."; draw(); });
  }

  async function getFiles(packs) {
    if (abort) return;
    let m; try { m = await getModels(); } catch (e) { S.err = "Chat couldn't look at its files."; draw(); return; }
    abort = new AbortController(); S.err = ''; S.got = 0; S.size = m.size(packs); S.card = packs.includes('read');   // Get replies stays under the lines
    draw();
    try {
      st = await m.download(packs, { signal: abort.signal, onProgress: p => { S.got = p.got; S.size = p.size; draw(); } });
    } catch (e) {
      S.err = 'The download stopped. Press again to pick up where it left off.';
      st = await m.status().catch(() => st);
    }
    abort = null;
    draw();
    if (on && have('read') && have('translate')) start();
  }

  // the engines load once, the first time Chat is on with its files
  function start() {
    if (eng || opening) return opening;
    say('Starting Chat…');
    const g = gen;
    opening = (async () => {
      try {
        const e = await (o.open || openReal)(await getModels());
        if (g !== gen) { if (e.close) e.close(); return; }   // the files were removed while it started
        eng = e;
        reader =o.reader ? o.reader(eng) : window.ChatRead.create({ ocr: eng.ocr });
        say('Looking for the chat box. Open the game\'s chat so a few lines show.');
      } catch (e) {
        if (g !== gen) return;
        say("Chat didn't start. Turn it off and on to try again.");
        opening = null;
      }
    })();
    return opening;
  }

  // a frame from the share: the chat box's rows read into lines. One at a time; a frame that comes while one is being read waits
  // for the next tick
  async function feed(src, info) {
    if (!on || !eng || !reader || busy) return;
    busy = true;
    try {
      const w = info.w, h = info.h;
      if (!cv) cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(src, 0, 0);
      const id = g.getImageData(0, 0, w, h), px = { data: id.data, width: w, height: h };
      // the game's client area in the frame, looked for again when the size changes and now and then
      const key = w + 'x' + h;
      if (key !== geoKey || feeds++ % 40 === 0) {
        geoKey = key;
        const r = o.rect ? o.rect(id.data, w, h) : window.MapleScreen && window.MapleScreen.gameRect ? window.MapleScreen.gameRect(id.data, w, h) : null;
        // a frame the game can't be found in (a dark loading screen) keeps the place it had, so the chat box isn't looked for anew
        if (r) geo = { gx: r.x, gy: r.y, gw: r.w, gh: r.h, fw: w, fh: h };
        else if (!geo || geo.fw !== w || geo.fh !== h) geo = { gx: 0, gy: 0, gw: w, gh: h, fw: w, fh: h };
      }
      const got = await reader.feed(cv, px, geo, now());
      if (got.state === 'looking' && !shown.length) say('Looking for the chat box. Open the game\'s chat so a few lines show.');
      else say('');
      for (const l of got.lines) add(l);
    } catch (e) { /* one bad frame: the next one tries again */ }
    finally { busy = false; }
  }

  function add(l) {
    const line = { name: l.name || '', time: l.time || '', ko: l.ko || '', at: now() };
    // a line's node is made once and stays, so its fade runs and a screen reader hears it once
    line.enEl = el('p', { class: 'gc-en' }, '…');
    line.node = el('div', { class: 'gc-line' },
      el('div', { class: 'gc-head' }, el('b', { class: 'gc-name' }, line.name || 'Someone'), el('span', { class: 'gc-time' }, line.time)),
      line.enEl, el('p', { class: 'gc-kosmall', lang: 'ko' }, line.ko));
    shown.push(line);
    if (shown.length > SHOWN) shown.shift();
    drawLines();
    // no English (the translator stopped): the Korean stands alone
    eng.translate.toEnglish(line.ko).then(en => en, () => '').then(en => { line.enEl.textContent = en || ''; line.enEl.hidden = !en; });
  }
  function drawLines() {
    const t = now();
    shown = shown.filter(l => t - l.at < FADE_MS);
    for (const l of shown) l.node.classList.toggle('fading', t - l.at > FADE_MS - 5000);
    if (lines.children.length !== shown.length || shown.some((l, i) => lines.children[i] !== l.node)) lines.replaceChildren(...shown.map(l => l.node));
    lines.hidden = !shown.length;
    if (shown.length && !fadeT) fadeT = setInterval(() => { drawLines(); if (!shown.length) { clearInterval(fadeT); fadeT = null; } }, 1000);
  }

  // the reply: Enter translates and copies part 1; the next Enter with the same words copies the next part
  let parts = [], partAt = 0, forText = null, previewT = null, previewN = 0;
  async function reply() {
    const en = input.value.trim();
    if (!en || !eng) return;
    if (en === forText && parts.length > 1) { partAt = (partAt + 1) % parts.length; return copyPart(); }
    forText = en; parts = []; partAt = 0;
    let ko;
    try { ko = await eng.translate.toKorean(en); } catch (e) { copied.hidden = false; copied.textContent = "That didn't translate. Try again."; return; }
    if (input.value.trim() !== en) return;   // typed on meanwhile
    parts = split(ko);
    for (const p of parts) reader && reader.noteSent(p);   // our own line coming back in the box is not shown
    showCount(ko);
    copyPart();
  }
  async function copyPart() {
    const p = parts[partAt];
    if (!p) return;
    outKo.hidden = false;
    outKo.replaceChildren(parts.length > 1 ? el('span', { class: 'gc-part' }, (partAt + 1) + ' of ' + parts.length) : '', el('span', { lang: 'ko' }, p));
    let ok = true;
    try { await navigator.clipboard.writeText(p); } catch (e) { ok = false; }
    copied.hidden = false;
    copied.textContent = !ok ? "Couldn't copy. Select the Korean and copy it." : parts.length > 1 && partAt < parts.length - 1 ? 'Copied part ' + (partAt + 1) + '. Paste it in the game, then Enter for part ' + (partAt + 2) + '.' : 'Copied. Paste it in the game.';
  }
  // the counter: while typing, the Korean is worked out a moment after the last key, and shown once it's past 3 quarters of the limit
  function showCount(ko) {
    const n = byteLen(ko), p = split(ko).length;
    count.hidden = n < LIMIT * 0.75;
    count.classList.toggle('over', n > LIMIT);
    count.textContent = n > LIMIT ? p + ' parts' : n + ' of ' + LIMIT;
    count.title = 'The game\'s chat box takes ' + LIMIT + ' (a Korean letter counts 3)';
  }
  function typed() {
    if (input.value.trim() !== forText) { outKo.hidden = true; copied.hidden = true; forText = null; parts = []; }
    clearTimeout(previewT);
    const en = input.value.trim();
    if (!en) { count.hidden = true; return; }
    const n = ++previewN;
    previewT = setTimeout(() => { if (eng) eng.translate.toKorean(en).then(ko => { if (n === previewN) showCount(ko); }, () => {}); }, 300);
  }

  async function removeFiles() {
    if (abort) abort.abort();
    const m = await getModels();
    st = await m.remove();
    on = false; set(PREF_ON, '0');
    gen++;
    if (eng && eng.close) { try { eng.close(); } catch (e) { /* gone */ } }
    eng = null; reader = null; opening = null;   // Get Chat starts them again from the new files
    shown = []; drawLines();
    input.value = ''; typed();   // the last reply goes too
    draw();
    return st;
  }

  if (on) refresh().catch(() => {});
  draw();
  const api = { btn, el: strip, on: () => on, feed, removeFiles, size, credits: e => credits(e || el) };
  if (o.onBuilt) o.onBuilt(api);
  return api;
}

const api = { LIMIT, byteLen, split, build, credits };
root.ChatStrip = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
