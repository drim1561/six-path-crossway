// Grind tab session engine: readings from the shared game window in, per minute buckets and numbers out. No DOM.
// The EXP rules are Repot Run Live's (exp-tracker/live/index.html takeExp): an implausible jump waits for a second read,
// a wrap from 80%+ to 20%- is a level up, a confirmed drop is a death. Potion counts change only when two reads agree;
// down is used, up is bought.
// window.GrindSession = { wholeRows, create, add, stats, countdown, minuteOf, toRow, fromRow }
(function () {
'use strict';

// closeMs: a session closes this long after its last kill (expire)
// idleMs: the longest stretch between two kills that still counts as grinding (EXP an hour leaves a longer one out whole)
const CFG = { jumpFrac: 0.04, sizeTol: 0.06, maxGapMs: 30000, closeMs: 1800000, idleMs: 45000, rateWindow: 600000, minUse: 120000, low: 300, ROUGH: false };
// EXP to the next level, by level: up to 70 a copy of builds.js's, kept here so the Grind tab doesn't load Builds (a test
// checks they match). Past 70 by osmsdataexplorer.com's Tables & Progression (verified, read 2026-11-29): 5.48% more each
// level to 89, then 2.1 times, cap 100
const EXP_TABLE = [0, 15, 34, 57, 92, 135, 372, 560, 840, 1242, 1716, 2360, 3216, 4200, 5460, 7050, 8840, 11040, 13716, 16680, 20216,
  24402, 28980, 34320, 40512, 47216, 54900, 63666, 73080, 83720, 95700, 108480, 122760, 138666, 155540, 174216, 194832, 216600, 240550,
  266682, 294216, 324240, 356916, 391160, 428280, 468450, 510420, 555680, 604416, 655200, 709716, 748608, 789631, 832902, 878545, 926689,
  977471, 1031036, 1087536, 1147132, 1209994, 1276301, 1346242, 1420016, 1497832, 1579913, 1666492, 1757815, 1854143, 1955750, 2062925];
for (let L = EXP_TABLE.length; L < 100; L++) EXP_TABLE[L] = Math.trunc(EXP_TABLE[L - 1] * (L < 90 ? 1.0548 : 2.1));

function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const h = '0123456789abcdef', r = () => h[Math.floor(Math.random() * 16)];
  let s = ''; for (let i = 0; i < 32; i++) s += i === 12 ? '4' : i === 16 ? h[8 + Math.floor(Math.random() * 4)] : r();
  return s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20);
}

// prices: { [itemId]: price } corrections the player made; they win over a reading's default price. eat: { lemon,
// meat: item ids, meatHp } for the session's Lemon and Meat tiles. mode: 'track' (mesos only) or 'loot' (Count my
// loot, set by grind.js)
function create({ mapId, t, prices, eat } = {}) {
  return { id: uuid(), mapId: mapId || null, t0: t, tLast: t, prices: prices || {}, eat: eat || null, mode: 'track', dated: true,
    level: null, levelStart: null, levels: 0, sizes: {}, last: null, pend: null,
    gainExp: 0, gainPct: 0, deaths: 0, lostExp: 0, lostPct: 0, activeMs: 0, lastValidT: null, expFrom: null, expTo: null, grindMs: 0, expFree: 0,
    slots: {}, retired: [], minutes: [], party: [], meso: null, boughtCost: 0, town: { trips: 0, ms: 0, open: null } };
}

const minuteOf = (s, t) => Math.max(0, Math.floor((t - s.t0) / 60000));
function bucket(s, t) {
  const m = minuteOf(s, t);
  while (s.minutes.length <= m) s.minutes.push({ m: s.minutes.length, exp: 0, pct: 0, used: {}, party: null, idle: true, g: 0 });
  return s.minutes[m];
}
// a counted stretch between two kills, shared out to the minutes it ran through (g, grinding milliseconds): the part
// since this minute began stays here, the rest goes to the minute of the kill sign before
function creditGrind(s, t, gap) {
  const now = bucket(s, t), here = Math.max(0, Math.min(gap, t - (s.t0 + now.m * 60000)));
  now.g = (now.g || 0) + here;
  if (gap > here) { const at = lastSign(s), was = at != null ? bucket(s, at) : now; was.g = (was.g || 0) + gap - here; }
}

/* ---------- EXP ---------- */

// a kill shows twice: the bar steps, and the chat says "You received EXP". At a high level the bar moves once in minutes, so the
// lines keep the EXP clock too (spec 2026-12-24-coarse-exp-bar-design.md). signTo is the active time of the latest of either
// (expTo knows only bar steps, all a run from before this has), lastSign its time of day
const signOf = s => s.expTo == null ? null : Math.max(s.expTo, s.signTo || 0);
const lastSign = s => s.lastKillT == null ? null : Math.max(s.lastKillT, s.lineKillT || 0);
// a stretch of 45 seconds or less since the sign before counts. False: it was idle, and is left out whole
function signClock(s, t) {
  const gap = Math.max(0, s.activeMs - signOf(s)), on = gap <= CFG.idleMs;
  if (on) { s.grindMs += gap; creditGrind(s, t, gap); }
  return on;
}
function signSeen(s) {
  s.signTo = s.activeMs; s.late = [];
  const tw = townIn(s); if (tw.open != null) { tw.ms += Math.max(0, s.activeMs - tw.open); tw.trips++; tw.open = null; }
}
// an EXP line adds time, never EXP. One that ends an idle spell marks it (holeTo): the bar step of that same kill, read a moment
// later, still came with no time
const HOLE_MS = 5000;
function lineSign(s, t, n) {
  if (s.firstKillT == null || s.expTo == null || s.grindMs == null) return;   // a run begins at a bar step
  s.expLines = (s.expLines || 0) + n;
  if (!signClock(s, t)) s.holeTo = s.activeMs;
  signSeen(s);
}

// which level this EXP and percent belong to: EXP over percent is the level's size. Null under 0.2% (the percent's rounding
// is 2.5% there, and neighbouring levels are 5.48% apart from level 8 up) or when no entry is within 2.5%
function levelOfExp(exp, pct) {
  if (!(exp > 0) || !(pct >= 0.2)) return null;
  const size = exp / (pct / 100);
  let best = 1;
  for (let L = 2; L < EXP_TABLE.length; L++) if (Math.abs(EXP_TABLE[L] - size) < Math.abs(EXP_TABLE[best] - size)) best = L;
  return Math.abs(EXP_TABLE[best] - size) / EXP_TABLE[best] < 0.025 ? best : null;
}
// the level follows the EXP number once two reads running agree, and from then on the digits don't count. It only goes up,
// and a rise after a pause is a level up missed in the gap
function syncLevel(s, exp, pct) {
  const L = levelOfExp(exp, pct);
  if (L == null) { s.levelPend = null; return; }
  if (L !== s.levelPend) { s.levelPend = L; return; }
  if (!s.levelByExp) { s.levelByExp = true; s.level = L; if (!s.levels) s.levelStart = L; }
  else if (L > s.level) { s.levels += L - s.level; s.level = L; }
  // lower: another character, which closes the session (before its first kill it just takes over). Not while the level box, read
  // since the EXP last counted, still says this level: a covered digit can look like a lower one
  else if (L < s.level && !(s.box && s.box.t > (s.lastValidT || 0) && s.box.v >= s.level)) {
    if (s.firstKillT != null) return endAt(s);
    s.level = s.levelStart = L; s.levels = 0; s.sizes = {}; s.exact = null; s.last = null; s.pend = null;
  }
  // the table agrees with the read: take its exact size, so a level up adds the exact amount. At 20% or more the percent's
  // rounding is at most 0.025%, so a right entry always passes 0.03%, and one that passes is at most 0.055% off, which can't
  // trip consistent's 0.06 points even at 100%. Any entry further off keeps learning the size, as a session always has
  if (s.level === L && pct >= 20 && Math.abs(exp / (pct / 100) - EXP_TABLE[L]) / EXP_TABLE[L] < 0.0003) {
    (s.exact = s.exact || {})[L] = true; s.sizes[L] = EXP_TABLE[L];
  }
}
// the level box against a level the EXP number named earlier: with no EXP number read, two box reads running (30 seconds apart)
// that agree on another level win, and the EXP starts over from its next read. A run locked at 9 (another character) with the
// box at 63 and only "[80.97%]" showing never read again (report 2026-12-15_0051)
function boxLevel(s, r) {
  if (!s.levelByExp || r.exp != null || r.level === s.level) { s.boxPend = null; return; }
  if (s.boxPend !== r.level) { s.boxPend = r.level; return; }
  s.boxPend = null; s.levelByExp = false; s.levelPend = null; s.level = r.level; s.last = null; s.pend = null;
  if (!s.levels) s.levelStart = r.level;
}
function learnSize(s, exp, pct) {
  if (s.exact && s.exact[s.level]) return;
  if (pct >= 5 && exp > 0 && s.level) { const sz = exp / (pct / 100); s.sizes[s.level] = s.sizes[s.level] ? (s.sizes[s.level] * 3 + sz) / 4 : sz; }
}
// does the EXP number agree with the percent? (catches misread digits)
function consistent(s, exp, pct) {
  const sz = s.sizes[s.level];
  return !sz || Math.abs(exp / sz * 100 - pct) <= CFG.sizeTol + (pct < 5 ? 0.02 : 0);
}
// a number no level fits: part of it is covered. A friend's report (2026-11-21): Chrome's "sharing a window" bar sat over
// the left of the EXP line, so 259,570 read as 570 at 72.73%, a size no level has, and the garbage counted. Checked from
// 1% (under it the percent's rounding is too coarse to tell) and only inside the table
function cutNumber(exp, pct) {
  if (!(exp > 0) || !(pct >= 1)) return false;
  if (exp / (pct / 100) >= EXP_TABLE[EXP_TABLE.length - 1] * 1.03) return false;
  return levelOfExp(exp, pct) == null;
}
// past 1,000,000 the game draws only the percent (Lok, 2026-11-25), so the number is the percent of the level's size,
// good to 0.01% of it. Only from 1,000,000: under that the number is drawn, so a missing one is covered and nothing is
// made up. s is the run so far, or null
function expFromPct(s, pct, level) {
  const size = EXP_TABLE[s && s.levelByExp ? s.level : level];
  if (!size || !(pct >= 0)) return null;
  const n = Math.round(size * pct / 100);
  if (n < 1e6 - size / 10000) return null;
  const last = s && s.last;
  if (last && last.pct === pct) return last.exp;   // nothing moved that can be seen
  return last && pct > last.pct ? Math.max(n, last.exp) : n;
}
// was and now, two EXP reads with the Overlay closed in between, are one character: the same EXP, or up to jumpFrac of a level more (a kill
// while it reopened). A level up or a death in between reads as another character
function sameSpot(was, now) {
  if (!was || !(was.exp >= 0)) return false;
  const d = now.exp - was.exp;
  return d === 0 || (d > 0 && was.pct != null && d <= was.exp / Math.max(was.pct, 0.5) * 100 * CFG.jumpFrac);
}
// returns { ok, dExp, dPct }, or { ok: false, cut: true } for a covered number, refused before anything learns from it
function takeExp(s, t, exp, pct) {
  if (cutNumber(exp, pct)) return { ok: false, cut: true };
  const prev = s.last;
  if (!prev) {
    if (!consistent(s, exp, pct)) return { ok: false };
    s.last = { t, exp, pct }; learnSize(s, exp, pct); return { ok: true, dExp: 0, dPct: 0 };
  }
  if (prev.exp === exp && prev.pct === pct) { prev.t = t; s.pend = null; return { ok: true, dExp: 0, dPct: 0 }; }
  const dExp = exp - prev.exp, size = s.sizes[s.level] || prev.exp / Math.max(prev.pct, 0.5) * 100;
  const wrap = prev.pct >= 80 && pct <= 20 && exp < prev.exp;
  const plausible = (dExp >= 0 && dExp <= size * CFG.jumpFrac) || wrap;
  const confirmed = s.pend && s.pend.exp === exp && s.pend.pct === pct;
  if (!plausible && !confirmed) { s.pend = { exp, pct }; return { ok: false }; }
  s.pend = null;
  let gExp, gPct, died = false;
  if (wrap) {
    const oldSize = s.sizes[s.level] || (prev.pct >= 5 ? prev.exp / (prev.pct / 100) : null);
    gPct = (100 - prev.pct) + pct; gExp = oldSize ? (oldSize - prev.exp) + exp : 0;
    s.level = s.level ? s.level + 1 : s.level; s.levels++;
  } else {
    if (!consistent(s, exp, pct)) return { ok: false };
    gExp = dExp; gPct = pct - prev.pct;
    // a death still counts against the session (the rates include it), and what it cost is kept to show. It needs the
    // percent to fall too: EXP and percent are read apart, so a misread digit leaves the percent where it was, and that
    // drop is only a correction (the arithmetic above still keeps the total right). Just over 0.01 so a death right
    // after a level up, with almost nothing to lose, still counts
    died = dExp < 0 && prev.pct - pct > 0.01;
    if (died) { s.deaths++; s.lostExp = (s.lostExp || 0) - gExp; s.lostPct = (s.lostPct || 0) - gPct; }
  }
  s.gainExp += gExp; s.gainPct += gPct;
  s.last = { t, exp, pct }; learnSize(s, exp, pct);
  return { ok: true, dExp: gExp, dPct: gPct, died };
}

/* ---------- potions ---------- */

// BIG: a change of more than this between two reads holds HOLD_MS before it counts. PICKUP: a rise this small is a
// potion picked up off the ground, not bought (a mob drops one at a time; a shop trip buys dozens). AWAY_MS: potions
// moved out (a drop over BIG) that come back within this are moved back, not bought
const BIG = 30, HOLD_MS = 15000, PICKUP = 5, AWAY_MS = 5 * 60000;
// every slot starts over from its next read (grind.js calls this when the HUD changed size)
function rebase(s) { for (const sl of Object.values(s.slots)) { sl.rebase = true; sl.pend = null; sl.big = null; sl.away = null; } }
function takeCounts(s, t, counts, held) {
  const seen = {};
  for (const c of counts || []) {
    if (!c || !c.key || c.value == null) continue;
    seen[c.key] = true;
    let sl = s.slots[c.key];
    // a new slot, or another potion moved into it: start over without counting anything
    if (!sl || (c.id && sl.id !== c.id)) {
      // what was already drunk from a slot whose potion changed still counts
      if (sl && (sl.used || sl.bought)) (s.retired = s.retired || []).push(sl);
      s.slots[c.key] = { key: c.key, id: c.id || null, name: c.name || 'Unknown item', price: s.prices[c.id] != null ? s.prices[c.id] : (c.price || 0),
        count: c.value, full: c.value, pend: null, used: 0, bought: 0, missing: 0, uses: [], firstUse: null };
      continue;
    }
    sl.missing = 0;
    // after the HUD changed size: start over from what the slot shows, counting nothing for the switch
    if (sl.rebase) { sl.count = c.value; sl.rebase = false; sl.pend = null; sl.big = null; continue; }
    // after a pause: what was drunk while the clock was off isn't counted; a refill bought meanwhile still is
    if (sl.paused) { sl.paused = false; if (c.value < sl.count) { sl.count = c.value; sl.pend = null; sl.big = null; continue; } }
    if (c.value === sl.count) { sl.pend = null; sl.big = null; continue; }
    const d = c.value - sl.count;
    // a drop no one could drink between two reads (684 read as 84 for a moment), or a rise as big (84 read as 684), is a
    // misread until it holds for 15 seconds; otherwise it reads as hundreds drunk, or hundreds bought
    if (Math.abs(d) > BIG) {
      if (!sl.big || sl.big.v !== c.value) { sl.big = { v: c.value, t }; continue; }
      if (t - sl.big.t < HOLD_MS) continue;
      const t0 = sl.big.t; sl.big = null; sl.pend = null; moved(s, sl, t, d, t0); continue;
    }
    sl.big = null;
    // still falling confirms the read before it: drinking one or two every read never gives two equal reads, and the gap
    // used to pile up past BIG and book as moved out. Misreads don't keep falling read after read
    if (sl.pend != null && c.value < sl.pend && sl.pend < sl.count) { change(s, sl, t, sl.pend - sl.count); sl.pend = c.value; continue; }
    if (sl.pend !== c.value) { sl.pend = c.value; continue; }   // wait for a second read
    sl.pend = null;
    change(s, sl, t, d);
  }
  // a slot not read: covered (a tooltip, the cursor) keeps its count; one that showed 3 or less and stays gone ran out
  for (const sl of Object.values(s.slots)) {
    if (seen[sl.key]) continue;
    // its count can't be read but its picture is still in the slot: still there, nothing happened to it
    if (held && held.includes(sl.key)) { sl.missing = 0; continue; }
    sl.missing++;
    // only a potion being drunk runs out: one never drunk this run that leaves the bar was taken off it (aaryn and
    // jokertech, 2026-12-07: one or two Sunrise Dew booked as drunk)
    if (sl.missing >= 2 && sl.count > 0 && sl.count <= 3 && sl.used > 0) change(s, sl, t, -sl.count);
  }
}
// a big change that held (Rimmah, 2026-11-04: a store setup read as 34 Orange Potions and 59 Meat drunk, then bought): a
// drop is potions moved out (a store, storage, a trade, dropped, sold), never drunk, since no one drinks 30 between two
// reads; a rise first brings back what went out in the last AWAY_MS, and only the rest is a refill (or a pickup)
function moved(s, sl, t, d, t0) {
  if (sl.away && t - sl.away.t > AWAY_MS) sl.away = null;
  if (d < 0) { sl.away = { n: (sl.away ? sl.away.n : 0) - d, t }; sl.count += d; return; }
  const back = sl.away ? Math.min(d, sl.away.n) : 0;
  if (back) {
    sl.away.n -= back; if (!sl.away.n) sl.away = null;
    sl.count += back; sl.full = Math.max(sl.full || 0, sl.count);
  }
  if (d > back) change(s, sl, t, d - back, t0);
}
// t0: when the change first showed (a big one books 15 s later), so a refill is dated when it was bought
function change(s, sl, t, d, t0) {
  const gift = d > 0 ? giftIn(s, sl, d, t) : 0;
  if (gift) { sl.count += gift; sl.full = Math.max(sl.full || 0, sl.count); d -= gift; if (!d) return; }
  if (d < 0) {
    sl.used += -d;
    // the first one after a break as long as the window starts the clock over: one drink over 10 minutes said 106 hours
    if (sl.firstUse == null || !sl.uses.some(u => u[0] >= t - CFG.rateWindow)) sl.firstUse = t;
    sl.uses.push([t, -d]);
    while (sl.uses.length && sl.uses[0][0] < t - CFG.rateWindow) sl.uses.shift();
    const b = bucket(s, t); b.used[sl.id] = (b.used[sl.id] || 0) + -d;
  } else if (d <= PICKUP) sl.found = (sl.found || 0) + d;   // picked up: stock that cost nothing
  else {   // a refill: back from town (or bought from a player)
    sl.bought += d; s.boughtCost = (s.boughtCost || 0) + d * (sl.price || 0); s.lastRefill = t;
    if (s.expTo != null) { const tw = townIn(s); if (tw.open == null) tw.open = signOf(s); }   // no kill yet, no trip
    if (sl.id) {
      const y = { t: t0 || t, tBook: t, id: sl.id, n: d };
      (s.refills = s.refills || []).push(y);
      refillAtShop(s, t, sl.id, d, y);
      undoTrades(s, t);
    }
  }
  sl.count += d;
  // how full the slot was since the last refill (the pop-out drains a glass from it): a refill fills it, a pickup tops it up
  sl.full = d > PICKUP ? sl.count : Math.max(sl.full || 0, sl.count);
}

/* ---------- mesos: totals read off the inventory window now and then ---------- */

// how many of each potion had been bought so far, by item id
function boughtNow(s) {
  const by = {};
  for (const sl of Object.values(s.slots).concat(s.retired || [])) if (sl.id && sl.bought) by[sl.id] = (by[sl.id] || 0) + sl.bought;
  return by;
}
// the mesos spent on potions bought between two looks, at the prices as they are now (a corrected price fixes refills
// already made); a saved session keeps the spend itself as a number. A live session dates each refill by when its count
// changed, so a look taken while a big refill still holds (shop closed right after buying) still counts it
function spentBetween(s, a, b) {
  if (typeof a.bought === 'number' || typeof b.bought === 'number') return (+b.bought || 0) - (+a.bought || 0);
  if (s.dated && a.t != null && b.t != null) return (s.refills || []).filter(y => y.t > a.t && y.t <= b.t).reduce((x, y) => x + y.n * priceOf(s, y.id), 0);
  const price = {};
  for (const sl of (s.retired || []).concat(Object.values(s.slots))) if (sl.id) price[sl.id] = sl.price || 0;
  let spent = 0;
  for (const id of new Set(Object.keys(a.bought).concat(Object.keys(b.bought)))) spent += ((b.bought[id] || 0) - (a.bought[id] || 0)) * (price[id] || 0);
  return spent;
}
// a total counts once two reads agree; the same total seen again later moves the latest look's time on. The money
// spent on potions bought between looks is kept with each look, so a refill isn't counted as mesos lost.
// A change of 30,000 or more between two looks that potions bought don't explain is asked about: a trade or a big buy
// isn't grinding, and the player can leave it out.
const JUMP = 30000, RATE_MIN = 10, RATE_SOON = 3;
// quiet: a step inside a shop visit (buying and selling at the shop is never asked about). Returns the total it moved
// from when a new total counted, else undefined
// the minutes between the first and latest look, party quests left out
const mesoSpan = m => m.last.t - m.first.t - (m.awayMs || 0);
function takeMesos(s, t, v, quiet) {
  const m = s.meso || (s.meso = { looks: 0, first: null, last: null, pend: null });
  // each look keeps where the session stood (EXP, active time, potions drunk), so the session result can cut costs and
  // time to the window the looks cover
  // the time away comes off the meso clock: the wall time since the latest look, less what the session clock counted of it
  const away = m.away && m.last && m.first !== m.last && m.last.at ? Math.max(0, (t - m.last.t) - (s.activeMs - m.last.at.active)) : 0;
  if (m.last && !m.away && !quiet && (v === m.last.v || v === m.pend)) stretch(s, m.last, t, v);
  if (m.last && v === m.last.v) { m.awayMs = (m.awayMs || 0) + away; m.away = false; m.pend = null; m.last.t = t; m.last.bought = boughtNow(s); m.last.at = snap(s, t); return; }
  if (m.pend !== v) { m.pend = v; return; }
  m.pend = null;
  const look = { t, v, bought: boughtNow(s), at: snap(s, t) }, from = m.last ? m.last.v : null;
  if (m.last && m.away) (m.trades = m.trades || []).push({ t, amount: (v - m.last.v) + spentBetween(s, m.last, look), seen: (s.refills || []).length, away: true });
  else if (m.last && !quiet) {
    const jump = (v - m.last.v) + spentBetween(s, m.last, look);
    // a quickslot change still holding (200 Lemons from a friend book 15 s after the count jumps) may explain it: wait
    if (Math.abs(jump) >= JUMP) {
      if (Object.values(s.slots).some(sl => sl.big)) m.jumpPend = { t, v, a: { t: m.last.t, v: m.last.v, bought: Object.assign({}, m.last.bought) } };
      else m.jump = { t, amount: jump, seen: (s.refills || []).length };
    }
  }
  m.awayMs = (m.awayMs || 0) + away; m.away = false;
  if (!m.first) { m.first = look; m.firstT = t; }   // m.first is m.last until a second total, and a total seen again moves its t
  m.last = look; m.looks++;
  return from;
}
// ---- money in and out (spec 2026-12-15-self-running-sessions): never part of Profit, only what the bag or the shop window shows ----
// Each stretch between two looks that the pickup lines don't explain is kept (raw, with the pickups p in it); movesOf works the rows
// out when asked, so a refill that books late or a price put right later still counts. Not over a party quest, and not while the
// lines can't be read: there's no telling a trade from pickups then
const MOVE_MIN = 5000, MOVES_KEPT = 20;
function stretch(s, a, t, v) {
  if (!CFG.ROUGH || s.firstKillT == null || s.lineG == null || linesDead(s) || a.t < s.deadT) return;
  const p = lineMesos(s, a.t, t), raw = v - a.v - p;
  if (Math.abs(raw) >= MOVE_MIN) (s.moves = s.moves || []).push({ t, from: a.t, raw, p });
}
// { list: newest first, { t, k: 'sold' | 'pots' | 'buys' | 'other', n: how many potions, d: what it did to your mesos }, total }
function movesOf(s) {
  if (s.savedCard) return { list: s.savedCard.moves || [], total: s.savedCard.moved || 0 };
  const list = [], spare = [], took = new Set(), put = (t, k, d, n) => { if (d) list.push(Object.assign({ t, k, d: Math.round(d) }, n ? { n } : {})); };
  for (const v of (s.shop && s.shop.visits) || []) {
    const ups = v.steps.filter(x => x.d > 0), downs = v.steps.filter(x => x.d < 0), sum = xs => xs.reduce((a, x) => a + x.d, 0);
    if (ups.length) put(ups[ups.length - 1].t, 'sold', sum(ups));
    if (!v.settled && s.over == null) continue;   // a refill can still book: until then a buy can't say what it was
    const paid = -sum(downs), at = downs.length ? downs[downs.length - 1].t : v.t1, n = v.refills.reduce((a, x) => a + x.n, 0), cost = v.refills.reduce((a, x) => a + x.n * priceOf(s, x.id), 0);
    const pots = Math.min(cost, paid), seen = cost ? Math.round(n * pots / cost) : 0;
    put(at, 'pots', -pots, seen); put(at, 'buys', pots - paid);
    if (cost > pots) spare.push({ v, n: n - seen, cost: cost - pots });   // a last buy the window closed on: the next look has it
  }
  for (const x of s.moves || []) {
    const refs = (s.refills || []).filter(y => !y.shop && !took.has(y) && y.t > x.from && y.t <= x.t).map(y => ({ y, n: y.n, cost: y.n * priceOf(s, y.id) }))
      .concat(spare.filter(q => x.from >= q.v.t0 && x.from <= q.v.t1));
    const cost = refs.reduce((a, q) => a + q.cost, 0), pots = x.raw < 0 ? Math.min(cost, -x.raw) : 0, rest = x.raw + pots;
    for (const q of refs) took.add(q.y);
    put(x.t, 'pots', -pots, cost ? Math.round(refs.reduce((a, q) => a + q.n, 0) * pots / cost) : 0);
    if (Math.abs(rest) >= Math.max(MOVE_MIN, x.p)) put(x.t, 'other', rest);
  }
  // the same moment: the later part of a visit first
  return { list: list.reverse().sort((a, b) => b.t - a.t), total: list.reduce((a, x) => a + x.d, 0) };
}
// a jump that waited for held quickslot changes: asked about only if what they booked doesn't explain it
function settleJump(s) {
  const m = s.meso, p = m && m.jumpPend;
  if (!p || Object.values(s.slots).some(sl => sl.big)) return;
  m.jumpPend = null;
  const jump = (p.v - p.a.v) + spentBetween(s, p.a, { t: p.t, bought: boughtNow(s) });
  if (Math.abs(jump) >= JUMP) m.jump = { t: p.t, amount: jump, seen: (s.refills || []).length };
}
// A trade left out (paid) and a potion refill within a minute of each other, at a believable price for that potion
// (half to double), are one thing: potions bought from a player. The refill already counts what they cost, so the trade
// is taken back out, and what was paid sets the potion's price so the refill is counted at what it really cost. Not
// a refill the trade's question already took off (it asked only about the rest), nor one bought at the shop
const UNDO_MS = 60000;
function undoTrades(s, t) {
  const m = s.meso;
  if (!m || !m.trades || !s.refills) return;
  for (const x of m.trades.slice()) {
    if (x.amount >= 0) continue;
    const y = s.refills.find((y, i) => i >= (x.seen || 0) && !y.used && !y.shop && Math.abs(y.t - x.t) <= UNDO_MS && y.n > 0 && -x.amount / y.n >= 0.5 * priceOf(s, y.id) && -x.amount / y.n <= 2 * priceOf(s, y.id));
    if (!y) continue;
    y.used = true;
    m.trades.splice(m.trades.indexOf(x), 1);
    const price = Math.round(-x.amount / y.n);
    learnPrice(s, y.id, price, t);
    (s.events = s.events || []).push({ t, kind: 'trade-undone', amount: x.amount, id: y.id, price });
  }
}

