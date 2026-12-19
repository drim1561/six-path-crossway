// Community drop rates (spec docs/superpowers/specs/2026-12-18-community-drop-rates-design.md, task 3): everyone's kills and pickups
// (drop_totals() in supabase/drop-log.sql) made into a rate for each monster's drops. The game never says which monster dropped an item:
//   listed (the drop table) for one monster the runs killed: its drop. Listed for several they killed: "either", over their kills
//   together, never in one monster's rate. Listed for none: a new drop, only from runs that killed nothing else.
// A rate needs 3 players behind its own rows, counted for each set of monsters killed (never the item's players everywhere: a common
// potion would let one player set it for a monster nobody else farms). Sets can share players, so the most in one set counts.
// window.DropRates = { words(drops, kills, players who got it, players who killed), index(totals, maps, mobs, table) }
//   index -> { kills(mob), players(mob), item(mob, id), fresh(mob) }; totals as drop_totals() gives it, maps and mobs grind.json's,
//   table { monster: [item] } (grind-drops.json's mobs)
(function () {
'use strict';
const PLAYERS = 3, SURE = 10, SOME = 3, NONE = 3000;
const two = n => Math.round(+n.toPrecision(2)).toLocaleString('en-US');
// the words for a rate, '' for nothing to say yet
function words(d, k, players, killers) {
  if (!(k > 0)) return '';
  if (d >= SOME && players >= PLAYERS) return d < SURE ? '~1 in ' + two(Math.max(1, k / d)) : d / k >= 0.1 ? Math.min(100, Math.round(d / k * 100)) + '%' : '1 in ' + two(k / d);
  return d > 0 ? 'seen ' + d : k >= NONE && killers >= PLAYERS ? 'under 1 in ' + two(k / 3) : '';
}
function index(T, maps, mobs, table) {
  T = T || {};
  // only rows that can be real: a map we know, monsters that live there
  const groups = (T.groups || []).filter(g => maps[g.map] && Object.keys(g.kills).every(m => maps[g.map].s.some(x => x[0] === +m))), sets = {}, memo = {};
  const lists = (mob, id) => (sets[mob] || (sets[mob] = new Set((table[mob] || []).map(Number)))).has(+id);
  // monsters with the same EXP on one map can't be told apart: they count as the first of them (splitStep in grind-session.js)
  const like = (map, mob) => { const s = (maps[map] && maps[map].s) || []; return mobs[mob] ? s.map(x => x[0]).filter(x => mobs[x] && mobs[x][2] === mobs[mob][2]) : []; };
  const rep = (map, mob) => { const l = like(map, mob); return l.length ? l[0] : +mob; };
  const anyLists = (map, mob, id) => lists(mob, id) || like(map, mob).some(x => lists(x, id));
  // the monsters of a map whose single kill can't be told from a mix of the others (or pays no EXP): they die unseen (splitStep), so
  // what they drop can't be put on anyone there
  const dark = {}, unseen = map => dark[map] || (dark[map] = maps[map].s.map(x => x[0]).filter(m => {
    const exp = mobs[m] ? mobs[m][2] : 0, xs = [...new Set(maps[map].s.map(x => mobs[x[0]] ? mobs[x[0]][2] : 0))].filter(x => x > 0 && x < exp), least = [0];
    if (!(exp > 0)) return true;
    for (let v = 1; v <= exp; v++) least[v] = Math.min(Infinity, ...xs.filter(x => x <= v).map(x => least[v - x] + 1));
    return least[exp] <= 20;
  }));
  const of = mob => memo[mob] || (memo[mob] = groups.map(g => ({ g, r: rep(g.map, mob) })).filter(x => x.g.kills[x.r] > 0));
  const setOf = g => Object.keys(g.kills).map(Number).sort((a, b) => a - b).join(), blank = () => ({ d: 0, k: 0, maps: {}, players: 0, killers: 0 });
  const add = (o, g, id, k) => {
    const d = g.items[id] || 0, set = setOf(g), m = o.maps[g.map] || (o.maps[g.map] = { map: g.map, d: 0, k: 0 });
    o.d += d; o.k += k; m.d += d; m.k += k;
    o.players = Math.max(o.players, ((T.got && T.got[set]) || {})[id] || 0); o.killers = Math.max(o.killers, (T.sets && T.sets[set]) || 0);
  };
  const done = o => Object.assign(o, { maps: Object.values(o.maps).sort((a, b) => b.k - a.k), words: words(o.d, o.k, o.players, o.killers) });
  // one drop of a monster: { d, k, players, killers, maps: [{ map, d, k }], words, either: null or the monsters it could be from }
  const items = {}, item = (mob, id) => items[mob + '|' + id] || (items[mob + '|' + id] = itemOf(mob, id));
  function itemOf(mob, id) {
    const own = blank(), both = blank(), from = new Set([+mob]), isNew = !lists(mob, id);
    for (const { g, r } of of(mob)) {
      const killed = Object.keys(g.kills).map(Number), by = killed.filter(m => anyLists(g.map, m, id));
      if (unseen(g.map).some(m => m === r || isNew || lists(m, id))) continue;
      if (isNew) { if (killed.length === 1 && !by.length) add(own, g, id, g.kills[r]); continue; }
      if (by.length === 1) add(own, g, id, g.kills[r]);
      else { add(both, g, id, by.reduce((a, m) => a + g.kills[m], 0)); for (const m of by) if (m !== r) from.add(m); }
    }
    const a = done(own), b = done(both);
    return a.words || !b.words ? Object.assign(a, { either: null }) : Object.assign(b, { either: [...from] });
  }
  // drops the table doesn't have for this monster: seen by 3 players in runs that killed nothing else
  function fresh(mob) {
    const out = new Set();
    for (const { g } of of(mob)) if (Object.keys(g.kills).length === 1) for (const id in g.items) if (((T.got && T.got[setOf(g)]) || {})[id] >= PLAYERS && !out.has(+id) && !anyLists(g.map, mob, id) && item(mob, id).players >= PLAYERS) out.add(+id);
    return [...out];
  }
  return { item, fresh, kills: mob => of(mob).reduce((a, { g, r }) => a + g.kills[r], 0),
    players: mob => Math.max(0, ...of(mob).map(({ r }) => (T.mobs && T.mobs[r]) || 0)) };
}
window.DropRates = { words, index };
})();
