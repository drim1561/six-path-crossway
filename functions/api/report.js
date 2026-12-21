// Something off? reports from the site, passed on to Rimmah's private #bug-reports channel on Discord (ideas to #ideas).
// The words alone also become a public post in the Forum channel #help-and-bugs (DISCORD_THREADS_WEBHOOK_URL) when the
// sender told the player so (details.posted); spec docs/superpowers/specs/2026-12-21-report-threads.md.
// A Cloudflare Pages Function at /api/report: it ships with the site (boss-timer/functions goes into the six-path-crossway
// repo) and reads the webhooks from the DISCORD_WEBHOOK_URL and DISCORD_IDEAS_WEBHOOK_URL secrets, never sent to a visitor. Design:
// docs/superpowers/specs/2026-11-02-flag-button-design.md.
//
// The page posts a multipart form: kind (wrong or idea), text, details (JSON), token (signed in only), and the pictures
// page (JPEG), popout and game (PNG). The answer is { ok: true } or { error } with words the panel shows as they are.

// The same project and public key the page carries in CONFIG; the database rules are what protect the data.
export const SUPABASE_URL = 'https://umnomoiwjtaorvljisqu.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_jrTt8oA1GJxSyPmK-64MZQ_hHZ6R4by';

// Bytes, except text (characters). A Discord webhook message tops out around 10 MB, so one message stays under 9.
export const CAPS = { text: 1000, details: 200000, page: 2000000, popout: 1000000, game: 9000000, message: 9000000, perHour: 5, allPerHour: 30 };
// ip -> send times in the last hour. Per Cloudflare isolate, so it's best effort: enough to stop one person hammering Send.
export const LIMITS = new Map();
const UPLOAD_CAP = 45e6;   // more than the page's biggest report: refused before it's read into memory
const HOUR = 3600000;
const TABS = { home: 'Home tab', grind: 'Grind tab', builds: 'Your Path tab', boxes: 'NX Crates tab', recipes: 'Recipes tab', how: 'Guide page',
  app: 'Front page (Download)', timer: 'Timer tab', appraiser: 'Appraiser tab', guides: 'Guides tab', chat: 'Maple Chat' };
const COLOR = { wrong: 0xE0525A, idea: 0x6CBF3F };
const NAME = 'Six Path Crossway';
const NO_PINGS = { parse: [] };   // nothing a reporter types can ping @everyone or anyone else
// #help-and-bugs tag ids (the forum's Open, Fixed, Bug and Idea tags); an empty one is left off the post
export const THREAD_TAGS = { open: '1584488834203127839', fixed: '1584488906236371024', wrong: '1584489915574657086', idea: '1584490009828921386' };
const SAY = {
  origin: 'Reports only come from the site.',
  notReport: "That isn't a report.",
  tooLong: "That's more than 1,000 characters.",
  tooBig: 'That report is too big to send.',
  slow: "You've sent a few already. Try again in a little while.",
  notSetUp: "Reports aren't set up yet.",
  discord: "Couldn't reach Discord. Try again in a minute.",
};

// sixpathcrossway.pages.dev, its preview deploys, the GitHub Pages copy, and Maple Chat (chat-translator), a page its
// own helper serves on the player's PC at exactly these two addresses
const MAPLE_CHAT = ['http://localhost:47321', 'http://127.0.0.1:47321'];
export function allowed(origin) {
  if (!origin) return false;
  if (MAPLE_CHAT.includes(origin)) return true;
  let u;
  try { u = new URL(origin); } catch (e) { return false; }
  if (u.protocol !== 'https:' || u.origin !== origin) return false;
  const h = u.hostname;
  return h === 'sixpathcrossway.pages.dev' || h.endsWith('.sixpathcrossway.pages.dev') || h === 'drim1561.github.io';
}
export const cors = origin => ({ 'access-control-allow-origin': origin, vary: 'Origin' });
const answer = (status, body, origin) => Response.json(body, { status, headers: origin ? cors(origin) : {} });

// The name the site shows for a signed in player, the same order as the page's who(); null when the token is no good.
export async function whoIs(token, fetchFn) {
  if (!token) return null;
  try {
    const r = await fetchFn(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: SUPABASE_ANON_KEY, authorization: 'Bearer ' + token } });
    if (!r.ok) return null;
    // the Discord identity, never user_metadata: a player can write that one themselves
    const id = ((await r.json()).identities || []).find(i => i.provider === 'discord');
    const m = (id && id.identity_data) || {};
    const name = (m.custom_claims && m.custom_claims.global_name) || m.full_name || m.name;
    return name ? { name: String(name), discordId: id.id || m.provider_id || m.sub || null } : null;
  } catch (e) { return null; }
}

