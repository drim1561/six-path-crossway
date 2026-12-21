// The Overlay's health line: one anonymous row per opening of the native Overlay, passed on to Supabase's health_add.
// A Cloudflare Pages Function at /api/health. Design: docs/superpowers/specs/2026-12-20-hub-and-health-line-design.md.
// Each IP gets 10 an hour (only a hash of it is kept, as reports do). The row goes on with the HEALTH_KEY secret in the header
// x-health-key, which health_add (boss-timer/supabase/health.sql) asks for, so nobody skips this limit by calling Supabase straight.
// Supabase checks every field; here only the size and that it is a JSON object.
import { SUPABASE_URL, SUPABASE_ANON_KEY, allowed, cors, takeTurn } from './report.js';

export const HEALTH = { size: 8000, perHour: 10 };
export const LIMITS = new Map();
const HOUR = 3600000;
const answer = (status, body, origin) => Response.json(body, { status, headers: cors(origin) });

export async function handleHealth(request, env, deps = {}) {
  const fetchFn = deps.fetch || ((...a) => fetch(...a)), now = deps.now || Date.now, limits = deps.limits || LIMITS;
  const origin = request.headers.get('Origin');
  if (!allowed(origin)) return Response.json({ error: 'not allowed' }, { status: 403 });
  if (!env || !env.HEALTH_KEY) return answer(500, { error: 'not set up' }, origin);
  if (+request.headers.get('content-length') > HEALTH.size) return answer(413, { error: 'too big' }, origin);
  let text;
  try { text = await request.text(); } catch (e) { return answer(400, { error: 'not a row' }, origin); }
  if (new TextEncoder().encode(text).length > HEALTH.size) return answer(413, { error: 'too big' }, origin);
  let row;
  try { row = JSON.parse(text); } catch (e) { return answer(400, { error: 'not a row' }, origin); }
  if (!row || typeof row !== 'object' || Array.isArray(row)) return answer(400, { error: 'not a row' }, origin);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const turn = await takeTurn(env, limits, ip, now(), 'health', 0, HEALTH.perHour, HOUR);
  if (turn.over) return answer(429, { error: 'slow down' }, origin);
  let r;
  try {
    r = await fetchFn(SUPABASE_URL + '/rest/v1/rpc/health_add', { method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'content-type': 'application/json', 'x-health-key': String(env.HEALTH_KEY).trim() },
      body: JSON.stringify({ r: row }) });
  } catch (e) { r = null; }
  if (!r || !r.ok) {
    console.error('health_add', r ? r.status : 'no answer');
    // a row Supabase refused is as good as sent: trying again would only be refused again. A wrong key (401, 403) is ours to fix
    if (r && r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 403) return answer(400, { error: 'not a row' }, origin);
    if (turn.undo) await turn.undo();
    return answer(502, { error: 'try later' }, origin);
  }
  return answer(200, { ok: true }, origin);
}

export const onRequestPost = ({ request, env }) => handleHealth(request, env);
