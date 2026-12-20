/* pickup-lines.js (window.PickupLines): reads the game's pickup lines (the up to 6 lines above the quickslots, right edge,
   newest at the bottom: "You have gained mesos (+41)", "Medicine With... x1 earned. (Etc)", yellow "You received EXP (+24)")
   from one cropped strip of a frame. Pure functions on image data {w, h, data} (RGBA), no DOM.
   Everything is measured at game scale (1366x768, what the client draws before it stretches): the strip is shrunk by the
   stretch k = frameH / 768 into 267 x 96 game pixels of ink first, so templates work at any window size. */
(function (root) {
  const GW = 267, GH = 96, ROWS = 6, PITCH = 14.13, YC0 = 12.5, BAND = 6;   // game px: strip size, row pitch, first row centre, half row height
  const STRIP_ABOVE = 240, STRIP_W = 267;                                  // strip top is 240 game px above the frame bottom
  let T = { words: {}, glyphs: {} };

  // The strip box in frame pixels. The client fills the frame (borderless full screen, or a 16:9 window share), so the
  // right and bottom edges of the frame are the client's. (The EXP line can't anchor it: its x moves with the EXP text.)
  // s (optional) is the HUD stretch grind.js measured: a 1280x720 client (and UI Size Ideal) lays the lines out the same in
  // its own pixels, so on the same screen they are drawn bigger (2x at 1440 high, not 1.875x; s reads 1.966 there)
  function stripArea(w, h, s) {
    // a window at its own size is 1, whatever its title bar adds to h (screen.js textK has the same rule)
    const k = s > 0.96 && s < 1.08 ? 1 : s && Math.abs(s - h / 720) < Math.abs(s - h / 768) ? h / 720 : h / 768;
    return { x: Math.round(w - STRIP_W * k), y: Math.round(h - STRIP_ABOVE * k), w: Math.round(STRIP_W * k), h: Math.round(GH * k) };
  }

  // ink coverage at game scale: white (min rgb > 185) and yellow, each 0..1 per game pixel. The game draws every line with a
  // dark outline, so a bright pixel counts only with the outline on both sides of it within R frame pixels, left and right or
  // above and below: a sunlit rock (yellow) or mist (white) behind the lines has no outline round it and stays out.
  // edge is white with a dark pixel within R on any one side: the outline is see through, so over pale sand only the inside of
  // a digit (where two outlines overlap) and its drop shadow stay dark, and a digit's outer strokes have dark on one side only.
  // The mesos digits read from it; the row kinds and item lines keep white.
  function toGame(img) {
    const k = img.w / GW, white = new Float32Array(GW * GH), yellow = new Float32Array(GW * GH), edge = new Float32Array(GW * GH), yedge = new Float32Array(GW * GH), faint = new Float32Array(GW * GH), d = img.data;
    const W = img.w, H = img.h, n = W * H, R = Math.ceil(k) + 1, kind = new Uint8Array(n), dark = new Uint8Array(n), bright = new Uint8Array(n), gold = new Uint8Array(n), dim = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const i = p * 4, r = d[i], g = d[i + 1], b = d[i + 2], mn = Math.min(r, g, b), mx = Math.max(r, g, b);
      if (r > 160 && g > 140 && b < 160 && r - b > 50) gold[p] = 1;   // yellow edge ink: the EXP and bonus digits
      if ((r > 120 && g > 100 && r - b > 30) || (mn > 130 && mx - mn < 60)) dim[p] = 1;   // faint ink: a second look at EXP digits
      if (mn > WHITE_T) bright[p] = 1;   // edge ink takes any bright pixel: the video's colour bleed tints white strokes over sand
      if (mx < DARK) dark[p] = 1; else if (mn > WHITE_T && mx - mn < 50) kind[p] = 1; else if (r > 170 && g > 170 && b < 140 && r - b > 65) kind[p] = 2;
    }
    // framed[p]: the nearest dark pixel left and right (or up and down) are each within R
    // edged[p]: a dark pixel within R on any side (framed is always edged too)
    const near = new Uint8Array(n), framed = new Uint8Array(n), edged = new Uint8Array(n);
    for (let y = 0; y < H; y++) {
      let last = -1e9; for (let x = 0; x < W; x++) { const p = y * W + x; if (dark[p]) last = x; else if (x - last <= R) near[p] = edged[p] = 1; }
      last = 1e9; for (let x = W - 1; x >= 0; x--) { const p = y * W + x; if (dark[p]) last = x; else if (last - x <= R) { edged[p] = 1; if (near[p]) framed[p] = 1; } }
    }
    near.fill(0);
    for (let x = 0; x < W; x++) {
      let last = -1e9; for (let y = 0; y < H; y++) { const p = y * W + x; if (dark[p]) last = y; else if (y - last <= R) near[p] = edged[p] = 1; }
      last = 1e9; for (let y = H - 1; y >= 0; y--) { const p = y * W + x; if (dark[p]) last = y; else if (last - y <= R) { edged[p] = 1; if (near[p]) framed[p] = 1; } }
    }
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      const x0 = Math.round(gx * k), x1 = Math.max(x0 + 1, Math.round((gx + 1) * k)), y0 = Math.round(gy * k), y1 = Math.max(y0 + 1, Math.round((gy + 1) * k));
      let w = 0, y = 0, s = 0, ys = 0, fs = 0, c = 0;
      for (let yy = y0; yy < y1 && yy < H; yy++) for (let xx = x0; xx < x1 && xx < W; xx++) {
        const p = yy * W + xx; c++;
        if (bright[p] && edged[p]) s++;
        if (gold[p] && edged[p]) ys++;
        if (dim[p] && edged[p]) fs++;
        if (!framed[p]) continue;
        if (kind[p] === 1) w++; else if (kind[p] === 2) y++;
      }
      white[gy * GW + gx] = c ? w / c : 0; yellow[gy * GW + gx] = c ? y / c : 0; edge[gy * GW + gx] = c ? s / c : 0; yedge[gy * GW + gx] = c ? ys / c : 0; faint[gy * GW + gx] = c ? fs / c : 0;
    }
    return { white, yellow, edge, yedge, faint };
  }
  const INK = 0.3, WHITE_T = 185, DARK = 150;
  const rowTop = i => Math.round(YC0 + PITCH * i - BAND), BH = BAND * 2;
  // boolean ink of row i from a coverage map: BH rows x GW columns, as an array of Uint8Array
  function rowInk(cov, i) {
    const y0 = rowTop(i), out = [];
    for (let y = 0; y < BH; y++) { const r = new Uint8Array(GW); for (let x = 0; x < GW; x++) r[x] = y0 + y >= 0 && y0 + y < GH && cov[(y0 + y) * GW + x] > INK ? 1 : 0; out.push(r); }
    return out;
  }
  const count = ink => ink.reduce((a, r) => a + r.reduce((p, v) => p + v, 0), 0);

  // template: { w, rows: [ '..##..', ... ] } of BH strings. Slide it over the row; score is the smaller of "template ink
  // found in the row" and "row ink under the template that the template explains", each within one pixel.
  function maskOf(t) { return t.rows.map(s => Uint8Array.from(s, c => c === '#' ? 1 : 0)); }
  function near(ink, x, y) { for (let dy = -3; dy <= 3; dy++) { const r = ink[y + dy]; if (!r) continue; for (let dx = -1; dx <= 1; dx++) if (r[x + dx]) return true; } return false; }
  // Dice overlap of the template and the row under it, best over a shift of one pixel up or down (the stretch rounds rows
  // differently): 2 * both / (template ink + row ink in the template's box). Same text scores high, other text much lower.
  function slide(ink, t, from, to) {
    const m = t.mask || (t.mask = maskOf(t)); let best = { score: 0, x: -1 };
    let n = 0; for (const r of m) for (const v of r) n += v;
    if (!n) return best;
    for (let x0 = Math.max(0, from | 0); x0 <= Math.min(GW - t.w, to == null ? GW : to); x0++) for (let dy = -3; dy <= 3; dy++) {
      let both = 0, rn = 0;
      for (let y = 0; y < BH; y++) { const r = ink[y + dy]; if (!r) continue; const mr = m[y]; for (let x = 0; x < t.w; x++) if (r[x0 + x]) { rn++; if (mr[x]) both++; } }
      const sc = 2 * both / (n + rn);
      if (sc > best.score) best = { score: sc, x: x0 };
    }
    return best;
  }
  function nearT(m, x, y) { for (let dy = -3; dy <= 3; dy++) { const r = m[y + dy]; if (!r) continue; for (let dx = -1; dx <= 1; dx++) if (r[x + dx]) return true; } return false; }

  // YELLOW_MIN: the faintest real EXP line in the fixtures has 63 yellow pixels; an item line over sand scaled down picks up 49
  const WHITE_MIN = 40, YELLOW_MIN = 55, WORD_OK = 0.8, PAIR_OK = 0.44, PAIR_GAP = 41;
  // how well 'gained' and 'mesos' fit side by side, PAIR_GAP apart (give or take 3): each word's best spot, the other
  // looked for beside it, and the better of the two pairs' average
  function pairOf(w) {
    const g = T.words.gained, ms = T.words.mesos; if (!g || !ms) return 0;
    const a = slide(w, ms), b = slide(w, g);
    return Math.max(a.score + slide(w, g, a.x - PAIR_GAP - 3, a.x - PAIR_GAP + 3).score, b.score + slide(w, ms, b.x + PAIR_GAP - 3, b.x + PAIR_GAP + 3).score) / 2;
  }
  // 6 chars, index 0 top, 5 newest: E an EXP or bonus line (yellow, or a white EXP line), I item line, M mesos line, ? ink that is none of those (a fading
  // line, another tab ending, a window over it), . nothing
  // rows: the 6 letters; sig: each row's ink as white or yellow pixels per column (6 arrays of GW counts, 0 to BH), which
  // the tracker compares between reads to tell how far the stack moved
  function readRows(img) {
    const g = toGame(img), out = [], sig = [];
    for (let i = 0; i < ROWS; i++) {
      const y = rowInk(g.yellow, i), w = rowInk(g.white, i), yn = count(y), wn = count(w), s = new Uint8Array(GW);
      for (let x = 0; x < GW; x++) for (let r = 0; r < BH; r++) if (w[r][x] || y[r][x]) s[x]++;
      sig.push(s);
      if (yn >= YELLOW_MIN && yn > wn) { out.push('E'); continue; }
      if (wn >= WHITE_MIN) {
        // a mesos line: 'gained' or 'mesos' fits well and clearly better than an item line's 'earned.'
        // (over Excavation's bright sand a clean mesos line scores 0.55 to 0.65; no other line reaches a 0.15 lead).
        // Checked before the tab, since a mesos line over sand can come near an item line's tab score but never its lead.
        // The two words must also sit 41 apart, as in "gained mesos": a white "You received EXP (+35)" line over sand fits
        // 'mesos' alone at 0.56, but as a pair 0.41 at most, where every real mesos line pairs at 0.46 or more.
        const sc = n => T.words[n] ? slide(w, T.words[n]).score : 0, e = sc('earned.'), m = Math.max(sc('gained'), sc('mesos'));
        if (m >= 0.55 && m - e >= 0.15 && pairOf(w) >= PAIR_OK) { out.push('M'); continue; }
        if (tabOf(w)) { out.push('I'); continue; }
        // a white EXP line (your own killing hit): its right end reads as "EXP (+n)"
        const x = readExpInk(bothInk(rowInk(g.edge, i), rowInk(g.yedge, i)), undefined, rowInk(g.faint, i));
        out.push(x && x.word === 'EXP' ? 'E' : '?'); continue;
      }
      out.push(wn + yn >= 12 ? '?' : '.');
    }
    return { rows: out.join(''), sig };
  }
  const rowsOf = img => readRows(img).rows;


  // ---- new lines vs lines that moved up ----
  // The stack scrolls up as lines arrive, so the new read is the old one shifted up by 0 to 5 rows (a kill can drop four lines
  // in half a second). With each row's ink (sig, see readRows) the shift is the one where the most rows keep the same ink: a
  // row pair whose column profiles match (SIG_SAME, within a column) scores 1, one that clearly differs (under SIG_DIFF) -1.
  // Two mesos lines differ only in their digits, so they must match closer (SIG_SAME_M) before they say the stack held. A line
  // can fade between reads (SIG_FADE, a small cost) but ink never appears in a row the stack moved onto (SIG_APPEAR, a full
  // vote against). A row with less than SIG_MIN ink is empty (specks of sand or mist that change between
  // reads would otherwise vote the stack up and birth a line that never moved). Ink sees a ?
  // row and tells two item lines apart, which letters can't (quick double pickups read as too small a shift). Without ink only
  // the known letters vote: agreeing rows minus disagreeing ones. A tie takes the smaller shift. A line of the new read is a
  // birth where no known line sat before it after the shift (nothing, a row never read, a different line, or the same letter
  // with clearly different ink). prev is what each row was last known as (see shiftKnown); ps and ns are the two reads' ink.
  const isLine = c => c === 'I' || c === 'M' || c === 'E';
  const SIG_SAME = 0.6, SIG_SAME_M = 0.8, SIG_DIFF = 0.35, SIG_FADE = -0.25, SIG_APPEAR = -1, SIG_MIN = 40;
  const sumOf = a => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i]; return n; };
  // how alike two rows' column profiles are: 2 * shared ink / both inks, best over a shift of one column
  function sigSim(a, b) {
    const na = sumOf(a), nb = sumOf(b); if (!na || !nb) return 0; let best = 0;
    for (let dx = -1; dx <= 1; dx++) { let m = 0; for (let x = 0; x < a.length; x++) { const v = b[x + dx]; if (v) m += Math.min(a[x], v); } best = Math.max(best, 2 * m / (na + nb)); }
    return best;
  }
  function shiftOf(prev, next, ps, ns) {
    // a tie (sand can score two shifts the same) goes to the shift that lines up more mesos lines with like ink
    let best = 0, bestScore = -Infinity, bestM = -1;
    for (let sh = 0; sh < prev.length; sh++) {
      let sc = 0, mm = 0;
      for (let j = sh; j < prev.length; j++) {
        if (ps && ns) {
          const a = ps[j], b = ns[j - sh], ia = sumOf(a) >= SIG_MIN, ib = sumOf(b) >= SIG_MIN;
          if (ia && ib) {
            const s = sigSim(a, b), both = prev[j] === 'M' && next[j - sh] === 'M';
            sc += s >= (both ? SIG_SAME_M : SIG_SAME) ? 1 : s < SIG_DIFF ? -1 : 0;
            if (both && s >= SIG_SAME) mm++;
          } else if (ia) sc += SIG_FADE; else if (ib) sc += SIG_APPEAR;
        } else { const a = prev[j], b = next[j - sh]; if (isLine(a) && isLine(b)) sc += a === b ? 1 : -1; }
      }
      if (sc > bestScore + 1e-9 || (Math.abs(sc - bestScore) < 1e-9 && mm > bestM)) { bestScore = sc; best = sh; bestM = mm; }
    }
    return best;
  }
  function births(prev, next, ps, ns) {
    const out = [];
    if (prev == null) { for (let i = 0; i < next.length; i++) if (isLine(next[i])) out.push(i); return out; }
    const best = shiftOf(prev, next, ps, ns), ink = ps && ns;
    for (let i = 0; i < next.length; i++) {
      if (!isLine(next[i])) continue;
      const src = prev[i + best];
      if (!isLine(src) || src !== next[i] || (ink && sigSim(ps[i + best], ns[i]) < SIG_DIFF)) out.push(i);
    }
    return out;
  }
  // what each row is known as after this read: a line or nothing as read, a ? keeps what its row was known as (moved with the
  // stack), so a line that blurs for a read and comes back is not new
  function shiftKnown(prev, next, sh) {
    if (prev == null) return next;
    let out = '';
    for (let i = 0; i < next.length; i++) out += next[i] === '?' ? (prev[i + sh] || '?') : next[i];
    return out;
  }

  // Feeds reads in time order, with the read's ink (readRows' sig) when there is one. Lines on screen at the first read were
  // there before tracking started, so none of them is new. A gap over 5 s means lines may have come and gone unseen, so the
  // stack starts over and every line on it counts as new.
  function createTracker() {
    let known = null, kSig = null, last = null;
    return { feed(rows, tMs, sig) {
      let b, sh = 0;
      if (last == null) b = [];
      else if (tMs - last > 5000) { b = births(null, rows); known = null; }
      else { const ps = sig && kSig, ns = ps && sig; sh = shiftOf(known, rows, ps, ns); b = births(known, rows, ps, ns); }
      known = shiftKnown(known, rows, sh); kSig = sig || null; last = tMs; return { births: b };
    } };
  }

  // ---- mesos digits: "You have gained mesos (+38)" ----
  // The digits are cut out of the row by blank columns, after the word "mesos": ( + digits ). Each is matched to learned glyphs
  // (Dice overlap, a pixel of slack each way). Anything doubtful (a hole where a digit should be, an unknown shape) is unsure.
  const MESOS_GATE = 0.01, DIGIT_OK = 0.72, DIGIT_MARGIN = 0.06, MAX_ADVANCE = 9, FRAME_OK = 0.6;
  const inkOf = rows => rows.map(r => typeof r === 'string' ? Uint8Array.from(r, c => c === '#' ? 1 : 0) : r);
  function groupsOf(ink, x0) {
    const out = []; let s = -1;
    for (let x = x0; x <= GW; x++) {
      const on = x < GW && ink.some(r => r[x]);
      if (on && s < 0) s = x; else if (!on && s >= 0) { out.push({ x: s, w: x - s, rows: ink.map(r => Array.from(r.slice(s, x), v => v ? '#' : '.').join('')) }); s = -1; }
    }
    return out;
  }
  function dice(a, b) {   // a, b: {w, rows}; best over a shift of one pixel each way
    const ma = a.mask || (a.mask = maskOf(a)), mb = b.mask || (b.mask = maskOf(b)); let na = 0, nb = 0, best = 0;
    for (const r of ma) for (const v of r) na += v; for (const r of mb) for (const v of r) nb += v;
    if (!na || !nb) return 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      let both = 0;
      for (let y = 0; y < ma.length; y++) { const rb = mb[y + dy]; if (!rb) continue; for (let x = 0; x < a.w; x++) if (ma[y][x] && rb[x + dx]) both++; }
      best = Math.max(best, 2 * both / (na + nb));
    }
    return best;
  }
  function digitGroups(ink, glyphs) {   // the glyph groups between "+" and ")" after the word mesos, or null
    const mw = T.words.mesos; if (!mw) return null;
    const at = slide(ink, mw, 0, GW); if (at.score < 0.7) return null;
    const gs = groupsOf(ink, at.x + mw.w + 1);
    if (gs.length < 4) return null;
    for (let i = 1; i < gs.length; i++) if (gs[i].x - gs[i - 1].x > MAX_ADVANCE) return null;
    // the frame must really be ( + ... ): a hidden last digit or ")" would otherwise read as a shorter number
    if (glyphs) for (const [g, k] of [[gs[0], '('], [gs[1], '+'], [gs[gs.length - 1], ')']]) {
      if (!glyphs[k]) return null;
      const sc = Math.max(...glyphs[k].map(t => dice(t, g)));
      // a bare "1" looks like ")": the frame piece has to beat every digit as well
      const dg = Math.max(0, ...Object.keys(glyphs).filter(d => /\d/.test(d)).map(d => Math.max(...glyphs[d].map(t => dice(t, g)))));
      if (sc < FRAME_OK || sc - dg < 0.04) return null;
    }
    return gs.slice(2, -1);
  }
  function learnDigits(lines) {
    const glyphs = {};
    for (const l of lines) {
      const ink = inkOf(l.ink), all = digitGroups(ink), want = String(l.amount);
      if (!all || all.length !== want.length) continue;
      const mw = T.words.mesos, at = slide(ink, mw, 0, GW), gs = groupsOf(ink, at.x + mw.w + 1);
      const keep = (k, g) => { const list = glyphs[k] || (glyphs[k] = []); if (!list.some(o => dice(o, g) > 0.95) && list.length < 8) list.push({ w: g.w, rows: g.rows }); };
      keep('(', gs[0]); keep('+', gs[1]); keep(')', gs[gs.length - 1]);
      all.forEach((g, i) => keep(want[i], g));
    }
    return glyphs;
  }
  function readMesosInk(rows, glyphs) {
    glyphs = glyphs || T.glyphs;
    const gs = digitGroups(inkOf(rows), glyphs);
    if (!gs || !gs.length || gs.length > 6) return { amount: null, why: 'unsure' };
    let n = 0;
    for (const g of gs) {
      const sc = Object.keys(glyphs).filter(d => /\d/.test(d)).map(d => [d, Math.max(...glyphs[d].map(t => dice(t, g)))]).sort((a, b) => b[1] - a[1]);
      if (!sc.length || sc[0][1] < DIGIT_OK || (sc[1] && sc[0][1] - sc[1][1] < DIGIT_MARGIN)) return { amount: null, why: 'unsure' };
      n = n * 10 + +sc[0][0];
    }
    return { amount: n };
  }
  function mesosInk(img, row) { return rowInk(toGame(img).edge, row); }   // a mesos line's row, from the one sided edge ink
  function readMesos(img, row) { return readMesosInk(mesosInk(img, row)); }

  // ---- EXP and bonus lines: "You received EXP (+47)" and "Bonus EXP for PARTY (+14)" ----
  // Both are right aligned like every pickup line, so the number is read from the right end: ")" last, the digits, "+" and "("
  // before them, each matched to the mesos glyphs (white and yellow digits are one font). The word just left of "(" says the
  // kind: "EXP" (caps, about 21 game px) or "PARTY" (caps, about 33), so a line whose left end is covered by a window still
  // reads. The colour is the ink of that right end: white (Rimmah landed the killing hit) or yellow (a party member did); the
  // bonus line is always yellow. Anything doubtful is left out (null), never guessed.
  const EXP_W = [17, 26], PARTY_W = [29, 37], CAPS_OK = 0.6, COLOUR_LEAD = 2;
  const digitScores = (glyphs, g) => Object.keys(glyphs).filter(d => /\d/.test(d)).map(d => [d, Math.max(...glyphs[d].map(t => dice(t, g)))]).sort((a, b) => b[1] - a[1]);
  function framePiece(glyphs, g, k) {   // g is the frame piece k: it fits k well and clearly better than any digit
    if (!glyphs[k]) return false;
    const sc = Math.max(...glyphs[k].map(t => dice(t, g))), dg = digitScores(glyphs, g);
    return sc >= FRAME_OK && sc - (dg.length ? dg[0][1] : 0) >= 0.04;
  }
  // Thick yellow strokes often join a glyph to its neighbour ("14)" as one group). A group wider than any one glyph is split
  // at the column where both halves fit some glyph best, as long as both fit well (DIGIT_OK); otherwise it stays whole.
  const GLYPH_W = 7, DIGIT_H = 8, DIGIT_W = 4;
  const bestFit = (glyphs, g) => Math.max(0, ...Object.keys(glyphs).filter(k => k !== 'x').map(k => Math.max(...glyphs[k].map(t => dice(t, g)))));
  function cutGroup(g, a, b) {   // columns a..b-1 of group g, trimmed to its ink
    const on = x => g.rows.some(r => r[x] === '#'); while (a < b && !on(a)) a++; while (b > a && !on(b - 1)) b--;
    return a < b ? { x: g.x + a, w: b - a, rows: g.rows.map(r => r.slice(a, b)) } : null;
  }
  function splitGroup(glyphs, g, depth) {
    if (g.w <= GLYPH_W || depth > 3) return [g];
    let best = null;
    for (let c = 2; c <= g.w - 2; c++) {
      const L = cutGroup(g, 0, c), R = cutGroup(g, c, g.w); if (!L || !R || L.w > GLYPH_W + 2 || R.w > 3 * GLYPH_W) continue;
      const sc = Math.min(bestFit(glyphs, L), R.w <= GLYPH_W ? bestFit(glyphs, R) : 1);
      if (!best || sc > best.sc) best = { sc, L, R };
    }
    if (!best || best.sc < DIGIT_OK) return [g];
    const rest = splitGroup(glyphs, best.R, depth + 1);
    return rest.length === 1 && best.R.w > GLYPH_W ? [g] : [best.L, ...rest];
  }
  // ink: BH rows of the line's number ink (white and yellow edge ink together). { amount, word: 'EXP' | 'PARTY' | null,
  // x0: where that word starts } or null
  function readExpInk(rows, glyphs, faintRows) {
    glyphs = glyphs || T.expAll || T.glyphs; const ink = inkOf(rows), gs = [], faint = faintRows && inkOf(faintRows);
    for (const g of groupsOf(ink, 0)) gs.push(...(g.x >= GW - 60 ? splitGroup(glyphs, g, 0) : [g]));
    if (gs.length < 5 || !framePiece(glyphs, gs[gs.length - 1], ')')) return null;
    let i = gs.length - 2; const ds = [];
    for (; i >= 1 && ds.length <= 6; i--) {
      if (gs[i + 1].x - gs[i].x > MAX_ADVANCE) return null;
      if (framePiece(glyphs, gs[i], '+')) break;
      ds.unshift(gs[i]);
    }
    if (i < 1 || !ds.length || ds.length > 6 || gs[i].x - gs[i - 1].x > MAX_ADVANCE || !framePiece(glyphs, gs[i - 1], '(')) return null;
    let n = 0;
    for (const g of ds) {
      // a digit stands the full height (9 rows): the top half of a 2 is the top half of a 3, so a line caught half in this
      // row (mid scroll) or half covered must not read
      const tall = g.rows.reduce((a, r, y) => r.includes('#') ? [Math.min(a[0], y), Math.max(a[1], y)] : a, [BH, -1]);
      if (tall[1] - tall[0] + 1 < DIGIT_H) return null;
      const sc = digitScores(glyphs, g);
      if (!sc.length || sc[0][1] < DIGIT_OK || (sc[1] && sc[0][1] - sc[1][1] < DIGIT_MARGIN)) return null;
      // and every digit but 1 is about 5 wide: the right half of a broken 8 is a 3 narrowed to 3 columns
      if (sc[0][0] !== '1' && g.w < DIGIT_W) return null;
      // a second look in the faint ink: a thin 8 whose left strokes are lost reads as a 3 (a 3 is an 8 less two strokes,
      // a 9 an 8 less one), so the faint ink of the same columns must not fit another digit clearly better
      if (faint) {
        const fg = cutGroup({ x: g.x - 1, w: g.w + 2, rows: faint.map(r => Array.from(r.slice(Math.max(0, g.x - 1), g.x + g.w + 1), v => v ? '#' : '.').join('')) }, 0, g.w + 2);
        if (fg) { const fsc = digitScores(glyphs, fg), mine = (fsc.find(d => d[0] === sc[0][0]) || [0, 0])[1]; if (fsc[0][0] !== sc[0][0] && fsc[0][1] - mine >= DIGIT_MARGIN) return null; }
      }
      n = n * 10 + +sc[0][0];
    }
    const left = gs[i - 1].x;
    // the word left of "(": groups closer than a space, after a space's gap
    let j = i - 2;
    if (j < 0 || left - (gs[j].x + gs[j].w) < SPACE_GAPS[0]) return { amount: n, word: null };
    let x0 = gs[j].x; const x1 = gs[j].x + gs[j].w;
    for (j--; j >= 0 && x0 - (gs[j].x + gs[j].w) < SPACE_GAPS[0]; j--) x0 = gs[j].x;
    // capitals: ink in the top rows across most of the word ("mesos" is all x height)
    let top = 0, cols = 0;
    for (let x = x0; x < x1; x++) { if (!ink.some(r => r[x])) continue; cols++; if (ink[0][x] || ink[1][x] || ink[2][x]) top++; }
    const w = x1 - x0, caps = cols && top / cols >= CAPS_OK;
    const word = !caps ? null : w >= EXP_W[0] && w <= EXP_W[1] ? 'EXP' : w >= PARTY_W[0] && w <= PARTY_W[1] ? 'PARTY' : null;
    return { amount: n, word, x0 };
  }
  // the EXP and bonus lines of a strip: 6 rows, top to bottom, each null or { kind: 'E' (You received EXP) or 'B' (Bonus EXP
  // for PARTY), colour: 'white' or 'yellow', amount }
  const bothInk = (e, y) => e.map((row, j) => row.map((v, x) => v || y[j][x] ? 1 : 0));
  function expInk(img, row) { const g = toGame(img); return bothInk(rowInk(g.edge, row), rowInk(g.yedge, row)); }
  function expFaint(img, row) { return rowInk(toGame(img).faint, row); }
  // glyphs for EXP and bonus lines: the mesos glyphs and the ones learned from EXP lines (yellow strokes come out a little
  // thicker than white ones), up to 8 of each
  function mergeGlyphs(a, b) {
    const out = {}; for (const src of [a || {}, b || {}]) for (const k in src) { const l = out[k] || (out[k] = []); for (const g of src[k]) if (l.length < 16) l.push(g); }
    return out;
  }
  // learn glyphs from labelled EXP and bonus lines ({ ink: expInk rows, amount }): only a line whose right end cuts by blank
  // columns into exactly ( + digits ), with a space before "(", teaches its shapes
  const LEARN_OK = 0.75;
  function learnExpDigits(lines, base) {
    const glyphs = {}; base = base === undefined ? T.glyphs : base;
    const keep = (k, g) => { const list = glyphs[k] || (glyphs[k] = []); if (!list.some(o => dice(o, g) > 0.95) && list.length < 8) list.push({ w: g.w, rows: g.rows }); };
    for (const l of lines) {
      const ink = inkOf(l.ink), gs = groupsOf(ink, 0), want = String(l.amount), n = want.length + 3;
      if (gs.length < n + 1) continue;
      const tail = gs.slice(-n), before = gs[gs.length - n - 1];
      if (tail.some(g => g.w > GLYPH_W) || tail[0].x - (before.x + before.w) < SPACE_GAPS[0]) continue;
      if (tail.some((g, i) => i && g.x - tail[i - 1].x > MAX_ADVANCE)) continue;
      // every piece must already look like what the label says (by the mesos glyphs), so a thin or broken stroke never
      // teaches a shape that half of another digit could fit
      const keys = ['(', '+', ...want, ')'];
      if (base && tail.some((g, i) => !base[keys[i]] || Math.max(...base[keys[i]].map(t => dice(t, g))) < LEARN_OK)) continue;
      tail.forEach((g, i) => keep(keys[i], g));
    }
    return glyphs;
  }
  function readExp(img, glyphs) {
    const g = toGame(img), out = [];
    glyphs = glyphs || T.expAll;
    for (let r = 0; r < ROWS; r++) {
      const e = rowInk(g.edge, r), y = rowInk(g.yedge, r), ink = bothInk(e, y);
      const got = readExpInk(ink, glyphs, rowInk(g.faint, r));
      if (!got || !got.word) { out.push(null); continue; }
      let wn = 0, yn = 0;
      for (let j = 0; j < BH; j++) for (let x = got.x0; x < GW; x++) { if (e[j][x]) wn++; if (y[j][x]) yn++; }
      const colour = yn >= COLOUR_LEAD * wn ? 'yellow' : wn >= COLOUR_LEAD * yn ? 'white' : null;
      // the bonus line is only ever yellow: a white "PARTY" is not a line we know
      if (!colour || (got.word === 'PARTY' && colour !== 'yellow')) { out.push(null); continue; }
      out.push({ kind: got.word === 'EXP' ? 'E' : 'B', colour, amount: got.amount });
    }
    return out;
  }

  // ---- item lines: "<name> x<qty> earned. (<tab>)" ----
  // Item lines are right aligned, so "earned." starts at a set spot for each tab ending and the ending sits 45 to its right.
  // A row is an item line when "earned." plus the ending at one tab's spot clearly beat the other two spots (a faded or
  // covered ending still counts when "earned." is plain there, and a stray "earned." look alike elsewhere never does).
  // Over Excavation's sand and mist a real item line's two scores add to 0.76 to 0.9 with "earned." near 0.4, while the
  // closest other line (a mesos line) leads the next tab by at most 0.18, so the lead is what keeps them apart.
  const TAB_AT = { Etc: 192, Use: 186, Equip: 177 }, TAB_SUM = 0.8, TAB_E = 0.35, TAB_MARGIN = 0.2;
  function tabOf(ink) {
    const ew = T.words['earned.']; if (!ew) return null;
    const sc = [];
    for (const k in TAB_AT) {
      const tw = T.words['(' + k + ')']; if (!tw) continue;
      const e = slide(ink, ew, TAB_AT[k] - 2, TAB_AT[k] + 2), s = slide(ink, tw, e.x + 43, e.x + 47);
      sc.push({ tab: k, x: e.x, e: e.score, sum: e.score + s.score });
    }
    sc.sort((a, b) => b.sum - a.sum); const b = sc[0];
    if (!b || b.sum < TAB_SUM || b.e < TAB_E || (sc[1] && b.sum - sc[1].sum < TAB_MARGIN)) return null;
    return b;
  }
  function itemGroups(ink) {   // the glyph groups left of "earned." (name and "x1"), where "earned." starts, and the tab
    const t = tabOf(ink); if (!t) return null;
    return { earnedX: t.x, tab: t.tab, groups: groupsOf(ink, 0).filter(g => g.x + g.w <= t.x) };
  }
  // quantity: the groups just before "earned." are x then the digits; a missing x or an unsure digit gives null
  function readItemInk(rows) {
    const ink = inkOf(rows), ig = itemGroups(ink), out = { tab: null, qty: null, nameImg: null };
    if (!ig) return out;
    out.tab = ig.tab;
    const gs = ig.groups, glyphs = T.glyphs, xs = glyphs && glyphs.x;
    if (!xs || !gs.length) return out;
    const digitsOf = g => Object.keys(glyphs).filter(d => /\d/.test(d)).map(d => [d, Math.max(...glyphs[d].map(t => dice(t, g)))]).sort((a, b) => b[1] - a[1]);
    // walk back over the digit groups (advance of at most 9 between starts) while they read as digits
    let i = gs.length - 1, n = '';
    for (; i >= 0 && n.length < 5; i--) {
      const dg = digitsOf(gs[i]);
      if (!dg.length || dg[0][1] < DIGIT_OK || (dg[1] && dg[0][1] - dg[1][1] < DIGIT_MARGIN)) break;
      if (i < gs.length - 1 && gs[i + 1].x - gs[i].x > MAX_ADVANCE) break;
      n = dg[0][0] + n;
    }
    if (!n || n.length > 4) return out;
    // the x is the ink just left of the first digit (a faded x breaks into pieces, so it is cut as one piece)
    const d0 = gs[i + 1].x, x = xRegion(ink, d0);
    if (!x || Math.max(...xs.map(t => dice(t, x))) < DIGIT_OK) return out;
    out.qty = +n; out.nameImg = { w: x.x, rows: ink.map(r => Array.from(r.slice(0, x.x), v => v ? '#' : '.').join('')) };
    return out;
  }
  function xRegion(ink, d0) {   // columns d0-8 .. d0-1 as one glyph, trimmed
    const cols = []; for (let c = Math.max(0, d0 - 8); c < d0; c++) if (ink.some(r => r[c])) cols.push(c);
    if (!cols.length) return null;
    const x0 = cols[0], x1 = cols[cols.length - 1];
    return { x: x0, w: x1 - x0 + 1, rows: ink.map(r => Array.from(r.slice(x0, x1 + 1), v => v ? '#' : '.').join('')) };
  }
  // The number, drawn in the game's font like the names (the learned x and digit shapes above miss most lines on a bright map:
  // 28 of 35 in the 2026-12-16 recording, so 90 Orange Potions counted as 1). " x<number> " ends where "earned." starts, so
  // each digit has its own 7 wide cell: for 1 to 4 digits, the x must be in its cell and every digit must cover its cell's
  // ink (Dice) and win the pixels it doesn't share with any digit that comes close. The count of digits that fits best gives
  // the number; null when none does (the session counts 1).
  const QTY_OK = 0.8, QTY_A = 7, X_MIN = 4, X_ON = 0.9, QTY_WHITE = [170, 145, 125];   // a line caught dim (just born, or fading) shows at the lower white
  function qtyOf(img, row, tab) {
    const F = T.font; if (!F || !F.x || !F[' '] || !(tab in TAB_AT)) return null;
    for (const white of QTY_WHITE) { const q = qtyAt(img, row, tab, white); if (q != null) return q; }
    return null;
  }
  function qtyAt(img, row, tab, white) {
    const F = T.font, ex = TAB_AT[tab], b = lineUp(inkOf(nameInk(img, row, white)), ex), end = ex - F.e.x - F[' '].a;
    const fit = (ch, at) => { const px = drawn(ch).px; let i = 0, n = 0; for (const [x, y] of px) i += b[y][at + x] || 0; for (let y = 0; y < NH; y++) for (let x = 0; x < F[ch].a; x++) n += b[y][at + x] || 0; return 2 * i / (px.length + n); };
    // the x loses its middle on a bright map, so it is asked less: what ink its cell holds lies on the drawn x, some of it
    // is there, and the space before it is blank
    const xOk = at => { const px = drawn('x').px; let i = 0, n = 0, gap = 0; for (const [x, y] of px) i += b[y][at + x] || 0; for (let y = 0; y < NH; y++) { for (let x = 0; x < F.x.a; x++) n += b[y][at + x] || 0; gap += (b[y][at - 1] || 0) + (b[y][at - 2] || 0); } return !gap && i >= X_MIN && i >= X_ON * n; };
    // two digits that both fit (6, 8 and 0): the pixels where their drawings differ must side with the better one
    const sides = (d, r, at) => { const key = ch => new Set(drawn(ch).px.map(([x, y]) => x * NH + y)), A = key(d), B = key(r), ink = k => b[k % NH][at + Math.floor(k / NH)] || 0; let yes = 0, no = 0;
      for (const k of A) if (!B.has(k)) { if (ink(k)) yes++; else no++; } for (const k of B) if (!A.has(k)) { if (ink(k)) no++; else yes++; }
      return yes - no >= 2 && yes >= AGREE * (yes + no); };
    let best = null;
    for (let n = 1; n <= 4; n++) for (const sh of [0, -1, 1]) {
      const at = end + sh - QTY_A * n; if (!xOk(at - F.x.a)) continue; let low = 1, s = '';
      for (let k = 0; k < n && low >= QTY_OK; k++) {
        const c = at + QTY_A * k, sc = [...'0123456789'].map(d => [d, fit(d, c)]).sort((p, q) => q[1] - p[1]);
        low = (!k && sc[0][0] === '0') || sc.slice(1).some(r => r[1] > sc[0][1] - RIVAL && !sides(sc[0][0], r[0], c)) ? 0 : Math.min(low, sc[0][1]); s += sc[0][0];
      }
      if (low >= QTY_OK && (!best || low > best.low)) best = { low, qty: +s };
    }
    return best ? best.qty : null;
  }
  // the drawn number first; the learned shapes only where the font says nothing
  function readItem(img, row) { const r = readItemInk(rowInk(toGame(img).white, row)), q = r.tab ? qtyOf(img, row, r.tab) : null; if (q != null) r.qty = q; return r; }

  // the one name that starts with the cut off text, ignoring case
  function matchName(start, candidates) {
    const s = String(start || '').trim().toLowerCase();
    if (!s) return { name: null, why: 'none' };
    const hits = [...new Set((candidates || []).filter(c => c.toLowerCase().startsWith(s)))];
    return hits.length === 1 ? { name: hits[0] } : { name: null, why: hits.length ? 'ambiguous' : 'none' };
  }

  // ---- item names ----
  // A name is read from its own ink: each game pixel's centre sampled from the frame (bilinear), white (min rgb over 170,
  // grey) with a dark outline pixel (max rgb under 150) among its 8 neighbours. The coverage ink above blurs a stretched
  // name's letters together; the centre sample keeps the 1 to 2 px gaps inside a word. NH rows, from one above the row's top.
  const NH = 14, NAME_WHITE = 170, NAME_OK = 0.75, NAME_GAP = 6;   // a gap wider than a space ends the name (scenery further left is not text)
  const RIVAL = 0.25, AGREE = 0.75, AGREE_PX = 6, SPACE_GAPS = [4, 5];
  const NAME_W = [95, 96];   // the widest a name is drawn, in pixels: "Overall Armor D..." is 95 and shows, "Emerald Earrings" is 97 and is cut
  function nameInk(img, row, white = NAME_WHITE) {
    const W = img.w, H = img.h, d = img.data, k = W / GW, top = rowTop(row) - 2, n = NH + 2, mn = [], mx = [];
    const px = (x, y, c) => d[((y < 0 ? 0 : y >= H ? H - 1 : y) * W + (x < 0 ? 0 : x >= W ? W - 1 : x)) * 4 + c];
    for (let j = 0; j < n; j++) {
      const a = new Float32Array(GW), m = new Float32Array(GW), fy = (top + j + 0.5) * k - 0.5, y0 = Math.floor(fy), ay = fy - y0;
      for (let x = 0; x < GW; x++) {
        const fx = (x + 0.5) * k - 0.5, x0 = Math.floor(fx), ax = fx - x0; let lo = 255, hi = 0;
        for (let c = 0; c < 3; c++) {
          const v = (px(x0, y0, c) * (1 - ax) + px(x0 + 1, y0, c) * ax) * (1 - ay) + (px(x0, y0 + 1, c) * (1 - ax) + px(x0 + 1, y0 + 1, c) * ax) * ay;
          if (v < lo) lo = v; if (v > hi) hi = v;
        }
        a[x] = lo; m[x] = hi;
      }
      mn.push(a); mx.push(m);
    }
    const dark = (x, y) => y >= 0 && y < n && x >= 0 && x < GW && mx[y][x] < DARK, out = [];
    for (let y = 1; y <= NH; y++) {
      let s = '';
      for (let x = 0; x < GW; x++) {
        const w = mn[y][x] > white && mx[y][x] - mn[y][x] < 60;
        s += w && (dark(x - 1, y) || dark(x + 1, y) || dark(x, y - 1) || dark(x, y + 1) || dark(x - 1, y - 1) || dark(x + 1, y + 1) || dark(x - 1, y + 1) || dark(x + 1, y - 1)) ? '#' : '.';
      }
      out.push(s);
    }
    return out;
  }
  function diceAt(A, B, ax, ay, bx, by, w, h) {
    let i = 0, a = 0, b = 0;
    for (let y = 0; y < h; y++) { const ra = A[ay + y], rb = B[by + y]; for (let x = 0; x < w; x++) { const p = ra && ra[ax + x] || 0, q = rb && rb[bx + x] || 0; a += p; b += q; i += p & q; } }
    return a + b ? 2 * i / (a + b) : 0;
  }
  // the stretch can round a line a pixel or two up or down: line it up with "earned." at its tab spot
  function lineUp(raw, ex) {
    const ref = Array.from({ length: NH }, () => new Uint8Array(36)); for (const [x, y] of drawn('earned.').px) if (x - T.font.e.x < 36) ref[y][x - T.font.e.x] = 1;
    let best = -1, dy0 = 0;
    for (let dy = -2; dy <= 2; dy++) { const s = diceAt(ref, raw, 0, 1, ex, 1 + dy, 36, 12); if (s > best) { best = s; dy0 = dy; } }
    const o = []; for (let y = 0; y < NH; y++) o.push(raw[y + dy0] || new Uint8Array(GW));
    return o;
  }
  // a text in the game's font (T.font, Arial 12 px as Windows draws it without smoothing): its pixels from the pen, and its
  // width; null when a letter isn't in the font
  function drawn(text) {
    const px = []; let w = 0;
    for (const ch of text) {
      const g = T.font[ch]; if (!g) return null;
      if (!g.px) { g.px = []; g.rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === '#') g.px.push([x + g.x, y]); }); }
      for (const [x, y] of g.px) px.push([x + w, y]);
      w += g.a;
    }
    return { px, w };
  }
  // the name as the game shows it: whole, or its first letters and "..." when it is too wide (both, near the limit)
  let FORMS = new Map();
  function formsOf(name) {
    let out = FORMS.get(name); if (out) return out;
    const wide = t => (drawn(t) || { w: 1e9 }).w, show = new Set(), w = wide(name);
    if (w <= NAME_W[1]) show.add(name);
    if (w > NAME_W[0] && w < 1e9) for (const most of NAME_W) { let n = name.length - 1; while (n && wide(name.slice(0, n) + '...') > most) n--; show.add(name.slice(0, n).trim() + '...'); }
    FORMS.set(name, out = [...show].map(drawn));
    return out;
  }
  // The item an item line names, out of the names it could be, or null. Each is drawn in the game's font at the spot it must
  // have: it ends a space before the "x", which sits by the number of digits. The best drawing must cover the ink (Dice, from
  // the line's first ink, so a name that is only the end of the line leaves ink unexplained), and against every other name
  // that comes close, the pixels where the two drawings differ must side with it: two names that are drawn alike
  // ("Return Scroll to...") are never told apart, so neither is named.
  function nameOf(img, row, candidates) {
    if (!T.font || !candidates || !candidates.length) return null;
    const t = tabOf(rowInk(toGame(img).white, row)); if (!t) return null;
    const ex = TAB_AT[t.tab], b = lineUp(inkOf(nameInk(img, row)), ex), sum = new Uint16Array(GW + 1), all = [];
    for (let x = 0; x < GW; x++) { let n = 0; for (let y = 0; y < NH; y++) n += b[y][x]; sum[x + 1] = sum[x] + n; }
    for (const n of ['1', '10', '100']) {
      const end = ex - T.font.e.x - drawn(' x' + n + ' ').w;   // the pen after the name
      let left = end - 1, gap = 0; for (let x = end - 1; x >= 0 && gap <= NAME_GAP; x--) { if (sum[x + 1] > sum[x]) { left = x; gap = 0; } else gap++; }
      for (const c of new Set(candidates)) for (const f of formsOf(c)) for (const at of [end - f.w, end - f.w - 1, end - f.w + 1]) {
        let i = 0; for (const [x, y] of f.px) i += b[y][at + x] || 0;
        const d = 2 * i / (f.px.length + sum[end + 1] - sum[Math.max(0, Math.min(at - NAME_GAP, left))]);
        if (d > NAME_OK - RIVAL) all.push({ c, d, at, px: f.px });
      }
    }
    all.sort((p, q) => q.d - p.d); const a = all[0]; if (!a || a.d < NAME_OK) return null;
    const keys = o => new Set(o.px.map(([x, y]) => (x + o.at) * NH + y)), mine = keys(a), ink = k => b[k % NH][Math.floor(k / NH)];
    for (const r of all) {
      if (r.c === a.c || r.d < a.d - RIVAL) continue;
      const his = keys(r); let yes = 0, no = 0;
      for (const k of mine) if (!his.has(k)) { if (ink(k)) yes++; else no++; }
      for (const k of his) if (!mine.has(k)) { if (ink(k)) no++; else yes++; }
      if (yes - no < AGREE_PX || yes < AGREE * (yes + no)) return null;
    }
    return a.c;
  }

  // ---- the chat window: "[05:45] Zelya's Magic Box x1 has been lost. (Use)" ----
  // The chat window draws its lines in a bigger font than the pickup strip (10 px capitals, 16 px a row, no outline), left
  // aligned behind a "[hh:mm]" stamp, grey for the game's own lines. Every glyph is its own run of inked columns, so a line
  // is read glyph by glyph against letters learned from labelled lines (tools/make-chat-letters.js, T.chat.letters) and comes
  // out without its spaces ("[05:15]Zelya'sMagicBoxx1earned.(Use)"). A glyph no letter fits reads as ?.
  // shortcut: the letters come from two 1440p recordings (a 2x and a 1.875 client). A copy shrunk to 1.5 (1080p) reads, a real one was never
  // tried, the time stamps must be on, and no line showed a capital C. Teach more lines (chat-truth.json) when a recording at
  // another size or with those comes in.
  const CH = 14, CH_PITCH = 16, CH_OK = 0.8, CH_END = 12;
  // where the chat window can be, in frame pixels, for a client tall game pixels high (768, or 720 on the Ideal UI Size). The
  // window sits above the status bar's left end; the box is wide, the stamps are searched for inside it. k frame pixels to a
  // game pixel down, kx across (a 768 high client is 1366 wide, so 2560 / 1366, not 1.875: a quarter pixel off by the end of
  // a line), ox and oy from the box's corner to the first whole game pixel. A fifth of a pixel off already turns a 1 into a ?.
  function chatArea(w, h, tall) {
    const k = h / tall, kx = w / Math.ceil(w / k - 0.01), gx = Math.ceil(w * 0.15 / kx) * kx, gy = Math.ceil(h * 0.68 / k) * k, x = Math.floor(gx), y = Math.floor(gy);
    return { x, y, w: Math.round(w * 0.5), h: Math.round(h * 0.25), k, kx, ox: gx - x, oy: gy - y };
  }
  // how bright a stroke has to be. At a whole stretch (2x) the grey keeps its 187, and 130 keeps a white name tag behind the
  // window out (at 110 it leaks in). At 1.875 strokes smear, down to 133 when the picture isn't sharpened on its way to the
  // screen, and that can change within a day (report 2026-12-16 17:57): 90 to 115 read its box line, and the sharpened
  // recordings read the same from 90 to 130
  // A light floor behind the window (the Free Market's stones, report 2026-12-16 11:02) is brighter than 100 and hides every line there, so
  // each line is read at all of these, the first one first, and the read with the fewest ? stays
  const chatBright = k => Number.isInteger(k) ? [130, 150] : [100, 115, 130, 150];
  // game scale ink of an image whose top left is on the game's pixel grid (k frame pixels to a game pixel; chatArea's kx, ox
  // and oy on the image when it isn't quite), one for each of brights, each game pixel's centre sampled: the grey of the game's own lines (other players' white, pink and orange chat and the yellow
  // notices stay out), or with any, every bright colour (the letters tool learns from notices and stamps too)
  function chatInk(img, k, any, brights) {
    const kx = img.kx || k, ox = img.ox || 0, oy = img.oy || 0, W = Math.floor((img.w - ox) / kx), H = Math.floor((img.h - oy) / k), d = img.data, iw = img.w, outs = brights.map(() => []);
    for (let y = 0; y < H; y++) {
      const rs = outs.map(o => { const r = new Uint8Array(W); o.push(r); return r; }), fy = oy + (y + 0.5) * k - 0.5, y0 = Math.floor(fy), y1 = Math.min(img.h - 1, y0 + 1), ay = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = ox + (x + 0.5) * kx - 0.5, x0 = Math.floor(fx), x1 = Math.min(iw - 1, x0 + 1), ax = fx - x0; let lo = 255, hi = 0;
        for (let c = 0; c < 3; c++) {
          const v = (d[(y0 * iw + x0) * 4 + c] * (1 - ax) + d[(y0 * iw + x1) * 4 + c] * ax) * (1 - ay) + (d[(y1 * iw + x0) * 4 + c] * (1 - ax) + d[(y1 * iw + x1) * 4 + c] * ax) * ay;
          if (v < lo) lo = v; if (v > hi) hi = v;
        }
        if (any || hi - lo < 50) for (let i = 0; i < rs.length; i++) if ((any ? hi : lo) > brights[i]) rs[i][x] = hi < 235 ? 1 : 2;
      }
    }
    return outs;
  }
  // the stamps: a "[" is a 12 to 14 tall stroke with a foot at each end and nothing beside its middle, its "]" 41 to the
  // right. The chat's lines share one left edge, so only the stamps at the commonest x count. { x, y } of each "[" top.
  function chatStamps(ink) {
    const H = ink.length, W = H ? ink[0].length : 0, on = (x, y) => y >= 0 && y < H && x >= 0 && x < W && ink[y][x] > 0, hits = [];
    const bar = (x, y) => { if (!on(x, y) || on(x, y - 1)) return 0; let n = 0; while (on(x, y + n)) n++; return n >= 12 && n <= 14 ? n : 0; };
    for (let x = 0; x < W - 44; x++) for (let y = 1; y < H - 12; y++) {
      const n = bar(x, y); if (!n || !on(x + 1, y) || !on(x + 1, y + n - 1) || on(x + 1, y + 6) || on(x - 1, y + 6)) continue;
      let shut = false;
      for (let dx = 40; dx <= 42 && !shut; dx++) for (let dy = -1; dy <= 1 && !shut; dy++) { const m = bar(x + dx, y + dy); shut = m > 0 && on(x + dx - 1, y + dy) && !on(x + dx - 1, y + dy + 6); }
      if (shut) hits.push({ x, y });
    }
    const at = {}; let best = -1; for (const h of hits) { at[h.x] = (at[h.x] || 0) + 1; if (best < 0 || at[h.x] > at[best]) best = h.x; }
    return hits.filter(h => Math.abs(h.x - best) <= 1).sort((a, b) => a.y - b.y);
  }
  // a line in someone's white: nearly all of its stamp is white. At 1.875 the game's stretch sharpens, so a grey stroke that
  // lands on a pixel is white there too, but never most of a line's
  function chatWhite(ink, s) {
    let n = 0, w = 0; for (let y = s.y; y < s.y + 13; y++) for (let x = s.x; x < s.x + 42; x++) { const v = ink[y][x]; if (v) n++; if (v === 2) w++; }
    return w > n * 0.4;   // grey stamps run to 0.14, white ones from 0.73
  }
  // the glyphs of the line whose "[" tops at (x, y): each run of inked columns in the 14 rows from one above the top, until
  // a gap of CH_END (the line's end; scenery further right is not text)
  function chatGroups(ink, x, y) {
    const W = ink[0].length, rows = [], out = []; for (let j = 0; j < CH; j++) rows.push(ink[y - 1 + j] || new Uint8Array(W));
    let s = -1, gap = 0;
    for (let c = x; c <= W; c++) {
      if (c < W && rows.some(r => r[c])) { if (s < 0) s = c; gap = 0; continue; }
      if (s >= 0) { out.push({ x: s, w: c - s, rows: rows.map(r => Array.from(r.subarray(s, c), v => v ? '#' : '.').join('')) }); s = -1; }
      if (++gap >= CH_END) break;
    }
    return out;
  }
  function chatChar(g) {
    const L = (T.chat && T.chat.letters) || {}; let best = 0, ch = '?';
    for (const c in L) for (const t of L[c]) { if (Math.abs(t.w - g.w) > 1) continue; const s = dice(t, g); if (s > best) { best = s; ch = c; } }
    return best >= CH_OK ? ch : '?';
  }
  const CHAT_LINE = /^\[([\d?]{2}:[\d?]{2})\](.+)x(\d+)(earned|hasbeenlost)\.\((\w+)\)$/;
  // every stamped line, top to bottom: { y, text, groups } and for an item line { stamp, name, qty, kind: earned or lost, tab }
  // (name without spaces, as read). any: see chatInk.
  function chatLines(img, k, any) {
    const rows = [], unread = t => t.split('?').length;
    for (const ink of chatInk(img, k, any, any ? [130] : chatBright(k))) for (const s of chatStamps(ink)) {
      const i = rows.findIndex(r => Math.abs(r.y - s.y) < CH_PITCH / 2), was = rows[i];
      if (was && (was.white || unread(was.text) === 1)) continue;
      if (!any && chatWhite(ink, s)) { if (!was) rows.push({ y: s.y, white: true }); continue; }
      const groups = chatGroups(ink, s.x, s.y), text = groups.map(chatChar).join(''), m = CHAT_LINE.exec(text);
      if (was && unread(text) >= unread(was.text)) continue;
      rows[was ? i : rows.length] = Object.assign({ y: s.y, text, groups }, m && { stamp: m[1], name: m[2], qty: +m[3], kind: m[4] === 'earned' ? 'earned' : 'lost', tab: m[5] });
    }
    return rows.filter(r => !r.white).sort((a, b) => a.y - b.y);
  }
  // a name as the chat reads it: no spaces, and I as l (the two are one shape in this font)
  const chatKey = s => String(s || '').replace(/\s+/g, '').replace(/\u2019/g, "'").replace(/I/g, 'l');
  // the one box a read name can be. A ? stands for one or two letters no template knew (no recording has a capital C yet,
  // so Companion's reads as ?ompanion's); at least two thirds of the name must have read, and one box only may fit.
  function chatBox(name, boxes) {
    const key = chatKey(name), re = new RegExp('^' + key.split('?').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.{1,2}') + '$');
    const hits = (boxes || []).filter(b => re.test(chatKey(b.name)) && key.replace(/\?/g, '').length * 3 >= chatKey(b.name).length * 2);
    return hits.length === 1 ? hits[0] : null;
  }
  // the item a read name is, its own spelling, or null when none or two fit. A ? stands for one or two letters, as above; when nothing
  // fits so, a letter may also be a lookalike of one the chat letters lack (DEXBcroll: no S taught), the item
  // with the fewest of those. Two thirds must have read either way
  function chatName(name, names) {
    const key = chatKey(name), esc = c => c.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&'), taught = Object.keys((T.chat && T.chat.letters) || {}).join(''), all = new Map();
    for (const n of names) if (!all.has(chatKey(n))) all.set(chatKey(n), n);
    if (all.has(key)) return all.get(key);
    if (key.replace(/\?/g, '').length * 3 < key.length * 2) return null;
    const fits = (one, enough, most = 2) => { const re = new RegExp('^' + [...key].map(c => c === '?' ? '.{1,' + most + '}' : one(c)).join('') + '$'); 
      const found = [...all.keys()].map(k => [k, re.exec(k)]).filter(([k, m]) => m && enough(k)).map(([k, m]) => [k, m.slice(1).filter(Boolean).length]), least = Math.min(...found.map(x => x[1]));
      return found.filter(x => x[1] === least).map(x => x[0]); };
    let hits = fits(esc, k => key.replace(/\?/g, '').length * 3 >= k.length * 2);
    // last, a ? over three letters that run together (GlovesMagic?ackBcroll, 2026-12-15: Att)
    for (const most of [2, 3]) if (!hits.length && taught) hits = fits(c => '(?:' + esc(c) + '|([^' + esc(taught) + ']))', k => [...k].filter(c => taught.includes(c)).length * 3 >= k.length * 2, most);
    return hits.length === 1 ? all.get(hits[0]) : null;
  }
  // The box lines among chatLines' lines; boxes: [{ id, name }] (grind.json pq). { box: id, kind: earned or lost, stamp, y }.
  // A lost line counts only for a box ("Glowing Dust x54 has been lost. (Etc)" is noise). A lost box carries reward: the
  // earned lines directly above it with its time stamp, top to bottom ([] when none: not read, never guessed). Another
  // box line, another stamp or a row that isn't a grey item line (a notice, someone's chat) ends the reward.
  function chatBoxes(lines, boxes) {
    const out = [], boxOf = l => l.kind && l.tab === 'Use' && l.qty === 1 ? chatBox(l.name, boxes) : null;
    lines.forEach((l, i) => {
      const b = boxOf(l); if (!b) return;
      const e = { box: b.id, kind: l.kind, stamp: l.stamp, y: l.y };
      if (l.kind === 'lost') {
        e.reward = [];
        for (let j = i - 1; j >= 0; j--) {
          const r = lines[j]; if (r.kind !== 'earned' || r.stamp !== l.stamp || Math.abs(lines[j + 1].y - r.y - CH_PITCH) > 1 || boxOf(r)) break;
          e.reward.unshift({ name: r.name, qty: r.qty, tab: r.tab });
        }
      }
      out.push(e);
    });
    return out;
  }
  function readChat(img, k, boxes) { const lines = chatLines(img, k); return { lines, boxes: chatBoxes(lines, boxes) }; }
  // the chat of a w x h frame, grab(area) giving an area's pixels. How tall the client is comes from the chat itself: the
  // measured stretch can't tell (1.966 on a 1.875 client, Recording 2026-12-15 022234). tall, the one that read last time, goes
  // first and the other only when it reads nothing; the one with more lines wins. Its tall is in the read, null with no line.
  // A shop's sign can pass for a line that is all ?: a line counts once two thirds of it, past its stamp, read (2026-12-19, a run with no loot)
  const chatReads = l => l.text.length > 7 && l.text.replace(/\?/g, '').length * 3 >= l.text.length * 2;
  function readChatFrame(grab, w, h, boxes, tall) {
    let top = { lines: [], boxes: [], tall: null }, most = 0;
    for (const t of tall === 720 ? [720, 768] : [768, 720]) {
      const a = chatArea(w, h, t), r = readChat(Object.assign({}, grab(a), { kx: a.kx, ox: a.ox, oy: a.oy }), a.k, boxes);
      const n = r.lines.filter(chatReads).length;
      if (n > most) { most = n; top = Object.assign(r, { tall: t }); }
      if (tall && most) break;
    }
    return top;
  }

  function setTemplates(t) { FORMS = new Map();
    T = { words: {}, glyphs: {}, ...t }; for (const k in T.words) delete T.words[k].mask;
    for (const set of [T.glyphs, T.expGlyphs || {}, (T.chat && T.chat.letters) || {}]) for (const k in set) for (const g of set[k]) delete g.mask;
    T.expAll = mergeGlyphs(T.glyphs, T.expGlyphs);
  }

  // ---- for tools/make-pickup-templates.js: cut a labelled row into words ----
  function wordsOf(img, row, text) {
    const g = toGame(img), cov = img.kind === 'yellow' ? g.yellow : g.white, ink = rowInk(cov, row);
    const cols = []; for (let x = 0; x < GW; x++) cols.push(ink.some(r => r[x]) ? 1 : 0);
    const want = text.split(/\s+/);
    // the smallest gap between words that cuts the row into as many words as the label has
    const cut = minGap => { const spans = []; let s = -1, gap = 0;
      for (let x = 0; x <= GW; x++) { if (x < GW && cols[x]) { if (s < 0) s = x; gap = 0; } else if (s >= 0 && (++gap >= minGap || x === GW)) { spans.push([s, x - gap]); s = -1; gap = 0; } }
      return spans; };
    let spans = [];
    for (let g = 2; g <= 9; g++) { spans = cut(g); if (spans.length <= want.length) break; }
    if (spans.length !== want.length) return { error: 'found ' + spans.length + ' words, label has ' + want.length, spans };
    return { words: want.map((t, i) => ({ text: t, x: spans[i][0], w: spans[i][1] - spans[i][0] + 1, rows: ink.map(r => Array.from(r.slice(spans[i][0], spans[i][1] + 1), v => v ? '#' : '.').join('')) })) };
  }

  root.PickupLines = { chatName, mesosOn: () => T.mesosGate !== false, stripArea, toGame, rowsOf, readRows, setTemplates, wordsOf, births, createTracker, learnDigits, readMesosInk, mesosInk, readMesos, readExp, readExpInk, expInk, expFaint, learnExpDigits, mergeGlyphs, readItem, matchName, nameInk, nameOf, chatArea, chatLines, chatBoxes, chatKey, readChat, readChatFrame, MESOS_GATE, ROWS, GW, GH, _slide: slide, _tpl: () => T, _rowInk: rowInk, _readItemInk: readItemInk, _itemGroups: (rows) => itemGroups(inkOf(rows)), _xRegion: (rows, d0) => xRegion(inkOf(rows), d0), _dice: dice, _groupsOf: groupsOf };
})(typeof window !== 'undefined' ? window : globalThis);