/* ---------- shop visits: the NPC shop window's meso box while you buy and sell ---------- */

// A visit opens with the first shop total read and closes when the shop is gone (or 30 s without a read). Its steps
// are the totals as they change in it: up is sold, down is bought. Potion refills booked in it, or up to 20 s after it
// closes (a big count change holds 15 s before it books), join it, so a drop can be matched to what it bought.
const SHOP_GONE_MS = 30000, SHOP_LATE_MS = 20000;
const priceOf = (s, id) => { const sl = Object.values(s.slots).concat(s.retired || []).find(x => x.id === id); return sl ? sl.price || 0 : (s.prices[id] || 0); };
function takeShop(s, t, r) {
  const S = s.shop || (s.shop = { visits: [], open: false, seen: null });
  const cur = S.open ? S.visits[S.visits.length - 1] : null;
  if (r.shop == null) { if (r.shopOpen === false && cur) closeVisit(s, cur); return; }
  let v = cur;
  if (!v) { v = { t0: t, t1: t, steps: [], refills: [], looked: false }; S.visits.push(v); S.open = true; }
  S.seen = t; v.t1 = t;
  // a step only between two totals both read in this visit; the step into it (from the last inventory look) is ordinary
  const inside = v.looked, from = takeMesos(s, t, r.shop, inside);
  if (from !== undefined && s.meso.last.t === t) { if (inside && from != null) { v.steps.push({ t, d: r.shop - from }); if (r.shop - from > 0) bankSale(s, r.shop - from, t); } v.looked = true; }
  else if (s.meso && s.meso.last && s.meso.last.v === r.shop) v.looked = true;
}
// A sale closes the bag's stretch (loot counting): what the rows came to so far is banked, less the mesos the sale
// brought in, and the rows are forgotten, so the next sighting of each row is its new start. Sold goes up by what loot
// goes down, and Profit doesn't move; an item kept through the sale stays counted in banked
// With the rough Profit on, the rows are banked at their worth (FM where it counts), but the shop pays the NPC price: each
// tab keeps what it held at the sale (pre) until its next full look, which shows how many went and corrects the bank
function bankSale(s, d, t) {
  const B = s.bag;
  if (s.mode !== 'loot') return;
  // rough with no tab whole yet: there is no bag loot to bank against, so the sale is kept and roughOf takes what it sold
  // off the pickup lines picked up before it (cutLines), or they would count twice, at their worth and as mesos
  if (CFG.ROUGH && !lootOf(s)) { (s.lineSales = s.lineSales || []).push({ t, d }); return; }
  if (!B || B.v !== 2) return;
  const L = lootOf(s);
  B.banked = (L ? L.value : B.banked || 0) - d;
  // rough: until a look shows what went, the sale is taken to have sold its share (mesos over the loot's NPC price, at
  // most all of it) of each tab's loot, so the FM gap of that share comes off now (est), and the tab's next look puts it back
  // and books what really went (a run that ends at the shop would otherwise keep the FM worth of everything it sold)
  const gap = {}, pots = potIds(s);
  let npcAll = 0;
  if (CFG.ROUGH) for (const tab of BAG_TABS) {
    const T = B.tabs[tab];
    if (T.len == null) continue;
    const n = lootCounts(s, T);
    let g = 0;
    for (const k of Object.keys(n)) {
      const it = T.items[k] || {};
      if (n[k] <= 0 || stockPic(it, pots)) continue;
      npcAll += n[k] * (it.price || 0); g += n[k] * (worthKey(it) - (it.price || 0));
    }
    gap[tab] = g;
  }
  const share = npcAll > 0 ? Math.min(1, d / npcAll) : 0;
  for (const tab of BAG_TABS) {
    const T = B.tabs[tab];
    if (CFG.ROUGH && T.len != null) {
      const sp = spanOf(T);
      if (sp) {
        const counts = {}, loot = lootCounts(s, T), est = Math.round(share * (gap[tab] || 0));
        for (const R of T.rows) if (R) rowCounts(counts, R.b, 1);
        B.banked -= est;
        T.pre = { t, spanTo: sp.to, counts, loot, est };
      } else if (T.pre) T.pre.t = t;   // a second sale before the tab's next look: what it held is still the first one's
    }
    closeSpan(T); T.rows = []; T.fullT = null;
  }
}
function closeVisit(s, v) { s.shop.open = false; v.t1 = Math.max(v.t1, s.shop.seen || v.t1); }
// y: the refill's entry in s.refills, marked as bought at the shop so it never undoes a trade
function refillAtShop(s, t, id, n, y) {
  const v = s.shop && s.shop.visits.find(x => t >= x.t0 && t <= x.t1 + SHOP_LATE_MS);
  if (v && id) { v.refills.push({ t, id, n }); if (y) y.shop = true; }
}
// a visit settles once it's closed and a late refill can't join it any more; only then is a price learned from it (a
// second potion's refill booking late would otherwise leave the first one priced off both)
function settleShop(s, t) {
  for (const v of (s.shop && s.shop.visits) || []) {
    if (v.settled || (s.shop.open && v === s.shop.visits[s.shop.visits.length - 1]) || t <= v.t1 + SHOP_LATE_MS) continue;
    v.settled = true; learnVisit(s, v);
  }
}
// one potion bought in a visit and one drop of the total that fits it (half to double its price each): that drop is
// what it really cost, so the price follows it
function learnVisit(s, v) {
  const ids = [...new Set(v.refills.map(x => x.id))];
  if (ids.length !== 1) return;
  const id = ids[0], n = v.refills.reduce((a, x) => a + x.n, 0), price = priceOf(s, id);
  if (!price || !n) return;
  // one potion bought in two purchases (a stack holds 100) is two drops: a run of drops in a row fits a price when its sum
  // is n times a whole price in the band and each drop in it is whole potions at that price (a scroll bought alongside
  // isn't). Every drop together comes first: Rimmah buys 100 at a time, and two of three stacks would fit a price too
  // (3 x 14,100 for 300: 94 as well as 141). Else only one price may fit (100 + 50 Lemons: 15,000 alone fits 100)
  const drops = v.steps.filter(x => x.d < 0), fit = new Map();
  const fits = (i, j) => {
    const run = drops.slice(i, j + 1), p = run.reduce((a, x) => a - x.d, 0) / n;
    return Number.isInteger(p) && p >= 0.5 * price && p <= 2 * price && run.every(x => -x.d % p === 0) ? p : null;
  };
  const all = drops.length ? fits(0, drops.length - 1) : null;
  if (all != null) { learnPrice(s, id, all, drops[drops.length - 1].t); return; }
  for (let i = 0; i < drops.length; i++) for (let j = i; j < drops.length; j++) { const p = fits(i, j); if (p != null) fit.set(p, drops[j].t); }
  if (fit.size !== 1) return;
  const [[p, at]] = fit;
  learnPrice(s, id, p, at);
}
// a potion's price as if the player had tapped it: the session's price and every slot of it; a change is kept in
// s.learned for grind.js to say and save. Returns { id, price, was }
function learnPrice(s, id, price, t) {
  const was = priceOf(s, id);
  s.prices[id] = price;
  for (const sl of Object.values(s.slots).concat(s.retired || [])) if (sl.id === id) sl.price = price;
  const x = { t: t || s.tLast, id, price, was };
  if (was !== price) (s.learned = s.learned || []).push(x);
  return x;
}
// what the shop saw after from and up to to: sold, bought, the potions bought at their prices, and the rest. By each
// step's own time, so a visit running across either end counts only its part inside (from and to are the times of the
// meso totals the window is cut by, which every step up to them is already in)
function shopOf(s, from, to) {
  const o = { sold: 0, bought: 0, potions: 0, other: 0 }, inside = x => x.t > from && x.t <= to;
  for (const v of (s.shop && s.shop.visits) || []) {
    for (const x of v.steps) if (inside(x)) { if (x.d > 0) o.sold += x.d; else o.bought -= x.d; }
    for (const x of v.refills) if (inside(x)) o.potions += x.n * priceOf(s, x.id);
  }
  o.other = Math.max(0, o.bought - o.potions);
  return o;
}
// leave a trade out of mesos earned: amount is what it did to the total (paid 165k = -165000); answers the question
// answering the jump question dates the trade at the jump (not at the click, which can be after the window's last look)
// and keeps which refills that jump already counted
function trade(s, amount, t) {
  const m = s.meso || (s.meso = { looks: 0, first: null, last: null, pend: null }), j = m.jump && m.jump.amount === amount ? m.jump : null;
  (m.trades = m.trades || []).push(j ? { t: j.t, amount, seen: j.seen || 0 } : { t, amount });
  m.jump = null;
  undoTrades(s, t);
}
// the jump was grinding (or selling to the shop) after all: keep it
function keepMesos(s) { if (s.meso) s.meso.jump = null; }
const tradedOf = m => (m && m.trades || []).reduce((a, x) => a + x.amount, 0);

// etc items from an Etc tab look: [{ id, name, price, count }]; a look counts once two reads agree
function takeEtc(s, t, list) {
  const items = {};
  for (const e of list) { if (!e.id) continue; const it = items[e.id] || (items[e.id] = { n: 0, price: e.price || 0, name: e.name }); it.n += e.count; }
  const key = Object.keys(items).sort().map(id => id + ':' + items[id].n).join(',');
  const m = s.etcs || (s.etcs = { looks: 0, first: null, last: null, pend: null });
  if (m.last && key === m.last.key) { m.pend = null; m.last.t = t; return; }
  if (m.pend !== key) { m.pend = key; return; }
  m.pend = null;
  const look = { t, key, items };
  if (!m.first) m.first = look;
  m.last = look; m.looks++;
}
// what the etc items picked up between the first and latest Etc look would sell to an NPC for (selling them moves
// that value into mesos, so it doesn't count twice)
function etcOf(s) {
  const m = s.etcs;
  if (!m || !m.first || !m.last || m.last.t - m.first.t < 60000) return { value: null, min: null };
  let v = 0;
  for (const id of new Set(Object.keys(m.first.items).concat(Object.keys(m.last.items)))) {
    const a = m.first.items[id], b = m.last.items[id], price = (b || a).price;
    v += ((b ? b.n : 0) - (a ? a.n : 0)) * price;
  }
  return { value: v, min: Math.round((m.last.t - m.first.t) / 60) / 1000 };
}

/* ---------- the bag (loot counting): pages of Equip, Use and Etc lined up into full looks ---------- */

