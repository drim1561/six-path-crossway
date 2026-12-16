// Crate reader: watches a shared game window for the CASHSHOP SURPRISE window (the Mystery Fashion Crate's opening
// window) and says which items each open gave, so NX Crates (box.js) can log them by itself.
//
// The game draws the window at its own size (410 x 287) and stretches it with everything else, and the player can
// drag it anywhere. So: find the window by its own picture (data/crate-window.json, npm run box:window), measure the
// stretch on it, and place the item slots from the window. The window shows no names, only item pictures in blue
// frames: one in the middle after Use 1, five in a row after Use all. Each picture is matched in colour against the
// picked crate's item pictures, stretched up by the measured stretch.
//
// One open is on screen for under 2 seconds when the player clicks Use 1 again straight away, so tick() wants a frame
// several times a second. It counts an open once: when the frames are up and the pictures in them have stopped
// changing. The frames going away (the box spinning again) arms the next one.
//
//   CrateReader.create(art)            -> Promise of a reader (art is crate-window.json)
//   reader.setItems([{ id, icon }])    -> Promise, the picked crate's items (icon is a data URI)
//   reader.tick(src, w, h, now)        -> { state, pulls, missed }
//       src    anything drawImage takes (a VideoFrame, a video, a canvas), w x h its size, now in ms
//       state  'looking' (no Surprise window in sight), 'watching' (window up, nothing in it), 'shown' (items up)
//       pulls  the item ids of an open just counted, left to right, else null
//       missed how many pictures of an open could not be told apart (the player adds those by hand)
//   reader.reset()                     a new share: forget the window and the open in progress
(function () {
  'use strict';
  var BG_W = 410, BG_H = 287;
  var Q = 4;                       // the wide search looks at a quarter of the game's own size
  var SLOT = 52, GAP = 62;         // a frame, and frame to frame (slotSpaceX 10)
  var SLOT_X = 179, SLOT_Y = 125;  // the middle frame's corner in the window
  var T_WIDE = 40, T_WIN = 16;     // mean colour difference: the wide search, the window at full size
  var T_SLOT = 30;                 // a frame is up
  var T_STILL = 7;                 // the pictures have stopped changing
  var T_ITEM = 36, T_LEAD = 1.3;   // an item is read: close enough, and the runner up clearly further
  // an item partly under the mouse or its tooltip is scored on its best 70% of pixels. The lead is wider there: the
  // white glove alone made Snowman Gloves lead by 1.22 over a covered Rudi's Outfit (2026-12-16), right reads led by 1.36 up
  var PART = 0.7, T_PART = 26, T_PART_LEAD = 1.35;

  function canvas(w, h) {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
    var c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  function ctx(c) { var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; return g; }
  function decode(uri) {
    var im = new Image(); im.src = uri;
    return im.decode().then(function () { return im; });
  }
  function pixelsOf(im, w, h) {
    var c = canvas(w, h), g = ctx(c);
    g.drawImage(im, 0, 0, w, h);
    return { w: w, h: h, data: g.getImageData(0, 0, w, h).data };
  }
  // the parts of the window nothing is drawn over: the title bar, the top of the arch and its two columns. The middle
  // holds the glow, the box and the items; the bottom bar holds the buttons.
  function still(x, y) {
    if (y >= 4 && y < 27) return x >= 4 && x < 406;
    if (y < 36 || y >= 244) return false;
    if (x < 10 || x >= 400) return false;
    return y < 60 || x < 68 || x >= 342;
  }

  function decodeAll(list) { return Promise.all((list || []).map(function (it) { return decode(it.icon).then(function (im) { return { id: it.id, im: im }; }); })); }

  // ---------- the item matcher, shared with My Deco (deco-reader.js) ----------
  // Item pictures, each stretched by the game's stretch once and kept. match() slides every picture around an area of
  // pixels, scored in colour on the picture's solid pixels. The nearest few are tried again at quarter pixel shifts.
  // { id, e, next, top: the four nearest [{ id, e }] }
  // keep (My Deco): a rough first pass. Every picture at half the client's size against the area blurred down to
  // the same size (cells of CELL client pixels, tried from 2 x 2 starts so a picture is never more than half a cell
  // off), and only the keep nearest of that get the full slide. A blur forgives the part of a pixel the game's stretch
  // moves a picture by, which a pass on a few sharp pixels doesn't (a thin pair of shades fell to place 150 there;
  // blurred, the right picture was never past place 8 on the fixtures, and cells of 3 or 4 lose the thin ones again).
  // A slot against 326 pictures costs about a sixth of the full slide's work.
  var CELL = 2, STARTS = 2;
  function Matcher() {
    var items = [], scaled = { s: 0, items: null, list: [] }, work = 0;
    // an item's picture stretched s, starting a part of a pixel (fx, fy) in: the game's stretch doesn't land a
    // picture on whole pixels, and a thin one (a pair of shades) only lines up when ours is shifted the same way
    function stretched(it, s, fx, fy) {
      var w = Math.ceil(it.im.width * s + fx), h = Math.ceil(it.im.height * s + fy), c = canvas(w, h), g = ctx(c);
      g.drawImage(it.im, fx, fy, it.im.width * s, it.im.height * s);
      var data = g.getImageData(0, 0, w, h).data;
      // a small game gets every pixel looked at, a big one every second. pts: the solid ones [x, y, r, g, b] flat
      var step = s >= 1.6 ? 2 : 1, pts = [], k, x, y;
      for (y = 0; y < h; y += step) for (x = 0; x < w; x += step) {
        k = (y * w + x) * 4;
        if (data[k + 3] >= 200) pts.push(x, y, data[k], data[k + 1], data[k + 2]);
      }
      return { id: it.id, it: it, w: w, h: h, pts: Int16Array.from(pts), parts: null };
    }
    function pictures(s) {
      if (scaled.s === s && scaled.items === items) return scaled.list;
      scaled = { s: s, items: items, list: items.map(function (it) { return stretched(it, s, 0, 0); }) };
      return scaled.list;
    }
    // the picture at 1 / CELL of the client's size, for the rough pass (the same at every stretch, so made once)
    function small(it) {
      if (it.low) return it.low;
      var w = Math.ceil(it.im.width / CELL), h = Math.ceil(it.im.height / CELL), c = canvas(w, h), g = ctx(c);
      g.imageSmoothingQuality = 'high'; g.drawImage(it.im, 0, 0, it.im.width / CELL, it.im.height / CELL);
      var data = g.getImageData(0, 0, w, h).data, pts = [];
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var k = (y * w + x) * 4; if (data[k + 3] >= 128) pts.push(x, y, data[k], data[k + 1], data[k + 2]); }
      return (it.low = { w: w, h: h, pts: Int16Array.from(pts) });
    }
    // the keep pictures nearest to the area in the rough pass
    function rough(list, d, rw, ix, iy, iw, ih, out, s, keep) {
      var cs = CELL * s, lows = [], py, px, i, j, x, y;
      for (py = 0; py < STARTS; py++) for (px = 0; px < STARTS; px++) {
        var offx = px * cs / STARTS, offy = py * cs / STARTS, nw = Math.floor((iw - offx) / cs), nh = Math.floor((ih - offy) / cs), L = new Int16Array(nw * nh * 4);
        for (j = 0; j < nh; j++) for (i = 0; i < nw; i++) {
          var xa = Math.round(offx + i * cs), xb = Math.round(offx + (i + 1) * cs), ya = Math.round(offy + j * cs), yb = Math.round(offy + (j + 1) * cs), R = 0, G = 0, B = 0, m = 0;
          for (y = ya; y < yb; y++) for (x = xa; x < xb; x++) { var k = ((iy + y) * rw + ix + x) * 4; R += d[k]; G += d[k + 1]; B += d[k + 2]; m++; }
          var o = (j * nw + i) * 4; L[o] = R / m; L[o + 1] = G / m; L[o + 2] = B / m;
          // a cell whose middle is left out (a badge, a count) isn't scored
          L[o + 3] = out && out[Math.min(ih - 1, Math.round(offy + (j + 0.5) * cs)) * iw + Math.min(iw - 1, Math.round(offx + (i + 0.5) * cs))] ? 0 : 1;
        }
        lows.push({ nw: nw, nh: nh, L: L });
        work += iw * ih;
      }
      // the keep nearest so far, nearest first: a try that is already past the last of them is dropped part way
      var top = [], cut = 1e9;
      list.forEach(function (t) {
        var p = small(t.it).pts, len = p.length, solid = len / 5, tw = t.it.low.w, th = t.it.low.h, best = cut, lim = cut * solid * 3;
        // the first start at every spot the picture fits, the other starts (half a cell off) only around its best
        var bx = 0, by = 0, found = false;
        for (var li = 0; li < lows.length; li++) {
          var lo = lows[li], L = lo.L, nw = lo.nw, nh = lo.nh, dx = nw - tw, dy = nh - th;
          var ox0 = Math.min(0, dx) - 1, ox1 = Math.max(0, dx) + 1, oy0 = Math.min(0, dy) - 1, oy1 = Math.max(0, dy) + 1;
          if (li) { if (!found) break; ox0 = Math.max(ox0, bx - 1); ox1 = Math.min(ox1, bx + 1); oy0 = Math.max(oy0, by - 1); oy1 = Math.min(oy1, by + 1); }
          for (var oy = oy0; oy <= oy1; oy++) for (var ox = ox0; ox <= ox1; ox++) {
            var e = 0, n = 0, i = 0;
            // a score is e / (n * 3) and n is never over solid, so e past lim can't come in under best
            while (i < len && e <= lim) {
              for (var end = Math.min(len, i + 40); i < end; i += 5) {
                var X = ox + p[i], Y = oy + p[i + 1];
                if (X < 0 || Y < 0 || X >= nw || Y >= nh) continue;
                var o = (Y * nw + X) * 4;
                if (!L[o + 3]) continue;
                e += Math.abs(p[i + 2] - L[o]) + Math.abs(p[i + 3] - L[o + 1]) + Math.abs(p[i + 4] - L[o + 2]);
                n++;
              }
            }
            work += i / 5;
            if (i < len || n < 6 || n < solid * 0.5) continue;
            e /= n * 3;
            if (e < best) { best = e; lim = e * solid * 3; if (!li) { bx = ox; by = oy; found = true; } }
          }
        }
        if (best >= cut) return;
        var at = top.length; while (at > 0 && top[at - 1].e > best) at--;
        top.splice(at, 0, { t: t, e: best }); if (top.length > keep) top.pop();
        if (top.length === keep) cut = top[keep - 1].e;
      });
      return top.map(function (x) { return x.t; });
    }
    function match(r, area, s, skip, keep) {
      var d = r.data, ix = area.x, iy = area.y, iw = area.w, ih = area.h, rw = r.w;
      // what's left out (a badge, a count), asked once a pixel here and not once a try
      var out = null;
      if (skip) { out = new Uint8Array(iw * ih); for (var my = 0; my < ih; my++) for (var mx = 0; mx < iw; mx++) if (skip(mx, my)) out[my * iw + mx] = 1; }
      var scanner = function (p, best) {
        var len = p.length, solid = len / 5;
        return function (ox0, ox1, oy0, oy1, step) {
          for (var oy = oy0; oy <= oy1; oy += step) for (var ox = ox0; ox <= ox1; ox += step) {
            var e = 0, n = 0;
            for (var i = 0; i < len; i += 5) {
              var X = ox + p[i], Y = oy + p[i + 1];
              if (X < 0 || Y < 0 || X >= iw || Y >= ih || (out && out[Y * iw + X])) continue;
              var j = ((iy + Y) * rw + ix + X) * 4;
              e += Math.abs(p[i + 2] - d[j]) + Math.abs(p[i + 3] - d[j + 1]) + Math.abs(p[i + 4] - d[j + 2]);
              n++;
            }
            work += solid;
            if (n < 12 || n < solid * 0.5) continue;   // most of the picture has to sit inside the area
            e /= n * 3;
            if (e < best.e) { best.e = e; best.ox = ox; best.oy = oy; }
          }
        };
      };
      var list = pictures(s);
      if (keep && keep < list.length) list = rough(list, d, rw, ix, iy, iw, ih, out, s, keep);
      var res = list.map(function (t) {
        // a picture wider or taller than the area hangs out on either side of it, so the room to try runs the other way
        var best = { e: 1e9, ox: 0, oy: 0 }, scan = scanner(t.pts, best), dx = iw - t.w, dy = ih - t.h;
        scan(Math.min(0, dx) - 4, Math.max(0, dx) + 4, Math.min(0, dy) - 4, Math.max(0, dy) + 4, 3);
        if (best.e < 1e9) scan(best.ox - 2, best.ox + 2, best.oy - 2, best.oy + 2, 1);
        return { id: t.id, e: best.e, ox: best.ox, oy: best.oy, t: t };
      }).sort(function (a, b) { return a.e - b.e; });
      // the three nearest again, shifted by quarters of a pixel
      res.slice(0, 3).forEach(function (m) {
        if (m.e >= 1e9) return;
        if (!m.t.parts) { m.t.parts = []; for (var fy = 0; fy < 4; fy++) for (var fx = 0; fx < 4; fx++) if (fx || fy) m.t.parts.push(stretched(m.t.it, s, fx / 4, fy / 4)); }
        m.t.parts.forEach(function (p) { var best = { e: m.e }; scanner(p.pts, best)(m.ox - 1, m.ox + 1, m.oy - 1, m.oy + 1, 1); if (best.e < m.e) m.e = best.e; });
      });
      res.sort(function (a, b) { return a.e - b.e; });
      var a = res[0], b = res[1];
      return { id: a && a.e < 1e9 ? a.id : null, e: a ? a.e : 1e9, next: b ? b.e : 1e9, top: res.slice(0, 4).map(function (m) { return { id: m.id, e: +m.e.toFixed(1) }; }) };
    }
    // match() for an item partly covered: each picture's score is the mean of its nearest PART of pixels -> { id, e, next }
    function covered(r, area, s, skip) {
      var d = r.data, iw = area.w, ih = area.h, H = new Uint32Array(256), a = { id: null, e: 1e9 }, next = 1e9;
      pictures(s).forEach(function (t) {
        var p = t.pts, len = p.length, dx = iw - t.w, dy = ih - t.h, best = 1e9;
        for (var oy = Math.min(0, dy) - 4; oy <= Math.max(0, dy) + 4; oy += 2) for (var ox = Math.min(0, dx) - 4; ox <= Math.max(0, dx) + 4; ox += 2) {
          var n = 0, e = 0, v, k;
          H.fill(0);
          for (var i = 0; i < len; i += 5) {
            var X = ox + p[i], Y = oy + p[i + 1];
            if (X < 0 || Y < 0 || X >= iw || Y >= ih || skip(X, Y)) continue;
            var j = ((area.y + Y) * r.w + area.x + X) * 4;
            H[(Math.abs(p[i + 2] - d[j]) + Math.abs(p[i + 3] - d[j + 1]) + Math.abs(p[i + 4] - d[j + 2])) / 3 | 0]++;
            n++;
          }
          work += len / 5;
          if (n < 12 || n < len / 10) continue;
          var want = n * PART, left = want;
          for (v = 0; v < 256 && left > 0; v++) { k = Math.min(H[v], left); e += k * v; left -= k; }
          if (e / want < best) best = e / want;
        }
        if (best < a.e) { next = a.e; a = { id: t.id, e: best }; } else if (best < next) next = best;
      });
      return { id: a.id, e: a.e, next: next };
    }
    // work: picture pixels compared so far, a count of the cost that no clock is needed for
    return { set: function (l) { items = l; }, size: function () { return items.length; }, match: match, covered: covered, work: function () { return work; } };
  }

  function create(art) {
    return Promise.all([decode(art.bg.uri), decode(art.slot.uri)]).then(function (ims) {
      var bg = pixelsOf(ims[0], BG_W, BG_H), slotPic = pixelsOf(ims[1], SLOT, SLOT);
      var sw = Math.round(BG_W / Q), sh = Math.round(BG_H / Q), small = pixelsOf(ims[0], sw, sh);
      // sample points: [x, y, r, g, b] flat, in the window's own pixels
      var pts = [], x, y, k;
      for (y = 1; y < BG_H; y += 3) for (x = 1; x < BG_W; x += 3) if (still(x, y)) { k = (y * BG_W + x) * 4; pts.push(x, y, bg.data[k], bg.data[k + 1], bg.data[k + 2]); }
      var spts = [];
      for (y = 0; y < sh; y++) for (x = 0; x < sw; x++) if (still(x * Q + 2, y * Q + 2) && still(x * Q, y * Q) && still(x * Q + 3, y * Q + 3)) { k = (y * sw + x) * 4; spts.push(x, y, small.data[k], small.data[k + 1], small.data[k + 2]); }
      // the frame's solid edge
      var fpts = [];
      for (y = 0; y < SLOT; y++) for (x = 0; x < SLOT; x++) {
        if (Math.min(x, y, SLOT - 1 - x, SLOT - 1 - y) > 3) continue;
        k = (y * SLOT + x) * 4;
        if (slotPic.data[k + 3] >= 250) fpts.push(x, y, slotPic.data[k], slotPic.data[k + 1], slotPic.data[k + 2]);
      }

      var pics = Matcher();
      var win = null, lastWide = -1e9, turn = 0, lastGood = [], itemsCall = 0;
      var misses = 0;   // looks everywhere that found no window since the share started
      var armed = false, counted = false, zero = 0, lastFp = null, lastN = 0, tries = 0, unread = 0;
      var got = [], sent = 0, triedFp = null;   // the open's reads so far by frame, how many went out, the pictures last tried
      var full = null, fullG = null;

      function grab(src, W, H, x, y, w, h) {
        x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
        w = Math.min(W - x, Math.ceil(w)); h = Math.min(H - y, Math.ceil(h));
        if (w < 8 || h < 8) return null;
        if (!full || full.width < w || full.height < h) { full = canvas(Math.max(w, full ? full.width : 0), Math.max(h, full ? full.height : 0)); fullG = ctx(full); }
        fullG.drawImage(src, x, y, w, h, 0, 0, w, h);
        return { x: x, y: y, w: w, h: h, data: fullG.getImageData(0, 0, w, h).data };
      }
      // mean colour difference of the window's still parts with its corner at (x, y) of the frame, stretched s
      function scoreWin(r, x, y, s, step) {
        var e = 0, n = 0, d = r.data, i, X, Y, j;
        for (i = 0; i < pts.length; i += 5 * step) {
          X = Math.floor(x + (pts[i] + 0.5) * s) - r.x; Y = Math.floor(y + (pts[i + 1] + 0.5) * s) - r.y;
          if (X < 0 || Y < 0 || X >= r.w || Y >= r.h) { e += 300; n++; continue; }
          j = (Y * r.w + X) * 4;
          e += Math.abs(pts[i + 2] - d[j]) + Math.abs(pts[i + 3] - d[j + 1]) + Math.abs(pts[i + 4] - d[j + 2]); n++;
        }
        return e / (n * 3);
      }
      // the whole frame at a quarter of the game's size, the small window slid over it
      function wide(src, W, H, s) {
        var cw = Math.round(W / (s * Q)), ch = Math.round(H / (s * Q));
        if (cw < sw || ch < sh) return null;
        var c = canvas(cw, ch), g = ctx(c);
        g.drawImage(src, 0, 0, W, H, 0, 0, cw, ch);
        var d = g.getImageData(0, 0, cw, ch).data, n = spts.length / 5, best = 1e9 * n, bx = 0, by = 0, ox, oy, i, j, e;
        for (oy = 0; oy <= ch - sh; oy++) for (ox = 0; ox <= cw - sw; ox++) {
          e = 0;
          for (i = 0; i < spts.length && e < best; i += 5) {
            j = ((oy + spts[i + 1]) * cw + ox + spts[i]) * 4;
            e += Math.abs(spts[i + 2] - d[j]) + Math.abs(spts[i + 3] - d[j + 1]) + Math.abs(spts[i + 4] - d[j + 2]);
          }
          if (e < best) { best = e; bx = ox; by = oy; }
        }
        return { e: best / (n * 3), x: bx * W / cw, y: by * H / ch };
      }
      function find(src, W, H) {
        var guesses = [H / 768, W / 1366, H / 720].filter(function (s, i, a) { return s > 0.6 && a.every(function (t, j) { return j >= i || Math.abs(t - s) / s > 0.025; }); });
        // one guess a search, in turn: a search costs time, and the first guess is nearly always the one
        var s0 = guesses[turn++ % guesses.length], best = wide(src, W, H, s0);
        if (!best || best.e > T_WIDE) return null;
        // full size: hold the middle, try stretches and small moves
        var pad = 30 * s0, r = grab(src, W, H, best.x - pad, best.y - pad, BG_W * s0 + 2 * pad, BG_H * s0 + 2 * pad);
        if (!r) return null;
        var cx = best.x + BG_W * s0 / 2, cy = best.y + BG_H * s0 / 2, top = { e: 1e9 };
        var pass = function (sA, sB, sStep, reach, step, skip) {
          var c0x = top.e < 1e9 ? top.x + BG_W * top.s / 2 : cx, c0y = top.e < 1e9 ? top.y + BG_H * top.s / 2 : cy, s, dx, dy, x, y, e;
          for (s = sA; s <= sB + 1e-9; s += sStep) for (dy = -reach; dy <= reach; dy += step) for (dx = -reach; dx <= reach; dx += step) {
            x = c0x - BG_W * s / 2 + dx; y = c0y - BG_H * s / 2 + dy;
            e = scoreWin(r, x, y, s, skip);
            if (e < top.e) top = { e: e, x: x, y: y, s: s };
          }
        };
        pass(s0 * 0.93, s0 * 1.07, s0 * 0.01, Math.ceil(5 * s0), Math.max(1, Math.round(s0 / 2)), 4);
        var s1 = top.s;
        pass(s1 * 0.992, s1 * 1.008, s1 * 0.002, 2, 1, 1);
        return top.e <= T_WIN ? top : null;
      }

      function slotsAt(n) { var a = [], i; for (i = 0; i < n; i++) a.push(SLOT_X + (i - (n - 1) / 2) * GAP); return a; }
      function frameScore(r, bx, by) {
        var e = 0, n = fpts.length / 5, d = r.data, i, X, Y, j;
        for (i = 0; i < fpts.length; i += 5) {
          X = Math.floor(win.x + (bx + fpts[i] + 0.5) * win.s) - r.x; Y = Math.floor(win.y + (by + fpts[i + 1] + 0.5) * win.s) - r.y;
          if (X < 0 || Y < 0 || X >= r.w || Y >= r.h) return 1e9;
          j = (Y * r.w + X) * 4;
          e += Math.abs(fpts[i + 2] - d[j]) + Math.abs(fpts[i + 3] - d[j + 1]) + Math.abs(fpts[i + 4] - d[j + 2]);
        }
        return e / (n * 3);
      }
      function frameUp(r, bx) { return frameScore(r, bx, SLOT_Y) <= T_SLOT; }
      // how many frames are up: five in a row, or fewer around the middle
      function shown(r) {
        for (var n = 5; n >= 1; n--) { var xs = slotsAt(n); if (xs.every(function (bx) { return frameUp(r, bx); })) return xs; }
        return [];
      }
      // a coarse print of what's inside the frames, to tell when the pictures stop changing
      function print(r, xs) {
        var fp = [], d = r.data, s = win.s;
        xs.forEach(function (bx) {
          for (var y = 6; y < SLOT - 4; y += 4) for (var x = 6; x < SLOT - 4; x += 4) {
            var X = Math.floor(win.x + (bx + x) * s) - r.x, Y = Math.floor(win.y + (SLOT_Y + y) * s) - r.y, j = (Y * r.w + X) * 4;
            fp.push(d[j], d[j + 1], d[j + 2]);
          }
        });
        return fp;
      }
      function moved(a, b) { if (!a || !b || a.length !== b.length) return 1e9; var e = 0; for (var i = 0; i < a.length; i++) e += Math.abs(a[i] - b[i]); return e / a.length; }

      // the item in one frame, leaving out the cash marker (bottom right) and the count (bottom left) the game draws over it
      function match(r, bx) {
        var s = win.s, in0 = Math.round(3 * s);
        var area = { x: Math.round(win.x + bx * s) + in0 - r.x, y: Math.round(win.y + SLOT_Y * s) + in0 - r.y, w: Math.round(SLOT * s) - 2 * in0 };
        area.h = area.w;
        var skip = function (x, y) { return y > area.h - s * 16 && (x > area.w - s * 17 || x < s * 8); };
        var m = pics.match(r, area, s, skip);
        var ok = !!m.id && m.e <= T_ITEM && m.next >= m.e * T_LEAD;
        if (!ok) {
          var c = pics.covered(r, area, s, skip);
          if (c.id && c.e <= T_PART && c.next >= c.e * T_PART_LEAD) { m = c; ok = true; }
        }
        return { id: m.id, e: m.e, next: m.next, ok: ok };
      }

      function tick(src, W, H, now) {
        var out = { state: 'looking', pulls: null, missed: 0 }, r = null, seen = false;
        var region = function () { return grab(src, W, H, win.x - 2, win.y - 2, BG_W * win.s + 4, BG_H * win.s + 4); };
        if (win && (win.W !== W || win.H !== H)) win = null;
        if (win) { r = region(); seen = !!r && scoreWin(r, win.x, win.y, win.s, 2) <= T_WIN; }
        // not where it was: look everywhere, once a second. The old spot is kept meanwhile, since the opening
        // animation covers the window for a moment and the items come up right after it.
        if (!seen && now - lastWide >= 1000) {
          lastWide = now;
          var w = find(src, W, H);
          if (w) { w.W = W; w.H = H; win = w; r = region(); seen = !!r; }
          // three misses try every stretch guess: the window really wasn't up, so items found up later are a new open.
          // The window shows idle for under 2 s before the first click, which these looks often miss
          else if (!win && ++misses >= 3) armed = true;
        }
        if (!win) return out;
        // a look that doesn't see the window (dragged, covered, the flash) says nothing about the frames
        if (!seen) return out;
        var xs = shown(r);
        if (!xs.length) {
          out.state = 'watching';
          if (++zero >= 2) {
            // the frames are gone: the next open can count; what was read but not counted yet goes out now, the rest is owed by hand
            if (armed && !counted && unread) { out.pulls = lastGood.length ? lastGood : null; out.missed = unread - sent - lastGood.length; }
            armed = true; counted = false; lastFp = null; lastN = 0; tries = 0; unread = 0; lastGood = []; got = []; sent = 0; triedFp = null;
          }
          return out;
        }
        zero = 0; out.state = 'shown';
        if (!armed || counted) return out;
        // some of this open went out: fewer frames now is the mouse over one, not a new open
        if (sent && got.length !== xs.length) return out;
        var fp = print(r, xs), settled = lastN === xs.length && moved(fp, lastFp) <= T_STILL;
        lastFp = fp; lastN = xs.length; unread = xs.length;
        if (!settled) return out;
        // five tries on (about a second), only a change is worth another: the mouse moved off, or somewhere else
        if (tries >= 5 && moved(fp, triedFp) <= 1) return out;
        triedFp = fp; tries++;
        if (got.length !== xs.length) { got = []; sent = 0; }
        // a frame that read stays read, whatever the mouse covers next
        xs.forEach(function (bx, i) { if (!got[i] || !got[i].ok) got[i] = match(r, bx); });
        out.reads = got;
        var fresh = got.filter(function (g) { return g.ok && !g.sent; });
        lastGood = fresh.map(function (g) { return g.id; });
        var all = sent + fresh.length === got.length;
        // every picture read, or five tries on: count what did read. The rest is tried until the frames go
        if (!fresh.length || (!all && tries < 5)) return out;
        fresh.forEach(function (g) { g.sent = true; });
        sent += fresh.length; out.pulls = lastGood; lastGood = [];
        if (all) { counted = true; unread = 0; }
        return out;
      }

      return {
        tick: tick,
        setItems: function (list) {
          var call = ++itemsCall;
          return decodeAll(list).then(function (l) { if (call === itemsCall) pics.set(l); });
        },
        reset: function () { win = null; lastWide = -1e9; misses = 0; armed = false; counted = false; zero = 0; lastFp = null; lastN = 0; tries = 0; unread = 0; lastGood = []; got = []; sent = 0; triedFp = null; },
        // for tests and tuning
        window: function () { return win ? { x: win.x, y: win.y, s: win.s, e: win.e } : null; },
        probe: function (src, W, H, scan) {
          var w = find(src, W, H);
          if (!w) return null;
          var keep = win; win = w;
          var r = grab(src, W, H, w.x - 2, w.y - 2, BG_W * w.s + 4, BG_H * w.s + 4), xs = shown(r);
          var res = { win: { x: w.x, y: w.y, s: w.s, e: w.e }, slots: xs, reads: xs.map(function (bx) { return match(r, bx); }) };
          if (scan) {
            res.scan = { e: 1e9 };
            for (var by = 90; by <= 150; by += 0.5) for (var bx = 20; bx <= 340; bx += 0.5) { var e = frameScore(r, bx, by); if (e < res.scan.e) res.scan = { e: e, bx: bx, by: by }; }
            res.five = slotsAt(5).map(function (x) { return +frameScore(r, x, SLOT_Y).toFixed(1); });
          }
          win = keep;
          return res;
        }
      };
    });
  }

  window.CrateReader = {
    create: create,
    // the matcher alone, for My Deco: matcher().setItems([{ id, icon }]) then match(pixels, area, s, skip)
    matcher: function () { var m = Matcher(), call = 0; return { setItems: function (list) { var n = ++call; return decodeAll(list).then(function (l) { if (n === call) m.set(l); }); }, match: m.match, work: m.work, size: function () { return m.size(); } }; }
  };
})();