function browserOf(ua) {
  const s = String(ua || '');
  for (const [re, name] of [[/Edg\/(\d+)/, 'Edge'], [/OPR\/(\d+)/, 'Opera'], [/Firefox\/(\d+)/, 'Firefox'], [/Chrome\/(\d+)/, 'Chrome'], [/Version\/(\d+)[^ ]* .*Safari/, 'Safari']]) {
    const m = s.match(re);
    if (m) return name + ' ' + m[1];
  }
  return 'Unknown browser';
}
const field = (name, value) => ({ name, value: String(value).slice(0, 1024) || '?', inline: true });
const mb = n => (n / 1e6).toFixed(1) + ' MB';

// One report as Discord messages: the report itself, then the game frame on its own when both don't fit in one. A frame
// too big for one message (an ultrawide window) comes from the page as up to four lossless strips, left to right
// (game, game2, game3, game4): the first rides with the report when it fits, each later one gets its own message.
const STRIPS = ['game', 'game2', 'game3', 'game4'];
export function buildMessages({ kind, text, details, who, files, commit, thread }) {
  const { page, popout } = files || {};
  const strips = STRIPS.map(k => (files || {})[k]).filter(Boolean);
  let title = (kind === 'idea' ? 'Idea · ' : '') + ((Object.hasOwn(TABS, details.tab) && TABS[details.tab]) || 'Site') + ' · from ' + (who ? who.name : 'someone');
  if (title.length > 256) title = title.slice(0, 255) + '…';
  const w = Array.isArray(details.window) && details.window.slice(0, 2).every(Number.isFinite) && details.window.length >= 2 ? details.window : null;
  const errors = Array.isArray(details.errors) ? details.errors : [];
  const when = Date.parse(details.when);
  const fields = [
    field('Browser', browserOf(details.browser) + (w ? ', ' + w[0] + '×' + w[1] : '')),
    field('Version', String(details.version || 'unknown') + (commit ? ' (commit ' + String(commit).slice(0, 7) + ')' : '')),
    field('Errors', errors.length ? errors.length + ', first: ' + String((errors[0] && errors[0].msg) || '').slice(0, 100) : 'none'),
    field('When', Number.isFinite(when) ? '<t:' + Math.floor(when / 1000) + ':f>' : 'unknown'),
  ];
  if (thread) fields.push(field('Thread', '<#' + thread + '>'));   // watch-reports.ps1 -Fixed finds the public post by it
  const detailsFile = new File([JSON.stringify(details, null, 2)], 'details.json', { type: 'application/json' });
  const first = [page && { name: 'page.jpg', blob: page }, popout && { name: 'popout.png', blob: popout }].filter(Boolean);
  const later = [];
  if (strips.length) {
    const n = strips.length, notes = [];
    let size = first.reduce((s, f) => s + f.blob.size, detailsFile.size);
    strips.forEach((g, i) => {
      const part = { name: i ? 'game-' + (i + 1) + '.png' : 'game.png', blob: g,
        content: 'Game frame for the report above' + (n > 1 ? ', strip ' + (i + 1) + ' of ' + n + ' (left to right)' : '') };
      if (g.size > CAPS.game) notes.push((n > 1 ? 'strip ' + (i + 1) + ' ' : '') + 'too big to send (' + mb(g.size) + ')');
      else if (i === 0 && size + g.size <= CAPS.message) { first.push(part); size += g.size; }
      else later.push(part);
    });
    const value = n > 1 ? n + ' strips, left to right' + (notes.length ? '; ' + notes.join(', ') : '')
      : notes.length ? notes[0] : later.length ? 'next message' : null;
    if (value) fields.push(field('Game frame', value));
  }
  first.push({ name: 'details.json', blob: detailsFile });
  const embed = {
    title,
    description: text ? text.split('\n').map(l => '> ' + l).join('\n') : '*(no words, see the pictures)*',
    color: COLOR[kind],
    fields,
    footer: { text: who ? (who.discordId ? 'Discord id ' + who.discordId : 'Signed in') : 'Not signed in' },
  };
  if (page) embed.image = { url: 'attachment://page.jpg' };
  const attachments = list => list.map((f, i) => ({ id: i, filename: f.name }));
  const out = [{ payload: { username: NAME, allowed_mentions: NO_PINGS, embeds: [embed], attachments: attachments(first) }, files: first }];
  for (const p of later) out.push({ payload: { username: NAME, allowed_mentions: NO_PINGS, content: p.content, attachments: attachments([p]) }, files: [p] });
  return out;
}