// A tab is read a page (6 rows of 5 slots) at a time while the player scrolls. Its scrollbar only says whether a page is
// the top or the bottom (the thumb is a fixed size), so pages are lined up by the rows they share. A page counts once
// two reads of it agree, and a row with an unsure slot in it is skipped. The tracker remembers every row of every tab:
// what it held when first seen (a) and when last seen (b), across openings of the bag, so a quick look at one page
// counts for its rows and nothing is thrown away when the bag shuts. A tab's length is known once one run of lined up
// pages holds both its top and its bottom; loot starts counting once all three tabs have a length (startT).
// s.bag = { v: 2, open, banked, startT, tabs: { Equip, Use, Etc } }, a tab = { pend, len, strips, rows, items, fullT },
// rows[i] = { a, ta, b, tb } (row strings from pageOf), fullT: when every row last had a look since the last sale.
// Slots come from grind.js as { r, c, n, key, name, price, kind, rank, pot } (pot: the potion ids sharing the picture).
const BAG_TABS = ['Equip', 'Use', 'Etc'], PAGE_ROWS = 6, PAGE_COLS = 5, EMPTY_ROW = '||||', BAG_TICKS_MS = 8000;
const newTab = () => ({ pend: null, len: null, strips: [], rows: [], items: {}, fullT: null });
const newBag = () => ({ v: 2, open: false, banked: 0, startT: null, tabs: { Equip: newTab(), Use: newTab(), Etc: newTab() } });
function pageOf(bag) {
  const rows = Array.from({ length: PAGE_ROWS }, () => Array(PAGE_COLS).fill('')), items = {};
  const unsure = new Set();
  for (const q of bag.slots || []) {
    if (q.r >= PAGE_ROWS || q.c >= PAGE_COLS) continue;
    if (q.key == null || q.n == null) { unsure.add(q.r); continue; }
    rows[q.r][q.c] = q.key + ':' + q.n;
    items[q.key] = { name: q.name, price: q.price || 0, kind: q.kind, rank: q.rank || 0 };
    if (q.pot && q.pot.length) items[q.key].pot = q.pot;
    if (q.ids && q.ids.length) items[q.key].ids = q.ids;
  }
  // a row with a slot it can't read (the mouse cursor over it, a tooltip) is unknown: null, filled in by another page
  return { rows: rows.map((r, i) => unsure.has(i) ? null : r.join('|')), items, top: !!(bag.scroll && bag.scroll.top), bottom: !!(bag.scroll && bag.scroll.bottom), known: !!bag.scroll, at: bag.scroll ? bag.scroll.at : null };
}
// One slot can read as two pictures depending on the page row it sits in (Rimmah's Etc, 2026-11-24: Etc? or E1619, E1464 or
// E1455), so rows are matched slot by slot, not as strings: the same slots filled, a slot it couldn't name matching any
// picture, and at most one slot naming a different picture while three others agree. counts: the counts must agree too.
// wobble(x, y) is the slot that names a different picture in two rows that are alike, or -1
const slotKey = x => x.slice(0, x.lastIndexOf(':')), slotN = x => x.slice(x.lastIndexOf(':') + 1), unsureKey = k => k.slice(-1) === '?';
function wobble(x, y, counts) {
  const a = x.split('|'), b = y.split('|');
  let exact = 0, off = -1;
  if (a.length !== b.length) return null;
  for (let c = 0; c < a.length; c++) {
    if (!a[c] || !b[c]) { if (a[c] || b[c]) return null; continue; }
    if (counts && slotN(a[c]) !== slotN(b[c])) return null;
    const ka = slotKey(a[c]), kb = slotKey(b[c]);
    if (ka === kb) exact++;
    else if (unsureKey(ka) || unsureKey(kb)) continue;
    else if (off >= 0) return null;
    else off = c;
  }
  return off >= 0 && exact < 3 ? null : off;
}
const alike = (x, y, counts) => x === y || wobble(x, y, counts) != null;
// two reads of one row as one: a slot named on either read keeps its name
function mergeRow(x, y) {
  if (x == null || y == null || x === y) return x != null ? x : y;
  const b = y.split('|');
  return x.split('|').map((q, c) => q && b[c] && unsureKey(slotKey(q)) ? b[c] : q).join('|');
}
// where b's first row sits among a's rows, or null unless there's exactly one place: every shared row the same, at least
// one of them with something in it (or both pinned to the same end), and never past a known top or bottom
function fit(a, b) {
  let found = null, n = 0, loose = null;
  for (let k = 1 - b.rows.length; k <= a.rows.length - 1; k++) {
    const aEnd = a.rows.length, bEnd = k + b.rows.length;
    if ((a.top && k < 0) || (b.top && k > 0) || (a.bottom && bEnd > aEnd) || (b.bottom && bEnd < aEnd)) continue;
    let same = true, solid = false;
    for (let i = Math.max(0, k); i < Math.min(aEnd, bEnd); i++) {
      const x = a.rows[i], y = b.rows[i - k];
      if (x == null || y == null) continue;
      if (!alike(x, y, true)) { same = false; break; }
      if (x !== EMPTY_ROW) solid = true;
    }
    if (same && (solid || (a.top && b.top) || (a.bottom && b.bottom))) { found = k; n++; }
    else if (same) (loose = loose || []).push(k);
  }
  if (n === 1) return found;
  // no one place, but every place left gives the same items (a page of empty rows under a sparse tab): any will do.
  // Only for a side with nothing in it (as deco-tab.js): two stretches with items and no row in common is a row that
  // changed between the looks (a pickup), and end to end they'd make the tab too long (Rimmah's Etc, 2026-12-05)
  const blank = x => x.rows.every(r => r == null || r === EMPTY_ROW);
  if (n === 0 && loose && loose.length && (blank(a) || blank(b)) && loose.every(k => itemsKey(join(a, b, k)) === itemsKey(join(a, b, loose[0])))) return loose[0];
  return null;
}
const itemsKey = x => x.rows.filter(r => r != null && r !== EMPTY_ROW).join('|').split('|').filter(Boolean).sort().join(',') + (x.rows.includes(null) ? '?' : '');
function join(a, b, k) {
  const rows = [];
  for (let i = Math.min(0, k); i < Math.max(a.rows.length, k + b.rows.length); i++) {
    const x = i >= 0 && i < a.rows.length ? a.rows[i] : null, y = i - k >= 0 && i - k < b.rows.length ? b.rows[i - k] : null;
    rows.push(mergeRow(x, y));
  }
  return { rows, top: a.top || b.top, bottom: a.bottom || b.bottom, items: Object.assign({}, a.items, b.items) };
}
// the pictures in a row, slot by slot (counts left out)
const rowKeys = row => row.split('|').map(x => x ? x.slice(0, x.lastIndexOf(':')) : '').join('|');
// where a middle page sits in a tab of known length: the one offset where every row both the page and the memory know
// holds the same pictures slot by slot (counts may have moved), with at least one item among them; else null
function placeMid(T, pg) {
  let found = null, n = 0;
  for (let k = 1; k <= T.len - PAGE_ROWS - 1; k++) {
    let same = true, solid = false;
    for (let j = 0; j < pg.rows.length && same; j++) {
      const R = T.rows[k + j], y = pg.rows[j];
      if (!R || y == null) continue;
      if (!alike(R.b, y, false)) same = false;
      else if (rowKeys(R.b) !== EMPTY_ROW) solid = true;
    }
    if (same && solid) { found = k; n++; }
  }
  return n === 1 ? found : null;
}
// A tab's looks cover stretches of the run: from its rows' earliest first look to their latest look. A pickup line inside
// one is already in the bag's count; a line before, after or between them isn't (the rough Profit adds those). Kept with
// the rough Profit off too, so turning it on mid run knows where the looks were
function spanOf(T) {
  let from = Infinity, to = -Infinity;
  for (const R of T.rows) if (R) { from = Math.min(from, R.ta); to = Math.max(to, R.tb); }
  return to >= from ? { from, to } : null;
}
function closeSpan(T) { const sp = spanOf(T); if (sp && sp.to > sp.from) (T.spans || (T.spans = [])).push(sp); }
function lineInBag(T, t) {
  if (!T || T.firstT == null) return false;
  const cur = spanOf(T);
  return (T.spans || []).concat(cur ? [cur] : []).some(sp => t > sp.from && t <= sp.to);
}
// a row's counts into n by picture key, times sign
function rowCounts(n, row, sign) {
  for (const x of row.split('|')) { if (!x) continue; const i = x.lastIndexOf(':'), k = x.slice(0, i); n[k] = (n[k] || 0) + sign * +x.slice(i + 1); }
}
// ---- a party quest box opened during a run (spec 2026-12-15): what it gave is the party quest's, never the run's loot ----
// b: { id: the box, items: [{ id, name, qty }], the always potion among them }, t when its chat line was read. The bag, the pickup
// lines and the quickslots each leave it out where they counted it, so what nothing counted takes nothing off. The box itself
// left the bag, which is no loss (qty -1). Some items are in the game twice (two Elixirs, two Blue Potions), so the name does too. A line shows up to BOXED_NEAR_MS from the chat's, a bag look up to CHAT_LAG_MS before it
const BOXED_NEAR_MS = 10000, CHAT_LAG_MS = 3000, GIFT_MS = 20000;
function takeBoxed(s, t, b) {
  (s.boxed = s.boxed || []).push({ t, id: +b.id, qty: -1 }, ...b.items.filter(x => x.id != null && x.qty > 0).map(x => ({ t, id: +x.id, name: x.name, qty: x.qty })));
}
// a tab's change from each row's first look to its latest, by picture, without what boxes did to it: at most what the rows with the
// box between their looks gained of that picture (a box opened before the first look is in both)
function lootCounts(s, T) {
  const n = {}, off = {};
  for (const R of T.rows) if (R) { rowCounts(n, R.b, 1); rowCounts(n, R.a, -1); }
  for (const x of s.boxed || []) {
    const k = Object.keys(T.items).find(k => (T.items[k].ids || []).includes(x.id));
    if (!k) continue;
    const g = {};
    for (const R of T.rows) if (R && R.ta < x.t && R.tb >= x.t - CHAT_LAG_MS) { rowCounts(g, R.b, 1); rowCounts(g, R.a, -1); }
    const left = (g[k] || 0) - (off[k] || 0), take = x.qty > 0 ? Math.min(x.qty, Math.max(0, left)) : Math.max(x.qty, Math.min(0, left));
    off[k] = (off[k] || 0) + take;
  }
  for (const k of Object.keys(off)) n[k] -= off[k];
  return n;
}
// the pickup lines (places in s.pick.ev) that are a box's: the nearest one of the same item and amount, each box its own
function boxedLines(s) {
  const out = new Set(), K = s.pick, ev = (K && K.ev) || [], names = {};
  if (!s.boxed || !ev.length) return out;
  for (const [k, x] of Object.entries(K.items)) names[x.id != null ? x.id : k] = x.name;
  for (const x of s.boxed) if (x.qty > 0) {
    let best = -1;
    ev.forEach(([t, key, n], i) => {
      if (n !== x.qty || out.has(i) || Math.abs(t - x.t) > BOXED_NEAR_MS || (key !== x.id && names[key] !== x.name)) return;
      if (best < 0 || Math.abs(t - x.t) < Math.abs(ev[best][0] - x.t)) best = i;
    });
    if (best >= 0) out.add(best);
  }
  return out;
}
// how many of a rise of d on the quickslots a box just gave: neither found nor bought. The chat is read before the counts, which
// take a second read, so the box is known by then
function giftIn(s, sl, d, t) {
  let got = 0;
  for (const x of s.boxed || []) if ((x.id === sl.id || x.name === sl.name) && x.qty > 0 && t - x.t <= GIFT_MS && got < d) { const k = Math.min(d - got, x.qty - (x.slot || 0)); x.slot = (x.slot || 0) + k; got += k; }
  return got;
}
// Slots bought since the tab got its length (Rimmah's Use tab, 2026-12-16). The thumb stops once a row, len - 6 steps from top to
// bottom, so a stop between the old length's steps is a longer tab. Real stops read within 0.01 of their step
const AT_TOL = 0.02;
function grown(T, pg) {
  if (!pg.known) return false;
  const steps = T.len - PAGE_ROWS;
  if (steps < 1) return !(pg.top && pg.bottom);
  return !pg.top && !pg.bottom && pg.at != null && Math.abs(pg.at - Math.round(pg.at * steps) / steps) > AT_TOL;
}
// the two reads as one page, or null when they disagree on a row both are sure of or on where the scrollbar is
function samePage(a, b) {
  if (!a || typeof a !== 'object' || a.rows.length !== b.rows.length) return null;
  if (a.known && b.known && (a.top !== b.top || a.bottom !== b.bottom)) return null;
  if (!a.rows.every((x, i) => x == null || b.rows[i] == null || alike(x, b.rows[i], true))) return null;
  const k = b.known ? b : a;
  return { rows: b.rows.map((x, i) => mergeRow(x, a.rows[i])), items: Object.assign({}, a.items, b.items), top: k.top, bottom: k.bottom, known: a.known || b.known,
    at: a.at != null && b.at != null && Math.abs(a.at - b.at) <= AT_TOL ? b.at : null };
}
function takeBag(s, t, r) {
  if (!s.bag || s.bag.v !== 2) s.bag = newBag();   // a run carried over with the old shape starts fresh
  const B = s.bag;
  if (r.bagOpen === false) { B.open = false; return; }
  if (!B.open) { B.openT = t; B.seen = {}; B.countedT = null; }   // a new opening: no tab has been looked at yet in it (a tab read in full keeps its light, bagOpening)
  B.open = true;
  const bag = r.bag;
  if (!bag || !BAG_TABS.includes(bag.tab)) return;
  // not while the shop is open: its sales move rows about, and a row read half way through one would count twice
  if (s.shop && s.shop.open && t - s.shop.seen <= SHOP_GONE_MS) return;
  const T = B.tabs[bag.tab], read = pageOf(bag);
  // a page counts on its second read in a row. The two agree wherever both are sure: a row unsure on one (the pointer
  // over a slot) and a scrollbar hidden on one (a tooltip over it) take the other read's (Rimmah's Etc flip, 2026-11-24:
  // the top page never came twice alike, so the tab never got a length)
  const pg = samePage(T.pend, read);
  if (!pg) { T.pend = read; return; }
  T.pend = pg;
  { const sn = (B.seen || (B.seen = {}))[bag.tab] || (B.seen[bag.tab] = {}); sn.any = true; if (pg.top) sn.top = true; if (pg.bottom) sn.bottom = true; }
  Object.assign(T.items, pg.items);
  if (T.len != null && grown(T, pg)) {
    // its length is found again. Pages laid over the old one may have made loot up, so the rows go uncounted and their span isn't
    // closed (the pickup lines cover it). The top and bottom pages sit right at any length: seen whole in this opening, they stay
    const keep = (rows, top) => { const tb = rows[0] && rows[0].tb; return tb >= B.openT && rows.length === PAGE_ROWS && rows.every(R => R && R.tb === tb) ? [{ rows: rows.map(R => R.b), top, bottom: !top, items: {} }] : []; };
    T.strips = T.len > PAGE_ROWS ? keep(T.rows.slice(0, PAGE_ROWS), true).concat(keep(T.rows.slice(-PAGE_ROWS), false)) : [];
    T.len = null; T.rows = []; T.fullT = null;
  }
  if (T.len == null) {
    // no length yet: line the page up with every run of pages seen of the tab, joining runs it bridges
    let cur = pg;
    const strips = T.strips.slice();
    for (let i = 0; i < strips.length;) {
      const k = fit(strips[i], cur), k2 = k == null ? fit(cur, strips[i]) : null;
      if (k == null && k2 == null) { i++; continue; }
      cur = k != null ? join(strips[i], cur, k) : join(cur, strips[i], k2);
      strips.splice(i, 1); i = 0;
    }
    strips.push(cur); T.strips = strips.slice(-8);   // a bag left open while looting: each count change is a new run
    if (!(cur.top && cur.bottom) || cur.rows.includes(null)) return;   // every row known, top to bottom
    T.len = cur.rows.length; T.rows = cur.rows.map(row => ({ a: row, ta: t, b: row, tb: t })); T.fullT = t; T.strips = [];
    if (T.firstT == null) T.firstT = t;
    T.lastT = t;
    if (B.startT == null && BAG_TABS.every(tab => B.tabs[tab].len != null)) B.startT = t;
    return;
  }
  const k = pg.top ? 0 : pg.bottom ? T.len - PAGE_ROWS : placeMid(T, pg);
  if (k == null) return;
  T.lastT = t;
  // Against what the rows held at their last look, slot by slot. A slot it couldn't name on one read and could on the
  // other is a read put right, so it takes the name (never loot). One item where another was means the tab was laid out
  // anew (gathered, sorted, dragged about): what the tab came to so far is banked and its rows start over from this
  // look, since items changing places are no loot. A stack whose picture alone changed, in a row otherwise the same, is the
  // reader wobbling between two pictures: it keeps the name it had (never moved, never loot)
  const unk = bag.tab + '?', keyOf = x => x.slice(0, x.lastIndexOf(':')), named = (x, key) => key + x.slice(x.lastIndexOf(':'));
  let moved = false;
  for (let j = 0; j < pg.rows.length; j++) {
    const R = T.rows[k + j];
    if (pg.rows[j] == null || !R) continue;
    const x = R.b.split('|'), y = pg.rows[j].split('|'), a = R.a.split('|'), w = wobble(R.b, pg.rows[j], false);
    for (let c = 0; c < y.length; c++) {
      if (!x[c] || !y[c] || keyOf(x[c]) === keyOf(y[c])) continue;
      if (keyOf(y[c]) === unk) y[c] = named(y[c], keyOf(x[c]));
      else if (keyOf(x[c]) === unk) { x[c] = named(x[c], keyOf(y[c])); if (a[c] && keyOf(a[c]) === unk) a[c] = named(a[c], keyOf(y[c])); }
      else if (c === w && slotN(x[c]) === slotN(y[c]) && +slotN(x[c]) > 1) y[c] = named(y[c], keyOf(x[c]));
      else moved = true;
    }
    pg.rows[j] = y.join('|'); R.b = x.join('|'); R.a = a.join('|');
  }
  if (moved) {
    const L = lootOf(s);
    closeSpan(T); T.rows = []; T.fullT = null;
    if (L) B.banked = (B.banked || 0) + L.value - lootOf(s).value;
  }
  for (let j = 0; j < pg.rows.length; j++) {
    const row = pg.rows[j], i = k + j;
    if (row == null || i < 0 || i >= T.len) continue;
    const R = T.rows[i] || (T.rows[i] = { a: row, ta: t, b: row, tb: t });
    R.b = row; R.tb = t;
  }
  let all = true;
  for (let i = 0; i < T.len; i++) if (!T.rows[i]) all = false;
  if (all) { T.fullT = t; if (T.pre) correctSale(s, T, t); }
}
// The first full look at a tab after a sale (rough Profit): the bank took what was sold at its worth, the shop paid the NPC
// price. Of the items the tab held at the sale (its loot since the looks before it, plus lines up to the sale), the ones
// gone now were sold, so each one sold moves the bank by its NPC price less its worth
function correctSale(s, T, t) {
  const P = T.pre, B = s.bag, pots = potIds(s), now = {};
  T.pre = null;
  B.banked = (B.banked || 0) + (P.est || 0);   // the sale's guess goes; what the look shows replaces it
  for (const R of T.rows) if (R) rowCounts(now, R.b, 1);
  const linesBy = (from, to) => { const o = {}; for (const x of pickedItems(s, from, to)) for (const k of Object.keys(T.items)) if ((T.items[k].ids || []).includes(+x.id)) o[k] = (o[k] || 0) + x.n; return o; };
  const after = linesBy(P.spanTo, t), before = linesBy(P.spanTo, P.t);
  for (const k of new Set(Object.keys(P.counts).concat(Object.keys(after)))) {
    const it = T.items[k] || {};
    if (stockPic(it, pots)) continue;
    const gone = (P.counts[k] || 0) + (after[k] || 0) - (now[k] || 0), loot = (P.loot[k] || 0) + (before[k] || 0);
    if (gone > 0 && loot > 0) B.banked = (B.banked || 0) + Math.min(loot, gone) * ((it.price || 0) - worthKey(it));
  }
}
// The bag's three tabs while it is open (the pop-out's lights): '' not looked at yet, 'fix' looked at in this opening but not
// every row read yet, 'done' read in full. A tab read in full stays done, across openings too (Rimmah, 2026-11-24: Equip went
// grey while flipping, as if it hadn't caught it). countedT: when all three were done with a tab looked at in this opening
function bagOpening(s) {
  const B = s && s.bag && s.bag.v === 2 ? s.bag : null;
  if (!B || !B.open) return null;
  return { openT: B.openT, countedT: B.countedT == null ? null : B.countedT, tabs: BAG_TABS.map(tab => { const n = (B.seen || {})[tab], T = B.tabs[tab];
    // every row known: a long tab's top and bottom pages alone leave its middle unread
    let done = T.len != null;
    for (let i = 0; done && i < T.len; i++) if (!T.rows[i]) done = false;
    return { tab, state: done ? 'done' : n && n.any ? 'fix' : '' }; }) };
}
function markCounted(s, t) {
  const o = bagOpening(s), B = s.bag;
  if (o && o.countedT == null && o.tabs.every(x => x.state === 'done') && Object.values(B.seen || {}).some(n => n.any)) B.countedT = t;
}
// which tabs have a length (the three ticks of the start flip)
function bagTabs(s) {
  const B = s && s.bag, o = {};
  for (const tab of BAG_TABS) o[tab] = !!(B && B.v === 2 && B.tabs[tab].len != null);
  return o;
}
// loot since the start flip, at the NPC price: { value, items (best drop first, then by value), best, banked, tabs }, or
// null until all three tabs have a length. Every row counts what it held at its latest look minus its first; banked is
// what earlier stretches came to, less what was sold (Task 3). tabs: how many tabs have had every row looked at since
// the last sale. Pictures shared with a quickslot potion are left out (the quickslots count those). Best drop: scrolls
// by grade, then equips, then other Use items, by price; never Etc
const BEST_KIND = { scroll: 3, equip: 2, use: 1 };
// the quickslot potions' ids (a picture or a line of one is stock, never loot)
function potIds(s) {
  const pots = new Set();
  for (const sl of Object.values(s.slots).concat(s.retired || [])) if (sl.id) pots.add(+sl.id);
  return pots;
}
// ammo the player uses up as they fight (arrows 206, stars 207, bullets 233): stock like the quickslot potions, never loot
// (kev, 2026-11-23: an Assassin's thrown stars came off Profit as a loss)
const AMMO = new Set([206, 207, 233]);
const isAmmo = id => AMMO.has(Math.floor(+id / 10000));
// a bag picture that is stock, not loot: one shared with a quickslot potion, or ammo
const stockPic = (it, pots) => (it.pot || []).some(id => pots.has(+id)) || (it.ids || []).some(isAmmo);
// With the rough Profit on (CFG.ROUGH), the bag counts at worth like the lines (an item on two pictures takes the lower),
// and from the first tab with a length, not only once all three have one
function lootOf(s) {
  const B = s.bag;
  if (!B || B.v !== 2 || (CFG.ROUGH ? !BAG_TABS.some(tab => B.tabs[tab].len != null) : B.startT == null)) return null;
  const pots = potIds(s);
  const n = {}, meta = {};
  let tabs = 0;
  for (const tab of BAG_TABS) {
    const T = B.tabs[tab];
    if (T.fullT != null) tabs++;
    Object.assign(meta, T.items);
    const c = lootCounts(s, T);
    for (const k of Object.keys(c)) n[k] = (n[k] || 0) + c[k];
  }
  const items = [];
  for (const k of Object.keys(n)) {
    const it = meta[k] || {};
    if (!n[k] || stockPic(it, pots)) continue;
    if (CFG.ROUGH) { const each = worthKey(it); items.push({ key: k, name: it.name, n: n[k], price: each, value: n[k] * each, kind: it.kind, rank: it.rank || 0, ids: it.ids || [] }); continue; }
    items.push({ key: k, name: it.name, n: n[k], price: it.price || 0, value: n[k] * (it.price || 0), kind: it.kind, rank: it.rank || 0 });
  }
  const best = items.filter(i => i.n > 0 && BEST_KIND[i.kind])
    .sort((x, y) => BEST_KIND[y.kind] - BEST_KIND[x.kind] || (x.kind === 'scroll' ? y.rank - x.rank : 0) || y.price - x.price)[0] || null;
  items.sort((x, y) => (x === best ? -1 : y === best ? 1 : y.value - x.value));
  return { value: (B.banked || 0) + items.reduce((a, i) => a + i.value, 0), items, best, banked: B.banked || 0, tabs };
}

/* ---------- pace: the last 5 and 10 minutes, and since a reset (live only, a saved row leaves them out) ---------- */

const TRAIL_MS = 10000, TRAIL_KEEP = 11 * 60000;
function usedById(s) {
  const by = {};
  for (const sl of Object.values(s.slots).concat(s.retired || [])) if (sl.id && sl.used) by[sl.id] = (by[sl.id] || 0) + sl.used;
  return by;
}
// where the session stood at t: EXP and percent gained, active time, and each potion drunk so far (costed later, at the
// prices as they are then, so a corrected price counts for the windows too)
// found: quickslot potions picked up so far, by item id (stock that cost nothing)
function foundById(s) {
  const by = {};
  for (const sl of Object.values(s.slots).concat(s.retired || [])) if (sl.id && sl.found) by[sl.id] = (by[sl.id] || 0) + sl.found;
  return by;
}
const snap = (s, t) => ({ t, exp: s.gainExp, pct: s.gainPct, active: s.activeMs, grind: s.grindMs, free: s.expFree, lost: s.lostExp || 0, used: usedById(s), found: foundById(s) });
// a snapshot every 10 seconds, kept back to one older than the longest window
function keepTrail(s, t) {
  const tr = s.trail || (s.trail = []);
  if (tr.length && t - tr[tr.length - 1].t < TRAIL_MS) return;
  tr.push(snap(s, t));
  while (tr.length > 2 && tr[1].t <= t - TRAIL_KEEP) tr.shift();
}
// Reset average: a fresh average from now on, the session's own numbers untouched
function mark(s, t) { s.mark = snap(s, t); }
// rates from an earlier snapshot to now; null under a minute of active time between them. Potions go over that active
// time. EXP an hour goes over the grinding in it (the stretches between kills that counted, each credited at the kill
// that ends it, so the kills and their stretches pair up with no fence post), less the EXP of a kill that ended an idle
// spell, which came with no time; null under a minute of grinding, where the run's own number shows instead
function between(s, a, now) {
  const act = now.active - a.active;
  if (act < 60000) return null;
  const hrs = act / 3600000, price = {};
  for (const sl of (s.retired || []).concat(Object.values(s.slots))) if (sl.id) price[sl.id] = sl.price || 0;
  let cost = 0;
  for (const id of Object.keys(now.used)) cost += ((now.used[id] || 0) - (a.used[id] || 0)) * (price[id] || 0);
  const pct = now.pct - a.pct, exp = now.exp - a.exp;
  const grind = a.grind == null || now.grind == null ? null : now.grind - a.grind, free = grind == null ? 0 : (now.free || 0) - (a.free || 0);
  // expMsOf's rule for a window: the EXP that came with no time is left out while it is at most half of what the window
  // earned (deaths aside); past half there is no number for it, and the switch shows the run's
  const lost = a.lost == null || now.lost == null ? 0 : now.lost - a.lost, earned = exp + lost;
  const expHr = grind == null || grind < 60000 || (free > 0 && free * 2 > earned) ? null : (free > 0 ? exp * (earned - free) / earned : exp) / (grind / 3600000);
  // earnHr: expHr with what deaths took put back, for kills a minute (a death takes EXP away, not kills)
  const earnHr = expHr == null ? null : (earned - Math.max(0, free)) / (grind / 3600000);
  return { t: a.t, mins: act / 60000, expHr, earnHr, costHr: cost / hrs, per1: pct >= 0.3 && cost > 0 ? cost / pct : null };
}

/* ---------- which map a run belongs to ---------- */

// EXP earned with no map known (the page starts blank, and a map the reader can't name stays blank, Rimmah 2026-11-09) is kept under
// NO_MAP, a place like any other: a map read for a few kills doesn't take the run, and NO_MAP on top leaves the run on no map
const NO_MAP = '';
// where EXP earned now counts: the map the game shows, else the map the run started on (picked or read), else nowhere known
const hereOf = s => (s.mapNow != null ? s.mapNow : s.mapId != null ? s.mapId : NO_MAP);
function creditMap(s, exp) {
  const M = s.mapExp || (s.mapExp = {}), here = hereOf(s);
  M[here] = (M[here] || 0) + exp;
  const top = Object.keys(M).reduce((a, b) => (M[b] > M[a] ? b : a));
  s.mapId = top === NO_MAP ? null : +top;
}
// a pick by hand: the map the reader had was wrong (or there wasn't one), so what was earned there goes with the pick
function pickMap(s, id) {
  const M = s.mapExp, from = hereOf(s);
  if (M && String(from) !== String(id) && M[from]) {
    M[id] = (M[id] || 0) + M[from]; delete M[from];
    for (const m of s.minutes) if (m.exp > 0 && String(m.map == null ? NO_MAP : m.map) === String(from)) m.map = +id;
    for (const a of (s.pick && s.pick.at) || []) if (String(a[1]) === String(from)) a[1] = +id;
  }
  s.mapNow = id; s.mapId = id;
}
// a saved run's maps from its minutes (since 2026-12-11 a minute's eighth number is the map its EXP came from): each map's
// share of the grinding time (w) and of the EXP (e). An older run, and a minute with no map read, go on the run's map_id
const PARTS = new WeakMap();   // standing() asks for every run once per row drawn: keep the answer with the run's minutes (a saved row's minutes aren't edited in place)
function mapParts(r) {
  const hit = Array.isArray(r.minutes) && PARTS.get(r.minutes);
  if (hit && hit.m === r.map_id) return hit.p;
  const p = mapPartsOf(r);
  if (Array.isArray(r.minutes)) PARTS.set(r.minutes, { m: r.map_id, p });
  return p;
}
function mapPartsOf(r) {
  const list = (Array.isArray(r.minutes) ? r.minutes : []).filter(Array.isArray);
  if (!list.some(m => m[7] != null)) return r.map_id != null ? [{ id: +r.map_id, w: 1, e: 1 }] : [];
  const timed = list.some(m => m[5] > 0), P = {};
  let W = 0, E = 0;
  for (const m of list) {
    const id = m[7] != null ? m[7] : r.map_id, w = timed ? m[5] || 0 : m[1] > 0 ? 1 : 0, e = Math.max(0, m[1] || 0);
    W += w; E += e;
    if (id == null) continue;
    const p = P[id] || (P[id] = { id: +id, w: 0, e: 0 }); p.w += w; p.e += e;
  }
  return Object.values(P).map(p => ({ id: p.id, w: W ? p.w / W : 0, e: E ? p.e / E : 0 })).filter(p => p.w > 0 || p.e > 0);
}
// spots (spec 2026-12-15-self-running-sessions): the maps of a session or a saved row, worked out from its minutes. A map is one
// once it has SPOT_MIN minutes of grinding in it all told; the ones under that are on the way, EXP with no map read is unread, and
// idle is the rest of the clock, so the times add up to mins. A run whose minutes have no map at all is all on its own map
// -> { spots: [{ id, mins, exp, expHr }] by time, way: { mins, exp }, unread: { mins, exp }, idle, mins }
const SPOT_MIN = 3;
function spotsOf(r) {
  const row = 'map_id' in r, own = row ? r.map_id : r.mapId, rate = row ? expMinOf(r) : expMsOf(r) / 60000, mins = row ? r.active_min || 0 : r.activeMs / 60000;
  const ms = (r.minutes || []).filter(Boolean).map(m => Array.isArray(m) ? { exp: m[1] || 0, g: (m[5] || 0) * 1000, map: m[7] } : m);
  const timed = ms.some(m => m.g > 0), home = own == null || ms.some(m => m.map != null) ? NO_MAP : own, P = {};
  let last = home, W = 0;
  for (const m of ms) {
    const w = timed ? m.g || 0 : m.exp ? 1 : 0;
    if (!w && !m.exp) continue;
    const id = m.map != null ? m.map : m.exp > 0 ? home : last, p = P[id] || (P[id] = { id, w: 0, exp: 0 });   // a death's minute has no map of its own
    p.w += w; p.exp += m.exp; last = id; W += w;
  }
  if (!ms.length && own != null) { P[own] = { id: own, w: 1, exp: r.exp || 0 }; W = 1; }
  const out = { spots: [], way: { mins: 0, exp: 0 }, unread: { mins: 0, exp: 0 }, idle: 0, mins };
  for (const p of Object.values(P)) {
    const m = timed ? p.w / 60000 : W ? p.w / W * rate : 0, over = W ? p.w / W * rate : 0;   // over: what EXP an hour goes over, as the run's own (expMsOf)
    if (p.id !== NO_MAP && m >= SPOT_MIN) { out.spots.push({ id: +p.id, mins: m, exp: p.exp, expHr: over > 0 ? p.exp / (over / 60) : null }); continue; }
    const to = p.id === NO_MAP ? out.unread : out.way;
    to.mins += m; to.exp += p.exp;
  }
  out.spots.sort((a, b) => b.mins - a.mins);
  out.idle = Math.max(0, mins - out.way.mins - out.unread.mins - out.spots.reduce((a, p) => a + p.mins, 0));
  return out;
}

/* ---------- one reading ---------- */

// reading: { t, exp, pct, level, counts: [{ key, id, name, price, value }], party }; any part null when unread
/* ---------- Pickup lines ----------
   What the game's pickup lines said, kept beside the session. With CFG.ROUGH on they are the Profit (roughOf); off, nothing
   reads them for money. A line counts within CFG.idleMs of a kill, and an EXP line is a kill too (the EXP bar can be covered):
   mesos that move any other time (a trade, a market sale) are no grinding.
   s.pick is live only (not in toRow) and plain JSON, so it travels with the running session across a reload. */
