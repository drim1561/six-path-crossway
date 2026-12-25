// What the Free Market shops ask for one item, from HeneFM (henefm.com/developers), for the pop-out's Prices tab.
// A Cloudflare Pages Function at /api/fm, beside report.js. HeneFM's app key is the HENEFM_APP_KEY secret: it goes to HeneFM and
// nowhere else, never into an answer or a log line. Design: docs/superpowers/specs/2026-12-17-fm-price-check-design.md.
//
// The page posts JSON { id, min: { watk: 8 }, history: true }: a game item id, up to three stats with the least you want of each, and
// whether it wants the 14 day line, and optionally the player's sign in token. The answer is { unknown, usual, common, cheapest, listed, sellers, full, sold, shops, found, past, line, asOf } or { error, slow }.
// With sort: 'new' the shops sent are the ones HeneFM saw last, newest first. HeneFM only gives the 100 cheapest listings, so it's the newest of those. Everything else is the same.
// asOf: when HeneFM's own figures are from, in ms, null when it didn't say. Its shop checks pause now and then, and then its prices are from an earlier day.
// Or { favs: [{ id, min }] }, one to ten, for its Favorites table (2026-12-18-prices-favorites-design.md). The answer is { rows: [{ usual, common, cheapest, shops,
// more, ago }] } in the order sent: null is a number that didn't come, 0 is really none, more is all 100 listings came so there can be more shops, ago is minutes.
// Or { ids }, up to 1,000, for NX Crates (2026-12-18-henefm-prices-first-design.md): { at, asOf, items: { id: [usual, sellers, cheapest] } } out of HeneFM's sheet of everything, kept an hour; an id
// without a price is left out, and at (when we asked) is null when the sheet didn't come.
import { allowed, cors, takeTurn, whoIs } from './report.js';

const API = 'https://henefm.com/api/v2/';
const STATS = ['watk', 'matk', 'wdef', 'mdef', 'str', 'dex', 'int', 'luk', 'crit_rate', 'crit_damage', 'attack_power', 'acc', 'avoid', 'speed', 'jump', 'hp', 'mp', 'upgrade_slots'];
const MIN = 60000, ASKED = 100, SHOWN = 20, DAYS = 90, LINE_DAYS = 14, FAVS = 10, SEEN = 30 * MIN, IDS = 1000;   // 90 is the most history HeneFM gives: the sold days use all of it, the asking line the last 14
// HeneFM gives all our players together 60 requests a minute, and 10 of those for history. A lookup is two at most
// (favs, own, bulk and lists are the Favorites table's: tables and items' listings for one player, then calls for all the usual prices and items' listings for everyone)
// shortcut: all of these full at once are over the 60, and HeneFM's 429 then shows as busy or a dot. Share one count when that really happens
export const CAPS = { mine: 10, all: 25, history: 8, user: 10, acct: 4, favs: 4, own: 12, bulk: 6, lists: 20, wait: 6000 };
export const LIMITS = new Map();
const SAY = { origin: 'Prices only go to the site.', bad: "That isn't an item.", slow: 'Too many lookups. Give it a minute.', busy: "HeneFM isn't answering.", notSetUp: "Prices aren't set up yet." };
const answer = (status, body, origin) => Response.json(body, { status, headers: origin ? cors(origin) : {} });
const when = s => Date.parse(s) || null;   // HeneFM's time as ms, null when it's none
const whole = (v, most) => Number.isInteger(v) && v >= 1 && v <= most;
// an item and the least wanted of up to three stats, sorted; null when it isn't one
function wanted(x) {
  const id = x && x.id, min = (x && x.min) || {};
  if (!whole(id, 99999999) || typeof min !== 'object' || Array.isArray(min)) return null;
  const want = Object.entries(min).sort(([a], [b]) => (a < b ? -1 : 1));
  if (want.length > 3 || !want.every(([k, v]) => STATS.includes(k) && whole(v, 9999))) return null;
  const stats = want.map(([k, v]) => 'min.' + k + '=' + v).join('&');
  return { id, want, stats, shopPath: 'items/' + id + '/listings?limit=' + ASKED + (stats ? '&' + stats : '') };
}

