/* The pop-out's light, as the Overlay's (grind-app/native/src/moments.rs, asks.rs Talk and view/light.rs): what it says and when, and the
   mushroom wheel drawn on a canvas. talk() and moments() are plain logic (tests/grind-light.test.js holds the Overlay's own cases);
   grind.js hands talk() what it knows after each reading and each second, and gives the wheel what comes back. */
(function () {
'use strict';
const HOLD = 3000, GAP = 10000, DIM = 300000, AWAY = 3 * 86400000, BIG = 100000;
const WAITING = 'Waiting for a kill', READY = 'Ready to grind', LOOKING = 'Looking for game', SHOP = 'Reading the shop';

/* ---------- moments: what just happened, 3 seconds in the word's place ---------- */
// lower goes first when two land together
const ORDER = { level: 0, prize: 0, stamp: 1, big: 2, newmap: 3, map: 4, first: 5, back: 6, idle: 7, counted: 8 };
const LINES = {
  level: ['Level {n}! GZ', '{name} hit level {n} GZ'], stamp: ['{n} Lemons. Respect', '{name} runs on lemons'],
  newmap: ['First time here', 'New map, new snacks', 'Fresh mobs', '{name} the explorer'], first: ['First one down', 'That one had it coming'],
  back: ['Welcome back', 'The snails missed you', '{name} is back!', 'Where were we?'], idle: ['Taking five', "Pots on, let's go"]
};
const whole = n => Math.round(n).toLocaleString('en-US');
// a moment is { kind, n } or { kind, name }. null: nothing to say without the playful lines
const plain = m => m.kind === 'level' ? 'Level ' + m.n : m.kind === 'stamp' ? whole(m.n) + ' Lemons' : m.kind === 'counted' ? 'Bag counted' : m.name || null;
// kept.turns: where each kind's lines are, so the next one is another. voice: { playful, name }
function words(m, kept, voice) {
  const all = voice.playful && LINES[m.kind];
  if (all) {
    const from = kept.turns[m.kind] || 0;
    for (let k = 0; k < all.length; k++) {
      const i = (from + k) % all.length;
      if (all[i].includes('{name}') && !voice.name) continue;
      kept.turns[m.kind] = (i + 1) % all.length;
      return all[i].replace('{n}', m.kind === 'stamp' ? whole(m.n) : m.n).replace('{name}', () => voice.name);
    }
  }
  return plain(m);
}
// one at a time, 10 seconds from one to the next (a level breaks in); what lands meanwhile is dropped, never queued
function moments() {
  let on = null, t = null;
  return { next(fresh, now, hushed, kept, voice) {
    const since = t == null ? Infinity : now - t;
    if (hushed || since >= HOLD) on = null;
    const left = hushed ? [] : fresh.filter(m => since >= GAP || ORDER[m.kind] === 0).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
    for (const m of left) { const w = words(m, kept, voice); if (w) { on = w; t = now; break; } }
    return on;
  } };
}

/* ---------- talk: the light and its word, from one look to the next ---------- */
// kept: { turns, maps, stamps } as saved on this device. next(f):
// f.h health's answer · up the ask on show (askNext's) · sees a game is shared · place 'Looking up prices' or '' · pqTab · inPq · lastKillT · map its name and id, or
// null · hasRun(id) · listed: the saved runs are here · lastRunT: when the newest began · owner: whose · eaten: potions and food in all of them, or null ·
// finds: [{ kind: level|map|item|potion|mesos|shop, ... }] · counted: the bag was just counted · voice
function talk(saved) {
  const S = saved || {}, kept = { turns: S.turns || {}, maps: Array.isArray(S.maps) ? S.maps : [], stamps: typeof S.stamps === 'number' ? S.stamps : null };
  let last = -Infinity, says = moments(), steady = null, at = '', waited = false, shopT = null, counted = false, opened = null, seenT = null, killT = null,
    firstKill = false, welcomed = false, awake = 0, dozed = null, owner, ticks = 0, sparks = 0;
  function word(f, now, waits) {
    const h = f.h.steady, shop = shopT != null && now - shopT < HOLD, rest = h.short === WAITING || h.short === READY;
    const [lamp, w] = shop && (rest || h.short === 'Grinding') ? ['rest', SHOP] : rest && f.place ? [h.state, f.place] : [h.state, h.short];
    const here = f.place + '|' + !!f.pqTab, clicked = here !== at, was = waited, hard = l => l === 'bad' || l === 'idle';
    at = here; waited = waits;
    if (steady && steady.word === w) steady.lamp = lamp;
    else if (!steady || clicked || was || hard(lamp) || hard(steady.lamp) || [WAITING, READY, LOOKING].includes(steady.word) || now - steady.t >= HOLD) steady = { lamp, word: w, t: now };
    return steady;
  }
  function happened(f, now) {
    const out = [];
    if (opened == null) opened = now;
    if (!f.sees) seenT = null; else if (seenT == null) { seenT = now; awake = Math.max(awake, now); }
    if (f.inPq) awake = now;
    if (f.lastKillT != null && f.lastKillT !== killT) {
      killT = f.lastKillT; awake = Math.max(awake, Math.min(killT, now));
      if (killT >= opened) {
        if (!firstKill) { firstKill = true; out.push({ kind: 'first' }); }
        if (f.map && f.listed && !f.inPq && !f.hasRun(f.map.id) && !kept.maps.includes(f.map.id)) { kept.maps.push(f.map.id); out.push({ kind: 'newmap', name: f.map.name }); }
      }
    }
    if (f.sees && f.listed && !welcomed) { welcomed = true; if (f.lastRunT != null && f.lastRunT < now - AWAY) out.push({ kind: 'back' }); }
    if (f.listed) { if (owner !== undefined && owner !== f.owner) kept.stamps = null; owner = f.owner; }   // someone else's runs: what they ate before isn't news
    if (f.eaten != null) {
      const n = Math.floor(f.eaten / 1000);
      if (kept.stamps != null && n > kept.stamps) { sparks++; out.push({ kind: 'stamp', n: n * 1000 }); }
      kept.stamps = Math.max(kept.stamps || 0, n);
    }
    if (f.finds.some(x => /^(item|potion|mesos)$/.test(x.kind))) ticks++;
    for (const x of f.finds) {
      if (x.kind === 'level') { sparks++; out.push({ kind: 'level', n: x.n }); }
      else if (x.kind === 'map' && (f.hasRun(x.id) || kept.maps.includes(x.id))) out.push({ kind: 'map', name: x.name });
      else if (x.kind === 'item' && x.name && x.worth >= BIG) out.push({ kind: 'big', name: x.name + (x.qty > 1 ? ' x' + x.qty : '') });
      else if (x.kind === 'shop') shopT = now;
    }
    return out;
  }
  return { kept, next(f, now) {
    // the PC's clock went back: what started later than now would never end
    if (now + 1000 < last) { says = moments(); steady = shopT = null; awake = opened = now; }
    last = now;
    const waits = !!f.up && !f.up.busy, fresh = happened(f, now);
    if (f.counted && !counted) fresh.push({ kind: 'counted' });
    counted = !!f.counted;
    const s = word(f, now, waits);
    let lamp = s.lamp;
    if (lamp === 'rest' && f.h.looked && s.word !== SHOP && now - awake >= DIM) { lamp = 'dim'; if (dozed !== awake) { dozed = awake; fresh.push({ kind: 'idle' }); } }
    const moment = says.next(fresh, now, waits || /^(bad|idle)$/.test(f.h.steady.state), kept, f.voice);
    return { lamp: waits ? f.up.state : lamp, word: waits ? 'Needs you' : s.word, moment, ticks, sparks };
  } };
}

/* ---------- the wheel ---------- */
const TICK = .22, SPARK = 1.2, TAU = Math.PI * 2;
// how strong the glow behind the wheel is and how wide, t seconds in: [alpha, width]
function glow(mood, t) {
  if (mood === 'ok' || mood === 'rest') { const full = .5 - .5 * Math.cos(TAU * t / (mood === 'ok' ? 4 : 8)); return [.12 + .3 * full, .82 + .26 * full]; }
  if (mood === 'wait') return [.38 + .11 * Math.sin(1.96 * t) + .07 * Math.sin(5.1 * t), 1];
  return [mood === 'dim' ? .22 : mood === 'bad' ? .2 : 0, 1];
}
// one picture on a 32 by 32 grid. o: mood, lit (0 to 10), t seconds, tick and spark: seconds since each began, or null; ink and page: colours
function draw(g, px, o) {
  const pt = (r, deg) => [16 + r * Math.sin(deg * Math.PI / 180), 16 - r * Math.cos(deg * Math.PI / 180)];
  g.setTransform(px / 32, 0, 0, px / 32, 0, 0); g.clearRect(0, 0, 32, 32);
  g.fillStyle = g.strokeStyle = o.ink;
  const [a, w] = glow(o.mood, o.t);
  if (a > 0) { g.globalAlpha = a; g.beginPath(); g.arc(16, 16, 12.5 * w, 0, TAU); g.fill(); }
  if (o.spark != null) {
    const done = o.spark / SPARK, ease = k => 1 - (1 - k) * (1 - k), k = ease(done < .3 ? done / .3 : (done - .3) / .7);
    const [alpha, size, turn] = done < .3 ? [k, .6 + .4 * k, 12 * k] : [1 - k, 1 + .12 * k, 12 + 18 * k];
    g.globalAlpha = alpha; g.lineWidth = 1.8; g.lineCap = 'round'; g.beginPath();
    for (let i = 0; i < 8; i++) { g.moveTo(...pt(10.8 * size, i * 45 + turn)); g.lineTo(...pt(13.9 * size, i * 45 + turn)); }
    g.stroke();
  }
  if (o.tick != null) { const s = 1 + .22 * Math.sin(Math.PI * o.tick / TICK); g.translate(16, 16); g.scale(s, s); g.translate(-16, -16); }
  const dim = o.mood === 'dim' ? .75 : 1;
  g.globalAlpha = 1; g.fillStyle = o.page; g.beginPath(); g.arc(16, 16, 9, 0, TAU); g.fill();
  g.globalAlpha = dim; g.lineWidth = 1.7; g.stroke();
  g.fillStyle = o.ink;
  for (let i = 0; i < 10; i++) {
    const from = i * 36 + 3;
    g.globalAlpha = (i < o.lit ? 1 : .32) * dim;
    g.beginPath(); g.moveTo(...pt(1.4, from + 15));
    for (let k = 0; k <= 6; k++) g.lineTo(...pt(7, from + 5 * k));
    g.closePath(); g.fill();
  }
  g.globalAlpha = 1;
}
// set({ mood, lit, ticks, sparks }) after each look. It draws only while someone can see it: its own window's timer (the page behind the
// pop-out is slowed down), 12 pictures a second, 8 at rest, 25 for a tick or a sparkle, none when nothing moves or with reduced motion
function wheel(cv) {
  const secs = () => performance.now() / 1000;
  let now = null, ink = '', page = '', px = 0, colours = '', timer = null, home = null, tickT = null, sparkT = null, full = false, quiet = false, drawn = 0;
  const g = cv.getContext && cv.getContext('2d');
  const still = w => { try { return w.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  // its size is asked for in set() only, not for each picture: asking makes the page work out its styles again
  const there = w => !!w && !w.closed && cv.isConnected && !cv.ownerDocument.hidden, seen = w => there(w) && cv.clientWidth > 0;
  const stop = () => { if (timer != null) { try { home.clearTimeout(timer); } catch { /* its window is gone, and the timer with it */ } } timer = null; };
  function paint(w) {
    const t = secs();
    if (tickT != null && t - tickT >= TICK) tickT = null;
    if (sparkT != null && t - sparkT >= SPARK) { sparkT = null; full = false; }
    draw(g, px, { mood: now.mood, lit: full ? 10 : now.lit, t: quiet ? 1 : t, tick: quiet || tickT == null ? null : t - tickT, spark: quiet || sparkT == null ? null : t - sparkT, ink, page });
    drawn++;
    const busy = tickT != null || sparkT != null, fps = quiet ? 0 : busy ? 25 : now.mood === 'ok' || now.mood === 'wait' ? 12 : now.mood === 'rest' ? 8 : 0;
    timer = null;
    if (fps) { home = w; timer = w.setTimeout(() => { timer = null; if (there(w) && cv.ownerDocument.defaultView === w) paint(w); }, 1000 / fps); }
  }
  return { drawn: () => drawn, set(o) {
    if (!g) return;
    const was = now, w = cv.ownerDocument.defaultView;
    now = o;
    if (!seen(w)) { stop(); tickT = sparkT = null; full = false; return; }
    quiet = still(w);
    const beats = was && !quiet;
    if (beats && o.ticks > was.ticks) tickT = secs();
    if (beats && o.sparks > was.sparks) { sparkT = secs(); full = o.lit < was.lit; }   // the thousandth: the full wheel once more
    const size = Math.max(1, Math.round(cv.clientWidth * (w.devicePixelRatio || 1))), look = o.mood + size;
    const moved = home !== w, changed = !was || look !== colours || was.lit !== o.lit || moved;
    if (look !== colours || moved) { const c = w.getComputedStyle(cv); ink = c.color; page = c.getPropertyValue('--page').trim() || '#000'; colours = look; }
    if (size !== px) { px = size; cv.width = cv.height = size; }
    home = home === w ? w : (stop(), w);
    if (changed || timer == null && (tickT != null || sparkT != null || /^(ok|wait|rest)$/.test(o.mood) && !quiet) || beats && (o.ticks > was.ticks || o.sparks > was.sparks)) { stop(); paint(w); }
  } };
}

window.GrindLight = { talk, moments, words, glow, draw, wheel };
})();