// what a picked up item is worth on the live log: its FM price when data/loot-worth.json has one (the worth rule in
// tools/make-loot-worth.js), else its NPC price. W is that file, set by grind.js once it loads
let W = null;
function setWorth(w) { W = w && w.fm ? w : null; }
function worthOf(id, npc, tab) {
  const fm = W && id != null ? W.fm[id] : null;
  return fm != null ? { each: fm, src: 'fm' } : { each: npc || 0, src: 'npc' };
}
// what a party quest prize is worth: known by its name alone, so a name two ids share (Elixir) has its FM price too
function prizeWorth(id, name, npc) {
  const w = worthOf(id, npc), twin = W && W.twins ? W.twins[String(name).trim().toLowerCase()] : null;
  return w.src !== 'fm' && twin != null ? { each: twin, src: 'fm' } : w;
}
// a bag picture's worth: the lowest worth of the items it can be (a shared picture can't tell them apart), else its NPC price
function worthKey(it) {
  return it.ids && it.ids.length ? Math.min(...it.ids.map(id => worthOf(id, it.price).each)) : it.price || 0;
}
// the named item lines in (fromT, toT], each { t, id, name, tab, n, npc }; quickslot potions (stock, not loot) and what a party
// quest box gave left out
function pickedItems(s, fromT, toT) {
  const K = s.pick;
  if (!K || !K.ev) return [];
  const byId = {}, pots = potIds(s), boxed = boxedLines(s), out = [];
  for (const x of Object.values(K.items)) if (x.id != null && byId[x.id] == null) byId[x.id] = x;
  for (const [i, [t, key, n]] of K.ev.entries()) {
    if (boxed.has(i) || !(t > fromT && t <= toT) || (typeof key === 'string' && key[0] === '?')) continue;
    const x = typeof key === 'string' ? K.items[key] : byId[key];
    if (!x || (x.id != null && (pots.has(+x.id) || isAmmo(x.id)))) continue;
    out.push({ t, id: x.id, name: x.name, tab: x.tab, n, npc: x.npc });
  }
  return out;
}
// items: [{ id, name, tab, qty, npc }], the id and NPC price known only for a named line; mesos: [amount | null]
function takePickup(s, t, p) {
  const K = s.pick || (s.pick = { items: {}, unnamed: { Equip: 0, Use: 0, Etc: 0 }, equips: 0, mesos: { sum: 0, unsure: 0 }, lines: 0, lastLineT: null, cum: [], counted: 0 });
  K.ev = K.ev || []; K.mev = K.mev || [];
  if (linesDead(s)) s.deadT = t;   // back from a stretch with none read: what it missed was pickups (stretch)
  if (p.exp && p.exp.length) { lineSign(s, t, p.exp.length); s.lineKillT = t; }
  s.lineG = s.grindMs || 0;   // a line of any kind was read: the lines aren't dead
  const near = t - Math.max(s.lastKillT || 0, s.lineKillT || 0) <= CFG.idleMs;
  // where they were picked up: [t, map], a new one when the map changes (lootMaps)
  const here = hereOf(s), at = K.at || (K.at = []);
  if (near && p.items && p.items.length && (!at.length || at[at.length - 1][1] !== here)) at.push([t, here]);
  for (const it of (near && p.items) || []) {
    const n = it.qty == null ? 1 : it.qty, tab = it.tab, id = it.id != null ? it.id : null;
    K.ev.push([t, id != null ? id : it.name != null ? tab + '|' + it.name : '?' + tab, n]);
    // an equip the reader can't name has no value until the bag names it
    if (it.name == null) { if (tab === 'Equip') K.equips += n; else if (K.unnamed[tab] != null) { K.unnamed[tab] += n; K.counted += n; } continue; }
    if (tab !== 'Equip') K.counted += n;
    const k = tab + '|' + it.name, x = K.items[k] || (K.items[k] = { id, name: it.name, tab, count: 0, npc: null, lastT: t });
    if (x.id == null && id != null) x.id = id;
    if (it.npc != null) x.npc = it.npc;
    x.count += n; x.lastT = t;
  }
  for (const m of (near && p.mesos) || []) { K.mev.push([t, m == null ? null : m]); if (m == null) K.mesos.unsure++; else K.mesos.sum += m; }
  if (near && p.lines > 0) { K.lines += p.lines; K.lastLineT = t; }
  K.cum.push([t, K.counted]);
  if (p.exp && p.exp.length) takeExpLines(s, t, p.exp, p.mobs);
}
// the live loot log: a row per item, newest first, each at its worth; lines it couldn't name are counts with no value
function logOf(s) {
  const K = s.pick, off = new Map();
  for (const i of boxedLines(s)) { const [, key, n] = K.ev[i]; off.set(key, (off.get(key) || 0) + n); }
  const rows = K ? Object.entries(K.items).map(([k, x]) => {
    const w = worthOf(x.id, x.npc, x.tab), count = x.count - (off.get(x.id != null ? x.id : k) || 0);
    return { id: x.id, name: x.name, tab: x.tab, count, each: w.each, src: w.src, npc: x.npc, value: w.each * count, lastT: x.lastT };
  }).filter(r => r.count > 0).sort((a, b) => b.lastT - a.lastT) : [];
  return { rows, unnamed: K ? (K.unnamed.Use || 0) + (K.unnamed.Etc || 0) : 0, equips: K ? K.equips : 0, date: W ? W.date || null : null };
}
// loot by map (spec 2026-12-17-run-tab): a run's card keeps what each map gave, as [map, minutes, [[id, n] or [name, n, worth of one]]],
// the rows worth the most and the maps with the most time: the account refuses a card over 24,000 bytes (grind-limits.sql), and the card's
// two lists fill most of it when they're full (db.test.js saves the biggest one). The same lines as logOf's, each on the map it was picked up on
// (s.pick.at; with no map read, the run's own, as mapParts). row: the run as saved. null with nothing named
const LOOT_KEPT = 140, MAPS_KEPT = 20, CARD_CHARS = 14000;
function lootMaps(s, row, room) {
  const K = s.pick, boxed = boxedLines(s), byId = {}, at = (K && K.at) || [], parts = mapParts(row), P = {};
  let a = -1;
  // a run begun before the maps were kept (the page reloaded into a newer version) over more than one map: its first loot can't be placed
  if (K && K.ev && K.ev.length && parts.length > 1 && (!at.length || K.ev[0][0] < at[0][0])) return null;
  for (const x of Object.values((K && K.items) || {})) if (x.id != null && !byId[x.id]) byId[x.id] = x;
  ((K && K.ev) || []).forEach(([t, key, n], i) => {
    while (a + 1 < at.length && at[a + 1][0] <= t) a++;
    const x = typeof key === 'string' ? K.items[key] : byId[key], on = at[a], map = on && on[1] !== NO_MAP ? on[1] : s.mapId;
    if (!x || map == null || boxed.has(i)) return;
    const k = x.id != null ? +x.id : x.name, each = worthOf(x.id, x.npc).each, p = P[map + '|' + k] || (P[map + '|' + k] = { map: +map, k, n: 0, each });
    p.n += n;
  });
  const rows = Object.values(P).filter(p => p.n > 0).sort((a, b) => b.n * b.each - a.n * a.each || b.n - a.n).slice(0, room);
  if (!rows.length) return null;
  const ids = [...new Set(parts.map(p => p.id).concat(rows.map(p => p.map)))];
  return ids.map(id => [id, Math.round(((parts.find(p => p.id === id) || { w: 0 }).w) * row.active_min * 10) / 10,
    rows.filter(p => p.map === id).map(p => typeof p.k === 'number' ? [p.k, p.n] : [p.k, p.n, p.each])]).sort((a, b) => b[1] - a[1]).slice(0, MAPS_KEPT);
}
// every run's loot by map. runs: saved rows, each with its card's loot as got ({ maps, log, items }); one saved before maps were kept counts
// only when it stayed on one map. cellIds(key): the items a bag picture can be, each(id): what one is worth now
// -> { maps: [{ id, runs, mins, worth, rows: [{ k: id or name, n, each, worth }] }], both by worth, left: runs with loot that can't be split }
function lootByMap(runs, cellIds, each) {
  const M = {};
  let left = 0;
  for (const r of runs) {
    const g = r.got || {};
    let maps = g.maps;
    if (!maps) {
      const list = g.log && g.log.length ? g.log.map(x => x.id != null ? [+x.id, x.count] : [x.name, x.count, x.each || 0])
        : (g.items || []).map(x => { const ids = x.ids && x.ids.length ? x.ids : cellIds(x.key); return ids.length === 1 ? [+ids[0], x.n] : [x.name, x.n, x.price || 0]; });
      if (!list.some(x => x[1] > 0)) continue;
      const p = Array.isArray(r.minutes) ? mapParts(r) : [];   // the device drops an old run's minutes: where it went isn't known
      if (p.length !== 1 || p[0].id !== +r.map_id) { left++; continue; }
      maps = [[p[0].id, r.active_min || 0, list]];
    }
    for (const [id, mins, list] of maps) {
      const m = M[id] || (M[id] = { id, runs: 0, mins: 0, got: new Map() });
      m.runs++; m.mins += mins;
      for (const [k, n, e] of list) if (n > 0) { const x = m.got.get(k) || { k, n: 0, each: typeof k === 'number' ? each(k) : e || 0 }; x.n += n; m.got.set(k, x); }
    }
  }
  const maps = Object.values(M).filter(m => m.got.size).map(m => {
    const rows = [...m.got.values()].map(x => Object.assign(x, { worth: x.n * x.each })).sort((a, b) => b.worth - a.worth || b.n - a.n);
    return { id: m.id, runs: m.runs, mins: m.mins, worth: rows.reduce((a, x) => a + x.worth, 0), rows };
  }).sort((a, b) => b.worth - a.worth);
  return { maps, left };
}
// mesos the lines saw in (fromT, toT]: the sure amounts, and each unsure line counted as the whole run's average sure line
// (0 with no sure line at all)
function lineMesos(s, fromT, toT) {
  const ev = (s.pick && s.pick.mev) || [], sure = ev.filter(e => e[1] != null);
  const avg = sure.length ? sure.reduce((a, e) => a + e[1], 0) / sure.length : 0;
  return Math.round(ev.filter(e => e[0] > fromT && e[0] <= toT).reduce((a, e) => a + (e[1] != null ? e[1] : avg), 0));
}
// items the lines counted by time t (equips left out)
function countedBy(s, t) {
  const c = (s.pick && s.pick.cum) || [];
  let n = 0;
  for (const e of c) { if (e[0] <= t) n = e[1]; else break; }
  return n;
}
// NO_LINES_MS of grinding with no line of any kind read. s.lineG: the grinding clock at the last one, or when the page began reading them
const NO_LINES_MS = 5 * 60000;
function linesDead(s) { return !!s && s.lineG != null && s.grindMs - s.lineG >= NO_LINES_MS; }
// a minute of it already: the player is asked to clear the corner the lines show in. Every kill prints one
function linesQuiet(s) { return !!s && s.lineG != null && s.grindMs - s.lineG >= 60000; }
function pickups(s) {
  const K = s.pick || { items: {}, unnamed: { Equip: 0, Use: 0, Etc: 0 }, equips: 0, mesos: { sum: 0, unsure: 0 }, lines: 0, lastLineT: null };
  return { items: Object.values(K.items).map(x => Object.assign({}, x)), unnamed: Object.assign({}, K.unnamed), equips: K.equips, mesos: Object.assign({}, K.mesos), lines: K.lines, lastLineT: K.lastLineT };
}

// ---- party kills (spec 2026-11-28-party-kills-design.md): how much of your EXP came from the party ----
// The pickup record's exp is the EXP and bonus rows born in that read, top to bottom (PickupLines.readExp: { kind E or B,
// colour, amount } or null for one it couldn't read), and mobs the EXP of each monster on the map. The two lines of a kill
// come together, the EXP line first: a bonus line in the same read or the next (within KILL.pairMs) pairs with it, a row
// that couldn't be read breaks the pair, and a bonus whose percent fits no party (10% to 55%, one point either way) is out.
// An EXP line with no bonus line is a solo kill, all yours, but only when no bonus line came in the last minute (in a
// party it is a bonus line missed). Each kill: [t, share, bonus or null, white 1 or 0, bonus percent, party size, segment].
// The party size is from the most common bonus percent of the last 10 kills (mostly one hitter; a small share's percent
// can't be told within a point, so only a share of 15 or more counts and an odd one mustn't move it): 10% or 15% is 2,
// 20% or 25% 3, 30% and up 4 or more.
// The kills split by segment (party size, level and the map's monsters, since each changes the floor); see fitSeg.
// s.kills is live only and plain JSON; toRow keeps the split as each minute's seventh number.
const KILL = { pairMs: 1500, soloMs: 60000, window: 10, sizeShare: 15 };
const BONUS_PCT = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
function bonusPct(e, b) {
  let best = null;
  for (const p of BONUS_PCT) { const d = Math.abs(b - e * p / 100); if (d <= 1 && (best == null || d < best.d)) best = { p, d }; }
  return best ? best.p : null;
}
const sizeOfPct = p => p >= 30 ? 4 : p >= 20 ? 3 : 2;
// the most common value (a tie goes to the lower)
function modeOf(xs) { const n = {}; for (const x of xs) n[x] = (n[x] || 0) + 1; return +Object.keys(n).sort((a, b) => n[b] - n[a] || a - b)[0]; }
// a segment's plain bonus percent (one hitter): the lowest one at least 15% of its kills carry (an odd small share can read low)
function plainOf(list) { const n = {}; for (const k of list) n[k[4]] = (n[k[4]] || 0) + 1; const need = Math.max(1, 0.15 * list.length); return Math.min(...Object.keys(n).filter(p => n[p] >= need).map(Number)); }
function killBook(s) { return s.kills || (s.kills = { ev: [], pend: null, lastBonusT: null, recent: [], fit: {} }); }
function lineParty(s, t, size) { const b = bucket(s, t); b.lineParty = Math.max(b.lineParty || 0, size); b.party = b.lineParty; }
function loneKill(s, K) {
  const x = K.pend; K.pend = null;
  if (K.lastBonusT != null && x.t - K.lastBonusT <= KILL.soloMs) return;
  K.ev.push([x.t, x.e, null, x.w, 0, 1, '1|' + (s.level || 0) + '|' + x.set]); lineParty(s, x.t, 1);
}
function takeExpLines(s, t, exp, mobs) {
  const K = killBook(s), set = (mobs || []).filter(x => x > 0).sort((a, b) => a - b).join(',');
  for (const x of exp) {
    if (K.pend && t - K.pend.t > KILL.pairMs) loneKill(s, K);
    if (!x || x.amount == null) { K.pend = null; continue; }
    if (x.kind === 'E') { if (K.pend) loneKill(s, K); K.pend = { t, e: x.amount, w: x.colour === 'white' ? 1 : 0, set }; continue; }
    if (x.kind !== 'B') continue;
    K.lastBonusT = t;   // any bonus line read says you are in a party, paired or not
    if (!K.pend) continue;
    const k = K.pend, p = bonusPct(k.e, x.amount); K.pend = null;
    if (p == null) continue;
    if (k.e >= KILL.sizeShare) { K.recent.push(p); if (K.recent.length > KILL.window) K.recent.shift(); }
    // a small share before any size is known waits for the kills around it (splitKills)
    const size = K.recent.length ? sizeOfPct(modeOf(K.recent)) : null;
    K.ev.push([k.t, k.e, x.amount, k.w, p, size, size ? size + '|' + (s.level || 0) + '|' + k.set : null, (s.level || 0) + '|' + k.set]); if (size) lineParty(s, k.t, size);
  }
}
// The floor (0.8 x your level / eligible levels) is the share of a kill you did no damage to, over the monster's EXP; your
// part of a kill's damage is (share / monster EXP - floor) / 0.2. With one hitter (the segment's plain bonus percent) a
// yellow line is the party's whole (part 0) and a white one yours (part 1); with more, any part. Each plain kill offers a
// floor for each monster (share / EXP, or that less 0.2 for a white one), and the floor kept is the one that fits the most
// kills (part within 0 to 1, one point of slack on the share), then the one whose parts sit closest to what their colour
// says. A kill goes to the monster that fits it best; one no monster fits is left out, as is one whose bonus percent is
// under the plain one (more hitters only add to it). Kept per segment until it grows.
function partOf(f, e, X, plain, w) {
  const part = (e / X - f) / 0.2, tol = 1 / (0.2 * X);
  if (part < -tol || part > 1 + tol) return null;
  return { part: Math.max(0, Math.min(1, part)), cost: !plain ? Math.min(Math.abs(part), Math.abs(1 - part)) : w ? Math.abs(1 - part) : Math.abs(part) };
}
function bestPart(f, e, mobs, plain, w) {
  let best = null;
  for (const X of mobs) { const r = partOf(f, e, X, plain, w); if (r && (!best || r.cost < best.cost)) best = r; }
  return best;
}
function fitSeg(K, seg, list) {
  const c = K.fit[seg];
  if (c && c[0] === list.length) return c[1];
  const mobs = seg.split('|')[2].split(',').filter(Boolean).map(Number);
  let f = null;
  if (mobs.length) {
    const low = plainOf(list), groups = {};
    for (const k of list) { if (k[4] < low) continue; const key = k[1] + '|' + k[3] + '|' + (k[4] === low ? 1 : 0); (groups[key] || (groups[key] = { e: k[1], w: k[3], plain: k[4] === low, n: 0 })).n++; }
    // the lowest floor there is: you and five more at the level cap. Under it the monsters are another map's
    const L = +seg.split('|')[1] || 0, least = 0.8 * L / (L + 500) * 0.9;
    const G = Object.values(groups), cand = new Set();
    for (const g of G) if (g.plain) for (const X of mobs) { const r = g.e / X - (g.w ? 0.2 : 0); if (r > least && r <= 0.8) cand.add(Math.round(r * 1e5) / 1e5); }
    let best = null;
    for (const fc of cand) {
      let fits = 0, cost = 0;
      for (const g of G) { const r = bestPart(fc, g.e, mobs, g.plain, g.w); if (r) { fits += g.n; cost += g.n * r.cost; } }
      if (!best || fits > best.fits || (fits === best.fits && cost < best.cost - 1e-9)) best = { f: fc, fits, cost };
    }
    f = best ? best.f : null;
  }
  K.fit[seg] = [list.length, f];
  return f;
}
// each kill read and its split: [{ t, own, all }] for the kills that fit, plus the floor and size of the latest kill
// (the last answer is kept until a kill is added: several parts ask for it after each read, 20 ms for a run of 5 hours)
const splitCache = new WeakMap();
function splitKills(s) {
  const K = s.kills;
  if (!K) return { kills: [], floor: null, size: null };
  const k = [K.ev.length, K.ev.length ? K.ev[K.ev.length - 1][0] : 0, K.pend ? K.pend.t : '', K.lastBonusT, s.level].join('|'), was = splitCache.get(K);
  if (was && was.k === k && was.ev === K.ev) return was.v;
  const v = splitNow(s); splitCache.set(K, { k, ev: K.ev, v });
  return v;
}
function splitNow(s) {
  const K = s.kills, out = [];
  if (!K || !K.ev.length) return { kills: out, floor: null, size: null };
  // an EXP line still waiting for its bonus line shows as a solo kill when it would be one
  let ev = K.pend && (K.lastBonusT == null || K.pend.t - K.lastBonusT > KILL.soloMs) ? K.ev.concat([[K.pend.t, K.pend.e, null, K.pend.w, 0, 1, '1|' + (s.level || 0) + '|' + K.pend.set]]) : K.ev;
  // a kill read before the party size was known takes the segment of the first party kill after it that knew it, and
  // waits (left out) until there is one
  if (ev.some(k => k[6] == null)) { let next = null; ev = ev.slice().reverse().map(k => k[6] == null ? (next ? k.slice(0, 5).concat([next[5], next[6]]) : k) : (k[2] != null && (next = k), k)).reverse().filter(k => k[6] != null); }
  if (!ev.length) return { kills: out, floor: null, size: null };
  const segs = {};
  for (const k of ev) if (k[2] != null) (segs[k[6]] || (segs[k[6]] = [])).push(k);
  const floors = {}, lows = {};
  for (const [seg, list] of Object.entries(segs)) { floors[seg] = fitSeg(K, seg, list); lows[seg] = plainOf(list); }
  for (const k of ev) {
    const all = k[1] + (k[2] || 0);
    if (k[2] == null) { out.push({ t: k[0], own: all, all }); continue; }
    const f = floors[k[6]]; if (f == null || k[4] < lows[k[6]]) continue;
    const r = bestPart(f, k[1], k[6].split('|')[2].split(',').filter(Boolean).map(Number), k[4] === lows[k[6]], k[3]);
    if (r) out.push({ t: k[0], own: r.part * all, all, part: r.part, x: k[1] / (f + 0.2 * r.part) });   // x: the monster's whole EXP
  }
  const last = ev[ev.length - 1];
  return { kills: out, floor: last[2] != null ? floors[last[6]] : null, size: last[5] };
}
// the split for the Grind window: kills read, your own kills' EXP and all the lines' EXP, the part from the party (null
// with no lines read), the party size (1 solo, 4 for 4 or more) and the floor. The part goes by each minute's bar EXP
// (2026-12-19), since the lines are read unevenly and a solo stretch shows few of them; by the lines alone before the bar
// has any. A saved run has only its minutes' seventh number: the same part, and an older run has none
function partyKills(s) {
  if (s.kills && s.kills.ev.length) {
    const S = splitKills(s), own = S.kills.reduce((a, k) => a + k.own, 0), all = S.kills.reduce((a, k) => a + k.all, 0);
    let bar = 0, mine = 0; ownByMinute(s, S).forEach((v, i) => { if (v != null) { bar += Math.max(0, s.minutes[i].exp); mine += v; } });
    return { kills: S.kills.length, own: Math.round(own), all, fromParty: bar > 0 ? Math.max(0, (bar - mine) / bar) : all ? (all - own) / all : null, size: S.size, floor: S.floor };
  }
  const ms = (s.minutes || []).filter(m => m.own != null), all = ms.reduce((a, m) => a + (m.exp || 0), 0), own = ms.reduce((a, m) => a + m.own, 0);
  return { kills: null, own: ms.length ? own : null, all: ms.length ? all : null, fromParty: all > 0 ? Math.max(0, (all - own) / all) : null,
    size: ms.length ? Math.max(...ms.map(m => m.party || 1)) : null, floor: null };
}
// each minute's own EXP: its bar EXP times your part of its lines' EXP, null for a minute with no line read
function ownByMinute(s, split) {
  if (!s.kills || !s.kills.ev.length) return s.minutes.map(m => m.own != null ? m.own : null);
  const own = [], all = [];
  for (const k of (split || splitKills(s)).kills) { const m = minuteOf(s, k.t); own[m] = (own[m] || 0) + k.own; all[m] = (all[m] || 0) + k.all; }
  return s.minutes.map((m, i) => all[i] ? Math.round(Math.max(0, m.exp) * own[i] / all[i]) : null);
}
// the party's part of each minute's EXP (0 to 1), live and saved: null in a minute with no line read or no EXP (the Party page's line)
function partyByMinute(s) {
  const own = ownByMinute(s);
  return s.minutes.map((m, i) => own[i] == null || !(m.exp > 0) ? null : Math.max(0, 1 - own[i] / m.exp));
}

// Kills a minute's divisor: the EXP that comes with each kill of yours (2026-12-19). Solo it is avg, the map's average EXP a
// kill. In a party your EXP is cuts of everybody's kills, so over avg it fits neither your kills nor the party's: there it is
// the lines' EXP over your own kills in them (a kill you did half of is half). Solo and party minutes count each their own
// way. mins: only the last so many minutes, null for the run. null with no avg, and when most of the EXP is from party
// minutes whose lines can't say (under 10 read, none yours, a saved run)
const perKillCache = new WeakMap();
function expPerKill(s, avg, t, mins) {
  if (!s || !avg) return null;
  const from = mins ? minuteOf(s, t) - mins + 1 : 0, n = s.kills ? s.kills.ev.length : 0;
  let C = perKillCache.get(s);
  if (!C || C.n !== n) perKillCache.set(s, C = { n, ks: n ? splitKills(s).kills.filter(k => k.part != null) : [] });
  const each = ks => { const own = ks.reduce((a, k) => a + k.part, 0); return ks.length >= 10 && own > 0 ? ks.reduce((a, k) => a + k.all, 0) / own : null; };
  const near = from > 0 ? C.ks.filter(k => minuteOf(s, k.t) >= from) : C.ks, party = near.length >= 10 ? each(near) : each(C.ks);
  let exp = 0, kills = 0, lost = 0;
  for (const m of s.minutes.slice(Math.max(0, from))) {
    if (!(m.exp > 0)) continue;
    const per = m.party > 1 ? party : avg;
    if (per) { exp += m.exp; kills += m.exp / per; } else lost += m.exp;
  }
  return lost > exp ? null : kills ? exp / kills : avg;
}