// The public post: a thread named by the first line, holding only the words, the version and the reporter's tag
// (shown, never a ping). Pictures and details stay private.
// at most n characters, never half an emoji (Discord refuses a lone surrogate)
const cut = (s, n) => { s = s.slice(0, n); return /[\uD800-\uDBFF]$/.test(s) ? s.slice(0, -1) : s; };
export function buildThread({ kind, text, details, who, tags = THREAD_TAGS }) {
  let name = (text.split('\n')[0] || '').replace(/\s+/g, ' ').trim()
    || ((Object.hasOwn(TABS, details.tab) && TABS[details.tab]) || 'Site') + (kind === 'idea' ? ' idea' : ' report');
  if (name.length > 100) name = cut(name, 99) + '…';
  // the version is the sender's to write, so only a plain one shows
  const v = String(details.version || ''), foot = '\n\nVersion ' + (/^(native )?[\w.-]{1,30}$/.test(v) ? v : 'unknown') + (who && who.discordId ? ' · sent by <@' + who.discordId + '>' : '');
  // a masked link ([fix](site)) would read like one of ours, so brackets show as typed, and a typed <@id>, <#id> or
  // <t:..> stays text (a zero width space after <), so only our own tag below shows as a mention
  let words = text ? text.replace(/[\\[\]]/g, '\\$&').replace(/</g, '<\u200b').split('\n').map(l => '> ' + l).join('\n') : '*(no words, the pictures went to the team privately)*';
  if (words.length + foot.length > 2000) words = cut(words, 1999 - foot.length) + '…';
  // flags 4: no link previews, so nobody can show a picture or a site in our name
  const out = { username: NAME, allowed_mentions: NO_PINGS, flags: 4, thread_name: name, content: words + foot };
  const applied = [tags.open, tags[kind]].filter(Boolean);
  if (applied.length) out.applied_tags = applied;
  return out;
}

// Discord's answer (the message it made), or null when it said no or couldn't be reached
async function postTo(url, msg, fetchFn) {
  const fd = new FormData();
  fd.append('payload_json', JSON.stringify(msg.payload));
  msg.files.forEach((f, i) => fd.append('files[' + i + ']', f.blob, f.name));
  // Discord's answer goes to the Cloudflare logs when it says no (its error bodies never hold the token; the URL is never logged)
  try {
    const r = await fetchFn(url + (url.includes('?') ? '&' : '?') + 'wait=true', { method: 'POST', body: fd });
    if (!r.ok) { console.error('discord said', r.status, (await r.text().catch(() => '')).slice(0, 300)); return null; }
    return (await r.json().catch(() => null)) || {};
  } catch (e) { console.error('discord unreachable', (e && e.name) || 'error'); return null; }
}

// One turn against the hour (fm.js: cap turns in span ms). With the D1 binding LIMITS_DB the count is one for every Cloudflare location (plan:
// docs/superpowers/specs/2026-12-10-security-hardening.md); without it, or when D1 fails, the Map, which one isolate sees.
// all caps everyone together (0 for no such cap). Only a hash of the IP is kept, and rows older than an hour go.
const tableMade = new WeakSet();
export async function takeTurn(env, limits, ip, t, name, all, cap = CAPS.perHour, span = HOUR) {
  if (env && env.LIMITS_DB) try {
    const db = env.LIMITS_DB;
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip)))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    const k = 'ip:' + name + ':' + hash, a = (all ? 'all:' : 'in:') + name;
    // the table is made once per isolate, not on every request
    if (!tableMade.has(db)) { await db.batch([db.prepare('create table if not exists hits (k text not null, t integer not null)'), db.prepare('create index if not exists hits_k on hits (k, t)')]); tableMade.add(db); }
    const out = await db.batch([
      db.prepare('delete from hits where t <= ?1').bind(t - HOUR),
      // one statement, so two requests at once can't both take the last turn, and nothing is written over a cap
      db.prepare('insert into hits (k, t) select v.k, ?3 from (select ?1 as k union all select ?2) v where (select count(*) from hits where k = ?1 and t > ?4) < ?5 and (select count(*) from hits where k = ?2 and t > ?4) < ?6')
        .bind(k, a, t, t - span, cap, all || 1e9),
    ]);
    return { over: !out[out.length - 1].meta.changes, undo: () => db.prepare('delete from hits where t = ?1 and k in (?2, ?3)').bind(t, k, a).run().catch(() => {}) };
  } catch (e) { console.error('limits db', (e && e.name) || 'error'); }
  const key = name + ' ' + ip, recent = (limits.get(key) || []).filter(x => t - x < span);
  if (recent.length >= cap) { limits.set(key, recent); return { over: true }; }
  limits.set(key, recent.concat(t));
  if (limits.size > 2000) for (const [k, v] of limits) if (!v.some(x => t - x < HOUR)) limits.delete(k);
  return { over: false, undo: () => { const mine = limits.get(key) || [], i = mine.lastIndexOf(t); if (i >= 0) limits.set(key, mine.slice(0, i).concat(mine.slice(i + 1))); } };
}