export async function handleFm(request, env, deps = {}) {
  const fetchFn = deps.fetch || ((...a) => fetch(...a)), now = deps.now || Date.now, limits = deps.limits || LIMITS;
  const cache = deps.cache || (globalThis.caches && caches.default);
  const origin = request.headers.get('Origin');
  if (!allowed(origin)) return answer(403, { error: SAY.origin }, null);
  const say = (status, error, more) => answer(status, Object.assign({ error }, more), origin);
  const key = String((env && env.HENEFM_APP_KEY) || '').trim();
  if (!key) return say(500, SAY.notSetUp);

  let body;
  try { body = JSON.parse((await request.text()).slice(0, 12000)); } catch (e) { return say(400, SAY.bad); }
  const ids = body && body.ids !== undefined ? body.ids : null;
  if (ids && !(Array.isArray(ids) && ids.length && ids.length <= IDS && ids.every(i => whole(i, 99999999)))) return say(400, SAY.bad);
  const favs = body && body.favs !== undefined ? Array.isArray(body.favs) && body.favs.length <= FAVS ? body.favs.map(wanted) : [] : null;
  const one = favs || ids ? null : wanted(body);
  if (ids ? false : favs ? !favs.length || favs.includes(null) : !one) return say(400, SAY.bad);

  // the answers kept, in Cloudflare's own cache under an address of ours
  const spot = path => new URL('/api/fm-kept/' + path, request.url).href;
  const kept = async path => { try { const r = cache && await cache.match(spot(path)); return r ? await r.json() : null; } catch (e) { return null; } };
  const keep = async (path, got, secs) => { if (cache) try { await cache.put(spot(path), Response.json(got, { headers: { 'cache-control': 'public, max-age=' + secs } })); } catch (e) { /* asked again next time */ } };
  // one question to HeneFM: its JSON, {} for an item it doesn't know, null when it didn't answer. One with a body is a POST, and isn't kept
  const ask = async (path, secs, post) => {
    try {
      // (a redirect is never followed, it would take the key along)
      const headers = { authorization: 'Bearer ' + key, accept: 'application/json', 'user-agent': 'price-lookup/1.0' };
      const r = await fetchFn(API + path, { ...(post ? { method: 'POST', body: JSON.stringify(post), headers: { ...headers, 'content-type': 'application/json' } } : { headers }), redirect: 'manual', signal: AbortSignal.timeout(CAPS.wait) });
      if (!r.ok && (post || r.status !== 404)) { console.error('henefm said', r.status); return null; }
      const got = r.ok ? await r.json() : {};
      if (!post && secs) await keep(path, got, secs);
      return got;
    } catch (e) { console.error('henefm unreachable', (e && e.name) || 'error'); return null; }
  };

  // counted only when HeneFM has to be asked: this player first, then everyone together
  // (one home has a whole /64 of IPv6 addresses, so those count by their first four groups)
  const from = request.headers.get('CF-Connecting-IP') || 'unknown', t = now();
  const ip = from.includes(':') ? from.split('::')[0].split(':').concat('0', '0', '0', '0').slice(0, 4).join(':') : from;
  const over = async (who, name, cap) => (await takeTurn(env, limits, who, t, name, 0, cap, MIN)).over;
  if (ids) {
    // sheet3 since asOf came (2026-12-23), sheet2 since the cheapest came as a third number; box.js reads the first two
    let sheet = await kept('sheet3');
    // HeneFM gives the whole app one sheet a minute. Without a turn the answer is empty and the page keeps Cozy's prices
    if (!sheet && !(await over('everyone', 'fmsheet', 1))) {
      const got = await ask('prices/sheet', 0);
      if (got && Array.isArray(got.items) && got.items.length) {
        sheet = { at: t, asOf: when(got.asOf), items: Object.fromEntries(got.items.filter(x => x.usualPrice > 0).map(x => [x.itemId, [x.usualPrice, x.sellers || 0, x.cheapestPrice || null]])) };
        await keep('sheet3', sheet, 3600);
      }
    }
    return answer(200, { at: sheet ? sheet.at : null, asOf: sheet ? sheet.asOf : null, items: sheet ? Object.fromEntries(ids.filter(i => sheet.items[i]).map(i => [i, sheet.items[i]])) : {} }, origin);
  }
  if (favs) {
    const spots = favs.map(f => 'favs/' + f.id + (f.stats ? '?' + f.stats : '')), rows = await Promise.all(spots.map(kept)), cold = favs.map((f, i) => i).filter(i => !rows[i]);
    if (cold.length) {
      if (await over(ip, 'fmfavs', CAPS.favs)) return say(429, SAY.slow, { slow: true });
      // every usual price in one question, then each item's listings, three at a time
      const bulk = await over('everyone', 'fmbulk', CAPS.bulk) ? null : await ask('prices', 0, { items: cold.map(i => favs[i].want.length ? { id: favs[i].id, min: Object.fromEntries(favs[i].want) } : { id: favs[i].id }) });
      const prices = bulk && Array.isArray(bulk.items) && bulk.items.length === cold.length ? bulk.items : [], todo = [...cold.entries()];
      const work = async () => { for (let next; (next = todo.shift());) {
        const [n, i] = next, path = favs[i].shopPath, got = prices[n], mixed = got && got.match === 'most_listed' && favs[i].want.length;
        // (mixed: HeneFM didn't go by the stats, so its price is another version's)
        const p = got && !mixed && (!got.error || got.error === 'unknown_item') ? got : null;
        const list = await kept(path) || (await over(ip, 'fmown', CAPS.own) || await over('everyone', 'fmlists', CAPS.lists) ? null : await ask(path, 60)), all = list && (Array.isArray(list.listings) ? list.listings : []);
        const common = !!p && p.match === 'most_listed', bulkLow = p ? p.cheapestPrice ?? 0 : null;
        rows[i] = {
          usual: p ? p.usualPrice ?? 0 : null, common,
          // (the bulk answer's cheapest is one version's on most_listed, so it can't stand in for the listings there)
          cheapest: all && all.length ? all.reduce((low, x) => Math.min(low, x.price), Infinity) : all ? bulkLow ?? 0 : common ? null : bulkLow,
          shops: all ? new Set(all.filter(x => t - Date.parse(x.seenAt) <= SEEN).map(x => x.shopId)).size : null, more: !!all && all.length >= ASKED, at: t,
        };
        if (p && all) await keep(spots[i], rows[i], 300);
      } };
      await Promise.all([work(), work(), work()]);
    }
    return answer(200, { rows: rows.map(({ at, ...row }) => ({ ...row, ago: Math.max(0, Math.floor((t - at) / MIN)) })) }, origin);
  }

  const { id, want, stats, shopPath } = one;
  const pricePath = 'items/' + id + '/price' + (stats ? '?' + stats : ''), linePath = 'items/' + id + '/history?days=' + DAYS;
  let [price, list, line] = await Promise.all([kept(pricePath), kept(shopPath), body.history === true ? kept(linePath) : null]);
  if (!price || !list) {
    if (await over(ip, 'fm', CAPS.mine)) return say(429, SAY.slow, { slow: true });
    // a signed in player has a bucket of their own, so strangers can't use up the shared one and lock real players out
    if (await over('everyone', 'fmall', CAPS.all)) {
      // signed in players have a small cap of their own, checked after the token so a bad one uses none of it
      const me = typeof body.token === 'string' && body.token.length <= 5000 ? await whoIs(body.token, fetchFn) : null;
      // the account's own turns first, so one account can't use up the ceiling for all signed in players
      if (!me || await over('acct:' + (me.discordId || me.name), 'fmuser', CAPS.acct) || await over('everyone', 'fmuserall', CAPS.user)) return say(503, SAY.busy);
    }
  }
  [price, list] = await Promise.all([price || ask(pricePath, 60), list || ask(shopPath, 60)]);
  if (!price || !list) return say(502, SAY.busy);
  // the line is an extra: asked last (HeneFM takes 4 at once), and without it the rest still shows
  if (body.history === true && !line && !(await over('everyone', 'fmline', CAPS.history))) line = await ask(linePath, 21600);

  const all = Array.isArray(list.listings) ? list.listings : [], shops = new Map();
  for (const x of all) {
    const has = x.stats || {}, same = JSON.stringify([x.shopId, x.price, Object.entries(has).sort()]), had = shops.get(same);
    const seen = Date.parse(x.seenAt), ago = seen ? Math.max(0, Math.round((t - seen) / MIN)) : Infinity;   // (null once it's JSON)
    if (had) { had.n += x.quantity; had.ago = Math.min(had.ago, ago); } else shops.set(same, { price: x.price, n: x.quantity, stats: has, seller: x.seller, ch: x.channel, room: x.room, ago });
  }
  const rows = [...shops.values()].sort((a, b) => a.price - b.price), full = all.length >= ASKED, common = price.match === 'most_listed';
  const sold = price.sold24h || {};
  return answer(200, {
    asOf: when(price.asOf),
    unknown: !price.itemId,   // HeneFM has no such item
    usual: price.usualPrice ?? null, common,
    // the cheapest row there is, so the two never disagree: HeneFM's own number is the most listed version's
    cheapest: rows.length ? rows[0].price : price.cheapestPrice ?? null,
    // (for the same reason the most listed version's sellers don't stand for all of them)
    listed: common ? all.length : price.listings || 0, sellers: common ? new Set(all.map(x => x.shopId)).size : price.sellers || 0, full,
    sold: sold.count || 0, shops: (body.sort === 'new' ? [...rows].sort((a, b) => a.ago - b.ago) : rows).slice(0, SHOWN), found: rows.length,
    past: want.length > 0 && full && (price.listings || 0) > all.length,
    line: line && Array.isArray(line.asking) ? line.asking.map(d => [Math.round(Date.parse(d.day) / 864e5), Math.round(d.medianAsk)]).filter(d => d[0] >= Math.floor(t / 864e5) - LINE_DAYS) : null,
    // days with sales, newest first: [day, items sold, median, lowest, highest]; null when the history didn't come
    sales: line && Array.isArray(line.sold) ? line.sold.filter(d => d.itemsSold > 0).map(d => [Math.round(Date.parse(d.day) / 864e5), d.itemsSold, Math.round(d.medianPrice), Math.round(d.lowestPrice), Math.round(d.highestPrice)]).sort((a, b) => b[0] - a[0]) : null,
  }, origin);
}

export const onRequestPost = ({ request, env }) => handleFm(request, env);
export function onRequestOptions({ request }) {
  const origin = request.headers.get('Origin');
  if (!allowed(origin)) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: Object.assign(cors(origin), {
    'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'Content-Type', 'access-control-max-age': '86400' }) });
}