// Party power (spec 2026-12-07-party-power): is the party bringing more EXP than usual here right now? The party's EXP of
// a minute is its bar EXP less your own (ownByMinute), in minutes partied, with a line read and EXP. Now is the last 5
// finished minutes (the running one is left out); usual is your kept party minutes on this map (keptMinutes, a list of
// minute lists), or this run's own minutes before those 5. The state is the difference over your usual EXP an hour. An hour
// is one of grinding (each minute's g), as EXP an hour's is, so a trip to town isn't the party slowing. map: the map you're
// on, so a run's minutes on another one are left out
const POWER = { window: 5, need: 3, usualNeed: 10, ownNeed: 5, edge: 0.15 };
// the minutes partied on this map with a line read and EXP: { exp, p the party's of it, g }
const partyMinutes = (ms, own, map) => ms.map((m, i) => m.party > 1 && own[i] != null && m.exp > 0 && m.g !== 0 && (map == null || m.map == null || +m.map === +map)
  ? { exp: m.exp, p: Math.max(0, m.exp - own[i]), g: m.g == null ? 60000 : m.g } : null).filter(Boolean);
function partyPower(s, keptMinutes, map) {
  const ms = s.minutes || [], last = ms[ms.length - 1];
  if (!last || !((last.party || s.partyNow || 0) > 1)) return null;
  const pts = partyMinutes(ms.slice(0, -1), ownByMinute(s), map), now = pts.slice(-POWER.window);
  if (now.length < POWER.need) return null;
  const kms = [].concat(...(keptMinutes || [])), kept = partyMinutes(kms, kms.map(m => m.own), map), earlier = pts.slice(0, -POWER.window);
  const base = kept.length >= POWER.usualNeed ? kept : earlier.length >= POWER.ownNeed ? earlier : null;
  if (!base) return null;
  const hr = (xs, k) => xs.reduce((a, x) => a + x[k], 0) / xs.reduce((a, x) => a + x.g, 0) * 3600000;
  const n = hr(now, 'p'), u = hr(base, 'p'), r = (n - u) / hr(base, 'exp');
  return { state: r >= POWER.edge ? 'surge' : r <= -POWER.edge ? 'slow' : 'steady', delta: n - u, now: n, usual: u };
}

// ---- By person (spec 2026-12-13-by-person): who is counted in the EXP split right now ----
// Each kill line read with its bonus (s.kills.ev) is fitted: the sum S of the counted members' levels gives a line of
// round(X x (0.8 x L / S + 0.2 if you made the kill)) for one of the map's monsters X, L your level, and its bonus is
// 30% of it with 4 or more counted, 20% with 3, 10% with 2. With every member's level known (levels: yours first, from
// the Party window) the sums tried are those of the sets of members that have you in them, and the tier must match the
// set; else every sum from your level up. A line no sum fits (a kill you hit part of, a partial pool) is passed over.
// The sums every line since the last change agrees with are kept (run); a line that agrees with none of them changes it
// only when the next fitting line agrees with that one too (the first too), so one odd line never moves it. Lights: the set whose sum is
// in run, the one showing kept while it still fits, else the nearest to it (fewest members switched, then the most
// counted). No lines: everything holds. Worked out a line at a time and kept per run (WeakMap, never saved).
const WHO = { staleMs: 60000, maxSum: 1300 };
const whoCache = new WeakMap();
const tierOf = n => n >= 4 ? 30 : n === 3 ? 20 : n === 2 ? 10 : 0;
function countedNow(s, levels) {
  const K = s.kills, ev = (K && K.ev) || [], known = !!levels && levels.length > 1 && levels.every(l => l > 0);
  const key = known ? levels.join(',') : '', sets = [];
  if (known) for (let m = 1; m < 1 << levels.length; m += 2) {   // bit 0 is you, always in
    let sum = 0, n = 0; for (let i = 0; i < levels.length; i++) if (m & (1 << i)) { sum += levels[i]; n++; }
    sets.push({ m, sum, n });
  }
  let W = whoCache.get(s);
  if (!W || W.key !== key || W.done > ev.length) { W = { key, done: 0, run: null, pend: null, lights: null, lastT: null, fitT: null, missT: null }; whoCache.set(s, W); }
  for (; W.done < ev.length; W.done++) {
    // the level and monsters: the line's own (kept since 2026-12-13), or its segment's for one read before that
    const [t, e, b, white, , , seg, lm] = ev[W.done], at = lm || (seg && seg.split('|').slice(1).join('|'));
    if (b == null || !at || !(e > 0)) continue;
    const parts = at.split('|'), L = +parts[0], mobs = parts[1].split(',').filter(Boolean).map(Number);
    if (!(L > 0) || !mobs.length) continue;
    const fits = S => mobs.some(X => Math.round(X * (0.8 * L / S + (white ? 0.2 : 0))) === e);
    let cand;
    if (known) cand = [...new Set(sets.filter(q => Math.abs(b - e * tierOf(q.n) / 100) <= 1 && fits(q.sum)).map(q => q.sum))];
    else { cand = []; for (let S = L; S <= WHO.maxSum; S++) if (fits(S)) cand.push(S); }
    W.lastT = t;
    if (!cand.length) { if (W.missT == null) W.missT = t; continue; }
    W.fitT = t; W.missT = null;
    const both = W.run ? W.run.filter(x => cand.includes(x)) : [];
    if (both.length) { W.run = both; W.pend = null; }
    else if (W.pend && W.pend.some(x => cand.includes(x))) { W.run = W.pend.filter(x => cand.includes(x)); W.pend = null; }
    else W.pend = cand;
    if (known && W.run) {
      const ok = sets.filter(q => W.run.includes(q.sum)), cur = W.lights;
      const bits = m => { let n = 0; for (; m; m &= m - 1) n++; return n; };
      if (!(cur != null && ok.some(q => q.m === cur))) W.lights = ok.length ? ok.sort((p, q) => bits(p.m ^ (cur || 1)) - bits(q.m ^ (cur || 1)) || q.n - p.n)[0].m : cur;
    }
  }
  if (!W.run) return null;
  const sum = known && W.lights != null ? sets.find(q => q.m === W.lights).sum : W.run[W.run.length >> 1];
  const lights = known && W.lights != null ? levels.map((_, i) => !!(W.lights & (1 << i))) : null;
  const L = levels && levels[0] > 0 ? levels[0] : s.level;
  return { sum, share: L > 0 ? L / sum : null, lights, slices: lights ? levels.map((l, i) => lights[i] ? l / sum : null) : null,
    stale: known && W.missT != null && W.lastT - W.missT >= WHO.staleMs };
}

// ---- Is the party worth it (2026-12-18), from the party kills of the last 10 minutes ----
// Only your own lines are known, so your damage is (splitKills' part) and everybody else's only as one number. solo: your
// damage alone at full EXP over what you got (1.2 is 20% more alone), as if you killed as fast without them. heavy: some other member's cut
// is so big that they'd have to bring a quarter more of the kills than the others do on average for you to lose nothing by it. null under
// 20 kills. levels and lights as countedNow's, or null
const WORTH = { ms: 600000, kills: 20, heavy: 1.25 };
const soloOf = ks => { let own = 0, got = 0; for (const k of ks) { own += k.part * k.x; got += k.all; } return own / got; };
function partyWorth(s, levels, lights) {
  const S = splitKills(s), last = S.kills[S.kills.length - 1], f = S.floor;
  if (!last || last.x == null || !(f > 0) || !(S.size > 1)) return null;
  const ks = S.kills.filter(k => k.x != null && last.t - k.t <= WORTH.ms);
  if (ks.length < WORTH.kills) return null;
  const d = ks.reduce((a, k) => a + k.part * k.x, 0) / ks.reduce((a, k) => a + k.x, 0), L = levels ? levels[0] : 0, n = lights ? lights.filter(Boolean).length : S.size;
  const now = (f + 0.2 * d) * (1 + tierOf(n) / 100), sum = L > 0 ? 0.8 * L / f : 0;
  // the kills there have to be, over the kills there are, for the same EXP with m counted whose levels add up to t
  const same = (m, t) => (now / (1 + tierOf(m) / 100) - 0.2 * d) / (0.8 * L / t), others = (1 - d) / (n - 1);
  const heavy = !!lights && L > 0 && n > 2 && levels.some((l, i) => i > 0 && lights[i] && sum - l >= L && Math.min(1, 1 - same(n - 1, sum - l)) > others * WORTH.heavy);
  return { solo: soloOf(ks), n, heavy, kills: ks.length };
}

// ---- the party's line (spec 2026-12-19): your EXP in this party against solo, at any moment ----
// partyVs(s, now): { v, state, pts, t }. A point every 5 seconds (on the clock's own 5 seconds, t the last one's), each over the kills of the 5
// minutes before it, or back to the last 20 within 10 minutes: 0.18 is 18% more than solo (1 / partyWorth's solo, less 1). None while nobody
// kills (idleMs), so the line rests. state: well, even (within 10%) or slack, and another one only after 2 minutes in a row. pts: 10 minutes,
// a few more past the edge. null before 20 kills. Only what is new since the last ask is worked out, and at most 20 minutes back; kept per
// run (WeakMap, never saved)
const VS = { step: 5000, ms: 300000, edge: 0.1, hold: 120000, back: 1200000, keep: 125, top: 9.99 };
const vsCache = new WeakMap();
function partyVs(s, now) {
  const end = Math.floor(now / VS.step) * VS.step;
  let W = vsCache.get(s);
  if (!W || W.at > end || end - W.at > VS.back) vsCache.set(s, W = { at: end - VS.back, t: null, pts: [], state: null, off: 0, why: null });
  if (W.at < end) {
    const ks = splitKills(s).kills.filter(k => k.x != null);
    let hi = 0;
    while (W.at < end) {
      const T = W.at += VS.step;
      while (hi < ks.length && ks[hi].t <= T) hi++;
      if (!hi || T - ks[hi - 1].t > CFG.idleMs) continue;
      let lo = hi;
      while (lo > 0 && (T - ks[lo - 1].t < VS.ms || (hi - lo < WORTH.kills && T - ks[lo - 1].t <= WORTH.ms))) lo--;
      if (hi - lo < WORTH.kills) continue;
      const v = Math.min(VS.top, 1 / soloOf(ks.slice(lo, hi)) - 1), is = v > VS.edge ? 'well' : v < -VS.edge ? 'slack' : 'even';
      W.pts.push(v); W.t = T;
      if (W.state == null) W.state = is;
      else if (is === W.state) W.off = 0;
      else if (W.off++ * VS.step >= VS.hold) { W.state = is; W.off = 0; }   // (points, so a rest between isn't part of the 2 minutes)
    }
    if (W.pts.length > VS.keep) W.pts = W.pts.slice(-VS.keep);
  }
  return W.pts.length ? { v: W.pts[W.pts.length - 1], state: W.state, pts: W.pts, t: W.t } : null;
}
// why it's slacking, the first that fits, null while it isn't (after partyVs): share (a member counted out, levels known), all (your own EXP an
// hour and the party's both a third or more under earlier in this run), party (only the party's), heavy (partyWorth's), few. Now is the last
// 5 finished minutes, earlier the ones before them on this map (map: where you are, or null), from the bar (ownByMinute), since the lines are
// read about half. A third is twice what the counts moved by themselves in the recordings. A reason stays 2 minutes before another takes its place
function partyWhy(s, levels, lights, map, now) {
  const W = vsCache.get(s);
  if (!W) return null;
  if (W.state !== 'slack') return W.why = null;
  if (W.why && now - W.why.t < VS.hold) return W.why.k;
  const drop = partyDrop(s, map), low = x => x != null && x <= 2 / 3;
  const k = lights && lights.includes(false) ? 'share' : drop && low(drop.party) ? (low(drop.own) ? 'all' : 'party') : (x => x && x.heavy)(partyWorth(s, levels, lights)) ? 'heavy' : 'few';
  if (!W.why || W.why.k !== k) W.why = { k, t: now };
  return k;
}
// your own EXP an hour and the party's, now over earlier in this run, or null with too few minutes to say
function partyDrop(s, map) {
  const pts = partyMinutes(s.minutes.slice(0, -1), ownByMinute(s), map), now = pts.slice(-POWER.window), was = pts.slice(0, -POWER.window);
  if (now.length < POWER.need || was.length < POWER.ownNeed) return null;
  const hr = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.reduce((a, x) => a + x.g, 0), over = f => { const w = hr(was, f); return w > 0 ? hr(now, f) / w : null; };
  return { own: over(x => x.exp - x.p), party: over(x => x.p) };
}
// the line drawn (smoothPath), from partyVs's pts, in a box of 100 high and 10 a point: d, the space between it and solo (area), solo's height,
// and the slide. At its start the right edge is the last point but two, at its end the last but one: the curve up to there needs no point still
// to come, so it never changes once drawn. from: the box's left at the start, for SEGS points across. dot: its height at each step of the slide
const CURVE = { segs: 120, steps: 20, solo: 62 };
function partyCurve(pts) {
  const n = pts.length; if (n < 3) return null;
  const f = v => v > 0 ? 0.38 + 0.54 * (1 - Math.exp(-v * 3)) : 0.38 - 0.34 * (1 - Math.exp(v * 5)), ys = pts.map(f), w = 6 + (n - 1) * 10;
  const { d } = smoothPath(ys, w, 106, 0, 1), solo = CURVE.solo + 3, R = n - 3, h = ys.map(y => 100 - y * 100), a = h[Math.max(0, R - 1)], b = h[R], c = h[R + 1], e = h[R + 2];
  const b1 = b + (c - a) / 6, c1 = c - (e - b) / 6, at = q => (1 - q) ** 3 * b + 3 * (1 - q) ** 2 * q * b1 + 3 * (1 - q) * q * q * c1 + q ** 3 * c;
  return { d, area: d + ' L' + (w - 3) + ',' + solo + ' L3,' + solo + ' Z', solo: CURVE.solo, from: 3 + (R - CURVE.segs) * 10, dot: Array.from({ length: CURVE.steps + 1 }, (_, i) => Math.round(at(i / CURVE.steps) * 100) / 100) };
}

// ---- buff lines: the buff row in the game's top right corner (MapleScreen.readBuffs), for the mushroom ----
// Each buff is followed by its picture, never its place (the row closes up when one ends, a new one joins on the left).
// It ends soon from 15 seconds left: the yellow number reads 15 or less, or the icon is all grey with no number (its last
// 5 seconds, only after a number showed), or, with a number that can't be read, 45 seconds after one first showed (that is 60 left). It ran out when
// its icon is gone two reads running after it was in its last minute; an icon gone with minutes left (a window over the
// corner, a map change, a death) says nothing, as does one gone well before its number said it would. Ran out lasts 30
// seconds or until it's cast again. A potion's icon whose bottle the panel shows is left to the bottle. Never saved: it
// lives on s.buffs, which toRow doesn't copy, and a pause of over 30 seconds in the reads forgets it.
const BUFF = { soon: 15, minute: 60, unread: 45000, outMs: 30000, early: 8000, gone: 2 };
function takeBuffs(s, t, list) {
  const B = s.buffs && t - s.buffs.t <= CFG.maxGapMs ? s.buffs : { t, on: {} };
  B.t = t;
  const pots = potIds(s), seen = new Set();
  list.forEach((r, i) => {
    if (r.kind === 'item' && pots.has(+String(r.id).slice(1))) return;
    const key = r.id || 'unnamed' + i;   // an unnamed icon can only be followed by its place
    seen.add(key);
    const b = B.on[key] || (B.on[key] = { id: r.id || null, item: r.kind === 'item' });
    if (b.outT != null) { b.outT = null; b.minuteT = null; b.endsAt = null; }   // cast again after running out
    b.miss = 0; b.lastT = t;
    // grey with no number is the last 5 seconds only after a yellow number: before one, it is a long buff's shade near
    // the top of its icon or a fading screen, and counts as minutes left
    if (r.yellow || (r.grey && b.minuteT != null)) {
      if (b.minuteT == null) {
        b.minuteT = r.secs != null ? t - (BUFF.minute - r.secs) * 1000 : t;
        // an unread number seen from its first showing (the icon had minutes a moment ago): it ends a minute from here
        if (r.secs == null && b.clear) b.endsAt = t + BUFF.minute * 1000;
      }
      if (r.secs != null) b.endsAt = t + r.secs * 1000;
      else if (!r.yellow) b.endsAt = Math.min(b.endsAt == null ? t : b.endsAt, t + 5000);   // the last 5 seconds
      b.last = true;
      b.soon = r.secs != null ? r.secs <= BUFF.soon : !r.yellow || (b.endsAt != null ? b.endsAt - t <= BUFF.soon * 1000 : t - b.minuteT >= BUFF.unread);
      if (r.yellow && r.secs == null && b.endsAt == null && b.soon) b.endsAt = b.minuteT + BUFF.minute * 1000;
    } else { b.last = false; b.soon = false; b.minuteT = null; b.endsAt = null; b.clear = true; }   // minutes on it: fresh, or recast
  });
  for (const [key, b] of Object.entries(B.on)) {
    if (seen.has(key)) continue;
    if (b.outT != null) { if (t - b.outT >= BUFF.outMs) delete B.on[key]; continue; }
    if (++b.miss < BUFF.gone) continue;
    // gone: ran out if it was in its last minute and not well before its number said
    if (b.last && !(b.endsAt != null && b.lastT < b.endsAt - BUFF.early)) { b.outT = t; b.soon = false; } else delete B.on[key];
  }
  s.buffs = B;
}
// every buff worth a line now, most urgent first: ran out (the newest first), then ends soon (the closest to its end first)
function buffsNow(s, t) {
  const B = s.buffs; if (!B || t - B.t > CFG.maxGapMs) return [];
  const all = Object.values(B.on);
  const out = all.filter(b => b.outT != null && t - b.outT < BUFF.outMs).sort((a, b) => b.outT - a.outT).map(b => ({ kind: 'out', id: b.id, item: b.item }));
  const soon = all.filter(b => b.outT == null && b.soon && b.miss === 0).sort((a, b) => (a.endsAt == null ? t : a.endsAt) - (b.endsAt == null ? t : b.endsAt)).map(b => ({ kind: 'soon', id: b.id, item: b.item }));
  return out.concat(soon);
}
// { kind: 'out' | 'soon', id, item } for the mushroom, or null
function buffNow(s, t) { return buffsNow(s, t)[0] || null; }
/* ---------- a session starts and closes by itself (spec 2026-12-15-self-running-sessions-design.md) ---------- */

// the first kill starts it: its clock and everything counted begin here, and from before it only what things stood at is kept
// (the EXP, the level, the potion counts, the last meso total and what the bag held)
function begin(s, t, e, levels) {
  s.t0 = s.firstKillT = t; s.activeMs = 0; s.signTo = s.holeTo = null; s.steps = s.expLines = 0; s.pausedMs = 0; s.minutes = []; s.trail = []; s.mark = null;
  s.gainExp = e.dExp; s.gainPct = e.dPct; s.deaths = s.lostExp = s.lostPct = 0; s.levels -= levels;
  if (s.level) s.levelStart = s.level - s.levels;
  for (const sl of Object.values(s.slots)) { sl.used = sl.bought = sl.found = 0; sl.uses = []; sl.firstUse = null; }
  s.retired = []; s.boughtCost = 0; s.town = null; s.shop = null; s.moves = null; s.lineSales = null; s.boxed = null; s.pick = null;
  if (s.kills) s.kills.ev = s.kills.ev.filter(k => k[0] >= t - 5000);   // the first kill's own line can be read just before its EXP
  if (s.partyNow != null) s.party = [[t, s.partyNow]];
  const m = s.meso, B = s.bag && s.bag.v === 2 ? s.bag : null;
  if (m && m.last) { m.first = m.last; m.firstT = m.last.t; m.looks = 1; m.trades = []; m.jump = m.jumpPend = null; m.awayMs = 0; m.away = false; m.last.bought = {}; m.last.at = snap(s, t); }
  if (s.etcs && s.etcs.last) s.etcs.first = s.etcs.last;
  if (B) { B.banked = 0; for (const T of Object.values(B.tabs)) { T.spans = []; T.pre = null; for (const R of T.rows) if (R) { R.a = R.b; R.ta = R.tb; } } }
}
// it closes 30 minutes by the clock after its last kill (lastSign), and then it is the session as it stood at that kill. s.over tells the page
function expire(s, t) {
  if (s.over == null && s.firstKillT != null && t - lastSign(s) >= CFG.closeMs) endAt(s);
  return s.over != null;
}
function endAt(s) {
  s.over = s.tLast = lastSign(s); s.activeMs = signOf(s); s.pqT = null;
  // deaths after that kill (s.late) come after the end: what they took goes back
  for (const d of s.late || []) {
    s.gainExp -= d.exp; s.gainPct -= d.pct; s.deaths--; s.lostExp += d.exp; s.lostPct += d.pct;
    if (s.minutes[d.m]) { s.minutes[d.m].exp -= d.exp; s.minutes[d.m].pct -= d.pct; }
  }
  s.late = [];
  s.minutes.length = Math.min(s.minutes.length, minuteOf(s, s.over) + 1);
}
// a session is kept once it has a minute of grinding (a quest turned in or one stray kill is none)
const KEEP_MS = 60000;
const keeps = s => s.firstKillT != null && (s.grindMs != null ? s.grindMs : expMsOf(s)) >= KEEP_MS;
// A party quest is a pause: r.pq (grind.js's takeReading) reads count nothing, and coming back after 3 seconds or more of it (one
// misread can't do it) goes on from what things stand at then. s.used: the maps the session has had kills in, by r.here (the map read
// now, null when none reads). With no kill in a known map by then it has only the stage's own kills from before its map read, so it is
// dropped (s.drop), unless it went on for longer than a map stays unread on the way in: that is grinding with the minimap shut.
// s.fromPq: the last map read before it began was a party quest stage with one without a minimap picture next (KPQ 2 to 4). The
// page holds that 10 minutes, and KPQ is over in 30, so it may go on for 20
const PQ_HOLD_MS = 3000, PQ_UNREAD_MS = 120000, PQ_LONG_MS = 20 * 60000;
function takePq(s, t, pq) {
  if (pq) {
    if (s.pqT == null) s.pqT = t;
    if (t - s.pqT >= PQ_HOLD_MS && s.firstKillT != null && !(s.used || []).length && s.pqT - s.firstKillT < (s.fromPq ? PQ_LONG_MS : PQ_UNREAD_MS)) { s.drop = true; endAt(s); }
    return;
  }
  if (s.pqT != null && t - s.pqT >= PQ_HOLD_MS) { pause(s, t); s.lastValidT = t; if (s.meso && s.meso.last) s.meso.away = true; }
  s.pqT = null;
}
// the EXP and the potions start over from what the next read shows, counting nothing in between
function pause(s, t) {
  if (s.lastValidT != null) s.pausedMs = (s.pausedMs || 0) + (t - s.lastValidT);
  s.last = null; s.pend = null;
  if (s.tally) { s.tally.at = lineCount(s); s.tally.last = null; }   // kills out of sight: what was picked up meanwhile doesn't count for the drop rates
  for (const sl of Object.values(s.slots)) sl.paused = true;
}
function add(s, r) {
  const t = r.t;
  if (expire(s, t)) return s;   // closed: the page puts it away, nothing more counts
  if (s.pqT != null && !('here' in r)) return s;   // in a party quest: its mesos, pickups, bag and shop aren't the session's
  if (r.buffs) { takeBuffs(s, t, r.buffs); if (Object.keys(r).every(k => k === 't' || k === 'buffs')) return s; }
  if (r.pickup) { takePickup(s, t, r.pickup); if (Object.keys(r).every(k => k === 't' || k === 'pickup')) return s; }
  if (r.boxed) { takeBoxed(s, t, r.boxed); return s; }
  // a running session kept from before the EXP clock (no expFrom at all): the clock covers all of it, as its EXP does
  if (!('expFrom' in s)) { s.expFrom = s.gainExp || s.gainPct ? 0 : null; s.expTo = s.expFrom == null ? null : s.activeMs; }
  // and one kept from before the grinding clock (no grindMs): the clock it had so far stays, idle time and all, and only
  // what comes after is counted the new way. Its snapshots get the same, so the 5 and 10 minute numbers carry on
  if (s.grindMs == null) {
    s.grindMs = s.expFrom != null ? s.expTo - s.expFrom : 0; s.expFree = s.expFirst > 0 ? s.expFirst : 0;
    for (const x of (s.trail || []).concat(s.mark ? [s.mark] : [])) if (x.grind == null) {
      x.grind = s.expFrom != null ? Math.max(0, Math.min(x.active, s.expTo) - s.expFrom) : 0; x.free = x.exp > 0 ? s.expFree : 0;
    }
  }
  if ('here' in r) { takePq(s, t, r.pq); if (r.pq) return s; }
  if (r.level) { s.box = { t, v: r.level }; boxLevel(s, r); }
  if (r.level && !s.levelByExp && (!s.level || r.level > s.level)) s.level = r.level;   // a stale level read never undoes a level up
  if (s.levelStart == null && s.level) s.levelStart = s.level;
  // the map the game shows: with no EXP yet the run follows it, after that the run is the map with the most EXP (creditMap)
  if (r.map != null) { s.mapNow = r.map; if (!s.mapExp) s.mapId = r.map; }
  let b = bucket(s, t);
  if (r.exp != null && r.pct != null) {
    // over 30 seconds since the last EXP read (the share stopped, the page reloaded, the bar out of sight) is a pause:
    // its time isn't counted, so the EXP gained and potions drunk across it aren't either (counting one without the
    // other inflates the rates)
    if (s.last && s.lastValidT != null && t - s.lastValidT > CFG.maxGapMs) pause(s, t);
    const levels = s.levels, e = takeExp(s, t, r.exp, r.pct);
    // covered numbers running (the light says so from 3); any read that counts clears it. Never saved (toRow)
    if (e.cut) s.cut = { n: (s.cut ? s.cut.n : 0) + 1, exp: r.exp, pct: r.pct }; else if (e.ok) s.cut = null;
    // !s.last is the first read after a pause: a level up in the gap makes the old size refuse the new EXP, so EXP answers anyway
    // a number worked out from the level (r.est) can't be what names the level
    if (!r.est && (e.ok || !s.last)) syncLevel(s, r.exp, r.pct);
    if (s.over != null) return s;   // another character
    if (e.ok) {
      if (s.lastValidT != null && s.firstKillT != null) { const dt = t - s.lastValidT; if (dt > 0 && dt <= CFG.maxGapMs) s.activeMs += dt; }
      s.lastValidT = t;
      const started = s.firstKillT;
      // the EXP clock: a kill (a death isn't one) adds the active time since the kill sign before (signClock), when that is 45 seconds or
      // less. A longer stretch is idle and left out whole, and its kill's EXP, like the first kill's, came with no time
      // freeLast is what the latest gain added to that share: when the next reads take a misread back (EXP down, no
      // death), the share gives it back too. A death gives nothing back, or a real one after a quest's EXP would flatter
      if (e.dExp < 0 && !e.died && s.freeLast > 0) { const back = Math.min(s.freeLast, -e.dExp); s.expFree -= back; s.freeLast -= back; }
      if (e.dExp > 0 || e.dPct > 0) {
        if (s.firstKillT == null) { begin(s, t, e, levels); b = bucket(s, t); }
        if (s.expFrom == null) { s.expFrom = s.activeMs; s.expFirst = e.dExp; s.expFree = s.freeLast = Math.max(0, e.dExp); }
        else {
          const hole = s.holeTo != null && s.activeMs - s.holeTo <= HOLE_MS;
          if (signClock(s, t) && !hole) s.freeLast = 0; else s.expFree += (s.freeLast = Math.max(0, e.dExp));
        }
        s.steps = (s.steps || 0) + 1; s.holeTo = null;
        s.expTo = s.activeMs; signSeen(s); s.lastKillT = t; }
      if (started == null && s.firstKillT != null) s.tally = null;   // the session begins at this kill
      takeTally(s, t, r, e);
      if (e.dExp) { b.exp += e.dExp; b.pct += e.dPct; b.idle = false; }
      if (e.dExp > 0) { creditMap(s, e.dExp); const h = hereOf(s); if (h !== NO_MAP) b.map = +h; }   // the minute keeps where its EXP came from
      if (e.dExp > 0 && r.here != null && !(s.used || (s.used = [])).includes(String(r.here))) s.used.push(String(r.here));
      if (e.died) { b.died = true; (s.late = s.late || []).push({ m: b.m, exp: e.dExp, pct: e.dPct }); }
    }
  }
  if (r.counts) takeCounts(s, t, r.counts, r.held);   // a reading without counts (mesos only) leaves the slots alone
  if (r.mesos != null) takeMesos(s, t, r.mesos);
  if (r.shop != null || r.shopOpen === false) takeShop(s, t, r);
  else if (s.shop && s.shop.open && t - s.shop.seen > SHOP_GONE_MS) closeVisit(s, s.shop.visits[s.shop.visits.length - 1]);
  if (s.shop) settleShop(s, t);
  if (s.meso && s.meso.jumpPend) settleJump(s);
  if (r.etc) takeEtc(s, t, r.etc);
  if ('bagOpen' in r) { takeBag(s, t, r); markCounted(s, t); }
  // the party size changes only when two party readings in a row agree (a tooltip over the list for one read
  // changes nothing); readings without a party read in between don't count
  if (r.party) {
    if (s.partyNow == null) { s.partyNow = r.party; s.party.push([t, r.party]); }
    else if (r.party === s.partyNow) s.partyPend = null;
    else if (s.partyPend === r.party) { s.partyNow = r.party; s.partyPend = null; s.party.push([t, r.party]); }
    else s.partyPend = r.party;
  }
  // a minute whose kills' bonus lines said the party size keeps that (the party list reader mostly says solo)
  // and a minute with none read takes the last kill line's size for a minute after it (a kill whose lines were missed)
  if (!b.lineParty) {
    const ev = s.kills && s.kills.ev, k = ev && ev[ev.length - 1];
    if (k && k[5] && t - k[0] <= KILL.soloMs) b.party = k[5]; else if (s.partyNow) b.party = s.partyNow;
  }
  s.tLast = Math.max(s.tLast, t);
  keepTrail(s, t);
  return s;
}