const isFile = v => v != null && typeof v === 'object' && typeof v.size === 'number';

export async function handleReport(request, env, deps = {}) {
  const fetchFn = deps.fetch || ((...a) => fetch(...a)), now = deps.now || Date.now, limits = deps.limits || LIMITS;
  const origin = request.headers.get('Origin');
  if (!allowed(origin)) return answer(403, { error: SAY.origin }, null);
  const say = (status, error) => answer(status, { error }, origin);
  if (!env || !env.DISCORD_WEBHOOK_URL) return say(500, SAY.notSetUp);

  if (+request.headers.get('content-length') > UPLOAD_CAP) return say(413, SAY.tooBig);

  let form;
  try { form = await request.formData(); } catch (e) { return say(400, SAY.notReport); }
  const kind = form.get('kind'), rawText = form.get('text'), rawDetails = form.get('details'), token = form.get('token');
  const files = {};
  for (const [k, type] of [['page', 'image/jpeg'], ['popout', 'image/png']].concat(STRIPS.map(s => [s, 'image/png']))) {
    const f = form.get(k);
    if (f == null || f === '') continue;
    if (!isFile(f) || f.type !== type) return say(400, SAY.notReport);
    if (!STRIPS.includes(k) && f.size > CAPS[k]) return say(413, SAY.tooBig);   // a too big game strip is left out with a note instead
    files[k] = f;
  }
  if (kind !== 'wrong' && kind !== 'idea') return say(400, SAY.notReport);
  if (typeof rawText !== 'string' && rawText != null) return say(400, SAY.notReport);
  // a form sends line breaks as \r\n, while the box counted each as one character
  const text = (rawText || '').replace(/\r\n?/g, '\n');
  if (text.length > CAPS.text) return say(400, SAY.tooLong);
  if (typeof rawDetails !== 'string') return say(400, SAY.notReport);
  if (new TextEncoder().encode(rawDetails).length > CAPS.details) return say(413, SAY.tooBig);
  let details;
  try { details = JSON.parse(rawDetails); } catch (e) { return say(400, SAY.notReport); }
  if (!details || typeof details !== 'object' || Array.isArray(details)) return say(400, SAY.notReport);
  const words = text.trim();
  if (!words && !Object.keys(files).length) return say(400, SAY.notReport);

  // five an hour from one place; only reports that got this far count
  // a signed in player isn't held to the cap for everyone, so a flood from strangers can't lock real players out
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown', t = now();
  // looking a token up is a Supabase call, so it has its own five an hour
  const sent = typeof token === 'string' ? token : '';
  const look = sent ? await takeTurn(env, limits, ip, t, 'who', 0) : null;
  if (look && look.over) return say(429, SAY.slow);
  const who = await whoIs(sent, fetchFn);
  const turn = await takeTurn(env, limits, ip, t, 'report', who ? 0 : CAPS.allPerHour);
  if (turn.over) return say(429, SAY.slow);
  // public first, so the private report can link it; a post that fails here never stops the report
  let thread = null;
  if (env.DISCORD_THREADS_WEBHOOK_URL && details.posted === true) {
    const made = await postTo(String(env.DISCORD_THREADS_WEBHOOK_URL).trim(), { payload: buildThread({ kind, text: words, details, who }), files: [] }, fetchFn);
    if (made && /^\d+$/.test(String(made.channel_id))) thread = String(made.channel_id);
  }
  const messages = buildMessages({ kind, text: words, details, who, files, commit: env.CF_PAGES_COMMIT_SHA, thread });
  // ideas get their own channel once its secret is set; a secret pasted with a stray space still works
  const hook = String((kind === 'idea' && env.DISCORD_IDEAS_WEBHOOK_URL) || env.DISCORD_WEBHOOK_URL).trim();
  if (!(await postTo(hook, messages[0], fetchFn))) {
    // nothing was sent, so this try doesn't count against the hour (a public post that went out does)
    if (!thread) { await turn.undo(); if (look) await look.undo(); }
    return say(502, SAY.discord);
  }
  // the report is in; a game frame that fails on its own doesn't make the player send it all again
  for (const m of messages.slice(1)) await postTo(hook, m, fetchFn);
  return answer(200, { ok: true }, origin);
}

export const onRequestPost = ({ request, env }) => handleReport(request, env);
export function onRequestOptions({ request }) {
  const origin = request.headers.get('Origin');
  if (!allowed(origin)) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: Object.assign(cors(origin), {
    'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'Content-Type', 'access-control-max-age': '86400' }) });
}
