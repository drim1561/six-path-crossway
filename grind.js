// Grind tab (#grind): one click EXP and potion tracker. Share the game window and everything reads itself (screen.js):
// the EXP line, the game's stretch, the level, every quickslot potion and the mesos when the inventory opens (the party
// and etc items are left out for now, until they read right). grind-session.js turns the readings
// into minutes and numbers; this file draws the page (one column of Windows: All time, the Now grinding
// card with this session on its band, grind-now.js, Session details with the session's card and potions, then Your runs and
// Your record from every saved session), the pop out over the game, and saves to the player's private grind_sessions rows or this device.
// Design: docs/superpowers/specs/2026-10-31-grind-tab-design.md
(function () {
'use strict';

const { shortName, tip: nameTip } = window.ItemNames;   // pixel-icons.js: every item name is drawn short, the game's own in the hover
const MS = () => window.MapleScreen, GS = () => window.GrindSession;
const MAP_SEARCH_MS = 5000;
// KEY_SHARE: the shared drop rates, '' before the notice has shown, then seen, on or off; KEY_DROPQ the rows on their way, KEY_TOTALS everyone's, KEY_DROPPED the last runs sent
const KEY_SHARE = 'grind.dropShare', KEY_DROPQ = 'grind.dropQ', KEY_TOTALS = 'grind.dropTotals', KEY_DROPPED = 'grind.dropsSent', KEY_STEP = 'grind.pathStep';
const KEY_OPEN = 'grind.open', KEY_LAST = 'grind.last', KEY_LOCAL = 'grind.local', KEY_SEEN = 'grind.seen', KEY_PRICES = 'grind.prices', KEY_HOME = 'grind.mesoHome', KEY_SIZE = 'grind.size';
// (no window sizes are kept since round 2: the pop-out fits what it shows, so grind.layoutSizes3 is left behind, never read)
const KEY_LAYOUT = 'grind.layout', KEY_LOOT = 'grind.loot', KEY_CLASS = 'grind.class';
// the app's overlay: See-through (25 to 100%, in fives) and Size (60 to 160%, in tens), kept on this device
const KEY_SEE = 'grind.seeThrough', KEY_SCALE = 'grind.overlayScale';
// the shop window is looked for over the whole frame this often (ticks) until it's been seen, then where it was each tick
const SHOP_SEARCH_EVERY = 6, SHOP_SEARCH_TOWN = 2, SHOP_QUIET_MS = 20000;   // the whole frame search for a shop: every 3 s where the minimap names no map (a town) and no kill
// came for 20 s (every 8 s found the Perion store 9 s late and booked its sales as pickups, Excavation run, 2026-11-15), every 8 s otherwise: it's the heaviest thing a tick does
// sessions kept on this device for all time: up to 200, the newest 20 with their minutes (the charts), older ones without
const LOCAL_MAX = 200, LOCAL_MINUTES = 20;
const NO_POTIONS = 'No potions on your quickslot bar yet (potions only count from the bar at the bottom right)';
const RESUME_MS = 30 * 60000, SAVE_MS = 60000, LEVEL_EVERY = 20, ICON_EVERY = 40, BAR_EVERY = 3, MESO_SEARCH_EVERY = 40, LOST_MS = 15000, BAG_NEAR_MS = 5000;
// Another potion named on a key that already had one. A cursor or a dragged item part way over the picture reads as a
// sure wrong potion (aaryn and jokertech, 2026-12-07: Lemons drunk under one booked as Sunrise Dew at 3,000 each), and it
// goes away; a real swap stays, and nearly always shows a very different count. So SWAP_READS reads in a row must agree
// (a full read is every 1.4 s), SWAP_NEAR_READS when the count moved SWAP_NEAR or less. True: take the potion read
const SWAP_READS = 3, SWAP_NEAR_READS = 30, SWAP_NEAR = 3;
// does this tick read in full (EXP, level, potions, mesos, map)? 1.4 s after the last full read, or at once when the clock went
// back (a replay); since is from the last tick, a full read on the regular pace (fast's early reads don't move it). With fast the
// ticks between peek at the EXP line, and it moving reads in full when the last full read (early, the time since it) was 0.5 s ago.
// Never while hands are on the overlay (a full read blocks the page up to 140 ms): those ticks read only the cheap lines
function readPace({ since, early = since, fast, moved, hands }) {
  if (hands) return false;
  return since < 0 || since >= 1400 || (!!fast && !!moved && early >= 500);
}
// does this fast tick look at the hover price? While the bag (its last read) or a shop is open, 100 ms after the last look at
// the least, never under the hands. Today's pace looks once in readLoot, on the 0.5 s tick
function hoverDue({ fast, hands, since, bag, shop }) {
  return !!fast && !hands && !!(bag || shop) && (since < 0 || since >= 100);
}
function swapSeen(k, id, value) {
  if (!k.id || !id || id === k.id) { k.swap = null; return true; }
  if (!k.swap || k.swap.id !== id) k.swap = { id, n: 0, need: Math.abs(value - k.v) <= SWAP_NEAR ? SWAP_NEAR_READS : SWAP_READS };
  return ++k.swap.n >= k.swap.need;
}
// the Windows app's bridge (window.sixPathApp, deps.app) this page needs; an older app is asked to update. RELEASES is
// where the app downloads from until CONFIG.appDownload is set
const NEED_BRIDGE = 1, RELEASES = 'https://github.com/drim1561/six-path-crossway/releases/latest';
// quitting the app waits this long at most for saves still on their way to the account
const LET_GO_MS = 3000;

/* ---------- formatting ---------- */

const fmt = n => Math.round(n).toLocaleString('en-US');
// a number in few characters, the one rule for the whole page (Rimmah's ledger): under 1,000 as is, 88.2K, then 126K (100K to under 1M has no
// decimal), then 1.23M
function fmtK(n) {
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  return s + (a >= 999500 ? (a / 1e6).toFixed(2) + 'M' : a >= 99950 ? Math.round(a / 1e3) + 'K' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'K' : String(Math.round(a)));
}
// the breakdown under the card: mesos earned with the totals it came from, so it can be checked against the game
function mesoLine(o) {
  const sign = n => (n >= 0 ? '+' : '−') + fmtK(Math.abs(n));
  const math = o.mesoFrom != null ? ' (' + fmt(o.mesoFrom) + ' to ' + fmt(o.mesoTo) + (o.refills ? ', plus ' + fmt(o.refills) + ' spent on potions' : '') +
    (o.traded ? ', leaving out ' + signed(o.traded) + ' traded' : '') + ')' : '';
  return [o.mesosEarned != null ? 'Mesos ' + sign(o.mesosEarned) + math : null, o.etcValue != null ? 'Etc ' + sign(o.etcValue) : null, 'Potions ' + sign(-o.potCost) + (o.potBy && o.potBy.length ? ' (' + o.potBy.map(g => fmt(g.used) + ' ' + g.name).join(', ') + ')' : '')].filter(Boolean).join(' · ');
}
// potions per 1%, whole (Rimmah, 2026-11-05: 11 and 2 read faster than 11.4 and 1.6); a real value under a half is "under 1"
const perFmt = n => n >= 0.5 ? String(Math.round(n)) : 'under 1';
// the same as a line: "25 for every 1%", with "about" in front of a real number and never in front of "under 1" ("about under 1" reads wrong)
const perLine = (n, about) => (about && n >= 0.5 ? 'about ' : '') + perFmt(n) + ' for every 1%';
const signed = n => (n >= 0 ? '+' : '−') + fmt(Math.abs(n));
// the jump question on the card: a rise is most likely loot sold to someone, a drop something bought from someone
const jumpQuestion = n => 'Your mesos went ' + (n > 0 ? 'up' : 'down') + ' by ' + fmt(Math.abs(n)) + ' since your last peek. ' +
  (n > 0 ? 'Sold loot to someone?' : 'Bought something from someone?');
// deaths count against the session; this says what they cost: "1 death (−2.88%)"
const deathText = o => o.deaths + ' death' + (o.deaths > 1 ? 's' : '') + (o.lostPct ? ' (−' + o.lostPct.toFixed(2) + '%)' : '');
// mesos typed by hand: 165k, 1.5m, 2b, commas (the same rule as the Appraiser and the ledger)
function parseMesos(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase().replace(/[, ]/g, '');
  const m = s.match(/^(\d*\.?\d+)([kmb])?$/);
  return m ? parseFloat(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1) : NaN;
}
const fmtDur = mins => { const m = Math.round(mins); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; };
// "1h 40m, 2 spots" for a session over more than one spot (GrindSession.spotsOf), else '': one spot goes by its map's name
const spotsWords = (S, mins = S.mins) => S.spots.length > 1 ? fmtDur(mins) + ', ' + S.spots.length + ' spots' : '';
// a saved run's EXP minutes: its grinding clock, with a run from before that clock rescored (GrindSession.expMinOf)
const expMinOf = r => GS() ? GS().expMinOf(r) : r.exp_min != null ? r.exp_min : r.active_min || 0;
// the small line beside EXP an hour (o: GrindSession.stats): EXP an hour counts only the time spent grinding, so from a
// minute of idle it says how long each was and what the number would be with the idle time in. No idle, no line
function clockLine(o) {
  if (!o || o.expHr == null || !(o.idleMins >= 1)) return '';
  return fmtDur(o.expMins) + ' grinding · ' + fmtDur(o.idleMins) + ' idle' + (o.allHr != null ? ' · ' + fmtK(o.allHr) + ' with the idle time' : '');
}
function clock(secs) {
  secs = Math.max(0, Math.round(secs));
  const h = Math.floor(secs / 3600), m = Math.floor(secs % 3600 / 60), s = String(secs % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
}
const timeOfDay = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dateOf = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' + timeOfDay(ms);
const plural = name => /s$|^meat$/i.test(name) ? name : name + 's';

/* ---------- is it reading everything ---------- */

// f: what the readers have seen. exp, level, size and counts are { ok, fail }: when the reader last worked, and when its
// current run of misses began (null while it works). meso: { at, unclear }: the last inventory look.
// Returns four checks (ok green, wait amber, bad red), the one thing to do (most important first), stuck, which lights
// up Find my game again, and the pop out's asks and steady words (see there). Red is kept for what breaks the core numbers; mesos only ever ask.
const PQ_SAYS = { run: ['In a PQ', 'In a party quest, counting its time and EXP'], bonus: ['Bonus stage', 'In the bonus stage, counting its EXP'],
  chat: ['In a PQ', 'Reading the box lines in the chat window'], wait: ['Between PQs', 'Watching the minimap and the chat for a party quest'] };
const STUCK_MS = 30000, STALE_MS = 15 * 60000, NO_GAME_TICKS = 20;
// which tab the panel is on next (home first, 2026-12-15): the one it's on, unless something started and the panel isn't being used.
// f: tab, now, kills (when the run's latest three were), pq (in a party quest map), using (the mouse or keyboard is on the panel), clickT (the
// last click in it), words (there are words in Home's find box), moved and pqMoved (it has moved for this run or this party quest, or you picked a tab since it started), pqAuto (it went to PQ by itself)
const GRIND_KILLS = 3, GRIND_MS = 60000, CLICK_WAIT = 10000;
function grindOn(kills, now) { const k = kills.slice(-GRIND_KILLS); return k.length === GRIND_KILLS && k[2] - k[0] <= GRIND_MS && now - k[2] < GRIND_MS; }
function nextTab(f) {
  if (f.using || (f.clickT != null && f.now - f.clickT < CLICK_WAIT) || (f.words && f.tab === 'home')) return f.tab;
  if (f.pq) return !f.pqMoved && (f.tab === 'home' || f.tab === 'run') ? 'pq' : f.tab;
  if (f.tab === 'pq' && f.pqAuto) return 'home';
  return f.tab === 'home' && !f.moved && grindOn(f.kills, f.now) ? 'run' : f.tab;
}
function health(f) {
  const t = f.t, ago = at => { const m = Math.floor((t - at) / 60000); return m < 1 ? 'just now' : m + ' min ago'; };
  const stuckOn = r => !!(r && r.fail != null && t - r.fail >= STUCK_MS);
  const C = {};
  // f.pq: the party quest view is up. It needs no mesos, bag or potions, so the light only says what the reading is doing
  C.exp = stuckOn(f.exp) ? { state: 'bad', text: "can't see the bar" } : f.exp.ok != null && f.exp.fail == null ? { state: 'ok', text: 'reading' } : { state: 'wait', text: 'looking' };
  // the level is read once a minute, and one read is enough for the session
  C.level = f.level.ok != null ? { state: 'ok', text: f.levelNow ? String(f.levelNow) : 'read' } : stuckOn(f.level) ? { state: 'bad', text: "can't read it" } : { state: 'wait', text: 'looking' };
  // f.slotsHidden: the quickslot bar is closed (its arrow points up), so there are no numbers to read and nothing is wrong
  C.potions = stuckOn(f.size) ? { state: 'bad', text: "can't measure the game" } : f.slotsHidden ? { state: 'wait', text: 'bar closed' } : stuckOn(f.counts) ? { state: 'bad', text: "can't read the numbers" }
    : f.counts.ok == null ? { state: 'wait', text: 'looking' } : f.potNone ? { state: 'wait', text: 'none on quickslots' } : { state: 'ok', text: f.potCount ? String(f.potCount) : 'reading' };
  const mesoStale = f.meso.at != null && t - f.meso.at > STALE_MS;
  // "Mesos waiting": the one line (the nudge) is the only place that asks for the inventory
  // f.loot.lead: the pickup lines count the mesos (and the loot, with Count my loot on), so nothing asks for the bag
  const lead = !!(f.loot && f.loot.lead);
  C.mesos = lead ? { state: 'ok', text: f.meso.at == null ? 'from pickups' : ago(f.meso.at) } : f.meso.unclear ? { state: 'wait', text: "can't read clearly" } : f.meso.at == null ? { state: 'wait', text: 'waiting' } : { state: mesoStale ? 'wait' : 'ok', text: ago(f.meso.at) };

  const stuck = ['exp', 'potions', 'level'].some(k => C[k].state === 'bad');
  // short: the two or three words the page's lantern says (and the pop out's light, when no ask is up); text: the whole sentence
  const say = (state, short, text, extra) => Object.assign({ state, short, text }, extra);
  // what only the player can do (spec 2026-12-16-needs-you), every one that holds now, the first one wins: kind, title and why are the Needs
  // you tab's, nudge is what the page says. now: it waited 30 seconds already, so no 5 more (askNext); fixed: no Not now; find: with Find
  // my game again; busy: the player is at it, so the light says that
  const asks = [], ask = (kind, title, why, nudge, extra) => asks.push(Object.assign({ kind, state: nudge && nudge.state === 'bad' ? 'bad' : 'wait', title, why, nudge }, extra));
  const STUCK = { now: true, fixed: true, find: stuck };
  // steady: what it says with nothing to ask (a red one is never left out); looked: the amber asks were looked for, so one that isn't there is done
  const end = (base, looked = false) => {
    const red = asks.find(a => a.state === 'bad');
    if (f.jump) ask('jump', 'Mesos ' + signed(f.jump.amount), f.jump.amount > 0 ? 'Sold loot to someone?' : 'Bought something from someone?', null, { fixed: true });
    const first = asks.find(a => a.nudge);
    return { jump: f.jump ? f.jump.amount : 0, checks: C, nudge: first ? first.nudge : base, stuck, asks, steady: red ? red.nudge : base, looked, sharing: !!f.sharing, quiet: !!(f.loot && f.loot.quiet) };
  };
  const app = !!f.app;   // the Windows app has no share step: Start picks the game
  // f.stopped: the player pressed Stop, so in the app the game wasn't lost
  // f.waiting: the app that opens to the panel (one panel step 4) looks for the game by itself and starts when it opens
  if (!f.sharing && app && f.waiting) return end(say('idle', 'Waiting for MapleStory', 'Waiting for MapleStory. Reading starts by itself when the game opens'));
  if (!f.sharing) return end(app ? (!f.hasSession ? say('idle', 'Press Start', 'Press Start to begin') : f.stopped ? say('idle', 'Stopped', 'Stopped. Press Start to carry on') : say('idle', 'Lost the game', 'Lost the game window. Press Start to carry on'))
    : f.hasSession ? say('idle', 'Stopped', 'Stopped. Press Start and pick your game window to carry on') : say('idle', 'Press Start', 'Press Start and pick your game window'));
  // f.noGame: a share in a browser has gone many frames without ever finding the game's bar, so it is most likely the wrong window
  // (this page, the browser) or a full screen game the window list can't offer; reshare opens the picker again
  if (f.noGame && !app) ask('game', "Can't find MapleStory", 'Pick the game window itself, or Entire Screen',
    say('bad', "Can't find MapleStory", "Grind can't find MapleStory in what you shared. Pick the game window itself, or Entire Screen if the game is full screen. Firefox often can't do this: try Edge or Chrome, or the Six Path Overlay app", { reshare: true }), { now: true, fixed: true });   // no button: picking again is on the page
  // f.cut: the EXP number reads, but no level fits it, three reads running: something sits over part of it. In a browser
  // that is Chrome's or Edge's "sharing a window" bar when the game's bottom edge is the screen's (a friend's report, 2026-11-21)
  if (f.cut) ask('cut', 'Uncover your EXP bar', 'Nothing counts until it shows', say('bad', app ? 'EXP bar covered' : 'Hide the sharing bar', app ? "Part of the EXP number is covered, so nothing counts. Move whatever sits over the EXP bar"
    : "Part of the EXP number is covered, so nothing counts. Press Hide on the browser's sharing bar, or move whatever sits over the EXP bar"));
  if (C.exp.state === 'bad') ask('exp', "Can't see EXP bar", app ? 'Is the game open, with the bar showing?' : 'Is the game still shared, with the bar showing?',
    say('bad', "Can't see EXP bar", app ? "Can't see your EXP bar, paused. Is the game open, with the bar showing?" : "Can't see your EXP bar, paused. Is the game still shared, with the bar showing?"), STUCK);
  if (stuckOn(f.size)) ask('size', "Can't measure game", app ? 'Is it minimized, or very small?' : 'Share the game window itself, at full size',
    say('bad', "Can't measure game", app ? "Can't measure the game. Is it minimized, or very small?" : "Can't measure the game. Share the game window itself, at full size"), STUCK);
  else if (C.potions.state === 'bad' && !f.pq) ask('counts', "Can't read quickslots", 'Make the game window bigger',
    say('bad', "Can't read quickslots", app ? "Can't read your quickslot numbers. Make the game window bigger, or press Find my game again" : "Can't read your quickslot numbers. Make the game window bigger, or start again"), STUCK);
  if (C.level.state === 'bad') ask('level', "Can't read level", 'Try Find my game again', say('bad', "Can't read level", "Can't read your level. Try Find my game again"), STUCK);
  if (f.pq && C.level.state !== 'bad' && f.exp.ok != null && f.size.ok != null) return end(say('ok', ...PQ_SAYS[f.pq]));
  if (f.exp.ok == null || f.size.ok == null) return end(say('rest', 'Looking for game', 'Looking for your game…'));
  const L = f.loot || {};
  if (f.slotsHidden) ask('slots', 'Open your quickslots', 'Little arrow, bottom right', say('wait', 'Open your quickslots', "Your quickslot bar is closed, so potions can't count. Press the little arrow at the bottom right of the game to open it"));
  else if (f.potNone) ask('pots', 'Put potions on your quickslots', 'So what you drink counts', say('wait', 'No quickslot potions', 'Put the potions you drink on your quickslots so they count'));
  // L.quiet (GrindSession.linesQuiet): a minute of kills with no pickup line read, so something sits over the corner they show in
  if (lead && L.quiet) ask('corner', 'Clear the bottom right', 'Loot is read there', say('wait', 'Clear the bottom right', "Can't see the game's pickup lines, so loot isn't counting. Move whatever sits over the bottom right corner of the game"));
  // Count my loot (f.loot: { on, pictures, started, lead, quiet, bagOpen }). A flip before the item pictures are in reads nothing
  if (L.on && L.pictures === false) return end(say('wait', 'Loading pictures', 'Loading the item pictures for Count my loot'), true);
  // the pickup lines lead: nothing asks for the bag. Not read (or a page without them): one flip at the start, every row seen from then on
  // counts (the forgiving bag, 2026-11-15), and a look whenever the last is 15 minutes old (it reads the mesos too)
  // flip: the pop out's light shows the three tabs' own checkmarks beside its words (bagTabStates in drawAsk)
  const bag = say('ok', 'Reading your bag', 'Reading your bag', { bag: true }), unclear = say('wait', 'Mouse off mesos', "Can't read your meso total clearly yet. Move the mouse off it");
  if (L.on && !L.started && !lead) ask('flip', 'Flip through your bag', 'Equip, Use and Etc, to the bottom', L.bagOpen ? bag : say('wait', 'Flip your bag', 'Open your bag and flip through Equip, Use and Etc, scrolling to the bottom of each', { flip: true }), { busy: !!L.bagOpen, now: !!L.quiet });   // now: 5 minutes of no lines went by already
  else if (!lead && (f.meso.at == null || mesoStale)) ask('bag', 'Open your bag', L.on ? 'To catch up your loot' : 'So your mesos count', f.meso.unclear ? unclear : say('wait', 'Open your bag', f.meso.at == null ? 'Open your inventory for a moment so mesos count'
    : 'Mesos last seen ' + ago(f.meso.at) + '. Open your inventory for a moment'), { busy: !!f.meso.unclear, now: !!L.quiet });
  // the resting words, blue as the Overlay's: nothing killed yet, or no kill came for 45 s (GrindSession.idleNow), so EXP an hour is
  // waiting. Anything asked for above wins
  // the bag is open (f.loot.bagOpen, until Bag counted has been said): the light says so and shows the tab lights. A flip takes longer
  // than 45 s without a kill, so it wins over Waiting for a kill
  return end(!lead && f.meso.unclear && !(L.on && !L.started) ? unclear : L.on && L.bagOpen ? bag
    : f.killed && f.idle ? say('rest', 'Waiting for a kill', 'No kills for a bit, so EXP an hour is waiting. It picks up at your next kill')
    // green: everything is read and EXP is coming in
    : f.killed ? say('ok', 'Grinding', 'Reading everything') : say('rest', 'Ready to grind', 'Reading everything'), true);
}
// which ask is up, from one look to the next (q: the last answer, null at first; h: health's; notNow: the kind just put off).
// since: when each one began, up: the one to show (the first that has held for ASK_HOLD), done: the one up was just seen to, said for
// ASK_DONE, off: the ones put off, each with when it was first gone (0 while it holds): back only after ASK_HOLD without it
const ASK_HOLD = 5000, ASK_DONE = 2000;
function askNext(q, h, now, notNow) {
  q = q || { since: {}, off: {}, up: null, done: null };
  const since = {}, off = {}, has = k => h.asks.some(a => a.kind === k);
  for (const a of h.asks) since[a.kind] = q.since[a.kind] != null ? q.since[a.kind] : q.done && q.done.kind === a.kind ? 0 : now;
  if (notNow) off[notNow] = 0;
  for (const k of Object.keys(q.off)) {
    const gone = has(k) || !h.looked ? 0 : q.off[k] || now;
    if (!gone || now - gone < ASK_HOLD) off[k] = gone;
  }
  const up = h.asks.find(a => !(a.kind in off) && (a.now || now - since[a.kind] >= ASK_HOLD)) || null, was = q.up;
  // (the corner given up on isn't seen to: still no lines, h.quiet)
  const done = up ? null : was && was.kind !== notNow && !has(was.kind) && !(was.kind === 'corner' && h.quiet) && (h.looked || (was.state === 'bad' && h.sharing)) ? { kind: was.kind, t: now } : q.done && now - q.done.t < ASK_DONE ? q.done : null;
  return { since, off, up, done };
}

// the panel's potion tiles. slots: Object.values(s.slots).concat(s.retired || []), where a retired slot is flagged
// retired: true so its stale count is never shown (the caller adds the flag); cds: GrindSession.countdowns (sorted).
// One tile per potion being drunk (both Lemon ids are one, Red and Blue each have their own), at most 2, the ones on the bar now. prevKeys is the keys shown last time, so two
// close clocks keep their order instead of flipping. [null] while nothing has been drunk.
const potionKind = name => /lemon/i.test(name || '') ? 'lemon' : /meat/i.test(name || '') ? 'meat' : 'other';
const potionKey = (id, name) => { const k = potionKind(name); return k === 'other' ? 'id' + id : k; };
const SWAP_GAP = 60;   // seconds of clock between two tiles before they trade places
function potionTiles(slots, cds, prevKeys = [], t, saved) {
  const kinds = {}, fresh = GS() ? GS().CFG.minUse : 120000;
  for (const sl of slots) {
    if (!(sl.used > 0) || sl.id == null) continue;
    const key = potionKey(sl.id, sl.name), g = kinds[key] || (kinds[key] = { key, kind: potionKind(sl.name), id: sl.id, name: sl.name, used: 0, count: undefined, full: 0, fresh: false, cd: null, onBar: false });
    g.used += sl.used;
    // a big change still in its 15 second check shows at once (GrindSession books it once it holds)
    const n = sl.big ? sl.big.v : sl.count;
    if (!sl.retired && n != null && (g.count === undefined || n > g.count)) g.count = n;
    if (!sl.retired) {
      g.onBar = true;
      g.full = Math.max(g.full, sl.full || 0, n || 0);
      if (sl.firstUse != null && t != null && t - sl.firstUse < fresh) g.fresh = true;
    }
  }
  for (const cd of cds || []) { const g = kinds[potionKey(cd.id, cd.name)]; if (g && !g.cd) { g.cd = cd; g.id = cd.id; g.name = cd.name; } }
  // the tiles follow the quickslots: a potion that left the bar gives up its tile as soon as another potion on the bar has
  // one, and keeps it (off your quickslots) only when nothing drunk is on the bar. Lemons and Meat come first, then the
  // others, each group by what runs out first (or by how much was drunk with no clock)
  const all = Object.values(kinds), live = all.filter(g => g.onBar), named = all.filter(g => g.kind !== 'other'), pool = live.length && !saved ? live : named.length ? named : all;   // a saved run shows its tiles as always
  const byClock = (a, b) => a.cd && b.cd ? a.cd.secs - b.cd.secs : a.cd ? -1 : b.cd ? 1 : b.used - a.used;
  let top = pool.filter(g => g.kind !== 'other').sort(byClock).concat(pool.filter(g => g.kind === 'other').sort(byClock)).slice(0, 2);
  const [a, b] = top;
  if (a && b && a.cd && b.cd && !a.cd.low && !b.cd.low && b.cd.secs - a.cd.secs < SWAP_GAP && prevKeys[0] === b.key) top = [b, a];
  return top.length ? top.map(g => ({ key: g.key, kind: g.kind, id: g.id, name: g.name, used: g.used, count: g.cd ? g.cd.left : g.count, full: g.full, cd: g.cd, fresh: g.fresh })) : [null];
}
// one tile's text: the clock, how many went down, what's left, a caption (Lemons get the lemonade jokes, Meat the plate),
// how full the glass is (0 to 100, against how full the slot was since the last refill) and low under 5 minutes. With no
// clock yet the glass is as full as the stack is, so it is never empty
const POTION_CAPS = { lemon: ['till the juice runs out', 'Squeeze time! Refill soon'], meat: ["till the plate's empty", 'Almost out! Refill soon'], other: ['till they run out', 'Almost out! Refill soon'] };
function potionTile(tile, t, viewing) {
  if (!tile) return { kind: 'none', clock: '··:··', n: '', verb: '', left: '', cap: 'starts once you drink', juice: 0, low: false };
  const c = tile.cd, n = fmt(tile.used || 0), verb = tile.kind === 'meat' ? 'eaten' : 'drunk', left = tile.count != null ? fmt(tile.count) + ' left' : '';
  // no count: every slot it was on has gone (it ran out, or left the bar), so the glass is empty and it says why
  if (!c) return { kind: tile.kind, clock: '··:··', n, verb, left, cap: viewing ? 'a saved session' : tile.count == null ? 'off your quickslots' : tile.fresh ? 'counting how fast you drink' : 'hardly touching it',
    juice: viewing ? 0 : Math.round(100 * Math.min(1, (tile.count || 0) / Math.max(tile.full || 0, tile.count || 1))), low: false };
  return { kind: tile.kind, clock: clock((c.doneAt - t) / 1000), n, verb, left: fmt(c.left) + ' left', cap: POTION_CAPS[tile.kind][c.low ? 1 : 0],
    juice: Math.round(100 * Math.min(1, c.left / (c.full || c.left || 1))), low: !!c.low };
}
// The class of grind-drops.json a ClassicRank job is (GET /api/v1/jobs names), '' when it can't tell: a Beginner, a first job Swordsman,
// Archer or Thief, and a Pirate, which have no class there. A first job Magician marks the same gear as all three mage classes (as native home.rs)
const JOB_CLASS = { cleric: ['Magician', 'Cleric', 'Priest'], fpwizard: ['Wizard (Fire/Poison)', 'Mage (Fire/Poison)'], ilwizard: ['Wizard (Ice/Lightning)', 'Mage (Ice/Lightning)'],
  fighter: ['Fighter', 'Crusader'], page: ['Page', 'White Knight'], spearman: ['Spearman', 'Dragon Knight'], hunter: ['Hunter', 'Ranger'],
  crossbowman: ['Crossbowman', 'Sniper'], assassin: ['Assassin', 'Hermit'], bandit: ['Bandit', 'Chief Bandit'] };
function classOfJob(job) {
  const j = String(job || '').trim().toLowerCase();
  return Object.keys(JOB_CLASS).find(c => JOB_CLASS[c].some(n => n.toLowerCase() === j)) || '';
}
// EXP an hour's switch in the pop-out. win: the window asked for ('5', '10', 'run' or 'since'); usual: this map's usual or null.
// What it shows: the window's pace (a window with no pace yet is off, and the run shows instead) and the arrow against your
// usual, or with no usual a window against the run's own average. Under 2% there's no arrow
function expPick(o, win, usual) {
  const pace = { 5: o.pace && o.pace[5], 10: o.pace && o.pace[10], since: o.markT ? o.since : null };
  const has = k => !!pace[k] && pace[k].expHr != null;
  const key = has(win) ? win : 'run', value = key === 'run' ? o.expHr : pace[key].expHr;
  const against = usual != null ? usual : key === 'run' ? null : o.expHr;
  let vs = null;
  if (value != null && against) {
    const d = value / against - 1;
    if (Math.abs(d) >= 0.02) vs = { up: d > 0, text: (d > 0 ? '▲ ' : '▼ ') + Math.round(Math.abs(d) * 100) + '%' };
  }
  const labels = [['5', '5m'], ['10', '10m'], ['run', 'run']].concat(o.markT ? [['since', 'since ' + timeOfDay(o.markT).replace(/\s*[AP]M$/i, '')]] : []);
  return { win: key, value, vs, windows: labels.map(([k, label]) => ({ key: k, label, on: k === key, off: k !== 'run' && !has(k) })) };
}
// kills a minute from EXP an hour and the map's average EXP a kill; every = seconds between kills. Null when either is missing or 0
function killsPerMin(expHr, avgExp) {
  if (!expHr || !avgExp) return null;
  const perMin = expHr / 60 / avgExp;
  return { perMin, every: 60 / perMin };
}
function fmtKills(perMin) { return perMin < 10 ? (Math.round(perMin * 10) / 10).toFixed(1) : String(Math.round(perMin)); }
// the mushroom's one line, in order: out, a buff ran out, a buff ends soon, low, level up inside 5 minutes, the party just
// turned to surging (surge, Party power). party: the Party window is wanted (partyHint), behind the potions. A saved session says only that. buff is { kind: 'out' | 'soon', name } (GrindSession.buffNow with the game name), or null
function shroomLine(tiles, saved, hrsToLevel, buff, surge, party) {
  const ask = party ? 'Open the Party window once' : null;
  if (saved) return ask;
  const list = (tiles || []).filter(Boolean);
  const out = list.find(t => t.cd ? t.cd.left <= 0 : t.count === 0);
  if (out) return 'Out of ' + plural(out.name) + '!';
  if (buff) return (buff.name || 'A buff') + (buff.kind === 'out' ? ' ran out!' : ' ends soon!');
  const low = list.find(t => potionTile(t, 0, false).low);
  if (low) { const n = low.cd ? low.cd.left : low.count; return fmt(n) + ' ' + (n === 1 ? low.name : plural(low.name)) + ' left. Repot!'; }
  if (ask) return ask;
  if (hrsToLevel != null && hrsToLevel * 60 < 5) return 'Level up in ' + Math.max(1, Math.ceil(hrsToLevel * 60)) + ' min!';
  if (surge) return 'Your party is surging!';
  return null;
}
// the session clock: active time, ticking between reads, still in a pause (GrindSession's maxGapMs)
function elapsedSecs(s, now, live) {
  const gap = now - s.tLast;
  return s.activeMs / 1000 + (live && s.firstKillT != null && gap >= 0 && gap < (GS() ? GS().CFG.maxGapMs : 30000) ? gap / 1000 : 0);
}

// Count my loot: what a loot picture is, for the engine. L is data/loot-icons.json and potions grind.json's potions.
// Every scroll of a grade shares one picture, so a scroll is named by its grade; items sharing a picture are worth the
// lowest NPC price among them; pot is the potion ids in it (the quickslots count those)
const GRADES = { Lesser: 1, Intermediate: 2, Greater: 3, Chaos: 4 };
function lootItem(L, cell, tab, potions) {
  const ids = L.cells[cell].ids, first = L.items[ids[0]], scroll = ids.every(id => Math.floor(id / 10000) === 204);
  const grade = scroll ? String(first[1]).split(': ')[1] || '' : '';
  const pot = ids.filter(id => potions && potions[id]);
  return { key: tab[0] + cell, name: scroll && GRADES[grade] ? grade + ' scroll' : first[1], price: Math.min(...ids.map(id => L.items[id][2] || 0)),
    kind: scroll ? 'scroll' : tab === 'Equip' ? 'equip' : tab === 'Etc' ? 'etc' : 'use', rank: scroll ? GRADES[grade] || 1 : 0, pot: pot.length ? pot : undefined, ids };
}
// the session's Lemon and Meat tiles: how often, what it cost (or the HP it gave back), how many for every 1%, and a
// line by how many went down (Lemons fill a glass, Meat comes off a pig)
const QUIPS = { lemon: [[50, 'Barely a sip'], [200, 'A tall glass'], [500, 'A whole pitcher'], [Infinity, 'Enough to open a lemonade stand']],
  meat: [[10, 'Just a snack'], [50, 'A hearty lunch'], [150, 'A whole barbecue'], [Infinity, 'Somewhere a Ribbon Pig is nervous']] };
function eatLines(kind, g) {
  const lemon = kind === 'lemon', other = kind === 'other';
  if (!g || !g.n) return ['No ' + (lemon ? 'Lemons' : 'Meat') + ' this session'];
  const sec = g.everySec == null ? null : Math.round(g.everySec);   // whole seconds first, so never "1m 60s"
  const every = sec == null ? null : sec < 90 ? sec + ' seconds' : Math.floor(sec / 60) + 'm' + (sec % 60 ? ' ' + sec % 60 + 's' : '');
  return [every && (other ? (/^[aeiou]/i.test(g.name) ? 'An ' : 'A ') + g.name + ' every ' : lemon ? 'A Lemon every ' : 'A bite every ') + every, lemon ? g.cost != null && fmt(g.cost) + ' mesos of lemonade' : g.hp != null && fmt(g.hp) + ' HP chewed',
    g.perPct != null && perLine(g.perPct), QUIPS[kind === 'meat' ? 'meat' : 'lemon'].find(([max]) => g.n < max)[1]].filter(Boolean);
}

// all time on the page, from every saved session (rows as GrindSession.toRow writes them): totals, Lemons and Meat (o.lemon
// and o.meat: the client ids with those names, since two items are named Lemon), the most trained maps, personal bests
// and the last 30 days. Only what was tracked counts, so it's "since you started tracking", never the whole game
const BEST_MIN = 10;   // a session shorter than this can't be a best (3 lucky minutes aren't an EXP an hour)
const RATE_MIN = 1;    // and under this much grinding a saved run has no EXP an hour at all, so a few seconds never count as a run
const dayKey = ms => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function lifetime(rows, o) {
  const L = { sessions: rows.length, mins: 0, exp: 0, deaths: 0, levelFrom: null, levelTo: null, mesos: null, profit: null,
    lemon: { used: 0, cost: 0, pct: 0, bought: 0 }, meat: { used: 0, cost: 0, pct: 0, bought: 0 }, other: { used: 0, cost: 0, bought: 0, drinks: 0 }, maps: [], thirst: null, first: null,
    best: { expHr: null, longest: null, lemons: null, cheap1: null }, days: 0, streak: 0, daysList: [] };
  // Monsters felled (an estimate: a run's EXP over what one monster on its map gives on average, weighted by spawn count), Potions per
  // level (potions drunk over the levels' worth of EXP, runs of BEST_MIN or more) and Maps visited
  const kill = { n: 0, skipped: 0, by: {} }, per = { used: 0, pct: 0, lemon: [0, 0], meat: [0, 0], other: [0, 0] };
  let perBest = null, perWorst = null;
  const otherBy = {};   // other potions and food by item id: the receipt names them
  const maps = {}, byDay = {}, drank = {}, top = (k, v, row, low) => { const b = L.best[k]; if (!b || (low ? v < b.v : v > b.v)) L.best[k] = { v, row }; };
  for (const r of rows) {
    // EXP an hour on the grinding clock (expMinOf), hours on the session clock; a row from before any EXP clock: all of it
    const mins = r.active_min || 0, expMins = expMinOf(r), exp = r.exp || 0, pct = r.pct || 0;
    L.mins += mins; L.exp += exp; L.deaths += r.deaths || 0;
    if (r.level_start != null) L.levelFrom = L.levelFrom == null ? r.level_start : Math.min(L.levelFrom, r.level_start);
    if (r.level_end != null) L.levelTo = L.levelTo == null ? r.level_end : Math.max(L.levelTo, r.level_end);
    let cost = 0, lemons = 0, meat = 0;
    const kinds = { lemon: [0, 0], meat: [0, 0], other: [0, 0] };   // this run's [potions, mesos at the shop price] by kind
    for (const p of r.potions || []) {
      const c = p.used * (p.price || 0), g = o.lemon.includes(p.id) ? L.lemon : o.meat.includes(p.id) ? L.meat : L.other;
      g.used += p.used; g.cost += c; cost += c;
      g.bought += p.bought || 0;   // only what a run saw bought: the All time tab's receipt
      if (g === L.lemon) lemons += p.used; else if (g === L.meat) meat += p.used;
      else if (+p.id >= 2000000 && +p.id < 2030000) {   // any other potion or food stamps the Frequent Eater card too, and gets its own row on the receipt
        L.other.drinks += p.used || 0;
        const k = otherBy[p.id] || (otherBy[p.id] = { id: +p.id, name: '', used: 0, bought: 0, cost: 0 });
        k.used += p.used || 0; k.bought += p.bought || 0; k.cost += c || 0; if (!k.name && p.name) k.name = p.name;
      }
      const kd = kinds[g === L.lemon ? 'lemon' : g === L.meat ? 'meat' : 'other']; kd[0] += p.used || 0; kd[1] += c || 0;
    }
    // per 1% only over the sessions that drank them, so a session on other potions doesn't thin it out
    if (lemons && pct > 0) L.lemon.pct += pct;
    if (meat && pct > 0) L.meat.pct += pct;
    if (r.mesos_earned != null) L.mesos = (L.mesos || 0) + r.mesos_earned;
    // a session with a result (its counted window, loot and all) adds that; an older one, mesos earned less its potions
    if (r.result != null) L.profit = (L.profit || 0) + r.result;
    else if (r.mesos_earned != null) L.profit = (L.profit || 0) + r.mesos_earned - cost;
    // a run saved with no map counts everywhere else, but it isn't a map
    // a run over more than one map shares out by its minutes (mapParts): time by grinding time, EXP by EXP
    const parts = GS() ? GS().mapParts(r) : r.map_id != null ? [{ id: +r.map_id, w: 1, e: 1 }] : [];
    for (const p of parts) {
      const m = maps[p.id] || (maps[p.id] = { id: p.id, mins: 0, exp: 0, rateExp: 0, expMins: 0, first: Infinity }); m.mins += mins * p.w; m.exp += exp * p.e;
      if (expMins * p.w >= RATE_MIN) { m.rateExp += exp * p.e; m.expMins += expMins * p.w; }   // a part with no rate of its own adds none to its map's
      m.first = Math.min(m.first, Date.parse(r.started_at));   // the trail of signs goes in first trained order
    }
    if (expMins >= BEST_MIN) top('expHr', exp / (expMins / 60), r);
    if (mins > 0) top('longest', mins, r);
    if (lemons) top('lemons', lemons, r);
    if (lemons && r.map_id != null) drank[r.map_id] = (drank[r.map_id] || 0) + lemons;
    if (pct >= 0.3 && cost > 0) top('cheap1', cost / pct, r, true);   // the same 0.3% floor as the sessions list
    if (exp > 0) for (const p of parts.length ? parts : [{ id: null, e: 1 }]) {   // each map's share of the EXP over its own monsters
      const ms = p.id != null && o.maps && o.maps[p.id], spawns = ms ? ms.s : [], e = exp * p.e;
      let cnt = 0, tot = 0;
      for (const [mob, c] of spawns) { const x = o.mobs && o.mobs[mob]; if (x && x[2] > 0) { cnt += c; tot += c * x[2]; } }
      if (cnt && tot) { const per1 = e / (tot / cnt); kill.n += per1; for (const [mob, c] of spawns) { const x = o.mobs[mob]; if (x && x[2] > 0) kill.by[mob] = (kill.by[mob] || 0) + per1 * c / cnt; } }
      else kill.skipped++;
    }
    let used = 0; for (const p of r.potions || []) used += p.used || 0;
    if (mins >= BEST_MIN && pct > 0) {
      per.used += used; per.pct += pct;
      for (const k of ['lemon', 'meat', 'other']) { per[k][0] += kinds[k][0]; per[k][1] += kinds[k][1]; }
      if (pct >= 0.3 && used > 0) { const v = used / (pct / 100); if (!perBest || v < perBest.v) perBest = { v, row: r }; if (!perWorst || v > perWorst.v) perWorst = { v, row: r }; }
    }
    const began = Date.parse(r.started_at), k = dayKey(began);
    if (L.first == null || began < L.first) L.first = began;
    byDay[k] = (byDay[k] || 0) + mins;
  }
  L.other.kinds = Object.values(otherBy).filter(k => k.used > 0).sort((x, y) => y.used - x.used || x.id - y.id);
  for (const g of [L.lemon, L.meat]) { g.per1 = g.pct ? g.used / g.pct : null; delete g.pct; }
  for (const id of Object.keys(drank)) if (!L.thirst || drank[id] > L.thirst.n) L.thirst = { id: +id, n: drank[id] };
  L.maps = Object.values(maps).map(m => Object.assign(m, { expHr: m.expMins ? m.rateExp / (m.expMins / 60) : null })).sort((a, b) => b.mins - a.mins);
  // the three monsters on the podium, most kills first
  const killTops = Object.keys(kill.by).sort((a, b) => kill.by[b] - kill.by[a]).slice(0, 3).map(id => ({ id: +id, n: kill.by[id] }));
  L.kills = { n: kill.n, skipped: kill.skipped, top: killTops[0] || null, tops: killTops };
  // one level's shopping list: each kind's potions and mesos over the same levels as the big number, so the counts add up to it
  const lv = per.pct / 100, perKind = k => ({ n: per[k][0] / lv, mesos: per[k][1] / lv });
  L.potionsPer = per.pct > 0 && perBest ? { n: per.used / lv, best: perBest, worst: perWorst,
    list: { lemon: perKind('lemon'), meat: perKind('meat'), other: perKind('other'), mesos: (per.lemon[1] + per.meat[1] + per.other[1]) / lv } } : null;
  const totMins = L.maps.reduce((a, m) => a + m.mins, 0);
  let newest = null;
  for (const r of rows) if (r.map_id != null) { const t = Date.parse(r.started_at); if (!newest || t > newest.t) newest = { id: r.map_id, t }; }
  L.visited = { n: L.maps.length, fav: L.maps[0] ? { id: L.maps[0].id, share: totMins ? L.maps[0].mins / totMins : 0 } : null, newest };
  const keys = Object.keys(byDay).sort();
  L.days = keys.length;
  for (let i = 0, run = 0; i < keys.length; i++) {
    const prev = i && dayKey(Date.parse(keys[i] + 'T12:00:00') - 864e5) === keys[i - 1];
    run = prev ? run + 1 : 1; L.streak = Math.max(L.streak, run);
  }
  const noon = new Date(o.now); noon.setHours(12, 0, 0, 0);
  for (let i = 29; i >= 0; i--) { const k = dayKey(noon.getTime() - i * 864e5); L.daysList.push({ date: k, mins: byDay[k] || 0 }); }
  return L;
}

// one saved run as a row in Your runs: where and when, EXP an hour with its arrow against your usual at that map, Lemons and
// Meat (both Lemon ids count), mesos earned. edge: 'top' your best at the map, 'up' above your usual, 'down' below it, '' when
// there's no usual yet (3 other runs of 10 minutes or more), the run is too short, or it sits within 2% of the usual.
// o: { lemon, meat, fmtK, shortMap?, mapName? }
function runRow(r, rows, o) {
  const min = expMinOf(r);
  const expHr = min >= RATE_MIN && r.exp > 0 ? r.exp / (min / 60) : null;
  const count = ids => (r.potions || []).reduce((a, p) => a + (ids.includes(+p.id) ? p.used || 0 : 0), 0);
  const stand = window.GrindSession.standing(rows, { mapId: r.map_id, exceptId: r.id, metric: 'expHr', value: min >= 10 ? expHr : null });
  const diff = stand.usual && stand.value != null ? stand.value / stand.usual - 1 : null;
  const vs = diff != null && Math.abs(diff) >= 0.02 ? { sign: diff > 0 ? '▲' : '▼', pct: Math.round(Math.abs(diff) * 100), text: (diff > 0 ? '▲ ' : '▼ ') + Math.round(Math.abs(diff) * 100) + '%' } : null;
  const edge = stand.usual == null || stand.value == null ? '' : stand.rank === 1 ? 'top' : vs ? (diff > 0 ? 'up' : 'down') : '';
  const ms = r.mesos_earned, name = id => o.shortMap ? o.shortMap(id) : String(id), S = window.GrindSession.spotsOf(r), many = spotsWords(S);
  return { edge, map: many || name(r.map_id), spots: many ? S.spots.map(p => name(p.id)).join(', ') : '', best: edge === 'top',
    when: dateOf(Date.parse(r.started_at)) + (many ? '' : ' · ' + fmtDur(r.active_min || 0)), expHr, vs,
    lemons: count(o.lemon), meat: count(o.meat), mesos: ms == null ? null : (ms >= 0 ? '+' : '−') + o.fmtK(Math.abs(ms)) };
}

// pixel icons are shared with the page (pixel-icons.js, loaded by index.html)
const { pixelSvg, RAIL_ICONS, railIcon, arrowed, lineIcon } = window.PixelIcons;

/* ---------- the tab ---------- */

function mount(root, deps) {
  const { el, store, api, data, pictures } = deps;
  // in the Windows app: Start finds the game itself (no browser picker), the overlay is a window of its own that opens with
  // the share, and quitting lets the last save go first. appOld: an app older than this page, which can't start
  const app = deps.app || null, appOld = !!app && !(app.v >= NEED_BRIDGE);
  const jget = (k, d) => { try { const v = store.get(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const jset = (k, v) => store.set(k, JSON.stringify(v));
  const prices = jget(KEY_PRICES, {});
  // This map: none until the game shows it or one is picked (Rimmah, 2026-11-09: it used to start on the last map, or Remains <Tomb> I).
  // A run carried on after a reload keeps its own
  let mapId = null;
  // session: what is being read. It's only a run going once it has a kill (going); before that it just keeps what things stand at.
  // ended: the last run that closed, on show in Run until the next kill (KEY_LAST keeps it for this player over a reload)
  let session = null, viewing = null, ended = null, editing = false, picturesReady = false;
  let lastHealth = null, lastRows = [], rowsFor, lifeAt = 0;   // the checks as last drawn, the saved sessions as last listed, when all time was drawn
  const open = jget(KEY_OPEN, null);
  const going = () => !!session && session.firstKillT != null;
  // carry on after a reload or a dropped share. One whose 30 minutes ran out meanwhile is closed as it should be once the page is up (closeDue)
  if (open && open.tLast && (open.firstKillT != null || Date.now() - open.tLast < RESUME_MS)) { session = open; if (!GS().expire(open, Date.now())) mapId = open.mapId || null; }
  // The app opened anew starts empty (spec 2026-12-19 pq-tab-fresh-numbers). sessionStorage outlives a Reload and ends with the app, so a Reload
  // carries on. The run and the party quest pace are held, not shown: closed under 5 minutes after its last EXP read (KEY_SEEN), the first
  // EXP read that fits brings them back (heldRead). Else they go (putAway)
  const FRESH_MS = 5 * 60000, SEEN_EVERY = 10000;
  let held = null, lastSeen = null, seenSaved = 0;
  if (app) {
    let anew = false;
    try { anew = !sessionStorage.getItem('grind.opened'); sessionStorage.setItem('grind.opened', '1'); } catch (e) { /* storage blocked: it carries on */ }
    if (anew) {
      const seen = jget(KEY_SEEN, null);
      held = { run: session, pace: jget('grind.pqStreak', null), seen, quick: !!seen && Date.now() - seen.t < FRESH_MS, bad: 0, cut: 0 };
      session = null; mapId = null; store.set(KEY_LAST, '');
    }
  }
  // per share: where the EXP line is, the measured stretch, and what each reader last saw
  const st = { line: null, m: null, fw: 0, fh: 0, reads: 0, ticks: 0, expMiss: 0, measureAt: 0, levelAt: 0, level: null, party: null, slots: {}, lastSave: 0,
    sharing: false, stopped: false, potNone: false, potCount: 0, h: null, recent: [] };
  // when each reader last worked and when its current run of misses began, for the checks on the card
  const fresh = () => ({ exp: { ok: null, fail: null }, level: { ok: null, fail: null }, size: { ok: null, fail: null }, counts: { ok: null, fail: null } });
  st.h = fresh();
  const mark = (k, good) => { const r = st.h[k], now = Date.now(); if (good) { r.ok = now; r.fail = null; } else if (r.fail == null) r.fail = now; };
  MS().load(pictures).then(() => { picturesReady = true; });

  const mobsOf = id => { const m = data.maps[id]; return m ? m.s.map(([mob, count]) => { const x = data.mobs[mob]; return { id: mob, name: x[0], level: x[1], exp: x[2], hp: x[3], undead: x[4], count }; }) : []; };
  const avgExp = id => { let n = 0, e = 0; for (const m of mobsOf(id)) { n += m.count; e += m.count * m.exp; } return n ? e / n : null; };
  const perKill = (s, id, mins) => GS().expPerKill(s, avgExp(id), Date.now(), mins);   // EXP for each kill of yours, for Kills a minute
  const mapName = id => (data.maps[id] && data.maps[id].n) || 'Unknown map';
  const shortMap = id => mapName(id).replace(/^.*? : /, '');

  /* ----- layout: one column of Windows, the kit's: the status line, All time, the Now grinding card (the map's picker, the lantern, the
     buttons, the steps and this session on its band), Session details (folded away, since the pop out is the live view), then Your
     runs and Your record, every saved session added up ----- */
  // the status line and the pill are polite live regions: what they say reaches a screen reader without looking for it
  const status = el('p', { class: 'g-status', id: 'g-status', role: 'status' });
  const shareArea = el('div', { id: 'g-sharearea' });
  // the button row's flat buttons: a pixel icon and the words
  const btn = (id, icon, label, onclick) => el('button', { type: 'button', id, class: 'k-btn', onclick }, el('i', { 'aria-hidden': 'true' }, lineIcon(icon)), el('span', {}, label));
  // in the app the overlay opens with the share, so this only shows while it's closed during a session (showPop)
  const popBtn = btn('g-pop', 'pop', app ? 'Show the overlay' : 'Pop out over the game', () => popOut());
  // a fresh average from now on, to try another way of grinding; the session average keeps going
  // the quick reset: look for the bars, measure and name the potions again, keeping the session
  const refindBtn = btn('g-refind', 'find', 'Find my game again', () => refind());
  refindBtn.classList.add('sm');
  // the next frame from the share comes down as a picture, to send when something reads wrong
  const snapBtn = btn('g-snap', 'frame', 'Save a frame', () => { st.wantSnap = true; setStatus('Saving the next frame from your game…'); });
  // the app's power button (an app built before its bridge had quit shows none); the shell saves first, as the tray's Quit does
  const quitBtn = app && typeof app.quit === 'function' ? btn('g-quit', 'power', 'Quit the app', () => Promise.resolve().then(() => app.quit()).catch(() => {})) : null;
  // the app's Settings window from the main window too (Rimmah, 2026-11-04: with clicks passing through, the way back to
  // the overlay's ⚙ was Alt+Tab), the overlay open or not; in a browser (2026-11-29) the same Settings opens on the page,
  // inside the one window, and the pop-out keeps its own ⚙
  const oneWindow = !!window.GrindAppView && (!!app || window.BT_ONEWINDOW !== false);
  const setBtn = app || oneWindow ? btn('g-settings', 'gear', 'Settings', () => app ? openSettings() : appView.open(appView.opened() === 'set' ? null : 'set')) : null;
  // Maple Chat (chat-strip.js): the app only, and only when index.html loaded it (its switch is closed: window.BT_CHAT or bt.chat = on)
  const chat = app && window.ChatStrip ? window.ChatStrip.build(Object.assign({ el, lineIcon }, typeof window.BT_CHAT_HOOKS === 'function' ? window.BT_CHAT_HOOKS() : null)) : null;
  // the app's version and what its own update check found (it checks each time it starts; the answer is kept a minute),
  // in small print under the buttons (Rimmah, 2026-11-04: not in the pop-out's Settings)
  const verLine = app ? el('p', { id: 'g-ver', class: 'g-note g-ver' }, 'Version ' + (app.version || '')) : null;
  if (verLine) new Promise(res => res(app.checkUpdate())).then(window.GrindSettings.updateLine, () => window.GrindSettings.updateLine(null))
    .then(t => { verLine.textContent = 'Version ' + (app.version || '') + ' · ' + t; });
  const CHECKS = [['exp', 'EXP line'], ['size', 'Game size'], ['level', 'Level'], ['potions', 'Potions'], ['mesos', 'Mesos']];
  // before a share the checks only list what will be read; Looking… starts with the share (startChecks)
  const check = el('ul', { class: 'g-check k-sr', id: 'g-check' }, CHECKS.map(([k, label]) => el('li', { 'data-k': k, class: 'idle' }, el('b', {}, label), el('span', {}))));
  const V = {};
  // a row of The numbers: the label with its small line, and the number on the right (a row's number keeps its V name)
  const row = (k, label, sub, attrs) => el('div', Object.assign({ class: 'k-row' }, attrs || {}), el('span', { class: 'g-nl' }, label, sub ? V[sub] = el('small', {}) : null), V[k] = el('span', { class: 'g-nv' }, '·'));
  // the lantern in Now grinding's title bar, with its words (a polite live region): lit while it reads, red when something's wrong, grey when not sharing
  V.pill = el('div', { class: 'k-lamp g-pill off idle', id: 'g-pill', role: 'status' }, V.pillText = el('span', {}, 'Press Start'));
  // the pickup lines lead the loot and mesos (the rough Profit), so the bag is never needed
  const LINES_LEAD = window.BT_ROUGH !== false && window.BT_PICKUPS !== false && !!window.PickupLines;
  const lastStep = LINES_LEAD ? 'Grind. Your loot and mesos count as you pick them up' : app ? 'Open your inventory now and then for mesos' : 'Grind. Open your inventory now and then for mesos';
  const steps = el('ol', { class: 'g-steps' }, (app ? ['Open MapleStory', 'Press Start, it finds the game by itself', lastStep]
    : ['Open MapleStory', 'Press Start and pick the MapleStory window', lastStep]).map(t => el('li', {}, t)));
  // the one thing to do, only when something needs you
  const toStart = app ? 'Press Start to begin' : 'Press Start and pick your game window';
  V.nudge = el('div', { class: 'g-nudge idle', id: 'g-nudge', hidden: '' }, toStart);
  // a check that matters is failing: its words and Find my game again at the end, in place of the old chips (the lantern goes red with it)
  V.problemText = el('span', {});
  // the wrong window or a full screen game: stop this share and open the picker again (inside the click, so the browser allows it)
  const reshareBtn = btn('g-reshare', 'pop', 'Share again', () => { capture.stop(); const b = shareArea.querySelector('#g-share'); if (b) b.click(); });
  reshareBtn.classList.add('sm'); reshareBtn.hidden = true;
  V.problem = el('div', { class: 'g-problem', id: 'g-problem', hidden: '' }, V.problemText, reshareBtn, refindBtn);
  // a big jump between peeks: a trade or a big buy isn't grinding, so it asks (a rise is likely loot sold to someone,
  // so Keep it comes first; a drop, something bought, so Leave it out does)
  V.tradeQ = el('span', {});
  V.tradeYes = el('button', { type: 'button', id: 'g-tradeyes', onclick: () => answerJump(true) }, 'Leave it out');
  V.tradeNo = el('button', { type: 'button', id: 'g-tradeno', onclick: () => answerJump(false) }, 'Keep it');
  V.trade = el('div', { class: 'g-nudge wait', id: 'g-trade', hidden: '' }, V.tradeQ, ' ', V.tradeYes, ' ', V.tradeNo);
  // The numbers: plain rows in two columns, in the order Rimmah reads them. The card keeps its id and its rows' V names, so the
  // numbers that move here are the same ones the card always drew
  V.tradeBox = el('div', { class: 'g-tradebox', id: 'g-tradebox' }, el('button', { type: 'button', class: 'linkish', id: 'g-tradebtn', onclick: () => openTrade() }, 'Leave out a trade'));
  V.mesos = el('p', { class: 'g-note', id: 'g-mesos' }, 'Mesos: not counted yet');
  V.perPotRow = row('perPot', 'Potions per 1%'); V.perPotL = V.perPotRow.firstChild;
  V.perPot2Row = row('perPot2', ''); V.perPot2Row.hidden = true; V.perPot2L = V.perPot2Row.firstChild;
  V.mesoRow = row('mesoBig', 'Mesos earned', 'mesoSub', { id: 'g-mesokpi' }); V.mesoBig.className = 'g-nv g-big';
  V.expRow = row('expHr', 'EXP an hour', 'sub');
  // New run (Pitta's report, 2026-12-17): closes the run now, and the next kill starts the next one. It asks once. Beside the run's clock on
  // the panel's Now and beside the big EXP an hour on the page, each built once so a frame never takes a press off it
  let endAsk = null, freshRun = '';   // endAsk: the run it is asking about; freshRun: what New run did with the last one, until a run is going
  const newRunCtl = () => {
    const b = (cls, w, fn) => el('button', { type: 'button', class: 'g-nrb' + cls, onclick: fn }, w), E = {};
    const ask = on => { endAsk = on && session ? session.id : null; render(); (on ? E.yes : E.start).focus(); };
    E.start = b(' start', 'New run', () => ask(true)); E.yes = b(' yes', 'Yes, new run', () => newRun()); E.no = b('', 'No', () => ask(false));
    E.ask = el('span', { class: 'g-nrask', hidden: '' }, el('span', {}, 'End this run?'), E.yes, E.no);
    const box = el('span', { class: 'g-nrun', hidden: '' }, E.start, E.ask);
    return { box, draw: on => { const asking = on && endAsk === session.id; box.hidden = !on; E.start.hidden = asking; E.ask.hidden = !asking; } };
  };
  V.newRun = newRunCtl();
  const card = el('div', { class: 'g-card', id: 'g-card' },
    V.expRow, V.mesoRow,
    row('time', 'Time', 'timeSub'), row('gain', 'EXP gained'), row('kpm', 'Kills a minute'), row('pots', 'Potions used'),
    row('costHr', 'Potions an hour'), row('per1', 'Cost per 1%'), V.perPotRow, V.perPot2Row,
    row('paceV', 'Pace', 'pace'), row('level', 'Level', 'next'));
  V.expHr.id = 'g-exphr'; V.pace.id = 'g-pace'; V.sub.textContent = toStart;
  // the pop out over the game: one panel (in the site's theme) built here and moved into the pop out window, in one of three layouts that
  // ⇆ Layout flips (kept on the device). EXP an hour leads every one, with four little columns (Mesos, EXP gained, Per 1%, Lv
  // in), a small timer tile for each potion being drunk (one or two), a top strip, and the one thing to do under them, only
  // when it needs you. Tile (timers stacked on the right), Bar (one slim row) and Column (down the side). Each layout has its
  // own window width for one potion tile and for two (Bar's second tile sits in the row, so it's wider, the mockup's 1230),
  // and the window is as tall as the panel shows, plus ROOM above it (round 2: the window fits what's showing)
  const SP = {};
  const askEls = [0, 1].map(() => el('div', { class: 'dr-ask', hidden: '' }));   // the drop rates' notice, in the panel and on the page (drawShareAsk)
  const WIDTHS = { tile: { 1: 280, 2: 280 }, column: { 1: 344, 2: 344 } };   // the slim line has none: it is as wide as its words (lineW)
  // the open panel is this wide (spec 2026-12-15-self-running-sessions) on every tab but PQ, its text the size it has at WIDTHS. With the tabs'
  // column (TABS_W) it's 400 (spec 2026-12-19) and never over a third of the screen, else it stays at WIDTHS
  const WIDE = 320, TABS_W = 80;
  // the text is never bigger than the mockups' 14 px (times the app's Size): a layout whose lines are shorter than its width
  // (Column) keeps the room beside them rather than taking a bigger font, one whose lines are longer (Tile) takes a smaller one
  const FONT = 16;
  // the space above the panel, for the mushroom and its bubble. Only the app has it (see-through there). On the site it was a
  // dark empty band over the panel (Rimmah, 2026-11-15), so the site's pop-out has no room and no mushroom (g-noroom)
  // window.BT_POPROOM === true gives the site the room too, so the tests can check the mushroom in a browser
  // 42: the mushroom's own height, now that no bark frame lends it room (Look C, 2026-12-05)
  const ROOMY = !!app || window.BT_POPROOM === true, ROOM = ROOMY ? 42 : 0;
  // Tile and Bar only (Grind refresh, 2026-11-18: Column left; WIDTHS.column stays for its picture and old tests). Bar is the slim line since the
  // cleaner overlay (2026-12-17): one line as wide as its words, its arrow opening the same expanded panel as Tile's (look())
  const ORDER = ['tile', 'bar'];
  // anything not a layout now (a saved hero, corner or column) opens as Tile
  let layout = ORDER.includes(store.get(KEY_LAYOUT)) ? store.get(KEY_LAYOUT) : 'tile';
  // the app's own (the site's pop-out can't be see-through, so there both stay at 100%): See-through is how far the panel's
  // bark, glass and moss fade while it's left alone (60% with nothing saved, a saved level kept), never its text, pictures
  // or buttons; Size scales the overlay window. Always on top and Clicks pass through are the app's, read from it at the
  // start and each time Settings opens (its tray can change Clicks pass through)
  const kept = (k, lo, hi, step, d) => { const v = Math.round(+store.get(k) / step) * step; return v >= lo && v <= hi ? v : d; };
  let see = app ? kept(KEY_SEE, 25, 100, 5, 60) : 100, scale = kept(KEY_SCALE, 60, 160, 1, 100);
  const prefs = { onTop: true, pass: false };
  let prefsAt = 0;   // when the app was last asked for them
  // a little column: label over number, a small line under
  const kTile = (k, label) => (SP[k + 'Box'] = el('div', { class: 'g-k g-k-' + k }, SP[k + 'L'] = el('div', { class: 'g-kl' }, label), SP[k] = el('div', { class: 'g-kn' }, '·'), SP[k + 'Sub'] = el('div', { class: 'g-ks' })));
  // Per 1%'s number is a potion's picture and how many go down, for one potion or two, and one potion's against your usual
  const perPart = () => { const P = {}; P.box = el('span', { class: 'g-perp' }, P.img = el('img', { alt: '', hidden: '' }), P.n = el('span', {}, '·')); return P; };
  SP.perN = [perPart(), perPart()];
  SP.perN[1].box.hidden = true;
  // EXP gained, Kills so far and Per 1% left the pop-out (Grind refresh, 2026-11-18; the page keeps them): hidden, still filled
  const hid = t => { t.hidden = true; return t; };
  const perTile = () => { const t = kTile('per', 'Per 1%'); t.replaceChild(el('div', { class: 'g-kn g-ppr' }, SP.perN[0].box, SP.perN[1].box, SP.perUs = el('span', { class: 'g-us', hidden: '' })), SP.per); return t; };
  // a potion is a cooldown slot (look E, 2026-12-01): its picture in a square slot that goes dark like a skill on cooldown,
  // the rim lit in the potion's color for what's left and the spent part swept clockwise from the top (--spent, set by
  // renderClocks), the clock beside it. The counts and the caption are in its hover
  const potTile = () => {
    const P = {};
    P.box = el('div', { class: 'g-pot none' },
      el('span', { class: 'cd-slot k-cd' }, el('span', { class: 'cd-in' }, P.img = el('img', { alt: '', hidden: '' }), el('i', { class: 'k-cd-shade', 'aria-hidden': 'true' }))),
      P.clock = el('span', { class: 'g-pclock' }, '··:··'));
    return P;
  };
  SP.pots = [potTile(), potTile()];
  // the sections ▾ opens to (one panel steps 2 and 3). Party is Run's sub tab since 2026-12-18
  // the tabs run down the left (spec 2026-12-15-home-first). Crates is filled by box.js through pop.sec, Recipes by recipes.js's panel
  // (deps.recipes), Path by builds.js's panel (deps.path)
  const SECS = [['home', 'Home'], ['prices', 'Prices'], ['run', 'Run'], ['pq', 'PQ'], ['crates', 'Crates'], ['recipes', 'Recipes'], ['path', 'Path']];
  // the tabs fold away while the panel isn't used (home first), in the app only: out for 5 seconds at the start, back with the mouse or the
  // keyboard, gone 2 seconds after. The site's pop-out can resize only just after a press, and an app without moveOverlay can't keep
  // the right edge still, so there they stay. They start folded in the app and come out once the window is in its place (onOpen).
  // window.BT_FOLD === false keeps them out in the app too, for the tests
  const FOLDS = !!app && typeof app.moveOverlay === 'function' && window.BT_FOLD !== false, TABS_START = 5000, TABS_LEFT = 2000;
  SP.secB = {};
  // the panel opens on Home, unfolded, every time: nothing is kept (window.BT_POPSEC, the tests' hook, opens it on another tab)
  const FIRST_SEC = window.BT_POPSEC || 'home';
  let secPick = FIRST_SEC;
  // Run's sub tabs (spec 2026-12-17-run-tab), kept on the device: the run so far, the party (only in one, 2026-12-18), the map's drops, what was picked up. Drops and Loot were
  // tabs of their own until then, so a pick of one kept from that time opens Run's
  const RUN_SUBS = [['now', 'Now'], ['party', 'Party'], ['drops', 'Drops'], ['got', 'Loot']], KEY_SUB = 'grind.runTab';
  const FIRST_SUB = store.get(KEY_SUB) || { drops: 'drops', loot: 'got' }[store.get('grind.popSection')];
  const subOn = k => popOpenNow && strip.dataset.sec === 'run' && strip.dataset.sub === k;
  function setSub(k) {
    strip.dataset.sub = k;
    for (const [s] of RUN_SUBS) SP.subB[s].setAttribute('aria-pressed', String(s === k));
  }
  SP.subB = {};
  // ⇆ Layout: a click flips to the other layout (Rimmah, 2026-12-01, now that there are two). Hovering it still shows the three layouts as pictures with their
  // names, the one showing lit. It opens a moment after the mouse arrives, so
  // passing over ⇆ on the way to ⚙ doesn't flash it, and shuts a moment after the mouse leaves, so the way over to the
  // pictures keeps it. While clicks pass through to the game it stays out of sight until the mouse on ⇆ holds them (the
  // CSS, g-pass and g-hold)
  const layName = l => l === 'bar' ? 'Line' : l.charAt(0).toUpperCase() + l.slice(1);
  SP.lay = el('button', { type: 'button', class: 'g-lay k-sq', title: 'Layout', 'aria-label': 'Layout', 'aria-haspopup': 'true', 'aria-expanded': 'false', onclick: () => { layRow(false); setLayout(ORDER[(ORDER.indexOf(layout) + 1) % ORDER.length]); } }, lineIcon('swap'));
  SP.layRow = el('span', { class: 'g-laypick', hidden: '' }, ORDER.map(l => el('button', { type: 'button', class: 'g-laypic', 'data-l': l, 'aria-pressed': 'false', title: layName(l),
    onclick: () => { layRow(false); setLayout(l); } }, window.GrindSettings.picture(l), el('span', {}, layName(l)))));
  let layT = null;
  function layRow(on, wait) {
    clearTimeout(layT);
    if (wait) { layT = setTimeout(() => layRow(on), wait); return; }
    SP.layRow.hidden = !on;
    SP.lay.setAttribute('aria-expanded', String(on));
    if (on) litRow();
  }
  const litRow = () => { for (const b of SP.layRow.children) b.setAttribute('aria-pressed', String(b.dataset.l === layout)); };
  const layWrap = el('span', { class: 'g-layw', onpointerenter: () => layRow(true, 120), onpointerleave: () => layRow(false, 300),
    onkeydown: e => { if (e.key === 'Escape' && !SP.layRow.hidden) { layRow(false); SP.lay.focus(); } },
    onfocusout: e => { if (!layWrap.contains(e.relatedTarget)) layRow(false, 300); } }, SP.lay, SP.layRow);
  // the last run, between runs (round 7): how it went in Lemons, Mesos an hour, what it came to if you sold everything, and a way to the
  // page's Run summary. The Lemon pictures are filled in when they show (the client's Lemon icon)
  SP.rate = el('div', { class: 'g-rate', role: 'img', hidden: '' }, el('div', { class: 'g-rl' }, 'Last session'),
    SP.rateLem = el('div', { class: 'g-rlem' }, Array.from({ length: 5 }, () => el('img', { alt: '' }))), SP.rateT = el('div', { class: 'g-rtitle' }));
  SP.sumLink = el('button', { type: 'button', class: 'g-sumlink', hidden: '', onclick: () => seeSummary() }, 'See the summary');
  // the EXP line's picture: a dashed usual, the line, the dot, and its words in the hover (renderExp fills them)
  // a bare line's picture (the party line and the Party page): one path, handed to put
  function lineSvg(box, put, more) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', box); svg.setAttribute('aria-hidden', 'true'); svg.append(p); put(p);
    return svg;
  }
  function sparkSvg() {
    const NS = 'http://www.w3.org/2000/svg', mk = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
    const svg = mk('svg', { viewBox: '0 0 100 44', role: 'img' });
    svg.append(SP.sparkT = mk('title', {}), SP.sparkU = mk('line', { class: 'g-usual', x1: 0, x2: 100 }), SP.sparkP = mk('path', {}), SP.sparkC = mk('circle', { r: 3 }));
    return svg;
  }
  // one of Run's folded lines: its words and a number, its rows under it once it's pressed. Open or closed holds while the panel is up
  const runOpen = { power: false, money: false };
  const runFold = (k, words, draw) => SP[k] = el('div', { class: 'g-ssec g-srun g-sfold g-s' + k, hidden: '' },
    SP[k + 'B'] = el('button', { type: 'button', class: 'g-mfold', 'aria-expanded': 'false', onclick: () => { runOpen[k] = !runOpen[k]; draw(); overlay.fit(); } },
      el('span', { class: 'g-kl' }, SP[k + 'W'] = el('span', {}, words), lineIcon('down')), SP[k + 'T'] = el('b', { class: 'g-kn' })),
    SP[k + 'L'] = el('div', { hidden: '' }));
  const showFold = (k, on) => { const was = SP[k].hidden; show(SP[k], on); show(SP[k + 'L'], runOpen[k]); attr(SP[k + 'B'], 'aria-expanded', String(runOpen[k])); return was === on; };
  // name, the quiet line under it, the number
  const foldRow = ([w, sub, v, c]) => el('div', { class: 'g-srow' }, el('span', { class: 'g-kl' }, w, sub ? el('small', {}, sub) : null), el('b', { class: 'g-kn' + (c ? ' ' + c : '') }, v));
  // Home and Prices: a find box, then what the tab shows with no words (base; Home's is filled by renderSecHome) and the search's results (F) in the one place, so the panel is never shorter
  // than Home while you type, and a redraw of Home leaves the words and the keyboard alone
  // finders: by tab, its box (q), base and F, the item open by its name, whether Show more was pressed, and what Enter opens (first)
  const finders = {}, typed = () => { const B = finders[strip.dataset.sec]; return !!B && (!!B.q.value.trim() || (B.k === 'prices' && FV.view === 'favs')); };
  function findPart(k, words, base) {
    const B = finders[k] = { k, base, open: null, more: false, first: null };
    return el('div', { class: 'g-ssec g-sfind g-s' + k, onkeydown: e => { if (e.key === 'Escape' && B.q.value && B.q.getClientRects().length) { e.preventDefault(); findClear(B); B.q.focus(); } } },
      B.q = el('input', { class: 'bx-find', type: 'search', placeholder: words, 'aria-label': words, autocomplete: 'off', spellcheck: 'false',
        onfocus: () => loadItems(), oninput: () => { loadItems(); findNew(B); },
        onkeydown: e => { if (e.key === 'Enter' && !e.isComposing && !B.open && B.first) openIn(B, B.first); } }),
      el('div', { class: 'g-hin' }, base, B.F = el('div', { class: 'g-homef', hidden: '' })));
  }
  // EXP an hour's visual: a cut lemon whose 10 segments light from the top, clockwise, for how much of your best run on this map it is (as the
  // native Overlay's, 2.0). The first run on a map has no best: lit for how it goes against the usual, half with none. The percent against the
  // usual and the usual sit under it, beside each other (gold segments would hide them inside)
  const SEGS = 10;
  function dialPart() {
    const svg = lineSvg('0 0 80 80', P => P.remove()), at = (r, a) => (40 + r * Math.cos(a)).toFixed(2) + ',' + (40 + r * Math.sin(a)).toFixed(2);
    svg.insertAdjacentHTML('beforeend', '<circle class="rind" cx="40" cy="40" r="36"/>' + Array.from({ length: SEGS }, (_, i) => {
      const a = (i * 36 - 87) * Math.PI / 180, b = (i * 36 - 57) * Math.PI / 180;
      return '<path d="M' + at(29, a) + ' A29,29 0 0 1 ' + at(29, b) + ' L' + at(7, b) + ' L' + at(7, a) + ' Z"/>';
    }).join(''));
    SP.marks = [...svg.querySelectorAll('path')];
    return SP.dial = el('div', { class: 'g-dial' }, svg, el('div', { class: 'g-dialu' }, SP.dialN = el('b', {}), SP.dialU = el('small', {})));
  }
  let dialAt = null, expSays = '';
  // how many segments are lit: a tenth each, rounded
  const segsLit = share => Math.max(0, Math.min(SEGS, Math.round(share * SEGS)));
  function drawDial(v, usual, best) {
    const u = usual > 0 && v != null ? v / usual - 1 : null, pct = u == null ? 0 : Math.round(u * 100);
    const share = v == null ? 0 : best > 0 ? v / best : u == null ? 0.5 : Math.max(0, Math.min(1, 0.5 + u * 1.15));
    put(SP.dialN, u == null ? '' : (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct) + '%'); put(SP.dialU, usual != null ? 'usual ' + fmtK(usual) : '');
    const lit = segsLit(share);
    if (lit === dialAt) return;
    dialAt = lit;
    SP.marks.forEach((m, i) => m.classList.toggle('on', i < lit));
  }
  // the party's line (drawParty): the words and the number, why while it's slacking, then the graph: the curve and the space to solo slide in a
  // box cut off at the dot, solo's dashed line stands still, the dot's rail is as high as the graph, so its percent is the curve's
  function partyBlock() {
    const svg = lineSvg('0 3 1210 100', P => { SP.ptyL = P; });
    svg.insertAdjacentHTML('afterbegin', '<defs><linearGradient id="g-ptyf" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="3" y2="103"><stop class="a" offset="0"/><stop class="b" offset=".62"/><stop class="c" offset=".62"/><stop class="d" offset="1"/></linearGradient></defs><path class="f" fill="url(#g-ptyf)"/>');
    svg.setAttribute('preserveAspectRatio', 'none'); SP.ptyS = svg; SP.ptyA = svg.querySelector('.f');
    return SP.pty = el('div', { class: 'g-pty wait' },
      el('div', { class: 'g-ptyh' }, SP.ptyW = el('b', {}, 'Party or solo'), SP.ptyN = el('b', { class: 'g-ptyn' }, '·')),
      el('div', { class: 'g-ptyy' }, SP.ptyWhy = el('span', {}, 'After 20 party kills'), SP.ptyTip = el('small', {})),
      SP.ptyG = el('div', { class: 'g-ptyg', 'data-drawn': '0', 'aria-hidden': 'true' }, el('div', { class: 'g-ptyc' }, SP.ptyM = el('div', { class: 'g-ptym' }, svg)),
        el('i', { class: 'g-ptys' }), SP.ptySolo = el('span', {}, 'Solo'), SP.ptyD = el('div', { class: 'g-ptyd' }, el('i', {}))));
  }
  const strip = el('div', { class: 'g-strip', id: 'g-strip', 'data-layout': layout, 'data-pots': '1', 'data-tabs': FOLDS ? '0' : '1', 'data-wide': '0', hidden: '' },
    // .g-right: Bar's one right cell (the light, the four icons); Tile lays its children out on its own
    el('div', { class: 'g-top' }, el('div', { class: 'g-right' },
      // the light: is it ready, in a colour and two or three words (green reading, amber it wants something, red paused,
      // grey not running), with the bag's three tabs ticking off beside it during a flip
      // the map and how long sit under it in Tile; in Bar they're one quiet line under the light and the buttons
      SP.who = el('span', { class: 'g-who' },
        SP.lamp = el('span', { class: 'g-lamp idle', role: 'status' }, SP.wheel = el('canvas', { class: 'g-dot', 'aria-hidden': 'true' }),
          el('span', { class: 'g-lw' }, SP.lampN = el('span', { class: 'g-lf', 'aria-hidden': 'true', hidden: '' }), SP.lampT = el('span', { class: 'g-lt' }))),
        // flipping the bag: a little light for each tab on a row of its own (grey to go, amber scroll on, lime seen), where the
        // map and how long sit otherwise (Rimmah, 2026-11-16: the ticks beside the words were bunched up and cut off)
        SP.el = el('span', { class: 'g-el' }, SP.elMap = el('span', { class: 'g-elm' }), SP.elDot = el('span', { class: 'g-eld' }), SP.elTime = el('span', { class: 'g-elt' }), SP.lampF = el('span', { class: 'g-flip', role: 'status', hidden: '' }))),
      el('span', { class: 'g-btns' },
        SP.moreBtn = el('button', { type: 'button', class: 'g-more k-sq', title: 'Show more', 'aria-label': 'Show more', 'aria-expanded': 'false', onclick: () => toggleOpen() }, lineIcon('down')),
        layWrap,
        SP.gear = el('button', { type: 'button', class: 'g-gear k-sq', title: 'Settings', 'aria-label': 'Settings', 'aria-pressed': 'false', onclick: () => toggleSettings() }, lineIcon('gear')),
        // one panel step 4: an app that opens to the panel has a shrink to a button (setMini) where ✕ was (Full window is in
        // Settings). The site's pop-out can't be that small
        app && app.panel ? el('button', { type: 'button', class: 'g-shrink k-sq', title: 'Shrink to a button', 'aria-label': 'Shrink to a button', onclick: () => setMini(true) }, lineIcon('min')) : null,
        // and a power button: the app quits from here, not only from the tray (Rimmah, 2026-12-13: the full window is going)
        app && app.panel && typeof app.quit === 'function' ? el('button', { type: 'button', class: 'g-power k-sq', title: 'Quit the app', 'aria-label': 'Quit the app', onclick: () => Promise.resolve().then(() => app.quit()).catch(() => {}) }, lineIcon('power')) : null,
        // the app's overlay has no frame: ✕ closes just it and brings the main window up, the session goes on (Show the
        // overlay brings it back). The site's pop-out has the browser's own ✕
        app && !app.panel ? el('button', { type: 'button', class: 'g-close g-x k-sq', title: 'Back to the main window', 'aria-label': 'Back to the main window', onclick: () => backToMain() }, lineIcon('close')) : null))),
    SP.body = el('div', { class: 'g-body' }, SP.rate,
      SP.expBox = el('div', { class: 'g-k-exp' },
        SP.kh = el('div', { class: 'g-kh' }, SP.expL = el('span', { class: 'g-kl' }, 'EXP/hr')),
        // the EXP line (Look C, 2026-12-05): EXP an hour over the run beside the big number, your usual dashed, a dot on now. Tile only
        SP.spark = el('span', { class: 'g-spark', hidden: '' }, sparkSvg()),
        SP.kv = el('div', { class: 'g-kv' }, SP.exp = el('span', { class: 'g-kn' }, '·'),
          // the line under it: ▲ 4% (words, never a pill), "over usual" in Tile only, then "· usual 121K" everywhere else
          SP.chip = el('span', { class: 'g-chip' }, SP.expD = el('span', { class: 'g-d' }), SP.expOv = el('span', { class: 'g-over' })),
          SP.expUs = el('span', { class: 'g-us', hidden: '' }, SP.expUn = el('span', {})),
          // "62% from party" (partyLine), only in a party
          SP.expParty = el('span', { class: 'g-party', hidden: '' }),
          // Party power's "▲+50K" when it isn't steady. Line only
          SP.pline = el('span', { class: 'g-pline', hidden: '' }, SP.plineP = el('span', {}))), dialPart()),
      // closed (2026-11-26): EXP an hour with its line, Level in, Mesos an hour, the bottles. The ▾ button opens the rest:
      // Profit and Mesos per 1% over its three parts, then Kills a minute (the 5m 10m run switch and Start fresh left)
      // (Tile's open Run has the last three in one row of columns, .g-three; everywhere else neither is a box)
      el('div', { class: 'g-four' }, kTile('lv', 'to level'), el('div', { class: 'g-three' }, kTile('profit', 'Mesos/hr'), kTile('ptot', 'Profit'), kTile('kills', 'Kills/min'))),
      SP.partsBox = el('div', { class: 'g-parts' }, ...[['pMesos', 'Mesos'], ['pLoot', 'Loot'], ['pPots', 'Potions']].map(([k, w]) => el('div', { class: 'g-part' }, el('span', { class: 'g-pl' }, w), SP[k] = el('b', { class: 'g-pn' }, '·')))),
      hid(kTile('mhr', 'Mesos/hr')), hid(kTile('sold', 'If you sold everything')),
      // one panel step 2 (spec 2026-12-12-one-panel): ▾ opens the section row and the one section picked, Tile only. Run has its sub
      // tabs over it (spec 2026-12-17-run-tab): Now is .g-srun, the other two are renderSecDrops and renderSecLoot. .g-grid is the Bar's open row
      SP.secRow = el('div', { class: 'g-secrow', role: 'group', 'aria-label': 'Sections' }, ...SECS.map(([k, w]) => SP.secB[k] = el('button', { type: 'button', class: 'g-secb', 'aria-pressed': 'false', onclick: () => pickSec(k) }, w))),
      el('div', { class: 'g-subs', role: 'group', 'aria-label': 'Run' }, ...RUN_SUBS.map(([k, w]) => SP.subB[k] = el('button', { type: 'button', class: 'g-sub', 'aria-pressed': 'false', onclick: () => { setSub(k); store.set(KEY_SUB, k); gotAll = false; goGot(null, null); if (k === 'drops') loadTotals(); drawShareAsk(); SP.sec.scrollTop = 0; overlay.fit(); drawParty(Date.now()); } }, w))),
      partyBlock(),
      SP.sec = el('div', { class: 'g-sec' }, askEls[0],
        // Now: where the session went, what the profit is made of, then the folded lines: the party, and money in and out at the foot
        SP.spots = el('div', { class: 'g-ssec g-srun g-sspots', hidden: '' }, el('h3', { class: 'g-sh' }, SP.spotsW = el('span', {}), SP.spotsT = el('small', {}), (SP.newRun = newRunCtl()).box), SP.spotsL = el('div', {})),
        el('div', { class: 'g-ssec g-srun g-smade' }, el('h3', { class: 'g-sh' }, el('span', {}, 'What your profit is made of')),
          el('div', { class: 'g-cells four' }, ...[['nMesos', 'Mesos'], ['nLoot', 'Loot'], ['nPots', 'Potions'], ['nPer', 'Per 1%']].map(([k, w]) => el('div', { class: 'g-cell' }, el('div', {}, SP[k] = el('b', {}, '·'), el('small', {}, w)))))),
        SP.grid = el('div', { class: 'g-grid' }, hid(kTile('gain', 'EXP gained')), hid(kTile('ksf', 'Kills so far')), hid(perTile()),
          kTile('phr', 'Mesos per 1%'), SP.town = el('div', { class: 'g-town', hidden: '' })),
        runFold('power', 'Party', () => renderPartyFold(partyFoldOf)), runFold('money', 'Money in and out', () => { moneyAll = false; renderMoney(moneyOf); }),
        SP.sParty = el('div', { class: 'g-ssec g-sparty' }, SP.sPartyM = el('div', {})),
        SP.sDrops = el('div', { class: 'g-ssec g-sdrops' }), SP.sLoot = el('div', { class: 'g-ssec g-sloot' }), SP.sPq = el('div', { class: 'g-ssec g-spq' }), SP.sHome = findPart('home', 'Find any item', SP.homeB = el('div', { class: 'g-homeb' })),
        SP.sPrices = findPart('prices', 'Price check any item', el('p', { class: 'g-snote' }, 'Type an item to see its price and who is selling it.')), SP.sCrates = el('div', { class: 'g-ssec g-scrates' }), SP.sRecipes = el('div', { class: 'g-ssec g-srecipes' }), SP.sPath = el('div', { class: 'g-ssec g-spath' })),
      SP.tilesBox = el('div', { class: 'g-tiles' }, SP.pots[0].box, SP.quip = el('div', { class: 'g-quip', hidden: '' }, SP.quipB = el('b', {}), SP.quipS = el('span', {}))),
      SP.sumLink),
    // what hangs off the Tile's right side, level with EXP an hour: the Needs you tab (drawAsk; on the Bar it's a line under EXP an hour).
    // The window is its width wider (the overlay's side()). Party power's tab hung under it until 2026-12-18; its numbers are in Run's Party now
    SP.side = el('div', { class: 'g-side' }, SP.l3 = el('div', { class: 'g-l3 g-alert', role: 'status', hidden: '' })),
    // a newer version is live (update-line.js): the words only, no button (the overlay is small and clicks can pass through it)
    SP.upd = el('p', { class: 'g-upd', role: 'status', hidden: '' }),
    // the Orange Mushroom in the room above the panel's top left (clipped at the glass's top edge) with its bubble: they come out with the one line worth saying (shroomLine) and never size the window
    el('span', { class: 'g-omc', 'aria-hidden': 'true' }, el('span', { class: 'g-hop' }, SP.shroom = el('i', { class: 'g-om' }))),
    SP.bubble = el('div', { class: 'g-bub', role: 'status' }),
    // the button the app's panel shrinks to (one panel step 4): the mushroom and the light's colour on a glass square, a click brings the panel back
    app ? el('button', { type: 'button', class: 'g-minib', title: 'Open the panel', 'aria-label': 'Open the panel', onclick: () => setMini(false) },
      el('i', { class: 'g-om', 'aria-hidden': 'true' }), el('i', { class: 'g-dot', 'aria-hidden': 'true' })) : null);
  if (!ROOMY) strip.classList.add('g-noroom');
  setSub(SP.subB[FIRST_SUB] ? FIRST_SUB : 'now');
  // Mesos an hour (2026-11-27, Rimmah: more useful than per 1%, which moved behind ▾): the session card's Profit an hour
  // (GrindSession.profitOf; the card waits for 10 minutes), green when it pays and red when it costs, a dot until the counted
  // window is 3 minutes and with a ~ until it is 10. Its small line says whether loot is in it. Opened: Profit and Mesos per 1% (the same total over
  // the EXP % gained, a dot until 1% is gained) over the three parts
  const sgnK = n => (n >= 0 ? '+' : '−') + fmtK(Math.abs(n));
  const hrOf = P => P.perHr != null ? P.perHr : P.soon;
  const hrText = P => P.perHr == null && P.soon != null ? '~' + (P.soon < 0 ? '−' : '') + fmtK(Math.abs(P.soon)) : P.perHr != null ? sgnK(P.perHr) : '·';
  function renderMeso(P, top) {
    const v = !top && P ? hrOf(P) : null, pv = top ? (top.perHr != null ? top.perHr.toFixed(1) : '·') : P ? hrText(P) : '·';
    put(SP.profitL, top ? 'PQs/hr' : 'Mesos/hr');
    put(SP.profit, pv);
    attr(SP.profit, 'class', 'g-kn' + (v == null ? '' : v >= 0 ? ' pos' : ' neg'));
    // the small line only once loot is in it (Rimmah, 2026-11-17: no hints in the tiles, the light says what it wants)
    // (a rough Profit from pickup lines says about and how old its check is from the first pickup)
    put(SP.profitSub, !top && P && (P.lootCounted || P.sure) ? GS().profitWords(P, Date.now()) : '');
    put(SP.ptot, !P || P.total == null ? '·' : Math.abs(P.total) < 1e6 ? signed(P.total) : sgnK(P.total));   // a million and up in K and M, to fit its column
    attr(SP.ptot, 'class', 'g-kn' + (!P || P.total == null ? '' : P.total >= 0 ? ' pos' : ' neg'));
    for (const e of [SP.phr, SP.nPer]) put(e, !P || P.perPct == null ? '·' : sgnK(P.perPct));
    attr(SP.nPer, 'class', !P || P.perPct == null ? '' : P.perPct >= 0 ? 'pos' : 'neg');
    // the three parts it is made of, each a word over its number (loot is a dot until a bag is counted)
    const part = (k, v) => { for (const e of [SP['p' + k], SP['n' + k]]) put(e, !P || v == null ? '·' : sgnK(v)); };
    part('Mesos', P && P.mesos); part('Loot', P && P.loot); part('Pots', !P || P.potions == null ? null : -P.potions);
    attr(SP.nPots, 'class', P && P.potions > 0 ? 'neg' : '');
  }
  // where the session went (GrindSession.spotsOf): each spot, then Map not read, On the way and Not fighting, so the times add up to the
  // clock as shown (whole minutes). rows for the panel's Now and the page
  function spotRows(S, mins = S.mins) {
    const parts = [...S.spots, S.unread, S.way], raw = parts.map(p => p.mins), whole = raw.concat(Math.max(0, mins - raw.reduce((a, x) => a + x, 0)));
    // each rounded down, then the minutes left over go to the ones that lost the most
    const shown = whole.map(Math.floor), left = Math.max(0, Math.round(mins) - shown.reduce((a, x) => a + x, 0));
    whole.map((x, i) => [x - shown[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => { shown[i]++; });
    const n = S.spots.length, idle = shown[n + 2], rest = (w, p, m) => m || p.exp > 0 ? [[w, m ? fmtDur(m) : 'under a minute', fmtK(p.exp) + ' EXP']] : [];
    return S.spots.map((p, i) => [panelMap(p.id), fmtDur(shown[i]) + ', ' + fmtK(p.exp) + ' EXP', p.expHr != null ? fmtK(p.expHr) + '/hr' : '·'])
      .concat(rest('Map not read', S.unread, shown[n]), rest('On the way', S.way, shown[n + 1]), idle ? [['Not fighting', '', fmtDur(idle)]] : []);
  }
  let spotsKey = null;
  function renderSpots(s, S, mins) {
    if (going()) freshRun = '';
    const live = going() && s === session, wait = !live && !stripView() && !!freshRun;   // wait: New run was pressed, no kill since
    const on = wait || (!!s && (!!stripView() || s.firstKillT != null)), rows = wait ? [['Starts at your next kill', '', '']] : on ? spotRows(S, mins) : [], grew = rows.length !== SP.spotsL.childElementCount || SP.spots.hidden === on;
    show(SP.spots, on);
    put(SP.spotsW, live || wait ? 'This run · ' + fmtDur(wait ? 0 : mins) : S && S.spots.length > 1 ? 'Maps this run' : 'Map');
    put(SP.spotsT, live ? '' : wait ? freshRun : fmtDur(mins)); SP.newRun.draw(live);
    const key = JSON.stringify(rows);
    if (key !== spotsKey) { spotsKey = key; SP.spotsL.replaceChildren(...rows.map(foldRow)); }
    if (grew) overlay.fit();
  }
  // what the bag and the shop window showed moving (GrindSession.movesOf), never part of Profit
  const MOVE_WORDS = { sold: 'Sold at the shop', pots: 'Potions bought', buys: 'Other shop buys', other: 'Trade, market or other' };
  let moneyAll = false, moneyKey = null, moneyOf = null;
  function renderMoney(s) {
    moneyOf = s;
    const M = s ? GS().movesOf(s) : { list: [], total: 0 }, now = Date.now();
    showFold('money', M.list.length > 0);
    put(SP.moneyT, sgnK(M.total)); attr(SP.moneyT, 'class', 'g-kn ' + (M.total >= 0 ? 'pos' : 'neg'));
    const ago = t => { const m = Math.floor((now - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : 'at ' + timeOfDay(t); };
    const rows = !runOpen.money ? [] : M.list.slice(0, moneyAll ? Infinity : 5).map(x => [MOVE_WORDS[x.k], (x.n ? fmt(x.n) + ' of them, ' : '') + ago(x.t), sgnK(x.d), x.d >= 0 ? 'pos' : 'neg']);
    const key = JSON.stringify([rows, M.list.length]);
    if (key === moneyKey) return;   // drawn again only when it changed, so Show more keeps a press
    moneyKey = key;
    SP.moneyL.replaceChildren(...rows.map(foldRow),
      ...(runOpen.money && M.list.length > rows.length ? [el('button', { type: 'button', class: 'g-smore', onclick: () => { moneyAll = true; renderMoney(moneyOf); overlay.fit(); } }, 'Show more')] : []));
  }
  const potCount = () => +strip.dataset.pots || 1;
  // ▾ opens the rest of the numbers (Profit's parts, EXP gained, Kills so far, Per 1%, In town), ▴ tucks them away; kept per layout on the device.
  // The window grows and shrinks with it (fit()); the text keeps its size, set by the window's width
  // the panel opens unfolded every time (home first, 2026-12-15): the state lives in memory only, never saved.
  // window.BT_POPOPEN === false starts it closed, for the tests
  const FIRST_OPEN = window.BT_POPOPEN !== false;
  // (the slim line starts as the line: whoever picked it wants it slim, and its arrow is one press from Home)
  const firstOpen = () => FIRST_OPEN && layout !== 'bar';
  let popOpenNow = firstOpen();
  // the layout showing: the slim line opened is the expanded panel, Tile's own (layout is the one picked and kept)
  const look = () => layout === 'bar' && popOpenNow ? 'tile' : layout;
  function syncOpen() {
    const on = popOpenNow;
    strip.dataset.open = on ? '1' : '0'; strip.dataset.layout = look();
    SP.moreBtn.setAttribute('aria-expanded', String(on));
    const t = on ? 'Show less' : 'Show more';
    SP.moreBtn.title = t; SP.moreBtn.setAttribute('aria-label', t);
    SP.moreBtn.replaceChildren(lineIcon(on ? 'up' : 'down'));
  }
  function toggleOpen() {
    popOpenNow = !popOpenNow; seeParty(true);
    syncOpen();
    if (HV.shown) drawHover();   // a card on the panel or a line over it
    overlay.fit();
    if (popOpenNow && secPick === 'home') homeAsk();
    if (layout === 'bar' || strip.dataset.sec === 'pq' || endView()) render();   // the top changes with it (pqTop, endShown, the line's Level in)
  }
  syncOpen();
  // the button (one panel step 4, the app only): the panel shrinks to it and comes back the way it was, its top right corner
  // staying put both ways. Kept in memory only, like ▾
  const MINI = 44;
  function setMini(on) {
    strip.classList.toggle('g-mini', on);
    overlay.fit(true);
  }
  // they slide (Rimmah, 2026-12-16): --g-fold is how much of the column the glass has closed over. Opening, the window grows first; folding, it
  // shrinks once they are gone. FOLD_MS is the transition's length in the CSS
  const FOLD_MS = 180;
  let tabsT = null, foldT = null;
  const foldTo = (px, jump) => {
    strip.classList.toggle('g-foldjump', !!jump); strip.style.setProperty('--g-fold', px + 'px');
    if (jump) { getComputedStyle(strip, '::after').left; strip.classList.remove('g-foldjump'); }
  };
  function tabsOut(on, foldIn) {
    clearTimeout(tabsT); clearTimeout(foldT);
    if (foldIn) tabsT = setTimeout(() => { if (!overlay.used()) tabsOut(false); }, foldIn);
    const win = overlay.win(), wide = () => win && !win.matchMedia('(prefers-reduced-motion: reduce)').matches ? SP.secRow.getBoundingClientRect().width : 0;
    if ((strip.dataset.tabs === '1') === on) { if (on) foldTo(0); return; }   // (back while they were folding)
    if (on) {
      strip.dataset.tabs = '1';
      const w = wide();
      if (w) foldTo(w, true);
      overlay.fit(); foldTo(0);
      return;
    }
    const gone = () => { strip.dataset.tabs = '0'; foldTo(0, true); overlay.fit(); }, w = wide();
    if (!w) return gone();
    foldTo(w); foldT = setTimeout(gone, FOLD_MS);
  }
  // the window closed: the next one starts over, on Home and unfolded
  function panelReset() {
    if (FOLDS) tabsOut(false);
    popOpenNow = firstOpen(); syncOpen(); runOpen.power = runOpen.money = moneyAll = false;
    secPick = FIRST_SEC; movedRun = clickT = null; pqMoved = pqAuto = false; for (const k in finders) findClear(finders[k]); syncSec(); SP.sec.scrollTop = 0;   // (and it may move again for the run going on)
  }
  // the panel moves to the right tab by itself (nextTab has the rules): asked after every reading and every second. movedRun is the run it
  // moved for, or that you picked a tab in once it was going; pqMoved the same for the party quest you're in
  const inUse = () => (overlay.used() && !strip.classList.contains('g-pass')) || (clickT != null && Date.now() - clickT < CLICK_WAIT);
  let kills = [], killT = null, killRun = null, clickT = null, movedRun = null, pqMoved = false, pqAuto = false;
  strip.addEventListener('click', () => { clickT = Date.now(); }, true);
  function autoTab() {
    const now = Date.now(), id = session ? session.id : null, pq = !!pqHere();
    if (killRun !== id) { killRun = id; kills = []; killT = null; }
    if (session && session.lastKillT && session.lastKillT !== killT) { killT = session.lastKillT; kills = kills.concat(killT).slice(-GRIND_KILLS); }
    if (!pq) pqMoved = false;
    if (!overlay.win()) return;
    // while clicks pass through, the mouse over the panel is the game's: only a click in the panel counts
    const to = nextTab({ tab: strip.dataset.sec, now, kills, pq, using: overlay.used() && !strip.classList.contains('g-pass'), clickT, words: typed(), moved: id != null && movedRun === id, pqMoved, pqAuto });
    if (to === strip.dataset.sec) return;
    if (to === 'pq') pqMoved = pqAuto = true;
    if (to === 'run') { movedRun = id; if (!ROOMY) setSub('now'); }   // the site's window has Now's height, and can't grow for the others without a press
    goSec(to);
  }
  // the section showing: the one picked, or Run while its word is hidden (Party out of a party: the pick is kept for the next one), or Home for PQ's
  function syncSec() {
    if (secPick === 'pq' && SP.secB.pq.hidden) secPick = 'home';   // for good: the next party quest moves the panel by nextTab's rules
    const k = SP.secB[secPick].hidden ? 'run' : secPick;
    if (strip.dataset.sec !== k) strip.dataset.sec = k;
    if (k === 'pq') renderSecPq();
    for (const [s] of SECS) SP.secB[s].setAttribute('aria-pressed', String(s === k));
    if (k === 'crates' && deps.crates) deps.crates();   // box.js loads the first time Crates shows (index.html's loadBoxes, once)
    if (k === 'recipes' && deps.recipes) deps.recipes(SP.sRecipes);   // recipes.js the same way (loadRecipes)
    if (k === 'path' && deps.path) deps.path(SP.sPath);   // builds.js the same way (loadBuilds)
  }
  // a tab picked by hand: the panel won't move again for the run or the party quest going on. In a party quest PQ takes Run's place
  function pickSec(k) {
    if (session && grindOn(kills, Date.now())) movedRun = session.id;
    if (pqHere()) pqMoved = true;
    pqAuto = k === 'run' && !!pqHere();
    goSec(pqAuto ? 'pq' : k);
    if (k === 'prices') seePrices();
  }
  function goSec(k) {
    if (k !== 'pq') pqAuto = false;
    secPick = k;
    const was = strip.dataset.sec;
    syncSec(); SP.sec.scrollTop = 0;
    if ((was === 'pq') !== (strip.dataset.sec === 'pq') || endView()) render();   // the top changes with it (pqTop, endShown)
    overlay.fit();
    if (k === 'home') renderLife();   // Home shows the record as it is now, not as of the last 5 second refresh
  }
  SP.subB.party.hidden = SP.secB.pq.hidden = true;   // until a party shows (renderSecParty), and a party quest (renderSecPq)
  syncSec();
  // Crates, Recipes and Path draw themselves (box.js, recipes.js, builds.js), often after their data loads: the window follows
  const secSeen = new MutationObserver(() => { if (popOpenNow) overlay.fit(); });
  for (const b of [SP.sCrates, SP.sRecipes, SP.sPath]) secSeen.observe(b, { childList: true, subtree: true });
  // the slim line's width: its words at the Size's font, in steps of 16 px so a number a digit longer doesn't resize the window every second
  // (the site's pop-out can't resize without a press in it, and squeezes the font meanwhile)
  function lineW() {
    const s = strip.style, was = [s.fontSize, s.width];
    s.fontSize = FONT * scale / 100 + 'px'; s.width = 'max-content';
    const w = strip.getBoundingClientRect().width;
    [s.fontSize, s.width] = was;
    return Math.ceil(w / 16) * 16;
  }
  // whether the open panel is the wide one: Tile, any tab but PQ, and room for it with the tabs on the screen it's on
  function wideNow() {
    const D = strip.dataset, scr = strip.ownerDocument.defaultView.screen;
    return D.layout === 'tile' && D.open === '1' && D.sec !== 'pq' && (WIDE + TABS_W) * scale / 100 * 3 <= scr.width;
  }
  // the window the panel lives in, as wide as its layout and tile count (times the app's Size) and as tall as the panel
  // shows: a window dragged to another size goes back. The app's overlay and Settings are windows of their own, titled
  // as the app's windows are. The text is sized with the panel open (so ▾ and ▴ change only the height) and without the one
  // thing to do (and Column's light, on its own plank), and the height without the one thing to do, so neither moves when
  // it comes and goes
  const overlay = window.GrindOverlay.create({ strip, home: root, app, title: app ? 'Six Path Overlay pop-out' : 'Grind', setTitle: 'Six Path Overlay settings',
    width: () => strip.dataset.layout === 'bar' ? lineW() : Math.round((WIDTHS[strip.dataset.layout] || WIDTHS.tile)[potCount() === 2 ? 2 : 1] * scale / 100), room: ROOM,
    // (on the site the Needs you tab sits inside the panel: that window can't grow without a press in it)
    side: () => app ? SP.side.getBoundingClientRect().width : 0,
    font: () => FONT * scale / 100, scroller: () => SP.sec,
    // (and as Run without the tabs, so every tab has the one text size)
    wide: () => { const D = strip.dataset, was = [D.open, D.tabs, D.sec, D.sub]; D.open = '1'; D.tabs = '0'; D.sec = 'run'; D.sub = 'now'; D.wide = '0'; return () => { [D.open, D.tabs, D.sec, D.sub] = was; D.wide = wideNow() ? '1' : '0'; }; },
    grow: () => strip.dataset.wide === '1' ? (WIDE - WIDTHS.tile[1]) * scale / 100 : 0, thin: () => { strip.dataset.wide = ''; },
    left: () => SP.secRow.getClientRects().length ? SP.secRow.getBoundingClientRect().width : 0,
    // (on Tile the Needs you tab is outside the panel, and hiding it to measure would play its slide again)
    // (the line's ask sits in the line, which grows for it)
    hide: () => [SP.upd], alert: () => null,
    // the button: a 44 px square, wider by the bubble while the mushroom says something (its lines go out to the square's left)
    mini: () => strip.classList.contains('g-mini') ? [MINI + (strip.classList.contains('g-out') ? Math.ceil(SP.bubble.scrollWidth) + 6 : 0), MINI] : null,
    // the window closed (Settings with it, if it was open); the share and the session go on
    // how far the window sits left of its place because of the tabs and the wider panel, kept beside the spot the app keeps. None kept:
    // the app places its first window by the size it opens at, the wider panel in it
    shift: v => { if (v != null) store.set('grind.popShift', String(v)); const was = store.get('grind.popShift'); return was ? +was || 0 : strip.dataset.wide === '1' ? Math.round((WIDE - WIDTHS.tile[1]) * scale / 100) : 0; },
    onOpen: () => { if (FOLDS) tabsOut(true, TABS_START); if (popOpenNow && secPick === 'home') renderLife(); },
    onUse: on => { if (FOLDS) tabsOut(true, on ? 0 : TABS_LEFT); },
    onWidth: ratio => widthDragged(ratio),
    onClose: () => { panelReset(); SP.gear.setAttribute('aria-pressed', 'false'); showPop(); popGone.slice().forEach(cb => { try { cb(); } catch (e) { setTimeout(() => { throw e; }); } }); },
    // the app's Settings window closed by itself, as its × does
    onSettingsClose: () => SP.gear.setAttribute('aria-pressed', 'false'),
    // a button takes the click from the game only while clicks pass through. Asked only while the mouse is on a button: if
    // the page has them off, the app is asked again (at most every 2 seconds), since its tray may have turned them on.
    // passing(false) only looks (the panel going solid under the mouse asks on every move)
    passing: (ask = true) => { if (ask && !prefs.pass && Date.now() - prefsAt > 2000) readPrefs(); return prefs.pass; } });
  // the update line's words in the panel, kept up as the page's check finds a newer version or an app release ready. Its
  // width is left out of the measure (hide), so it wraps at the panel's width and only adds its height
  const putUpd = line => {
    // the panel with no big window in sight has its own Reload for a site update (2026-12-13); it starts reading again itself
    const reload = !!(app && app.panel && line && line.kind === 'site');
    const t = reload ? 'New version ready' : window.UpdateLine ? window.UpdateLine.overlayWords(line) : '';
    if (SP.upd.dataset.t === t) return;
    SP.upd.dataset.t = t;
    SP.upd.replaceChildren(t, ...(reload ? [el('button', { type: 'button', class: 'g-reload', onclick: () => location.reload() }, 'Reload')] : []));
    SP.upd.hidden = !t; overlay.fit();
  };
  window.addEventListener('bt-update', e => putUpd(e.detail));
  putUpd(window.UpdateLine ? window.UpdateLine.current() : null);
  // See-through on the panel (the app only): --g-see is the rest level, which the bark, glass, moss and cards fade to
  // while the overlay is left alone (under the mouse or keyboard focus it's solid, g-solid from the overlay), and at 60%
  // or less its words and numbers get a dark halo so they read over a bright map
  function applySee() {
    if (!app) return;
    strip.style.setProperty('--g-see', String(see / 100));
    strip.classList.toggle('g-faint', see <= 60);
  }
  applySee();
  function setSee(v) {
    see = Math.max(25, Math.min(100, Math.round(+v / 5) * 5 || 100));
    store.set(KEY_SEE, String(see)); applySee(); syncSettings();
  }
  // Size: the overlay window at its layout's width times the scale; the panel's text grows with it and the window's height
  // follows (fit())
  const clampScale = v => Math.max(60, Math.min(160, +v || 100));
  function setScale(v, right) {
    scale = Math.round(clampScale(v));
    store.set(KEY_SCALE, String(scale)); syncSettings();
    overlay.fit(right);
  }
  // the site's pop-out dragged to another width: the Size follows. scaleF keeps the fraction, so a long drag doesn't drift
  let scaleF = 0;
  const widthDragged = ratio => { scaleF = clampScale((Math.round(scaleF) === scale ? scaleF : scale) * ratio); setScale(scaleF); };
  // the app's frameless window has no edge to drag: a grip at the panel's bottom right changes the Size, the arrow keys by 5.
  // At the screen's right edge the window keeps that edge and grows to the left
  if (app) {
    let from = null;
    const atRight = () => { const w = overlay.win(), s = w.screen; return w.screenX + w.innerWidth >= (s.availLeft || 0) + s.availWidth - 8; };
    const end = () => { from = null; strip.classList.remove('g-moving'); };
    strip.append(el('button', { type: 'button', class: 'g-grip', title: 'Drag to resize', 'aria-label': 'Resize, arrow keys change the size',
      onpointerdown: e => { if (e.button !== 0) return; from = { x: e.screenX, s: scale, w: overlay.win().innerWidth * 100 / scale, right: atRight() }; strip.classList.add('g-moving'); try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* moves still come */ } },
      onpointermove: e => { if (!from) return; if (!(e.buttons & 1)) return end();
        const v = Math.round(clampScale(from.s + (e.screenX - from.x) * 100 / from.w)); if (v !== scale) setScale(v, from.right); },   // (from.w: the window's width at 100%, so the corner stays under the mouse in every view)
      onpointerup: end, onpointercancel: end, onlostpointercapture: end,
      onkeydown: e => { const d = { ArrowRight: 5, ArrowDown: 5, ArrowLeft: -5, ArrowUp: -5 }[e.key]; if (d) { e.preventDefault(); setScale(scale + d, atRight()); } } }));
  }
  // a call to the app's bridge as a promise: a method this app doesn't have, or one that throws, is a rejection
  const bridge = (name, ...a) => new Promise(res => res(app[name](...a)));
  // the app's two switches as it has them; a read that fails keeps what the page had
  function readPrefs() {
    if (!app || appOld) return;
    prefsAt = Date.now();
    bridge('getSettings').then(s => { if (!s) return; prefs.onTop = s.onTop !== false; prefs.pass = !!s.clickThrough; syncSettings(); }, () => {});
  }
  readPrefs();
  // a switch flips at once, and goes back if the app says no
  function setPref(k, method, on) {
    const was = prefs[k];
    prefs[k] = on; syncSettings();
    bridge(method, on).catch(() => { if (prefs[k] === on) { prefs[k] = was; syncSettings(); } });
  }
  const viewBar = el('div', { class: 'g-viewing', hidden: '' }, V.viewing = el('span', {}), el('button', { type: 'button', class: 'k-btn sm', onclick: () => { viewing = null; render(); } }, 'Back to live'),
    V.del = el('span', {}));
  // a saved session with bad numbers can go: Delete, then Yes (from the account, and from this device)
  const delButton = () => el('button', { type: 'button', id: 'g-del', class: 'k-btn sm', onclick: () => V.del.replaceChildren('Delete this session for good? ',
    el('button', { type: 'button', id: 'g-delyes', class: 'k-btn sm', onclick: () => deleteViewed() }, 'Yes, delete'), ' ', el('button', { type: 'button', class: 'k-btn sm', onclick: () => V.del.replaceChildren(delButton()) }, 'No')) }, 'Delete');
  V.del.append(delButton());
  function deleteViewed() {
    const id = viewing && viewing.id;
    if (!id) return;
    // its save can't bring it back: one waiting its turn goes, and one on its way right now is deleted again when it lands (send)
    waiting.delete(id);
    if (sending && sending.id === id) landsDeleted.add(id);
    if (!waiting.size) { failNote = null; clearTimeout(nextT); nextT = null; }
    const gone = () => { jset(KEY_LOCAL, jget(KEY_LOCAL, []).filter(r => r.id !== id)); viewing = null; if (ended && ended.id === id) { ended = null; store.set(KEY_LAST, ''); } V.del.replaceChildren(delButton()); render(); listSessions(); setStatus('Deleted that session.'); };
    (signedIn() ? dropSaved(id) : Promise.resolve()).then(gone, e => { landsDeleted.delete(id); setStatus("Couldn't delete it (" + e.message + ').'); });
  }
  // Count my loot: one switch (remembered on this device), the bag's three tabs as checks under it while it's on, and
  // the session's result card at the top of Session details in both modes (the loot list only when it's on)
  // lootIdx and lootImg: the item pictures' sheet (the card's lists show them whatever the switch says); lootReady: the reader
  // has them too, so a flip through the bag counts
  // on from the start where the pickup lines do the counting (it asks nothing of you then); switched off ('') stays off
  let lootOn = store.get(KEY_LOOT) == null ? LINES_LEAD : store.get(KEY_LOOT) === '1', lootIdx = null, lootImg = null, sheetLoad = null, lootLoad = null, lootReady = false;
  const lootBtn = el('button', { type: 'button', id: 'g-loot', class: 'g-switch', role: 'switch', 'aria-checked': String(lootOn), onclick: () => setLoot(!lootOn) },
    el('span', { class: 'g-knob', 'aria-hidden': 'true' }), el('span', {}, 'Count my loot'));
  const bagCheck = el('ul', { class: 'g-check g-bagcheck', id: 'g-bagcheck', hidden: '' }, ['Equip', 'Use', 'Etc'].map(t => el('li', { 'data-k': 'bag-' + t }, el('b', {}, t), el('span', {}, 'Open it in your bag'))));
  // What it earned (V.res), a Window: the session's total as the lead number with Profitable or Losing and the hourly number under it, the
  // plain rows it adds up from. The kept lines are small print under them. With Count my loot on, What you picked up (V.resLoot) sits
  // under Now grinding's two columns at the full width (2026-11-21), so it is its own block, shown and hidden with V.res
  V.resLoot = el('div', { class: 'g-res-loot', id: 'g-res-loot', hidden: '' });
  V.res = el('section', { class: 'g-res', id: 'g-res', hidden: '' },
    el('div', { class: 'k-bar' }, el('h2', {}, 'What it earned'), V.resBar = el('small', {})),
    el('div', { class: 'k-pad g-res-pad' },
      el('div', { class: 'g-res-grid' },
        el('div', { class: 'g-res-left' },
          el('div', { class: 'k-card g-res-lead' }, V.resTotal = el('span', { class: 'g-res-total', id: 'g-res-total' }, '·'),
            el('div', { class: 'g-res-side' }, V.resPill = el('span', { class: 'g-res-pill' }), V.resHr = el('span', { class: 'g-res-hr', id: 'g-res-hr' }, '·'))),
          V.resSub = el('p', { class: 'g-note g-res-sub', id: 'g-res-sub' }),
          V.resRows = el('div', { class: 'k-rows g-res-rows', id: 'g-res-rows' }),
          V.resNudge = el('div', { class: 'g-res-nudge', id: 'g-res-nudge' }, el('span', {}, "Your loot isn't counted, so this only shows mesos."),
            el('button', { type: 'button', class: 'k-btn sm', onclick: () => setLoot(true) }, 'Count my loot next time')))),
      el('div', { class: 'g-res-small' }, V.resLines = el('div', { class: 'g-res-lines', id: 'g-res-lines' }), V.resOther = el('p', { class: 'g-note' }),
        el('details', { class: 'g-howc' }, el('summary', {}, 'How this is counted'),
          el('p', { class: 'g-note' }, LINES_LEAD ? "Count my loot reads the game's pickup lines, each item at its Free Market price, or its shop price when there isn't one. Only lines close to a kill count, so a trade, a sale or what's in your bag never moves it."
            : 'Count my loot reads your bag when you flip through Equip, Use and Etc: the first full look and the latest one, at what an NPC pays (the market may pay more later). ' +
            'Without it, selling loot from an earlier session counts as earned. Items you use, wear, drop or hand over count as loot going down.')))));
  function setLoot(on) {
    lootOn = on; store.set(KEY_LOOT, on ? '1' : '');
    lootBtn.setAttribute('aria-checked', String(on)); bagCheck.hidden = !on || linesLead();
    if (session) session.mode = on ? 'loot' : 'track';
    if (on) loadLoot();
    render();
  }
  // the item pictures, once (about 900 KB), after the page is up: one that fails can be asked for again
  const picture = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  function loadSheet() {
    if (sheetLoad) return sheetLoad;
    const pic = picture('data/loot-icons.png');
    sheetLoad = Promise.all([fetch('data/loot-icons.json').then(r => r.json()), pic]).then(([L, im]) => { lootIdx = L; lootImg = im; render(); });
    sheetLoad.catch(() => { sheetLoad = null; });
    return sheetLoad;
  }
  // the reader learns them the first time the switch is on
  function loadLoot() {
    if (lootLoad) return lootLoad;
    // the hover price's letters for look-alike titles (screen.js readHoverTip): without them a look-alike stays unsure
    fetch('data/hover-title.json').then(r => r.json()).then(t => MS().loadHoverTitle(t)).catch(() => {});
    lootLoad = loadSheet().then(() => { MS().loadLoot(lootImg, lootIdx); lootReady = true; render(); },
      () => { lootLoad = null; setStatus("Couldn't load the item pictures for Count my loot. Turn it off and on to try again."); });
    return lootLoad;
  }
  // a loot picture as an image for the card's list (its cell cut from the sheet, kept)
  const cellPics = {};
  function cellPic(cell) {
    // ('nx12' is a cell on the NX items' own sheet)
    const nx = /^nx/.test(cell), S = nx ? nxIdx : lootIdx, im = nx ? nxImg : lootImg, k = nx ? +cell.slice(2) : cell;
    if (!S || !im || cellPics[cell]) return cellPics[cell] || null;
    const c = S.cells[k];
    if (!c) return null;   // an item it can't name has no picture
    const cv = document.createElement('canvas'); cv.width = c.w; cv.height = c.h;
    cv.getContext('2d').drawImage(im, (k % S.cols) * S.cell, Math.floor(k / S.cols) * S.cell, c.w, c.h, 0, 0, c.w, c.h);
    return (cellPics[cell] = cv.toDataURL());
  }
  const pots = el('table', { class: 'b-table', id: 'g-pots' },
    el('thead', {}, el('tr', {}, ['Key', 'Potion', 'Left', 'Used', 'Price', 'Cost'].map((h, i) => el('th', i > 1 ? { class: 'n' } : {}, h)))), el('tbody', {}));
  // the maps, one optgroup for each region (the names come off the options, so the list sorts by what it shows); the two short
  // names that two maps share keep their region on the closed pick
  const shortCount = {};
  for (const id of Object.keys(data.maps)) shortCount[shortMap(id)] = (shortCount[shortMap(id)] || 0) + 1;
  // an area whose maps name only their street (the Forgotten Hollow's are Shallow Passage, Deep Passage and Hidden Street, so
  // nobody found them, Rimmah's first run there, 2026-11-21) gets its own group, by the map id's first digits
  const AREAS = [['10006', 'Forgotten Hollow']];
  const regions = new Map();
  for (const id of Object.keys(data.maps)) {
    const n = mapName(id), area = AREAS.find(([pre]) => String(id).startsWith(pre));
    const reg = area ? area[1] : / : /.test(n) ? n.replace(/ : .*$/, '') : 'Other';
    if (!regions.has(reg)) regions.set(reg, []);
    regions.get(reg).push([shortCount[shortMap(id)] > 1 ? n : shortMap(id), id]);
  }
  // the blank first option is the pick before a map is known: it shows as nothing and can't be picked from the list
  const mapSel = el('select', { id: 'g-map', 'aria-label': 'Map', onchange: () => setMap(mapSel.value) },
    el('option', { value: '', hidden: '', disabled: '' }, ''),
    [...regions.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([reg, list]) =>
      el('optgroup', { label: reg }, list.sort((x, y) => x[0].localeCompare(y[0])).map(([text, id]) => el('option', { value: id }, text)))));
  mapSel.value = mapId ? String(mapId) : '';
  // the map's name is the picker: the select in words, with a dotted underline and a pixel arrow (the class pick is the same under the drops)
  const pickWords = (sel, words, cls) => {
    const t = el('span', { class: 'g-pickt' }), wrap = el('span', { class: 'g-pickw ' + (cls || '') }, t, sel);
    wrap.sync = () => { const w = words(sel); if (t.textContent !== w) t.textContent = w; };
    sel.addEventListener('change', wrap.sync);
    wrap.sync();
    return wrap;
  };
  const mapPick = pickWords(mapSel, sel => (sel.selectedOptions[0] || {}).text || '');
  // search the maps by typing (Rimmah, 2026-12-10: scrolling the long list was hard): a click on the pick (or Enter on it) opens a
  // field over it that suggests every map with its region; a whole name typed or a suggestion taken picks it, Enter takes the first
  // map whose name or region holds what's typed, Escape or leaving the field keeps the map. The select stays for the arrow keys
  const mapOpts = [...mapSel.querySelectorAll('optgroup > option')].map(o => [o.text, o.parentNode.label, o.value]);
  const mapList = el('datalist', { id: 'g-maplist' }, mapOpts.map(([text, reg]) => el('option', { value: text, label: reg })));
  const mapFind = el('input', { type: 'text', class: 'g-mapfind', list: 'g-maplist', placeholder: 'Type a map', 'aria-label': 'Search the maps', autocomplete: 'off', spellcheck: 'false', hidden: '' });
  const findClose = () => { mapFind.hidden = true; mapFind.value = ''; };
  const findPick = id => { findClose(); mapSel.focus(); if (String(id) !== mapSel.value) setMap(id); };
  const findOpen = () => { mapFind.hidden = false; mapFind.focus(); };
  mapFind.addEventListener('input', () => { const m = mapOpts.find(([text]) => text === mapFind.value); if (m) findPick(m[2]); });
  mapFind.addEventListener('keydown', e => {
    const q = mapFind.value.trim().toLowerCase();
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); findClose(); mapSel.focus(); }
    else if (e.key === 'Enter' && q) { e.preventDefault(); const m = mapOpts.find(([text, reg]) => (text + ' ' + reg).toLowerCase().includes(q)); if (m) findPick(m[2]); }
  });
  mapFind.addEventListener('blur', findClose);
  mapSel.addEventListener('mousedown', e => { e.preventDefault(); findOpen(); });
  mapSel.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); findOpen(); } });
  mapPick.append(mapFind, mapList);
  // This map, picked here or read off the minimap (Settings has none since 2026-11-04), given to the running session. Not kept on the
  // device: the next visit starts blank again
  function putMap(id) { mapId = +id; mapSel.value = String(mapId); mapPick.sync(); st.mapHere = mapId; showMap(); }
  function newMap(id) { putMap(id); found({ kind: 'map', id: +id, name: shortMap(id) }); }   // read off the minimap
  function setMap(id) { putMap(id); if (session) GS().pickMap(session, mapId); render(); }
  // the map the live numbers go by: where the game is now (the pick follows the minimap), not the map the run has the most EXP on
  // (that one is what the run saves under and ranks at). A saved run looked at keeps its own map
  const mapOfNow = s => (s && s !== session ? s.mapId : mapId || (s && s.mapId) || null);
  // Your class, for the card's For you row: a small pick under the map's, filled when the drops arrive. Kept on the device once
  // picked; until then it follows the Builds tab's class (the app has no Builds tab in its storage, so there it starts unset)
  let classId = '';
  const classSel = el('select', { id: 'g-class', 'aria-label': 'Your class', hidden: '', onchange: () => { classId = classSel.value; store.set(KEY_CLASS, classId); render(); } });
  const classPick = pickWords(classSel, sel => { const o = sel.selectedOptions[0]; return o ? (sel.value ? 'For you: ' : '') + o.text : ''; }, 'g-classpick');
  classPick.hidden = true;
  function fillClass(D) {
    classSel.replaceChildren(el('option', { value: '' }, 'Pick your class to see gear for you'), ...D.classes.map(c => el('option', { value: c.id }, c.name)));
    const kept = store.get(KEY_CLASS), calc = jget('bt.calc', null), start = kept != null ? kept : calc && calc.cls;
    classId = D.classes.some(c => c.id === start) ? start : '';
    classSel.value = classId; classSel.hidden = false; classPick.hidden = false; jobAt = 0; classNow(); classPick.sync();
  }
  // the class used: the character's job on ClassicRank wins over the pick (deps.job, Home's card), asked at most every 5 s. While the job
  // tells it, the pick shows it and can't be changed
  let jobAt = 0, jobCls = '';
  function classNow() {
    const now = Date.now();
    if (now - jobAt > 5000 && classSel.options.length) {
      jobAt = now;
      const c = deps.job ? classOfJob(deps.job()) : '', had = classSel.value;
      jobCls = [...classSel.options].some(o => o.value === c) ? c : '';
      classSel.value = jobCls || classId; classSel.disabled = !!jobCls;
      classSel.title = jobCls ? "From your character's job on ClassicRank" : '';
      if (classSel.value !== had) classPick.sync();
    }
    return jobCls || classId;
  }
  // ⚙ Settings (grind-settings.js): one panel under the strip inside the pop-out (in the app, a window of its own beside
  // the overlay, with the app's rows), built the first time it opens. Its Count my loot is the Now grinding card's own
  // (setLoot), and render() hands it the state while it's open, so the two places always agree
  let settings = null, pageSet = null;
  const userNow = () => { const s = deps.session && deps.session(); return s ? { name: s.user_name, avatar: s.avatar || null } : null; };
  let share = store.get(KEY_SHARE) || '';
  const settingsState = () => ({ layout, loot: lootOn, byPerson, playful, shareDrops: share !== 'off', mapId, user: userNow(), see, scale, onTop: prefs.onTop, pass: prefs.pass });
  // (g-pass on the panel: the app passes clicks through to the game, so ⇆'s row of layouts waits for the mouse on ⇆, and
  // the panel rests see-through even with the mouse on it)
  const syncSettings = () => { strip.classList.toggle('g-pass', !!app && prefs.pass); overlay.solid(); if (settings && overlay.settingsOpen()) settings.update(settingsState()); if (pageSet) pageSet.update(settingsState()); };
  const siteLink = hash => location.origin + location.pathname + hash;
  const buildSettings = extra => window.GrindSettings.build(Object.assign({ el, app, layouts: ORDER,
    onLayout: l => setLayout(l), onLoot: on => setLoot(on), onByPerson: on => setByPerson(on), onPlayful: on => setPlayful(on), onShareDrops: on => setShare(on ? 'on' : 'off'), onRemoveDrops: () => removeDrops(), onSignIn: () => signIn(), onSignOut: () => signOut(),
    onProfile: () => openProfile(), onFull: app ? () => app.showMain() : null, onReport: deps.report ? () => toggleReport() : null, links: { builds: siteLink('#builds') }, onClose: () => closeSettings(),
    onSee: v => setSee(v), onSize: v => setScale(v), onTop: on => setPref('onTop', 'setOnTop', on), onPass: on => setPref('pass', 'setClickThrough', on),
    chat: chat ? { onRemove: () => chat.removeFiles(), credits: e => chat.credits(e) } : null }, extra));
  // the browser's Settings on the page (the gear in the bar), where More's blocks open. The floating Report a problem button
  // is on the page already, so this one has no foot
  const pageSetBox = el('div', { class: 'ga-set' });
  function showPageSettings() {
    if (!pageSet) { pageSet = buildSettings({ onReport: null, onClose: () => appView.open(null) }); pageSetBox.append(pageSet.el); }
    pageSet.update(settingsState());
  }
  // the pop-out's Settings sits under the panel, so it needs one; the app's is a window of its own (opened again, it comes
  // to the front)
  function openSettings() {
    if (!overlay.win() && !app) return;
    if (!settings) settings = buildSettings();
    readPrefs();   // the app's tray may have changed Clicks pass through since
    settings.update(settingsState());   // before it's measured: who is signed in changes its height
    if (overlay.showSettings(settings.el)) SP.gear.setAttribute('aria-pressed', 'true');
  }
  function closeSettings() { overlay.hideSettings(); SP.gear.setAttribute('aria-pressed', 'false'); reportOpen = false; }
  function toggleSettings() { if (overlay.settingsOpen() && !reportOpen) closeSettings(); else { if (reportOpen) closeSettings(); openSettings(); } }
  // The flag on the pop out: a small form in Settings' place (the pop out grows to hold it), so a report goes from the pop out itself
  // while the game is in front. The pictures are taken at the press, before the form is on screen. Settings stays until the
  // form is ready, then the form takes its place in one go: the site's pop-out gives a press one resize, and closing Settings
  // first would spend it on the panel alone and leave the form squeezed
  let reportOpen = false, reporting = false;
  function toggleReport() {
    if (reportOpen) { closeSettings(); return; }
    if (reporting || !deps.report || !overlay.win()) return;
    reporting = true;
    Promise.resolve(deps.report(() => closeSettings(), sent => { if (sent) setStatus('Sent, thanks!'); })).then(f => {
      if (!f) return;
      const shown = overlay.swapSettings(f.el);
      SP.gear.setAttribute('aria-pressed', 'false');   // Settings is gone either way
      if (!shown) return;
      reportOpen = true; f.focus();
    }).catch(() => {}).then(() => { reporting = false; });
  }
  // Sign out from Settings: this device's sessions take over from the account's
  function signOut() { return deps.signOut().then(() => { listSessions(); render(); }); }
  // in the app Settings is a window of its own, and Sign in and Open my profile act on the main window: it comes to the
  // front first (it may be minimized)
  const toMain = () => { if (app) bridge('showMain').catch(() => { /* an app without it: the page carries on */ }); };
  // Sign in from Settings; one that fails says why on the page, as the top bar does
  function signIn() {
    toMain();
    return new Promise(res => res(deps.signIn())).catch(e => setStatus(e && e.message ? e.message : "Couldn't sign in. Try again."));
  }
  // Open my profile: this page, at All time
  function openProfile() {
    toMain();
    try { window.focus(); } catch (e) { /* the browser keeps the focus where it is */ }
    if (appView) appView.open(life.hidden ? null : 'life');   // All time is under More in the one window
    else if (!life.hidden) setFold('g-life', true);
    (appView ? appView.el : life.hidden ? nowCard.el : life).scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  // Add your character: Home in the big window
  const openHome = () => { toMain(); try { window.focus(); } catch (e) { /* the browser keeps the focus where it is */ } location.hash = '#home'; };
  const mapNote = el('p', { class: 'g-note' });
  let mapMobs = [], drops = null, mobSprites = null;   // the map's monsters, most numerous first; the card's data files, once they arrive   // the card's data files, once they arrive
  const sessions = el('div', { class: 'g-runs-list', id: 'g-sessions' });
  // Your runs shows the newest 5; show more opens the rest (kept here, not in the page, since saving redraws the list)
  let runsOpen = false;
  const runsMore = el('button', { type: 'button', id: 'g-runsmore', class: 'linkish g-runsmore', hidden: '', onclick: () => { runsOpen = !runsOpen; listRuns(); } });
  // the whole session, a strip in This run: one cell a minute (60 to a row, a row an hour), the hover tip names the minute
  const tip = el('div', { id: 'g-tip', class: 'g-tip', hidden: '' });
  const wholeRowsBox = el('div', { class: 'g-wrows' });
  const whole = el('div', { class: 'g-whole', id: 'g-whole' }, el('div', { class: 'g-wh' }, 'The whole session'), wholeRowsBox, tip);
  const partyCompare = el('p', { class: 'g-note', id: 'g-party-compare' });
  whole.addEventListener('pointerover', e => showTip(e));
  whole.addEventListener('pointermove', e => showTip(e));
  whole.addEventListener('pointerleave', () => { tip.hidden = true; });
  // the share started: every check not read yet is looked for now (one already read keeps what it read)
  function startChecks() {
    for (const [k] of CHECKS) if (check.querySelector('[data-k="' + k + '"]').classList.contains('idle')) setCheck(k, '', 'Looking…');
    showDetail();   // the Run summary's row shows with the share; it stays closed until pressed
  }
  // this session on the Now grinding card's band, and its details (the session's card, the potions with their prices, the
  // charts) folded away until asked for (kept on the device); a saved session opened from the list always shows them
  // page G's left column: the lead (the big EXP an hour, against your usual, and New run), then plain rows; before the first EXP one line
  V.nowLead = el('div', { class: 'g-glead' }); V.nowRows = el('div', { class: 'k-rows g-grows' }); V.nowSay = el('p', { class: 'g-nm', hidden: '' });
  V.nowClock = el('span', { class: 'g-gclock', hidden: '' });   // the idle line (clockLine), a line of its own under the number, only when there is idle time
  V.nowParty = el('span', { class: 'g-gclock', id: 'g-party', hidden: '' });   // the party line (partyLine), a line of its own under the number, only in a party
  V.nowSmall = el('span', { class: 'g-gsmall', hidden: '' });   // the app window's one quiet line under the number (time, kills a minute) in place of the rows
  V.now = el('div', { class: 'g-nowv' }, el('div', { class: 'g-gleadrow' }, V.nowLead, V.newRun.box, V.nowClock, V.nowParty, V.nowSmall), V.nowRows, V.nowSay);
  // the folds (page G): Run summary, All time, Your runs and Your record are rows on the trail, every one closed on load (never kept),
  // and a press opens only that one
  const foldOpen = {}, folds = {};
  function foldOf(id, title, body, cls) {
    const arrow = el('i', { class: 'g-foldarrow', 'aria-hidden': 'true' }, lineIcon('down'));
    const head = el('button', { type: 'button', class: 'g-foldhead', 'aria-expanded': 'false', 'aria-controls': id + '-body', onclick: () => setFold(id, !foldOpen[id]) },
      el('h2', {}, title), el('span', { class: 'push' }), arrow);
    const bodyEl = el('div', { class: 'g-foldbody', id: id + '-body', hidden: '' }, ...body);
    const f = el('section', { class: 'g-stop g-fold' + (cls ? ' ' + cls : ''), id, hidden: '' }, head, bodyEl);
    folds[id] = { f, head, body: bodyEl, arrow };
    return f;
  }
  function setFold(id, on) {
    const F = folds[id]; foldOpen[id] = !!on;
    F.head.setAttribute('aria-expanded', String(!!on)); F.body.hidden = !on; F.f.classList.toggle('open', !!on);
    F.arrow.replaceChildren(lineIcon(on ? 'up' : 'down'));
  }
  // the session card (grind-card.js): where this run ranks among your own at the map. Its pictures are looked up when it draws
  const sCard = window.GrindCard.build({ el, whole, pics: { get lemon() { return picOf(LEMON_IDS) || null; }, get meat() { return picOf(MEAT_IDS) || null; } } });
  // Notices (live only): a time stamped log, newest first, three rows and Show all N; Save a frame sits in its foot. A row is added when a
  // check changes state (found, lost, found again), never on every read (noteOf, called from setCheck). It lasts the session (New session clears it) and isn't saved
  const NOTES_SHOWN = 3, NOTES_KEPT = 200;
  let notesOpen = false;
  st.notes = []; st.noted = {};
  V.noteRows = el('div', { class: 'k-rows g-notes', id: 'g-noterows' });
  V.noteAll = el('button', { type: 'button', id: 'g-noteall', class: 'linkish', hidden: '', onclick: () => { notesOpen = !notesOpen; renderNotices(); } });
  const notices = el('section', { class: 'g-win g-notices', id: 'g-notices', hidden: '' }, el('div', { class: 'k-bar' }, el('h2', {}, 'Notices')),
    el('div', { class: 'k-pad g-notepad' }, V.noteRows, el('div', { class: 'g-notefoot' }, V.noteAll, snapBtn)));
  // Potions: the table as it was, with its price boxes
  const potWin = el('section', { class: 'g-win g-potwin', id: 'g-potwin', hidden: '' }, el('div', { class: 'k-bar' }, el('h2', {}, 'Potions')),
    el('div', { class: 'k-pad g-potpad' }, el('div', { class: 'g-scroll' }, pots), el('p', { class: 'g-note' }, 'A potion only counts if it sits on a quickslot.')));
  // The numbers: the card's rows in a Window of their own, with the lines that explain them in its foot
  const numbers = el('section', { class: 'g-win', id: 'g-numbers', hidden: '' }, el('div', { class: 'k-bar' }, el('h2', {}, 'The numbers')),
    el('div', { class: 'k-pad g-numpad' }, card, V.numFoot = el('div', { class: 'g-numfoot' }, V.mesos, mapNote, partyCompare, V.tradeBox)));
  const duo = el('div', { class: 'g-duo', id: 'g-duo' }, potWin, notices);
  const detail = foldOf('g-detail', 'Run summary', [viewBar, sCard.el, numbers, duo], 'g-detail');
  // the last run's summary (mockup G after End run): when it ended and how long it went; How it went (the Lemon rating, the rows, the minute strip, Lemons and Meat) beside If you sold everything (the total,
  // its rows, what you looted, the Cozy credit). It takes Run summary's place in the fold while the last run is the one open
  const E = {};
  V.endSum = el('div', { class: 'g-endsum', id: 'g-endsum', hidden: '' },
    el('div', { class: 'g-endtop' },
      el('div', { class: 'g-endtitle' }, E.head = el('p', { class: 'g-endhead', id: 'g-endhead' }), el('h2', {}, 'Run summary'), E.mins = el('p', { class: 'g-endmins' }))),
    el('div', { class: 'g-gcols g-endcols' },
      el('div', { class: 'g-gleft' },
        el('div', {}, el('h3', { class: 'g-endh' }, 'How it went'), E.lem = el('div', { class: 'g-endlem', role: 'img' }),
          E.rate = el('p', { class: 'g-endrate', id: 'g-endrate' }), E.words = el('p', { class: 'g-endwords', id: 'g-endwords' }), E.how = el('p', { class: 'g-endhow', id: 'g-endhow' })),
        E.rows = el('div', { class: 'k-rows g-grows' }),
        E.minBox = el('div', {}, el('h3', { class: 'g-endh' }, 'Minute by minute'), E.whole = el('div', { class: 'g-endwhole' }),
          el('p', { class: 'g-note' }, 'Brighter is faster. An empty one is a minute with no EXP, like a trip to town.')),
        el('div', {}, el('h3', { class: 'g-endh' }, 'Lemons and Meat'), E.eat = el('div', { class: 'g-endeat' }))),
      el('div', { class: 'g-gright' },
        el('div', {}, el('h3', { class: 'g-endh' }, 'If you sold everything'), E.sold = el('p', { class: 'g-endsold', id: 'g-endsold' })),
        E.sRows = el('div', { class: 'k-rows g-grows' }),
        E.loot = el('div', { class: 'g-endloot' }),
        E.credit = el('div'))));
  folds['g-detail'].body.prepend(V.endSum);
  const wholeHome = { parent: whole.parentNode, next: whole.nextSibling };
  // This run opens when the game is shared, even before a session starts (then only Notices, so a player whose game isn't being
  // found can read why), and a saved run always shows it. With nothing to show the block takes no room
  // the other three fold rows show while a run is going, and otherwise once they have something (eaten, a saved run, a session counted)
  const foldHas = { life: false, runs: false, record: false };
  let allTimeWin = null;   // the All time window, set once it is built; it follows its fold: shown with something eaten or while a run is going
  function showDetail() {
    const on = going();
    detail.hidden = !(on || viewing || st.sharing);
    life.hidden = !(foldHas.life || on); runsWin.hidden = !(foldHas.runs || on); record.hidden = !(foldHas.record || on);
    if (allTimeWin) allTimeWin.hidden = !(foldHas.life || on);
    const s = viewing || session;
    numbers.hidden = potWin.hidden = !s;
    notices.hidden = !!viewing || !(st.sharing || st.notes.length);
    duo.hidden = potWin.hidden && notices.hidden;
  }
  // the button row of the Now grinding window, left to right (Show this run is pushed to the right end). Share and Stop come from the
  // reader (shareArea); Find my game again lives on the problem line, and the version line at the page's foot
  const tools = el('div', { class: 'k-tools', id: 'g-tools' }, shareArea, popBtn, setBtn, quitBtn);
  // Now grinding (grind-now.js): the window with the map's pick and the lantern in its title bar, the numbers line, the buttons, the
  // lines that need you, then the map's monsters, the best drops there and what you picked up
  const nowCard = window.GrindNow.build({ el, band: V.now, tools, right: el('div', { class: 'g-gres' }, lootBtn, V.res), under: V.resLoot, lamp: V.pill, mapPick, classPick, steps, lines: [V.problem, V.nudge, V.trade, bagCheck, check], mobName: id => (data.mobs[id] || [''])[0],
    pics: { item: id => lootIdx && lootIdx.items[id] ? cellPic(lootIdx.items[id][3]) : null } });
  // all time: Lemons and Meat first (by the client's own pictures), then the totals, the maps, personal bests and the days
  const LEMON_IDS = Object.keys(data.potions).filter(id => data.potions[id][0] === 'Lemon').map(Number);
  const MEAT_IDS = Object.keys(data.potions).filter(id => data.potions[id][0] === 'Meat').map(Number);
  const picOf = ids => pictures.Icons[ids.find(id => pictures.Icons[id])];
  const LF = {};
  // the session's Lemon and Meat tiles count both Lemon ids, and Meat's HP comes from the game's data
  const eatCfg = () => ({ lemon: LEMON_IDS, meat: MEAT_IDS, meatHp: (data.potions[MEAT_IDS[0]] || [])[2] || 0 });
  // a session carried on after a reload follows the switch as it is now
  if (session) { if (!session.eat) session.eat = eatCfg(); session.mode = lootOn ? 'loot' : 'track'; }
  bagCheck.hidden = !lootOn || linesLead();
  if (lootOn) loadLoot();
  // All time (grind-alltime.js): Lemons and Meat in a window of their own at the top, shown once something has been eaten; the rest of it is
  // Your runs and Your record, further down
  // the Frequent Eater card's claims (supabase/eater-claims.sql): the player's own rows, read with the saved runs. A claim saves its row,
  // then tells functions/api/claim.js, which reads the row back itself and posts it to Rimmah; the row is the record, so a post that
  // fails changes nothing here
  let claimRows = [];
  const claims = { on: deps.claimsOn !== false && !!api.claimCard, signedIn: () => signedIn(), ign: () => store.get('bt.ign') || '', setIgn: name => store.set('bt.ign', name),
    claim: row => api.claimCard(row).then(saved => {
      claimRows = claimRows.concat(saved || Object.assign({ created_at: new Date().toISOString() }, row));
      if (deps.claimUrl && api.token) Promise.resolve().then(() => api.token()).then(token => fetch(deps.claimUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, card_no: row.card_no }) })).catch(() => {});
      renderLife();
    }) };
  const alltime = window.GrindAllTime.build({ el, store, pics: { lemon: picOf(LEMON_IDS), meat: picOf(MEAT_IDS) }, itemPic: id => pictures.Icons[id], itemName: id => data.potions[id] && data.potions[id][0], mapName: id => shortMap(id), mobName: id => (data.mobs[id] || ['a monster'])[0],
    sprites: () => mobSprites, mesos: fmtK, claims });
  // Your runs, then Your record: two stops on the trail. Runs are rows (five, then show more); the record is the five totals in a band, the most
  // trained maps as rows with their hours, Personal bests, then the days
  const runsWin = foldOf('g-runs', 'Your runs', [el('div', { class: 'k-pad g-runpad' }, sessions, runsMore)]);
  const record = foldOf('g-record', 'Your record', [
    el('div', { class: 'k-pad g-recpad' },
      LF.other = el('p', { class: 'g-note' }),
      LF.tots = el('div', { class: 'g-tots' }),
      el('div', { class: 'g-lgrid' },
        el('div', { class: 'g-lcard' }, el('h3', {}, 'Most trained maps'), LF.maps = el('div', { class: 'k-rows', id: 'g-maps' })),
        el('div', { class: 'g-lcard' }, el('h3', {}, 'Personal bests'), LF.bests = el('div', { class: 'k-rows g-bests', id: 'g-bests' }))),
      el('div', { class: 'g-lcard' }, el('h3', {}, 'Days you grinded'), LF.days = el('div', { class: 'g-days', id: 'g-days' }), LF.daysNote = el('p', { class: 'g-note' })))]);
  // All time's fold keeps grind-alltime.js's window (id g-alltime) inside it, its own title left out by the CSS
  alltime.el.classList.remove('g-stop');   // shown by renderLife once something has been eaten (Home borrows the window, so it hides itself)
  const life = foldOf('g-life', 'All time', [alltime.el]);
  // the Party page (clean glass ship 2): only in a party, under More (renderParty)
  const PP = {};
  const partyPage = foldOf('g-partypage', 'Party', [el('div', { class: 'k-pad g-ppad' },
    el('h3', { class: 'g-ph3' }, "The party's share of your EXP"),
    PP.chart = el('div', { class: 'g-pchart' }, lineSvg('0 0 300 80', P => { PP.path = P; P.parentNode.setAttribute('preserveAspectRatio', 'none'); }), PP.dots = el('div', { class: 'g-pdots' })),
    PP.scale = el('p', { class: 'g-note' }), PP.rows = el('div', { class: 'g-prows' }), PP.compare = el('p', { class: 'g-note' }))]);
  // the trail (2026-11-16): the status line, then the stops (Now grinding, This run when open, All time, Your runs, Your record) on
  // one dotted trail, and the small print off it
  root.replaceChildren(el('div', { class: 'k-col g-col' }, status, el('div', { class: 'g-trail', id: 'g-trail' }, nowCard.el, detail, life, runsWin, record),
    el('div', { class: 'g-print' }, el('p', { class: 'g-note' }, 'Item and UI pictures are from MapleStory, which belongs to Nexon.'), verLine)), strip);
  // the one window (grind-app-view.js, 2026-11-24; in the browser too since 2026-11-26, where window.BT_ONEWINDOW = false brings the trail back): the same nodes laid out in the trail's
  // place, What it earned and the other stops under its More row. The class picker rides in the Drops here head on the site only
  const appView = oneWindow ? window.GrindAppView.build({ el, K: fmtK, pic: id => lootIdx && lootIdx.items[id] ? cellPic(lootIdx.items[id][3]) : null,
    mobPic: id => (mobSprites && mobSprites[id]) || null,
    parts: { onLoot: () => setLoot(true), strip: nowCard.el.querySelector('.g-ground'), where: nowCard.el.querySelector('.g-ghead'), nums: nowCard.el.querySelector('#g-now'), share: shareArea, pop: popBtn, set: setBtn, quit: quitBtn, steps,
      view: viewBar, dropAsk: askEls[1], lines: [V.problem, V.nudge, V.trade, check], loot: V.resLoot, foot: root.querySelector('.g-print'), cls: app ? null : classPick,
        chat: chat && { btn: chat.btn, strip: chat.el } },
    more: [{ key: 'summary', label: 'Run summary', el: detail, show: () => setFold('g-detail', true) }, { key: 'earned', label: 'What it earned', el: nowCard.el.querySelector('.g-gres') },
      { key: 'runs', label: 'Your runs', el: runsWin, show: () => setFold('g-runs', true) }, { key: 'record', label: 'Your record', el: record, show: () => setFold('g-record', true) },
      { key: 'life', label: 'All time', el: life, show: () => setFold('g-life', true) },
      { key: 'party', label: 'Party', el: partyPage, show: () => { setFold('g-partypage', true); render(); } },
      ...(app ? [] : [{ key: 'set', el: pageSetBox, btn: setBtn, show: showPageSettings }])] }) : null;
  if (appView) { const trail = root.querySelector('#g-trail'); trail.before(appView.el); trail.hidden = true; }

  const setStatus = msg => { status.textContent = msg; };
  function setCheck(k, state, text) {
    const li = check.querySelector('[data-k="' + k + '"]');
    li.className = state === 'done' || state === 'fix' || state === 'idle' ? state : '';
    li.lastChild.textContent = text;
    noteOf(k, state, noteText(k, state, text));
  }
  // Notices: a row when a check changes state (found, lost, found again), never on every read. Waiting ('Looking…') only counts as a row
  // when it follows a found or a trouble, which is a check lost. A yellow square marks trouble, green the rest
  // a found check reads as what it found (Level 47), the others as their name and what it says
  const NOTE_LEAD = { exp: 'EXP line: ', size: 'Game size: ', level: '', potions: '', mesos: 'Mesos: ' };
  const NOTE_NAME = Object.fromEntries(CHECKS);
  const noteText = (k, state, text) => state === 'done' ? NOTE_LEAD[k] + text.replace(/ at \d{1,2}:\d\d\s?[AP]M$/i, '') : text.toLowerCase().includes(NOTE_NAME[k].toLowerCase()) ? text : NOTE_NAME[k] + ': ' + text;
  function noteOf(k, state, text, t) {
    const was = st.noted[k];
    if (state === was) return;
    st.noted[k] = state;
    const good = state === 'done', lost = !good && (was === 'done' || was === 'fix');
    if (!good && state !== 'fix' && !lost) return;
    // a check that is trouble, or was found and is waiting again (lost), gets the yellow square; only a found check is green
    st.notes.unshift({ t: t == null ? Date.now() : t, kind: good ? 'ok' : 'bad', text });
    if (st.notes.length > NOTES_KEPT) st.notes.length = NOTES_KEPT;   // the newest stay
    renderNotices();
  }
  function renderNotices() {
    const all = st.notes, shown = notesOpen ? all : all.slice(0, NOTES_SHOWN);
    V.noteRows.replaceChildren(...(shown.length ? shown.map(n => el('div', { class: 'k-row row' }, el('span', { class: 'g-nt' }, timeOfDay(n.t)), el('i', { class: 'g-sq ' + n.kind, 'aria-hidden': 'true' }), el('span', { class: 'g-ntx' }, n.text)))
      : [el('p', { class: 'g-note' }, 'Nothing to report yet.')]));
    V.noteAll.hidden = all.length <= NOTES_SHOWN;
    V.noteAll.textContent = notesOpen ? 'Show fewer' : 'Show all ' + all.length;
    V.noteAll.setAttribute('aria-expanded', String(notesOpen));
    showDetail();
  }

  /* ----- the pickup lines (behind window.BT_PICKUPS) ----- */
  // The strip above the quickslots is cropped from the frame already in hand every tick (lines last a few seconds, so a read
  // every 1.4 s would miss some), fed to the tracker, and each new line is read: an item line for its tab and count (its name
  // stays unread for now), a mesos line for its amount. They are the Profit (GrindSession.roughOf); with Count my loot off only the mesos lines are
  const PICKUPS = window.BT_PICKUPS !== false && !!window.PickupLines;
  // Party Kills (spec 2026-11-28): the EXP and bonus lines go to the session, which splits your kills from the party's
  const PARTYKILLS = window.BT_PARTYKILLS !== false;
  // the rough Profit from pickup lines (off: the bag alone); it runs on the lines, so no lines means no rough Profit
  window.GrindSession.CFG.ROUGH = LINES_LEAD;
  let pickTracker = null, pickCv = null, pickKey = '';
  // the gap between the frames the tab reads: a median over 1.5 s (half a line's life) means lines can slip by unseen
  const frameGaps = []; let lastFrameT = 0;
  function noteFrame(now) {
    if (now - window.Reader.handsT < 5000) { lastFrameT = now; return; }   // reading waited for the player's hands, the frames aren't slow
    if (lastFrameT) { frameGaps.push(now - lastFrameT); if (frameGaps.length > 20) frameGaps.shift(); }
    lastFrameT = now;
    st.pickupSlow = frameGaps.length >= 10 && frameGaps.slice().sort((a, b) => a - b)[frameGaps.length >> 1] > 1500;
  }
  // the names a pickup line could be (PickupLines.nameOf matches against these, never guesses): every item of the game in the
  // line's tab, so a name that could be two items stays unnamed, plus what the map the game is on drops (grind-drops.json
  // through the map's spawns in grind.json) and every name the bag has shown this run, for the few loot-icons.json lacks
  let tabNames = null, dropNames = null, dropNamesAt = null, dropIds = new Set();
  function pickupNames(s) {
    if (!lootIdx) return {};
    const id = mapOfNow(s), out = new Set();
    if (id && drops && data.maps[id]) {
      if (dropNamesAt !== id) { dropNamesAt = id; dropNames = []; dropIds = new Set(); for (const [mob] of data.maps[id].s || []) for (const it of drops.mobs[mob] || []) if (drops.items[it]) { dropNames.push(drops.items[it].n); dropIds.add(+it); } }
      for (const n of dropNames) out.add(n);
    }
    const tabs = s && s.bag && s.bag.tabs;
    if (tabs) for (const T of Object.values(tabs)) for (const it of Object.values((T && T.items) || {})) if (it && it.name) out.add(it.name);
    if (!tabNames) { tabNames = {}; for (const [t, n] of Object.values(lootIdx.items)) (tabNames[t] = tabNames[t] || []).push(n); }
    return { Etc: [...(tabNames.Etc || []), ...out], Use: [...(tabNames.Use || []), ...out], Equip: [...(tabNames.Equip || []), ...out] };
  }
  // a named line's item id and NPC price from loot-icons.json: the one item of that name in that tab, or the one the map's
  // monsters drop when two share it; else no id and the lowest NPC price among them (worth is never more than the bag says)
  let byName = null;
  function pickupItem(name, tab) {
    if (name == null || !lootIdx) return { id: null, npc: null };
    if (!byName) { byName = new Map(); for (const [id, [t, n, npc]] of Object.entries(lootIdx.items)) { const k = t + '|' + String(n).toLowerCase(); (byName.get(k) || byName.set(k, []).get(k)).push([+id, npc || 0]); } }
    const all = byName.get(tab + '|' + String(name).toLowerCase()) || [];
    const hit = all.length === 1 ? all[0] : all.find(([id]) => dropIds.has(id));
    return hit ? { id: hit[0], npc: hit[1] } : { id: null, npc: all.length ? Math.min(...all.map(x => x[1])) : null };
  }
  function readPickups(src, info) {
    if (PICKUPS) noteFrame(Date.now());
    const B = GS().pqBonus(streak), run = B ? B.s : session;   // in the bonus stage its own session gets the kills, and nothing else
    if (!PICKUPS || !run) return;
    const PL = window.PickupLines, now = Date.now(), a = PL.stripArea(info.w, info.h, st.tall ? info.h / st.tall : st.m && st.m.s);
    // a new window size or strip starts the tracker over (the strip sits by the frame's size and which client size draws it)
    const key = info.w + 'x' + info.h + 'x' + a.w;
    if (!pickTracker || key !== pickKey) { pickTracker = PL.createTracker(); pickKey = key; }
    if (run.lineG == null) run.lineG = run.grindMs || 0;   // the lines are being read from here (linesDead)
    if (!pickCv) pickCv = document.createElement('canvas');
    pickCv.width = a.w; pickCv.height = a.h;
    const g = pickCv.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, a.x, a.y, a.w, a.h, 0, 0, a.w, a.h);
    // the tracker tells the shift between reads by each row's ink (sig), as the gate does
    const id = g.getImageData(0, 0, a.w, a.h), img = { w: id.width, h: id.height, data: id.data }, read = PL.readRows(img), rows = read.rows, born = pickTracker.feed(rows, now, read.sig).births;
    if (!born.length) return;
    const items = [], mesos = [], names = !B && lootOn && born.some(i => rows[i] === 'I') ? pickupNames(session) : {};
    if (!B) for (const i of born) {
      if (rows[i] === 'I') { if (!lootOn) continue; const r = PL.readItem(img, i), name = PL.nameOf(img, i, names[r.tab]); items.push(Object.assign({ tab: r.tab, qty: r.qty, name }, pickupItem(name, r.tab))); }
      else if (rows[i] === 'M') mesos.push(PL.readMesos(img, i).amount);
    }
    // the EXP and bonus rows born, top to bottom (null for one that didn't read), with the EXP of each monster on the map
    const eRows = PARTYKILLS ? born.filter(i => rows[i] === 'E') : [], ex = eRows.length ? PL.readExp(img) : null;
    const exp = ex ? eRows.map(i => ex[i]) : [], mobs = exp.length ? mobsOf(B ? B.map : mapOfNow(session)).map(m => m.exp) : undefined;
    if (B && !exp.length) return;
    GS().add(run, { t: now, pickup: { items, mesos, lines: items.length + mesos.length, exp, mobs } });
    // only what counted is said (takePickup: a line too far from a kill isn't)
    if (!B && session.pick && session.pick.lastLineT === now) {
      for (const it of items) found({ kind: 'item', name: it.name ? shortName(it.name) : '', qty: it.qty || 1, worth: it.id == null || it.tab === 'Equip' ? 0 : lootEach(it.id).each * (it.qty || 1) });   // an Equip's price is its stats'
      if (mesos.length) found({ kind: 'mesos' });
    }
  }

  /* ----- party quests (spec 2026-12-13, task 4): the chat window's box lines ----- */
  // A box earned line while in that party quest's maps is one finish, a box lost line anywhere one opened box with what it gave
  // (GrindSession.chatTracker counts each line once). Kept on this device, the last 500 of each, and saved to the account (pqSend)
  // (a new key since 2026-12-15: entries under grind.pq hold boxes counted twice)
  const KEY_PQ = 'grind.pqLog', PQ_KEEP = 500;   // shortcut: PQs run and the box totals stop at the last 500, raise it with listPq's limit
  let chatT = null, chatTKey = '', chatCv = null, itemByKey = null;
  // the pace of party quests back to back (GrindSession.pqStreak), on this device only, so a reload doesn't lose it
  const KEY_STREAK = 'grind.pqStreak';
  let streak = held ? null : jget(KEY_STREAK, null), streakSaved = 0;
  function saveStreak(now) { if (streak) { streakSaved = now; jset(KEY_STREAK, streak); } }
  function pqRaw() { const L = jget(KEY_PQ, null); return L && Array.isArray(L.fin) && Array.isArray(L.box) ? { ...L, bonus: L.bonus || [] } : { fin: [], box: [], bonus: [] }; }
  // a bonus stage over (GrindSession.pqStreak's put): one entry each, written again under its id when you walked back in
  function keepBonus() {
    const L = pqRaw(), owner = pqUid() || undefined;
    for (const b of streak.put) { const e = L.bonus.find(x => x.id === b.id); if (e) Object.assign(e, b); else L.bonus.push({ ...b, owner }); }
    L.bonus = L.bonus.slice(-PQ_KEEP); streak.put = [];
    jset(KEY_PQ, L);
  }
  function pqUid() { const s = deps.session && deps.session(); return s ? s.user_id : null; }
  // what the panel shows: the signed in player's own and the ones made signed out (GrindSession.pqMine)
  function pqLog() { return GS().pqMine(pqRaw(), pqUid()); }
  const itemName = id => lootIdx && lootIdx.items[id] ? lootIdx.items[id][1] : null;
  // the party quest you're in: the last map read was one of its maps (a covered minimap or a town keeps it a while, takeReading)
  function pqHere() { return st.pqAt || null; }   // a declaration: it's asked before this line runs
  // what the reading is doing for the party quests (health's f.pq)
  const pqDoing = () => Date.now() - (st.boxT || 0) < 5000 ? 'chat' : !pqHere() || !streak ? 'wait' : st.pqBonus ? 'bonus' : streak.where === 'stage' && !streak.done ? 'run' : 'wait';
  function readChatBoxes(src, info) {
    const PL = window.PickupLines, pqs = data.pq || [];
    if (!pqs.length || !lootIdx) return;
    const key = info.w + 'x' + info.h;
    if (key !== chatTKey) { chatT = GS().chatTracker(); chatTKey = key; st.tall = null; }
    if (!chatCv) chatCv = document.createElement('canvas');
    const grab = a => {
      chatCv.width = a.w; chatCv.height = a.h;
      const g = chatCv.getContext('2d', { willReadFrequently: true });
      g.drawImage(src, a.x, a.y, a.w, a.h, 0, 0, a.w, a.h);
      const id = g.getImageData(0, 0, a.w, a.h);
      return { w: id.width, h: id.height, data: id.data };
    };
    const r = PL.readChatFrame(grab, info.w, info.h, pqs.map(q => ({ id: q.box, name: itemName(q.box) })), st.tall);
    // how tall the client is, known from the chat: the pickup strip and the party's names are drawn by it too
    if (r.tall) st.tall = r.tall;
    if (st.m) st.m.tall = st.tall;
    takeChat(r);
  }
  // a prize as read ({ name, qty }) as the game's own item: { id, name, qty }. An item that is in the game twice under one name (Elixir)
  // is its first id, everywhere; a name that fits none or two items (PickupLines.chatName) keeps the read, with no id
  const prizes = new Map();
  function prize(x) {
    const PL = window.PickupLines;
    if (!lootIdx || !PL) return x;
    if (!itemByKey) { itemByKey = new Map(); for (const [i, [, n]] of Object.entries(lootIdx.items)) { const k = PL.chatKey(n); if (!itemByKey.has(k)) itemByKey.set(k, +i); } }
    let i = itemByKey.get(PL.chatKey(x.name)) || prizes.get(x.name);
    if (!i) { const n = PL.chatName(x.name, [...itemByKey.values()].map(itemName)); if (n) prizes.set(x.name, i = itemByKey.get(PL.chatKey(n))); }
    return { id: i || null, name: i ? itemName(i) : x.name, qty: x.qty };
  }
  // one read of the chat window (PickupLines.readChat's { lines, boxes }) into the party quest log
  function takeChat(r) {
    const PL = window.PickupLines, pqs = data.pq || [];
    if (!lootIdx) return;   // the box and item names
    if (r.boxes.length) st.boxT = Date.now();
    if (!chatT) chatT = GS().chatTracker();
    const fresh = chatT.feed(r);
    if (!fresh.length) return;
    const L = pqRaw(), now = Date.now(), P = st.pqAt, who = { owner: pqUid() || undefined };
    for (const e of fresh) {
      const q = pqs.find(x => x.box === e.box);
      if (e.kind === 'earned') { if (q === P) { GS().pqFinish(streak, q, now); saveStreak(now); L.fin.push({ id: st.pqFin = crypto.randomUUID(), pq: q.name, t: now, exp: st.pqVisit ? st.pqVisit.exp : null, ...who }); } continue; }
      const o = GS().boxOpened({ ...e, reward: (e.reward || []).map(prize) }, itemName(q.always[0])), items = o.items.map(prize);
      // no prize read: what the chat said at that read ([y, text] a line, chatY the box's line) stays on the entry, on this device only
      // (pqToSend builds its rows without it), so the next time shows why (Rimmah's 18 boxes, 2026-12-15)
      L.box.push({ id: crypto.randomUUID(), ...who, box: e.box, t: now, read: o.read, potion: o.potion, items, ...(!o.read && { chat: r.lines.map(l => [l.y, l.text]), chatY: e.y }) });
      // opened during a run: none of it is the run's loot, the always potion included
      if (session) GS().add(session, { t: now, boxed: { id: e.box, items: o.potion ? items.concat({ id: q.always[0], name: itemName(q.always[0]), qty: q.always[1] }) : items } });
    }
    L.fin = L.fin.slice(-PQ_KEEP); L.box = L.box.slice(-PQ_KEEP);
    jset(KEY_PQ, L);
    render();
    if (!st.pqFin) pqSend();   // a finish goes once the read that follows has its EXP (takeReading)
  }
  // task 5: to the account (pq_log, supabase/pq-log.sql) like runs: signed in, new entries go up 200 at a time, one send at a time;
  // ones made signed out go to whoever signs in. The first send after a sign in brings the account's entries down first, so the
  // panel counts every device's. A refused send stays on the device and goes again in a minute
  let pqBusy = false, pqT = null, pqDown = null;
  function pqSend() {
    const uid = pqUid();
    if (!uid || pqBusy || pqT || !api.savePq) return;
    const L = pqRaw();
    if (L.fin.concat(L.box).some(e => !e.id)) { for (const e of L.fin.concat(L.box)) e.id = e.id || crypto.randomUUID(); jset(KEY_PQ, L); }   // kept before ids
    pqBusy = true;
    (pqDown === uid || !api.listPq ? Promise.resolve(null) : api.listPq()).then(rows => {
      if (rows) { jset(KEY_PQ, GS().pqMerge(pqRaw(), rows, uid, PQ_KEEP)); pqDown = uid; }
      const K = streak || (held && held.pace), out = GS().pqToSend(pqRaw(), uid, 200, K && K.b && K.b.id);
      return out.length && api.savePq(out).then(() => { jset(KEY_PQ, GS().pqSent(pqRaw(), out.map(r => r.id), uid)); return true; });
    }).then(more => { pqBusy = false; render(); if (more) pqSend(); },
      () => { pqBusy = false; pqT = setTimeout(() => { pqT = null; pqSend(); }, 60000); });
  }
  // the PQ section (spec 2026-12-15): PQs run, boxes opened and what they gave, all time (the streak's pace is the panel's top, pqTop). Its word
  // shows once there is a finish or a box, or while you're in a party quest
  // Two parts behind chips, Runs and Boxes (Rimmah, 2026-12-16: what the boxes gave made one long list)
  // and Bonus once there has been a bonus stage. While you're in one (bonusTop) the tab is about it: the members with their cut
  // Boxes is what they gave in groups, one open at a time: pqOpen its name, null all closed, undefined none pressed yet (the one worth the most)
  let sPqKey = null, pqPart = 'runs', pqMore = false, pqOpen;
  function boxGroups(T) {
    const open = pqOpen === undefined ? T.groups.reduce((a, b) => !a || b.worth > a.worth ? b : a, null).name : pqOpen;
    const row = x => {
      const src = lootIdx && lootIdx.items[x.id] ? cellPic(lootIdx.items[x.id][3]) : null, worth = x.each ? (x.src === 'npc' ? 'NPC ' : '') + fmtK(x.each) + ' each, ' + fmtK(x.worth) + ' in all' : 'no price yet';
      const kids = [src ? el('img', { src, alt: '' }) : el('i'), el('span', { class: 'nm' }, shortName(x.name)), el('span', { class: 'num' }, '×' + fmt(x.qty))], title = [nameTip(x.name).title, worth].filter(Boolean).join(' · ');
      return x.id ? el('button', { type: 'button', class: 'bx-sr pick', 'data-k': 'item' + x.id, title, onclick: () => { pqOpen = open; seeShops(x.name.trim()); } }, kids) : el('div', { class: 'bx-sr', title }, kids);
    };
    return [foldRow(['If you sold it all', 'from ' + fmt(T.opened) + (T.opened === 1 ? ' box' : ' boxes'), fmtK(T.total), 'gold']),
      ...T.groups.map(G => el('div', { class: 'g-pqg' }, el('button', { type: 'button', class: 'g-mfold', 'data-k': G.name, 'aria-expanded': String(G.name === open), onclick: () => { pqOpen = G.name === open ? null : G.name; renderSecPq(); } },
        el('span', { class: 'g-kl' }, G.name + ' ', el('small', {}, fmt(G.items.length)), lineIcon('down')), el('b', { class: 'g-kn' }, fmtK(G.worth))), ...(G.name === open ? G.items.map(row) : [])))];
  }
  function renderSecPq() {
    const L = pqLog(), off = !pqHere() && !L.fin.length && !L.box.length && !L.bonus.length;
    if (SP.secB.pq.hidden !== off) { SP.secB.pq.hidden = off; syncSec(); overlay.fit(); }
    if (off) return;
    if (pqHere() && GS().pqBonus(streak)) {
      const people = personRows(false), key = 'bonus' + (people ? people.key : byPerson);
      if (key === sPqKey) return;
      sPqKey = key;
      SP.sPq.replaceChildren(...(people ? people.els() : byPerson ? [el('p', { class: 'g-snote' }, 'Your party shows here once its list is read.')] : []));
      if (popOpenNow && strip.dataset.sec === 'pq') overlay.fit();
      return;
    }
    // boxes kept before their names were mended are mended here, on every device
    const T = GS().pqTotals({ ...L, box: L.box.map(b => (b.items || []).some(x => !x.id) ? { ...b, items: b.items.map(x => x.id ? x : prize(x)) } : b) }, data.pq || [], Date.now(),
      x => x.id && lootIdx && lootIdx.items[x.id] ? GS().prizeWorth(x.id, x.name, lootIdx.items[x.id][2]) : null);
    const rows = [['PQs run', T.today ? fmt(T.today) + ' today' : '', fmt(T.runs)],
      ['Boxes opened', T.unseen ? fmt(T.unseen) + ' not seen opening' : '', fmt(T.opened)]];
    const Bo = T.bonus, up = v => '+' + (v < 0.1 ? v.toFixed(2) : v.toFixed(1)) + '%';
    if (Bo.n) rows.push(['Bonus stages', 'Last one ' + up(Bo.list[0].pct), up(Bo.pct), 'gold']);
    else if (pqPart === 'bonus') pqPart = 'runs';
    const key = JSON.stringify([rows, T.items, T.unread, pqPart, pqMore, pqOpen, Bo.n, new Date().toDateString(), !!lootIdx]);
    if (key === sPqKey) return;
    sPqKey = key;
    const boxes = pqPart === 'boxes', bonus = pqPart === 'bonus', at = SP.sPq.ownerDocument.activeElement, held = SP.sPq.contains(at) ? at.dataset.k : null;
    const day = t => { const d = new Date(t).toDateString(); return (d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 86400000).toDateString() ? 'Yesterday' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ', ' + timeOfDay(t); };
    const cell = (v, w, c) => el('div', { class: 'g-cell' }, el('div', {}, el('b', { class: c || '' }, v), el('small', {}, w)));
    const chip = (k, w) => el('button', { type: 'button', class: 'g-mchip', 'data-k': k, 'aria-pressed': String(k === pqPart), onclick: () => { pqPart = k; pqMore = false; SP.sec.scrollTop = 0; renderSecPq(); } }, w);
    SP.sPq.replaceChildren(...[el('h3', { class: 'g-sh' }, el('span', {}, 'Party quests')), el('div', { class: 'g-mobrow' }, chip('runs', 'Runs'), chip('boxes', 'Boxes'), Bo.n ? chip('bonus', 'Bonus') : null),
      bonus ? el('div', { class: 'g-cells two' }, cell(up(Bo.pct), Bo.n + (Bo.n === 1 ? ' bonus' : ' bonuses'), 'gold'), cell(up(Bo.avg), 'A bonus')) : null,
      ...(boxes ? [] : bonus ? Bo.list.slice(0, pqMore ? Infinity : 5).map(x => [day(x.t), fmtDur(Math.max(1, x.ms / 60000)) + ' · ' + fmtK(x.exp), up(x.pct), 'gold']) : rows).map(foldRow),
      bonus && Bo.n > 5 ? el('div', { class: 'g-sfoot' }, el('span', {}, (pqMore ? 'All ' : '5 of ') + Bo.n), el('button', { type: 'button', class: 'g-smore', 'data-k': 'more', onclick: () => { pqMore = !pqMore; renderSecPq(); } }, pqMore ? 'Show less' : 'Show more')) : null,
      boxes && !T.items.length ? el('p', { class: 'g-snote' }, 'What your boxes give shows here.') : null,
      ...(boxes && T.items.length ? boxGroups(T) : []),
      boxes && T.unread ? el('div', { class: 'g-sfoot' }, el('span', {}, fmt(T.unread) + ' not read')) : null].filter(Boolean));
    const again = held && SP.sPq.querySelector('[data-k="' + held + '"]');   // redrawn under the keyboard: it stays where it was
    if (again) again.focus({ preventScroll: true });
    if (popOpenNow && strip.dataset.sec === 'pq') overlay.fit();
  }

  /* ----- one frame from the share ----- */
  // The share ticks every 0.5 s. A full read (EXP, level, potions, mesos) runs when 1.4 s have passed since the last one;
  // the ticks between only look at the bag and the shop while they're open, at the spots they were seen, so a page of the
  // bag shown for a second (Rimmah flips that fast) still reads twice and counts
  // The fast pace (tried live 2026-12-21 with ?fast=1, the site's default since; ?fast=0 is the old pace, which the app keeps):
  // 15 frames a second asked, a tick every 125 ms with the pickup
  // lines and a peek at the EXP line (about 2 ms each at 2560x1440), the lines on ticks under the player's hands too, and the
  // bag, shop and full reads at today's pace. Any ?fast= logs a [pace] line every 10 s: ms a read and reads a second
  const FAST = !app && !(typeof location !== 'undefined' && /[?&]fast=0(&|$)/.test(location.search));
  const PACE = !app && typeof location !== 'undefined' && /[?&]fast=/.test(location.search) ? { t: Date.now(), k: {} } : null;
  function paced(k, a) {
    const d = performance.now() - a, x = PACE.k[k] || (PACE.k[k] = { n: 0, ms: 0, max: 0 }), now = Date.now();
    x.n++; x.ms += d; if (d > x.max) x.max = d;
    if (now - PACE.t < 10000) return;
    const s = (now - PACE.t) / 1000;
    console.log('[pace] ' + (FAST ? 'fast' : 'today') + ' · ' + Object.entries(PACE.k).map(([n, v]) => n + ' ' + (v.n / s).toFixed(1) + '/s ' + (v.ms / v.n).toFixed(1) + ' ms (max ' + v.max.toFixed(0) + ')').join(' · '));
    PACE.t = now; PACE.k = {};
  }
  function frame(src, info) {
    if (!PACE) return readFrame(src, info);
    const a = performance.now();
    st.kind = 'between';
    try { readFrame(src, info); } finally { paced(st.kind, a); }
  }
  function readFrame(src, info) {
    if (chat) chat.feed(src, info);   // the chat box, read on its own clock (one frame at a time)
    if (!picturesReady) return;
    // under the hands only while the pickup lines read in about 10 ms (their average so far); slower, the tick waits as today
    if (info.hands && st.pickMs > 10) { st.kind = 'hands waited'; return; }
    let a = FAST || PACE ? performance.now() : 0;
    readPickups(src, info);
    if (FAST) st.pickMs = st.pickMs == null ? performance.now() - a : st.pickMs * 0.9 + (performance.now() - a) * 0.1;
    if (PACE) paced('pickups', a);
    if (!st.mapsAsked) { st.mapsAsked = true; loadMaps(); loadBuffs(); }
    // the hover price looks on every fast tick, at the bag's last read or the shop (the same look readLoot makes, sooner)
    if (session && lootOn && lootReady && info.w === st.fw && info.h === st.fh && hoverDue({ fast: FAST, hands: info.hands, since: Date.now() - (st.hoverT || 0), bag: !!st.hbag, shop: st.shopOpen })) hoverLook(src, st.hbag);
    // a clock set back (a replay) reads in full; without fast every full read is a tick, so the two are the same
    const since = st.tickT ? Date.now() - st.tickT : Infinity, early = st.lastFull ? Date.now() - st.lastFull : Infinity;
    let moved = false;
    if (FAST && st.line && st.peek && !info.hands && early >= 500 && since >= 0 && since < 1400) {
      a = PACE && performance.now();
      const e = MS().readExp(src, st.line);
      if (PACE) paced('exp peek', a);
      moved = e.ok && (e.exp !== st.peek.exp || e.pct !== st.peek.pct);
    }
    if (!readPace({ since, early, fast: FAST, moved, hands: info.hands })) {
      if (info.hands) { st.kind = 'hands'; return; }   // under the player's hands: the cheap lines only
      if (FAST && Date.now() - (st.quickT || 0) < 450) return;   // the bag and shop at today's pace
      st.quickT = Date.now();
      // a bag missed a moment ago (a tooltip over its mesos) is still looked for at every tick: a page shown for a
      // second right after can come and go between two full reads
      const bagNear = st.mesoOpen || Date.now() - (st.mesoSeen || -Infinity) < BAG_NEAR_MS;
      // boxes opened in a row push each other out of the six line chat window: read at every tick while a box line shows
      if (PICKUPS && info.w === st.fw && info.h === st.fh && Date.now() - st.boxT < 5000) guard('the chat box lines', () => readChatBoxes(src, info));
      if (session && info.w === st.fw && info.h === st.fh && ((lootOn && lootReady && bagNear) || st.shopOpen)) quick(src);
      return;
    }
    st.lastFull = Date.now(); st.kind = 'full';
    if (st.wantSnap) { st.wantSnap = false; saveFrame(src, info); }
    // a tick is a full read 1.4 s on: an early one (fast, the EXP line moved) doesn't count, so everything paced in ticks below
    // (the searches, icons, level, a potion swap's reads) keeps today's pace
    const sinceTick = Date.now() - (st.tickT || 0);
    st.newTick = !FAST || !(sinceTick >= 0 && sinceTick < 1300);
    if (st.newTick) { st.ticks++; st.tickT = Date.now(); }
    st.sharing = true;
    if (PICKUPS && st.newTick) guard('the chat box lines', () => readChatBoxes(src, info));
    const S = MS(), w = info.w, h = info.h;
    if (w !== st.fw || h !== st.fh) { st.fw = w; st.fh = h; st.line = null; S.mesoHome(null); st.homeTried = false; }   // the window changed size
    // the inventory's meso box: checked every tick where it last opened (a few ms, kept on this device for next time);
    // the whole frame is searched every third tick until it's been seen, then once a minute in case it moved (a search
    // takes a quarter second on a big window). With Count my loot, gone from its spot moments after it was there
    // (dragged mid flip, or put beside a shop's window), it's searched for every third tick again; a peek just closed
    // costs a few searches, not a minute of them. While the run has no total, or a stale one (the light is asking for
    // the bag), every third tick too: it may open somewhere other than where it was last time
    if (!st.homeTried) { st.homeTried = true; const hm = jget(KEY_HOME, null); if (hm && hm.w === w && hm.h === h && hm.box && !S.mesoHome()) S.mesoHome(hm.box); }
    let mesos = null;
    const home = S.mesoHome(), lost = lootOn && home && !st.mesoOpen && Date.now() - (st.mesoSeen || -Infinity) < LOST_MS,
      seen = session && session.meso && session.meso.last, asking = !seen || Date.now() - seen.t > STALE_MS,
      search = st.newTick && st.ticks % (home && !lost && !asking && !st.mesoUnclear ? MESO_SEARCH_EVERY : 3) === 1;   // unclear at its spot: look around soon
    if (home || search) {
      const mr = S.readMesos(src, { search });
      sawBag(mr);
      st.mesoUnclear = !mr.ok && st.mesoOpen;
      if (mr.ok) {
        mesos = mr.value; st.mesos = mr.value; setCheck('mesos', 'done', fmt(mr.value) + ' at ' + timeOfDay(Date.now()));
        if (!home || Math.abs(home.x - mr.box.x) > 3 || Math.abs(home.y - mr.box.y) > 3) jset(KEY_HOME, { w, h, box: mr.box });
      }
      else if (st.mesoOpen) { if (!st.mesoGot) setCheck('mesos', 'fix', "Can't read your mesos clearly (a tooltip over them, or a digit it hasn't learned yet)"); }
      else if (st.mesos == null) setCheck('mesos', '', 'Not seen yet');   // the nudge is the one place that asks for them
    }
    if (mesos != null && session) GS().add(session, { t: Date.now(), mesos });
    readLoot(src, S, false);
    if (!st.line) {
      st.line = S.findExpLine(src, w, h); st.m = null; st.measureAt = 0; st.slotsHidden = st.slotsEmpty = false; st.barAt = 0;
      if (!st.line) {
        if (!st.probeAt || Date.now() - st.probeAt > 15000) { st.probeAt = Date.now(); try { st.probe = S.greenProbe(src, w, h); } catch (e) { st.probe = null; } }   // for a report: why no bar
        st.noLine = (st.noLine || 0) + 1;
        mark('exp', false); setCheck('exp', 'fix', 'Make sure the bar at the bottom of the game is showing'); render(); return; }
    }
    st.noLine = 0;
    let exp = S.readExp(src, st.line);
    st.peek = exp.ok ? { exp: exp.exp, pct: exp.pct } : null;   // what the fast peek compares with
    // past 1,000,000 the line shows only the percent: the number comes from the level (the level box, read before this
    // tick or on an earlier one)
    if (exp.ok && exp.exp == null) {
      const n = GS().expFromPct(session, exp.pct, st.level);
      exp = n == null ? { ok: false } : { ok: true, exp: n, pct: exp.pct, est: true };
    }
    mark('exp', exp.ok);
    if (exp.ok) {
      st.expMiss = 0; setCheck('exp', 'done', fmt(exp.exp) + ' [' + exp.pct.toFixed(2) + '%]');
      // the game is found: the line telling the player to pick it has done its job
      if (status.textContent === WATCHING) setStatus('');
    }
    else {
      setCheck('exp', 'fix', "Can't read the EXP line right now");
      // 30 seconds of misses: look for it again next frame. The size was measured from the bar, so it goes too, and this
      // frame stops here (reading the quickslots without a bar threw, which stopped the share)
      if (++st.expMiss >= 20) { st.line = null; st.m = null; st.expMiss = 0; render(); return; }
    }
    // the level box not where it was on two reads running (every 30 seconds, a few milliseconds each): UI Size in the
    // game's options changed the HUD without changing the window, and reading at the old size invents counts, so measure
    // again (here, before anything below reads with the old measurement)
    if (st.m && st.levelMiss >= 2) { st.m = null; st.levelMiss = 0; st.sizeDoubt = true; }
    if (!st.m && st.ticks >= st.measureAt) {
      // the size measured last time on a share this size is checked first (the full search stalls Grind for 0.6 to 5 s);
      // not after the level box moved or a reset, where the remembered size is the one in doubt
      const sizes = jget(KEY_SIZE, {}), sk = w + 'x' + h;
      const m = S.measure(src, st.line, h, st.sizeDoubt ? null : sizes[sk]);
      mark('size', m.score >= 0.8);
      if (m.score >= 0.8) {
        st.sizeDoubt = false; st.sizeFails = 0;
        if (m.known) jset(KEY_SIZE, Object.assign(Object.keys(sizes).length > 20 ? {} : sizes, { [sk]: m.known }));
        // measured again (the HUD changed size, or the game was found again): every slot starts over from what it shows
        // and its potion is named again, so the switch isn't read as potions drunk
        if (st.measured && session) { GS().rebase(session); setStatus('Measured your game again. Potion counts carry on from here, nothing was counted for the switch.'); }
        st.measured = true; st.slots = {};
        st.m = m; st.levelAt = st.ticks; st.levelMiss = 0; setCheck('size', 'done', 'Stretched ' + m.s.toFixed(2) + ' times');
      }
      // it keeps failing: look less often (5, 10, then every 20 seconds), a failed search stalls for up to 2.5 s
      else { st.sizeFails = (st.sizeFails || 0) + 1; st.measureAt = st.ticks + Math.min(40, 5 << st.sizeFails); setCheck('size', 'fix', "Couldn't measure the game size (best match " + m.score.toFixed(2) + ' on a ' + w + '×' + h + ' share)'); }
    }
    guard('the map', () => followMap(src, S, h));
    guard('the buffs', () => { if (st.buffsReady && session) GS().add(session, { t: Date.now(), buffs: S.readBuffs(src) }); });
    guard('by person', () => readPerson(src, S));
    if (exp.ok) guard('your name', () => readPlaying(src, S));   // no EXP line: a login or loading screen, whatever is in the name's spot isn't one
    // here: the map this read shows, null with none (a town, a covered minimap), which a party quest goes by
    const reading = { t: Date.now(), exp: exp.ok ? exp.exp : null, pct: exp.ok ? exp.pct : null, level: null, counts: [], party: null, map: st.mapHere, here: st.mapOk ? st.mapHere : null };
    if (exp.est) reading.est = true;
    if (st.m) {
      if (st.ticks >= st.levelAt) {
        st.levelAt = st.ticks + LEVEL_EVERY;
        const lv = S.readLevel(src, st.line, st.m);
        mark('level', lv.ok);
        if (lv.ok) { st.levelMiss = 0; st.level = lv.level; reading.level = lv.level; setCheck('level', 'done', 'Level ' + lv.level); }
        else { st.levelMiss = (st.levelMiss || 0) + 1; if (!st.level) setCheck('level', 'fix', "Can't read your level yet"); }
      }
      const countsOk = st.m.countScore >= 0.8, counts = countsOk ? S.readCounts(src, st.line, st.m) : [];
      // no numbers: is the quickslot bar closed? (Rimmah, 2026-11-16: closed when sharing started, the numbers measured too
      // faint, the light went red and stayed red after it opened.) Its arrow is looked at every few ticks while nothing reads
      let reopened = false;
      if (counts.length) st.slotsHidden = st.slotsEmpty = false;
      else if (S.slotBar && st.ticks >= (st.barAt || 0)) {
        st.barAt = st.ticks + BAR_EVERY;
        const bar = S.slotBar(src, st.line, st.m);
        // opened again after a measure taken while it was closed: measure again, so the numbers' size is found
        if (bar === 'shown' && st.slotsHidden && !countsOk) { st.m = null; st.measureAt = st.ticks; reopened = true; }
        if (bar) st.slotsHidden = bar === 'hidden';
        // open, with no number anywhere on a game drawn 1:1 (its digits would match exactly): nothing on it to count.
        // shortcut: 1:1 only, a stretched game's empty bar scores like misread numbers (0.74 to 0.80), so it stays red there
        if (bar) st.slotsEmpty = bar === 'shown' && !countsOk && !reopened && st.m.score >= 0.98;
        // a number on it since: measure again, and if that still can't read it don't look again for a minute
        if (st.slotsEmpty && S.readCounts(src, st.line, Object.assign({}, st.m, { countScore: null, grid: null })).length) {
          st.m = null; st.measureAt = st.ticks; st.barAt = st.ticks + ICON_EVERY; reopened = true;
        }
      }
      mark('counts', countsOk || !!st.slotsHidden || !!st.slotsEmpty || reopened);
      if (reopened) setCheck('potions', '', 'Your quickslots changed, measuring the game');
      else if (st.slotsHidden) {
        // the slots it knew are still there under the closed bar: none of them ran out
        reading.held = Object.keys(st.slots);
        st.potNone = false;
        setCheck('potions', 'fix', 'Your quickslot bar is closed. Press the little arrow at the bottom right of the game to open it');
      }
      else if (!countsOk && st.slotsEmpty) { st.potNone = true; setCheck('potions', '', NO_POTIONS); }
      else if (!countsOk) setCheck('potions', 'fix', "Can't read the quickslot numbers at this share size (match " + st.m.countScore.toFixed(2) + ')');
      else {
        let nth = 0;
        for (const c of counts) {
          let known = st.slots[c.key];
          nth++;
          // which potion: once per slot, again on any read its count changed (Rimmah, 2026-11-04: Pure Water put on a key
          // was 2 White Potions drunk until the next look a minute later; a swap always shows as a new count), and now and
          // then anyway (spread over ticks, ~35 ms each). A new count under a picture it can't make out (the item being
          // dragged, the cursor, the inventory over the quickslots) might be another item: the key is left out of this read,
          // as covered, rather than counted against the potion it held
          const changed = !!known && known.v !== c.value;
          // a new count on an early read waits for the next tick as covered, so its picture is looked at on tick pace
          if (changed && !st.newTick) { (reading.held = reading.held || []).push(c.key); continue; }
          if (!known || changed || st.ticks >= known.at) {
            const ic = S.readIcon(src, c, st.m), id = ic.diff < 75 && data.potions[ic.id] ? +ic.id : null;
            if (changed && known.id && !id) continue;
            // another potion named on a key that had one waits until enough reads agree, held as covered meanwhile
            if (known && !swapSeen(known, id, c.value)) { (reading.held = reading.held || []).push(c.key); continue; }
            // a picture it can't make out over a count that didn't move is covered, not another item: the key keeps its potion
            known = st.slots[c.key] = { id: id || (known && !changed ? known.id : null), at: changed && known.id === id ? known.at : st.ticks + ICON_EVERY + nth * 3 };
          }
          known.v = c.value; known.x = c.x; known.y = c.y;
          const pot = known.id ? data.potions[known.id] : null;
          reading.counts.push({ key: c.key, id: known.id, name: pot ? pot[0] : 'Unknown item', price: known.id && prices[known.id] != null ? prices[known.id] : (pot ? pot[1] : 0), value: c.value });
        }
        // a slot seen before whose count isn't read this time: is its picture still there? (a lone 1 over a bright icon can go
        // unread for a long while, and a count of 3 or less that stays unread is booked as ran out)
        const got = new Set(reading.counts.map(c => c.key));
        for (const [key, k] of Object.entries(st.slots)) {
          if (got.has(key) || !k.id || !k.x) continue;
          const ic = S.readIcon(src, { x: k.x, y: k.y }, st.m);
          if (ic.diff < 75 && +ic.id === k.id) (reading.held = reading.held || []).push(key);
        }
        const named = reading.counts.filter(c => c.id);
        st.potNone = !named.length; st.potCount = named.length;
        if (named.length) setCheck('potions', 'done', named.length + ' potion' + (named.length > 1 ? 's' : '') + ': ' + named.map(c => c.name).join(', '));
        else setCheck('potions', '', NO_POTIONS);
      }
    }
    takeReading(reading, mesos);
  }
  // how many of each potion the run has drunk, by name
  function drunkOf(s) { const by = {}; for (const x of Object.values(s.slots).concat(s.retired || [])) if (x.name && x.used) by[x.name] = (by[x.name] || 0) + x.used; return by; }
  // a read while the last opening's numbers are held: true when it's skipped. One that doesn't fit may be a misread, so it takes two in a row
  function heldRead(r) {
    if (r.exp == null) return true;   // a potion read would start a new run over the kept one
    if (GS().cutNumber(r.exp, r.pct)) { held.cut++; return true; }   // part of it is covered: it says nothing about who this is
    held.cut = 0;
    if (GS().sameSpot(held.seen, r)) {
      const { run, pace } = held;
      held = null; session = run; streak = pace;
      if (run && mapId == null && run.mapId) { mapId = run.mapId; mapSel.value = String(mapId); mapPick.sync(); showMap(); }
      return false;
    }
    if (++held.bad < 2) return true;
    putAway();
    return false;
  }
  // the held numbers go: the run into the history, closed as New run does, and the pace. A bonus stage in it is written down first
  function putAway() {
    const { run, pace } = held;
    held = null;
    if (pace && (pace.b || pace.put)) { streak = GS().pqStreak({ b: pace.b, put: pace.put }, { t: Infinity }, null); if (streak.put) { keepBonus(); pqSend(); } }
    streak = null; store.set(KEY_STREAK, '');
    if (run && run.firstKillT != null) { session = run; GS().expire(session, Infinity); closeRun(true); }
    else store.set(KEY_OPEN, '');
    store.set(KEY_LAST, ''); ended = null;
  }
  const saveSeen = () => { if (lastSeen) { seenSaved = lastSeen.t; jset(KEY_SEEN, lastSeen); } };
  // one reading into the run: its first kill starts it, and 30 minutes without one closes it (GrindSession)
  function takeReading(reading, mesos) {
    if (held && heldRead(reading)) { render(); return; }
    if (app && reading.exp != null && !GS().cutNumber(reading.exp, reading.pct)) { lastSeen = { t: reading.t, exp: reading.exp, pct: reading.pct }; if (!(reading.t - seenSaved < SEEN_EVERY)) saveSeen(); }
    // a party quest (grind.json pq): no grind run in any of its maps, bonus stage and exit included. A map that
    // doesn't read (the stage still loading, a covered minimap) keeps the last one for 2 minutes, or 10 (as the streak) when the stage
    // after the last one read has no minimap picture (KPQ 2 to 4) and there's no finish yet
    const inPq = reading.here != null && (data.pq || []).find(q => q.maps.includes(+reading.here)), bonus = !!inPq && +reading.here === inPq.bonus;
    const wasB = streak && streak.b;
    streak = GS().pqStreak(streak, reading, inPq || null);
    if (streak.put && streak.put.length) { keepBonus(); saveStreak(reading.t); }
    if (wasB && streak.b !== wasB) pqSend();   // it can't go on any more: to the account
    if (reading.here != null) { const next = inPq && !bonus && inPq.maps[inPq.maps.indexOf(+reading.here) + 1]; st.pqNoMap = !!next && !!st.mapPics && !st.mapPics[next]; }
    const noMap = !!st.pqNoMap && !(streak && streak.done);
    if (reading.here != null) st.pqBonus = bonus;
    if (inPq) { st.pqAt = inPq; st.pqSeenT = reading.t; }
    else if (reading.here != null || reading.t - (st.pqSeenT || 0) > (noMap ? 600000 : 120000)) st.pqAt = null;
    const P = pqHere();
    if (inPq && !(reading.t - streakSaved < 10000)) saveStreak(reading.t);
    // a run that was going waits on through the stages with no minimap picture, however long they take
    reading.pq = !!P || (noMap && reading.here == null && going() && !session.fromPq);
    closeDue(reading.t);
    const prev = st.lastRead;
    if (reading.exp != null) st.lastRead = reading;
    // this visit's EXP, for the finish (the stages only)
    if (inPq) {
      const v = st.pqVisit;
      if (!v || v.name !== P.name || reading.t - v.tLast > 10 * 60000) st.pqVisit = { name: P.name, exp: 0, tLast: reading.t };
      else {
        // the first stage EXP after a finish is the next visit's
        if (!bonus && prev && prev.exp != null && reading.exp > prev.exp) { if (v.fin) { v.exp = 0; v.fin = false; } v.exp += reading.exp - prev.exp; }
        v.tLast = reading.t;
      }
    }
    // a finish's chat line is read before the EXP of its frame (the finish's own reward): the finish takes the visit's EXP now
    if (st.pqFin) {
      const L = pqRaw(), f = L.fin.find(x => x.id === st.pqFin), v = st.pqVisit;
      if (f && v && !f.up) { f.exp = v.exp; jset(KEY_PQ, L); }
      if (v) v.fin = true;
      st.pqFin = null; pqSend();
    }
    if ((reading.exp != null || reading.counts.length || (session && reading.level)) && !(P && !session)) {
      if (!session) { session = GS().create({ mapId, t: reading.t, prices, eat: eatCfg() }); session.mode = lootOn ? 'loot' : 'track'; }
      if (!going()) session.fromPq = noMap;
      const drunk = drunkOf(session), levels = session.levels;
      // for the shared drop rates: the monsters of the map on show, while its kills and pickups can both be counted (GrindSession.splitStep)
      reading.mobs = PICKUPS && lootOn && !st.pickupSlow && reading.here != null ? mobsOf(+reading.here).map(m => [m.id, m.exp]) : null;
      GS().add(session, reading); st.reads++;
      if (session.levels > levels) found({ kind: 'level', n: session.level });
      for (const [name, n] of Object.entries(drunkOf(session))) if (n > (drunk[name] || 0)) found({ kind: 'potion' });
      if (reading.exp != null) { if (st.prevExp != null && reading.exp !== st.prevExp) st.movedT = reading.t; st.prevExp = reading.exp; }
      // once the EXP number has named the level, that's the level everywhere, and digits it no longer needs can't turn the lantern red
      if (session.levelByExp) { st.level = session.level; mark('level', true); setCheck('level', 'done', 'Level ' + st.level); }
      if (session.over != null) closeRun();   // another character, or kills that were a party quest's
    }
    // the last 10 readings, for a Something off? report (an 84 read as 684 shows up here)
    st.recent.push({ t: reading.t, exp: reading.exp, pct: reading.pct, level: reading.level, mesos: mesos == null ? reading.mesos : mesos,
      counts: reading.counts.map(c => ({ key: c.key, id: c.id, value: c.value })) });
    if (st.recent.length > 10) st.recent.shift();
    // saved before it's drawn, so a drawing bug can't take the save with it
    save(false);
    render();
    guard('the tabs', autoTab);
  }

  // which map: the game's minimap picture (data/minimaps). A read that changes moves the pick, on two reads running so a map fading in
  // doesn't count, which lets a pick by hand hold until the game goes somewhere new. Nothing to read (a town, the minimap collapsed, a
  // window over it): the pick stays. Where it last was costs a few ms a read; a search (about 60 ms) waits a while after finding nothing
  function loadMaps() {
    const pic = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data/minimaps.png'; });
    return Promise.all([fetch('data/minimaps.json').then(r => r.json()), pic]).then(([index, im]) => { MS().loadMaps(im, index); st.mapPics = index; st.mapsReady = true; }).catch(() => { /* the map stays a pick by hand */ });
  }
  // the buff row in the game's top right corner (data/buff-pictures.json): the mushroom says when one ends soon or ran out.
  // Read at every full read, kept on the session but never saved. No pictures: no buff lines, nothing else changes
  function loadBuffs() {
    fetch('data/buff-pictures.json').then(r => r.json()).then(p => MS().loadBuffs(p).then(() => { st.buffNames = p.Names || {}; st.buffsReady = true; })).catch(() => {});
  }
  function followMap(src, S, h) {
    if (!st.mapsReady) return;
    // the EXP line and the stretch tell readMap where the game is, so a whole screen share with the game in a window reads too
    const now = Date.now(), search = now >= (st.mapSearchAt || 0), r = S.readMap(src, h, { search, line: st.line, s: st.m && st.m.s });
    st.mapOk = r.ok;   // no map to read is a town (or a covered minimap): where the shops are
    if (!r.ok) { if (search) st.mapSearchAt = now + MAP_SEARCH_MS; st.mapNext = null; return; }
    if (r.id === st.mapRead) { st.mapNext = null; return; }
    if (st.mapNext !== r.id) { st.mapNext = r.id; return; }
    st.mapRead = r.id; st.mapNext = null;
    // two maps with one picture and the pick is one of them: the pick is as good an answer
    if ((r.also || []).includes(mapId)) { st.mapHere = mapId; return; }
    if (r.id !== mapId) newMap(r.id); else st.mapHere = mapId;
    st.noted.map = null; noteOf('map', 'done', 'Map: ' + shortMap(r.id));
  }
  // what a look at the meso box says about the bag. mesoGot: the total has read since the bag opened, so a tooltip over
  // it afterwards asks for nothing (Rimmah hovering items, 2026-11-27). Only a bag gone a few seconds has closed: a
  // tooltip can hide the whole box for a moment
  function sawBag(mr) {
    const now = Date.now();
    st.mesoOpen = mr.reason !== 'no inventory';
    if (st.mesoOpen) { st.mesoSeen = now; if (mr.ok) st.mesoGot = true; }
    else if (now - (st.mesoSeen || -Infinity) >= BAG_NEAR_MS) st.mesoGot = false;
  }
  // a tick between full reads: the meso box and the bag where the inventory is, the shop where it was seen
  function quick(src) {
    const S = MS();
    if (S.mesoHome()) {
      const mr = S.readMesos(src, { search: false });
      sawBag(mr);
      if (mr.ok) { st.mesos = mr.value; GS().add(session, { t: Date.now(), mesos: mr.value }); }
    }
    readLoot(src, S, true);   // the next full read draws it
  }
  // Count my loot's bag, a page at a time while the inventory is open (closing it ends the flip), and the shop's meso box
  // in both modes. quick: only where the shop already is
  function readLoot(src, S, quick) {
    // the hover price: a tooltip over the bag's Use or Etc tab or the shop's lists (spec 2026-12-20-hover-price), Count my loot on
    // the bag's last good read places the hover looks, the fast ticks between and the ones a tooltip makes: a gear tooltip over the
    // meso box reads as no inventory, and the bag is only gone once it has been for BAG_NEAR_MS (the other tab's find, 2026-12-21).
    // Before the bag is read: readBag leaves what a tooltip covers alone, and has to know it's there
    const bagNear = st.mesoOpen || Date.now() - (st.mesoSeen || -Infinity) < BAG_NEAR_MS;
    const looks = () => session && lootOn && lootReady && (st.hbag || st.shopOpen);
    const look = () => { if (!FAST || hoverDue({ fast: true, since: Date.now() - (st.hoverT || 0), bag: true })) hoverLook(src, st.hbag); };
    if (!bagNear) st.hbag = null;
    const looked = looks();
    if (looked) look();
    let bag = null;
    if (session && lootOn && lootReady) {
      if (st.mesoOpen) {
        bag = S.readBag(src);
        if (bag.ok) {
          // a slot it can't read (the cursor over it, a tooltip) holds its row back; an item it can't name (an event or cash
          // item) still counts as there, worth 0, so the tab can finish
          const slots = bag.slots.map(q => q.value == null || (q.cell == null && !q.unknown) ? { r: q.r, c: q.c, n: q.value, key: null }
            : q.cell == null ? { r: q.r, c: q.c, n: q.value, key: bag.tab + '?', name: "An item it can't name", price: 0, kind: 'unknown', rank: 0 }
              : Object.assign({ r: q.r, c: q.c, n: q.value }, lootItem(lootIdx, q.cell, bag.tab, data.potions)));
          GS().add(session, { t: Date.now(), bagOpen: true, bag: { tab: bag.tab, scroll: bag.scroll, slots } });
          st.bagWas = true;
        }
      } else if (st.bagWas) { st.bagWas = false; GS().add(session, { t: Date.now(), bagOpen: false }); }
    }
    if (session) {
      const shome = S.shopHome();
      if (quick ? shome && st.shopOpen : shome || st.newTick && st.ticks % (st.mapOk || (session.lastKillT && Date.now() - session.lastKillT < SHOP_QUIET_MS) ? SHOP_SEARCH_EVERY : SHOP_SEARCH_TOWN) === 0) {
        const sr = S.readShop(src, { search: !quick && (!shome || st.ticks % MESO_SEARCH_EVERY === 2) });
        if (sr.ok) { GS().add(session, { t: Date.now(), shop: sr.value, shopOpen: true }); found({ kind: 'shop' }); st.shopOpen = true; }
        else if (st.shopOpen && sr.reason === 'no shop') { st.shopOpen = false; GS().add(session, { t: Date.now(), shopOpen: false }); }
      }
    }
    if (bag && bag.ok) st.hbag = bag;
    if (looks()) { if (!looked) look(); }
    else if (HV.shown) hoverSaw({ ok: false, reason: 'no bag or shop' }, Date.now());
  }
  // the NX items' pictures come with the first look, for a tooltip only; until they're here (or a minute after they didn't come) the rest still reads
  let nxOn = false, nxTried = -Infinity;
  function hoverNx() {
    if (nxOn || Date.now() - nxTried < 60000) return;
    nxTried = Date.now();
    nxSheet().then(() => { if (nxImg && !nxOn) { MS().loadNx(nxImg, nxIdx); nxOn = true; } }).catch(() => {});
  }
  function hoverLook(src, bag) {
    hoverNx();
    const a = PACE && performance.now(); st.hoverT = Date.now();
    hoverSaw(MS().readHoverTip(src, { bag }), st.hoverT);
    if (PACE) paced('hover', a);
  }
  function saveFrame(src, info) {
    const c = document.createElement('canvas'); c.width = info.w; c.height = info.h; c.getContext('2d').drawImage(src, 0, 0);
    c.toBlob(b => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(b);
      a.download = 'grind-frame-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.png'; a.click();
      setStatus('Saved a frame to your Downloads. Send it over if something reads wrong.');
    }, 'image/png');
  }

  /* ----- saving ----- */
  const signedIn = () => !!(deps.session && deps.session());
  // a kept run carries its owner (the player signed in when it was made): only they see it and only their account gets it.
  // A run made signed out has none: it shows only signed out and no account ever gets it (the PC may be shared)
  const me = () => { const s = deps.session && deps.session(); return s ? s.user_id : null; };
  const mineKept = () => { const u = me(); return jget(KEY_LOCAL, []).filter(r => (r.owner || null) === u); };
  const keepLocal = r => {
    const all = jget(KEY_LOCAL, []), was = all.find(x => x.id === r.id), owner = r.owner || (was && was.owner);
    jset(KEY_LOCAL, [owner ? Object.assign({}, r, { owner }) : r].concat(all.filter(x => x.id !== r.id)).slice(0, LOCAL_MAX)
      .map((x, i) => i < LOCAL_MINUTES || !x.minutes ? x : Object.assign({}, x, { minutes: undefined })));
  };
  // The account takes one save every 20 seconds (grind.sql), so a save that comes sooner (the one when the share stops,
  // just after a minute save, or New session straight after that) waits its turn instead of being refused. A row the
  // account didn't take stays on the device, so starting a new session can't lose it, and goes again in a minute
  const SAVE_GAP = 21000, waiting = new Map();
  // sending: the row on its way to the account; settled: told each time a send finishes (quitting the app listens);
  // landsDeleted: rows deleted while on their way
  let lastOk = -Infinity, busy = false, nextT = null, failNote = null, sending = null, settled = null;
  const landsDeleted = new Set();
  function save(force) {
    if (!session) return Promise.resolve();
    const now = Date.now();
    if (!force && now - st.lastSave < SAVE_MS) return Promise.resolve();
    st.lastSave = now;
    if (signedIn() && !session.owner) session.owner = me();   // the player it began with, whoever signs in after
    jset(KEY_OPEN, session);
    if (!going()) return Promise.resolve();
    const row = GS().toRow(session);
    // anonymous funnel step: the first EXP read of a session (once per session)
    if (window.track && row.exp > 0 && !(window.__expSeen = window.__expSeen || new Set()).has(row.id)) { window.__expSeen.add(row.id); window.track('first_exp_read', { app: app ? 1 : 0 }); }
    if (!GS().keeps(session)) return Promise.resolve();   // under a minute of grinding: nowhere but this page yet
    if (!signedIn()) {
      if (session.over != null && session.owner) row.owner = session.owner;   // closed as the page loads, before the sign in is back: it goes up with that (resend)
      keepLocal(row);
      listSessions();
      return Promise.resolve();
    }
    // the newest row of a session takes the place of one still waiting; a row that has to wait is kept on the device
    // meanwhile, so a reload can't lose it
    row.owner = session.owner;
    if (row.owner !== me()) { keepLocal(row); listSessions(); return Promise.resolve(); }   // another player's: it waits for them
    waiting.set(row.id, row);
    if (busy || nextT || now < lastOk + SAVE_GAP) { keepLocal(row); listSessions(); }
    if (failNote) setStatus(failNote);   // still not in the account: it keeps saying so
    if (!nextT) send();
    return Promise.resolve();
  }
  function send() {
    nextT = null;
    if (busy || !waiting.size) return;
    const wait = Math.min(SAVE_GAP, lastOk + SAVE_GAP - Date.now());
    if (wait > 0) { nextT = setTimeout(send, wait); return; }
    const [id, row] = waiting.entries().next().value;
    waiting.delete(id);
    const { owner, ...bare } = GS().trimRow(row);   // a row kept from before breaks were cut may be too big for the account
    if (owner !== me()) { keepLocal(row); send(); if (settled) settled(); return; }   // its player signed out: it waits for them
    busy = true; sending = row;
    api.saveGrind(bare).then(() => {
      if (window.track && row.exp > 0 && !(window.__acctSeen = window.__acctSeen || new Set()).has(id)) { window.__acctSeen.add(id); window.track('session_saved', { active_min: Math.round(row.active_min / 10) * 10 }); }
      busy = false; sending = null; lastOk = Date.now(); failNote = null;
      if (acct.uid === owner) landed.set(id, bare);
      if (!waiting.has(id)) jset(KEY_LOCAL, jget(KEY_LOCAL, []).filter(x => x.id !== id));
      if (landsDeleted.delete(id)) dropSaved(id).catch(er => setStatus("Couldn't delete it (" + er.message + ').')).then(() => listSessions());
      else listSessions();
      send();
      if (settled) settled();
    }, e => {
      busy = false; sending = null;
      if (landsDeleted.delete(id)) { listSessions(); send(); if (settled) settled(); return; }   // it never landed, so it's gone
      keepLocal(row); listSessions();
      if (!waiting.has(id)) waiting.set(id, row);
      failNote = 'Saved on this device only, your account didn\'t take it (' + e.message + '). It tries again in a minute.';
      setStatus(failNote);
      nextT = setTimeout(send, 60000);
      if (settled) settled();
    });
  }
  // after a reload or a sign in: this player's runs the account never took go again
  function resend() {
    const u = me();
    if (!u) return;
    pqSend(); sendDrops();
    for (const r of jget(KEY_LOCAL, [])) if (r.owner === u && !waiting.has(r.id) && !(sending && sending.id === r.id)) waiting.set(r.id, r);
    if (!nextT) send();
  }
  // quitting the app: the share stops (which saves, as Stop does), and the app is let go once nothing is waiting to reach
  // the account, or after LET_GO_MS; anything still on its way by then is kept on this device, so it isn't lost
  const nothingWaiting = () => !busy && !nextT && !waiting.size;
  function letGo() {
    capture.stop(); saveSeen();
    return new Promise(res => {
      const done = () => {
        clearTimeout(timer); settled = null;
        if (!nothingWaiting()) { for (const r of waiting.values()) keepLocal(r); if (sending && !landsDeleted.has(sending.id)) keepLocal(sending); }
        res();
      };
      const timer = setTimeout(done, LET_GO_MS);
      settled = () => { if (nothingWaiting()) done(); };
      settled();
    });
  }
  // the quick reset: forget where the game was (bars, size, which potion sits on each key, the inventory) and look again;
  // the session and every number in it stay
  function refind() {
    Object.assign(st, { line: null, m: null, sizeDoubt: true, sizeFails: 0, measureAt: 0, levelAt: 0, expMiss: 0, slots: {}, mesoOpen: false, mesoGot: false, homeTried: true, h: fresh() });
    MS().mesoHome(null); store.set(KEY_HOME, '');
    setStatus('Looking for your game again. Your session and its numbers are kept.');
    render();
  }
  // the run going closes at its last kill, as it would 30 minutes from now, and the panel stays where it is, empty until the next kill
  function newRun() {
    endAsk = null;
    if (!going()) { render(); return; }
    const kept = GS().keeps(session);
    GS().expire(session, Infinity); closeRun(true);
    ended = null; freshRun = kept ? 'Last run saved' : 'Too short to save';
    setStatus(freshRun + '. The next run starts at your next kill.');
    render();
  }
  // the jump question: Leave it out (a trade) or Keep it (grinding, or selling to the shop)
  function answerJump(isTrade) {
    const j = session && session.meso && session.meso.jump;
    if (!j) return;
    if (isTrade) { GS().trade(session, j.amount, Date.now()); setStatus('Left out ' + signed(j.amount) + '. Mesos earned is just your grinding now.'); }
    else { GS().keepMesos(session); setStatus('Kept ' + signed(j.amount) + ' in mesos earned.'); }
    render();
  }
  // Leave out a trade by hand: which way and how much (165k, 1.5m); the boxes only exist while it's open
  function openTrade() {
    if (!going()) { setStatus('Start grinding first, then leave out a trade.'); return; }
    const dir = el('select', { id: 'g-tradedir', 'aria-label': 'Which way' }, el('option', { value: 'paid' }, 'I paid'), el('option', { value: 'got' }, 'I was paid'));
    const amt = el('input', { id: 'g-tradeamt', type: 'text', inputmode: 'decimal', placeholder: '165k', 'aria-label': 'How much' });
    const close = () => V.tradeBox.replaceChildren(el('button', { type: 'button', class: 'linkish', id: 'g-tradebtn', onclick: () => openTrade() }, 'Leave out a trade'));
    const go = () => {
      const v = parseMesos(amt.value);
      if (!(v > 0)) { setStatus('Type how much, like 165k or 1.5m.'); amt.focus(); return; }
      const amount = dir.value === 'paid' ? -Math.round(v) : Math.round(v);
      GS().trade(session, amount, Date.now());
      setStatus('Left out a trade of ' + signed(amount) + '. Mesos earned is just your grinding now.');
      close(); render();
    };
    amt.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') close(); });
    V.tradeBox.replaceChildren(dir, amt, el('button', { type: 'button', id: 'g-tradego', onclick: go }, 'Leave it out'),
      el('button', { type: 'button', class: 'linkish', onclick: close }, 'Cancel'));
    amt.focus();
  }
  // a row not to keep: one waiting its turn goes, one on its way now is deleted again when it lands (send), and the one kept here goes
  function forgetRow(id) {
    waiting.delete(id);
    if (sending && sending.id === id) landsDeleted.add(id);
    jset(KEY_LOCAL, jget(KEY_LOCAL, []).filter(r => r.id !== id));
  }
  // the run going closes by itself: 30 minutes by the clock since its last kill, asked at every reading, every second and as the
  // page loads. Its last save goes, Run keeps it on show until the next kill, and the panel rests on Home unless you're using it
  function closeDue(t) { if (session && GS().expire(session, t)) closeRun(); }
  function closeRun(stay) {
    if (session.drop) return dropRun();
    // another tab has carried this run on since this one last read it: that tab's is the whole run, so this copy's kills aren't sent
    const open = jget(KEY_OPEN, null), stale = !!open && open.id === session.id && open.lastKillT > session.lastKillT;
    const row = GS().toRow(session), kept = GS().keeps(session);
    if (kept) {
      save(true);
      row.owner = session.owner || undefined;
      jset(KEY_LAST, row); showLast();
      if (!stale) keepDrops();
    }
    session = null; store.set(KEY_OPEN, '');
    endAsk = null; freshRun = ''; st.notes = []; st.noted = {}; notesOpen = false; renderNotices();
    if (!stay && strip.dataset.sec === 'run' && !inUse()) goSec('home');
    render();
  }
  // the last run that closed, from this device: only the player whose it is sees it
  function showLast() {
    const row = jget(KEY_LAST, null);
    if (!row || (row.owner || null) !== me()) ended = null;
    else if (!ended || ended.id !== row.id) ended = GS().fromRow(row, eatCfg());
  }
  // a run that turned out to be a party quest's (session.drop): gone, the account's copy too
  function dropRun() {
    const id = session.id;
    forgetRow(id);
    session = null; store.set(KEY_OPEN, '');
    if (signedIn()) dropSaved(id).catch(() => { /* a short junk run stays in the list */ }).then(() => listSessions()); else listSessions();
    setStatus('Party quest. No run here, the next one starts with your first EXP after it.');
  }
  /* ----- the share. In the app it's Start: the app finds the game window itself (beforeStart), and the overlay opens with
     the share ----- */
  const LOST = 'Lost the game window. Press Start to try again.';
  // the site's line while a share starts; the first EXP line read clears it (frame)
  const WATCHING = 'Watching. Pick the Window tab and MapleStory if you haven\'t.';
  const capture = window.Reader.capture(shareArea, { el, prefix: 'g-', join: true, raw: true, limit: 0, keepWhenHidden: true, full: true, drop: false, every: FAST ? 125 : 500, fps: FAST ? 15 : 5, lightHands: FAST,
    // failed: the reader's own note when a share won't start would talk about pasting a screenshot, which the app hasn't
    copy: app ? { share: 'Start', stop: 'Stop', failed: LOST } : { share: 'Start', stop: 'Stop' },
    beforeStart: app ? findGame : null,
    onImage: frame, say: setStatus,
    onState: (state, why) => {
      // stopped: the player pressed Stop (not the game going away), which the one line says
      st.sharing = state === 'sharing'; st.stopped = !st.sharing && why === 'stop';
      if (window.track) window.track(st.sharing ? 'share_started' : 'share_ended', { why: st.sharing ? '' : String(why || ''), app: app ? 1 : 0 });
      if (st.sharing) startChecks();
      else {
        const stopped = going() ? 'Stopped. This session is kept, press Start to carry on.' : "Stopped. Press Start when you're ready.";
        if (app) setStatus(why === 'denied' || why === 'failed' ? LOST : stopped);
        // the app that opens to the panel: a share that won't start isn't tried again by itself, the big window comes up to say so
        if (AUTO && (why === 'denied' || why === 'failed')) { autoOff = true; app.showMain(); }
        else setStatus(why === 'denied' ? 'Sharing was turned down. Press Start to try again.' : stopped);
        save(true);   // before anything is drawn, so a drawing bug can't take the save with it
      }
      render();
      if (!st.sharing) return;
      if (app) { setStatus('Found MapleStory. Grind away, nothing to type.'); if (!overlay.win()) popOut(); return; }
      setStatus(WATCHING);
    } });
  // a browser that can't share a window (phones, old browsers) hides the button, so say why; Firefox and Safari share and
  // read right (tests/browsers.test.js) but have no frame reader, so a hidden tab may stop reading, and some have no pop-out
  // window, so they get a softer line that names the browser and links How it works' Not counting? question for it (a
  // friend's Firefox failed until he moved to Edge)
  if (!app) {
    const md = navigator.mediaDevices, ua = navigator.userAgent;
    const name = /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) && !/Chrom|CriOS|FxiOS|Edg|OPR\//.test(ua) ? 'Safari' : '';
    const lacks = [!window.documentPictureInPicture && 'can\'t pop out here', typeof MediaStreamTrackProcessor !== 'function' && 'may stop reading while this tab is hidden'].filter(Boolean);
    // Firefox and Zen show a shared game window as a frozen picture (checked 2026-12-21), a whole screen is fine
    const still = name === 'Firefox' ? 'Sharing just the game window shows a frozen picture here, so pick Entire Screen with the game full screen at 1920x1080 or bigger. ' : '';
    if (!(md && md.getDisplayMedia)) setStatus('This browser can\'t share a window. Use Chrome or Edge on a computer.');
    else if (typeof MediaStreamTrackProcessor !== 'function') status.replaceChildren((name ? 'You\'re on ' + name + ': ' : '') + 'Grind ' + lacks.join(', and it ') + '. ' + still, el('a', { href: '#how/browser' }, 'What to do'));
  }
  // before sharing, Start is the main button; once sharing it's Pop out, and Stop sits after where Start was
  for (const b of shareArea.querySelectorAll('button')) b.classList.add('k-btn');
  const shareBtn = shareArea.querySelector('#g-share'), shareWords = t => { shareBtn.lastChild.textContent = t; };
  if (shareBtn) { shareBtn.classList.add('key'); shareBtn.replaceChildren(el('i', { 'aria-hidden': 'true' }, lineIcon('pop')), el('span', {}, shareBtn.textContent)); }
  // an app older than this page can't start: the one line says to update it (renderHealth)
  if (appOld && shareBtn) shareBtn.disabled = true;
  if (app && typeof app.onClosing === 'function') app.onClosing(letGo);
  // Start in the app: the game window, found by the app. None: say so, and Start becomes Try again. One: that one. Several:
  // the player picks (Cancel starts nothing). The share starts once the app has it
  async function findGame() {
    if (appOld) return false;
    const notFound = () => { setStatus("Can't find MapleStory. Open the game, then press Try again."); if (shareBtn) shareWords('Try again'); return false; };
    let wins = [];
    try { wins = (await app.findGame()) || []; } catch (e) { /* the same as none */ }
    if (!wins.length) return notFound();
    if (shareBtn) shareWords('Start');
    setStatus('');
    if (wins.length > 1) app.showMain();   // the big window asks which one (it may be in the tray)
    const id = wins.length > 1 ? await choose(wins) : wins[0].id;
    if (id == null) return false;
    try { await app.pickGame(id); } catch (e) { return notFound(); }
    return true;
  }
  // which MapleStory window: a button for each (its picture and title) and Cancel, under Start until one is pressed
  function choose(wins) {
    return new Promise(res => {
      const pick = id => { box.remove(); res(id); };
      const box = el('div', { class: 'g-choose', id: 'g-choose' }, el('p', {}, 'Which MapleStory window?'),
        wins.map(w => el('button', { type: 'button', class: 'k-btn g-pick', onclick: () => pick(w.id) }, w.thumb ? el('img', { src: w.thumb, alt: '' }) : null, el('span', {}, w.title))),
        el('button', { type: 'button', class: 'k-btn', onclick: () => pick(null) }, 'Cancel'));
      shareArea.append(box);
    });
  }
  // one panel step 4 (spec 2026-12-12): an app that opens to the panel (app.panel, its big window in the tray) opens the panel at
  // once and starts reading by itself: it looks for the game every 3 seconds while nothing reads, never after Stop, and not
  // while the big window asks which game window. No game: the light says Waiting for MapleStory (st.waiting)
  const AUTO = !!app && app.panel === true && !appOld;
  let autoBusy = false, autoOff = false;
  function autoLook() {
    if (st.sharing || st.stopped || autoBusy || autoOff || document.getElementById('g-choose') || !shareBtn || shareBtn.hidden || shareBtn.disabled) return;
    autoBusy = true;
    Promise.resolve().then(() => app.findGame()).then(wins => {
      const was = st.waiting;
      st.waiting = !(wins && wins.length);
      if (!st.waiting) shareBtn.click();
      else if (!was) render();
    }).catch(() => {}).then(() => { autoBusy = false; });
  }
  if (AUTO) { setTimeout(() => { if (!overlay.win()) popOut(); autoLook(); }, 0); setInterval(autoLook, 3000); }

  /* ----- drawing ----- */
  // a bug in one of the cards or the panel stays out of the share (a throw from a frame stops it): it goes to the console, the
  // last one is kept for a Something off? report (report()), and the reading and the saving carry on
  let drawError = null;
  function guard(what, draw) {
    try { draw(); } catch (e) {
      const msg = what + ': ' + (e && e.message ? e.message : e);
      if (msg !== drawError) console.error('Grind: ' + what + " didn't draw", e);
      drawError = msg;
    }
  }
  function render() {
    const s = viewing || session;
    guard('the PQ section', () => renderSecPq());
    nowCard.el.classList.toggle('lit', going() && !viewing && st.sharing);   // the trail's dot: lime only while a run is going
    // what the session worked out on its own since the last draw: a trade left out that was really potions
    if (session) {
      if (st.eventsFor !== session.id) { st.eventsFor = session.id; st.eventsSeen = (session.events || []).length; }
      for (const e of (session.events || []).slice(st.eventsSeen)) {
        const pot = data.potions[e.id] ? plural(data.potions[e.id][0]) : 'potions';
        if (e.kind === 'trade-undone') setStatus('Those ' + fmt(-e.amount) + ' mesos were your ' + pot + ', so they count as potions now, at ' + fmt(e.price) + ' each.');
      }
      st.eventsSeen = (session.events || []).length;
      // a price the session learned (from the shop's meso box, or a trade that was potions) is kept as if it were tapped
      if (st.learnedFor !== session.id) { st.learnedFor = session.id; st.learnedSeen = (session.learned || []).length; }
      for (const x of (session.learned || []).slice(st.learnedSeen)) {
        prices[x.id] = x.price; jset(KEY_PRICES, prices);
        const pot = data.potions[x.id] ? data.potions[x.id][0] : 'Potion';
        if (!(session.events || []).some(e => e.kind === 'trade-undone' && e.id === x.id && e.price === x.price)) setStatus(pot + ' price set to ' + fmt(x.price) + ' from what you paid.');
      }
      st.learnedSeen = (session.learned || []).length;
    }
    syncSettings();
    viewBar.hidden = !viewing;
    if (viewing) V.viewing.textContent = 'Looking at ' + mapName(viewing.mapId) + ', ' + dateOf(viewing.t0);
    if (!editing) renderPots(s);
    renderHealth();
    showDetail();
    // while sharing, Pop out is the one to press, and the three steps under Share game window go
    popBtn.classList.toggle('key', st.sharing); snapBtn.hidden = !st.sharing; showPop();
    const share = shareArea.querySelector('#g-share');   // the reader's button; the main one until the game is shared
    if (share) share.classList.toggle('key', !st.sharing);
    renderBag();
    guard('the run summary', () => renderEndSum());
    if (!s) {
      V.res.hidden = true; V.resLoot.hidden = true; sCard.update(null);
      guard('the band', () => renderNow(null)); guard('the Party page', () => renderParty()); guard('the Now grinding card', () => renderCard()); guard('the pop-out panel', () => renderStrip());
      overlay.fit(); return;
    }
    const t = viewing ? s.tLast : Date.now(), o = GS().stats(s, t, perKill(s, mapOfNow(s))), R = GS().result(s, t);
    renderResult(s, R);
    guard('the session card', () => renderSessionCard(s, o, R));
    V.expHr.textContent = o.expHr != null ? fmtK(o.expHr) : '·';
    V.sub.textContent = (o.expMin != null ? fmt(o.expMin) + ' a minute · ' + o.pctHr.toFixed(2) + '% an hour' : 'Needs a few seconds of EXP first') + (partyLine(s, !!viewing) ? ' · ' + partyLine(s, !!viewing) : '');
    // Pace: the last 5 minutes is the number, and the rest (the last 10, and since Reset average) is its small line. A saved run has no pace
    const pace = viewing ? [] : paceParts(o);
    V.paceV.parentNode.hidden = !!viewing;
    arrowed(V.paceV, pace.length ? pace[0].value + (pace[0].vs ? ' ' : '') : '·'); if (pace.length && pace[0].vs) { V.paceV.append(' '); const a = el('span', { class: 'g-nvs ' + (pace[0].up ? 'up' : 'down') }); arrowed(a, pace[0].vs); V.paceV.append(a); }
    V.pace.textContent = pace.map((p, i) => ({ p, i })).filter(x => x.p.value !== '·').map(({ p, i }) => i ? p.value + ' ' + p.label + (p.extra ? ' · ' + p.extra : '') : p.label.toLowerCase()).join(', ');
    V.next.textContent = o.hrsToLevel != null ? fmtDur(o.hrsToLevel * 60) + ' to ' + ((s.level || 0) + 1) + ', at ' + timeOfDay(t + o.hrsToLevel * 3600000) : '';
    V.gain.textContent = fmt(o.exp) + ' · ' + o.pct.toFixed(2) + '%' + (o.deaths ? ' · ' + deathText(o) : '');
    // the clock runs only while the EXP bar is read; time left out for a pause says so, to square with a stopwatch, and
    // so does the time EXP an hour left out as idle (clockLine)
    V.time.textContent = fmtDur(o.mins);
    V.timeSub.textContent = [o.pausedMins >= 1 ? fmtDur(o.pausedMins) + ' left out' : '', clockLine(o)].filter(Boolean).join(' · ');
    V.kpm.textContent = o.kpm != null ? 'about ' + o.kpm.toFixed(1) : '·';
    V.pots.textContent = o.potUsed ? fmt(o.potUsed) + ' · ' + fmtK(o.potCost) : '·';
    V.costHr.textContent = o.costHr != null ? fmtK(o.costHr) : '·';
    V.per1.textContent = o.per1 != null ? fmtK(o.per1) : '·';
    V.level.textContent = s.level ? s.level + (s.last ? ' · ' + s.last.pct.toFixed(2) + '%' : '') : '·';
    const mains = mainPotions(s, o), main = mains[0] || null, second = mains[1] || null;
    V.perPotL.textContent = (main ? plural(main.name) : 'Potions') + ' per 1%';
    V.perPot.textContent = main && o.perPct[main.id] != null ? perFmt(o.perPct[main.id]) : '·';
    V.perPot2Row.hidden = !second;
    if (second) { V.perPot2L.textContent = plural(second.name) + ' per 1%'; V.perPot2.textContent = o.perPct[second.id] != null ? perFmt(o.perPct[second.id]) : '·'; }
    renderMesos(s, o, R);
    guard('the band', () => renderNow(s, o, mains, R));
    partyCompare.textContent = compareParty(s);
    guard('the Party page', () => renderParty(o));   // before the card, which tells the one window whether More offers it
    guard('the Now grinding card', () => renderCard());
    // all time follows the running session, so its Lemons never trail this session's line by a minute of saves
    if (!viewing && Date.now() - lifeAt > 5000) renderLife();
    // the panel follows the live run, whatever the page is looking at: its own numbers when that isn't the page's run
    guard('the pop-out panel', () => {
      const ps = stripSession(), po = ps === s ? o : ps ? GS().stats(ps, Date.now(), perKill(ps, mapOfNow(ps))) : null;
      renderStrip(po, ps === s ? mains : ps ? mainPotions(ps, po) : []);
    });
    overlay.fit();
    renderWhole(s);
    V.numFoot.hidden = !(V.mesos.textContent || mapNote.textContent || partyCompare.textContent) && V.tradeBox.hidden;
  }
  // the session card: this run against your other runs at the map (GrindSession.standing), EXP an hour first, then mesos an
  // hour from the result card, then the main potion per 1%. Under 10 minutes a number doesn't rank (null)
  function renderSessionCard(s, o, R) {
    const mapOf = s.mapId || mapId, base = { mapId: mapOf, exceptId: s.id };
    const main = mainPotions(s, o)[0];
    const potIds = main ? (LEMON_IDS.includes(+main.id) ? LEMON_IDS : MEAT_IDS.includes(+main.id) ? MEAT_IDS : [+main.id]) : [];
    const used = ids => ids.reduce((a, id) => a + usedOf(s, id), 0), lastLine = (k, n) => eatLines(k, { n }).slice(-1)[0];
    const potUsed = main ? used(potIds) : 0;
    const gs = GS();
    sCard.update(gs ? window.GrindCard.model({
      live: !viewing, map: mapOf ? panelMap(mapOf) : '', mins: o.mins, gained: o.exp, levelFrom: s.levelStart, levelTo: s.level,
      exp: gs.standing(lastRows, Object.assign({ metric: 'expHr', value: o.expMins >= 10 && o.expHr > 0 ? o.expHr : null }, base)),
      mesos: gs.standing(lastRows, Object.assign({ metric: 'mesosHr', mode: R.mode, value: R.window && R.window.mins >= 10 && R.perHr != null ? R.perHr : null }, base)),
      verdict: R.verdict || null, about: R.sure === 'rough',
      pot: main ? gs.standing(lastRows, Object.assign({ metric: 'potPer1', potIds, value: o.pct >= 1 && o.mins >= 10 && potUsed > 0 ? potUsed / o.pct : null }, base)) : null,
      potName: main ? plural(main.name) : null,
      lemon: { n: used(LEMON_IDS), quip: lastLine('lemon', used(LEMON_IDS)) }, meat: { n: used(MEAT_IDS), quip: lastLine('meat', used(MEAT_IDS)) },
      minutes: s.minutes, fmtK, fmtDur, fmtPer: perFmt }) : null);
  }
  // the card's pace line: EXP an hour over the last 5 and 10 minutes and since Reset average, each against the session's
  // average (differences under 2% get no arrow)
  function paceParts(o) {
    const vs = r => {
      if (!r || r.expHr == null || !o.expHr) return null;
      const d = r.expHr / o.expHr - 1;
      return Math.abs(d) < 0.02 ? null : { up: d > 0, text: (d > 0 ? '▲' : '▼') + Math.round(Math.abs(d) * 100) + '%' };
    };
    const part = (label, r) => { const v = vs(r); return { label, value: r && r.expHr != null ? fmtK(r.expHr) : '·', vs: v && v.text, up: v && v.up }; };
    const parts = [part('Last 5 min', o.pace && o.pace[5]), part('last 10 min', o.pace && o.pace[10])];
    return parts;
  }
  // the two potions that matter most (Lemons for MP and Meat for HP): live, the ones whose clocks run out first; then, or
  // on a saved session, the ones drunk most for each 1%
  function mainPotions(s, o) {
    const ids = s === viewing ? [] : GS().countdowns(s, Date.now()).map(c => String(c.id));
    for (const id of Object.keys(o.perPct).sort((a, b) => o.perPct[b] - o.perPct[a])) if (!ids.includes(id)) ids.push(id);
    return ids.slice(0, 2).map(id => {
      const sl = Object.values(s.slots).concat(s.retired || []).find(x => String(x.id) === id);
      return { id, name: sl ? sl.name : data.potions[id] ? data.potions[id][0] : 'Potion' };
    });
  }

  /* ----- is it reading everything: the lantern and checks, and the one thing to do (on the card, and under
     the pop out's tiles) ----- */
  const BAG_COUNTED_MS = 3000;
  // the pickup lines carry the mesos and, with Count my loot on, the loot, unless 5 minutes of kills went by with no line read
  // (every kill prints one, so this window size isn't read): then Profit is the bag's (GrindSession.roughOf) and it's asked for
  function linesLead() { return LINES_LEAD && !GS().linesDead(session); }
  function renderHealth() {
    const s = session;
    // the bag's opening, in a live run with Count my loot on only; once Bag counted was said for its 3 seconds it's over
    const savedRun = !endView() && !!stripView();   // between runs the light is live
    const opening = lootOn && !savedRun ? GS().bagOpening(s) : null;
    const bagNow = opening && !(opening.countedT != null && Date.now() - opening.countedT >= BAG_COUNTED_MS) ? opening : null;
    const pq = pqHere() || pqTop() ? pqDoing() : null;
    const h = lastHealth = health({ t: Date.now(), pq, app: !!app, waiting: !!st.waiting, sharing: st.sharing, stopped: !!st.stopped, hasSession: going(), noGame: !st.reads && (st.noLine || 0) >= NO_GAME_TICKS, exp: st.h.exp, level: st.h.level, levelNow: st.level,
      size: st.h.size, counts: st.h.counts, potNone: st.potNone, potCount: st.potCount, slotsHidden: !!st.slotsHidden, killed: !!s && (s.gainExp > 0 || s.gainPct > 0), idle: !!s && GS().idleNow(s), cut: !!(s && s.cut && s.cut.n >= 3) || !!(held && held.cut >= 3), jump: s && s.meso && s.meso.jump && !linesLead() && !pq ? s.meso.jump : null,
      meso: { at: s && s.meso && s.meso.last ? s.meso.last.t : null, unclear: !!(st.mesoOpen && st.mesoUnclear && !st.mesoGot) },
      loot: { on: lootOn, pictures: lootReady, started: !!(s && s.bag && s.bag.startT), lead: linesLead(), quiet: GS().linesQuiet(s), bagOpen: !!bagNow } });
    // the pill over the buttons goes by what the core numbers need (mesos only ever ask)
    const core = (pq ? ['exp', 'level'] : ['exp', 'level', 'potions']).map(k => h.checks[k].state);
    const ps = h.nudge.state === 'idle' ? 'idle' : core.includes('bad') ? 'bad' : h.nudge.state === 'rest' ? 'rest' : core.every(x => x === 'ok') ? 'ok' : 'wait';
    V.pill.className = 'k-lamp g-pill ' + ps + (ps === 'idle' ? ' off' : '');
    // its words are the light's (the pop out says the same), with the level once it's read
    // the bag's three lights and Bag counted: only beside a green light that says Reading your bag (red, and amber that needs
    // something else, win). A tab read in full stays lime, in a later opening too. Per opening: Bag counted is said once, for 3 seconds, then the words and the lights go
    const open = h.nudge.bag ? bagNow : null, counted = !!open && open.countedT != null;
    const short = counted ? 'Bag counted' : h.nudge.short;
    const pillText = short + (ps !== 'idle' && ps !== 'bad' && st.level ? ' · Lv ' + st.level : '');
    // written only when it changes: the pill is a live region, and this runs on every frame
    if (V.pillText.textContent !== pillText) V.pillText.textContent = pillText;
    // the one thing to do, only when there is one (a saved session being looked at isn't live); a check that matters failing is
    // the problem line instead, with Find my game again at its end
    const problem = h.nudge.state === 'bad' && !appOld;
    // in the app the overlay's light and tab lights ask for the bag, so the main window's amber line only does while it's closed
    // (2026-11-25), or Always on top is off and it can be out of sight behind the game
    const bagAsk = !!h.nudge.flip || h.nudge.short === 'Open your bag';
    V.nudge.hidden = !!viewing || problem || h.nudge.state === 'ok' || h.nudge.short === 'Ready to grind' || (h.nudge.state === 'idle' && !s) || (!!appView && bagAsk && !!overlay.win() && prefs.onTop);
    V.problem.hidden = !!viewing || !problem;
    // the problem line says what to do now, so the share's Watching line goes (and the page keeps its height)
    if (!V.problem.hidden && status.textContent === WATCHING) setStatus('');
    if (V.problemText.textContent !== h.nudge.text) V.problemText.textContent = h.nudge.text;
    reshareBtn.hidden = !h.nudge.reshare; refindBtn.hidden = !!h.nudge.reshare;
    if (problem && window.track && window.__prob !== h.nudge.text) { window.__prob = h.nudge.text; window.track('reading_problem', { text: String(h.nudge.text).slice(0, 60), app: app ? 1 : 0 }); }
    V.nudge.className = 'g-nudge ' + h.nudge.state; V.nudge.textContent = h.nudge.text;   // the lantern and the band carry the state, so no sign here
    // an app older than this page: that comes first, with where to get the new one
    if (appOld) {
      V.nudge.hidden = false; V.nudge.className = 'g-nudge bad';
      V.nudge.replaceChildren('This page needs a newer app. ', el('a', { href: deps.appDownload || RELEASES, target: '_blank', rel: 'noopener' }, 'Update the app'));
    }
    drawAsk();
  }
  // the pop out's light and the Needs you tab (spec 2026-12-16-needs-you), from the last health: after every reading, and every second for
  // the waits (askNext). Live only; a saved run being looked at is grey and asks nothing
  let askQ = null, askRun = null, askSays = '', askT = null;
  function drawAsk(notNow) {
    const h = lastHealth, s = session, now = Date.now();
    if (!h) return;
    const savedRun = !endView() && !!stripView();
    // Not now lasts until the run is another one (the one that starts after it was pressed in no run is still this one)
    if (notNow && !s) askRun = null;
    if (s && askRun !== s.id) { if (askRun && askQ) askQ = { ...askQ, off: {} }; askRun = s.id; }
    askQ = askNext(askQ, savedRun ? { asks: [] } : h, now, notNow);
    const up = askQ.up, done = !!askQ.done;
    clearTimeout(askT);
    if (done) askT = setTimeout(() => guard('the Needs you tab', drawAsk), ASK_DONE - (now - askQ.done.t) + 20);
    // the light: Needs you while the tab is up, but a flip or a look under way keeps its own words (busy)
    const opening = lootOn && !savedRun ? GS().bagOpening(s) : null, bagNow = h.steady.bag && opening && !(opening.countedT != null && now - opening.countedT >= BAG_COUNTED_MS) ? opening : null;
    const need = !!up && !up.busy, counted = !!bagNow && bagNow.countedT != null;
    const inPq = !!pqHere(), said = savedRun ? { lamp: 'idle', word: 'Saved run', moment: null } : talk.next({ h, up, sees: !!st.sharing, place: popOpenNow && strip.dataset.sec === 'prices' ? 'Looking up prices' : '', pqTab: !!pqTop(), inPq,
      lastKillT: s ? s.lastKillT : null, map: st.mapOk && st.mapHere != null ? { id: +st.mapHere, name: shortMap(st.mapHere) } : null, hasRun: id => lastRows.some(r => +r.map_id === +id), listed: rowsFor === me(), lastRunT: lastRows.reduce((a, r) => Math.max(a, Date.parse(r.started_at) || 0), 0) || null,
      owner: me(), eaten: eatenAll(), finds, counted, voice: { playful, name: deps.saidName ? deps.saidName() : null } }, now);
    finds = [];
    if (!savedRun) { const kept = JSON.stringify(talk.kept); if (kept !== keptWas) { keptWas = kept; store.set(KEY_LIGHT, kept); } }
    const { lamp, word, moment } = said;
    const tabs = savedRun ? null : need ? up.kind === 'flip' ? bagTabStates(s && s.bag) : null : bagNow ? bagNow.tabs : null;
    // the line and the Bar are tight: the ask is in the line, and Grinding is the wheel alone
    const quiet = look() !== 'tile' && !moment && (need || word === 'Grinding');
    SP.light.set({ mood: lamp, lit: Math.floor((eatenAll() || 0) % 1000 / 100), ticks: said.ticks || 0, sparks: said.sparks || 0 });
    // drawn again only when what it says changes: this runs on every frame, and the light is a live region
    const lampKey = [lamp, word, moment, quiet].join('|') + (tabs ? tabs.map(x => x.tab + x.state).join() : '');
    if (SP.lampSays !== lampKey) {
      SP.lampSays = lampKey;
      SP.lamp.className = 'g-lamp ' + lamp + (quiet ? ' quiet' : ''); strip.dataset.lamp = lamp;
      // a moment is said in the steady word's place, which screen readers keep: the light is a live region
      const shown = moment || word;
      put(SP.lampT, word); put(SP.lampN, moment || ''); show(SP.lampN, !!moment);
      if (shown !== shownWas && shownWas && !quiet) fadeIn(SP.lampT.parentNode);
      shownWas = shown;
      SP.lamp.title = /^(Ready to grind|Grinding)$/.test(word) ? word + '. Reads your game about every second' : lamp === 'ok' && word === h.steady.short && (inPq || pqTop()) ? h.steady.text : '';
      SP.lampF.hidden = !tabs;
      SP.lampF.replaceChildren(...(tabs || []).map(({ tab, state }) => { const says = tab + (state === 'done' ? ': seen' : state === 'fix' ? ': scroll to its top and bottom' : ': not seen yet');
        return el('b', { class: state, title: says, 'aria-label': says }, el('i', { 'aria-hidden': 'true' }), el('span', {}, tab)); }));
    }
    // the tab (a line on the Bar), redrawn only when what it says changes, so a button keeps its press; the window fits as it comes, changes and goes
    const key = up ? [up.kind, up.state, up.title, up.why, up.find].join('|') : done ? 'done' : '';
    if (key === askSays) return;
    askSays = key;
    const b = (words, go, cls) => el('button', { type: 'button', class: cls || '', onclick: go }, words);
    SP.l3.className = 'g-l3 g-alert ' + (up ? up.state + (up.kind === 'jump' ? ' ask' : '') : 'done');
    SP.l3.replaceChildren(...(up ? [el('b', {}, up.title), el('span', { class: 'g-why' }, up.why),
      up.kind === 'jump' ? el('span', { class: 'g-l3b' }, ...(h.jump > 0 ? [0, 1] : [1, 0]).map(x => x ? b('Leave it out', () => answerJump(true)) : b('Keep it', () => answerJump(false), 'g-keep')))
        : up.find ? b('Find my game again', () => refind()) : up.fixed ? null : b('Not now', () => drawAsk(up.kind), 'g-notnow')].filter(Boolean) : done ? [el('b', {}, 'Got it')] : []));
    SP.l3.hidden = !key;
    overlay.fit();
  }

  // what was just found, for the light (GrindLight.talk): one frame's are weighed together, right after it
  let finds = [], shownWas = '';
  function found(f) { finds.push(f); if (finds.length === 1) setTimeout(() => guard('the light', drawAsk), 0); }
  // the light's word comes in over 0.2 seconds, in 5 steps (a smooth one redraws the overlay every frame)
  function fadeIn(e) {
    try { if (!e.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'steps(5)' }); } catch { /* it just changes */ }
  }
  // Playful lines (Settings): the light's little cheers. Off, a moment says it plainly
  const KEY_LIGHT = 'grind.light', KEY_PLAYFUL = 'grind.playful', talk = window.GrindLight.talk(jget(KEY_LIGHT, null));
  SP.light = window.GrindLight.wheel(SP.wheel);
  let playful = store.get(KEY_PLAYFUL) !== '0', keptWas = JSON.stringify(talk.kept);
  function setPlayful(on) { playful = on; store.set(KEY_PLAYFUL, on ? '' : '0'); syncSettings(); }
  // potions and food in all your runs and this one, for the wheel's slices and the stamps. null until your runs are here
  let eatenMemo = {};
  function eatenAll() {
    if (rowsFor !== me()) return null;
    const id = session ? session.id : null;
    if (eatenMemo.rows !== lastRows || eatenMemo.id !== id) eatenMemo = { rows: lastRows, id, n: lastRows.reduce((a, r) => r.id === id ? a : (r.potions || []).reduce((b, p) => b + (p.used || 0), a), 0) };
    return eatenMemo.n + (session ? Object.values(drunkOf(session)).reduce((a, n) => a + n, 0) : 0);
  }

  /* ----- the pop out panel ----- */
  // the run the panel shows, decided here alone: a saved run only while nothing is being shared (a pop-out of a stopped
  // share can show one), else the running one, or none yet (dots)
  // between runs the panel keeps the last one on show, shared or not
  // (not in a party quest in Tile: How it went would cover the PQ section)
  function endView() { return going() || (look() === 'tile' && pqHere()) ? null : ended; }   // a declaration: it's asked before this line runs
  // it takes the panel's numbers in Run and while the panel is folded; on Tile's other tabs it stays out of the way
  function endShown() { return !!endView() && (look() !== 'tile' || !popOpenNow || strip.dataset.sec === 'run'); }
  // the top of the panel is the party quests' (Rimmah, 2026-12-15: PQ EXP/hr, the last PQ's time, PQs/hr) while the PQ section shows,
  // and closed too while you're in one: the streak's pace, or null for the run's numbers
  const pqTop = () => look() === 'tile' && strip.dataset.sec === 'pq' && (popOpenNow || pqHere()) ? GS().pqPace(streak) || {} : null;
  // and in the bonus stage that stage's own: { s, map, ms }, or null
  const bonusTop = () => pqHere() && pqTop() ? GS().pqBonus(streak) : null;
  const stripView = () => endView() || (st.sharing ? null : viewing);
  const stripSession = () => stripView() || session;
  // the panel writes only what changed, so a frame costs nothing and nothing restarts an animation
  const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
  const show = (e, on) => { if (e.hidden === !!on) e.hidden = !on; };
  const attr = (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v); };
  const hoverText = (e, text) => { if (e.title !== text) e.title = text; };
  const picTo = (img, pic, alt) => { if (pic && img.getAttribute('src') !== pic) img.src = pic; show(img, !!pic); if (img.alt !== alt) img.alt = alt; };
  // EXP an hour's window in the pop-out: always the last 5 minutes, the run's rate until 5 minutes exist (expPick).
  // no run yet: the panel waits with dots
  const NO_RUN = { exp: 0, pct: 0, mins: 0, expHr: null, pace: {}, markT: null, since: null, mesosEarned: null, profit: null, mesoLooks: 0, per1: null, hrsToLevel: null, expToLevel: null, deaths: 0 };
  function renderStrip(stats, mains = []) {
    const s = stripSession(), saved = !!stripView(), now = Date.now(), o = stats || (s ? GS().stats(s, s.tLast, perKill(s, mapOfNow(s))) : NO_RUN);   // nothing being read: the last session has its own
    // the last run's view: Kills, Level in, Profit and the potions step aside for the rating, Mesos an hour and If you sold everything
    const isEnd = endShown(), endChanged = (strip.dataset.ended === '1') !== isEnd;
    if (endChanged) { strip.dataset.ended = isEnd ? '1' : ''; }
    const inB = bonusTop(), top = inB ? null : pqTop(), topOn = inB ? 'bonus' : top ? '1' : '';
    if ((strip.dataset.pqtop || '') !== topOn) { strip.dataset.pqtop = topOn; overlay.fit(); }
    // a saved session has no live clock, and its counts are where it stopped: no countdowns and no counts for it; retired
    // slots are marked so a stale count never shows
    const slots = !s ? [] : Object.values(s.slots).map(sl => saved ? Object.assign({}, sl, { count: null }) : sl)
      .concat((s.retired || []).map(r => Object.assign({}, r, { retired: true })));
    SP.tiles = potionTiles(slots, s && !saved ? GS().countdowns(s, now) : [], (SP.tiles || []).filter(Boolean).map(x => x.key), now, !!saved);
    SP.main = mains[0] || null;   // the waiting tile shows the main potion's picture
    // one potion tile or two: the window takes that count's size when it can, and the panel fits it either way
    const n = SP.tiles.length;
    if (potCount() !== n) {
      strip.dataset.pots = String(n);
      if (n === 2) SP.pots[0].box.after(SP.pots[1].box); else SP.pots[1].box.remove();
      overlay.fit();
    }
    SP.hrs = saved || !st.sharing ? null : o.hrsToLevel;   // the mushroom's level up line, kept for the clocks' ticks between reads (none once the share stops)
    renderClocks(now);
    const ep = inB ? renderExp(inB.s, GS().stats(inB.s, now), false, now, null) : renderExp(s, o, saved, now, top);
    const minus = v => v < 0 ? '−' : '';
    const P = s ? GS().profitOf(s, saved ? s.tLast : now) : null;
    if (P && saved) P.soon = null;   // a saved run's hourly number keeps its 10 minutes
    renderMeso(P, top);
    renderMoney(s);
    // the app window's bar: the run's length beside the light and Profit an hour, the pop-out's own number (a saved run's come from endedOf)
    const po = s && !saved ? partyOf(s, o) : null;
    if (appView && !saved) appView.live({ len: s ? spotsWords(GS().spotsOf(s), o.mins) || fmtDur(o.mins) : '', mins: s ? o.mins : 0, profit: !s ? '' : hrText(P), tone: !s || !hrOf(P) ? '' : hrOf(P) > 0 ? 'pos' : 'neg', party: po });
    panelLoot(s, saved);
    renderSecParty(po, o); renderPartyFold(po);
    // Kills a minute (opened): EXP an hour's number, over the EXP of each kill of yours (GrindSession.expPerKill). No map known, or party lines that can't say: a dot. A saved run has no window
    const avg = s ? perKill(s, mapOfNow(s)) : null, five = ep.win === '5' && o.pace[5],   // (in a bonus stage ep is the stage's, and the run can be younger than 5 minutes)
      kp = !saved && s ? killsPerMin(five ? five.earnHr : o.earnHr, perKill(s, mapOfNow(s), five ? 5 : null)) : null;
    show(SP.killsBox, !saved && !isEnd);
    put(SP.kills, kp ? fmtKills(kp.perMin) : '·');
    put(SP.killsSub, kp ? '1 every ' + (kp.every < 100 ? Math.max(1, Math.round(kp.every)) + ' s' : Math.round(kp.every / 60) + ' min') : '');
    hoverText(SP.killsBox, SP.killsSub.textContent ? 'A kill ' + SP.killsSub.textContent.replace(/^1 /, '') : '');   // Tile and Bar hide the small line (round 7)
    // opened: kills so far (EXP gained over the same average), and the town trips once there has been one
    put(SP.ksf, s && avg && o.exp + (o.lostExp || 0) > 0 ? fmt(Math.round((o.exp + (o.lostExp || 0)) / avg)) : '·');
    put(SP.ksfSub, s && avg ? fmt(Math.round(avg)) + ' EXP a kill here' : '');
    const tw = s && !saved ? GS().townOf(s, now) : null;
    show(SP.town, !!tw && tw.trips > 0);
    put(SP.town, tw && tw.trips > 0 ? fmtDur(tw.ms / 60000) + ', ' + tw.trips + (tw.trips === 1 ? ' trip' : ' trips') : '');
    put(SP.gain, s ? fmtK(o.exp) : '·');
    put(SP.gainSub, !s ? '' : minus(o.pct) + Math.abs(o.pct).toFixed(1) + '%' + (o.deaths ? ' · ' + o.deaths + ' death' + (o.deaths > 1 ? 's' : '') : s.level ? ' of Lv ' + s.level : ''));
    hoverText(SP.gainBox, o.deaths ? deathText(o) : '');
    renderPer(s, o, saved);
    // the next level, live only
    show(SP.lvBox, !!top || (!saved && !isEnd));
    put(SP.lvL, top ? (top.avgOf === 'finish' ? 'Finish to finish' : 'Last PQ') : s && s.level ? 'to Lv ' + (s.level + 1) : 'to level');
    put(SP.lv, top ? (top.lastMs != null ? clock(top.lastMs / 1000) : '·') : !saved && o.hrsToLevel != null ? fmtDur(o.hrsToLevel * 60) : '·');
    put(SP.lvSub, top ? (top.avgN > 1 ? 'last 2: ' + clock(top.avg2 / 1000) + (top.avgN > 2 ? ' · last ' + top.avgN + ': ' + clock(top.avgMs / 1000) : '') : '') : !saved && o.hrsToLevel != null && o.expToLevel != null ? fmtK(o.expToLevel) + ' to go' : '');
    hoverText(SP.lvBox, !top && SP.lvSub.textContent ? SP.lvSub.textContent.replace(/ to go$/, ' EXP to go') : '');
    // the spare slot's joke line is gone since round 9: Tile puts Profit beside a lone potion instead
    show(SP.quip, false);
    show(SP.profitBox, !isEnd);
    if (inB) {
      const g = inB.s, p = Math.max(0, g.gainPct);
      put(SP.lvL, fmtK(Math.max(0, g.gainExp)) + ' this bonus'); put(SP.lv, '+' + (p > 0 && p < 0.1 ? p.toFixed(2) : p.toFixed(1)) + '%'); put(SP.lvSub, ''); hoverText(SP.lvBox, 'Of the level you had then');
      put(SP.profitL, 'Time in here'); put(SP.profit, clock(inB.ms / 1000)); attr(SP.profit, 'class', 'g-kn'); put(SP.profitSub, '');
    }
    renderEnded(isEnd ? stats : null);
    if (endChanged) overlay.fit();
  }
  // Party, Run's sub tab beside Now: there in any party. The party's line against solo (drawParty) on top, then the members two a row
  // (personRows) once the list is read. Now keeps its one line (renderPartyFold)
  let sPartyKey = null;
  function renderSecParty(po, o) {
    const was = SP.subB.party.hidden, people = po ? personRows() : null;
    SP.subB.party.hidden = !po;
    if (!po && strip.dataset.sub === 'party') setSub('now');
    PT.on = !!po; PT.hr = !po ? null : o.pace && o.pace[5] && o.pace[5].expHr != null ? o.pace[5].expHr : o.expHr;
    PT.levels = people && people.levels; PT.lights = people && people.lights;
    seeParty();
    const key = people ? people.key : null;
    if (key !== sPartyKey) { sPartyKey = key; SP.sPartyM.replaceChildren(...(people ? people.els() : [])); }
    if (was !== !po || (people && people.grew)) overlay.fit();
  }
  // The party's line (spec 2026-12-19): your EXP in this party against solo, a point every 5 seconds (GrindSession.partyVs, partyWhy, partyCurve).
  // One block: in the Party sub tab, half as high in the small panel, its number and a small graph on the line. Drawn from the panel's own second
  // and only while it can be seen. A new point slides the line in under the dot over those 5 seconds: both are transforms the browser moves
  // by itself, in the same 20 steps, so the dot stays on the line and never moves across
  const PT = { on: false, hr: null, levels: null, lights: null, t: null, s: null, says: '', moves: [] };
  const PARTY_SAYS = { well: 'Party is doing well', even: 'About even', slack: 'Party is slacking' };
  const PARTY_WHY = { share: ["Someone isn't sharing EXP", 'Check their map and level'], all: ['Everyone slowed down', 'Try another channel or map'], party: ['Party kills dropped', 'Is someone away or stuck?'],
    heavy: ['A high level takes a big cut', 'They should kill the most'], few: ['Not enough party kills', 'Spread out, a platform each'] };
  // whether the small panel and the line have the block. The site's window can't grow without a press, so there it waits for one (pressed)
  function seeParty(pressed) {
    const on = PT.on ? '1' : '';
    if ((strip.dataset.party || '') === on || (on && !ROOMY && !pressed && !popOpenNow)) return;
    strip.dataset.party = on; overlay.fit();
  }
  const partyStill = () => { PT.moves.forEach(a => a.cancel()); PT.moves = []; };
  function drawParty(now) {
    if (!PT.on || !SP.pty.getClientRects().length || strip.ownerDocument.hidden) { if (PT.moves.length) partyStill(); return; }
    const s = session, V = s ? GS().partyVs(s, now) : null, t = V ? V.t : 0;
    if (PT.t === t && PT.s === s) return;
    if (PT.s === s && PT.moves.some(a => a.playState === 'running')) return;   // the next point waits for this one to be in (onfinish), or the dot would jump
    PT.t = t; PT.s = s;
    const why = V ? PARTY_WHY[GS().partyWhy(s, PT.levels, PT.lights, mapOfNow(s), now)] || null : null, C = V ? GS().partyCurve(V.pts) : null;
    const vs = !V ? '·' : (V.v < 0 ? '−' : '+') + Math.round(Math.abs(V.v) * 100) + '%';
    attr(SP.pty, 'class', 'g-pty ' + (V ? V.state : 'wait'));
    put(SP.ptyW, V ? PARTY_SAYS[V.state] : 'Party or solo'); put(SP.ptyN, vs);
    if (why) { put(SP.ptyWhy, why[0]); put(SP.ptyTip, why[1]); } else if (!V) { put(SP.ptyWhy, 'After 20 party kills'); put(SP.ptyTip, ''); }
    hoverText(SP.pty, look() === 'bar' ? [SP.ptyW.textContent].concat(why || []).join(' · ') : '');
    const says = !V ? 'wait' : why ? 'why' : ''; if (says !== PT.says) { PT.says = says; overlay.fit(); }
    attr(SP.ptyG, 'data-drawn', C ? '1' : '0');
    partyStill();
    if (!C) return;
    put(SP.ptySolo, 'Solo' + (PT.hr > 0 ? ' ' + fmtK(PT.hr / (1 + V.v)) : ''));
    attr(SP.ptyS, 'viewBox', [C.from, 3, 1210, 100].join(' ')); attr(SP.ptyA, 'd', C.area); attr(SP.ptyL, 'd', C.d);
    const n = C.dot.length - 1, end = 'translateX(-' + 100 / 121 + '%)', at = y => 'translateY(' + y + '%)';
    SP.ptyM.style.transform = end; SP.ptyD.style.transform = at(C.dot[n]);
    const w = strip.ownerDocument.defaultView;
    if (now - t >= 10000 || (w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    PT.moves = [SP.ptyM.animate([{ transform: 'none' }, { transform: end }], { duration: 4900, easing: 'steps(' + n + ')' }),
      SP.ptyD.animate(C.dot.map(y => ({ transform: at(y), easing: 'step-end' })), { duration: 4900 })];
    PT.moves[1].onfinish = () => guard('the party line', () => drawParty(Date.now()));
  }
  // the party in Run (spec 2026-12-15-self-running-sessions), only in a party: how it goes against your usual here, its share until there
  // is one. Opened, its share over the session, then what it brings an hour beside what your own kills bring
  let powerKeyRun = null, partyFoldOf = null;
  function renderPartyFold(po) {
    partyFoldOf = po;
    const come = showFold('power', !!po), was = powerKeyRun;
    const key = po && JSON.stringify([po.run, runOpen.power, runOpen.power && partyShares(session).pts]);
    if (po && key !== powerKeyRun) {
      powerKeyRun = key;
      const { head, tone: c, rows } = po.run, S = partyShares(session), drawn = S.pts.length >= 2;
      arrowed(SP.powerT, head); attr(SP.powerT, 'class', 'g-kn' + (c ? ' ' + c : ''));
      SP.powerL.replaceChildren(...(!runOpen.power ? [] : [drawn ? el('span', { class: 'g-sharel', title: "The party's share of your EXP over this session, a point a minute" }, lineSvg('0 0 300 40', P => P.setAttribute('d', GS().smoothPath(S.pts, 300, 40, 0, S.top).d))) : null,
        ...rows.map(foldRow)].filter(Boolean)));
    }
    if (come || (po && was !== key && runOpen.power)) overlay.fit();
  }

  /* ----- By person (spec 2026-12-13-by-person): one row a party member in the Party section ----- */
  // In a party (a bonus line in the last 2 minutes) the party list is read every few ticks: who is in it, each name as a
  // picture (MapleScreen.readPartyList, never read as text), yours told by the name on the status bar. While some member's
  // level isn't known the Party window is looked for too, and its rows (job, level) go to members by their name pictures,
  // since the window and the list order them differently. Who is counted is worked out from your EXP lines alone
  // (GrindSession.countedNow). Name pictures live here for the run only: never saved, never sent. Off in Settings: no rows,
  // no quiet line, and neither reader runs.
  const KEY_PERSON = 'grind.byPerson', PERSON_EVERY = 4, WIN_EVERY = 6, HINT_MS = 60000, SAME = 0.55, PARTY_MS = 120000;
  let byPerson = store.get(KEY_PERSON) !== '0';
  // members: [{ ink, pic, level, job }] in the list's order; me: your index in it (-1 not found); hint: when the quiet line
  // went up (null for none); hinted: it went up already for this party; recheck: levels may be stale, look at the window again
  // staleKey: the levels the stale line last went up for (once for them); shown: rows drawn last, to refit the window when it changes
  const BP = { members: [], me: -1, myInk: null, at: 0, winAt: 0, hint: null, hinted: false, recheck: false, staleKey: '', shown: 0 };
  // the Party window is wanted: for a minute, or until it was read
  const partyHint = now => { if (BP.hint != null && now - BP.hint > HINT_MS) BP.hint = null; return BP.hint != null; };
  function setByPerson(on) { byPerson = on; store.set(KEY_PERSON, on ? '' : '0'); if (!on) Object.assign(BP, { members: [], me: -1, hint: null, hinted: false }); render(); syncSettings(); }
  // pairs of (a, b) by name, best first, each used once, at least SAME
  function pairNames(as, bs) {
    const S = MS(), all = [];
    as.forEach((a, i) => bs.forEach((b, j) => { const v = S.sameName(a, b); if (v >= SAME) all.push([v, i, j]); }));
    const out = new Map(), usedB = new Set();
    for (const [, i, j] of all.sort((p, q) => q[0] - p[0])) if (!out.has(i) && !usedB.has(j)) { out.set(i, j); usedB.add(j); }
    return out;
  }
  // the list as just read (one name ink a row) laid over the members known: a row keeps its member by name. The list is
  // see-through, so a monster walking behind a name makes that row read as nobody for a moment: with the list the same
  // length, such a row keeps the member (and level) it had, and only MISS_MAX reads in a row make it somebody new. You
  // stay where you were found last while that member is still in the list
  const MISS_MAX = 3;
  function seeList(inks) {
    const S = MS(), keep = pairNames(inks, BP.members.map(m => m.ink)), same = inks.length === BP.members.length, taken = new Set(keep.values()), meWas = BP.members[BP.me];
    if (keep.size < BP.members.length / 2) BP.hinted = false;   // most of the list is new: a new party, its quiet line once more
    BP.members = inks.map((ink, i) => {
      if (keep.has(i)) return Object.assign(BP.members[keep.get(i)], { ink, miss: 0 });
      const old = same && !taken.has(i) && keep.size >= inks.length / 2 ? BP.members[i] : null;
      if (old && (old.miss = (old.miss || 0) + 1) <= MISS_MAX) return old;
      return { ink, pic: S.inkPic(ink), level: null, job: null };
    });
    const me = pairNames([BP.myInk], BP.members.map(m => m.ink));
    BP.me = me.has(0) ? me.get(0) : BP.members.indexOf(meWas);
  }
  function readPerson(src, S) {
    const run = partyRun(), K = run && run.kills;
    if (!byPerson || !st.m || !st.line || !K || K.lastBonusT == null || Date.now() - K.lastBonusT > PARTY_MS || st.ticks < BP.at) return;
    BP.at = st.ticks + PERSON_EVERY;
    const rows = S.readPartyList(src, st.line, st.m);
    if (rows.length >= 2) {   // a list hidden for a moment (a tooltip, a window over it) keeps the rows it had
      const mine = S.readMyName(src, st.m); if (mine) BP.myInk = mine;
      seeList(rows.map(r => r.name));
    }
    const others = BP.members.filter((_, i) => i !== BP.me);
    const missing = others.some(m => !m.level);
    if (!BP.members.length || (!missing && !BP.recheck)) { if (!missing) BP.hinted = false; return; }
    if (!BP.hinted && BP.me >= 0) { BP.hinted = true; BP.hint = Date.now(); }
    if (st.ticks < BP.winAt) return;
    // looked for every few seconds while the quiet line is up, every 15 once it has gone by itself
    BP.winAt = st.ticks + (BP.hint != null ? WIN_EVERY : 5 * WIN_EVERY);
    const W = S.readPartyWindow(src, st.m);
    if (!W) return;
    const got = pairNames(W.map(r => r.name), BP.members.map(m => m.ink));
    for (const [i, j] of got) if (W[i].level) Object.assign(BP.members[j], { level: W[i].level, job: W[i].job || BP.members[j].job });
    BP.hint = null; BP.recheck = false;
  }
  // Which character is being played (spec 2026-12-13-card-follows-character): the status bar name's picture, told to the page
  // (deps.playing) with the level when it settles on another one: three reads in a row alike, and unlike the one told last.
  // Names a letter apart look alike, so a level that went down, or up by more than one, is another character too
  const NOW = { at: 0, ink: null, n: 0, told: null, lv: null }, NAME_READS = 3;
  function readPlaying(src, S) {
    if (!deps.playing || !st.m || st.ticks < NOW.at) return;
    NOW.at = st.ticks + PERSON_EVERY;
    const ink = S.readMyName(src, st.m);
    // 12 letters are under 88 game px wide, one line of them under 15 tall: more is something else in the name's spot
    if (!ink || ink.w < 8 || ink.w >= 88 || ink.h >= 15) { NOW.n = 0; return; }
    NOW.n = NOW.n && S.sameName(NOW.ink, ink) >= 0.8 ? NOW.n + 1 : 1; NOW.ink = ink;
    if (st.level === NOW.lv + 1) NOW.lv = st.level;   // a level up
    const same = NOW.told && S.sameName(NOW.told, ink) >= SAME;
    if (NOW.n < NAME_READS || (same && (st.level == null || st.level === NOW.lv))) return;
    // read here: st.level can still be the last character's. Covered: told once it reads, the page checks names by it
    const lv = S.readLevel(src, st.line, st.m);
    if (!lv.ok) { NOW.n = 0; return; }
    if (same && lv.level === NOW.lv) return;
    NOW.told = ink; NOW.lv = lv.level; deps.playing(ink, lv.level);
  }
  // the rows for the Party section, or null (off, the list not seen, or you not found in it): { els() to build them, key, grew }
  // run: the bonus stage's own session in there, the run otherwise
  const partyRun = () => { const B = GS().pqBonus(streak); return B ? B.s : session; };
  // duo: two a row, the job and level in the hover (Run's Party); else one a row with them written out (the bonus stage)
  function personRows(duo = true) {
    const run = partyRun();
    if (!byPerson || BP.me < 0 || BP.members.length < 2 || !run) return null;
    const order = [BP.me].concat(BP.members.map((_, i) => i).filter(i => i !== BP.me)), mem = order.map(i => BP.members[i]);
    const myLv = st.level || run.level || mem[0].level;
    const levels = [myLv].concat(mem.slice(1).map(m => m.level));
    const c = GS().countedNow(run, levels.every(l => l > 0) ? levels : null);
    // a sum that fits no set for a minute: levels went up, so the window is wanted again, with the quiet line once
    if (c && c.stale && BP.staleKey !== levels.join()) { BP.staleKey = levels.join(); BP.recheck = true; BP.hint = Date.now(); }
    if (c && !c.stale) BP.staleKey = '';
    const pct = v => Math.round(v * 100) + '%';
    const cells = mem.map((m, i) => {
      const lv = i === 0 ? myLv : m.level, on = !c ? null : i === 0 ? true : c.lights ? c.lights[i] : null;
      const slice = !c ? '' : i === 0 ? (c.share != null ? pct(c.share) : '') : c.slices && c.slices[i] ? pct(c.slices[i]) : '';
      return { pic: m.pic, h: m.ink ? m.ink.h : 11, cls: [m.job, lv].filter(Boolean).join(' '), on, slice };
    });
    const hint = !ROOMY && partyHint(Date.now());   // the mushroom says it where there is one
    const key = JSON.stringify([cells.map(x => [x.pic.length, x.cls, x.on, x.slice]), hint, order, duo]);
    const who = (x, i) => [i === 0 ? 'You' : '', x.cls, x.on === false ? 'not counted' : ''].filter(Boolean).join(' · ');
    const row = (x, i) => el('div', { class: 'g-mem' + (x.on === false ? ' out' : '') + (x.on == null ? ' unk' : ''), title: duo ? who(x, i) : null },
      el('span', { class: 'g-wdot', 'aria-hidden': 'true' }), el('img', { class: 'g-wname', 'data-report': 'no', src: x.pic, style: 'height:' + (x.h / 15).toFixed(2) + 'em', alt: i === 0 ? 'You' : 'Party member ' + (i + 1) }),
      el('span', { class: duo ? 'k-sr' : 'g-wcl' }, x.cls), el('b', { class: 'g-wsl' }, x.slice), el('span', { class: 'k-sr' }, x.on === false ? 'not counted' : x.on ? 'counted' : ''));
    const els = () => [duo ? null : el('div', { class: 'g-mem g-memh' }, el('span', {}, 'Members'), el('span', { title: 'Their part of each party kill, by level. Whoever makes the kill gets a bit more' }, 'Cut')),
      duo ? el('div', { class: 'g-duo' }, ...cells.map(row)) : cells.map(row), hint ? el('p', { class: 'g-whint' }, 'Open the Party window once') : null].flat().filter(Boolean);
    const n = cells.length + (hint ? 1 : 0), grew = n !== BP.shown; BP.shown = n;
    return { els, key, grew, levels: c && c.lights ? levels : null, lights: c ? c.lights : null };
  }
  // the last run's numbers: how it went in Lemons (one for showing up, up to three against your usual at this map, one when it
  // paid for itself), Mesos an hour after potions, and If you sold everything (loot at FM where its picture is one item)
  function renderEnded(stats) {
    const on = endShown();
    show(SP.rate, on); show(SP.mhrBox, on); show(SP.sumLink, on);
    if (!on) { show(SP.soldBox, false); return; }
    const mapId = mapOfNow(ended), eo = stats || GS().stats(ended, ended.tLast, perKill(ended, mapId));
    const usual = GS().standing(lastRows, { mapId, exceptId: ended.id, metric: 'expHr', value: null }).usual;
    const P = GS().profitOf(ended, ended.tLast), r = GS().rateRun({ expHr: eo.expHr, usual, mesosHr: P.perHr });
    const pic = picOf(LEMON_IDS);
    SP.rateLem.querySelectorAll('img').forEach((img, i) => { picTo(img, pic, ''); img.classList.toggle('off', i >= r.lemons); });
    attr(SP.rate, 'aria-label', r.title); hoverText(SP.rate, r.title + '. ' + r.words + ' ' + r.how); put(SP.rateT, r.title);
    put(SP.mhr, P.perHr != null ? sgnK(P.perHr) : '·'); SP.mhr.classList.toggle('neg', P.perHr < 0);
    const sold = GS().soldAll(GS().result(ended, ended.tLast), soldPrice);
    show(SP.soldBox, sold != null);
    put(SP.sold, sold != null ? sgnK(sold) : ''); SP.sold.classList.toggle('neg', sold < 0);
  }
  // a bag cell's price for If you sold everything: the FM usual when its picture is one item Cozy prices, its NPC price otherwise
  // the last run's summary, drawn while that run is the one open
  function renderEndSum() {
    const on = !!ended && viewing === ended;
    show(V.endSum, on); show(folds['g-detail'].head, !on);
    for (const x of [sCard.el, numbers, duo]) x.classList.toggle('g-endoff', on);   // the viewing bar stays: it holds Delete for the run just kept
    nowCard.el.hidden = on;
    if (on) { popBtn.classList.remove('key'); const sh = shareArea.querySelector('#g-share'); if (sh) sh.classList.remove('key'); }
    if (!on) { if (whole.parentNode !== wholeHome.parent) wholeHome.parent.insertBefore(whole, wholeHome.next); return; }
    if (!foldOpen['g-detail']) setFold('g-detail', true);
    const e = ended, mapId = mapOfNow(e), o = GS().stats(e, e.tLast, perKill(e, mapId)), R = GS().result(e, e.tLast), P = GS().profitOf(e, e.tLast);
    const usual = GS().standing(lastRows, { mapId, exceptId: e.id, metric: 'expHr', value: null }).usual;
    const r = GS().rateRun({ expHr: o.expHr, usual, mesosHr: P.perHr });
    const n = Math.round(o.expMins), K = v => v == null ? '·' : (v < 0 ? '−' : '') + fmtK(Math.abs(v));
    put(E.head, endedAt(e));
    // EXP came in but none of it steadily enough to put on a clock (expMsOf gave 0): say that, not 0 minutes and all idle
    const untimed = o.expMins === 0 && o.exp > 0;
    put(E.mins, (untimed ? 'No steady grinding to time, ' : n + (n === 1 ? ' minute' : ' minutes') + ' of grinding, ' + (o.idleMins >= 1 ? fmtDur(o.idleMins) + ' idle, ' : '')) + timeOfDay(e.t0) + ' to ' + timeOfDay(e.tLast) + '.');
    const pic = picOf(LEMON_IDS);
    if (E.lem.children.length !== 5) E.lem.replaceChildren(...[0, 1, 2, 3, 4].map(() => el('img', { alt: '' })));
    [...E.lem.children].forEach((img, i) => { picTo(img, pic, ''); img.classList.toggle('off', i >= r.lemons); });
    attr(E.lem, 'aria-label', r.title); put(E.rate, r.title); put(E.words, r.words); put(E.how, r.how); hoverText(E.how, r.howTip);
    const row = (label, v, cls) => el('div', { class: 'k-row' }, el('span', { class: 'g-nl' }, label), el('span', { class: 'g-nv' + (cls ? ' ' + cls : '') }, v));
    const vsUsual = o.expHr != null && usual ? Math.round((o.expHr / usual - 1) * 100) : null;
    E.rows.replaceChildren(row('EXP', fmt(o.exp)),
      row('EXP an hour', o.expHr != null ? fmtK(o.expHr) + (vsUsual ? ', ' + Math.abs(vsUsual) + '% ' + (vsUsual > 0 ? 'over' : 'under') + ' your usual' : '') : '·', vsUsual > 0 ? 'pos' : ''),
      ...(partyLine(e, true) ? [row('From the party', partyLine(e, true).replace(/ from party$/, ''))] : []),
      row('Mesos an hour', P.perHr != null ? sgnK(P.perHr) : '·', tone(P.perHr)),
      row('Mesos spent per 1%', o.per1 != null ? fmtK(o.per1) : '·'));
    if (whole.parentNode !== E.whole) E.whole.append(whole);
    E.minBox.hidden = whole.hidden;
    const eatRow = (kind, ids, g) => { const L = eatLines(kind, g), p = picOf(ids);
      return el('p', { class: 'g-endeatl' }, p ? el('img', { src: p, alt: '' }) : null, el('span', {}, [L[0], L.length > 1 ? L[L.length - 1] : ''].filter(Boolean).map(x => /[.!?]$/.test(x) ? x : x + '.').join(' '))); };
    E.eat.replaceChildren(eatRow('lemon', LEMON_IDS, R.eat && R.eat.lemon), eatRow('meat', MEAT_IDS, R.eat && R.eat.meat));
    const sold = GS().soldAll(R, soldPrice);
    put(E.sold, sold != null ? (sold >= 0 ? '+' : '−') + fmtK(Math.abs(sold)) + ' mesos' : 'Not counted');
    E.sold.classList.toggle('neg', sold < 0);
    const base = R.pickedUp == null ? null : R.pickedUp + (R.sold || 0) - (R.otherBuys || 0) - (R.potions || 0);
    E.sRows.replaceChildren(row('Mesos picked up', K(R.pickedUp)), ...(R.from === 'lines' ? [] : [row('Sold at the NPC', K(R.sold))]),
      ...(R.mode === 'loot' && sold != null && base != null ? [row('Loot at FM prices', K(sold - base))] : []),
      ...(R.otherBuys ? [row('Other shop buys', K(-R.otherBuys))] : []),
      row('Potions', K(R.potions == null ? null : -R.potions)));
    const L = R.loot, items = L && L.items && L.items.length ? window.GrindNow.pickedRows(L, [], lootIdx || { cells: {} }, PICKED_SHOWN, drops).rows : [];
    E.loot.replaceChildren(...(items.length ? [el('h3', { class: 'g-endh' }, 'What you looted'), el('div', { class: 'k-rows' }, ...items.map(it => el('div', { class: 'k-row' },
      el('span', { class: 'k-ring' }, cellPic(it.cell) ? el('img', { src: cellPic(it.cell), alt: '' }) : null),
      el('span', { class: 'g-nnm' }, el('span', { class: 'g-nn', ...nameTip(it.name) }, shortName(it.name)), it.n > 1 ? el('b', { class: 'g-endn' }, fmt(it.n)) : null),
      el('span', { class: 'g-nv' + (L.best && it.key === L.best.key ? ' gold' : '') }, K(it.fm ? it.fm : it.value)))))] : []));
    E.credit.replaceChildren(creditOf(drops && drops.date));
  }
  function soldPrice(key, it) {
    const c = lootIdx && lootIdx.cells[String(key).slice(1)], ids = c && c.ids;
    const fm = ids && ids.length === 1 && drops && drops.items[ids[0]] ? drops.items[ids[0]].p : null;
    return fm > 0 ? fm : it.price;
  }
  // See the run summary: on the site Run summary opens on the page; the app has no page in the pop-out, so the main window comes up.
  // The page sits behind the game while the pop-out is up, so it's brought to the front too (the press in the pop-out lets it)
  function seeSummary() {
    viewing = ended; render();
    if (app) return backToMain();
    try { window.focus(); } catch (e) { /* the browser keeps the focus where it is */ }
    setFold('g-detail', true); showDetail();
    if (detail.hidden) return;
    if (appView) appView.open('summary');
    (appView ? appView.el : detail).scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  // the biggest number: the window picked, your usual beside it (a saved run says how long it ran over), the arrow, and under
  // them nothing (the trend line is gone). Before 10 seconds it's dots
  function renderExp(s, o, saved, now, top) {
    const stand = s && !saved ? GS().standing(lastRows, { mapId: mapOfNow(s), exceptId: s.id, metric: 'expHr', value: null }) : null, usual = stand ? stand.usual : null;
    const p = expPick(o, saved ? 'run' : '5', usual);
    // a live run with no EXP gained yet has nothing to measure: say so instead of leaving a bare dot (a 16d report read the bare
    // dots as "no numbers are populating"); .wait lets Tile, which hides the usual, show these words
    const waiting = !saved && !!s && p.value == null && !(o.exp > 0);
    const us = top ? (top.expPer != null ? fmtK(top.expPer) + ' a PQ' : '') : waiting ? '' : saved ? (o.expHr != null ? 'over ' + fmtDur(o.expMins) : '') : usual != null ? (p.vs ? '· ' : '') + 'usual ' + fmtK(usual) : '';
    const val = top ? top.expHr : p.value;
    put(SP.expL, top ? 'PQ EXP/hr' : 'EXP/hr');
    put(SP.exp, val != null ? fmtK(val) : '·');
    show(SP.expUs, !!us);
    attr(SP.expUs, 'class', 'g-us' + (waiting || top ? ' wait' : ''));
    put(SP.expUn, us);
    // the pixel arrow and the percent, rewritten only when they change (nothing animates on a number update)
    const vsText = p.vs ? p.vs.text : '';
    if (SP.expD.dataset.t !== vsText) { SP.expD.dataset.t = vsText; arrowed(SP.expD, vsText); }
    attr(SP.expD, 'class', 'g-d' + (p.vs ? (p.vs.up ? ' up' : ' down') : ''));
    put(SP.expOv, p.vs && usual != null && !saved ? (p.vs.up ? 'over usual' : 'under usual') : '');
    const party = partyLine(s, saved);
    show(SP.expParty, !!party); put(SP.expParty, party);
    renderPower(endView() || top ? null : partyPowerOf(s, saved));
    drawDial(p.value, usual, stand && stand.best ? stand.best.v : null);
    // the EXP line: a point a minute (the last 5 minutes each, like the number), the last one the number itself. Two points or none. Drawn in the
    // bonus stage only since the ticks; in a run its words are EXP an hour's hover
    const pts = s && !saved ? GS().expHrLine(s) : [];
    if (pts.length && p.value != null) pts[pts.length - 1] = p.value;
    expSays = '';
    show(SP.spark, pts.length >= 2);
    if (pts.length >= 2) {
      // the height spans at least a tenth of the top, so a steady run reads as steady and not as its every little swing
      const top = Math.max(...pts, usual != null ? usual : -Infinity), bot = Math.min(...pts, usual != null ? usual : Infinity), pad = Math.max(0, Math.abs(top) * 0.1 - (top - bot)) / 2;
      const L = GS().smoothPath(pts, 100, 44, bot - pad, top + pad);
      attr(SP.sparkP, 'd', L.d); attr(SP.sparkC, 'cx', String(L.end[0])); attr(SP.sparkC, 'cy', String(L.end[1]));
      attr(SP.sparkU, 'visibility', usual != null ? 'visible' : 'hidden');
      if (usual != null) { attr(SP.sparkU, 'y1', String(L.y(usual))); attr(SP.sparkU, 'y2', String(L.y(usual))); }
      const words = 'EXP an hour over this run: ' + fmtK(pts[0]) + ' at the start, ' + fmtK(pts[pts.length - 1]) + ' now' + (usual != null ? '. Dashed line: your usual ' + fmtK(usual) : '');
      expSays = words; put(SP.sparkT, words); attr(SP.sparkT.parentNode, 'aria-label', words);
    }
    attr(SP.expOv, 'class', 'g-over' + (p.vs ? (p.vs.up ? ' up' : ' down') : ''));
    return p;
  }
  // Per 1%: how many of each potion on a tile go down for 1% (both Lemon ids count), the small line what 1% costs in potions;
  // one potion is against your usual at this map, two have no room for it
  function renderPer(s, o, saved) {
    const tiles = SP.tiles.filter(Boolean);
    SP.perN.forEach((P, i) => {
      const t = tiles[i];
      show(P.box, i === 0 || !!t);
      picTo(P.img, t ? pictures.Icons[t.id] : null, t ? t.name : '');
      put(P.n, t && o.pct >= 0.3 ? perFmt(t.used / o.pct) : '·');
    });
    const t = tiles.length === 1 && s && !saved ? tiles[0] : null;
    const usual = t ? GS().standing(lastRows, { mapId: mapOfNow(s), exceptId: s.id, metric: 'potPer1', potIds: t.kind === 'lemon' ? LEMON_IDS : t.kind === 'meat' ? MEAT_IDS : [t.id], value: null }).usual : null;
    show(SP.perUs, usual != null);
    put(SP.perUs, usual != null ? '/ ' + perFmt(usual) : '');
    put(SP.perSub, o.per1 != null ? fmt(o.per1) + ' mesos' : '');
  }
  // every frame and every second between: the timer tiles (each a cooldown slot that sweeps dark), the map and how long
  function renderClocks(now) {
    const s = stripSession(), saved = !!stripView();
    (SP.tiles || [null]).forEach((tile, i) => {
      const P = SP.pots[i], x = potionTile(tile, now, saved), pic = tile ? pictures.Icons[tile.id] : SP.main && pictures.Icons[SP.main.id];
      if (P.box.style.getPropertyValue('--spent') !== 100 - x.juice + '%') P.box.style.setProperty('--spent', 100 - x.juice + '%');
      picTo(P.img, pic, tile ? tile.name : SP.main ? SP.main.name : '');
      put(P.clock, x.clock);
      attr(P.box, 'class', 'g-pot ' + x.kind + (x.low ? ' low' : ''));
      // the slot shows the clock; how many went down, what's left and the caption are in the hover
      hoverText(P.box, [x.n && x.n + (x.verb ? ' ' + x.verb : ''), x.left, x.cap].filter(Boolean).join(' · '));
    });
    // the mushroom comes out with the one line worth saying (out, a buff ran out or ends soon, low, a level up inside 5 minutes; nothing for a saved
    // run) and ducks back when it's no longer true. Its words stay while it ducks, so the bubble never empties on its way out
    const bn = !saved && s && GS().buffNow(s, now), buff = bn ? { kind: bn.kind, name: bn.id && (st.buffNames || {})[bn.id] } : null;
    const line = shroomLine(SP.tiles, saved, st.sharing ? SP.hrs : null, buff, !saved && powerWas === 'surge' && now - (st.surgeAt || 0) < SURGE_SAY, partyHint(now));   // a level up is only near while EXP is being read
    if (line) put(SP.bubble, line);
    if (strip.classList.contains('g-out') !== !!line) { strip.classList.toggle('g-out', !!line); if (strip.classList.contains('g-mini')) overlay.fit(); }
    // no map known: the spot stays empty, and how long runs on its own
    const inB = bonusTop(), pm = inB ? inB.map : mapOfNow(s), mins = s ? elapsedSecs(s, now, !saved && st.sharing) / 60 : 0;
    const pmW = pm ? panelMap(pm) : '', S = s ? GS().spotsOf(s) : null, many = S ? spotsWords(S, mins) : '', tile = look() === 'tile' && !inB && many;
    put(SP.elMap, tile ? '' : pmW); hoverText(SP.el, pmW);
    // the slim line shows neither: the map, how long, the usual and the party are in EXP an hour's hover
    hoverText(SP.expBox, look() === 'bar' ? [pmW, fmtDur(mins), SP.expUs.hidden ? '' : SP.expUs.textContent, SP.expParty.hidden ? '' : SP.expParty.textContent].filter(Boolean).join(' · ') : inB ? '' : expSays);
    put(SP.elDot, pm && !tile && !inB ? ' · ' : '');
    put(SP.elTime, inB ? '' : tile || fmtDur(mins));
    renderSpots(s, S, mins);
    drawParty(now);
  }
  // a layout picked (from ⇆ Layout's row, or its picture in Settings): the panel fades out, takes the new layout, and the
  // window fits it (the overlay resizes its window when the browser lets it), fades back in, and is kept for next time.
  // The pick counts at once, so a second pick straight after wins
  let swapT = null;
  function setLayout(l) {
    if (!ORDER.includes(l)) return;
    layout = l; syncSettings(); litRow();
    strip.classList.add('g-swap');
    clearTimeout(swapT);
    swapT = setTimeout(() => {
      if (layout === 'bar') popOpenNow = false;   // picking the line shows the line (opened it is the panel it was already)
      strip.classList.remove('g-swap'); store.set(KEY_LAYOUT, layout); syncOpen(); seeParty(true);
      render();   // Tile shows the last run in Run only, the line always (endShown), and the line words Level in its own way
      drawAsk();   // what Tile says in words, the Bar says in its line
      overlay.fit();
    }, 150);
  }
  /* ----- the whole session: one strip in This run, a cell a minute, a row an hour ----- */
  // Each cell is that minute's EXP in six strengths of the lead number's color (idle minutes faint). One hour or less is one strip with
  // its start and end times under it; longer runs get a row an hour, each starting with its clock time. The hover tip names the minute
  const wholeKey = { k: null };
  function renderWhole(s) {
    const ms = s.minutes || [], rows = GS().wholeRows(ms), top = Math.max(1, ...ms.map(m => m.exp || 0));
    // only drawn again when a minute changes (a frame inside the same minute moves nothing)
    const key = s.id + '|' + ms.length + '|' + (ms.length ? ms[ms.length - 1].exp : 0) + '|' + top;
    if (wholeKey.k === key) return;
    wholeKey.k = key;
    const cell = (m, i) => { const idle = !(m && m.exp > 0), k = idle ? 0 : Math.min(5, Math.floor(m.exp / top * 5.999));
      return el('i', { 'data-m': String(i), 'data-idle': idle ? '1' : '0', 'data-k': idle ? 'idle' : String(k) }); };
    const at = i => timeOfDay(s.t0 + i * 60000);
    wholeRowsBox.replaceChildren(...rows.map((r, ri) => el('div', { class: 'g-wrow' + (rows.length === 1 ? ' one' : '') }, rows.length > 1 ? el('span', { class: 'g-wt' }, at(ri * 60)) : null,
      el('div', { class: 'g-wcells', style: rows.length === 1 ? 'grid-template-columns:repeat(' + r.length + ',minmax(0,1fr))' : null }, r.map((_, i) => cell(ms[ri * 60 + i], ri * 60 + i))))),
      ...(rows.length === 1 ? [el('div', { class: 'g-wends' }, el('span', {}, at(0)), el('span', {}, at(ms.length)))] : []));
    whole.hidden = !rows.length;
  }
  // the quiet line under EXP an hour (spec 2026-11-28-party-kills): "62% from party" (GrindSession.partyKills), only in a
  // party, once 20 kills are read and while the frames come fast enough to catch every line. A saved run says it from its
  // minutes' seventh number (no kill count, no frames). Worked out again only when a kill is added
  let partyMemo = { s: null, n: -1, v: '' };
  function partyLine(s, saved) {
    if (!s || !PARTYKILLS || (!saved && st.pickupSlow)) return '';
    const n = s.kills ? s.kills.ev.length : -2;
    if (partyMemo.s !== s || partyMemo.n !== n) {
      const P = GS().partyKills(s);
      // from 10 kills (2026-12-18, was 20), with a ~ until 20 while a few odd lines still move it
      partyMemo = { s, n, P, v: P.fromParty == null || !(P.size > 1) || (P.kills != null && P.kills < 10) ? '' : (P.kills != null && P.kills < 20 ? '~' : '') + Math.round(P.fromParty * 100) + '% from party' };
    }
    return partyMemo.v;
  }
  // the party's share a minute over the run (GrindSession.partyByMinute): all of them (null with no line read), the ones read, and the
  // chart's top, 50% or the next ten above the highest. Worked out again only when a kill or a minute's EXP changes
  let sharesMemo = { k: null, v: null };
  function partyShares(s) {
    const ms = s.minutes || [], k = [s.id, s.kills ? s.kills.ev.length : -1, ms.length, ms.length ? ms[ms.length - 1].exp : 0].join('|');
    if (sharesMemo.k !== k || sharesMemo.s !== s) {
      const all = GS().partyByMinute(s), pts = all.filter(v => v != null);
      sharesMemo = { k, s, v: { all, pts, top: Math.max(0.5, Math.ceil(Math.max(0, ...pts) * 10 - 1e-9) / 10) } };
    }
    return sharesMemo.v;
  }
  // Party power (spec 2026-12-07-party-power): the party's EXP of the last 5 minutes against your usual here
  // (GrindSession.partyPower), live only and while the frames catch every line. Worked out again only when a minute is added
  let powerMemo = { s: null, n: -1, v: null };
  function partyPowerOf(s, saved) {
    if (!s || saved || !PARTYKILLS || st.pickupSlow) return null;
    // leaving the party or the map mid-minute counts too
    const n = s.minutes.length + '|' + s.partyNow + '|' + mapOfNow(s);
    if (powerMemo.s !== s || powerMemo.n !== n) powerMemo = { s, n, v: GS().partyPower(s, keptMinutesHere(s), mapOfNow(s)) };
    return powerMemo.v;
  }
  // the line's Party power, redrawn only when what it says changes; the window fits when it comes or goes.
  // Turning to Surging (from anything else) has the mushroom say so for SURGE_SAY ms while it stays Surging (renderClocks)
  const SURGE_SAY = 10000;
  let powerKey = '', powerWas = null;
  function renderPower(pw) {
    if (pw && pw.state === 'surge' && powerWas !== 'surge') st.surgeAt = Date.now();
    powerWas = pw ? pw.state : null;
    const lit = !!pw && pw.state !== 'steady', num = pw ? sgnK(pw.delta) : '';
    const key = lit ? pw.state + num : '';
    if (key === powerKey) return;
    powerKey = key;
    const was = !SP.pline.hidden;
    // only the arrow and the number when it surges or slows, its words in the hover
    show(SP.pline, lit);
    if (lit) arrowed(SP.plineP, (pw.state === 'surge' ? '▲' : '▼') + num); else SP.plineP.replaceChildren();
    attr(SP.plineP, 'class', lit ? pw.state : '');
    SP.pline.title = lit ? (pw.state === 'surge' ? 'Party surging' : 'Party slowing') : '';
    if (was !== !SP.pline.hidden) overlay.fit();
  }
  // the minutes of your runs kept on this device on this map, this one left out (compareParty, partyPower)
  function keptMinutesHere(s) {
    const map = mapOfNow(s);
    return mineKept().filter(r => map != null && r.map_id === map && r.id !== s.id && r.minutes).map(r => GS().fromRow(r).minutes.filter(m => m.map == null || +m.map === +map));
  }
  // the Party page: the share over the run (a point a minute, each in the hover), your own kills and the party's an hour, where
  // the part from your own kills, kills you finished (live only, a saved run keeps no kills) and this map solo against partied
  // on: partyLine as for a saved run, so a short drop in frame speed (pickupSlow) never snaps the page shut
  let partyDrawn = null;
  function renderParty(o) {
    const s = viewing || session, saved = !!viewing, on = !!s && !!partyLine(s, true);
    partyPage.hidden = !on;
    if (!on && appView && appView.opened() === 'party') appView.open(null);   // the party broke up: back to the run
    if (!on || !appView || appView.opened() !== 'party') return;
    const S = partyShares(s), f = partyMemo.P.fromParty, so = shareOf(s, true);
    const L = S.pts.length >= 2 ? GS().smoothPath(S.pts, 300, 80, 0, S.top) : null, pct = v => Math.round(v * 100) + '%';
    // the line and its dots only when a minute changes, so the dot under the mouse keeps its hover between frames
    if (partyDrawn !== sharesMemo.k) { partyDrawn = sharesMemo.k;
    attr(PP.path, 'd', L ? L.d : '');
    let i = 0;
    PP.dots.replaceChildren(...(L ? S.all.map((v, m) => v == null ? null : el('i', { style: 'left:' + ((3 + i++ * 294 / (S.pts.length - 1)) / 3) + '%;top:' + (L.y(v) / 0.8) + '%', title: timeOfDay(s.t0 + m * 60000) + ' · ' + pct(v) + ' from party' })).filter(Boolean) : [])); }
    put(PP.scale, L ? '0 to ' + pct(S.top) + ', a point a minute. Hover one for its minute.' : 'The line starts after two minutes with kills read.');
    const row = (label, value, sub) => el('div', { class: 'k-row' }, el('span', { class: 'g-nnm' }, label, sub ? el('small', {}, sub) : null), el('span', { class: 'g-nv' }, value));
    const K = !saved && s.kills ? s.kills.ev : null;
    PP.rows.replaceChildren(
      ...(o.expHr != null ? [row('Your own kills', fmtK(o.expHr * (1 - f)), 'EXP an hour'), row('From the party', fmtK(o.expHr * f), 'EXP an hour')] : []),
      row('Part from your own kills', so.you, 'The rest of your EXP comes from party kills'),
      ...(K && K.length ? [row('Kills you finished', fmt(K.filter(k => k[3]).length) + ' of ' + fmt(K.length), 'The white EXP lines, of all kills read')] : []));
    put(PP.compare, partyCompare.textContent);
  }
  // the same split the other way round: the part of your EXP from your own kills, { you: '66%', size }. No even split beside it since
  // 2026-12-18: a member's cut is by level plus a bonus for the killer, so an even party of 4 is not 25% here
  function shareOf(s, saved) {
    const v = partyLine(s, saved); if (!v) return null;
    const size = Math.max(partyMemo.P.size, s.partyNow || 0);
    const more = size === 4 && !(s.partyNow >= 4);
    return { you: (v[0] === '~' ? '~' : '') + (100 - Math.round(partyMemo.P.fromParty * 100)) + '%', size: size + (more ? ' or more' : '') };
  }
  // the Party section's numbers (2026-12-11): the part of your EXP from your own kills, the part from party kills, that part an
  // hour, and Party power (live only). null when partyLine has nothing to say: solo, too few kills, or the switch off
  function partyOf(s, o) {
    const so = shareOf(s); if (!so) return null;
    const f = partyMemo.P.fromParty, pw = partyPowerOf(s, false);
    const power = pw ? { v: pw.state === 'surge' ? '▲ Surging' : pw.state === 'slow' ? '▼ Slowing' : 'Steady', tone: pw.state === 'surge' ? 'pos' : pw.state === 'slow' ? 'neg' : '', n: pw.state === 'steady' ? '' : sgnK(pw.delta),
      label: sgnK(pw.delta) + ' an hour ' + (pw.delta < 0 ? 'under' : 'over') + ' your usual here' }
      : { v: '·', label: keptMinutesHere(s).length ? 'Party power needs a few more minutes' : 'Party power needs a run here to compare' };
    const part = Math.round(f * 100) + '%', hr = v => o.expHr != null ? fmtK(o.expHr * v) + '/hr' : '·';
    return { size: so.size, head: 'A party of ' + so.size, folded: 'Your own kills ' + so.you,
      run: { head: pw ? power.v + ', ' + sgnK(pw.delta) + '/hr' : part + ' from party', tone: power.tone || '', rows: [['From the party', part + ' of your EXP', hr(f)], ['Your own kills', so.you + ' of your EXP', hr(1 - f)]] },
      nums: [
      { v: so.you, label: 'Of your EXP comes from your own kills', tone: 'big' },
      { v: Math.round(f * 100) + '%', label: 'Of your EXP comes from party kills' },
      { v: o.expHr != null ? fmtK(o.expHr * f) : '·', label: 'From the party, EXP an hour' }, power] };
  }
  function shareLine(s) { const o = shareOf(s); return o ? o.you + ' from your own kills' : ''; }
  // average EXP a minute solo against partied on this map, from this session and the sessions kept on this device
  function compareParty(s) {
    const map = mapOfNow(s), pools = { 1: [], more: {} };
    const minutesOf = [s.minutes].concat(keptMinutesHere(s));
    for (const list of minutesOf) for (const m of list) {
      if (!(m.exp > 0) || !m.party || (m.map != null && +m.map !== +map)) continue;
      // the bonus lines can't tell 4 from 6, so 4 and up are one pool, 4 or more
      const k = Math.min(4, m.party);
      if (k === 1) pools[1].push(m.exp); else (pools.more[k] = pools.more[k] || []).push(m.exp);
    }
    const avgOf = xs => fmt(xs.reduce((a, x) => a + x, 0) / xs.length);
    const parts = [];
    if (pools[1].length) parts.push('solo ' + avgOf(pools[1]) + ' a minute');
    for (const [k, xs] of Object.entries(pools.more)) parts.push('party of ' + k + (+k === 4 ? ' or more ' : ' ') + avgOf(xs) + ' a minute');
    if (!parts.length) return '';
    const total = pools[1].length + Object.values(pools.more).reduce((a, x) => a + x.length, 0);
    return 'On ' + mapName(map) + ': ' + parts.join(', ') + ' (from ' + total + ' minutes)' + (parts.length === 1 ? '. Grind the other way too to compare.' : '.');
  }
  function showTip(e) {
    const hit = e.target.closest && e.target.closest('[data-m]'), s = viewing || session;
    if (!hit || !s) { tip.hidden = true; return; }
    const m = s.minutes[+hit.getAttribute('data-m')]; if (!m) return;
    const drank = Object.entries(m.used || {}).filter(([, n]) => n > 0).map(([id, n]) => n + ' ' + (n === 1 ? (data.potions[id] || ['item'])[0] : plural((data.potions[id] || ['item'])[0])));
    tip.textContent = 'Minute ' + (m.m + 1) + ' · ' + timeOfDay(s.t0 + m.m * 60000) + ' · ' + fmt(m.exp) + ' EXP' + (drank.length ? ' · ' + drank.join(', ') : '') + (m.party ? ' · ' + (m.party === 1 ? 'solo' : 'party of ' + m.party) : '');
    const box = whole.getBoundingClientRect();
    tip.style.left = Math.min(Math.max(0, box.width - 220), Math.max(0, e.clientX - box.left + 12)) + 'px';
    tip.style.top = (e.clientY - box.top + 14) + 'px';
    tip.hidden = false;
  }

  /* ----- the pop out over the game: the slim strip moves into a small window that stays on top; the card stays here ----- */
  // the window lent to NX Crates (one pop-out, 2026-11-26; index.html hands it to BoxOdds.mount as o.pop): its rows are a
  // guest in this window while crates are opened. can: this browser or app has a window to pop out. open(el), inside the
  // click on the site: with Grind sharing, Grind's own window if none is up (el waits for show); with no Grind share, the
  // window for el alone at 340 by 640, the panel never showing. show(el) puts the guest up in the window that's open
  // (false without one), hide() gives the window back to the panel, close() shuts it. grinding(): Grind is reading the game. onGone(cb):
  // the window closed. None of these start, stop or save a Grind run
  const popGone = [];
  const pop = {
    can: app ? !appOld : !!window.documentPictureInPicture,
    open: g => {
      if (st.sharing) return overlay.win() ? Promise.resolve(true) : popOut().then(() => !!overlay.win());
      return overlay.open({ el: g, width: 340, height: 640 }).then(() => { showPop(); return true; }, () => false);
    },
    isOpen: () => !!overlay.win(),
    show: g => overlay.showGuest(g), hide: () => overlay.hideGuest(), close: () => overlay.close(),
    grinding: () => !!st.sharing,
    onGone: cb => { popGone.push(cb); },
    // step 5: the Crates section, box.js's to fill. can(): the panel has sections (both layouts since the slim line opens Tile's). on(): Crates is showing in
    // the window. show(byItself): open the panel on Crates, false where it can't, or where nobody pressed for it and there are words in the find box showing
    sec: { el: SP.sCrates, can: () => true,
      on: () => !!overlay.win() && popOpenNow && strip.dataset.sec === 'crates' && pop.sec.can(),
      show: byItself => { if (!pop.sec.can() || (byItself && popOpenNow && typed())) return false; if (!popOpenNow) toggleOpen(); if (secPick !== 'crates') goSec('crates'); return true; } },
  };
  // in the app the overlay opens by itself when the share starts (and from Show the overlay), in the last layout
  function popOut() {
    return overlay.open().then(() => showPop(),
      e => setStatus(e.message !== 'no-window' ? "Couldn't pop out: " + e.message
        : app ? "Couldn't open the overlay. Restart the app and try again." : "Your browser can't pop out a window. Use Edge or Chrome on a computer."));
  }
  // the overlay's ✕ in the app: close it, then the main window comes up (Show the overlay waits there)
  function backToMain() {
    overlay.close();
    Promise.resolve().then(() => app && app.showMain()).catch(() => {});
  }
  // the app's Pop out reads Show the overlay, and shows only while the overlay is closed during a session
  // Pop out shows once the game is shared or a session exists (the app also hides it while its overlay is open, or when it is too old);
  // Before that the row is Share and Count my loot (and the app's Settings and Quit)
  function showPop() {
    popBtn.hidden = !(st.sharing || going()) || (!!app && (appOld || !!overlay.win()));
  }
  // mesos from inventory looks, and the verdict: mesos earned an hour less potions drunk an hour
  function renderMesos(s, o, R) {
    // what the pickup lines came to; from the bag, only until it has had two looks
    const lines = !!R && R.from === 'lines', picked = (lines && s.firstKillT != null) || (R && R.sure && o.mesosEarned == null && GS().pickups(s).mesos.sum > 0) ? R.pickedUp : null;
    // a trade can't move what the lines say, so it's asked about only while the bag does the counting
    V.trade.hidden = !(o.mesoJump && !viewing && !lines);
    if (!o.mesoJump) tradeKey = null;
    if (o.mesoJump) {
      const up = o.mesoJump.amount > 0;
      V.tradeQ.textContent = jumpQuestion(o.mesoJump.amount);
      // the two buttons are rebuilt only when the question side flips, so a frame does not take a press off them
      if (tradeKey !== up) { tradeKey = up; V.trade.replaceChildren(V.tradeQ, ' ', up ? V.tradeNo : V.tradeYes, ' ', up ? V.tradeYes : V.tradeNo); }
    }
    V.tradeBox.hidden = !!viewing || lines;
    if (picked != null) V.mesos.textContent = 'Mesos picked up: ' + fmt(picked);
    else if (o.mesosEarned != null || o.etcValue != null) V.mesos.textContent = mesoLine(o);
    // what isn't counted yet says so; asking for the inventory is the nudge's job alone
    else if (o.mesoLooks >= 1) V.mesos.textContent = 'Counting mesos from ' + fmt(s.meso.first.v) + '. What you earned shows after your next look';
    else V.mesos.textContent = 'Mesos: not counted yet';
    if (picked != null) { V.mesoBig.textContent = '+' + fmt(picked); V.mesoSub.textContent = 'from pickups'; }
    else if (o.mesosEarned != null) { V.mesoBig.textContent = (o.mesosEarned >= 0 ? '+' : '−') + fmt(Math.abs(o.mesosEarned)); V.mesoSub.textContent = o.mesosHr != null ? fmtK(o.mesosHr) + ' an hour' : 'this session'; }
    // one look is only where the count starts, not +0 earned: earnings show once a later look is a minute or more after it
    else if (o.mesoLooks >= 1) { V.mesoBig.textContent = '·'; V.mesoSub.textContent = 'Counting from ' + fmt(s.meso.first.v); }
    else { V.mesoBig.textContent = '·'; V.mesoSub.textContent = st.mesoUnclear ? "Can't read your mesos clearly yet" : 'Not counted yet'; }
  }
  // What it earned (GrindSession.result): the session's total as the lead number, Profitable or Losing, the hourly number under it, plain
  // rows that add up to it, and with Count my loot on what was picked up. The kept lines are small print
  const money = n => n == null ? '·' : (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(Math.round(n)));
  const moneyK = n => n == null ? '·' : (n > 0 ? '+' : n < 0 ? '−' : '') + fmtK(Math.abs(n));
  const tone = n => n == null || n === 0 ? '' : n > 0 ? 'pos' : 'neg';
  const COZY = 'https://cozy.markets/items/', PICKED_SHOWN = 5, LOG_SHOWN = 8, SLOW_NOTE = 'The pickup lines are read too slowly to count every one.',
    NO_LINES = "Can't read the game's pickup lines at this window size, so open your bag at the start and the end to count your loot.";
  let lootOpen = !!appView, lootTotal = null, lootKey = null, potsKey = null, tradeKey = null;
  const creditOf = date => {
    const day = date && new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return el('p', { class: 'g-note g-credit' }, 'Prices from ', el('a', { href: 'https://cozy.markets/', target: '_blank', rel: 'noopener' }, 'Cozy Markets'), day ? ', ' + day + '.' : '.');
  };
  // the live loot log, from the pickup lines (GrindSession.logOf): on a live run once the lines have anything to list, in place
  // of the bag's list. Mesos lines never show here, and none of it is part of the total or the verdict
  // A saved rough run shows the log it kept (R.log), a run saved before it has none
  function logBlock(s, R) {
    if (viewing ? !(R && R.log && R.log.length) : !PICKUPS) return null;
    const log = viewing ? { rows: R.log, unnamed: 0, equips: 0, date: null } : GS().logOf(s);
    if (!log.rows.length && !log.unnamed && !log.equips) return null;
    const slow = !!st.pickupSlow;
    return { log, key: 'log' + JSON.stringify([log, lootOpen, !!lootImg, slow]), total: log.rows.reduce((a, r) => a + r.value, 0), build() {
      const L = window.GrindNow.logRows(log, lootOpen ? Infinity : LOG_SHOWN, { el, fmtK, pic: id => lootIdx && lootIdx.items[id] ? cellPic(lootIdx.items[id][3]) : null, cozy: id => drops && drops.items[id] ? drops.items[id].c : null });
      const nodes = [el('div', { class: 'g-res-h' }, 'What you picked up'), ...L.nodes];
      if (L.more || lootOpen) nodes.push(el('button', { type: 'button', class: 'linkish', id: 'g-lootmore', 'aria-expanded': String(lootOpen), onclick: () => { lootOpen = !lootOpen; render(); } }, lootOpen ? 'Show fewer' : 'Show ' + L.more + ' more'));
      if (log.rows.some(r => r.src === 'fm')) nodes.push(creditOf(log.date));
      if (slow) nodes.push(el('p', { class: 'g-note' }, SLOW_NOTE));
      return nodes;
    } };
  }
  function renderResult(s, R) {
    V.res.hidden = false;
    const has = !!R.window, loot = R.mode === 'loot';
    // the same small line as the pop-out's Profit tile; a saved run has no age to tell
    V.resBar.textContent = !has ? '' : GS().profitWords({ lootCounted: !!R.loot, lootTabs: R.loot ? (R.loot.tabs == null ? 3 : R.loot.tabs) : null, lootOn: viewing ? undefined : s.mode === 'loot', lootStarted: !!(s.bag && s.bag.startT), sure: R.sure, from: R.from,
      lookT: R.sure ? (R.lookT == null ? null : R.lookT) : viewing || !s.meso || !s.meso.last ? null : s.meso.last.t }, viewing ? R.lookT : Date.now());
    V.resTotal.textContent = has ? money(R.total) : '·'; V.resTotal.className = 'g-res-total ' + (has ? tone(R.total) : '');
    V.resPill.textContent = R.verdict || 'Counting'; V.resPill.className = 'g-res-pill ' + (R.verdict === 'Profitable' ? 'up' : R.verdict === 'Losing' ? 'down' : '');
    V.resHr.textContent = has && R.perHr != null ? moneyK(R.perHr) + ' an hour · ' + fmtDur(R.window.mins) : 'no hourly number yet';
    V.resHr.className = 'g-res-hr ' + (has ? tone(R.perHr) : '');
    const usual = has && R.perHr != null ? GS().usualOf(lastRows, { mapId: s.mapId, mode: R.mode, exceptId: s.id }) : null;
    const byLines = R.from === 'lines', short = has && !R.from && R.window.mins < R.window.sessionMins - 1;
    // the pickup lines ask for nothing, unless they can't be read
    const rough = !viewing && !!GS().CFG.ROUGH;
    const vsUsual = usual != null && Math.abs(R.perHr - usual) >= 1 ? fmtK(Math.abs(R.perHr - usual)) + ' an hour ' + (R.perHr >= usual ? 'better' : 'worse') + ' than your usual ' + shortMap(s.mapId) + '.' : '';
    const bits = rough ? [vsUsual, linesLead() ? '' : NO_LINES].filter(Boolean) : [vsUsual,
      short ? 'Counted over ' + Math.round(R.window.mins) + ' of your ' + Math.round(R.window.sessionMins) + ' minutes. ' + (loot ? 'Open your bag before you stop to count it all.' : 'Open your inventory before you stop to count it all.') : '',
      // a saved session can't take another look: it says why it has no total instead of asking for one
      has ? '' : viewing ? (loot ? 'Its bag was never looked through twice, so it has no total' : 'Its inventory was never opened twice, so it has no total')
        : loot ? 'No total yet, it counts from two looks at your bag' : 'No total yet, it counts from two looks at your inventory'].filter(Boolean);
    V.resSub.textContent = bits.join(' '); V.resSub.hidden = !bits.length;
    const rowOf = (label, v, sub, off) => el('div', { class: 'k-row' }, el('span', { class: 'g-nl' }, label, sub ? el('small', {}, sub) : null),
      el('span', { class: 'g-nv ' + (off ? 'quiet' : tone(v)) }, off ? 'Not counted' : money(v)));
    V.resRows.replaceChildren(rowOf('Picked up', R.pickedUp), ...(byLines ? [] : [rowOf('Sold at the NPC', R.sold, R.otherBuys ? 'bought ' + fmt(R.otherBuys) + ' besides potions' : '')]),
      // until a bag row has been seen twice the mesos seen are counted and the loot waits
      byLines ? rowOf('Loot picked up', R.loot ? R.loot.value : null, !loot ? '' : R.loot ? 'at Free Market prices where there is one' : 'nothing picked up yet', !loot)
        : rowOf('Loot in your bag', R.loot ? R.loot.value : null, loot && !R.loot && has ? (viewing ? 'its bag was looked through once' : rough ? 'nothing picked up yet' : 'counts once a bag row is seen twice') : 'at NPC prices', !loot),
      rowOf('Potions', R.potions == null ? null : -R.potions),
      rowOf('An hour', has ? R.perHr : null));
    V.resOther.textContent = R.other && R.other.n ? 'Plus ' + fmt(R.other.n) + ' other potions, ' + fmt(R.other.cost) + ' mesos of them.' : '';
    V.resOther.hidden = !V.resOther.textContent;
    // what you picked up: the catches first, then by value, a clean table (GrindNow.table: Got, NPC and FM for one, Worth), five rows then show more
    V.resLoot.hidden = !loot;
    const lg = loot ? logBlock(s, R) : null;
    lootTotal = !loot ? null : lg ? lg.total : R.loot ? R.loot.value : null;
    if (lg) {
      // redrawn only when what it shows changes, like the bag's list below
      if (lg.key !== lootKey) { lootKey = lg.key; V.resLoot.replaceChildren(...lg.build()); }
    } else if (loot) {
      const L = R.loot, list = [], after = [];
      let P = null, key = L ? 'empty' : 'wait';
      if (L && L.items.length) {
        const C = drops ? window.GrindNow.dropColumns(mobsOf(mapOfNow(s)).sort((x, y) => y.count - x.count).map(m => m.id), drops, id => (data.mobs[id] || [''])[0], classNow(), levelNow()) : null;
        P = window.GrindNow.pickedRows(L, C ? window.GrindNow.wantedOf(C) : [], lootIdx || { cells: {} }, lootOpen ? Infinity : PICKED_SHOWN, drops);
        key = JSON.stringify([P.rows, P.more, lootOpen, L.best && L.best.key, !!lootImg, drops && drops.date]);
      }
      // redrawn only when what it shows changes: a frame every second or so would take the focus and the press off its button
      // frames too slow to catch every pickup line say so here too, while the lines have nothing to list yet
      const slow = PICKUPS && !viewing && !!st.pickupSlow;
      key += '|' + slow;
      if (key !== lootKey) {
        lootKey = key;
        if (!L) after.push(el('p', { class: 'g-note' }, linesLead() ? 'Your loot shows here as you pick it up.' : 'Your loot shows once your bag has been looked through twice, a minute or more apart.'));
        else if (!L.items.length) after.push(el('p', { class: 'g-note' }, 'Nothing new in your bag yet.'));
        else {
          const K = n => (n < 0 ? '−' : '') + fmtK(Math.abs(n));
          // Worth is the lot at its FM price when it has one, else at the NPC's
          list.push(window.GrindNow.table({ el, fmtK: K }, ['Got', 'NPC', 'FM', 'Worth'], P.rows.map(r => ({ src: cellPic(r.cell), name: r.name, got: r.n, npc: r.each, fm: r.fm, cozy: r.fmCozy,
            worth: r.fm ? r.fm * r.n : r.value, tag: r.got ? el('span', { class: 'k-tag' }, r.got === 'sure' ? 'Got one!' : 'Got one?') : null,
            sub: r.got === 'maybe' ? 'might be ' + r.might + ', check your bag' : null }))));
          if (P.more || lootOpen) after.push(el('button', { type: 'button', class: 'linkish', id: 'g-lootmore', 'aria-expanded': String(lootOpen), onclick: () => { lootOpen = !lootOpen; render(); } }, lootOpen ? 'Show fewer' : 'Show ' + P.more + ' more'));
          // an FM price on screen always has its credit, even where Now grinding's foot is folded away
          if (P.rows.some(r => r.fm)) after.push(creditOf(drops && drops.date));
          if (!linesLead()) after.push(el('p', { class: 'g-note' }, 'Open your bag on Equip, Use or Etc to update it.'));
        }
        if (slow) after.push(el('p', { class: 'g-note' }, SLOW_NOTE));
        V.resLoot.replaceChildren(el('div', { class: 'g-res-h' }, 'What you picked up'), ...list, ...after);
      }
    }
    const lines = [];
    if (R.flipped) lines.push(el('div', {}, 'Mesos alone: ', el('b', { class: 'neg' }, money(R.mesosOnly)), '. Your loot turned it around.'));
    if (R.perPct != null) lines.push(el('div', {}, 'Each 1% EXP ' + (R.perPct >= 0 ? 'made you ' : 'cost you '), el('b', { class: tone(R.perPct) }, money(R.perPct)), ' mesos.'));
    V.resLines.replaceChildren(...lines); V.resLines.hidden = !lines.length;
    V.resNudge.hidden = loot || !!viewing;
  }
  // the three tabs' state: seen in full (with when), part way (pages seen but not yet both its top and its bottom, so
  // it needs a scroll), or not yet. A tab stays ticked across bag openings. Shared by the main card's checklist (renderBag) and the pop out's chips (renderHealth).
  function bagTabStates(B) {
    return ['Equip', 'Use', 'Etc'].map(tab => {
      const T = B && B.v === 2 ? B.tabs[tab] : null, full = T && T.len != null ? T.fullT || B.startT || Date.now() : null;
      const part = !!T && T.len == null && T.strips.length > 0;
      return { tab, state: part ? 'fix' : full ? 'done' : '', full };
    });
  }
  // the bag's three tabs under the switch: seen in full (when), part of it (scroll on), or not yet
  function renderBag() {
    const B = session && session.bag;
    bagCheck.hidden = !lootOn || linesLead() || !GS().bagListShows(session, Date.now());
    if (!lootOn) return;
    // the list goes once the start flip is done, so its time stays in Notices
    if (B && B.startT && st.bagNoted !== B.startT) { st.bagNoted = B.startT; st.noted.bag = null; noteOf('bag', 'done', 'Bag counted: Equip, Use and Etc', B.startT); }
    for (const { tab, state, full } of bagTabStates(B)) {
      const li = bagCheck.querySelector('[data-k="bag-' + tab + '"]');
      li.className = state;
      li.lastChild.textContent = state === 'fix' ? 'Scroll to its top and bottom, slowly' : state === 'done' ? 'Seen at ' + timeOfDay(full) : 'Open it in your bag';
    }
  }
  // the pop out's potion clocks and session length tick every second between frames
  const ticker = setInterval(() => {
    if (!root.isConnected) { clearInterval(ticker); return; }
    closeDue(Date.now());
    if (!strip.hidden) guard('the pop-out panel', () => { renderClocks(Date.now()); favAge(); drawAsk(); autoTab(); });
  }, 1000);

  function renderPots(s) {
    const body = pots.tBodies[0];
    const list = s ? Object.values(s.slots).filter(sl => sl.id || sl.used).sort((a, b) => a.key.localeCompare(b.key)) : [];
    // redrawn only when a row changes: a price button keeps its focus between frames
    const key = JSON.stringify([list.map(sl => [sl.key, sl.id, sl.name, sl.big ? sl.big.v : sl.count, sl.used, sl.price]), !!viewing, Object.keys(pictures.Icons).length]);
    if (key === potsKey) return;
    potsKey = key;
    body.replaceChildren(...list.map(sl => el('tr', {},
      el('td', {}, sl.key.replace(/^p\d+$/, '·')),
      el('td', {}, pictures.Icons[sl.id] ? el('img', { class: 'g-ico', src: pictures.Icons[sl.id], alt: '' }) : null, sl.name),
      el('td', { class: 'n' }, viewing ? '·' : fmt(sl.big ? sl.big.v : sl.count)), el('td', { class: 'n' }, fmt(sl.used)),
      el('td', { class: 'n' }, sl.id && !viewing ? el('button', { type: 'button', class: 'g-price', title: sl.name + ' price, ' + fmt(sl.price) + '. Set what you paid', 'aria-label': sl.name + ' price, ' + fmt(sl.price) + '. Set what you paid', onclick: e => editPrice(e.currentTarget, sl) }, fmt(sl.price)) : fmt(sl.price || 0)),
      el('td', { class: 'n' }, fmtK(sl.used * (sl.price || 0))))));
    if (!list.length) body.append(el('tr', {}, el('td', { colspan: '6' }, 'Your quickslot potions show up here once the game is shared.')));
  }
  function editPrice(btn, sl) {
    editing = true;
    const box = el('input', { type: 'number', min: '0', value: String(sl.price), 'aria-label': sl.name + ' price' });
    const done = keep => {
      if (!editing) return;
      editing = false; potsKey = null;
      const v = Math.round(+box.value);
      if (keep && v >= 0 && isFinite(v)) {
        prices[sl.id] = v; jset(KEY_PRICES, prices);
        if (session) { session.prices[sl.id] = v; for (const x of Object.values(session.slots).concat(session.retired || [])) if (x.id === sl.id) x.price = v; }
      }
      render();
    };
    box.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    box.addEventListener('blur', () => done(true));
    btn.replaceWith(box); box.focus(); box.select();
  }

  function showMap() {
    mapMobs = mobsOf(mapId).sort((a, b) => b.count - a.count);   // the card draws a column for each
    if (mapMobs.length) store.set('grind.groundMobs', mapMobs.slice(0, 3).map(m => m.id).join(','));   // the native look's ground walks these on the other tabs
    const a = avgExp(mapId);
    mapNote.textContent = a ? 'From the game\'s own data. Kills a minute is your EXP a minute ÷ ' + Math.round(a) + ', the average EXP a kill here. In a party it counts your own kills, from the EXP lines.' : '';
  }

  /* ----- the Now grinding card, and this session on its band ----- */
  const iconOf = (id, name) => pictures.Icons[id] ? el('img', { src: pictures.Icons[id], alt: name }) : null;
  const usedOf = (s, id) => Object.values(s.slots).concat(s.retired || []).filter(x => String(x.id) === String(id)).reduce((a, x) => a + x.used, 0);
  // the panel's top strip goes shorter still: Remains <Tomb> II is Tomb II, and Line 1 <Area 2> is Line 1 Area 2
  const panelMap = id => shortMap(id).replace(/^.*<([^>]+)>\s+(\S.*)$/, '$1 $2').replace(/[<>]/g, '');
  // the band's line, as what to draw, so it's drawn again only when what it says changes: the minutes, EXP an hour against your
  // usual, EXP gained, mesos with the verdict, the Lemon and Meat counts for the whole session (and the main potion, when
  // it's something else), and the next level
  function bandParts(s, o, mains, R) {
    const usual = GS().standing(lastRows, { mapId: mapOfNow(s), exceptId: s.id, metric: 'expHr', value: null }).usual;
    const pick = expPick(o, 'run', usual), dur = fmtDur(o.mins), min = /^(\d+) min$/.exec(dur), main = mains[0];
    const count = (ids, name) => ({ pic: ids.find(id => pictures.Icons[id]), name, n: ids.reduce((a, id) => a + usedOf(s, id), 0) });
    return [{ cls: 't', v: min ? min[1] : dur, label: min ? 'min' : '' },
      { cls: 'y', v: pick.value != null ? fmtK(pick.value) : '·', label: 'an hour', vs: pick.vs && { up: pick.vs.up, text: pick.vs.text + ' vs usual' } },
      { cls: 'b', v: fmt(o.exp), label: 'EXP' },
      R && R.total != null ? { cls: R.total < 0 ? 'r' : 'g', v: money(R.total), label: 'mesos' } : null,
      R && R.verdict ? { verdict: R.verdict } : null,
      count(LEMON_IDS, 'Lemons'), count(MEAT_IDS, 'Meat'),
      main && !LEMON_IDS.includes(+main.id) && !MEAT_IDS.includes(+main.id) ? count([+main.id], plural(main.name)) : null,
      o.hrsToLevel != null && s.level ? { cls: 'b', pre: 'Lv ' + (s.level + 1) + ' in', v: fmtDur(o.hrsToLevel * 60) } : null].filter(Boolean);
  }
  const bandPart = p => p.say ? el('span', { class: 'g-nm' }, p.say)
    : p.verdict ? el('span', { class: 'g-nk v ' + (p.verdict === 'Profitable' ? 'up' : 'down') }, p.verdict)
      : p.name ? el('span', { class: 'g-nk pic' }, iconOf(p.pic, p.name), el('b', {}, fmt(p.n)))
        : el('span', { class: 'g-nk ' + p.cls }, p.pre || null, el('b', {}, p.v), p.label || null, p.vs ? arrowed(el('em', { class: p.vs.up ? 'up' : 'down' }), p.vs.text) : null);
  let bandKey = null;
  // page G's left column: the lead, then Time, EXP, Lemons, Meat, the main other potion and Level N in, each a plain row. Mesos and the
  // verdict moved to What it earned on the right. bandParts and bandPart stay for the band's words (nothing draws them now)
  function nowParts(s, o, mains) {
    const usual = GS().standing(lastRows, { mapId: mapOfNow(s), exceptId: s.id, metric: 'expHr', value: null }).usual;
    const pick = expPick(o, 'run', usual), main = mains[0];
    const count = (ids, name) => ({ pic: ids.find(id => pictures.Icons[id]), label: name, v: fmt(ids.reduce((a, id) => a + usedOf(s, id), 0)) });
    const avg = app ? perKill(s, mapOfNow(s)) : null, kp = avg ? killsPerMin(o.earnHr, avg) : null;
    return { lead: { v: pick.value != null ? fmtK(pick.value) : '·', vs: pick.vs && { up: pick.vs.up, text: pick.vs.text + ' vs usual' }, clock: clockLine(o), party: partyLine(s), share: shareLine(s),
      small: app ? fmtDur(o.mins) + (kp ? ' · ' + fmtKills(kp.perMin) + ' kills a minute' : '') : null },
      rows: [{ label: 'Time', v: fmtDur(o.mins) }, { label: 'EXP', v: fmt(o.exp) }, count(LEMON_IDS, 'Lemons'), count(MEAT_IDS, 'Meat'),
        main && !LEMON_IDS.includes(+main.id) && !MEAT_IDS.includes(+main.id) ? count([+main.id], plural(main.name)) : null,
        o.hrsToLevel != null && s.level ? { label: 'Level ' + (s.level + 1) + ' in', v: fmtDur(o.hrsToLevel * 60) } : null].filter(Boolean) };
  }
  function renderNow(s, o, mains, R) {
    V.newRun.draw(going() && !viewing);
    if (viewing) return;   // a saved run folds the card to its title bar and button row
    const parts = s ? nowParts(s, o, mains) : st.sharing ? { say: 'Your session starts with your next EXP' } : {};   // before sharing the steps say how to start
    const key = JSON.stringify(parts);
    if (key === bandKey) return;
    bandKey = key;
    V.nowSay.hidden = !parts.say; V.nowSay.textContent = parts.say || '';
    V.nowLead.parentNode.hidden = !parts.lead; V.nowRows.hidden = !parts.rows;
    if (parts.lead) V.nowLead.replaceChildren(el('b', { class: 'g-gbig' }, parts.lead.v), el('span', { class: 'g-glbl' }, 'EXP an hour'),
      ...(parts.lead.vs ? [arrowed(el('em', { class: parts.lead.vs.up ? 'up' : 'down' }), parts.lead.vs.text)] : []));
    V.nowClock.hidden = !(parts.lead && parts.lead.clock); V.nowClock.textContent = parts.lead && parts.lead.clock || '';
    V.nowParty.hidden = !(parts.lead && parts.lead.party); V.nowParty.textContent = parts.lead && (parts.lead.share || parts.lead.party) || '';
    V.nowSmall.hidden = !(parts.lead && parts.lead.small); V.nowSmall.textContent = parts.lead && parts.lead.small || '';
    V.nowRows.replaceChildren(...(parts.rows || []).map(r => el('div', { class: 'k-row' },
      el('span', { class: 'g-nl' }, ...(r.pic ? [iconOf(r.pic, r.label)] : []), r.label), el('span', { class: 'g-nv' }, r.v))));
    void bandParts; void bandPart; void R;
  }
  // the level: as read, else this session's, else the newest saved run's
  function levelNow() {
    if (st.level) return st.level;
    if (session && session.level) return session.level;
    let newest = null;
    for (const r of lastRows) if (r.level_end != null && (!newest || Date.parse(r.started_at) > Date.parse(newest.started_at))) newest = r;
    return newest ? newest.level_end : null;
  }
  // a saved run being viewed folds the card to its title bar and button row
  function renderCard() {
    nowCard.update({ fold: !!viewing, nums: going() || st.sharing, sharing: st.sharing, session: going(), label: going() ? 'Now grinding' : 'This map',   // page G: a run that's going is Now grinding, even while its share is down
     
      mobs: mapMobs, mobIds: mapMobs.map(m => m.id), D: drops, sprites: mobSprites, L: lootIdx, cls: classNow(), level: levelNow(),
      noMap: !mapId, lemon: pictures.Icons[LEMON_IDS[0]] || null });
    const log = PICKUPS && session && !viewing ? GS().logOf(session) : null;
    loadTotals(); drawShareAsk(); renderSecDrops();
    if (appView) appView.update({ rates: ratesFor(), session: going(), sharing: st.sharing, noMap: !mapId, mobs: mapMobs, D: drops, cls: classNow(), level: levelNow(), lootOn,
      log, total: session && !viewing ? lootTotal : null,
      ended: viewing ? endedOf(viewing) : null });
  }
  /* ----- the shared drop rates (spec 2026-12-18-community-drop-rates-design.md) ----- */
  // A finished run's kills and pickups (GrindSession.dropRows) go to drop_log for the player it belongs to, and everyone's together come
  // back as a rate beside each drop (drop-rates.js). Nothing is sent before the notice has shown, in Drops here or over a run that ended, nor
  // while it is up: there is still time to turn it off (this tab's notice: another tab open on Grind may send once it was seen)
  // as the device has it now: Turn off in another tab counts here too
  const shareNow = () => { const v = store.get(KEY_SHARE); if (v) share = v; return share; };
  function setShare(v) { share = v; store.set(KEY_SHARE, v); if (v === 'off') jset(KEY_DROPQ, []); sendDrops(); render(); syncSettings(); }
  // the notice: what is sent, with Turn off right there; signed out, what signing in would add. Got it or Turn off puts it away
  let askKey = null;
  function drawShareAsk() {
    shareNow();
    const on = !!api.saveDrops && share !== 'on' && share !== 'off', inn = signedIn(), key = on + '|' + inn;
    if (key !== askKey) {
      askKey = key;
      for (const box of askEls) {
        box.hidden = !on; box.classList.toggle('out', !inn);
        const b = (words, cls, go) => el('button', { type: 'button', class: 'k-btn sm' + cls, onclick: go }, words);
        box.replaceChildren(...(!on ? [] : [el('p', {}, inn ? 'Your runs help fill in the drop rates. No names are sent.' : 'Sign in and your runs help fill in the drop rates. No names are sent.'),
          el('div', {}, inn ? b('Got it', ' key k', () => setShare('on')) : b('Sign in', ' key k', () => signIn()), b(inn ? 'Turn off' : 'No thanks', '', () => setShare('off')))]));
      }
    }
    if (inn && !share && askUp()) { share = 'seen'; store.set(KEY_SHARE, share); }
    if (dropHeld && !askUp()) sendDrops();
  }
  // the notice is on screen, still unanswered. The app's big window can be hidden and not know it, so there only the panel's counts
  let dropHeld = false;
  const askUp = () => !askEls[0].hidden && ((popOpenNow && askEls[0].getClientRects().length > 0) || (!app && !document.hidden && !!appView && appView.dropsShow()));
  function keepDrops() {
    const sent = jget(KEY_DROPPED, []);
    if (shareNow() === 'off' || !session.owner || !api.saveDrops || sent.includes(session.id)) return;
    jset(KEY_DROPPED, sent.concat(session.id).slice(-50));   // two tabs close the same run: it goes once
    const ver = ((document.getElementById('credit-ver') || {}).textContent || 'local').slice(0, 20);
    const rows = GS().dropRows(session, ver).map(r => Object.assign({ id: crypto.randomUUID(), owner: session.owner }, r));
    if (rows.length) { jset(KEY_DROPQ, jget(KEY_DROPQ, []).concat(rows).slice(-100)); sendDrops(); }
  }
  // one row at a time, so one the account refuses doesn't hold up the rest: it goes to the back and the next try is in a minute, then two, up to an hour
  let dropBusy = false, dropT = null, dropWait = 60000, dropOut = Promise.resolve(), dropGone = 0;
  function sendDrops() {
    shareNow(); dropHeld = share !== 'on' && share !== 'off' && (!share || askUp());
    if (dropHeld) return;
    const uid = me(), row = uid && api.saveDrops && shareNow() !== 'off' && !dropBusy && !dropT ? jget(KEY_DROPQ, []).find(r => r.owner === uid) : null;
    if (!row) return;
    const { owner, ...bare } = row, rest = () => jget(KEY_DROPQ, []).filter(r => r.id !== row.id), gone = dropGone;
    dropBusy = true;
    dropOut = api.saveDrops(bare).then(() => { dropBusy = false; dropWait = 60000; jset(KEY_DROPQ, rest()); sendDrops(); },
      () => { dropBusy = false; jset(KEY_DROPQ, shareNow() === 'off' ? [] : gone === dropGone ? rest().concat(row) : rest()); dropT = setTimeout(() => { dropT = null; sendDrops(); }, dropWait); dropWait = Math.min(3600000, dropWait * 2); });
  }
  function removeDrops() {
    if (!signedIn() || !api.removeDrops) return Promise.reject(new Error('Sign in first'));
    const uid = me();
    dropGone++; jset(KEY_DROPQ, jget(KEY_DROPQ, []).filter(r => r.owner !== uid));
    return dropOut.then(() => api.removeDrops());   // one on its way lands first, so it goes too
  }
  // everyone's totals, asked once an hour at most while Drops here is on show, and kept on the device unless they're big
  const TOTALS_MS = 3600000, TOTALS_KEPT = 300000;
  let totals = jget(KEY_TOTALS, null), totalsT = 0, rateIdx = null, rateOfT = null;
  function loadTotals() {
    const now = Date.now();
    if (!api.dropTotals || now - totalsT < 600000 || (totals && now - totals.t < TOTALS_MS && now >= totals.t)) return;
    if (!subOn('drops') && !(appView && appView.dropsShow())) return;
    totalsT = now;
    api.dropTotals().then(T => { totals = { t: Date.now(), T }; rateIdx = null; if (JSON.stringify(T).length < TOTALS_KEPT) jset(KEY_TOTALS, totals); render(); }, () => { /* the column stays on dots, asked again in 10 minutes */ });
  }
  // what Drops here needs of it: key changes when the numbers do, cell the words for a row, extra the new drops as rows, foot the small line, view an item opened
  // a drop the pickup lines can't tell: no name on file, or a name two drops share (Lemon), so the count could be the other one's
  let twins = null;
  function untold(id) {
    if (!lootIdx) return false;
    if (!twins) { const n = {}; for (const i in drops.items) { const x = lootIdx.items[i]; if (x) (n[x[0] + x[1]] = n[x[0] + x[1]] || []).push(+i); } twins = new Set(Object.values(n).filter(l => l.length > 1).flat()); }
    return !lootIdx.items[id] || twins.has(+id);
  }
  const NO_RATE = { d: 0, k: 0, players: 0, killers: 0, maps: [], words: '', either: null, untold: true };
  function ratesFor() {
    if (!drops || !window.DropRates) return null;
    if (!rateIdx || rateOfT !== drops) { rateIdx = window.DropRates.index(totals && totals.T, data.maps, data.mobs, drops.mobs); rateOfT = drops; }
    const X = rateIdx, of = (mob, id) => untold(id) ? NO_RATE : X.item(mob, id);
    return { key: (totals ? totals.t : 0) + (lootIdx ? 'i' : ''),
      cell: (mob, id) => { const r = of(mob, id); return { text: r.either ? 'either' : r.words || '·', dim: !!r.either || r.d < 3 }; },
      extra: (mob, caught) => X.fresh(mob).map(id => { const w = lootEach(id); return { id, name: lootName(id), n: (caught && caught.get(id)) || 0, npcEach: lootIdx && lootIdx.items[id] ? lootIdx.items[id][2] : 0, price: w.src === 'fm' ? w.each : null, cozy: null, fm: w.src === 'fm', fresh: true }; }),
      foot: mob => { const k = X.kills(mob), p = X.players(mob); return k ? fmt(k) + ' kills by ' + fmt(p) + (p === 1 ? ' player' : ' players') + '. What was picked up, so the real rate is a bit higher' : 'Rates fill in as people grind here'; },
      view: (mob, id, back) => {
        const r = of(mob, id), at = drops.items[id] || {}, w = at.p ? { each: at.p, src: 'fm' } : lootEach(id), src = lootPic(id), name = b => (data.mobs[b] || [''])[0];
        const row = m => el('div', { class: 'dr-row' }, el('span', {}, panelMap(m.map), el('small', {}, fmt(m.d) + ' in ' + fmt(m.k) + ' kills')), el('b', {}, window.DropRates.words(m.d, m.k, r.players, r.killers) || '·'));
        return el('div', { class: 'dr-view' }, el('button', { type: 'button', class: 'dr-back', onclick: back }, 'Back'),
          el('div', { class: 'dr-head' }, src ? el('img', { src, alt: '' }) : null, el('b', nameTip(lootName(id)), shortName(lootName(id))), el('span', {}, w.each ? (w.src === 'fm' ? '' : 'NPC ') + fmtK(w.each) : 'no price yet')),
          el('b', { class: 'dr-big' }, r.words || '·'),
          el('p', {}, r.either ? 'From ' + r.either.map(name).join(' or ') + '. They all drop it, so it can\'t be told which one did. ' + fmt(r.d) + ' picked up in ' + fmt(r.k) + ' kills of them together.'
            : r.k ? fmt(r.d) + ' picked up in ' + fmt(r.k) + ' ' + name(mob) + ' kills, all maps.' : r.untold ? "The pickup lines can't tell this one apart, so it has no rate." : 'Nobody has counted a kill for it yet.'),
          r.maps.length ? el('h3', {}, 'By map') : null, ...r.maps.slice(0, 12).map(row));
      } };
  }
  // Drops here in the panel's Run (one panel step 2): the page's Drops here at panel width with the NPC column left out. Monster chips when
  // more than one lives here, then Item, Got and FM for the one picked; five rows, then Show more and Show less (the part scrolls past 20em)
  // The map is the one picked or read, also under Last session. A saved run on show has its own. Got is the run's the panel shows
  let sDropsKey = null, sMob = null, sMore = false, sItem = null;
  const pickedOf = s => s.savedCard ? s.savedCard.log || [] : PICKUPS ? GS().logOf(s).rows : [];
  function renderSecDrops() {
    const run = stripSession(), own = run && run !== ended ? mapOfNow(run) : mapId;
    const N = window.GrindNow, mobs = own === mapId ? mapMobs : mobsOf(own).sort((a, b) => b.count - a.count);
    const caught = PICKUPS && run && mapOfNow(run) === own ? new Map(pickedOf(run).map(r => [r.id, r.count])) : null;
    const L = drops && mobs.length ? N.dropList(mobs.map(m => m.id), drops, classNow(), levelNow(), caught) : null;
    if (!mobs.some(m => m.id === sMob)) { sMob = mobs.length ? mobs[0].id : null; sMore = false; }
    const X = ratesFor(), i = mobs.findIndex(m => m.id === sMob), mob = mobs[i], rows = L && i >= 0 ? L.groups[i].rows.concat(X ? X.extra(sMob, caught) : []) : [];
    if (sItem && (sItem.mob !== sMob || !rows.some(r => r.id === sItem.id))) sItem = null;
    const key = JSON.stringify([sItem, X && X.key, sMob, sMore, mobs.map(m => m.id), rows.map(r => [r.id, r.n, r.price, r.you]), !!drops, !!lootIdx, !!caught]);
    if (key === sDropsKey) return;
    sDropsKey = key;
    const pic = id => lootIdx && lootIdx.items[id] ? cellPic(lootIdx.items[id][3]) : null;
    const go = (item, to) => { sItem = item; SP.sec.scrollTop = 0; renderSecDrops(); const b = SP.sDrops.querySelector(to); if (b) b.focus({ preventScroll: true }); };
    if (sItem) { const id = sItem.id; SP.sDrops.replaceChildren(X.view(sMob, id, () => go(null, '[data-item="' + id + '"] button'))); if (subOn('drops')) overlay.fit(); return; }
    SP.sDrops.replaceChildren(...[
      el('h3', { class: 'g-sh' }, el('span', {}, 'Drops here'), mob && rows.length ? el('small', {}, mob.name + ' · ' + (caught ? rows.filter(r => r.n > 0).length + ' of ' + rows.length + ' seen' : rows.length + ' drops')) : null),
      mobs.length > 1 ? el('div', { class: 'g-mobrow' }, ...mobs.map(m => el('button', { type: 'button', class: 'g-mchip', 'aria-pressed': String(m.id === sMob), onclick: () => { sMob = m.id; sMore = false; SP.sec.scrollTop = 0; renderSecDrops(); } }, m.name))) : null,
      !mobs.length ? el('p', { class: 'g-snote' }, 'Pick your map to see what drops here.')
        : !rows.length ? el('p', { class: 'g-snote' }, drops ? 'No drops logged for this one yet.' : '·')
        : window.GrindNow.table({ el, fmtK }, ['Got', 'Rate', 'FM'], (sMore ? rows : rows.slice(0, 5)).map(r => ({ id: r.id, src: pic(r.id), name: r.name, got: r.n, rate: X && X.cell(sMob, r.id), open: () => go({ mob: sMob, id: r.id }, '.dr-back'),
          fm: r.cozy || r.fm ? r.price : null, cozy: r.cozy, tag: r.fresh ? el('span', { class: 'k-tag dr-new' }, 'new') : r.you ? el('span', { class: 'k-tag y' }, 'For you') : null }))),
      X && rows.length ? el('p', { class: 'g-snote dr-foot' }, X.foot(sMob)) : null,
      rows.length > 5 ? el('div', { class: 'g-sfoot' }, el('span', {}, (sMore ? 'All ' : '5 of ') + rows.length), el('button', { type: 'button', class: 'g-smore', onclick: () => { sMore = !sMore; if (!sMore) SP.sec.scrollTop = 0; renderSecDrops(); } }, sMore ? 'Show less' : 'Show more')) : null].filter(Boolean));
    if (subOn('drops')) overlay.fit();
  }
  // Picked up in the panel's Run (one panel step 3): What you picked up as Item, Got and Worth, five rows then Show more, the total as the foot.
  // items null: Count my loot is off
  // All runs by map (spec 2026-12-17-run-tab, ship 2): gotAll over This run, gotMap a map opened, gotItem an item opened ({ k: its id or name, name })
  let sLootKey = null, sLootMore = false, sLootArgs = [[], null], gotAll = false, gotMap = null, gotItem = null;
  const lootK = v => (v < 0 ? '−' : '') + fmtK(Math.abs(v)), note = w => el('p', { class: 'g-snote' }, w);
  function goGot(map, item) {
    const held = SP.sLoot.contains(SP.sLoot.ownerDocument.activeElement);
    gotMap = map; gotItem = item; sLootMore = false; SP.sec.scrollTop = 0;
    drawGot();
    const to = held && SP.sLoot.querySelector('.g-hback, [aria-pressed="true"]');   // the keyboard stays in the part
    if (to) to.focus({ preventScroll: true });
  }
  function renderSecLoot(items, total) { sLootArgs = [items, total]; drawGot(); }
  function drawGot() {
    const [items, total] = sLootArgs, all = gotAll || gotItem ? allLoot() : null;
    const key = JSON.stringify([items, total, sLootMore, !!lootIdx, !!drops, gotAll, gotMap, gotItem, all]);
    if (key === sLootKey) return;
    sLootKey = key;
    const held = [...SP.sLoot.querySelectorAll('button')].indexOf(SP.sLoot.ownerDocument.activeElement);
    const open = r => Object.assign({ open: () => goGot(gotMap, { k: r.k, name: r.name }) }, r);
    const list = (rows, sum) => [window.GrindNow.table({ el, fmtK: lootK }, ['Got', 'Worth'], (sLootMore ? rows : rows.slice(0, 5)).map(open)), lootFoot(['Worth in all ', el('b', {}, sum == null ? '·' : lootK(sum))], rows.length)];
    const scope = () => el('div', { class: 'g-mobrow', role: 'group', 'aria-label': 'Which runs' }, ...[[false, 'This run'], [true, 'All runs by map']].map(([a, w]) =>
      el('button', { type: 'button', class: 'g-mchip', 'aria-pressed': String(a === gotAll), onclick: () => { gotAll = a; if (a && oldLoot.err) oldLoot.key = null; goGot(null, null); } }, w)));
    const m = gotAll && all && gotMap != null ? all.maps.find(x => x.id === gotMap) : null;
    SP.sLoot.replaceChildren(...(gotItem ? itemFrom(gotItem, all)
      : m ? [gotBack('Back to maps', null), el('h3', { class: 'g-sh' }, el('span', {}, panelMap(m.id)), el('small', {}, ranFor(m))),
        ...list(m.rows.map(r => ({ k: r.k, id: typeof r.k === 'number' ? r.k : null, src: lootPic(r.k), name: lootName(r.k), got: r.n, worth: r.worth })), m.worth)]
      : gotAll ? [scope(), ...lootMapList(all)]
      : [scope(), !items ? note('Turn on Count my loot to see what you pick up.') : !items.length ? note('Nothing picked up yet.') : null, ...(items && items.length ? list(items, total) : [])]).filter(Boolean));
    const again = held >= 0 && SP.sLoot.querySelectorAll('button')[held];   // new loot redraws it: the keyboard stays where it was
    if (again) again.focus({ preventScroll: true });
    if (subOn('got')) overlay.fit();
  }
  const lootFoot = (words, n) => el('div', { class: 'g-sfoot' }, el('span', {}, ...words), n > 5 ? el('button', { type: 'button', class: 'g-smore', onclick: () => { sLootMore = !sLootMore; if (!sLootMore) SP.sec.scrollTop = 0; drawGot(); } }, sLootMore ? 'Show less' : 'Show more') : null);
  const gotBack = (words, map) => el('button', { type: 'button', class: 'g-smore g-hback', onclick: () => goGot(map, null) }, words);
  const ranFor = m => m.runs + (m.runs === 1 ? ' run · ' : ' runs · ') + fmtDur(m.mins);
  const lootPic = k => typeof k === 'number' && lootIdx && lootIdx.items[k] ? cellPic(lootIdx.items[k][3]) : null;
  const lootName = k => typeof k !== 'number' ? k : lootIdx && lootIdx.items[k] ? lootIdx.items[k][1] : drops && drops.items[k] ? drops.items[k].n : 'Something without a name';
  const lootEach = k => GS().worthOf(k, lootIdx && lootIdx.items[k] ? lootIdx.items[k][2] : 0);
  const mapRow = (m, n, sub) => el('button', { type: 'button', class: 'bx-sr pick g-lmap', onclick: () => { gotAll = true; goGot(m.id, null); } }, el('span', { class: 'nm' }, panelMap(m.id)), el('span', { class: 'num' }, n), el('small', {}, sub));
  const lootWaits = all => !all ? note('Looking through your runs.') : all.err ? note("Couldn't load your saved runs. Go to All runs by map and press it to try again.") : null;
  function lootMapList(all) {
    if (!all) return [lootWaits(all)];
    const ms = all.maps;
    return [lootWaits(all), !ms.length && !all.err ? note('No loot kept yet. It fills in as you grind with Count my loot on.') : null,
      ...(sLootMore ? ms : ms.slice(0, 5)).map(m => mapRow(m, lootK(m.worth), ranFor(m) + (m.mins >= 10 ? ' · ' + lootK(m.worth / m.mins * 60) + ' an hour' : ''))),
      ms.length > 5 ? lootFoot([(sLootMore ? 'All ' : '5 of ') + ms.length], ms.length) : null,
      all.left ? note(all.left + (all.left === 1 ? ' older run' : ' older runs') + " can't be split by map, so " + (all.left === 1 ? "it's" : "they're") + ' left out.') : null];
  }
  // an item opened: the maps it came from over every run, and the monsters there known to drop it (the game never says which one did)
  function itemFrom(it, all) {
    const id = typeof it.k === 'number' ? it.k : null, src = lootPic(it.k);
    const from = all ? all.maps.map(m => ({ m, r: m.rows.find(r => r.k === it.k) })).filter(x => x.r).sort((a, b) => b.r.n - a.r.n) : [];
    const w = id != null ? lootEach(id) : { each: from.length ? from[0].r.each : 0 };
    const mobs = [...new Map(from.flatMap(x => mobsOf(x.m.id)).map(b => [b.id, b])).values()].filter(b => id != null && drops && (drops.mobs[b.id] || []).includes(id));
    return [gotBack('Back', gotMap), itemHead(src ? el('img', { src, alt: '' }) : el('i'), it.name, el('b', { class: 'g-kn' }, w.each ? fmtK(w.each) : '·'), !w.each ? 'no price yet' : w.src === 'fm' ? 'FM price' : 'what an NPC pays'),
      el('h3', { class: 'g-sh' }, el('span', {}, 'Came from'), el('small', {}, 'all your runs')), lootWaits(all),
      ...from.map(x => mapRow(x.m, fmt(x.r.n), ranFor(x.m))),
      all && !from.length ? note("We don't know which map this came from.") : null,
      ...(from.length && id != null && drops ? [el('h3', { class: 'g-sh' }, el('span', {}, 'Likely from')),
        ...(mobs.length ? mobs.map(b => el('div', { class: 'bx-sr g-hres' }, dropperPic(b.id), el('span', { class: 'nm' }, b.name), el('span', { class: 'g-hlv' }, 'Lv ' + b.level))) : [note('No monster there has it on our drop list.')])] : [])];
  }
  // every run's loot by map, the running one as it is now; null while the saved ones are on their way. The account's runs are listed without
  // their loot, so it's asked for when All runs or an item is open, and again only when another run is in the list
  const oldLoot = { key: null, by: null, err: false, n: 0 }, allMemo = { key: null, old: null, rows: null, out: null };
  let liveLoot = { key: null, row: null };
  function allLoot() {
    const far = lastRows.filter(r => !('card' in r) && !(session && r.id === session.id)), key = JSON.stringify([me(), far.map(r => r.id + r.ended_at)]);
    if (!far.length) { if (oldLoot.key !== key || !oldLoot.by) Object.assign(oldLoot, { key, by: new Map(), err: false, n: oldLoot.n + 1 }); }
    else if (oldLoot.key !== key && subOn('got')) {
      const n = oldLoot.n + 1;
      if (JSON.parse(oldLoot.key || '[null]')[0] !== me()) oldLoot.by = null;   // another player: nothing of the last one's
      Object.assign(oldLoot, { key, n, err: false });
      api.listGrindLoot().then(xs => new Map(xs.map(x => [x.id, x])), () => null).then(by => {
        if (n !== oldLoot.n) return;
        oldLoot.err = !by; oldLoot.by = by || new Map();
        drawGot();
      });
    }
    if (!oldLoot.by || !lootIdx) return null;
    const s = session, K = s && s.pick, lk = s ? JSON.stringify([s.id, K && K.ev && K.ev.length, s.minutes.length, s.mapId, s.mapNow, s.mode, (s.boxed || []).length]) : null;
    if (lk !== liveLoot.key) liveLoot = { key: lk, row: s && s.minutes.length ? GS().toRow(s) : null };
    if (allMemo.key !== lk || allMemo.old !== oldLoot.by || allMemo.rows !== lastRows) {
      const ofCard = c => c ? { maps: c.maps, log: c.log, items: c.loot && c.loot.items } : null;
      const runs = lastRows.filter(r => !s || r.id !== s.id).concat(liveLoot.row || []).map(r => Object.assign({}, r, { got: 'card' in r ? ofCard(r.card) : oldLoot.by.get(r.id) }));
      Object.assign(allMemo, { key: lk, old: oldLoot.by, rows: lastRows, out: GS().lootByMap(runs, k => (lootIdx.cells[String(k).slice(1)] || {}).ids || [], k => lootEach(k).each) });
    }
    return Object.assign({ err: oldLoot.err }, allMemo.out);
  }
  // for the run the panel shows, the last one too, whatever run the page has open: the pickup lines' rows, the bag's list when they name nothing
  function panelLoot(s, saved) {
    const R = s ? GS().result(s, saved ? s.tLast : Date.now()) : null;
    if (!R) return renderSecLoot(lootOn ? [] : null, null);
    if (R.mode !== 'loot') return renderSecLoot(null, null);
    const log = pickedOf(s), pic = id => lootIdx && lootIdx.items[id] ? cellPic(lootIdx.items[id][3]) : null;
    renderSecLoot(log.length ? log.map(r => ({ k: r.id != null ? +r.id : r.name, id: r.id, src: pic(r.id), name: r.name, got: r.count, worth: r.value }))
      : R.loot && R.loot.items.length ? window.GrindNow.pickedRows(R.loot, [], lootIdx || { cells: {} }, Infinity, drops).rows.map(r => { const ids = ((lootIdx && lootIdx.cells[r.cell]) || {}).ids || []; return { k: ids.length === 1 ? +ids[0] : r.name, src: cellPic(r.cell), name: r.name, got: r.n, worth: r.fm ? r.fm * r.n : r.value }; })
      : [], log.length ? log.reduce((a, r) => a + r.value, 0) : R.loot ? R.loot.value : null);
  }
  // Home in the panel (spec 2026-12-15-home-first): your character (deps.character, what Home's ClassicRank card kept), what you ate with
  // your place on Top eaters, then your record and boxes opened, all in columns (spec 2026-12-16-home-look-and-item-search). The board and the box count are asked only while Home is open, at most every 5 minutes (deps.board is Home's own ask)
  let sHomeKey = null, meKey = null, meEl = null, homeL = null, hBoard = null, hBoxes = null, homeAt = 0, homeUid = null;
  function homeAsk() {
    const uid = pqUid();
    if (uid !== homeUid) { homeUid = uid; homeAt = 0; hBoard = hBoxes = null; }   // another player: nothing of the last one's
    if (!signedIn() || Date.now() - homeAt < 5 * 60000) return;
    homeAt = Date.now();
    Promise.all([deps.board ? deps.board().catch(() => null) : null, api.countBoxOpens ? api.countBoxOpens().catch(() => null) : null])
      .then(([b, n]) => { if (uid !== homeUid) return; hBoard = b; hBoxes = n; renderSecHome(); });
  }
  function renderSecHome() {
    const L = homeL, who = deps.character ? deps.character(openHome) : null;
    if (!L) return;   // the runs aren't listed yet
    const rows = [], ate = [];   // [label, number, picture or hover]
    let place = '', behind = '';
    if (L.sessions) {
      rows.push(['Best EXP/hr', L.best.expHr ? fmtK(L.best.expHr.v) : '·'], ['Time grinding', fmtDur(L.mins)]);
      if (L.kills && L.kills.n > 0) rows.push(['Monsters killed', fmtK(L.kills.n), 'Worked out from your EXP and what the monsters on your maps give']);
      for (const [label, n, id] of [['Lemons', L.lemon.used, 2010005], ['Meat', L.meat.used, 2010003], ['Other potions', L.other.drinks, 2000002]]) if (n > 0) ate.push([label, fmt(n), id]);   // (a White Potion's picture)
    }
    const me = hBoard && signedIn() ? hBoard.rows.find(r => r.me) : null;
    if (me) { const pl = Number(me.place), gap = Number(hBoard.rows[0].eaten) - Number(me.eaten), at = window.GrindCard.ordinal(pl);
      if (who) place = at; else behind = at + ' on Top eaters';
      if (pl > 1 && gap > 0) behind += (behind ? ' · ' : '') + fmt(gap) + ' behind 1st'; }
    if (hBoxes > 0 && signedIn()) rows.push(['Boxes opened', fmt(hBoxes)]);
    // the card's three: what you ate, your place, the stamps on the card you are on (as Top eaters' own stamp card counts them)
    const T = window.GrindAllTime, eaten = L.sessions ? L.lemon.used + L.meat.used + L.other.drinks : 0, step = jget(KEY_STEP, null);
    const three = [[eaten < 1e6 ? fmt(eaten) : fmtK(eaten), 'eaten'], place && [place, me.players ? 'of ' + fmt(me.players) : 'on Top eaters', 'on'], [T.cardOf(eaten, claims.on ? claimRows.length : Math.floor(eaten / T.CARD_EATS)).on, 'stamps', '', ' of 10']].filter(Boolean);
    const key = JSON.stringify([rows, ate, three, behind, step, L.sessions, who && who.key, !!lootIdx]);
    if (key === sHomeKey) return;
    sHomeKey = key;
    if (who && who.key !== meKey) { meKey = who.key; meEl = who.node(); }   // built only when it changed, so its picture doesn't blink
    const cell = (v, label, src, title) => el('div', Object.assign({ class: 'g-cell' }, title ? { title } : {}), src ? el('img', { src, alt: '' }) : null, el('div', {}, el('b', {}, v), el('small', {}, label)));
    const box = meEl && meEl.querySelector('.g-me-three');
    if (box) box.replaceChildren(...three.map(([v, label, cls, of]) => el('div', { class: cls || '' }, el('b', {}, String(v), of ? el('i', {}, of) : null), el('small', {}, label))));
    const src = step && lootIdx && lootIdx.items[step.id] ? cellPic(lootIdx.items[step.id][3]) : null;
    const next = el('div', { class: 'g-nextup' }, el('h3', {}, 'YOUR PATH', el('button', { type: 'button', class: 'g-smore', onclick: () => pickSec('path') }, step ? 'See all steps ›' : 'Open Path ›')),
      step ? el('div', { class: 'g-nx' }, src ? el('img', { src, alt: '' }) : null, el('div', {}, el('b', {}, step.title), step.line ? el('small', {}, step.line) : null), step.gain ? el('b', { class: 'g-gain' }, step.gain) : null)
        : el('p', { class: 'g-snote' }, 'Read your stats there first.'));
    const part = (head, small, body) => el('div', { class: 'g-hpart' }, el('h3', { class: 'g-sh' }, el('span', {}, head), small ? el('small', {}, small) : null), body);
    const by = who && who.by ? who.by() : null;
    SP.homeB.replaceChildren(...[who ? meEl : null, next,
      ate.length || behind ? part('Eaten', behind, ate.length ? el('div', { class: 'g-cells g-ate' }, ate.map(([l, v, id]) => cell(v, l, lootIdx ? cellPic(lootIdx.items[id][3]) : null))) : null) : null,
      part('Your record', L.sessions ? L.sessions + (L.sessions === 1 ? ' run' : ' runs') : '', [L.sessions ? null : el('p', { class: 'g-snote' }, 'Your record starts with your first run.'),
        rows.length ? el('div', { class: 'g-cells' + (rows.length > 3 ? ' four' : '') }, rows.map(([l, v, t]) => cell(v, l, null, t))) : null]), by].filter(Boolean));
    if (popOpenNow && strip.dataset.sec === 'home') overlay.fit();
  }
  // the find boxes (spec 2026-12-16-home-look-and-item-search; Prices' opens an item on its FM prices, below): any item, its Cozy price and what drops it. GrindNow.itemList and findItems do the
  // finding; the prices (data/item-prices.json) load the first time a box is used
  // nxIdx and nxImg: the same for the NX items, pets and Setup, on a sheet of their own (data/nx-icons); nxCell: their cells by game id
  let nxIdx = null, nxImg = null, nxCell = new Map(), nxName = new Map(), nxLoad = null;
  let itemsAll = null, gearAll = {}, itemsDate = '', itemsDay = '', itemsLoad = null, itemsFail = false;
  // (without its pictures the names still do, and the pictures are tried again by the next one to ask)
  const nxSheet = () => nxLoad = nxLoad || Promise.all([dataFile('nx-icons.json'), picture('data/nx-icons.png').catch(() => null)]).then(([X, im]) => {
    nxIdx = X; nxImg = im; nxCell = new Map(X.items.map(([id, , c]) => [id, c == null ? null : 'nx' + c])); nxName = new Map(X.items);
    if (!im) nxLoad = null;
    return X;
  }).catch(e => { nxLoad = null; throw e; });
  function loadItems() {
    if (itemsLoad) return;
    itemsFail = false;
    itemsLoad = Promise.all([dataFile('item-prices.json'), drops || dataFile('grind-drops.json'), nxSheet(), loadSheet()]).then(([P, D, X]) => {
      itemsAll = window.GrindNow.itemList(lootIdx, D, P, X); gearAll = P.gear || {};
      itemsDate = P.date; itemsDay = PF.day(P.date);
    }).catch(() => { itemsLoad = null; itemsFail = true; }).then(() => { for (const k in finders) renderFind(finders[k]); if (FV.view === 'favs') drawFavs(); drawHover(); PF.drawFeet(); });
  }
  function openIn(B, name, fav) { B.open = name; B.more = false; if (B.k === 'prices') { newPrice(); PR.fav = fav || null; B.F.style.minHeight = ''; } renderFind(B); SP.sec.scrollTop = 0; }
  function findNew(B) { openIn(B, null); }
  function findClear(B) { B.q.value = ''; findNew(B); }
  const FOUND = 7, FOUND_MORE = 40, DROPPERS = 5;
  function renderFind(B) {
    const q = B.q.value.trim(), F = B.F, had = F.contains(F.ownerDocument.activeElement);
    F.hidden = !q; B.base.classList.toggle('under', !!q); B.first = null;
    if (!q) F.replaceChildren();
    else if (!itemsAll) F.replaceChildren(el('p', { class: 'g-snote' }, itemsFail ? "Couldn't load the items. Type again to try again." : 'Getting the items.'));
    else {
      const hits = window.GrindNow.findItems(q, itemsAll, data.mobs, levelNow()), price = B.k === 'prices';
      // (Prices never opens one by itself: opening asks HeneFM)
      const one = hits.length === 1 && !price ? hits[0] : hits.find(h => h.name === B.open);
      if (hits.length) B.first = hits[0].name;
      F.replaceChildren(...(!one ? hitList(B, hits) : price ? priceView(B, one) : itemView(B, one, hits.length > 1)));
    }
    if (!q) F.style.minHeight = '';
    // the button pressed is gone: the keyboard goes to the first one there now (or, after Show more, the first new one)
    if (had) { const b = F.querySelectorAll('button')[B.more && !B.open ? FOUND : 0]; if (b) b.focus({ preventScroll: true }); }
    findFit(B);
  }
  // the tallest it was while there are words (Show more's long list aside), so the panel doesn't jump with the letters. In em, as the text can shrink
  function findFit(B) {
    if (!B.F.hidden && !B.more && B.F.offsetHeight) B.F.style.minHeight = B.F.offsetHeight / parseFloat(getComputedStyle(B.F).fontSize) + 'em';
    if (popOpenNow && strip.dataset.sec === B.k) overlay.fit();
  }
  const itemPic = it => { const src = it.cell != null ? cellPic(it.cell) : null; return src ? el('img', { src, alt: '' }) : el('i'); };
  const moreRow = (B, words, can) => el('div', { class: 'g-sfoot' }, el('span', {}, words), can ? el('button', { type: 'button', class: 'g-smore', onclick: () => { B.more = true; renderFind(B); } }, 'Show more') : null);
  function hitList(B, hits) {
    if (!hits.length) return [el('p', { class: 'g-snote' }, 'No item by that name. Try one word of it.')];
    const shown = hits.slice(0, B.more ? FOUND_MORE : FOUND), n = hits.length;
    return [...shown.map(it => el('button', { type: 'button', class: 'bx-sr pick g-hres', onclick: () => openIn(B, it.name) }, itemPic(it),
      el('span', { class: 'nm', ...nameTip(it.name) }, shortName(it.name)), el('span', { class: it.price ? 'num' : 'g-hno' }, it.price ? fmtK(it.price) : it.npc ? 'NPC ' + fmtK(it.npc) : 'no price yet'),
      el('small', {}, !it.mobs.length ? 'No monster on our drop list' : it.mobs.length === 1 ? data.mobs[it.mobs[0]][0] : it.mobs.length + ' monsters'))),
    n > shown.length ? moreRow(B, shown.length + ' of ' + n + (B.more ? '. Type more of the name.' : ''), !B.more) : null].filter(Boolean);
  }
  // a monster's picture: the first frame of its walk, no bigger than 2.15em (28 px where the row's text is 13)
  function dropperPic(id) {
    const S = mobSprites && mobSprites[id]; if (!S) return el('i');
    const k = Math.min(1, 28 / S[0], 28 / S[1]) / 13, em = v => (v * k).toFixed(3) + 'em';
    return el('i', {}, el('i', { class: 'g-hmob', style: 'width:' + em(S[0]) + ';height:' + em(S[1]) + ';background-image:url(' + new URL('sprites/mobs/' + id + '.png', location.href).href + ');background-size:' + em(S[0] * S[2]) + ' 100%' }));
  }
  // a link out of the panel: the app's panel can't open a window of its own, so the page does
  const outLink = (href, o, ...kids) => el('a', Object.assign({ href, target: '_blank', rel: 'noopener', onclick: e => { if (app) { e.preventDefault(); window.open(href, '_blank'); } } }, o), ...kids);
  const backBtn = B => el('button', { type: 'button', class: 'g-smore g-hback', onclick: () => findNew(B) }, 'Back to results');
  // an item's picture, name and price, small the words under the price
  const itemHead = (pic, name, price, small) => el('div', { class: 'g-item' }, pic, el('b', { class: 'g-me-nm', ...nameTip(name) }, shortName(name)), el('div', {}, price, el('small', {}, small)));
  const cozyHead = (it, pic) => itemHead(pic, it.name, !it.price ? el('b', { class: 'g-kn' }, it.npc ? fmtK(it.npc) : '·') : outLink('https://cozy.markets/items/' + it.cozy, { class: 'g-kn', title: 'Open on Cozy Markets' }, fmtK(it.price)),
    it.price ? (it.sold ? 'FM price' : 'asking price, few sales') : it.npc ? 'what an NPC pays' : 'no price yet');
  const cozySays = () => el('p', { class: 'g-snote' }, 'Prices from Cozy Markets, ' + itemsDay);
  function itemView(B, it, back) {
    const ms = B.more ? it.mobs : it.mobs.slice(0, DROPPERS);
    return [back ? backBtn(B) : null, cozyHead(it, itemPic(it)),
      it.ids.length ? el('button', { type: 'button', class: 'g-smore g-hsee', onclick: () => seeShops(it.name) }, onCozy() ? 'See it in Prices' : 'See shops') : null,
      el('h3', { class: 'g-sh' }, el('span', {}, 'Dropped by'), it.mobs.length > 1 && levelNow() != null ? el('small', {}, 'nearest your level first') : null),
      ...(it.mobs.length ? ms.map(m => el('div', { class: 'bx-sr g-hres' }, dropperPic(m), el('span', { class: 'nm' }, data.mobs[m][0]), el('span', { class: 'g-hlv' }, 'Lv ' + data.mobs[m][1])))
        : [el('p', { class: 'g-snote' }, 'No monster on our drop list.')]),
      ms.length < it.mobs.length ? moreRow(B, ms.length + ' of ' + it.mobs.length, true) : null,
      it.price ? cozySays() : null].filter(Boolean);
  }
  /* ----- Prices: an item's FM prices and shops, from HeneFM through functions/api/fm.js (spec 2026-12-17-fm-price-check) ----- */
  // it: the item open; id: the one of its game ids asked about; stats: [[stat, at least, 0 for any]]; ans: the answer, or err 'slow' or 'busy', neither while
  // it's on its way; at: when it was asked; n: an answer to an older question is dropped. fav: the favorite it was opened from. by, star, full, head, picks and out are the parts drawn
  const PR = { it: null, id: null, stats: [], more: false, tab: 'shops', ans: null, err: '', at: 0, n: 0, t: null, fav: null };
  const SHOPS = 5, NEW_STAT = 500, isGear = id => Math.floor(id / 1e6) === 1 && !nxCell.has(id), picked = () => PR.stats.filter(s => s[1]);
  // HeneFM's stats: what to pick, and the short word in a shop's row. The last is only ever in a row
  const FM_STATS = [['watk', 'Weapon attack', 'ATT'], ['matk', 'Magic attack', 'M.ATT'], ['str', 'STR', 'STR'], ['dex', 'DEX', 'DEX'], ['int', 'INT', 'INT'], ['luk', 'LUK', 'LUK'],
    ['acc', 'Accuracy', 'ACC'], ['avoid', 'Avoidability', 'AVOID'], ['wdef', 'Weapon defense', 'DEF'], ['mdef', 'Magic defense', 'M.DEF'], ['hp', 'HP', 'HP'], ['mp', 'MP', 'MP'], ['speed', 'Speed', 'SPEED'], ['jump', 'Jump', 'JUMP'],
    ['crit_rate', 'Critical rate', 'CRIT'], ['crit_damage', 'Critical damage', 'CRIT DMG'], ['attack_power', 'Attack power', 'POWER'], ['upgrade_slots', 'Slots left', 'slots'], ['upgrade_count', '', 'scrolled']];
  const mesos = n => n < 1e4 ? fmt(n) : fmtK(n);   // whole under 10,000, where 1,999 and 2,000 are two prices
  // the player's choice, HeneFM's prices or Cozy's (priceFrom in index.html). On Cozy nothing here asks HeneFM but Favorites, which are HeneFM's
  const PF = deps.prices, onCozy = () => PF.on() === 'cozy';
  function newPrice() { PR.n++; clearTimeout(PR.t); Object.assign(PR, { it: null, id: null, stats: [], more: false, tab: 'shops', ans: null, err: '', fav: null }); priceTab('look'); }
  function seeShops(name) {
    const B = finders.prices;
    loadItems(); B.q.value = name; openIn(B, name); pickSec('prices');
    (B.F.querySelector('.g-hback') || B.q).focus({ preventScroll: true });
  }
  function askPrices(wait) {
    const n = ++PR.n; clearTimeout(PR.t);
    PR.ans = null; PR.err = ''; PR.more = false; PR.at = Date.now();
    if (!PR.id) return;
    const ask = { id: PR.id, min: Object.fromEntries(picked()), history: true };
    const go = async () => {
      let ans = null, err = 'busy';
      try {
        // signed in, the shared cap doesn't turn this player away (functions/api/fm.js)
        const token = api.token ? await api.token().catch(() => null) : null;
        const r = await fetch(deps.fmUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(token ? Object.assign({ token }, ask) : ask) }), j = await r.json();
        if (r.ok) ans = j; else if (j.slow) err = 'slow';
      } catch (e) { /* busy */ }
      if (n !== PR.n) return;
      PR.ans = ans; PR.err = ans ? '' : err;
      drawPrices(); PF.drawFeet();
    };
    if (wait) PR.t = setTimeout(go, wait); else go();
  }
  /* ----- the hover price (spec 2026-12-20-hover-price): hover any item and a card over the open tab says its HeneFM price ----- */
  // seen: what the last look said (a key) and the answer; shown: the answer on the card; last: when a look last said it; sheet: HeneFM's prices
  // for every Use, Etc and NX item with a picture { at, items: { id: [usual, sellers, cheapest] } }, asked once an hour (got) on the first hover
  const HV = { seen: null, shown: null, last: 0, sheet: null, got: 0, tried: -Infinity, asking: false, t: null };
  const HOVER_KEEP = 6000, SHEET_AGE = 3600000;
  HV.box = el('div', { class: 'g-hov', role: 'status', hidden: '' });
  HV.box.addEventListener('click', e => { if (e.target.closest('a') || !HV.shown || !HV.shown.name) return; if (!popOpenNow) toggleOpen(); seeShops(HV.shown.name); });
  strip.appendChild(HV.box);
  // what a look says: one item (a name and its ids), look-alikes, or nothing. The title's pick among look-alikes counts as one item
  function hoverOf(r) {
    if (!r || !r.ok) return null;
    const ids = r.title && r.title.name ? r.title.ids : r.ids, names = [...new Set(ids.map(id => (lootIdx.items[id] ? lootIdx.items[id][1] : nxName.get(id) || '').trim()))];
    return names.length === 1 ? { key: 'i' + ids.join(), name: names[0], ids, cell: r.cell } : { key: 'a' + r.cell, alike: names, cell: r.cell };
  }
  // a look's answer: the card shows once two looks in a row agree, stays while they do and HOVER_KEEP after, and the next agreed answer takes its place
  function hoverSaw(r, now) {
    const h = hoverOf(r), same = h && HV.seen && HV.seen.key === h.key;
    HV.seen = h;
    if (h && same) { HV.last = now; if (!HV.shown || HV.shown.key !== h.key) { HV.shown = h; hoverSheet(now); drawHover(); } }
    else if (HV.shown && h && h.key === HV.shown.key) HV.last = now;
    clearTimeout(HV.t);
    if (HV.shown) HV.t = setTimeout(() => { HV.shown = null; drawHover(); }, Math.max(0, HV.last + HOVER_KEEP - now));
  }
  // HeneFM's sheet through /api/fm, for the ids it has pictures of, a thousand at a time (its limit): once on the first hover and again when it's an hour
  // old; one that didn't come is asked again a minute on at the soonest (the server gives the whole site one sheet a minute)
  function hoverSheet(now) {
    if (onCozy()) { loadItems(); return; }
    if (HV.asking || !deps.fmUrl || (HV.sheet && now - HV.got < SHEET_AGE) || now - HV.tried < 60000) return;
    HV.tried = now;
    HV.asking = true;
    const ask = ids => fetch(deps.fmUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) }).then(r => r.ok ? r.json() : null).catch(() => null);
    (async () => {
      await nxSheet().catch(() => {});
      const ids = Object.keys(lootIdx.items).filter(id => /^(Use|Etc)$/.test(lootIdx.items[id][0])).map(Number).concat([...nxCell].filter(([, c]) => c).map(([id]) => id));
      // the first has to come; a later one that doesn't leaves its items out
      for (let k = 0; k < ids.length; k += 1000) {
        const j = await ask(ids.slice(k, k + 1000));
        if (!k) PF.came(j);
        if (j && j.at) { if (k) Object.assign(HV.sheet.items, j.items); else { HV.sheet = j; HV.got = Date.now(); } drawHover(); }
        else if (!k) break;
      }
    })().catch(() => {}).then(() => { HV.asking = false; drawHover(); });
  }
  // the card: open, over the top of the tab with the picture, the name, the usual price big, then cheapest, shops and NPC, and HeneFM's credit.
  // Closed or on the slim line: one line over the panel. Nothing marks a cheapest under the usual (HeneFM doesn't accept deal finding)
  function drawHover() {
    const h = HV.shown, b = HV.box;
    if (!h) { b.hidden = true; b.replaceChildren(); return; }
    const line = !popOpenNow || look() !== 'tile', src = cellPic(h.cell), pic = () => src ? el('img', { src, alt: '' }) : null;
    b.className = 'g-hov' + (line ? ' line' : '') + (h.name ? ' go' : '');
    const cozy = onCozy();
    b.title = h.name ? cozy ? 'Open it in Prices' : 'See the shops in Prices' : '';
    if (h.alike) {
      const what = h.alike.every(n => / Scroll/.test(n)) ? 'scrolls' : 'items';
      b.replaceChildren(...(line ? [pic(), el('b', {}, 'One of ' + h.alike.length + ' look-alike ' + what)]
        : [el('div', { class: 'g-hovt' }, pic(), el('b', {}, 'One of ' + h.alike.length + ' ' + what + ' that look the same')), el('p', { class: 'g-hovs' }, 'Hold the hover a moment.')]));
    } else {
      // the id with a price (two ids can share a name), the one with the most shops
      const S = cozy ? itemsAll : HV.sheet;
      // an NX item has no NPC price, and its gear has one price on the sheet (as native view)
      const nx = !h.ids.some(id => lootIdx.items[id]), npc = Math.max(...h.ids.map(id => +(lootIdx.items[id] || [])[2] || 0)), when = cozy ? itemsDay : PF.age(PF.sheet(), Date.now());
      // gear has no one price on the sheet: its shops go by its stats, a click away (as native view)
      const gear = !nx && h.ids.every(id => id < 2000000);
      // [the usual price, HeneFM's shops or Cozy's sales this week, HeneFM's cheapest]
      const it = cozy && S && !gear ? S.find(i => i.ids.includes(h.ids[0])) : null;
      const p = !S ? null : cozy ? it && it.price ? [it.price, it.sales] : null : h.ids.map(id => S.items[id]).filter(Boolean).sort((x, y) => y[1] - x[1])[0];
      const none = gear ? 'Gear goes by its stats.' : cozy ? S ? 'Cozy has no price for this one.' : itemsFail ? "Cozy's prices aren't loading right now." : "Getting Cozy's prices."
        : S ? 'No shops have it right now.' : HV.asking ? 'Getting prices from HeneFM.' : "HeneFM's prices aren't loading right now.";
      const row = (k, v) => [el('dt', {}, k), el('dd', {}, v)];
      const credit = el('span', {}, 'Prices from ', cozy ? outLink('https://cozy.markets/', {}, 'Cozy') : outLink('https://henefm.com', {}, 'HeneFM'), when ? ', ' + when : '');
      if (line) b.replaceChildren(pic(), el('b', {}, h.name), ...(p ? [el('span', { class: 'n' }, mesos(p[0])), p[2] ? el('i', {}, 'cheapest ' + mesos(p[2])) : null] : [el('i', {}, gear ? 'by its stats' : cozy ? 'no price' : !S ? (HV.asking ? 'getting prices' : 'no prices right now') : 'no shops have it')]));
      else b.replaceChildren(el('div', { class: 'g-hovt' }, pic(), el('b', {}, h.name)),
        ...(p ? [el('div', { class: 'g-hovn' }, el('div', { class: 'g-hovb' }, mesos(p[0]), el('small', {}, 'usual price')),
          el('dl', {}, ...(cozy ? [] : row('Cheapest', p[2] ? mesos(p[2]) : '·')), ...(p[1] == null ? [] : row(cozy ? 'Sales this week' : 'Shops', fmt(p[1]))), ...(nx ? [] : row('NPC', fmt(npc)))))]
          : [el('p', { class: 'g-hovs' }, none + (nx ? '' : ' NPC '), nx ? null : el('span', { class: 'n' }, fmt(npc)))]),
        el('div', { class: 'g-hovf' }, credit, el('span', {}, cozy ? 'Click for Prices' : 'Click for the shops')));
    }
    b.style.top = line ? '' : Math.round(SP.secRow.getBoundingClientRect().top - strip.getBoundingClientRect().top) + 'px';
    b.hidden = false;
  }
  // the stats as words, the short ones of FM_STATS: ATT 8, 5 slots
  const statWord = (w, v) => /^[a-z]/.test(w) ? v + ' ' + w : w + ' ' + v;
  /* Favorites, the second sub tab: up to ten items with their stats, asked together (spec 2026-12-18-prices-favorites). HeneFM forbids finding underpriced
     listings, so the rows stay in the order they were saved, and nothing sorts, colours or marks one by how its cheapest compares with the usual price */
  // list: [{ id, name, min }]; got: the numbers by favorite, for the ones in sent; from: how old the oldest is; asked: when it was asked; n: an answer to an older question is dropped
  const FAVS = 10, FAV_OLD = 300000, FAV_AGAIN = 60000;
  const favKey = f => f.id + JSON.stringify(Object.entries(f.min).sort(([a], [b]) => (a < b ? -1 : 1)));
  function savedFavs() {
    const L = jget('grind.priceFavs', []), whole = (v, most) => Number.isInteger(v) && v >= 1 && v <= most;
    return (Array.isArray(L) ? L : []).filter(f => f && whole(f.id, 99999999) && typeof f.name === 'string' && f.name.trim() && f.min && typeof f.min === 'object' && !Array.isArray(f.min)
      && Object.keys(f.min).length <= 3 && Object.entries(f.min).every(([k, v]) => whole(v, 9999) && FM_STATS.some(([s, w]) => w && s === k))).slice(0, FAVS);
  }
  const FV = { view: 'look', list: savedFavs(), got: new Map(), sent: new Set(), from: 0, asked: 0, busy: false, err: '', n: 0 };
  const favNow = () => ({ id: PR.id, name: PR.it.name, min: Object.fromEntries(picked()) });
  // on or off; false when there are ten already
  function flipFav(f) {
    const k = favKey(f), had = FV.list.some(x => favKey(x) === k);
    if (!had && FV.list.length >= FAVS) return false;
    FV.list = had ? FV.list.filter(x => favKey(x) !== k) : FV.list.concat(f);
    jset('grind.priceFavs', FV.list);
    return true;
  }
  const starBtn = (name, onclick) => el('button', { type: 'button', class: 'g-star', 'aria-label': 'Favorite, ' + name, onclick });
  const lightStar = (b, on) => { attr(b, 'aria-pressed', String(on)); attr(b, 'title', on ? 'Take it off Favorites' : 'Add to Favorites'); put(b, on ? '★' : '☆'); };
  // the star on Look up: this item with exactly the stats picked now. full: the one that found no room
  function drawStar(full) {
    if (!PR.it || !PR.star) return;
    const k = favKey(favNow()), on = FV.list.some(x => favKey(x) === k);
    lightStar(PR.star, on);
    if (full) PR.fullKey = k;
    put(PR.full, PR.fullKey === k && !on && FV.list.length >= FAVS ? FAVS + ' is the most. Take one off first.' : '');
  }
  async function askFavs() {
    const L = FV.list.slice(), n = ++FV.n;
    Object.assign(FV, { busy: true, err: '', got: new Map(), sent: new Set(L.map(favKey)), asked: Date.now() });
    let rows = null, err = 'busy';
    try {
      const r = await fetch(deps.fmUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ favs: L.map(({ id, min }) => ({ id, min })) }) }), j = await r.json();
      if (r.ok && Array.isArray(j.rows) && j.rows.length === L.length) rows = j.rows; else if (j.slow) err = 'slow';
    } catch (e) { /* busy */ }
    if (n !== FV.n) return;
    FV.busy = false; FV.err = rows ? '' : err;
    // (by favorite, so one taken off meanwhile just has no row)
    if (rows) { FV.got = new Map(L.map((f, i) => [favKey(f), rows[i]])); FV.from = Date.now() - Math.max(...rows.map(w => w.ago || 0)) * 60000; }
    drawFavs();
  }
  const FAV_NUMS = ['cheapest', 'usual', 'shops'], noNum = f => { const w = FV.got.get(favKey(f)); return !w || FAV_NUMS.some(k => w[k] == null); };
  function priceTab(v) {
    FV.view = v; SP.sPrices.dataset.view = v;
    for (const b of FV.tabs.children) attr(b, 'aria-selected', String(b.dataset.v === v));
  }
  // Prices is looked at: Favorites asks when one is new or the numbers are old, a minute after some didn't come; Look up when its item was opened a while ago
  function seePrices() {
    if (FV.view === 'favs') {
      loadItems();
      const L = FV.list, due = FV.err || L.some(noNum) ? FV.asked + FAV_AGAIN : FV.from + FAV_OLD;
      if (L.length && (L.some(f => !FV.sent.has(favKey(f))) || (!FV.busy && Date.now() > due))) askFavs();
      drawFavs();
    } else if (PR.it && !onCozy()) { if (Date.now() - PR.at > 60000) askPrices(); drawPrices(); }
  }
  function openFav(f) {
    const B = finders.prices;
    loadItems(); B.q.value = f.name; openIn(B, f.name, f);
    (B.F.querySelector('.g-hback') || B.q).focus({ preventScroll: true });
  }
  function drawFavs() {
    const L = FV.list, btns = () => [...FV.box.querySelectorAll('button')], at = btns().indexOf(FV.box.ownerDocument.activeElement);
    const num = (f, k) => {
      const w = FV.got.get(favKey(f)), v = w ? w[k] : null, why = v == null ? FV.busy ? '' : "Couldn't load" : k === 'shops' ? '' : v ? fmt(v) + (k === 'usual' && w.common ? ', for the most common version' : '') : k === 'usual' ? 'No average price right now' : 'No shop has one right now';
      return el('td', Object.assign({ class: 'num' }, why ? { title: why } : {}), v == null ? '·' : k === 'shops' ? fmt(v) + (w.more ? '+' : '') : v ? mesos(v) : 'none');
    };
    const row = f => {
      const src = itemsAll ? pricePic(f.id) : null, has = FM_STATS.filter(([k]) => f.min[k]).map(([k, , w]) => statWord(w, f.min[k]));
      const star = starBtn(f.name, e => { e.stopPropagation(); flipFav(f); drawStar(); drawFavs(); });
      lightStar(star, true);
      // (the row takes the click, the name is the button the keyboard opens it with)
      return el('tr', { onclick: () => openFav(f) }, el('td', {}, star), el('td', {}, el('button', { type: 'button', class: 'g-fname' }, src ? el('img', { src, alt: '' }) : el('i'),
        el('span', nameTip(f.name), shortName(f.name), has.length ? el('small', {}, has.join(', ') + ' or more') : itemsAll && isGear(f.id) ? el('small', {}, 'any stats') : null))), ...FAV_NUMS.map(k => num(f, k)));
    };
    const th = (w, o) => el('th', Object.assign({ scope: 'col' }, o), w);
    FV.box.replaceChildren(...(L.length ? [el('table', {}, el('thead', {}, el('tr', {}, th('', { 'aria-label': 'Favorite' }), th('Item'), th('Cheapest', { class: 'num' }), th('Average', { class: 'num' }), th('Shops, 30 min', { class: 'num' }))), el('tbody', {}, L.map(row)))] : []));
    const none = !FV.busy && (FV.err || L.every(f => { const w = FV.got.get(favKey(f)); return !w || FAV_NUMS.every(k => w[k] == null); }));
    FV.foot.replaceChildren(...(!L.length ? ['Star an item on Look up and it shows here.'] : FV.busy ? ['Asking HeneFM.'] : FV.err === 'slow' ? ['Give it a minute.'] : none ? ["HeneFM isn't answering. Try again in a minute."]
      : [outLink('https://henefm.com', {}, 'Prices from HeneFM'), FV.age]));
    favAge();
    if (at >= 0) (btns()[Math.min(at, btns().length - 1)] || FV.tabs.lastChild).focus({ preventScroll: true });
    if (popOpenNow && strip.dataset.sec === 'prices') overlay.fit();
  }
  function favAge() { if (FV.from) { const m = Math.floor((Date.now() - FV.from) / 60000); put(FV.age, ' · ' + (m < 1 ? 'just now' : m + ' min ago')); } }
  FV.tabs = el('div', { class: 'g-ptabs', role: 'tablist' }, [['look', 'Look up'], ['favs', 'Favorites']].map(([v, w]) => el('button', { type: 'button', role: 'tab', 'data-v': v, onclick: () => { priceTab(v); seePrices(); SP.sec.scrollTop = 0; } }, w)));
  FV.box = el('div'); FV.age = el('span'); FV.foot = el('p', { class: 'g-snote', role: 'status' });
  SP.sPrices.prepend(FV.tabs); SP.sPrices.append(el('div', { class: 'g-favs' }, FV.box, FV.foot)); priceTab('look');
  // the foot: the open item's own answer says how old HeneFM's prices are, else the shared sheet
  SP.sPrices.append(PF.foot({ cozy: () => itemsDate, hene: () => PR.ans ? { of: PR.ans.asOf ?? null, came: PR.at, down: false } : PR.err === 'busy' ? { ...PF.sheet(), down: true } : PF.sheet() }));
  PF.onSwitch(() => {
    if (onCozy()) loadItems();   // (its date for the foot)
    for (const k in finders) { finders[k].F.style.minHeight = ''; renderFind(finders[k]); }   // (a tall shop list's room would push the foot out of sight)
    if (popOpenNow && strip.dataset.sec === 'prices' && FV.view === 'look') seePrices();
    if (HV.shown) hoverSheet(Date.now());
    drawHover();
  });
  const priceBack = B => PR.fav ? el('button', { type: 'button', class: 'g-smore g-hback', onclick: () => { findClear(B); priceTab('favs'); seePrices(); FV.tabs.lastChild.focus({ preventScroll: true }); } }, 'Back to favorites') : backBtn(B);
  // an item on Cozy: its usual price and the sales behind it. It has no shops and no stats to pick, and nothing asks HeneFM
  function cozyView(B, it) {
    const sales = it.sales > 0 ? ' · ' + fmt(it.sales) + (it.sales === 1 ? ' sale' : ' sales') + ' this week' : it.sales === 0 && !it.sold ? ' · no sales this week' : '';
    return [priceBack(B), itemHead(itemPic(it), it.name, it.price ? outLink('https://cozy.markets/items/' + it.cozy, { class: 'g-kn', title: 'Open on Cozy Markets' }, mesos(it.price)) : el('b', { class: 'g-kn' }, '·'), it.price ? (it.sold ? 'usual sold price' : 'usual asking price') + sales : ''),
      el('p', { class: 'g-snote' }, !it.price ? 'Cozy has no price for this one.' : 'Cozy has no shop list, only the usual price' + (it.ids.length && isGear(it.ids[0]) ? ', whatever its stats.' : '.'), it.price ? [' ', outLink('https://cozy.markets/items/' + it.cozy, {}, 'See it on Cozy')] : null)];
  }
  const startStats = () => { PR.stats = window.GrindNow.shopStats(PR.id, gearAll[PR.id]).map(k => [k, 0]); };
  function priceView(B, it) {
    if (onCozy()) return cozyView(B, it);
    if (!PR.it) {
      const f = PR.fav;
      PR.it = it; PR.id = f ? f.id : it.ids[0] || null; startStats();
      if (f) PR.stats = Object.entries(f.min).concat(PR.stats.filter(s => !f.min[s[0]])).slice(0, 3);
      askPrices();
    }
    const which = it.ids.length > 1 ? el('div', { class: 'g-pwhich', role: 'group', 'aria-label': 'Which ' + it.name }, it.ids.map((id, i) => {
      const src = pricePic(id);
      return el('button', { type: 'button', 'aria-label': it.name + ', ' + (i + 1) + ' of ' + it.ids.length, 'aria-pressed': String(id === PR.id), onclick: () => {
        PR.id = id; if (!isGear(id) || !picked().length) startStats();
        askPrices(); renderFind(B);
        const b = B.F.querySelector('.g-pwhich [aria-pressed="true"]'); if (b) b.focus({ preventScroll: true });
      } }, src ? el('img', { src, alt: '' }) : String(i + 1));
    })) : null;
    PR.by = el('small', { class: 'g-pby' }); PR.head = el('div'); PR.out = el('div', { class: 'g-pout', role: 'status' });
    PR.star = PR.id ? starBtn(it.name, () => drawStar(!flipFav(favNow()))) : null; PR.full = el('p', { class: 'g-snote g-pfull', role: 'status' });
    PR.picks = isGear(PR.id) ? el('div', { class: 'g-picks' }) : null;
    if (PR.picks) drawPicks();
    drawPrices(true);
    return [el('div', { class: 'g-ptop' }, priceBack(B), PR.by), which, el('div', { class: 'g-phead' }, PR.star, PR.head), PR.full, PR.picks, PR.out].filter(Boolean);
  }
  const cellOf = id => lootIdx.items[id] ? lootIdx.items[id][3] : nxCell.get(id), pricePic = id => { const c = cellOf(id); return c == null ? null : cellPic(c); };
  // the stats wanted, each at least this much, or any while its number is the faint one a standard piece has. A changed number waits a moment before it's asked
  function drawPicks(focus) {
    const ask = () => { askPrices(NEW_STAT); drawPrices(); }, free = () => FM_STATS.find(([k, w]) => w && !PR.stats.some(s => s[0] === k))[0], base = (gearAll[PR.id] || [0, {}])[1];
    PR.picks.replaceChildren(...PR.stats.map((s, i) => {
      const name = FM_STATS.find(([k]) => k === s[0])[1], std = base[s[0]] || 0, slots = s[0] === 'upgrade_slots', most = slots && std || 9999;
      const mark = () => { box.classList.toggle('on', !!s[1]); }, set = v => { v = Math.min(most, Math.max(0, v)); if (v !== s[1]) { s[1] = v; mark(); ask(); } };
      const num = el('input', { class: 'g-pnum', type: 'text', inputmode: 'numeric', maxlength: '4', autocomplete: 'off', value: s[1] || '', placeholder: String(std), 'aria-label': name + ', at least',
        oninput: () => { if (/^\d*$/.test(num.value)) set(+num.value); }, onblur: () => { num.value = s[1] || ''; } });
      // (the first + on the slots asks for a clean one, on any other stat for better than standard)
      const step = d => () => { set(s[1] ? s[1] + d : slots && d > 0 ? most === 9999 ? 1 : std : std + d); num.value = s[1] || ''; };
      const box = el('div', { class: 'g-pstat' },
        el('div', {}, el('select', { 'aria-label': 'Stat', title: name, onchange: e => { const had = s[1]; s[0] = e.target.value; s[1] = 0; if (had) ask(); else drawPrices(); drawPicks('.g-pstat:nth-child(' + (i + 1) + ') select'); } },
          FM_STATS.filter(([k, w]) => w && (k === s[0] || !PR.stats.some(o => o[0] === k))).map(([k, , short]) => el('option', Object.assign({ value: k }, k === s[0] ? { selected: '' } : {}), short === 'slots' ? 'Slots' : short))),
        el('button', { type: 'button', class: 'g-pany', title: 'Any', 'aria-label': 'Any ' + name, onclick: () => { num.value = ''; set(0); num.focus({ preventScroll: true }); } }, '×')),
        el('div', { class: 'g-pstep' }, el('button', { type: 'button', 'aria-label': 'One less', onclick: step(-1) }, '−'), num, el('button', { type: 'button', 'aria-label': 'One more', onclick: step(1) }, '+')));
      mark();
      return box;
    }), ...(PR.stats.length < 3 ? [el('button', { type: 'button', class: 'g-smore', onclick: () => { PR.stats.push([free(), 0]); drawPicks('.g-pstat:nth-child(' + PR.stats.length + ') select'); } }, 'Add a stat')] : []));
    const f = focus && PR.picks.querySelector(focus); if (f) f.focus({ preventScroll: true });
  }
  // a shop: where, then who and how long ago, the stats picked above (all it has is in the hover) and how many, the price
  function shopRow(s, gear) {
    const has = FM_STATS.filter(([k]) => s.stats[k]).map(([k, , w]) => [k, statWord(w, s.stats[k])]);
    const want = has.filter(h => PR.stats.some(p => p[0] === h[0])), top = (want.length ? want : has.slice(0, 3)).map(h => h[1]);
    return el('div', { class: 'g-shop' }, el('span', {}, 'CH ' + s.ch + ' · FM ' + s.room, el('small', {}, s.seller + (s.ago == null ? '' : ' · ' + (s.ago < 60 ? s.ago + 'm' : Math.floor(s.ago / 60) + 'h') + ' ago'))),
      el('span', gear ? { title: has.map(h => h[1]).join(', ') } : {}, (gear ? top.length ? top : ['No stats'] : []).concat(!gear || s.n > 1 ? '×' + fmt(s.n) : []).join(' · ')), el('b', { title: fmt(s.price) }, mesos(s.price)));
  }
  // what came back: the price on top, then the numbers, the line and the shops, or why there are none
  function drawPrices(first) {
    const { it, id, ans: a, err } = PR, gear = isGear(id), note = (...w) => el('p', { class: 'g-snote' }, ...w), pic = itemPic({ cell: (id && cellOf(id)) ?? it.cell });
    const hene = words => outLink('https://henefm.com/items/' + id, {}, words), wait = id && !a && !err, cozy = !wait && !(a && (a.usual != null || picked().length));
    drawStar();
    PR.by.replaceChildren(...(!id || err ? [] : [hene('Prices by HeneFM')]));
    PR.head.replaceChildren(cozy ? cozyHead(it, pic) : itemHead(pic, it.name, el('b', a && a.usual != null ? { class: 'g-kn', title: fmt(a.usual) } : { class: 'g-kn' }, a && a.usual != null ? mesos(a.usual) : '·'),
      wait ? 'asking HeneFM' : a.usual == null ? 'no price for these stats' : a.common ? 'average price, most common one' : gear ? 'average price' : 'average price each'));
    const out = [], above = it.price ? " The price above is Cozy's" + (gear ? ', for any stats.' : '.') : '';
    if (wait) out.push(note('Looking for shops.'));
    else if (!id) out.push(note("HeneFM can't look this one up, so there are no shops to show."));
    else if (err) out.push(note((err === 'slow' ? 'You looked up a lot of items. Give it a minute.' : "The shops couldn't load, HeneFM isn't answering.") + above));
    else {
      const cell = (v, w, title) => el('div', Object.assign({ class: 'g-cell' }, title ? { title } : {}), el('div', {}, el('b', {}, v), el('small', {}, w))), shown = a.shops.slice(0, PR.more ? a.shops.length : SHOPS);
      if (a.cheapest != null) out.push(el('div', { class: 'g-cells' }, cell(mesos(a.cheapest), 'Cheapest'), cell(fmt(a.sellers) + (a.common && a.full ? '+' : ''), a.sellers === 1 ? 'Shop' : 'Shops'),
        cell(fmt(a.sold), 'Sold in 24h', a.common ? 'Of the most common one' : '')));
      if (a.line && a.line.length > 1 && !gear) {
        const lo = Math.min(...a.line.map(p => p[1])), hi = Math.max(...a.line.map(p => p[1])), t0 = a.line[0][0], span = a.line[a.line.length - 1][0] - t0;
        const svg = lineSvg('0 0 200 32', P => P.setAttribute('d', a.line.map(([d, v], i) => (i ? 'L' : 'M') + ((d - t0) / span * 200).toFixed(1) + ' ' + (hi > lo ? 30 - (v - lo) / (hi - lo) * 28 : 16).toFixed(1)).join('')));
        svg.setAttribute('preserveAspectRatio', 'none');
        out.push(el('div', { class: 'g-ptrend', title: 'Between ' + mesos(lo) + ' and ' + mesos(hi) }, svg, el('small', {}, 'Listed, last 14 days')));
      }
      const tab = (k, w) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(PR.tab === k), onclick: () => { PR.tab = k; PR.more = false; drawPrices(); PR.out.querySelector('[aria-selected="true"]').focus({ preventScroll: true }); } }, w);
      if (!a.unknown) out.push(el('div', { class: 'g-ptabs', role: 'tablist' }, tab('shops', 'Active listings'), tab('sold', 'Sold')));
      if (PR.tab === 'sold' && !a.unknown) {
        // one row per day with sales, newest first, as far back as HeneFM goes (90 days). Gear: every version together
        const days = a.sales || [], SOLD = 7, left = PR.more ? days : days.slice(0, SOLD), day = d => new Date(d * 864e5).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
        if (!a.sales) out.push(note("Sales history couldn't load. Try again in a minute."));
        else if (!days.length) out.push(note('No sales in the last 90 days.'));
        else out.push(el('div', {}, el('h3', { class: 'g-sh' }, el('span', {}, 'Newest first'), el('small', { title: 'HeneFM keeps 90 days' }, 'last 90 days')),
          ...left.map(([d, n, mid, lo, hi]) => el('div', { class: 'g-shop' }, el('span', {}, day(d), el('small', {}, fmt(n) + ' sold')), el('span', {}, lo === hi ? '' : mesos(lo) + ' to ' + mesos(hi)), el('b', { title: 'median ' + fmt(mid) }, mesos(mid)))),
          days.length > SOLD ? el('div', { class: 'g-sfoot' }, el('span', {}, left.length + ' of ' + days.length + ' days'), el('button', { type: 'button', class: 'g-smore', onclick: () => {
            PR.more = !PR.more; drawPrices(); PR.out.querySelector('.g-smore').focus({ preventScroll: true }); } }, PR.more ? 'Show less' : 'Show more')) : null,
          el('p', { class: 'g-snote' }, 'The price on the right is the day\'s median.' + (!gear ? '' : picked().length ? " HeneFM doesn't split sales by stats, so these are every version." : ' Every version of the item together.'))));
      } else {
      if (!a.found) out.push(note(a.unknown ? "HeneFM doesn't list this one." : picked().length ? 'No shop has one like that right now.' : 'No shop has one right now.'));
      if (a.found) out.push(el('div', {}, el('h3', { class: 'g-sh' }, el('span', {}, 'Cheapest first'), a.past ? el('small', { title: 'HeneFM shows us the 100 cheapest. The rest are on its page.' }, '100 of ' + fmt(a.listed) + ' for sale') : null), ...shown.map(s => shopRow(s, gear)),
        a.found > SHOPS ? el('div', { class: 'g-sfoot' }, el('span', {}, shown.length + ' of ' + (a.full ? 'the ' + fmt(a.found) + ' cheapest' : fmt(a.found))), el('button', { type: 'button', class: 'g-smore', onclick: () => {
          PR.more = !PR.more; drawPrices(); PR.out.querySelector('.g-smore').focus({ preventScroll: true }); } }, PR.more ? 'Show less' : 'Show more')) : null));
      }
    }
    if (cozy && it.price && !err) out.push(cozySays());
    PR.out.replaceChildren(...out);
    // (once it came, what's shown is as tall as it is, so the foot stays right under it)
    if (!first) { finders.prices.more = PR.more; if (!wait) finders.prices.F.style.minHeight = ''; findFit(finders.prices); }
  }
  const endedAt = e => 'Run ended ' + (new Date(e.tLast).toDateString() === new Date().toDateString() ? 'at ' + timeOfDay(e.tLast) : dateOf(e.tLast));
  // How it went in the app: the Run summary's own numbers (renderEndSum), one row each, for a saved run
  function endedOf(e) {
    const mapId = mapOfNow(e), o = GS().stats(e, e.tLast, perKill(e, mapId)), R = GS().result(e, e.tLast), P = GS().profitOf(e, e.tLast);
    const usual = GS().standing(lastRows, { mapId, exceptId: e.id, metric: 'expHr', value: null }).usual;
    const r = GS().rateRun({ expHr: o.expHr, usual, mesosHr: P.perHr }), sold = GS().soldAll(R, soldPrice), S = GS().spotsOf(e), many = spotsWords(S, o.mins);
    const K = v => v == null ? '·' : (v < 0 ? '−' : '') + fmtK(Math.abs(v));
    const row = (label, value, sub, t) => ({ label, value, sub: sub || '', tone: t || '' });
    return { id: e.id, head: endedAt(e),
      expHr: o.expHr != null ? fmtK(o.expHr) : '·', profit: P.perHr != null ? sgnK(P.perHr) : '·', tone: tone(P.perHr), len: many || fmtDur(o.mins), small: fmtDur(o.mins) + (o.kpm != null ? ' · about ' + o.kpm.toFixed(1) + ' kills a minute' : ''),
      lemons: r.lemons, title: r.title, how: r.how, howTip: r.howTip, lemon: picOf(LEMON_IDS),
      rows: [row('EXP an hour', o.expHr != null ? fmtK(o.expHr) : '·', usual ? 'your usual here is ' + fmtK(usual) : '', o.expHr != null && usual && o.expHr > usual ? 'gold' : ''),
        row('EXP gained', fmt(o.exp), o.pct.toFixed(2) + '%'), row('Mesos an hour', P.perHr != null ? sgnK(P.perHr) : '·', 'after potions', tone(P.perHr)),
        row('Picked up', K(R.pickedUp), R.pickedUp != null ? 'mesos off the ground' : ''), row('Potions used', K(R.potions == null ? null : -R.potions), o.potUsed ? fmt(o.potUsed) + ' potions' : ''),
        row('Kept', K(P.total), '', tone(P.total)), ...(many ? spotRows(S, o.mins).map(([w, sub, v]) => row(w, v, sub)) : [])],
      sold: 'If you sold everything ' + (sold != null ? (sold >= 0 ? '+' : '−') + fmtK(Math.abs(sold)) : 'is not counted') };
  }

  /* ----- saved sessions, and all time from them ----- */
  // The account's runs are downloaded once per player, not after every save (500 of them with their minutes is megabytes a minute).
  // landed: what this page saved (the row) or deleted (null) since it asked, laid over that list
  const landed = new Map(), STALE_MS = 30 * 60000;
  let acct = { uid: null, at: 0, rows: null };
  const dropSaved = id => api.deleteGrind(id).then(() => { landed.set(id, null); });
  function accountRuns(again) {
    const uid = me();
    if (again || !acct.rows || acct.uid !== uid) {
      landed.clear();
      const ask = acct = { uid, at: Date.now(), rows: api.listGrind() };
      ask.rows.catch(() => { if (acct === ask) acct.rows = null; });   // it failed: asked again next time
    }
    return acct.rows.then(rows => {
      const was = new Map(rows.map(r => [r.id, r]));
      return [...landed].filter(([, r]) => r).map(([id, r]) => Object.assign({}, was.get(id), r)).concat(rows.filter(r => !landed.has(r.id)));
    });
  }
  function listSessions(again) {
    // signed in: the account's sessions plus any the account didn't take yet, which are kept on this device
    // a kept run with an owner is one the account didn't take, so it is newer than the account's copy
    const local = mineKept(), asker = me();   // whose they are
    const got = signedIn() ? accountRuns(again).catch(() => []).then(rows => rows.map(r => local.find(l => l.owner && l.id === r.id) || r)
      .concat(local.filter(l => !rows.some(r => r.id === l.id)))) : Promise.resolve(local);
    const mine = signedIn() && claims.on ? api.listClaims().catch(() => []) : Promise.resolve([]);
    return Promise.all([got, mine]).then(([rows, cl]) => {
      lastRows = rows; claimRows = cl; rowsFor = asker;
      renderLife();
      render();   // the band's usual and the card's level come from these rows
      listRuns();
    });
  }
  // Your runs: newest first, each a button that opens the run; the picture and the count for both potions, and the arrow against
  // your usual at its map
  const RUNS_SHOWN = 5;
  // New session, then Stop saves a run with nothing in it: it takes no row here (All time and the saved rows keep it)
  const emptyRun = r => !(r.exp > 0) && !(r.active_min >= 1);
  function listRuns() {
    const rows = lastRows, listed = rows.filter(r => !emptyRun(r));
    foldHas.runs = !!listed.length; showDetail();   // a player with no runs yet sees no empty row until a run starts
    if (!listed.length) { runsMore.hidden = true; sessions.replaceChildren(el('p', { class: 'g-note' }, signedIn() ? 'No saved sessions yet.' : 'No sessions yet. Signed out, they stay on this device.')); return; }
    const newest = listed.sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)), shown = runsOpen ? newest : newest.slice(0, RUNS_SHOWN);
    const lemonPic = picOf(LEMON_IDS), meatPic = picOf(MEAT_IDS);
    const pot = (pic, n, name) => el('span', { class: 'pot', title: fmt(n) + ' ' + name }, pic ? el('img', { src: pic, alt: name }) : name + ' ', el('b', {}, fmt(n)));
    sessions.replaceChildren(...shown.map(r => {
      const x = runRow(r, rows, { lemon: LEMON_IDS, meat: MEAT_IDS, fmtK, shortMap: panelMap });
      return el('button', { type: 'button', class: 'g-run k-dash' + (x.edge ? ' ' + x.edge : '') + (x.best ? ' best' : ''), onclick: () => openSession(r) },
        el('span', { class: 'where' }, el('b', x.spots ? { title: x.spots } : {}, x.map), el('small', {}, x.when, x.best ? el('span', { class: 'g-bestw' }, ' · your best') : null)),
        el('span', { class: 'xp' }, el('b', {}, x.expHr != null ? fmtK(x.expHr) : '·'), el('small', {}, 'an hour'), x.vs ? arrowed(el('em', { class: x.vs.sign === '▲' ? 'up' : 'down' }), x.vs.text) : null),
        pot(lemonPic, x.lemons, 'Lemons'), pot(meatPic, x.meat, 'Meat'), el('span', { class: 'ms' }, el('b', {}, x.mesos || '·')));
    }));
    runsMore.hidden = newest.length <= RUNS_SHOWN;
    runsMore.textContent = newest.length <= RUNS_SHOWN ? '' : runsOpen ? 'Show fewer' : 'Show more (' + (newest.length - RUNS_SHOWN) + ' older)';
    runsMore.setAttribute('aria-expanded', String(runsOpen));
  }
  function openSession(r) {
    // older sessions kept on this device have no minutes any more: they open without charts
    const full = 'card' in r || jget(KEY_LOCAL, []).some(x => x.id === r.id) ? Promise.resolve(r) : api.getGrind(r.id);
    return full.then(row => { viewing = GS().fromRow(row, eatCfg()); render(); setFold('g-detail', true); detail.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, e => setStatus("Couldn't open that session (" + e.message + ').'));
  }
  // all time: the listed sessions with the running one as it is now (its last save swapped for the live numbers)
  function renderLife() {
    lifeAt = Date.now();
    let rows = lastRows;
    if (session) {
      try { const r = GS().toRow(session); if (GS().keeps(session)) rows = rows.filter(x => x.id !== r.id).concat([r]); } catch (e) { /* not started yet */ }
    }
    const L = lifetime(rows, { now: Date.now(), lemon: LEMON_IDS, meat: MEAT_IDS, mobs: data.mobs, maps: data.maps });
    alltime.update(L, { since: 'since you started tracking' + (signedIn() ? '' : ', on this device') + ' · ' + L.sessions + ' run' + (L.sessions === 1 ? '' : 's'), claims: claimRows });
    foldHas.record = !!L.sessions; foldHas.life = !!(L.lemon.used || L.meat.used || L.other.drinks); showDetail();   // a new player with nothing eaten doesn't see it
    LF.other.textContent = L.other.used ? 'Plus ' + fmt(L.other.used) + ' other potions, ' + fmtK(L.other.cost) + ' mesos of them.' : '';
    const tot = (label, v, sub, cls) => el('div', { class: 'g-tot' }, el('div', { class: 'g-lbl' }, label), el('div', { class: 'g-tv ' + (cls || '') }, v), el('div', { class: 'g-tsub' }, sub));
    const hrs = L.mins / 60, levels = L.levelFrom != null && L.levelTo != null;
    LF.tots.replaceChildren(
      tot('Hours grinded', fmtDur(L.mins), L.days ? 'over ' + L.days + ' day' + (L.days === 1 ? '' : 's') : 'none yet'),
      tot('EXP gained', fmtK(L.exp), hrs ? fmtK(L.exp / hrs) + ' an hour on average' : '·', 'b'),
      tot('Levels gained', levels ? String(L.levelTo - L.levelFrom) : '·', levels ? L.levelFrom + ' → ' + L.levelTo : '·', 'y'),
      tot('Mesos earned', L.mesos != null ? (L.mesos >= 0 ? '+' : '−') + fmtK(Math.abs(L.mesos)) : '·',
        L.profit != null ? (L.profit >= 0 ? '+' : '−') + fmtK(Math.abs(L.profit)) + ' after potions' : 'not counted yet', 'g'),
      tot('Deaths', String(L.deaths), L.deaths ? 'one every ' + fmtDur(L.mins / L.deaths) : L.sessions ? 'none yet' : '·'));
    const top = L.maps.slice(0, 5);
    LF.maps.replaceChildren(...(top.length ? top.map((m, i) => el('div', { class: 'k-row g-mrow' }, el('span', { class: 'g-rk' }, String(i + 1)),
      el('span', { class: 'g-nl' }, shortMap(m.id), el('small', {}, m.expHr != null ? fmtK(m.expHr) + ' an hour' : '·')), el('span', { class: 'g-nv' }, fmtDur(m.mins))))
      : [el('p', { class: 'g-note' }, 'Your maps show up after your first session. They go by the map picked under This map.')]));
    const when = r => shortMap(r.map_id) + ' · ' + new Date(Date.parse(r.started_at)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const best = (label, b, v) => b ? el('div', { class: 'k-row g-bi' }, el('span', { class: 'g-nl' }, label, el('small', {}, when(b.row))), el('span', { class: 'g-nv' }, v(b.v))) : null;
    const bests = [best('Best EXP an hour', L.best.expHr, fmtK), best('Longest session', L.best.longest, fmtDur),
      best('Most Lemons in one go', L.best.lemons, fmt), best('Cheapest 1%', L.best.cheap1, fmtK)].filter(Boolean);
    LF.bests.replaceChildren(...(bests.length ? bests : [el('p', { class: 'g-note' }, 'Your bests show up after a session of 10 minutes or more.')]));
    const shade = m => !m ? 0 : m < 60 ? 1 : m < 150 ? 2 : 3;
    LF.days.replaceChildren(...L.daysList.map(d => el('i', { class: 'g-d' + shade(d.mins), 'data-day': d.date,
      title: new Date(d.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + (d.mins ? ' · ' + fmtDur(d.mins) : ' · no grinding') })));
    LF.daysNote.textContent = 'The last 30 days, darker is more time.' + (L.streak > 1 ? ' Best streak: ' + L.streak + ' days in a row.' : '');
    if (overlay.win() && popOpenNow && strip.dataset.sec === 'home') homeAsk();   // the panel rests on Home: asked here, so signing in with it open asks too
    homeL = L; renderSecHome();
  }

  if (held && !held.quick) putAway();
  showLast(); closeDue(Date.now());
  showMap(); renderNotices(); render(); resend(); const firstList = listSessions();
  // what the card needs comes after the page is up, each on its own: one that fails leaves the card as it was
  const dataFile = f => fetch('data/' + f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
  dataFile('grind-drops.json').then(D => { drops = D; fillClass(D); render(); }, () => {});
  dataFile('mob-sprites.json').then(S => { mobSprites = S; render(); renderLife(); }, () => {});
  if (PICKUPS) dataFile('loot-worth.json').then(w => { GS().setWorth(w); allMemo.key = undefined; render(); }, () => {});
  loadSheet().then(renderSecHome, () => {});   // Eaten's pictures
  if (going()) setStatus('Carrying on your session from ' + timeOfDay(session.t0) + '. Press Start to carry on.');
  window.Grind.debug = { noteFrame, loadMaps, chat: takeChat, session: () => session, state: () => ({ reads: st.reads, ticks: st.ticks, line: st.line, m: st.m, level: st.level, slow: !!st.pickupSlow, peek: st.peek }),
    // the overlay, opened as Start opens it (the app's own test); resolves to whether it's open
    overlay: () => (overlay.win() ? Promise.resolve() : popOut()).then(() => !!overlay.win()), pop,
    // the hover price: a readHoverTip answer as a look would give it, at now (ms); state() what the card holds
    hover: { saw: (r, now) => { if (!lootIdx) return loadSheet().then(() => hoverSaw(r, now || Date.now())); hoverSaw(r, now || Date.now()); }, state: () => ({ shown: HV.shown, sheet: HV.sheet, got: HV.got }) },
    // By person's members as the readers would leave them: [{ ink: { w, h, a }, level, job }], me your index; hint: the quiet line up
    setByPerson,
    seeList: (inks, mine) => { if (mine) BP.myInk = mine; seeList(inks); return { me: BP.me, levels: BP.members.map(m => m.level) }; },
    person: (list, me, hint) => { BP.members = list.map(m => Object.assign({ pic: MS().inkPic(m.ink) }, m)); BP.me = me; BP.hint = hint ? Date.now() : null; render(); },
    // close: the run going closes as it does 30 minutes after its last kill; read: one reading through the reading path (a share's frame stood in for)
    // bonus: the bonus stage you're in (GrindSession.pqBonus)
    bonus: () => GS().pqBonus(streak),
    close: () => closeDue(Infinity), ended: () => ended, read: r => takeReading(Object.assign({ counts: [] }, r), null),
    setCheck, save: () => save(true), load: row => { viewing = GS().fromRow(row, eatCfg()); render(); setFold('g-detail', true); }, capture: () => capture, mesoLine, lootReady: () => lootReady,
    // a session carried in whole (the page tests' mockup session), as if it had just been read here (an old last kill would close it at once)
    use: x => { session = x; if (x.lastKillT) x.lastKillT = Math.max(x.lastKillT, Date.now()); viewing = null; if (!session.eat) session.eat = eatCfg(); session.mode = lootOn ? 'loot' : 'track'; render(); },
    // a share stood in for (no frames, no checks; read: with every reading check passed, so the light gets past Looking for game), for a test whose run carried in with use() is being read, as a level up line needs
    // the minimap read as another map (what followMap does with a new read)
    mapRead: id => { newMap(id); render(); },
    found: f => found(f), light: () => ({ drawn: SP.light.drawn(), kept: talk.kept }),
    // the frames stood in as too slow to catch every pickup line (noteFrame works it out from the gaps)
    pickupSlow: on => { st.pickupSlow = !!on; render(); },
    sharing: (on, read) => { st.sharing = !!on; if (read) for (const k of ['exp', 'level', 'size', 'counts']) st.h[k].ok = Date.now(); render(); },
    // a reader stood in as missing for longer than the light waits (k: exp, level, size or counts), so the red light and its line come up
    // what a full read found, stood in (potNone, slotsHidden), so the Needs you tab has something to ask
    stand: o => { Object.assign(st, o); render(); },
    missing: k => { st.h[k].fail = Date.now() - STUCK_MS - 1000; render(); } };
  // what a Something off? report carries from this tab (index.html keeps it), and the pop out to draw beside the page
  const reporter = {
    report: () => ({ sharing: st.sharing, ticks: st.ticks, reads: st.reads, frame: [st.fw, st.fh],
      stretch: st.m ? { s: st.m.s, score: st.m.score, countScore: st.m.countScore } : null, tall: st.tall, line: st.line, level: st.level,
      greenProbe: st.probe || null,
      can: { share: !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia), frames: typeof MediaStreamTrackProcessor === 'function', popout: !!window.documentPictureInPicture, platform: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '' },
      slots: st.slots, mesos: st.mesos == null ? null : st.mesos, mesoHome: MS().mesoHome(), checks: lastHealth, recent: st.recent.slice(), drawError,
      map: mapId, session: session ? GS().stats(session, Date.now(), perKill(session, mapId || session.mapId)) : null, popout: overlay.win() ? { layout } : null,
      // Count my loot: the switch, the start flip, what sales banked, each tab's rows and how many were seen twice, shop visits and prices learned
      loot: { on: lootOn, mode: session ? session.mode : null, pictures: lootReady, started: !!(session && session.bag && session.bag.startT), banked: session && session.bag ? session.bag.banked : null,
        tabs: session && session.bag && session.bag.tabs ? Object.fromEntries(Object.entries(session.bag.tabs).map(([k, T]) => [k, { len: T.len, seen: T.rows.filter(r => r && r.tb > r.ta).length, strips: T.strips.length }])) : null,
        shop: session && session.shop ? { open: session.shop.open, visits: session.shop.visits.length } : null, learned: session ? session.learned || [] : [],
        rough: !!GS().CFG.ROUGH, pickups: PICKUPS && session ? GS().pickups(session) : null } }),
    popout: () => overlay.win() ? overlay.win().document.body : null,
  };
  // the player signed in or out somewhere else on the page (the header's button): the runs listed are theirs, so list again
  // Home (index.html) borrows the All time window while it shows: allTime.home is the fold's pad it goes back to; who is the claim name
  allTimeWin = alltime.el; showDetail();
  reporter.allTime = { el: alltime.el, home: alltime.el.parentNode, setHome: alltime.setHome, card: alltime.card, pointer: alltime.pointer, pics: alltime.pics };   // card: Home's Frequent Eater tab mounts it   // setHome: holds still on Home, five potions named
  reporter.who = () => claims.ign();
  reporter.pop = pop;
  // a run or share is on: the update line's small print says the run carries on after Reload (update-line.js)
  reporter.busy = () => !!(st.sharing || going());
  reporter.listed = firstList;   // the first listing of runs: until it lands, Home doesn't say there is no record
  // the page calls this on every sign in event, coming back to the tab too: the same player's list is asked for again after half an hour
  // (a run saved on another PC)
  reporter.refresh = again => { showLast(); resend(); return listSessions(again || Date.now() - acct.at > STALE_MS); };
  // the header's Sign out: the run you were looking at and this player's kept runs leave the page with them; a run still
  // going stays. Nothing is deleted: their kept runs stay hidden and are sent when they sign in again
  reporter.character = renderSecHome;   // Home's character changed
  reporter.signedOut = () => { viewing = null; if (ended) goSec('home'); ended = null; render(); };
  window.Grind.debug.refresh = () => reporter.refresh(true);
  window.Grind.debug.report = reporter.report;
  return reporter;
}

window.Grind = { mount, classOfJob, nextTab, perFmt, perLine, runRow, railIcon, RAIL_ICONS, pixelSvg, arrowed, fmtK, clock, health, askNext, potionTile, potionTiles, expPick, killsPerMin, fmtKills, shroomLine, elapsedSecs, lifetime, lootItem, eatLines, clockLine, swapSeen, readPace, hoverDue };
})();