/* ---------- for the shared drop rates (spec 2026-12-18-community-drop-rates-design.md) ----------
   Kills come from the EXP bar, not the EXP lines: solo, the line reader misses most of those (3 of 34 on a pale map), while the bar
   takes every kill. A step of the bar is the EXP of the kills in it, so it is split into the map's monsters, and counts only when
   one mix makes it. r.mobs is [[monster, EXP]...] of the map the minimap shows now, null when nothing may count (no
   map read, frames too slow for the lines). s.tally is live only and plain JSON: at is how many of s.pick.ev's lines are
   settled (a run already going when its tally begins keeps its older lines out, their kills weren't counted), last the latest step (a misread taken back undoes it), and each map keeps its kills and the stretches of lines ([from, to)) */
const TALLY = { most: 8, alt: 20, kills: 50, maxKills: 20000, items: 60, each: 4, badExp: 0.05, noName: 0.1, ones: 0.05, pairs: 40 };
const lineCount = s => ((s.pick && s.pick.ev) || []).length;
// { monster: kills } when one mix alone makes the step, else null. most is the biggest mix believed, alt how big another mix may be and
// still put it in doubt. Monsters with the same EXP are the first of them
function splitStep(step, mobs) {
  const first = new Map();
  for (const [id, exp] of mobs) if (exp > 0 && !first.has(exp)) first.set(exp, id);
  const xs = [...first.keys()].sort((a, b) => b - a), c = [], found = [];
  (function go(i, left, n) {
    if (found.length > 1) return;
    if (!left) { found.push(c.slice(0, i)); return; }
    if (i === xs.length || !n || (i === xs.length - 1 && left % xs[i])) return;
    for (let k = Math.min(n, Math.floor(left / xs[i])); k >= 0; k--) { c[i] = k; go(i + 1, left - k * xs[i], n - k); }
  })(0, step, TALLY.alt);
  if (found.length !== 1 || found[0].reduce((a, k) => a + k, 0) > TALLY.most) return null;
  const out = {};
  found[0].forEach((k, i) => { if (k) out[first.get(xs[i])] = k; });
  return out;
}
function takeTally(s, t, r, e) {
  const T = s.tally || (s.tally = { at: lineCount(s), maps: {}, last: null }), from = T.at, to = T.at = lineCount(s);
  const party = s.kills && s.kills.lastBonusT != null && t - s.kills.lastBonusT <= KILL.soloMs;
  if (!r.mobs || !r.mobs.length || r.here == null || r.est || party) { T.last = null; return; }
  const M = T.maps[r.here] || (T.maps[r.here] = { kills: {}, exp: 0, bad: 0, steps: 0, ones: 0, pairs: 0, lines: [], dead: false });
  if (linesDead(s)) M.dead = true;
  const end = M.lines[M.lines.length - 1];
  if (to > from) { if (end && end[1] === from) end[1] = to; else M.lines.push([from, to]); }
  if (e.died) T.last = null;
  if (!e.dExp || e.died) return;
  // by: 1 counts the step, -1 takes it back
  const book = (step, by) => {
    const c = splitStep(step, r.mobs), n = c ? Object.values(c).reduce((a, k) => a + k, 0) : 0;
    M.exp += by * step;
    if (!c) { M.bad += by * step; return; }
    M.steps += by; if (n === 1) M.ones += by;
    if (by > 0 && (M.pairs = n === 1 ? 0 : M.pairs + 1) >= TALLY.pairs) M.dead = true;   // this long with never one kill alone: double EXP began mid run
    for (const id in c) M.kills[id] = (M.kills[id] || 0) + by * c[id];
  };
  let step = e.dExp;
  if (step < 0) {
    if (!T.last || T.last.map !== r.here || T.last.exp + step < 0) { M.bad -= step; T.last = null; return; }
    book(T.last.exp, -1); step += T.last.exp;
  }
  if (step > 0) book(step, 1);
  T.last = { map: r.here, exp: step };
}
// the rows a finished run sends, one a map: { day, map, ver, kills: { monster: kills }, items: { item: pickup lines } }. A map is left out
// when it can't be trusted: too few kills, EXP that fits no mix, no step of one kill (an event that doubles EXP reads as pairs),
// lines gone dead or too many without a name, or more than drop-log.sql takes
function dropRows(s, ver) {
  const out = [], ev = (s.pick && s.pick.ev) || [], boxed = s.tally ? boxedLines(s) : null;
  for (const [map, M] of Object.entries((s.tally && s.tally.maps) || {})) {
    const kills = {}, items = {};
    let n = 0, lines = 0, named = 0;
    for (const id in M.kills) if (M.kills[id] > 0) { kills[id] = M.kills[id]; n += M.kills[id]; }
    for (const [a, b] of M.lines) for (let i = a; i < b; i++) {
      if (boxed.has(i)) continue;
      lines++;
      if (typeof ev[i][1] === 'number') { named++; items[ev[i][1]] = (items[ev[i][1]] || 0) + 1; }
    }
    if (n < TALLY.kills || n > TALLY.maxKills || M.dead || M.bad > M.exp * TALLY.badExp || M.ones < M.steps * TALLY.ones) continue;
    if (lines - named > lines * TALLY.noName || named > n * TALLY.each || Object.keys(items).length > TALLY.items) continue;
    out.push({ day: new Date(s.t0).toISOString().slice(0, 10), map: +map, ver, kills, items });
  }
  return out;
}

/* ---------- numbers ---------- */

// EXP an hour counts only while you're grinding (Rimmah, 2026-11-22; before that it ran from the first kill to the
// latest, repot trips and all): the active time between one kill and the next counts when it is 45 seconds or less
// (CFG.idleMs), and a longer stretch is left out whole, so town, a repot trip and standing around all drop out. Pauses
// were never on the active clock. N kills span N minus 1 stretches, so the first kill's EXP came with no time spent
// earning it (the fence post), and so did the EXP of each kill that ended an idle spell: the clock stretches by that
// share (expFree) while it is at most half of the EXP earned (deaths aside: a death takes EXP away, not the time it took
// to earn, so it can't flip the rule). Past half there is no honest clock, so there is none, and the run has no EXP an
// hour until grinding catches up: dropping the stretch there (the first version) put ALL the EXP over the counted time,
// and one quest's EXP after two idle minutes doubled the number. A saved run comes back with nothing free (fromRow).
// A session read before its first add since the grinding clock (no grindMs) goes by the clock it had
const expMsOf = s => {
  const old = s.grindMs == null, raw = old ? (s.expFrom != null ? s.expTo - s.expFrom : 0) : s.grindMs, free = old ? s.expFirst : s.expFree, earned = s.gainExp + (s.lostExp || 0);
  if (!(free > 0)) return raw;
  return free * 2 <= earned ? raw * earned / (earned - free) : 0;
};
// no kill for over 45 seconds of reading, after a first one: EXP an hour is waiting (the light says Idle)
const idleNow = s => s.expTo != null && s.activeMs - signOf(s) > CFG.idleMs;
// EXP came in for 2 minutes and none of it could be timed: the bar's steps are over 45 seconds apart and the chat's EXP lines aren't
// read (or fewer than the steps). The page says so (SLOW_BAR). One quest or one stray kill isn't it
const SLOW_BAR = 'The EXP bar moves too slowly to time here. Keep the chat\u2019s EXP lines in view.';
const tooSlow = s => s.activeMs >= 120000 && s.gainExp > 0 && s.steps >= 2 && (s.expLines || 0) < s.steps && expMsOf(s) === 0;
// the EXP clock for a problem report
const clockLine = s => `Clock: ${s.steps || 0} bar steps, ${s.expLines || 0} EXP lines, ${(s.grindMs / 60000 || 0).toFixed(1)} of ${(s.activeMs / 60000).toFixed(1)} min counted`;
// whether the run has an EXP an hour yet: 10 seconds on the grinding clock. It swings until settled (2 minutes), and
// until then the light says Timing your EXP
const rated = s => expMsOf(s) >= 10000;
const settled = s => expMsOf(s) >= 120000;
// a saved run's EXP minutes, what its EXP an hour goes over. A run saved since the grinding clock (its minutes carry a
// sixth number, their grinding seconds) gives what it saved. An older one saved the first kill to last clock, idle time
// in it, so it gives the smaller of that and its count of minutes that gained or lost EXP; with no minutes kept, what it
// saved. A minute with EXP on both sides of it counts whole. One beside an idle minute, or at an end of the run, was
// grinding for only part of it, so it counts as its EXP against a slow full minute's (the lower quartile, so the count
// leans high and the rate low), one at most; with under three full minutes every minute counts whole. Measured
// 2026-11-23 on made up runs: whole minutes read 62 minutes of grinding with 51 idle 11% low, this 1% low. Never
// rewritten in the database: every reader goes through here (builds.js keeps a copy, a test checks they agree)
function expMinOf(row) {
  const saved = row.exp_min != null ? row.exp_min : row.active_min || 0, ms = row.minutes;
  if (!Array.isArray(ms) || !ms.length || ms.some(m => !Array.isArray(m) || m.length > 5)) return saved;
  const on = ms.filter(m => m[1]), has = new Set(on.map(m => m[0])), full = m => has.has(m[0] - 1) && has.has(m[0] + 1);
  const usual = on.filter(full).map(m => Math.abs(m[1])).sort((a, b) => a - b), slow = usual[Math.floor((usual.length - 1) / 4)];
  const n = usual.length < 3 ? on.length : on.reduce((a, m) => a + (full(m) ? 1 : Math.min(1, Math.abs(m[1]) / slow)), 0);
  return Math.min(saved, Math.round(n * 1000) / 1000);
}
// avgExpPerKill: the EXP that comes with each kill of yours (expPerKill), for kills a minute (an estimate)
function stats(s, t, avgExpPerKill) {
  const mins = s.activeMs / 60000, hrs = mins / 60, o = { exp: s.gainExp, pct: s.gainPct, mins, pausedMins: (s.pausedMs || 0) / 60000, deaths: s.deaths, levels: s.levels };
  const expMins = o.expMins = expMsOf(s) / 60000, has = rated(s);
  o.tooSlow = tooSlow(s);
  o.expHr = has ? s.gainExp / (expMins / 60) : null;
  o.expMin = has ? s.gainExp / expMins : null;
  o.pctHr = has ? s.gainPct / (expMins / 60) : null;
  // what the grinding clock left out, and the plain number over all the time tracked, so the idle is never dropped unseen
  o.idleMins = Math.max(0, mins - expMins);
  o.allHr = mins >= 2 ? s.gainExp / hrs : null;
  // under 5% into a level the percent is too coarse to measure the level's size: the table's, unless the EXP line says otherwise
  const tab = EXP_TABLE[s.level], fits = tab && s.last && s.last.exp < tab && (s.last.pct < 0.5 || Math.abs(s.last.exp / (s.last.pct / 100) - tab) / tab < 0.03);
  const size = s.sizes[s.level] || (s.last && s.last.pct >= 5 ? s.last.exp / (s.last.pct / 100) : fits ? tab : null);
  o.expToLevel = size && s.last ? Math.max(0, size - s.last.exp) : null;
  o.hrsToLevel = size && s.last && o.expHr > 0 ? (size - s.last.exp) / o.expHr : null;   // never a time below zero
  // what deaths cost; a session from before this was kept estimates it from the minutes that went backwards
  const back = k => s.minutes.reduce((a, m) => a + (m[k] < 0 ? -m[k] : 0), 0);
  o.lostExp = s.lostExp != null ? s.lostExp : s.deaths ? back('exp') : 0;
  o.lostPct = s.lostPct != null ? s.lostPct : s.deaths ? back('pct') : 0;
  o.earnedPct = o.pct + o.lostPct;
  o.earnHr = has ? (s.gainExp + o.lostExp) / (expMins / 60) : null;   // with what deaths took put back, for kills a minute
  o.kpm = o.earnHr && avgExpPerKill ? o.earnHr / 60 / avgExpPerKill : null;
  o.potUsed = 0; o.potCost = 0;
  const usedBy = {}, by = {};
  for (const sl of Object.values(s.slots).concat(s.retired || [])) {
    o.potUsed += sl.used; o.potCost += sl.used * (sl.price || 0);
    if (sl.id && sl.used) usedBy[sl.id] = (usedBy[sl.id] || 0) + sl.used;
    // each potion drunk with what it cost, a slot taken off the bar too (kev, 2026-11-24: his Lemons left the tiles
    // once he swapped to Blues, so it looked like they weren't counted). Both Lemon ids are one
    if (sl.used > 0) { const nm = /lemon/i.test(sl.name || '') ? 'Lemon' : sl.name || 'Unknown item'; const g = by[nm] || (by[nm] = { name: nm, used: 0, cost: 0 }); g.used += sl.used; g.cost += sl.used * (sl.price || 0); }
  }
  o.potBy = Object.values(by).sort((a, b) => b.cost - a.cost);
  // each potion drunk for every 1% of EXP (Lemons per 1%), once there's a little EXP to divide by
  o.perPct = {};
  if (s.gainPct >= 0.3) for (const id of Object.keys(usedBy)) o.perPct[id] = usedBy[id] / s.gainPct;
  o.costHr = mins >= 2 ? o.potCost / hrs : null;   // potions an hour stay on the session clock: town Lemons cost too
  o.per1 = s.gainPct >= 0.3 && o.potCost > 0 ? o.potCost / s.gainPct : null;
  // mesos: the change between the first and latest inventory look, potions bought in between added back
  const m = s.meso;
  o.mesoLooks = m ? m.looks : 0;
  o.mesoJump = m && m.jump || null;
  o.mesosEarned = null; o.mesosHr = null; o.netHr = null; o.mesoMin = 0; o.mesoFrom = null; o.mesoTo = null; o.refills = null;
  if (m && m.first && m.last && m.last.t - m.first.t >= 60000) {
    o.refills = spentBetween(s, m.first, m.last);
    o.traded = tradedOf(m);
    o.mesosEarned = (m.last.v - m.first.v) + o.refills - o.traded;
    // the totals as read, to check against the game (a saved session only kept the difference)
    if (!m.saved) { o.mesoFrom = m.first.v; o.mesoTo = m.last.v; }
    o.mesoMin = mesoSpan(m) / 60000;
    // an hourly rate needs 10 minutes between the first and latest peek: over 2 minutes one lucky drop reads as 100K an hour
    if (o.mesoMin >= RATE_MIN) o.mesosHr = o.mesosEarned / (o.mesoMin / 60);
  }
  const e = etcOf(s);
  o.etcLooks = s.etcs ? s.etcs.looks : 0; o.etcValue = e.value; o.etcHr = e.value != null && e.min >= RATE_MIN ? e.value / (e.min / 60) : null;
  // profit: mesos earned + etc picked up (at NPC prices) - potions drunk
  // profit needs the mesos counted: etc minus potions alone reads as a big loss that is really just income not counted yet
  o.profitHr = o.mesosHr != null ? o.mesosHr + (o.etcHr || 0) - (o.costHr || 0) : null;
  o.netHr = o.profitHr;
  o.profit = o.mesosEarned != null ? o.mesosEarned + (o.etcValue || 0) - o.potCost : null;
  // pace: the last 5 and 10 minutes once the session reaches back that far, and since Reset average
  const at = snap(s, t);
  o.pace = {};
  for (const w of [5, 10]) {
    let a = null;
    for (const x of s.trail || []) { if (x.t <= t - w * 60000) a = x; else break; }
    o.pace[w] = a ? between(s, a, at) : null;
  }
  o.markT = s.mark ? s.mark.t : null;
  o.since = s.mark ? between(s, s.mark, at) : null;
  // the last 10 whole minutes against the session, after 12 minutes
  const now = minuteOf(s, t);
  if (o.expHr && now >= 12) {
    const last10 = s.minutes.slice(Math.max(0, now - 10), now).reduce((a, m) => a + m.exp, 0);
    o.trend = (last10 * 6) / o.expHr - 1;
  }
  return o;
}

/* ---------- the session result: was it positive or negative in mesos ---------- */

// Town trips: from the last kill before a refill to the first kill after it, on the active clock (a share pause is not
// in it). A refill before the first kill opens none. s.town is live only (toRow builds its own fields), and an older
// session without it counts as none.
function townIn(s) { return s.town || (s.town = { trips: 0, ms: 0, open: null }); }
function townOf(s, t) {
  const tw = s.town || { trips: 0, ms: 0, open: null };
  if (tw.open == null) return { trips: tw.trips, ms: tw.ms };
  return { trips: tw.trips + 1, ms: tw.ms + Math.max(0, s.activeMs - tw.open) };
}
// the Profit tile's parts and Mesos per 1%, all from result(). lootTabs: how many tabs have had every row looked at since the last
// sale (null without loot); lookT: the latest meso look, which is how old the number is. soon: the hourly number from RATE_SOON minutes
// until perHr has its RATE_MIN, only ever shown, never saved or compared
function profitOf(s, t) {
  const o = result(s, t), W = o.window;
  return { total: o.total, perHr: o.perHr, soon: o.perHr == null && o.total != null && W && W.mins >= RATE_SOON && W.mins < RATE_MIN ? o.total / (W.mins / 60) : null, perPct: o.perPct, mesos: o.window ? o.pickedUp + o.sold - o.otherBuys : null, loot: o.loot ? o.loot.value : null, potions: o.potions, lootCounted: !!o.loot,
    from: o.from, lootTabs: o.loot ? o.loot.tabs : null, lootOn: s.mode === 'loot', lootStarted: !!(s.bag && s.bag.startT), lookT: o.sure ? o.lookT : s.meso && s.meso.last ? s.meso.last.t : null, sure: o.sure };
}
// the small line under Profit: how much of the loot is in it, and from 5 minutes how old it is. With no loot in it yet it
// says why and what adds it (Rimmah, 2026-11-16: loot not counted sat there after the flip with no way to tell why): the
// switch is off, the bag hasn't been flipped, or it has and loot comes in with the next look at the bag (a row seen twice)
function profitWords(P, now) {
  if (!P) return '';
  if (P.from === 'bag') return 'from your bag';   // the lines can't be read
  // the rough Profit (pickup lines lead): about until the looks check it, and how old the latest look is from a minute
  if (P.sure && P.lootOn !== false) {
    if (P.lookT == null) return 'from pickups';
    const mins = now != null ? Math.floor((now - P.lookT) / 60000) : 0;
    return (P.sure === 'rough' ? 'about, ' : '') + 'checked' + (mins >= 1 ? ' ' + mins + ' min ago' : '');
  }
  const none = P.lootOn === false ? 'mesos only' : P.lootOn && !P.lootStarted ? 'flip your bag to add loot' : P.lootOn ? 'open your bag to add loot' : 'loot not counted';
  const base = !P.lootCounted ? none : P.lootTabs >= 3 ? 'with loot' : P.lootTabs > 0 ? 'loot from ' + P.lootTabs + ' of 3 tabs' : 'some loot counted';
  const age = P.lookT != null && now != null ? now - P.lookT : 0;
  return base + (age >= 300000 ? ', ' + Math.floor(age / 60000) + ' min ago' : '');
}

