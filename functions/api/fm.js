// What the Free Market shops ask for one item, from HeneFM (henefm.com/developers), for the pop-out's Prices tab.
// A Cloudflare Pages Function at /api/fm, beside report.js. HeneFM's app key is the HENEFM_APP_KEY secret: it goes to HeneFM and
// nowhere else, never into an answer or a log line. Design: docs/superpowers/specs/2026-12-17-fm-price-check-design.md.
//
// The page posts JSON { id, min: { watk: 8 }, history: true }: a game item id, up to three stats with the least you want of each, and
// whether it wants the 14 day line, and optionally the player's sign in token. The answer is { unknown, usual, common, cheapest, listed, sellers, full, sold, shops, found, past, line } or { error, slow }.
import { allowed, cors, takeTurn, whoIs } from './report.js';

const API = 'https://henefm.com/api/v2/items/';
const STATS = ['watk', 'matk', 'wdef', 'mdef', 'str', 'dex', 'int', 'luk', 'crit_rate', 'crit_damage', 'attack_power', 'acc', 'avoid', 'speed', 'jump', 'hp', 'mp', 'upgrade_slots'];
const MIN = 60000, ASKED = 100, SHOWN = 20;
// HeneFM gives all our players together 60 requests a minute, and 10 of those for history. A lookup is two at most
export const CAPS = { mine: 10, all: 25, history: 8, user: 10, acct: 4, wait: 6000 };
export const LIMITS = new Map();
const SAY = { origin: 'Prices only go to the site.', bad: "That isn't an item.", slow: 'Too many lookups. Give it a minute.', busy: "HeneFM isn't answering.", notSetUp: "Prices aren't set up yet." };
const answer = (status, body, origin) => Response.json(body, { status, headers: origin ? cors(origin) : {} });
const whole = (v, most) => Number.isInteger(v) && v >= 1 && v <= most;

export async function handleFm(request, env, deps = {}) {
  const fetchFn = deps.fetch || ((...a) => fetch(...a)), now = deps.now || Date.now, limits = deps.limits || LIMITS;
  const cache = deps.cache || (globalThis.caches && caches.default);
  const origin = request.headers.get('Origin');
  if (!allowed(origin)) return answer(403, { error: SAY.origin }, null);
  const say = (status, error, more) => answer(status, Object.assign({ error }, more), origin);
  const key = String((env && env.HENEFM_APP_KEY) || '').trim();
  if (!key) return say(500, SAY.notSetUp);

  let body;
  try { body = JSON.parse((await request.text()).slice(0, 6000)); } catch (e) { return say(400, SAY.bad); }
  const id = body && body.id, min = (body && body.min) || {};
  if (!whole(id, 99999999) || typeof min !== 'object' || Array.isArray(min)) return say(400, SAY.bad);
  const want = Object.entries(min).sort(([a], [b]) => (a < b ? -1 : 1));
  if (want.length > 3 || !want.every(([k, v]) => STATS.includes(k) && whole(v, 9999))) return say(400, SAY.bad);

  const stats = want.map(([k, v]) => 'min.' + k + '=' + v).join('&');
  // the answers kept, in Cloudflare's own cache under an address of ours
  const spot = path => new URL('/api/fm-kept/' + path, request.url).href;
  const kept = async path => { try { const r = cache && await cache.match(spot(path)); return r ? await r.json() : null; } catch (e) { return null; } };
  // one question to HeneFM: its JSON, {} for an item it doesn't know, null when it didn't answer
  const ask = async (path, secs) => {
    try {
      // (a redirect is never followed, it would take the key along)
      const r = await fetchFn(API + path, { headers: { authorization: 'Bearer ' + key, accept: 'application/json', 'user-agent': 'price-lookup/1.0' }, redirect: 'manual', signal: AbortSignal.timeout(CAPS.wait) });
      if (!r.ok && r.status !== 404) { console.error('henefm said', r.status); return null; }
      const got = r.ok ? await r.json() : {};
      if (cache) try { await cache.put(spot(path), Response.json(got, { headers: { 'cache-control': 'public, max-age=' + secs } })); } catch (e) { /* asked again next time */ }
      return got;
    } catch (e) { console.error('henefm unreachable', (e && e.name) || 'error'); return null; }
  };

  const pricePath = id + '/price' + (stats ? '?' + stats : ''), shopPath = id + '/listings?limit=' + ASKED + (stats ? '&' + stats : ''), linePath = id + '/history?days=14';
  let [price, list, line] = await Promise.all([kept(pricePath), kept(shopPath), body.history === true ? kept(linePath) : null]);
  // counted only when HeneFM has to be asked: this player first, then everyone together
  // (one home has a whole /64 of IPv6 addresses, so those count by their first four groups)
  const from = request.headers.get('CF-Connecting-IP') || 'unknown', t = now();
  const ip = from.includes(':') ? from.split('::')[0].split(':').concat('0', '0', '0', '0').slice(0, 4).join(':') : from;
  const over = async (who, name, cap) => (await takeTurn(env, limits, who, t, name, 0, cap, MIN)).over;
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
    if (had) had.n += x.quantity; else shops.set(same, { price: x.price, n: x.quantity, stats: has, seller: x.seller, ch: x.channel, room: x.room, ago: Math.max(0, Math.round((t - Date.parse(x.seenAt)) / MIN)) });
  }
  const rows = [...shops.values()].sort((a, b) => a.price - b.price), full = all.length >= ASKED, common = price.match === 'most_listed';
  const sold = price.sold24h || {};
  return answer(200, {
    unknown: !price.itemId,   // HeneFM has no such item
    usual: price.usualPrice ?? null, common,
    // the cheapest row there is, so the two never disagree: HeneFM's own number is the most listed version's
    cheapest: rows.length ? rows[0].price : price.cheapestPrice ?? null,
    // (for the same reason the most listed version's sellers don't stand for all of them)
    listed: common ? all.length : price.listings || 0, sellers: common ? new Set(all.map(x => x.shopId)).size : price.sellers || 0, full,
    sold: sold.count || 0, shops: rows.slice(0, SHOWN), found: rows.length,
    past: want.length > 0 && full && (price.listings || 0) > all.length,
    line: line && Array.isArray(line.asking) ? line.asking.map(d => [Math.round(Date.parse(d.day) / 864e5), Math.round(d.medianAsk)]) : null,
  }, origin);
}

export const onRequestPost = ({ request, env }) => handleFm(request, env);
export function onRequestOptions({ request }) {
  const origin = request.headers.get('Origin');
  if (!allowed(origin)) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: Object.assign(cors(origin), {
    'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'Content-Type', 'access-control-max-age': '86400' }) });
}
