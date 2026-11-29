// chat-read.js: Maple Chat in the overlay, the part that turns game frames into Korean chat lines
// (docs/superpowers/specs/2026-11-29-maple-chat-overlay-design.md, task 4).
// Lifted from chat-translator: the row finder (reader.cs RowFinder and Px, ported line for line, so it lists exactly the
// rows the C# one listed on the three recordings), and the Lines and Rows helpers from its index.html that turn a read row
// into a line or into nothing (own lines, English, system lines and repeats are dropped).
// New here: the chat box is found with nothing to mark (Box: the time's [ strokes over the bottom of the game), the reading
// is PP-OCR (chat-ocr.js) instead of Claude, and names are snapped to the speakers already seen.
// The game draws at 1366x768 (or 1229 or 1024 wide) and stretches to the window. Everything here works on the game's own
// pixels, got back by sampling the frame at each of them (Px.undo). Pure logic runs in Node too (tests/chat-read.test.js).
(function (root) {
  'use strict';
  const P = 16;

  /* ===== Px: back to the game's own pixels */
  // Where original pixel 0's centre lands in a crop that starts originInClient pixels into the game's client area.
  function phase(scale, originInClient) { const v = (0.5 * scale - originInClient - 0.5) % scale; return v < 0 ? v + scale : v; }
  // rgba: frame pixels (4 a pixel, w wide). Samples bw x bh points from (ox, oy) in steps of sx, sy, bilinear.
  // Out: 3 bytes a pixel, R G B. When bw and bh are left out they are as many as fit, like reader.cs's Undo.
  function undo(rgba, w, h, sx, sy, ox, oy, bw, bh) {
    if (bw == null) bw = Math.floor((w - ox) / sx);
    if (bh == null) bh = Math.floor((h - oy) / sy);
    const o = new Uint8Array(bw * bh * 3), xm = w - 1.001, ym = h - 1.001;
    for (let y = 0; y < bh; y++) {
      let fy = oy + y * sy; if (fy < 0) fy = 0; if (fy > ym) fy = ym;
      const yi = fy | 0, dy = fy - yi;
      for (let x = 0; x < bw; x++) {
        let fx = ox + x * sx; if (fx < 0) fx = 0; if (fx > xm) fx = xm;
        const xi = fx | 0, dx = fx - xi, i = (yi * w + xi) * 4, j = i + w * 4, k = (y * bw + x) * 3;
        for (let c = 0; c < 3; c++) {
          const v = (rgba[i + c] * (1 - dx) + rgba[i + 4 + c] * dx) * (1 - dy) + (rgba[j + c] * (1 - dx) + rgba[j + 4 + c] * dx) * dy;
          o[k + c] = Math.max(0, Math.min(255, v + 0.5)) | 0;
        }
      }
    }
    return { u: o, bw, bh };
  }

  // How far from a row's text colour a pixel still counts whole, and where it stops counting (the stretch blends a letter's
  // edge with what's behind it). Used for the row's picture (clean) and the finder's rows (byColour).
  const CLEAN_FULL = 50, CLEAN_NONE = 120, CLEAN_SOFT = [0.1, 0.45, 0.85], CLEAN_FAR = 0.25;

  /* ===== RowFinder (reader.cs) */
  // Rows compare on their middle lines. Two rows are the same only if no letter sized patch differs, which keeps a laugh of two
  // letters apart from a laugh of three, and the total difference stays small.
  const L0 = 3, L1 = 14, PATCH = 12, PATCH_MAX = 11, TOTAL_ABS = 10, TOTAL_FRAC = 0.12;
  const MIN_INK = 8, HISTORY = 400, ANSWER_VOTES = 2, SWITCH_VOTES = 10, SWITCH_TIMES = 3;

  // White, orange, pink, green and yellow text. The see-through panel dims the scene well below these.
  function ink(u, bw, bh) {
    const m = new Uint8Array(bw * bh);
    for (let i = 0; i < m.length; i++) {
      const r = u[i * 3], g = u[i * 3 + 1], b = u[i * 3 + 2], mn = Math.min(r, g, b);
      m[i] = (mn >= 165 || (r >= 190 && g >= 100 && g <= 200 && b <= 80) || (r >= 190 && b >= 130 && g <= b - 15 && r >= g + 40) ||
        (g >= 180 && r <= 90 && b <= 90) || (r >= 190 && g >= 190 && b <= 170)) ? 1 : 0;
    }
    return m;
  }
  // Every chat row starts with [time]. A [ is a tall stroke with a foot to its right at the top and the bottom, nothing to its
  // right in between, and nothing just left of it. Looks at x below xMax only. Out: [x, top line] for each.
  function brackets(m, bw, bh, xMax) {
    const out = [];
    for (let x = 0; x + 1 < xMax; x++) {
      let y = 0;
      while (y < bh) {
        if (!m[y * bw + x]) { y++; continue; }
        const y0 = y;
        while (y < bh && m[y * bw + x]) y++;
        const y1 = y - 1, h = y1 - y0 + 1;
        if (h < 9 || h > 13) continue;
        if (!m[y0 * bw + x + 1] || !m[y1 * bw + x + 1]) continue;
        let hollow = true;
        for (let q = y0 + 2; q <= y1 - 2; q++) if (m[q * bw + x + 1]) hollow = false;
        if (!hollow) continue;
        let leftClear = true;
        if (x > 0) for (let q = y0 + 1; q < y1; q++) if (m[q * bw + x - 1]) leftClear = false;
        if (!leftClear) continue;
        out.push([x, y0]);
      }
    }
    return out;
  }
  const luma = (u, j) => Math.floor((u[j + 2] * 11 + u[j + 1] * 59 + u[j] * 30) / 100);

  // markBaseH: how tall the marked box is in game pixels (0: no mark). Rows: { index, top, ink, seq, band, m }.
  function RowFinder(markBaseH) {
    this.markBaseH = markBaseH || 0; this.col = -1; this.topMod = -1; this.resets = 0; this.bandsSkipped = 0; this.lastInk = 0;
    // histOnReset: a cold start (prev gone) also skips rows seen lately. Off for the port tests, on for Box (its box can grow).
    this.histOnReset = false;
    // byColour: a row's ink is only what is near its own text colour, so a bright scene moving behind a see through chat box
    // doesn't make its rows look new. Off for the port tests, on for Box.
    this.byColour = false;
    this.votes = new Map(); this.hist = []; this.prev = null; this.W = 0; this.X0 = 0; this.X1 = 0; this.lastBrackets = [];
  }
  RowFinder.prototype = {
    get ready() { return this.col >= 0; },
    // A [ starts 3 lines into its row.
    get grid() { return (this.topMod - 3 + P) % P; },
    remember(col, topMod) { this.col = col; this.topMod = topMod; this.prev = null; },
    vote(m, bw, bh) {
      const bs = brackets(m, bw, bh, Math.floor(bw / 3));
      for (const [x, y0] of bs) { const k = x * 256 + y0 % P; this.votes.set(k, (this.votes.get(k) || 0) + 1); }
      this.lastBrackets = bs;
    },
    // The first pair to reach 2 votes is the answer. A pair that later far outvotes it replaces it (a remembered answer gone stale).
    settle() {
      if (!this.votes.size) return;
      let best = 0, top = -1;
      for (const [k, v] of this.votes) if (v > top || (v === top && (k >> 8) < (best >> 8))) { best = k; top = v; }
      const bc = best >> 8, bm = best & 255;
      if (bc === this.col && bm === this.topMod) return;
      if (!this.ready) { if (top < ANSWER_VOTES) return; }
      else { const mine = this.votes.get(this.col * 256 + this.topMod) || 0; if (top < SWITCH_VOTES || top <= mine * SWITCH_TIMES) return; }
      this.col = bc; this.topMod = bm; this.prev = null;
    },
    same(a, b) {
      if (a.ink < MIN_INK && b.ink < MIN_INK) return true;
      const W = this.W, X0 = this.X0, X1 = this.X1, col = new Int32Array(W);
      let total = 0;
      for (let y = L0; y < L1; y++) for (let x = X0; x < X1; x++) if (a.m[y * W + x] !== b.m[y * W + x]) { col[x]++; total++; }
      let patch = 0, run = 0;
      for (let x = X0; x < X1; x++) { run += col[x]; if (x - PATCH >= X0) run -= col[x - PATCH]; if (run > patch) patch = run; }
      return patch <= PATCH_MAX && total <= TOTAL_ABS + TOTAL_FRAC * Math.max(a.ink, b.ink);
    },
    makeRow(m, u, bw, top, seq, index) {
      const X0 = this.X0, X1 = this.X1, r = { m: m.slice(top * bw, (top + P) * bw), seq, index, top, ink: 0, band: false };
      let c = 0;
      for (let y = L0; y < L1; y++) for (let x = X0; x < X1; x++) if (r.m[y * bw + x]) c++;
      r.ink = c;
      // A bright ad band: most of the row's middle is bright, measured on the darkest pixels of each small stretch so text doesn't count.
      let bright = 0, n = 0;
      for (let x = X0; x < X1; x += 6) {
        let lowest = 999;
        for (let d = 0; d < 6 && x + d < X1; d++) { const l = luma(u, ((top + 8) * bw + x + d) * 3); if (l < lowest) lowest = l; }
        n++; if (lowest > 105) bright++;
      }
      r.band = n > 0 && bright * 10 >= n * 4;
      if (this.byColour && !r.band) {
        const fg = rowColour(u, bw, top, X0, X1).fg;
        if (fg) {
          c = 0;
          for (let y = 0; y < P; y++) for (let x = 0; x < bw; x++) {
            if (!r.m[y * bw + x]) continue;
            const j = ((top + y) * bw + x) * 3, dr = u[j] - fg[0] - 8, dg = u[j + 1] - fg[1] - 8, db = u[j + 2] - fg[2] - 8;
            if (dr * dr + dg * dg + db * db > CLEAN_NONE * CLEAN_NONE) r.m[y * bw + x] = 0;
            else if (y >= L0 && y < L1 && x >= X0 && x < X1) c++;
          }
          r.ink = c;
        }
      }
      if (r.band) {
        // On a band the ink is the dark pixels.
        c = 0;
        for (let y = 0; y < P; y++) for (let x = 0; x < bw; x++) {
          const v = luma(u, ((top + y) * bw + x) * 3) < 95 || r.m[y * bw + x] ? 1 : 0;
          r.m[y * bw + x] = v;
          if (v && y >= L0 && y < L1 && x >= X0 && x < X1) c++;
        }
        r.ink = c;
      }
      return r;
    },
    // New plain rows in this frame, in order. Bands line rows up but are never returned.
    feed(u, bw, bh, seq) {
      const found = [], m = ink(u, bw, bh);
      let li = 0; for (let i = 0; i < m.length; i++) li += m[i]; this.lastInk = li;
      this.vote(m, bw, bh); this.settle();
      if (!this.ready) return found;
      this.W = bw; this.X0 = Math.max(0, this.col - 1); this.X1 = bw - Math.floor(bw / 25);
      const grid = this.grid, cur = [], mb = this.markBaseH;
      // A row the mark cuts still counts when the capture reaches past the mark and at least 4 of its lines are inside the mark.
      for (let i = 0; grid + i * P + P <= bh && (mb <= 0 || grid + i * P + 4 <= mb); i++) cur.push(this.makeRow(m, u, bw, grid + i * P, seq, i));
      const n = cur.length;
      if (this.prev && this.prev.length !== n) this.prev = null;
      const fresh = [], prev = this.prev, hist = this.hist;
      const notSeen = r => !hist.some(h => this.same(r, h));
      if (!prev) {
        for (const r of cur) if (r.ink >= MIN_INK && (!this.histOnReset || notSeen(r))) fresh.push(r);
      } else {
        // New lines only enter at the bottom, so match from the bottom up at each scroll step. Anything above the matching run (a
        // scene caught in the mark, a row under the mouse) can't make a line look new.
        let shift = -1;
        for (let k = 0; k < n; k++) {
          let run = 0, real = 0;
          for (let i = n - 1 - k; i >= 0; i--) { if (!this.same(cur[i], prev[i + k])) break; run++; if (cur[i].ink >= MIN_INK) real++; }
          if (real >= 2 || (real >= 1 && run === n - k)) { shift = k; break; }
        }
        if (shift >= 0) { for (let i = n - shift; i < n; i++) if (cur[i].ink >= MIN_INK) fresh.push(cur[i]); }
        else {
          // No clean scroll (mouse over a row, box scrolled back, a burst, reopened): only rows not seen lately are new.
          this.resets++;
          for (const r of cur) if (r.ink >= MIN_INK && notSeen(r)) fresh.push(r);
        }
      }
      for (const r of fresh) { hist.push(r); if (r.band) { this.bandsSkipped++; continue; } found.push(r); }
      if (hist.length > HISTORY) hist.splice(0, hist.length - HISTORY);
      this.prev = cur;
      return found;
    },
  };

  // The text colour (fg) and background (bg) of a row. fg as chat-translator's TextColor gave it: the most common colour (channels floored to 16) among bright
  // pixels (strongest channel 170 or more) clearly apart from the background, which is the middle of 16 samples on its second line.
  function rowColour(u, bw, top, x0, x1) {
    x0 = Math.max(0, x0 | 0); x1 = Math.min(bw, x1 | 0);
    if (x1 <= x0) return { fg: null, bg: null };
    const line = top + 1, rs = [], gs = [], bs = [];
    for (let i = 0; i < 16; i++) { const j = (line * bw + Math.round(x0 + (x1 - 1 - x0) * i / 15)) * 3; rs.push(u[j]); gs.push(u[j + 1]); bs.push(u[j + 2]); }
    const mid = a => a.sort((p, q) => p - q)[8], br = mid(rs), bg = mid(gs), bb = mid(bs);
    const counts = new Map(); let best = -1, bestN = 0;
    for (let y = top; y < top + P; y++) for (let x = x0; x < x1; x++) {
      const j = (y * bw + x) * 3, R = u[j], G = u[j + 1], B = u[j + 2];
      if (Math.max(R, G, B) < 170) continue;
      const dr = R - br, dg = G - bg, db = B - bb; if (dr * dr + dg * dg + db * db <= 3600) continue;
      const k = ((R >> 4) << 8) | ((G >> 4) << 4) | (B >> 4), n = (counts.get(k) || 0) + 1; counts.set(k, n);
      if (n > bestN) { bestN = n; best = k; }
    }
    return { fg: best < 0 ? null : [((best >> 8) & 15) * 16, ((best >> 4) & 15) * 16, (best & 15) * 16], bg: [br, bg, bb] };
  }

  /* ===== Lines (chat-translator index.html, the parts Rows uses) */
  const Lines = (function () {
    function nonSpace(s) { return String(s || '').replace(/\s+/g, ''); }
    function lev(a, b) {
      let prev = [], cur;
      for (let j = 0; j <= b.length; j++) prev[j] = j;
      for (let i = 1; i <= a.length; i++) {
        cur = [i];
        for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
      }
      return prev[b.length];
    }
    // The same ㅋㅋ comes back as 국국, 구국, 국하 or 크국 from one read to the next. Only letters count.
    function norm(s) {
      const t = String(s || '').replace(/[^0-9A-Za-z가-힣ㄱ-ㆎ]+/g, '');
      return /^[ㅋ국구크러해커큭쿡]{2,}$/.test(t) ? 'ㅋㅋ' : t.replace(/ㅋ{2,}|국국|구국|국하|크국/g, 'ㅋㅋ');
    }
    function similarity(a, b) { const n = Math.max(a.length, b.length); return n ? 1 - lev(a, b) / n : 1; }
    // How well a shows up somewhere inside the longer b: the best similarity over b's stretches as long as a.
    function within(a, b) { let best = 0; for (let i = 0; i + a.length <= b.length; i++) best = Math.max(best, similarity(a, b.slice(i, i + a.length))); return best; }
    // A reader takes m for rn and l for 1, I or |, so names are compared loosely.
    function normName(s) { return String(s || '').toLowerCase().replace(/rn/g, 'm').replace(/[1i|]/g, 'l').replace(/0/g, 'o').replace(/[^a-z가-힣]/g, ''); }
    function sameName(a, b) {
      a = normName(a); b = normName(b);
      if (!a || !b) return !a && !b;
      // Names cut short (DevO for DevOps): a 4+ letter start of the other name counts.
      const s = a.length < b.length ? a : b, l = s === a ? b : a;
      if (s.length >= 4 && l.indexOf(s) === 0) return true;
      // Letters dropped from a long name (Ra idStin for RapidStinger) leave the rest in order.
      if (s.length >= 6 && s[0] === l[0] && s.length >= l.length * 0.6) {
        let j = 0; for (let i = 0; i < l.length && j < s.length; i++) if (l[i] === s[j]) j++;
        if (j === s.length) return true;
      }
      return lev(a, b) <= Math.max(s.length >= 5 ? 2 : 1, Math.floor(l.length / 4));
    }
    // Your own name also comes back with junk in front (GjFirnmah), so the last four letters of it are enough.
    function isOwn(name, own) { if (sameName(name, own)) return true; const o = normName(own); return o.length >= 5 && normName(name).indexOf(o.slice(-4)) >= 0; }
    // Drops () after friend names, a world tag after whisper names (Sorsina[Windia-21], or its -21] when the [ was lost), time
    // scraps in front and scraps after.
    function cleanName(s) { return String(s || '').replace(/\(\s*\)/g, '').replace(/\s*\[[A-Za-z]+\s*-?\s*\d*\]\s*$/, '').replace(/-\s*\d+\]\s*$/, '').replace(/^[^A-Za-z가-힣]+/, '').replace(/[^A-Za-z0-9가-힣]+$/, '').replace(/\s+/g, ' ').trim(); }
    // Whispers have no colon: "Layla<< hi" is one you sent to Layla, "Layla>> hi" one Layla sent you.
    // The mark also reads as one < or >, and a whisper from another channel has its world after the name (Layla[Windia-7]>> hi).
    const WHISPER = /^\s*([^\s<>«»:]+)\s*(<<|>>|«|»|<|>)\s*/;
    // Megaphone bands are opaque and bright.
    function isMegaphone(bg) { return !!bg && 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2] > 120; }
    // Text colours measured 2026-10-27, steps of 16: friends (240,144..176,0), party (240,192,240) or (240,144,192), whisper
    // (0,240,0), all chat white, system yellow (240,240,144) or salmon (240,176,176).
    function isOrange(c) { return !!c && c[0] >= 224 && c[1] >= 128 && c[1] <= 208 && c[2] <= 64; }
    function isPink(c) { return !!c && c[0] >= 160 && c[2] >= 128 && c[2] > c[1] + 16 && c[0] > c[1] + 32; }
    function isGreen(c) { return !!c && c[1] >= 224 && c[0] <= 64 && c[2] <= 64; }
    function isWhite(c) { return !!c && Math.min(c[0], c[1], c[2]) >= 200 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) <= 40; }
    function isSystemColour(c) { return !!c && c[0] >= 224 && ((c[1] >= 224 && c[2] <= 176) || (Math.abs(c[1] - c[2]) <= 16 && c[1] <= 208)); }
    // Layout wins for whispers and friend (); colour decides the rest. A named line in an unknown colour counts as all chat.
    function channel(raw, p) {
      if (isMegaphone(raw.bg)) return 'megaphone';
      if (p.whisper || isGreen(raw.fg)) return 'whisper';
      if (p.friendMark || isOrange(raw.fg)) return 'friends';
      if (isPink(raw.fg)) return 'party';
      if (!p.named || isSystemColour(raw.fg)) return 'system';
      return 'all';
    }
    // Hangul split into its letters, so one misread letter costs a third of a syllable instead of all of it.
    function jamo(s) {
      return String(s).replace(/[가-힣]/g, c => {
        const i = c.charCodeAt(0) - 0xAC00, t = i % 28;
        return String.fromCharCode(0x1100 + Math.floor(i / 588), 0x1161 + Math.floor(i % 588 / 28)) + (t ? String.fromCharCode(0x11A7 + t) : '');
      });
    }
    function key(s) { return jamo(norm(s).toLowerCase()); }
    // Speaker names, so one read badly (Rapidstinger, Ra idStin) shows as the name read cleanly. Plain game names only.
    const PLAIN = /^[A-Za-z][A-Za-z0-9]{3,11}$/;
    function countName(state, name) { if (PLAIN.test(name || '')) state.names[name] = (state.names[name] || 0) + 1; }
    // A name the player listed wins, then the longer one (DevO loses to DevOps), then the one seen more often, then the first seen.
    function snapName(state, name, always) {
      if (!/[A-Za-z]/.test(name || '')) return name;
      const listed = (always || []).map(cleanName).filter(n => PLAIN.test(n)), known = listed.slice();
      Object.keys(state.names).forEach(n => { if (known.indexOf(n) < 0) known.push(n); });
      const best = known.filter(n => sameName(n, name)).sort((a, b) =>
        (listed.indexOf(b) >= 0) - (listed.indexOf(a) >= 0) || b.length - a.length || (state.names[b] || 0) - (state.names[a] || 0) || known.indexOf(a) - known.indexOf(b))[0];
      return best || name;
    }
    function createState() { return { sent: [], names: {}, mine: {} }; }
    // A long reply of mine that came back in the box under a name: two of them and that name is mine (the page isn't told the
    // player's name), so a reply read too badly to match what was sent is still dropped. A short one (ㅎㅇ) proves nothing.
    function noteMine(state, name, k) { if (PLAIN.test(name || '') && k.length >= 15) state.mine[name] = (state.mine[name] || 0) + 1; }
    function mineName(state) {
      const ns = Object.keys(state.mine);
      return ns.find(n => ns.reduce((t, o) => t + (sameName(n, o) ? state.mine[o] : 0), 0) >= 2) || null;
    }
    // Replies this page made, so the same text coming back through game chat is not shown again.
    function noteSent(state, text) { state.sent.push(key(text)); if (state.sent.length > 20) state.sent.shift(); }
    function sentBefore(state, k) {
      return state.sent.some(s => similarity(s, k) >= 0.8 || (s.length >= 8 && k.length > s.length && within(s, k) >= 0.8) || (k.length >= 15 && s.length > k.length && within(k, s) >= 0.8));
    }
    return { nonSpace, lev, norm, similarity, within, normName, sameName, isOwn, cleanName, WHISPER, isMegaphone, isOrange, isPink, isGreen, isWhite,
      isSystemColour, channel, jamo, key, countName, snapName, createState, noteSent, sentBefore, noteMine, mineName };
  })();

  /* ===== Rows (chat-translator index.html): one read row turned into a line, or into nothing */
  // The finder relists rows and a missed line is the thing to avoid, so repeats are dropped here, after reading, and a line
  // with no name is shown rather than lost.
  const Rows = (function () {
    const KOREAN = /[가-힣ㄱ-ㆎ]/, REPEAT = 0.85, LOOSE = 0.8;
    // [HH:MM] name : message, or a whisper, or a row with no time that carries on the row above.
    function parseRow(text) {
      const t = String(text || '').trim();
      if (!t || /^none\W*$/i.test(t)) return null;
      const m = /^\[(\d\d):(\d\d)\]\s*(.*)$/.exec(t);
      if (!m) return { time: null, name: '', msg: t, friend: false, whisper: null, named: false, cont: true };
      const time = m[1] + ':' + m[2], rest = m[3], w = Lines.WHISPER.exec(rest);
      if (w) return { time, name: Lines.cleanName(w[1]), msg: rest.slice(w[0].length).trim(), friend: false, whisper: /<|«/.test(w[2]) ? 'out' : 'in', named: true, cont: false };
      let at = rest.indexOf(' : '), len = 3;
      if (at < 0) { at = rest.indexOf(':'); len = 1; }
      if (at <= 0) return { time, name: '', msg: rest.trim(), friend: false, whisper: null, named: false, cont: false };
      const raw = rest.slice(0, at);
      return { time, name: Lines.cleanName(raw), msg: rest.slice(at + len).trim(), friend: /\(\s*\)\s*$/.test(raw), whisper: null, named: true, cont: false };
    }
    function createState() { return { seen: [], prev: null }; }
    // The same row comes back read a little differently (a letter off, the scene's scraps on its end, its spaces gone), so the
    // words are also compared as Korean letters alone, split into their strokes. Numbers must be the same ones: 3개 and 5개
    // are two lines.
    const digits = s => s.replace(/\D+/g, ' ').trim(), strokes = s => Lines.jamo(s.replace(/[^가-힣]+/g, ''));
    function sameWords(a, b) {
      if (digits(a) !== digits(b)) return false;
      if (Lines.similarity(a, b) >= REPEAT) return true;
      const ja = strokes(a), jb = strokes(b);
      return Math.min(ja.length, jb.length) >= 12 && Lines.similarity(ja, jb) >= LOOSE;
    }
    function isRepeat(state, time, name, text) {
      // A row with nothing to go on but its words matches on the words alone. A time or a name that didn't read (null, '')
      // matches any.
      return state.seen.some(x => (!time || !x.time || x.time === time) && (!time || !name || !x.name || x.name === name || Lines.sameName(x.name, name)) && sameWords(x.text, text));
    }
    // English read as Korean junk (t>fame이poy): every Korean letter stands alone with other letters right against both its sides.
    function stray(msg) {
      if (/[ㄱ-ㆎ]/.test(msg) || /[가-힣]{2}/.test(msg)) return false;
      return /[가-힣]/.test(msg) && !/(^|\s)[가-힣]|[가-힣](\s|$)/.test(msg);
    }
    // row: { n (rows are numbered in the order they came), text, fg, bg, at, noTime (its time didn't read) }. opts: { ownName, lines (Lines state) }.
    function take(state, row, opts) {
      const p = parseRow(row.text), prev = state.prev, follows = !!prev && row.n === prev.n + 1;
      if (!p) return null;
      if (p.cont) {
        if (follows) {
          // A row that carries on a line we dropped (my own, a system line) is dropped with it.
          if (prev.drop) { state.prev = { n: row.n, drop: true }; return null; }
          p.time = prev.time; p.name = prev.name; p.friend = prev.friend; p.whisper = prev.whisper; p.named = prev.named;
        } else if (Lines.isSystemColour(row.fg)) return null;
      }
      const drop = () => { state.prev = { n: row.n, drop: true }; return null; };
      // a time and a bare colon (the name didn't read) is still someone's line
      if (p.time && !p.named && !/^\s*:/.test(p.msg)) return drop();
      if (!p.named) p.msg = p.msg.replace(/^\s*:\s*/, '');
      if (p.whisper === 'out') return drop();
      const mine = opts.ownName || (opts.lines && Lines.mineName(opts.lines));
      if (p.name && mine && Lines.isOwn(p.name, mine)) return drop();
      let channel = Lines.channel({ fg: row.fg, bg: row.bg }, { whisper: p.whisper, friendMark: p.friend, named: true });
      // Colours can be misread over a bright map, and a real line with a name stays even in a system colour.
      if (channel === 'system') channel = 'all';
      const msg = p.msg, korean = KOREAN.test(msg), zzz = !korean && /^z{2,}[.,!?~]*$/i.test(Lines.nonSpace(msg));
      state.prev = { n: row.n, drop: false, time: p.time, name: p.name, friend: p.friend, whisper: p.whisper, named: p.named };
      if ((!korean && !zzz) || stray(msg)) return null;
      if (opts.lines && Lines.sentBefore(opts.lines, Lines.key(msg))) { if (!p.whisper) Lines.noteMine(opts.lines, p.name, Lines.key(msg)); return drop(); }
      const text = Lines.nonSpace(msg), time = row.noTime ? null : p.time;
      if (isRepeat(state, time, p.name, text)) return null;
      state.seen.push({ time, name: p.name, text });
      if (state.seen.length > 300) state.seen.shift();
      return { time: p.time || '', name: p.name, ko: zzz ? 'zzz' : msg, channel, parts: [zzz ? 'zzz' : msg], rows: [row.n], at: row.at };
    }
    return { parseRow, createState, take };
  })();

  /* ===== What the reader read, made into the [HH:MM] name : message form Rows takes */
  // PP-OCR reads the time's brackets and colon loosely ([20:57], 20:57], [2057], (20.57)). timed: the finder saw a [ at the start of
  // this row, so it starts with a time even when the time reads badly (then it shows no time and goes on as 00:00, so the same
  // row read again with its time right is not seen as a repeat and can show twice).
  // A row with no [ carries on the one above, so a time looking start there is just words (2000 메소에 팔아요).
  function tidyRead(text, timed) {
    let t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!timed) return { text: t.replace(/^\[/, ''), time: true };
    const m = /^[\[({|lI1]?\s*([0-2]?\d)\s*[:;.,]?\s*([0-5]\d)\s*[\])}|lIJ1]?\s*/.exec(t);
    if (m && +m[1] < 24) return { text: '[' + ('0' + m[1]).slice(-2) + ':' + m[2] + '] ' + t.slice(m[0].length), time: true };
    // the time is lost: drop what's left of it (up to a ] in the first 9 letters, or a short first piece with digits)
    const close = t.indexOf(']');
    t = close >= 0 && close < 9 ? t.slice(close + 1) : t.replace(/^[^\s가-힣]{0,7}\d[^\s가-힣]{0,7}?(?=[A-Za-z가-힣]|\s|$)\s*/, '');
    return { text: '[00:00] ' + t.trim(), time: false };
  }
  // A time read on its own ([20:57] cut off at its ]): o for 0 and l, I, | for 1 are the slips; anything but 4 digits that make
  // a time is no time (null).
  function readTime(text) {
    const d = String(text || '').replace(/[oO]/g, '0').replace(/[lI|i!]/g, '1').replace(/\D/g, '');
    if (d.length !== 4 || +d.slice(0, 2) > 23 || +d.slice(2) > 59) return null;
    return d.slice(0, 2) + ':' + d.slice(2);
  }
  // The colon after a name read as nothing (RapidStinger 너가 원하는대로): a first word that is a name seen before gets it back,
  // and so does a Latin name with Korean right after it.
  function fixColon(rest, names) {
    rest = String(rest || '').replace(/\s+/g, ' ').trim().replace(/^[\])}|]\s*/, '');
    if (/:/.test(rest) || Lines.WHISPER.test(rest)) return rest;
    const sp = rest.indexOf(' '), first = sp > 0 ? rest.slice(0, sp) : '';
    if (first && Object.keys(names).some(n => Lines.sameName(n, first))) return first + ' : ' + rest.slice(sp + 1);
    // The rest of a timed row starts with its speaker, so a Latin name run straight into Korean (Jay0싸움걸면) is split there.
    const g = /^([A-Za-z][A-Za-z0-9]{1,12})(?:\(\s*\)?)?\s*(?=[가-힣ㄱ-ㆎ])/.exec(rest);
    if (g) return g[1] + ' : ' + rest.slice(g[0].length);
    return rest;
  }

  /* ===== Box: finding the chat box with nothing to mark */
  // The search: the bottom 60% of the game, undone at the HUD's stretch. The time's [ strokes vote for the chat's column and
  // grid (RowFinder's vote and settle); the box is the rows a [ showed in lately at that column, from its column less 6 to 558
  // past it (the width of the box Rimmah marked on recording C). Rows the [ hasn't shown in for STALE frames drop out, so a
  // smaller chat box stops reading the scene above it.
  const LEFT = 6, WIDE = 564, STALE = 240, SEARCH_TOP = 0.4;

  // geo: { gx, gy, gw, gh, sx, sy }: the game's client area in the frame (gx, gy its top left, gw, gh its size) and its stretch
  // across and down, which differ (2560x1440 is 1.874 across and 1.875 down, and a row's sample points drift off the letters if
  // one is used for both). Left out, sx is gw / 1366 and sy gh / 768. A base pixel (bx, by) samples the frame at
  // gx + (sx - 1) / 2 + bx * sx, as Px.Phase has it.
  function scales(g) { return { sx: g.sx || g.gw / 1366, sy: g.sy || g.gh / 768 }; }
  function geoKey(g) { const { sx, sy } = scales(g); return [g.gx, g.gy, g.gw, g.gh, sx, sy].map(v => Math.round(v * 1000)).join(','); }

  function createBox() {
    const box = { key: null, finder: null, locator: null, seen: new Map(), frame: 0, rows: null, col: -1 };
    box.reset = function () { box.locator = new RowFinder(0); box.finder = null; box.seen = new Map(); box.rows = null; box.frame = 0; box.col = -1; };
    // px: { data (RGBA), width, height } of the frame. Returns { ready, rows (fresh finder rows with base y, timed), area }.
    box.feed = function (px, geo, seq) {
      const k = geoKey(geo);
      if (k !== box.key) { box.key = k; box.reset(); }
      box.frame++;
      const { sx, sy } = scales(geo), baseW = Math.floor(geo.gw / sx + 1e-6), baseH = Math.floor(geo.gh / sy + 1e-6), y0 = Math.floor(baseH * SEARCH_TOP);
      const wide = undo(px.data, px.width, px.height, sx, sy, geo.gx + (sx - 1) / 2, geo.gy + (sy - 1) / 2 + y0 * sy, baseW, baseH - y0);
      const m = ink(wide.u, wide.bw, wide.bh), loc = box.locator;
      loc.vote(m, wide.bw, wide.bh); loc.settle();
      if (!loc.ready) return { ready: false, rows: [] };
      if (loc.col !== box.col || (box.topMod != null && box.topMod !== loc.topMod)) { box.seen = new Map(); box.finder = null; box.rows = null; }
      box.col = loc.col; box.topMod = loc.topMod;
      const grid = loc.grid;
      const timed = new Set();
      for (const [x, yb] of loc.lastBrackets) if (x === loc.col && yb % P === loc.topMod) { const i = (yb - grid - 3) / P; box.seen.set(i, box.frame); timed.add(i); }
      for (const [i, f] of box.seen) if (box.frame - f > STALE) box.seen.delete(i);
      // One row with a [ is the box once that [ has held its place for a few frames (a quiet chat with one line in it).
      if (!box.seen.size || (box.seen.size < 2 && (loc.votes.get(loc.col * 256 + loc.topMod) || 0) < 3)) return { ready: false, rows: [] };
      const idx = [...box.seen.keys()], r0 = Math.min(...idx), r1 = Math.max(...idx);
      if (!box.rows || box.rows[0] !== r0 || box.rows[1] !== r1) {
        const had = box.finder;
        box.rows = [r0, r1]; box.finder = new RowFinder(0); box.finder.histOnReset = true; box.finder.byColour = true; box.finder.remember(LEFT, 3);
        // the rows it already listed stay listed when the box grows or shrinks
        if (had) box.finder.hist = had.hist;
      }
      const x0 = Math.max(0, loc.col - LEFT), bw = Math.min(WIDE, wide.bw - x0), top = grid + r0 * P, bh = (r1 - r0 + 1) * P;
      if (top < 0 || top + bh > wide.bh || bw < 100) return { ready: false, rows: [] };
      const u = new Uint8Array(bw * bh * 3);
      for (let y = 0; y < bh; y++) u.set(wide.u.subarray(((top + y) * wide.bw + x0) * 3, ((top + y) * wide.bw + x0 + bw) * 3), y * bw * 3);
      if (box.finder.col !== loc.col - x0) box.finder.remember(loc.col - x0, 3);
      const fresh = box.finder.feed(u, bw, bh, seq);
      const area = { x0, y0: y0 + top, bw, bh };
      return {
        ready: true, area,
        rows: fresh.map(r => ({ index: r0 + r.index, baseX: x0, baseY: y0 + top + r.top, baseW: bw, timed: timed.has(r0 + r.index) || hasBracket(r, bw, box.finder.col),
          ...rowColour(u, bw, r.top, box.finder.col + 1, bw - Math.floor(bw / 25)), ink: r.ink, timeEnd: timeEnd(r.m, bw, box.finder.col) })),
      };
    };
    return box;
  }
  // Where the time's ] ends: [HH:MM] is 42 base pixels wide, the ] its last two columns, so the first gap of 4 empty columns
  // (lines 2 to 14) from 42 to 60 past the [ (a time with 1s in it has gaps inside it, so the search starts past the ]). A megaphone row's pink or
  // yellow band has no gaps, so it finds none (-1) and the row is read whole.
  function timeEnd(m, bw, col) {
    let run = 0;
    for (let x = col + 42; x < Math.min(bw, col + 60); x++) {
      let empty = true;
      for (let y = 2; y <= 14 && empty; y++) if (m[y * bw + x]) empty = false;
      run = empty ? run + 1 : 0;
      if (run === 4) return x - 3;
    }
    return -1;
  }
  // a [ at the row's column, 3 lines in (the locator sees only the strokes of this frame, the row has its own pixels)
  function hasBracket(r, bw, col) {
    const bs = brackets(r.m, bw, P, col + 2);
    return bs.some(([x, y]) => x === col && y === 3);
  }

  /* ===== The whole reader */
  // opts: { ocr (ChatOcr.open's reader: read(src, x, y, w, h) gives { text }), ownName, always (names typed by the player) }.
  // feed(src, px, geo): src anything drawImage takes (the still frame the pixels came from), px its RGBA { data, width, height }.
  // Gives { state: 'looking' | 'reading', lines: [{ time, name, ko, channel, at, read }] }. One feed at a time.
  function create(opts) {
    opts = opts || {};
    const box = createBox(), rows = Rows.createState(), lines = Lines.createState();
    let seq = 0, n = 0;
    const api = {
      box, lines,
      noteSent: text => Lines.noteSent(lines, text),
      async feed(src, px, geo, at) {
        at = at == null ? Date.now() : at;
        const got = box.feed(px, geo, seq++);
        if (!got.ready) return { state: 'looking', lines: [] };
        const { sx, sy } = scales(geo), out = [];
        // Each row's picture is cut first, so the frame can move on while the reader works.
        const cuts = got.rows.map(r => {
          const cy = geo.gy + (sy - 1) / 2 + (r.baseY + 8) * sy, y = Math.max(0, Math.round(cy - 10.7 * sy)), h = Math.min(px.height - y, Math.round(21.4 * sy));
          const x = Math.max(0, Math.round(geo.gx + r.baseX * sx)), w = Math.min(px.width - x, Math.round(r.baseW * sx));
          // A timed row is read as two pictures, its time and the rest: read whole, the reader runs the ] into the name
          // ([2:5jJay) or loses the time.
          const split = r.timed && r.timeEnd > 0 ? Math.round(r.timeEnd * sx) : 0;
          // a row on a megaphone's bright band is dark letters, and is read as it is
          const wash = opts.clean !== false && r.fg && !Lines.isMegaphone(r.bg), ry = geo.gy + (sy - 1) / 2 + r.baseY * sy, pic = (...b) => (wash && cutClean(px, ...b, r.fg, Math.round(ry - sy / 2), Math.round(ry + 15.5 * sy), r.bg)) || cut(src, ...b);
          if (!split) return { r, parts: [{ box: [x, y, w, h], pic: pic(x, y, w, h) }] };
          const t = [x, y, split, h], rest = [x + split, y, w - split, h];
          return { r, parts: [{ box: t, pic: pic(...t) }, { box: rest, pic: pic(...rest) }] };
        });
        const readPart = p => p.pic ? opts.ocr.read(p.pic, 0, 0, p.box[2], p.box[3]) : opts.ocr.read(src, ...p.box);
        for (const c of cuts) {
          const rowN = ++n;
          if (!opts.ocr) continue;
          let t, read;
          if (c.parts.length === 2) {
            const tr = await readPart(c.parts[0]), rr = await readPart(c.parts[1]), time = readTime(tr.text);
            read = { text: tr.text + ' | ' + rr.text };
            t = { text: '[' + (time || '00:00') + '] ' + fixColon(rr.text, lines.names), time: !!time };
          } else {
            read = await readPart(c.parts[0]);
            t = tidyRead(read.text, c.r.timed);
          }
          const line = Rows.take(rows, { n: rowN, text: t.text, fg: c.r.fg, bg: c.r.bg, at, noTime: !t.time }, { ownName: opts.ownName, lines });
          if (!line) continue;
          if (!t.time) line.time = '';
          if (line.name) { Lines.countName(lines, line.name); line.name = Lines.snapName(lines, line.name, opts.always); }
          line.read = read.text;
          out.push(line);
        }
        return { state: 'reading', lines: out };
      },
    };
    return api;
  }
  // The chat box is see through, so a row's picture holds the scene behind it too, and the reader reads that as letters (a
  // poster's words on the end of a line, a taxi inside a name). The text is one flat colour, so everything that isn't near the
  // row's colour is painted out: out is RGBA, w x h, the row's letters in black on white (the reader does better with dark
  // letters on white than the other way: 떴 came out as 떻 and names lost letters in white on black). Lines outside y0 to y1
  // (the row's own 16 lines; the picture is cut taller) are left white, so the tails of the row above stay out.
  // px: the frame's { data, width }.
  // fg: the row's colour as rowColour gives it (channels floored to 16).
  function clean(px, x, y, w, h, fg, y0, y1, bg) {
    if (y0 == null) { y0 = y; y1 = y + h; }
    // A letter's own pixels are near the text colour. Over a dim panel its soft edges are far from it, and without them mm reads
    // as rn, so a soft pixel is kept only where it touches a letter. Without the row's background the cut is the tight one.
    const span = bg ? Math.hypot(fg[0] + 8 - bg[0], fg[1] + 8 - bg[1], fg[2] + 8 - bg[2]) : 0;
    const FULL = Math.max(CLEAN_FULL, CLEAN_SOFT[0] * span), CORE = Math.max(CLEAN_NONE, CLEAN_SOFT[1] * span), NONE = Math.max(CLEAN_NONE, CLEAN_SOFT[2] * span);
    const out = new Uint8ClampedArray(w * h * 4), dist = new Float32Array(w * h), d = px.data, fr = fg[0] + 8, fgr = fg[1] + 8, fb = fg[2] + 8;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = ((y + j) * px.width + x + i) * 4, dr = d[k] - fr, dg = d[k + 1] - fgr, db = d[k + 2] - fb;
      dist[j * w + i] = y + j < y0 || y + j >= y1 ? 1e9 : Math.sqrt(dr * dr + dg * dg + db * db);
    }
    // how far a soft edge reaches: the game is drawn bigger by about this many pixels to one
    const R = Math.max(1, Math.round((y1 - y0) / 16)), near = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (dist[j * w + i] < CORE)
      for (let b = Math.max(0, j - R); b <= Math.min(h - 1, j + R); b++) for (let a = Math.max(0, i - R); a <= Math.min(w - 1, i + R); a++) near[b * w + a] = 1;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const t = dist[j * w + i], o = (j * w + i) * 4; let v = 255;
      // Away from any letter the scene stays as a faint print: on a blank page the reader takes thin letters apart (mm as rn).
      if (t < NONE) { v = t <= FULL ? 0 : Math.round(255 * (t - FULL) / (NONE - FULL)); if (!near[j * w + i]) v = 255 - Math.round(CLEAN_FAR * (255 - v)); }
      out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255;
    }
    return out;
  }
  function cutClean(px, x, y, w, h, fg, y0, y1, bg) {
    if (typeof OffscreenCanvas === 'undefined' || typeof ImageData === 'undefined' || w <= 0 || h <= 0) return null;
    const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(clean(px, x, y, w, h, fg, y0, y1, bg), w, h), 0, 0);
    return c;
  }
  function cut(src, x, y, w, h) {
    if (typeof OffscreenCanvas === 'undefined' || !src || w <= 0 || h <= 0) return null;
    const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h);
    return c;
  }

  const api = { P, phase, scales, undo, ink, brackets, RowFinder, rowColour, Lines, Rows, tidyRead, readTime, fixColon, timeEnd, clean, createBox, create };
  root.ChatRead = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