// Income is only known between looks, so every number is cut to one counted window: from the first meso look to the
// latest, in both modes. Loot counting adds the bag's loot as it stands (lootOf: every row's latest look against its
// first, plus what sales banked) once a row has been seen twice or a sale has banked something. Picked up is what's
// left of mesos earned once the shop is taken out, so the tiles add up: picked up + sold at the shop - other shop buys
// + loot kept - potions drunk = the session's total. A quickslot potion picked up in the window comes off the potion
// cost at its shop price (you drink it), never below zero. The Lemon and Meat tiles use the window too, or the whole
// session until there is one. A saved session returns the card it saved.
function result(s, t) {
  if (s.savedCard) return s.savedCard;
  const mode = s.mode === 'loot' ? 'loot' : 'track', m = s.meso;
  let a = null, b = null;
  if (!CFG.ROUGH && m && m.first && m.last && m.last.t - m.first.t >= 60000 && m.first.at && m.last.at) { a = m.first; b = m.last; }
  const A = a ? a.at : { active: 0, pct: 0, used: {} }, Z = b ? b.at : snap(s, t);
  const secs = (Z.active - A.active) / 1000, pct = Z.pct - A.pct;
  const drunk = id => Math.max(0, ((Z.used || {})[id] || 0) - ((A.used || {})[id] || 0));
  const eatOf = ids => { const n = ids.reduce((x, id) => x + drunk(id), 0); return { n, cost: ids.reduce((x, id) => x + drunk(id) * priceOf(s, +id), 0), everySec: n ? secs / n : null, perPct: n && pct >= 0.3 ? n / pct : null }; };
  const E = s.eat || { lemon: [], meat: [], meatHp: 0 }, ids = Object.keys(Z.used || {}), others = ids.filter(id => !E.lemon.includes(+id) && !E.meat.includes(+id));
  const o = { mode, window: null, pickedUp: null, sold: null, otherBuys: null, potions: null, found: null, loot: null, total: null, perHr: null, verdict: null,
    mesosOnly: null, flipped: false, perPct: null, eat: { lemon: eatOf(E.lemon), meat: Object.assign(eatOf(E.meat), { hp: 0 }) }, other: eatOf(others) };
  o.eat.meat.hp = o.eat.meat.n * (E.meatHp || 0);
  if (CFG.ROUGH && !s.uncounted) return roughOf(s, t, o, linesDead(s));
  if (!a) return o;
  o.window = { from: a.t, to: b.t, mins: secs / 60, sessionMins: s.activeMs / 60000 };
  const traded = ((m && m.trades) || []).filter(x => x.t > a.t && x.t <= b.t).reduce((x, y) => x + y.amount, 0);
  const earned = (b.v - a.v) + spentBetween(s, a, b) - traded, sh = shopOf(s, a.t, b.t);
  o.sold = sh.sold; o.otherBuys = sh.other;
  o.pickedUp = earned - sh.sold + sh.other;
  const cost = ids.reduce((x, id) => x + drunk(id) * priceOf(s, +id), 0);
  const got = Object.keys(Z.found || {}).reduce((x, id) => x + Math.max(0, (Z.found[id] || 0) - ((A.found || {})[id] || 0)) * priceOf(s, +id), 0);
  o.found = Math.min(cost, got); o.potions = cost - o.found;
  if (mode === 'loot') {
    const L = lootOf(s), B = s.bag;
    if (L && (L.banked !== 0 || BAG_TABS.some(tab => B.tabs[tab].rows.some(R => R && R.tb > R.ta)))) o.loot = L;
  }
  o.mesosOnly = o.pickedUp + o.sold - o.otherBuys - o.potions;
  o.total = o.mesosOnly + (o.loot ? o.loot.value : 0);
  o.perHr = o.window.mins >= RATE_MIN ? o.total / (o.window.mins / 60) : null;
  o.verdict = o.total >= 0 ? 'Profitable' : 'Losing';
  o.flipped = !!o.loot && o.mesosOnly < 0 && o.total >= 0;
  o.perPct = pct >= 1 ? o.total / pct : null;
  return o;
}
// The Profit with CFG.ROUGH on, over the whole run. From the pickup lines alone (spec 2026-12-15-self-running-sessions): their mesos,
// with loot counted, their items at worth, less the potions drunk. An hour goes by the grinding clock, as EXP an hour does.
// bag: the lines can't be read (linesDead), so the bag's looks count and the lines fill in what they don't cover. Mesos: the meso box from its first look to its latest plus the line mesos before and after, or every line meso
// with no look. Items: each tab's bag loot at worth, plus the named lines outside its looks (all of them for a tab never
// looked at). sure is 'checked' when the meso box and every tab were looked at within 5 minutes after the first kill and
// within 5 minutes of now, with no sale waiting on a look; 'rough' otherwise. lookT: the latest of those looks
const SURE_MS = 300000;
// each sale sells, oldest first, the lines picked up before it at their NPC price (the shop pays NPC): a sale of d takes the
// share d / npc (at most all) of what is still unsold, and that share's worth comes off
function cutLines(unc, sales) {
  if (!sales || !sales.length) return 0;
  const L = unc.slice().sort((a, b) => a.t - b.t);
  let npc = 0, w = 0, cut = 0, j = 0;
  for (const sale of sales.slice().sort((a, b) => a.t - b.t)) {
    while (j < L.length && L[j].t <= sale.t) { npc += L[j].npc; w += L[j].worth; j++; }
    if (npc <= 0) continue;
    const f = Math.min(1, sale.d / npc);
    cut += f * w; npc -= f * npc; w -= f * w;
  }
  return cut;
}
function roughOf(s, t, o, bag) {
  const m = bag ? s.meso : null, a = m && m.first, b = m && m.last, Z = snap(s, t), B = bag && s.bag && s.bag.v === 2 ? s.bag : null, loot = o.mode === 'loot';
  o.from = bag ? 'bag' : 'lines';
  const ids = Object.keys(Z.used || {});
  const cost = ids.reduce((x, id) => x + (Z.used[id] || 0) * priceOf(s, +id), 0);
  const got = Object.keys(Z.found || {}).reduce((x, id) => x + (Z.found[id] || 0) * priceOf(s, +id), 0);
  o.found = Math.min(cost, got); o.potions = cost - o.found;
  o.window = { from: s.t0, to: t, mins: expMsOf(s) / 60000, sessionMins: s.activeMs / 60000 };
  const all = bag ? shopOf(s, -Infinity, t) : { sold: 0, other: 0 };
  o.sold = all.sold; o.otherBuys = all.other;
  if (a && b) {
    const f = m.firstT != null ? m.firstT : a.t, inn = shopOf(s, f, b.t);
    const traded = (m.trades || []).filter(x => x.t > f && x.t <= b.t).reduce((x, y) => x + y.amount, 0);
    o.pickedUp = (b.v - a.v) + spentBetween(s, a, b) - traded - inn.sold + inn.other + lineMesos(s, -Infinity, f) + lineMesos(s, b.t, Infinity);
  } else o.pickedUp = lineMesos(s, -Infinity, Infinity);
  // the bag at worth, then the lines its looks don't cover, merged into the bag's row for the same item
  const L = bag && loot ? lootOf(s) : null, items = L ? L.items.map(i => Object.assign({}, i)) : [];
  let lines = 0;
  const unc = [];
  // to Infinity: a closed run's t is its last kill, and what that kill dropped came after it
  for (const x of loot ? pickedItems(s, -Infinity, Infinity) : []) {
    if (B && lineInBag(B.tabs[x.tab], x.t)) continue;
    const each = worthOf(x.id, x.npc, x.tab).each, v = x.n * each;
    lines += v;
    unc.push({ t: x.t, npc: x.n * (x.npc || 0), worth: v });
    const row = x.id != null && items.find(i => (i.ids || []).includes(+x.id));
    if (row) { row.n += x.n; row.value += v; continue; }
    const k = 'L' + (x.id != null ? x.id : x.tab + '|' + x.name), had = items.find(i => i.key === k);
    if (had) { had.n += x.n; had.value += v; continue; }
    const scroll = x.id != null && Math.floor(x.id / 10000) === 204;
    items.push({ key: k, name: x.name, n: x.n, price: each, value: v, kind: scroll ? 'scroll' : x.tab === 'Equip' ? 'equip' : x.tab === 'Use' ? 'use' : 'etc', rank: scroll ? 1 : 0, ids: x.id != null ? [+x.id] : [], line: true });
  }
  // sales made before any tab was whole sold some of these lines: take their share off at worth (the item rows keep their counts)
  const cut = bag ? cutLines(unc, s.lineSales) : 0;
  lines -= cut;
  if (L || items.length) {
    const held = L ? L.value : 0;
    const best = items.filter(i => i.n > 0 && BEST_KIND[i.kind])
      .sort((x, y) => BEST_KIND[y.kind] - BEST_KIND[x.kind] || (x.kind === 'scroll' ? y.rank - x.rank : 0) || y.price - x.price)[0] || null;
    items.sort((x, y) => (x === best ? -1 : y === best ? 1 : y.value - x.value));
    o.loot = { value: held + lines, items, best, banked: L ? L.banked : 0, tabs: L ? L.tabs : 0, bag: held, lines };
  }
  o.mesosOnly = o.pickedUp + o.sold - o.otherBuys - o.potions;
  o.total = o.mesosOnly + (o.loot ? o.loot.value : 0);
  o.perHr = o.window.mins >= RATE_MIN ? o.total / (o.window.mins / 60) : null;
  o.verdict = o.total >= 0 ? 'Profitable' : 'Losing';
  o.flipped = !!o.loot && o.mesosOnly < 0 && o.total >= 0;
  o.perPct = Z.pct >= 1 ? o.total / Z.pct : null;
  // checked or rough, and how old the looks are
  const k0 = s.firstKillT, mFirst = a ? (m.firstT != null ? m.firstT : a.t) : null, tabs = B ? BAG_TABS.map(tab => B.tabs[tab]) : [];
  let lookT = b ? b.t : null;
  for (const T of tabs) if (T.lastT != null && (lookT == null || T.lastT > lookT)) lookT = T.lastT;
  const fresh = x => x != null && k0 != null && x.first != null && x.first <= k0 + SURE_MS && x.last >= t - SURE_MS;
  const ok = k0 != null && fresh({ first: mFirst, last: b ? b.t : null }) && tabs.length === BAG_TABS.length
    && tabs.every(T => !T.pre && fresh({ first: T.firstT, last: T.lastT }));
  o.sure = ok ? 'checked' : 'rough';
  o.lookT = lookT;
  return o;
}
/* ---------- the last run: the Lemon rating and If you sold everything ---------- */
// rateRun: one Lemon for showing up, up to three for EXP an hour against your usual at the map, one when mesos an hour
// after potions is over 0. EXP goes by the whole percent the page shows (126K, 8% over your usual), so 2.75% over reads
// 3% and counts as 3% over. No usual is a first run (1). title and words are two lines on the page. No mesos an hour yet
// (no meso window) leaves the money out of both. how says where the Lemons came from in one line (Rimmah, 2026-11-30: what does 3
// out of 5 mean), howTip the EXP steps for a hover
const RATE_TIP = 'EXP an hour against your usual at this map: 1 Lemon for about the same, 2 for 3% over, 3 for 15% over. Profit: 1 Lemon when the run made more than its potions cost.';
const LEMON_COUNT = ['One Lemon', 'Two Lemons', 'Three Lemons', 'Four Lemons', 'Five Lemons'];
function rateRun({ expHr, usual, mesosHr }) {
  const pct = usual ? Math.round((expHr / usual - 1) * 100) : null;
  const expPts = pct == null ? 1 : pct >= 15 ? 3 : pct >= 3 ? 2 : pct > -3 ? 1 : 0;
  const lemons = 1 + expPts + (mesosHr > 0 ? 1 : 0);
  const head = pct == null ? 'Your first run here' : ['Slower than your usual here', 'About your usual here', 'Faster than your usual here', 'Way faster than your usual here'][expPts];
  const tail = mesosHr == null ? '.' : mesosHr > 0 ? ', and it more than paid for itself.' : ', and the potions cost more than it made.';
  const how = '1 for the run, ' + (pct == null ? '1 of 3 for EXP since you have no usual here yet' : expPts + ' of 3 for EXP against your usual here')
    + (mesosHr == null ? '' : ', ' + (mesosHr > 0 ? 1 : 0) + ' of 1 for profit') + '.';
  return { lemons, title: LEMON_COUNT[lemons - 1] + ' out of five', words: head + tail, how, howTip: RATE_TIP };
}
// soldAll: what the run came to if you sold everything: picked up + sold at the shop - other shop buys - potions, plus
// the loot still in the bag at priceOf(id or key, item) (FM when known). lootOf's rows are bag cells (key, n, NPC price),
// one picture that can be several items, so the caller prices them; a price that's missing or not a number adds 0, never
// NaN. Loot banked by an earlier sale had its rows forgotten, so it stays at the NPC price it was banked at. null with
// no meso window (result's pickedUp is null)
function soldAll(R, priceOf) {
  if (!R || R.pickedUp == null) return null;
  const L = R.loot, items = (L && L.items) || [];
  const loot = items.reduce((x, it) => {
    const p = +priceOf(it.id != null ? it.id : it.key, it), q = +(it.qty != null ? it.qty : it.n);
    return x + (isFinite(p) && isFinite(q) ? p * q : 0);
  }, 0);
  return R.pickedUp + (R.sold || 0) - (R.otherBuys || 0) - (R.potions || 0) + loot + ((L && L.banked) || 0);
}
// The loot count's Equip, Use and Etc list: a to do until the start flip (all three tabs have a length), three ticks for a
// moment after it, then gone for good: later looks count without it
function bagListShows(s, t) {
  const B = s && s.bag;
  if (!B || B.v !== 2 || B.startT == null) return true;
  return t - B.startT < BAG_TICKS_MS;
}
// the player's usual mesos an hour on a map: earlier saved sessions there, counted the same way, 10 minutes or longer;
// none until there are 3
function usualOf(rows, { mapId, mode, exceptId }) {
  return standing(rows, { mapId, exceptId, metric: 'mesosHr', mode }).usual;
}
// one saved run's number for a metric, or null when it doesn't count (too short, no result, no potions)
// part: the run's share on the map asked about (mapParts), for EXP an hour
function rowValue(r, q, part) {
  if (q.metric === 'mesosHr') {
    // a result over the whole run (before 2026-12-15) goes on its grinding minutes, as they all do since
    const min = Math.abs(r.result_min - r.active_min) < 0.002 ? expMinOf(r) : r.result_min;
    return (r.loot_mode || 'track') === q.mode && r.result != null && min >= BEST_MIN_RESULT ? r.result / (min / 60) : null;
  }
  if (q.metric === 'expHr') { const p = part || { w: 1, e: 1 }, min = expMinOf(r) * p.w; return min >= BEST_MIN_RESULT ? r.exp * p.e / (min / 60) : null; }   // 10 minutes of grinding
  if (q.metric === 'potPer1') {
    if (!(r.active_min >= BEST_MIN_RESULT) || !(r.pct >= 1) || !Array.isArray(r.potions)) return null;
    const used = r.potions.reduce((a, p) => a + ((q.potIds || []).includes(+p.id) ? p.used || 0 : 0), 0);
    return used > 0 ? used / r.pct : null;
  }
  return null;
}
// this run against the player's other runs on the same map: its rank, the best of the others (and when), and their plain
// average once there are 3. Potions per 1% is better the lower it is. A run with no map has no one to stand against
function standing(rows, q) {
  const lowerBetter = q.metric === 'potPer1';
  const others = [];
  for (const r of q.mapId == null ? [] : rows || []) {
    if (r.id === q.exceptId) continue;
    // EXP an hour counts the part of a run on this map; mesos and potions aren't kept by map, so they take 80% of its grinding there
    const part = mapParts(r).find(p => p.id === +q.mapId);
    if (!part || (q.metric !== 'expHr' && part.w < 0.8)) continue;
    const v = rowValue(r, q, part);
    if (v != null && isFinite(v)) others.push({ v, t: Date.parse(r.started_at) });
  }
  const has = q.value != null;
  const better = has ? others.filter(o => lowerBetter ? o.v < q.value : o.v > q.value).length : 0;
  const best = others.reduce((b, o) => !b || (lowerBetter ? o.v < b.v : o.v > b.v) ? o : b, null);
  return { value: has ? q.value : null, rank: has ? better + 1 : null, of: others.length + (has ? 1 : 0), best: best && { v: best.v, t: best.t },
    usual: others.length >= 3 ? others.reduce((a, o) => a + o.v, 0) / others.length : null };
}
const BEST_MIN_RESULT = 10;

// a clock for every potion used in the last 10 minutes, at its rate over that window, the one running out first leading
// (Lemons for MP and Meat for HP both run at once); measuring: one is still in its first 2 minutes of use
function clocks(s, t) {
  const list = []; let measuring = false;
  for (const sl of Object.values(s.slots)) {
    if (sl.firstUse == null || sl.firstUse > t || !sl.uses.some(u => u[0] > t - CFG.rateWindow)) continue;
    if (t - sl.firstUse < CFG.minUse) { measuring = true; continue; }
    const from = Math.max(t - CFG.rateWindow, sl.firstUse), used = sl.uses.filter(u => u[0] > from && u[0] <= t).reduce((a, u) => a + u[1], 0);
    const perMin = used / ((t - from) / 60000);
    if (!perMin) continue;
    // a big change still in its 15 second check is shown at once (Rimmah, 2026-11-04: a refill took 15 s to show);
    // only drunk, bought and cost wait for it
    const left = sl.big ? sl.big.v : sl.count, secs = Math.round(left / perMin * 60);
    list.push({ id: sl.id, name: sl.name, key: sl.key, left, full: Math.max(sl.full || 0, left), perMin, secs, doneAt: t + secs * 1000, low: secs < CFG.low });
  }
  return { list: list.sort((a, b) => a.secs - b.secs), measuring };
}
const countdowns = (s, t) => clocks(s, t).list;
// the potion that runs out first
function countdown(s, t) {
  const c = clocks(s, t);
  return c.list[0] || (c.measuring ? { measuring: true } : null);
}

/* ---------- saving: one grind_sessions row (supabase/grind.sql) ---------- */

const iso = ms => new Date(ms).toISOString();
const r2 = v => Math.round(v * 100) / 100;
function mesosOf(s) {
  const m = s.meso;
  if (!m || !m.first || !m.last || m.last.t - m.first.t < 60000) return { earned: null, min: null };
  return { earned: (m.last.v - m.first.v) + spentBetween(s, m.first, m.last) - tradedOf(m), min: Math.round(mesoSpan(m) / 60) / 1000 };
}
// A break has no minutes: a stretch of 30 or more minute rows in which nothing was read (the share was off) is cut from
// a row and the rest renumbered. A run carried on 27 hours later kept 1,660 rows and was too big for the account
// (grind.sql's minutes check). Also for a row made before this, as it is sent
const BREAK_ROWS = 30;
function trimRow(row) {
  if (!row || !Array.isArray(row.minutes)) return row;
  const blank = m => Array.isArray(m) && !m[1] && !m[2] && m[3] == null && !(m[4] && Object.keys(m[4]).length) && !m[5] && m[6] == null;
  const out = [];
  for (let i = 0, j; i < row.minutes.length; i = j) {
    for (j = i; j < row.minutes.length && blank(row.minutes[j]); j++);
    if (j - i < BREAK_ROWS) for (let k = i; k < j; k++) out.push(row.minutes[k]);
    if (j < row.minutes.length) out.push(row.minutes[j++]);
  }
  if (out.length === row.minutes.length) return row;
  return Object.assign({}, row, { minutes: out.map((m, i) => [i].concat(m.slice(1))) });
}
function toRow(s) {
  const byId = {};
  for (const sl of (s.retired || []).concat(Object.values(s.slots))) {
    if (!sl.id) continue;
    const p = byId[sl.id] || (byId[sl.id] = { id: sl.id, name: sl.name, used: 0, bought: 0, price: sl.price });
    p.used += sl.used; p.bought += sl.bought; p.price = sl.price;
  }
  const potions = Object.values(byId).sort((a, b) => a.id - b.id);
  // the result card as shown (its loot list capped at 40 rows to fit its column), and how it was counted
  const card = result(s, s.tLast);
  if (card.loot && card.loot.items.length > 40) card.loot = Object.assign({}, card.loot, { items: card.loot.items.slice(0, 40) });
  // a rough run keeps its pickup log (40 rows at most) so the saved card can show it
  if (card.sure && !card.log && card.mode === 'loot') { const rows = logOf(s).rows.slice(0, 40); if (rows.length) card.log = rows; }
  const money = movesOf(s);
  if (money.list.length) { card.moves = money.list.slice(0, MOVES_KEPT); card.moved = money.total; }
  // mesos: what the pickup lines came to; from the bag, its two looks, else the lines and the shop
  const M = mesosOf(s), byLines = card.from === 'lines' || (M.earned == null && card.sure && s.pick && s.pick.mesos.sum > 0);
  const row = trimRow({ id: s.id, map_id: s.mapId, started_at: iso(s.t0), ended_at: iso(s.tLast), level_start: s.levelStart, level_end: s.level,
    // counted with loot only once the bag had some to count; before that the Just track way (the usual compares like with like)
    loot_mode: card.mode === 'loot' && !card.loot ? 'track' : card.mode, result: card.total, result_min: card.window ? Math.round(card.window.mins * 1000) / 1000 : null, card,
    // active minutes to 0.001 (a coarser cut shifts the rates of a short session)
    exp: Math.round(s.gainExp), pct: r2(s.gainPct), active_min: Math.round(s.activeMs / 60) / 1000, exp_min: Math.round(expMsOf(s) / 60) / 1000, deaths: s.deaths, potions,
    mesos_earned: byLines ? Math.round(card.pickedUp + card.sold - card.otherBuys) : M.earned, meso_min: byLines ? Math.round(card.window.mins * 1000) / 1000 : M.min, etc_value: etcOf(s).value, etc_min: etcOf(s).min,
    // [minute, EXP, percent, party, { itemId: used }, grinding seconds, own EXP, map (only when read, mapParts)]. The sixth marks a run saved since the
    // grinding clock: its exp_min is used as saved (expMinOf). The seventh is the EXP from your own kills (partyKills),
    // null in a minute with no EXP line read; the party number there is from the bonus lines (4 is 4 or more)
    minutes: (own => s.minutes.map((m, i) => [m.m, Math.round(m.exp), r2(m.pct), m.party, m.used, Math.min(60, Math.round((m.g || 0) / 1000)), own[i]].concat(m.map != null ? [m.map] : [])))(ownByMinute(s)) });
  // a card near its limit (CARD_CHARS, as text) keeps fewer of them, down to none: the run itself has to save
  for (let room = card.mode === 'loot' ? LOOT_KEPT - (card.log || []).length - ((card.loot && card.loot.items) || []).length : 0; room > 0; room -= 20) {
    const maps = lootMaps(s, row, room);
    if (!maps) break;
    if (JSON.stringify(card).length + JSON.stringify(maps).length <= CARD_CHARS) { card.maps = maps; break; }
  }
  return row;
}
// a saved session, for its charts and numbers (it can't take more readings). eat: as create's, for its Lemon and Meat
function fromRow(row, eat) {
  const s = create({ mapId: row.map_id, t: Date.parse(row.started_at), eat });
  s.id = row.id; s.tLast = Date.parse(row.ended_at); s.levelStart = row.level_start; s.level = row.level_end;
  s.levels = (row.level_end || 0) - (row.level_start || 0);
  s.gainExp = row.exp; s.gainPct = row.pct; s.activeMs = row.active_min * 60000; s.deaths = row.deaths;
  s.expFrom = 0; s.expTo = s.grindMs = expMinOf(row) * 60000; s.expFree = 0;   // its EXP minutes, an older run's worked out from its minutes
  s.lostExp = s.lostPct = null;   // not saved: estimated from the minutes
  for (const p of row.potions || []) s.slots['p' + p.id] = { key: 'p' + p.id, id: p.id, name: p.name, price: p.price, count: 0, pend: null, used: p.used, bought: p.bought, missing: 0, uses: [], firstUse: null };
  if (row.mesos_earned != null) s.meso = { saved: true, looks: 2, pend: null, first: { t: s.t0, v: 0, bought: 0 }, last: { t: s.t0 + row.meso_min * 60000, v: row.mesos_earned, bought: 0 } };
  // a saved session keeps only the etc value and its minutes: stand them in as one item worth 1 a piece
  if (row.etc_value != null) s.etcs = { looks: 2, pend: null, first: { t: s.t0, key: '', items: { v: { n: 0, price: 1 } } }, last: { t: s.t0 + row.etc_min * 60000, key: 'v', items: { v: { n: row.etc_value, price: 1 } } } };
  s.minutes = (row.minutes || []).map(([m, exp, pct, party, used, g, own, map]) => Object.assign({ m, exp, pct, party, used: used || {}, idle: !exp, g: (g || 0) * 1000, own: own != null ? own : null }, map != null ? { map } : {}));
  s.mode = row.loot_mode || 'track';
  if (row.card && row.card.mode) s.savedCard = row.card;   // it opens to the card it showed
  else if (row.mesos_earned != null) s.savedCard = olderCard(s, row);
  else s.uncounted = true;   // it never counted any mesos: no Profit to work out from its potions alone
  return s;
}
// a session saved before the result card: its card from the numbers it kept (mesos earned over its peeks, the etc it
// picked up as loot, every potion it drank), the same sum it showed then as its profit
function olderCard(s, row) {
  const o = stats(s, s.tLast), live = result(Object.assign({}, s, { savedCard: null, meso: null }), s.tLast);
  const loot = o.etcValue != null ? { value: o.etcValue, items: [], best: null } : null, total = o.profit;
  return { mode: loot ? 'loot' : 'track', window: { from: s.t0, to: s.t0 + (row.meso_min || 0) * 60000, mins: row.meso_min || 0, sessionMins: row.active_min || 0 },
    pickedUp: o.mesosEarned, sold: 0, otherBuys: 0, potions: o.potCost, loot, total, perHr: o.profitHr, verdict: total >= 0 ? 'Profitable' : 'Losing',
    mesosOnly: o.mesosEarned - o.potCost, flipped: !!loot && o.mesosEarned - o.potCost < 0 && total >= 0, perPct: row.pct >= 1 ? total / row.pct : null, eat: live.eat, other: live.other };
}

// The whole session as rows of 60 minutes, one row an hour (the strip in This run): each cell is that minute's EXP, a minute
// with none (or a gap) is 0. Takes the session's minutes (objects with exp) or plain numbers; an empty list is no rows.
function wholeRows(minutes) {
  const xs = (minutes || []).map(m => typeof m === 'number' ? m : (m && m.exp > 0 ? m.exp : 0)), rows = [];
  for (let i = 0; i < xs.length; i += 60) rows.push(xs.slice(i, i + 60));
  return rows;
}
// the pop-out's EXP line (Look C, 2026-12-05): EXP an hour over the run, a point a minute, each the last 5 minutes (the same
// window as the big number) as EXP over grinding time. A window with under a minute of grinding in it is no point. Live
// minutes only (objects with exp and g). A death's loss counts as none, as the number adds deaths back; the EXP of a first kill
// after a break stays in (the number leaves part of it out), so a point right after one runs a little high. Points are a
// minute each by index: an idle stretch with no points is not drawn as a gap
function expHrLine(s) {
  const ms = (s && s.minutes) || [], out = [];
  for (let i = 0; i < ms.length; i++) {
    let exp = 0, g = 0;
    for (let j = Math.max(0, i - 4); j <= i; j++) { exp += Math.max(0, ms[j].exp || 0); g += ms[j].g || 0; }
    if (g >= 60000) out.push(exp / g * 3600000);
  }
  return out;
}
// a smooth line through every point (Catmull-Rom as curves, so it can bulge a touch between them), left to right across w,
// lo at the foot and hi at the top of h, 3 in from each edge; a flat line sits in the middle. end: the last point, y: where a value sits
function smoothPath(ys, w, h, lo, hi) {
  const r = v => Math.round(v * 10) / 10, y = v => r(hi > lo ? h - 3 - (v - lo) / (hi - lo) * (h - 6) : h / 2);
  const P = ys.map((v, i) => [r(ys.length > 1 ? 3 + i * (w - 6) / (ys.length - 1) : w - 3), y(v)]);
  let d = 'M' + P[0].join(',');
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], e = P[Math.min(P.length - 1, i + 2)];
    d += ' C' + [r(b[0] + (c[0] - a[0]) / 6), r(b[1] + (c[1] - a[1]) / 6)] + ' ' + [r(c[0] - (e[0] - b[0]) / 6), r(c[1] - (e[1] - b[1]) / 6)] + ' ' + c;
  }
  return { d, end: P[P.length - 1], y };
}
// ---- party quests (spec 2026-12-13, task 4): the chat window's box lines, each counted once ----
// chatTracker().feed(read), read being PickupLines.readChat's { lines, boxes }: the box entries on lines not seen before.
// The last 60 chat lines are kept and each read is lined up against them in order, forgiving a few wrong letters, so a damaged
// read can't wipe what was seen, and place still tells two boxes opened in one minute apart. Lines under the last one that lined
// up are new. A read that lines up with nothing is new only when its stamps aren't older than the newest one seen (top): a page
// scrolled back was counted before. An unread stamp is never held back. Each kept line says whether its box was counted, so one
// first seen damaged counts when it reads clean. The first read counts nothing (what shows may be old)
const stampOf = t => { const m = /^\[(\d\d):(\d\d)\]/.exec(t); return m ? m[1] * 60 + +m[2] : null; };
const notOlder = (s, top) => s == null || top == null || (s - top + 1440) % 1440 < 720;   // the clock wraps at midnight
const sameLine = (a, b) => a.length === b.length && [...a].every((c, i) => c === b[i] || c === '?' || b[i] === '?');
// how many letters differ (put in, left out or wrong), a ? fitting any; past CHAT_OFF two lines aren't the same, nor with other stamps
const CHAT_OFF = 3, CHAT_KEEP = 60;
function chatOff(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > CHAT_OFF || (a[0] === '[' && !sameLine(a.slice(0, 7), b.slice(0, 7)))) return CHAT_OFF + 1;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = new Array(b.length + 1).fill(CHAT_OFF + 1);   // only the letters within CHAT_OFF places: 12 lines against 60 in a few ms
    if (i <= CHAT_OFF) next[0] = i;
    for (let j = Math.max(1, i - CHAT_OFF); j <= Math.min(b.length, i + CHAT_OFF); j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] || a[i - 1] === '?' || b[j - 1] === '?' ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
// two reads of a box lost line whose rewards tell them apart (its line and the always potion read alike for every box). Compared from
// the bottom up, as far as both show: the window's top cuts a reward off, and one with none read fits any
function otherBox(a, b) {
  const x = a || [], y = b || [], say = r => r.name + 'x' + r.qty;
  for (let i = 1; i <= Math.min(x.length, y.length); i++) if (chatOff(say(x[x.length - i]), say(y[y.length - i])) > CHAT_OFF) return true;
  return false;
}
// the read's lines lined up with the kept ones: for each, the kept line it is, or null. The most and closest pairs in order win, a box line worth two,
// and of two equal places the upper line of the read (one more line like it under it is then the new one)
function lineUp(kept, lines) {
  const n = kept.length, m = lines.length, out = lines.map(() => null);
  const w = kept.map(k => lines.map((l, j) => { const d = chatOff(k.text, l.text); return d > CHAT_OFF || otherBox(k.reward, l.reward) ? 0 : (l.box ? 20 : 10) - d + (m - j) / 100; }));
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], w[i][j] ? w[i][j] + best[i + 1][j + 1] : 0);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (w[i][j] && best[i][j] === w[i][j] + best[i + 1][j + 1]) out[j++] = kept[i++];
    else if (best[i][j] === best[i + 1][j]) i++; else j++;
  }
  return out;
}
// The window only scrolls: when the last lines kept are the read's first ones, one for one, everything under them is new. Boxes opened
// in a row need this (an item given before would line up with its old box). Null when it doesn't show so plainly: lineUp decides.
// shortcut: the same item three times running reads as one box less, until something other than the chat counts them
const sameRead = (k, l) => chatOff(k.text, l.text) <= CHAT_OFF && !otherBox(k.reward, l.reward);
function scrolled(kept, lines) {
  const same = sameRead, m = lines.length;
  const hits = k => lines.slice(0, k).filter((l, i) => { const x = kept[kept.length - k + i]; return x && same(x, l); }).length;
  if (hits(m) >= m - 1) return null;   // the same window again, a line damaged or not
  for (let k = m - 1; k >= 3; k--) if (hits(k) === k) return lines.map((l, i) => i < k ? kept[kept.length - k + i] : null);
  return null;
}
const unread = x => x.split('?').length;
function chatTracker() {
  let kept = null, top = null, prev = [];
  return { feed(read) {
    const box = new Map(((read && read.boxes) || []).map(e => [e.y, e])), was = top, out = [];
    const lines = ((read && read.lines) || []).map(l => ({ y: l.y, text: l.text, box: box.has(l.y), reward: (box.get(l.y) || {}).reward }));
    if (!lines.length) return out;
    for (const l of lines) { const s = stampOf(l.text); if (s != null && notOlder(s, top)) top = s; }
    if (!kept) { kept = lines.map(l => ({ text: l.text, done: true, reward: l.reward })); return out; }
    // the window as it was at the last read, line for line: nothing new, whatever lines lineUp left out of the kept ones
    const still = prev.length === lines.length && lines.every((l, i) => l.y === prev[i].y && l.box === prev[i].box && sameRead(prev[i], l));
    prev = lines;
    if (still) return out;
    const plain = scrolled(kept, lines);
    let at = plain || lineUp(kept, lines);
    // a second box's lines can fit the first one's better than its own line alone does: the upper of two like box lines is the kept one
    const j0 = plain ? -1 : lines.findIndex((l, j) => box.has(l.y) && !at[j] && at.some((k, n) => n > j && k && box.has(lines[n].y) && chatOff(k.text, l.text) <= CHAT_OFF && !otherBox(k.reward, l.reward)));
    if (j0 >= 0) {
      const k = at.find((k, n) => n > j0 && k && box.has(lines[n].y) && chatOff(k.text, lines[j0].text) <= CHAT_OFF && !otherBox(k.reward, lines[j0].reward));
      at = [...lines.slice(0, j0).map(() => null), k, ...lineUp(kept.slice(kept.indexOf(k) + 1), lines.slice(j0 + 1))];
    }
    const last = at.findLastIndex(k => k);
    lines.forEach((l, j) => {
      const e = box.get(l.y);
      let k = at[j];
      if (!k) {
        if (last < 0 && !notOlder(stampOf(l.text), was)) return;
        k = { text: l.text, done: false };
        if (j > last) kept.push(k);
        else {
          // between lines seen before: a box line not read when it came in, if the ones around it came after the first read and no counted box is there
          const up = at.slice(0, j).findLast(x => x), b = kept.indexOf(at.slice(j).find(x => x));
          if (!e || !up || kept.slice(kept.indexOf(up) + 1, b + 1).some(x => x.done)) return;
          kept.splice(b, 0, k);
        }
      } else if (unread(l.text) < unread(k.text)) k.text = l.text;
      if (e && !k.done) { k.done = true; k.text = l.text; out.push(e); }
      if (l.reward && l.reward.length > (k.reward || []).length) k.reward = l.reward;
    });
    kept = kept.slice(-CHAT_KEEP);
    return out;
  } };
}
// a lost box line's reward (chatBoxes' e.reward, names as read, without spaces): the always potion (its name, once) kept apart
// from the random item. No reward lines: not read, never guessed. { box, read, potion, items: [{ name, qty }] }
function boxOpened(e, always) {
  const key = window.PickupLines.chatKey, r = e.reward || [], items = []; let potion = false;
  for (const x of r) if (!potion && key(x.name) === key(always)) potion = true; else items.push({ name: x.name, qty: x.qty });
  return { box: e.box, read: r.length > 0, potion, items };
}
// The party quest log (grind.js's grind.pq, { fin, box }) and the account's pq_log rows (supabase/pq-log.sql). An entry made signed
// out has no owner and goes to whoever signs in next; one made signed in is only that player's. up: the account has it.
const pqOwn = (e, uid) => !e.owner || e.owner === uid;
const pqMine = (L, uid) => { const mine = xs => (xs || []).filter(e => uid ? pqOwn(e, uid) : !e.owner); return { fin: mine(L.fin), box: mine(L.box), bonus: mine(L.bonus) }; };
// hold: the id of a bonus stage that may still go on (K.b), kept back
function pqToSend(L, uid, max = 200, hold = null) {
  if (!uid) return [];
  const row = (e, kind) => ({ id: e.id, kind, pq: kind === 'box' ? null : e.pq, box: kind === 'box' ? e.box : null, at: new Date(e.t).toISOString(),
    exp: kind === 'box' ? null : e.exp, read: kind === 'box' ? !!e.read : null, potion: kind === 'box' ? !!e.potion : null, items: kind === 'box' ? e.items || [] : null, ...(kind === 'bonus' && { ms: e.ms, pct: e.pct }) });
  return L.fin.map(e => [e, 'fin']).concat(L.box.map(e => [e, 'box']), (L.bonus || []).map(e => [e, 'bonus'])).filter(([e]) => e.id && e.id !== hold && !e.up && pqOwn(e, uid))
    .sort((a, b) => a[0].t - b[0].t).slice(0, max).map(([e, k]) => row(e, k));
}
function pqSent(L, ids, uid) {
  const s = new Set(ids);
  for (const e of L.fin.concat(L.box, L.bonus || [])) if (s.has(e.id)) { e.up = true; e.owner = uid; }
  return L;
}
// the account's rows into the log: the ones this device lacks come in, the ones it has are marked up; the newest keep of each stay
function pqMerge(L, rows, uid, keep) {
  L.bonus = L.bonus || [];
  const have = new Map(L.fin.concat(L.box, L.bonus).map(e => [e.id, e]));
  for (const r of rows || []) {
    const e = have.get(r.id);
    if (e) { e.up = true; e.owner = uid; continue; }
    const t = Date.parse(r.at), base = { id: r.id, t, owner: uid, up: true };
    if (r.kind === 'fin') L.fin.push(Object.assign(base, { pq: r.pq, exp: r.exp == null ? null : +r.exp }));
    else if (r.kind === 'bonus') L.bonus.push(Object.assign(base, { pq: r.pq, exp: +r.exp, ms: +r.ms, pct: +r.pct }));
    else if (r.kind === 'box') L.box.push(Object.assign(base, { box: +r.box, read: !!r.read, potion: !!r.potion, items: r.items || [] }));
  }
  for (const k of ['fin', 'box', 'bonus']) L[k] = L[k].sort((a, b) => a.t - b.t).slice(-keep);
  return L;
}
// what the PQ tab shows of the log (pqMine's): PQs run and today, boxes opened (only ones seen opening: a box can wait in the bag,
// Rimmah 2026-12-19), unseen (finishes without one, a party quest at a time) and not read, the bonus stages (their percents added up, the average, newest first), and what they gave, one row an item, the most worth in all first, all together (total) and in groups. pqs: grind.json's; worth(item): { each, src } or null
const part = id => Math.floor(id / 1e4), scroll = id => part(id) === 204, potion = id => part(id) >= 200 && part(id) <= 202, equip = id => part(id) >= 100 && part(id) < 200, use = id => part(id) >= 200 && part(id) < 300;
const PQ_GROUPS = [['Scrolls', scroll], ['Equips', equip], ['Potions', potion], ['Use', id => use(id) && !scroll(id) && !potion(id)], ['Etc', id => !equip(id) && !use(id)]];
function pqTotals(L, pqs, now, worth) {
  const day = new Date(now).toDateString(), by = new Map();
  for (const b of L.box) for (const x of b.items || []) { const k = x.id || x.name, r = by.get(k); if (r) r.qty += x.qty; else by.set(k, { id: x.id, name: x.name, qty: x.qty }); }
  const unseen = pqs.reduce((n, q) => n + Math.max(0, L.fin.filter(f => f.pq === q.name).length - L.box.filter(b => b.box === q.box).length), 0);
  const items = [...by.values()].map(x => { const w = worth && worth(x); return worth ? { ...x, each: w ? w.each : null, src: w ? w.src : null, worth: w ? w.each * x.qty : 0 } : x; })
    .sort((a, b) => (b.worth || 0) - (a.worth || 0) || b.qty - a.qty), sum = xs => xs.reduce((a, x) => a + (x.worth || 0), 0);
  const groups = PQ_GROUPS.map(([name, has]) => ({ name, items: items.filter(x => has(x.id || 0)) })).filter(g => g.items.length).map(g => ({ ...g, worth: sum(g.items) }));
  const list = (L.bonus || []).slice().sort((a, b) => b.t - a.t), pct = list.reduce((a, x) => a + x.pct, 0);
  return { runs: L.fin.length, today: L.fin.filter(f => new Date(f.t).toDateString() === day).length, opened: L.box.length, unseen,
    unread: L.box.filter(b => !b.read).length, bonus: { n: list.length, pct, avg: list.length ? pct / list.length : null, list }, total: sum(items), groups, items };
}
// ---- the pace of party quests back to back (spec 2026-12-15) ----
// pqStreak(K, r, P): one read into the streak, r as add takes it with here, P the party quest (grind.json pq) r.here is a map of, or
// null. It starts at a stage, goes on while you're under 10 minutes away from its maps, and keeps its numbers until the next one
// starts; the other party quest is a new one. K (plain, kept as JSON): where ('stage', 'out' or null), since when reads have come
// without a break (fromT), the streak's own session s for its EXP (never saved or shown as a run), and runT, when this try began.
// Towns and some stages (KPQ 2 to 4) have no minimap picture, so a map that doesn't read changes nothing: a new try is the first
// stage read again after a finish, a stage past the second (Deep Burrow's exits lead back to the first) or 2 minutes, or after a finish any stage before the last one or 2 minutes later (a
// small minimap window cuts a tall map off, so the first stage may never read). A try the share started inside has no time (runT null).
// The last 5 times go on over a break from the same party quest: times (start to finish) and gaps (finish to finish), in ms
const PQ_AWAY_MS = 10 * 60000, PQ_AVG_MS = 12 * 3600000;
// K.b is the bonus stage's own (pqBonus), with or without a streak around it
function pqStreak(K, r, P) {
  K = streakRead(K, r, P);
  bonusRead(K, r, P);
  return K;
}
// ---- the bonus stage (spec 2026-12-19): K.b, a session s of its own for the EXP and the kill lines in there (plain, never saved or shown
// as a run), since when (t0), the last read that showed the map (mapT) and the last that was it or gained in it (end), and out, once another
// map read. Written down (an entry in K.put, for the page to take) when another map reads or none has for 2 minutes. Back in within those
// 2 minutes it goes on, and is written again under its own id: the page keeps it from the account until then (pqToSend)
function bonusRead(K, r, P) {
  const t = r.t, inside = !!P && +r.here === P.bonus;
  let b = K.b;
  const write = () => {
    const exp = Math.round(b.s.gainExp);
    if (exp <= 0 || b.wrote === exp) return;   // nothing gained in there is no bonus
    b.wrote = exp; (K.put || (K.put = [])).push({ id: b.id, pq: b.pq, t: b.t0, ms: b.end - b.t0, exp, pct: Math.max(0, Math.round(b.s.gainPct * 100) / 100) });
  };
  if (b && (t - b.mapT > PQ_UNREAD_MS || (inside && b.pq !== P.name))) { write(); b = K.b = null; }
  if (inside) {
    if (!b) b = K.b = { id: uuid(), pq: P.name, map: P.bonus, t0: t, s: create({ t, mapId: P.bonus }) };
    b.mapT = b.end = t; b.out = false;
  } else if (b && r.here != null && !b.out) { b.out = true; b.s.last = b.s.pend = null; write(); }   // what you gain outside isn't its EXP
  if (!b || b.out) return;
  const was = b.s.gainExp, x = { t, exp: r.exp, pct: r.pct, level: r.level, party: r.party };
  if (r.est) x.est = true;
  add(b.s, x);
  if (b.s.gainExp > was) b.end = t;
}
// the bonus stage you're in: { s, map, ms in it }, or null
function pqBonus(K) { const b = K && K.b; return b && !b.out ? { s: b.s, map: b.map, ms: b.end - b.t0 } : null; }
function streakRead(K, r, P) {
  const t = r.t, id = P ? +r.here : null, stage = !!P && id !== P.bonus && id !== P.exit;
  K = K || { where: null };
  if (K.seenT == null || t - K.seenT > CFG.maxGapMs) K.fromT = t;
  K.seenT = t;
  let on = !!K.s && t - K.pqT <= PQ_AWAY_MS;
  if (P) on = on && K.pq === P.name;
  if (stage) {
    const first = id === P.maps[0], late = t - K.pqT > PQ_UNREAD_MS;
    if (!on || K.where !== 'stage' || (first && (K.done || P.maps.indexOf(K.map) > 1 || late)) || (K.done && (late || P.maps.indexOf(id) < P.maps.indexOf(K.map)))) {
      const timed = t - K.fromT > CFG.maxGapMs && (first || (K.where === 'out' && t - K.outT <= PQ_UNREAD_MS));
      if (!on) {
        const avg = K.pq === P.name && t - K.pqT <= PQ_AVG_MS ? K : {};
        K = { b: K.b, put: K.put, seenT: t, fromT: K.fromT, pq: P.name, t0: t, s: create({ t }), fins: 0, times: avg.times || [], gaps: avg.gaps || [], paceN: 0, paceT: null, finT: null };
      }
      if (K.done) K.expAt = Math.max(0, K.s.gainExp);   // what the finished ones gave, the one starting left out
      K.runT = timed ? t : null; K.done = false;
      if (timed && K.paceT == null) K.paceT = t;
      on = true;
    }
    K.where = 'stage'; K.map = id;
  } else if (r.here != null) { K.where = 'out'; K.outT = t; }
  if (!K.s) return K;
  if (P && on) K.pqT = t;
  if (on && (P || (r.here == null && (t - K.pqT <= PQ_UNREAD_MS || (K.where === 'stage' && !K.done))))) {
    const x = { t, exp: r.exp, pct: r.pct, level: r.level };
    if (r.est) x.est = true;
    add(K.s, x); K.s.trail = [];
  } else K.s.last = K.s.pend = null;   // what you gain outside isn't its EXP: it goes on from the next read inside
  return K;
}
// a box earned line in party quest P. One joined halfway starts the clock of an hour at its finish instead of counting in it
function pqFinish(K, P, t) {
  if (!K || !K.s || K.pq !== P.name || t - K.pqT > PQ_AWAY_MS) return;
  t = Math.max(t, K.seenT);
  if (K.finT != null) K.gaps = [...(K.gaps || []), t - K.finT].slice(-5);
  K.fins++; K.finT = t; K.done = true;
  if (K.runT != null) { K.times = [...(K.times || []), t - K.runT].slice(-5); K.runT = null; }
  if (K.paceT == null) K.paceT = t; else K.paceN++;
}
// the streak's numbers, each null until it can be told: lastMs the last party quest's time, avg2 and avgMs the average of the last 2
// and the last avgN (5 at most) (avgOf 'start': start to finish, or while no start was seen 'finish': finish to finish, the wait
// between in it), perHr and expHr an hour, expPer each
function pqPace(K) {
  if (!K || !K.s) return null;
  const exp = Math.max(0, K.s.gainExp), ms = K.pqT - K.t0;
  const times = K.times || [], list = times.length ? times : K.gaps || [], mean = a => a.reduce((n, x) => n + x, 0) / a.length;
  const avg = list.length ? { lastMs: list[list.length - 1], avg2: mean(list.slice(-2)), avgMs: mean(list), avgN: list.length, avgOf: times.length ? 'start' : 'finish' } : { lastMs: null, avgMs: null };
  return { fins: K.fins, ...avg, perHr: K.paceN && K.finT > K.paceT ? K.paceN / ((K.finT - K.paceT) / 3600000) : null,
    expHr: ms >= 300000 ? exp / (ms / 3600000) : null, expPer: K.fins ? (K.done || K.expAt == null ? exp : K.expAt) / K.fins : null };
}
window.GrindSession = { CFG, sameSpot, cutNumber, expPerKill, splitStep, dropRows, partyWorth, partyVs, partyWhy, partyCurve, lootByMap, spotsOf, linesDead, linesQuiet, prizeWorth, pqTotals, pqStreak, pqBonus, pqFinish, pqPace, pqMine, pqToSend, pqSent, pqMerge, buffNow, buffsNow, EXP_TABLE, levelOfExp, expFromPct, wholeRows, create, add, expire, keeps, stats, expMinOf, idleNow, SLOW_BAR, clockLine, rated, settled, countdown, countdowns, minuteOf, toRow, trimRow, fromRow, mark, trade, keepMesos, movesOf, rebase, lootOf, bagTabs, bagOpening, profitWords, shopOf, learnPrice, result, rateRun, soldAll, townOf, profitOf, usualOf, standing, bagListShows, pickMap, mapParts, pickups, setWorth, worthOf, logOf, lineMesos, partyKills, partyByMinute, partyPower, countedNow, expHrLine, smoothPath, chatTracker, boxOpened };
})();
