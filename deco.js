// My Deco on NX Crates (docs/superpowers/specs/2026-11-28-my-deco-design.md): while the game is shared and the bag's
// Deco tab is open, what's in it is listed at the Cozy price. Four counters (docs/superpowers/specs/2026-11-28-my-deco-groups-design.md):
// All my NX, Could sell, Keeping, Worn, each with its worth and count, and To check when a ring or an unread mark is
// there; a click shows that group's rows. Keep on a can sell row moves one copy to Keeping, Sell moves it back.
// screen.js readBag finds the tab, deco-reader.js names the slots, deco-tab.js lines the pages up; this file keeps the
// list and the keep picks on the device and draws them. box.js mounts it and hands it the frames.
//
//   MyDeco.build(entries, crates, priceOf, keeps, on) -> { rows, total, sell, keep, worn, check, kept, count }   (pure, for tests)
//   MyDeco.mount(el, o)                    -> { frame(src), sharing(on) }
//     o: crates, priceOf, store ({ get, set }), deps (a promise of { screen: MapleScreen, reader: a DecoReader, tab: DecoTab }),
//        start() (starts the share, in the click), now()
(function () {
  'use strict';
  var KEY = 'box-deco-v2', KEEP = 'box-deco-keep-v1', SORT = 'box-deco-sort-v1', ON = 'box-deco-on-v1', RINGS = 'box-deco-rings-v1', WORN_MS = 3000, QUICK = 2, LOOK_MS = 400, NAMING_MS = 150, BUDGET = 60, GONE_MS = 3000;
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var mes = function (n) { return window.BoxOdds ? window.BoxOdds.mes(n) : String(Math.round(n)); };
  var priceText = function (price, est) { return price == null ? '' : (est ? 'est. ' : '') + mes(price); };
  var rateText = function (r) { return (Math.round(r * 100) / 100) + '%'; };

  // every crate item by id: the crate with its lowest chance, and the others it's also in
  function indexOf(crates) {
    var by = {};
    (crates || []).forEach(function (c) {
      (c.items || []).forEach(function (i) {
        var e = by[i.id] || (by[i.id] = { item: i, crate: c, rate: i.rate, all: [] });
        e.all.push(c);
        if (i.rate < e.rate) { e.item = i; e.crate = c; e.rate = i.rate; }
      });
    });
    Object.keys(by).forEach(function (k) { var e = by[k]; e.also = e.all.filter(function (c) { return c !== e.crate; }).map(function (c) { return c.short; }); });
    return by;
  }

  // entries: DecoTab items ({ id, badge, n, recoloured, pic }). A ring's red coin proves nothing (a White Label Ring in
  // the bag shows it and says Untradable), so a ring is never "can sell" and sits in neither side of the split, like a
  // slot whose mark couldn't be read (the group "check"). Every row counts in the total.
  // keeps: { item id: how many copies are being kept }. They come out of the can sell copies, one row each side when
  // only some are kept; more saved than the bag holds keeps what is there. kept: how many really are, by id.
  // quick: a common item (the chance shown is 2% or more) that should sell fast, never said of a worn one
  var WORDS = { sell: 'can sell', keep: 'keeping', worn: 'worn', check: '' }, ORDER = { sell: 0, keep: 1, worn: 2, check: 3 };
  // on: what the equipment window's Deco tab holds, [{ id, pic, recoloured, slot }]. All of it is Worn whatever its mark
  // (everything on the character is untradable, rings too), and says "on you"
  // rings: what a hover said of each kind of ring, { item id: { say: 'sell' | 'worn', ts } }. It moves a ring out of To
  // check, unless the bag holds two of it (a hover tells of one copy and the list can't tell which)
  function build(entries, crates, priceOf, keeps, on, rings) {
    var idx = indexOf(crates), rows = [], total = 0, est = false, count = 0, kept = {};
    var g = { sell: { n: 0, sum: 0 }, keep: { n: 0, sum: 0 }, worn: { n: 0, sum: 0 }, check: { n: 0, sum: 0 } };
    keeps = keeps || {}; rings = rings || {};
    var copies = {};
    (entries || []).forEach(function (en) { if (en.id != null) copies[en.id] = (copies[en.id] || 0) + en.n; });
    (entries || []).concat((on || []).map(function (q) { return { id: q.id, pic: q.pic, recoloured: q.recoloured, n: 1, on: true }; })).forEach(function (en) {
      var hit = en.id != null ? idx[en.id] : null, it = hit && hit.item;
      var p = it ? priceOf(it) : { price: null, est: null }, ring = !!(it && it.slot === 'Ring');
      if (en.on) ring = false;
      var said = ring && copies[it.id] === 1 && rings[it.id] && (rings[it.id].say === 'sell' || rings[it.id].say === 'worn') ? rings[it.id].say : null;
      var side = en.on ? 'worn' : said || (ring || !en.badge ? 'check' : en.badge === 'coin' ? 'sell' : 'worn');
      var extra = [];
      if (ring) extra.push(said ? 'ring checked' : 'ring, hover to check');
      if (en.on) extra.push('on you');
      if (en.recoloured) extra.push('recoloured');
      var k = side === 'sell' && it ? Math.max(0, Math.min(en.n, (+keeps[it.id] || 0) - (kept[it.id] || 0))) : 0;
      if (k) kept[it.id] = (kept[it.id] || 0) + k;
      // a recoloured item is priced as the plain one, so its price is an estimate
      var price = p.price != null ? +p.price : null, isEst = price != null && (p.est === true || !!en.recoloured);
      [[side, en.n - k], ['keep', k]].forEach(function (part) {
        var group = part[0], n = part[1];
        if (!n) return;
        rows.push({ id: it ? it.id : null, name: it ? it.name : null, icon: it ? it.icon : en.pic || null, cz: it ? it.cz : null, n: n,
          rate: hit ? hit.rate : null, crate: hit ? hit.crate.short : null, also: hit ? hit.also : [], group: group, ring: ring,
          mark: [WORDS[group]].concat(extra).filter(Boolean).join(', '), extra: extra.join(', '),
          quick: !!hit && hit.rate >= QUICK && (group === 'sell' || group === 'keep'), price: price, est: isEst });
        var worth = price != null ? price * n : 0;
        total += worth;
        g[group].n += n; g[group].sum += worth;
      });
      count += en.n;
      if (isEst) est = true;
    });
    rows = sort(rows, 'price', 1);
    return { rows: rows, total: total, est: est, sell: g.sell, keep: g.keep, worn: g.worn, check: g.check, kept: kept, count: count };
  }

  // a copy of the rows in a column's order: price highest first, rate (the chance) rarest first, crate and name A to Z.
  // dir -1 flips it. A row with no value sits last either way; ties go by price, then name, then group
  var FIRST = { price: -1, rate: 1, crate: 1, name: 1 };
  function sort(rows, key, dir) {
    if (!FIRST[key]) key = 'price';
    var f = FIRST[key] * (dir === -1 ? -1 : 1);
    var cmp = function (a, b, k, s) {
      var x = a[k], y = b[k];
      if ((x == null) !== (y == null)) return x == null ? 1 : -1;
      if (x == null) return 0;
      return s * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y)));
    };
    return rows.slice().sort(function (a, b) {
      return cmp(a, b, key, f) || cmp(a, b, 'price', -1) || cmp(a, b, 'name', 1) || ORDER[a.group] - ORDER[b.group];
    });
  }

  function day(ts, now) {
    var d = new Date(ts), n = new Date(now);
    if (d.toDateString() === n.toDateString()) return 'today';
    var y = new Date(now - 86400000); if (d.toDateString() === y.toDateString()) return 'yesterday';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  // a table row: the picture and name (with its quiet marks: quick seller, recoloured, ring, on you), the crate (the
  // rarest, "+n" for the others, named in the hover), the chance, the price, the group in words on All, and Keep or Sell
  // where a copy can move (a named can sell or kept one)
  function rowHtml(r, all) {
    var pic = r.icon ? '<img src="' + esc(r.icon) + '" alt="" width="32" height="32">' : '<i></i>';
    var marks = [r.extra, r.crate ? '' : 'not in a crate we know'].filter(Boolean).join(', ');
    var quiet = (r.quick ? '<b class="bx-dquick">quick seller</b>' + (marks ? ', ' : '') : '') + esc(marks);
    var crate = r.crate ? '<td' + (r.also.length ? ' title="' + esc('Also in ' + r.also.join(', ')) + '"' : '') + '>' + esc(r.crate) + (r.also.length ? ' <span class="bx-dalso">+' + r.also.length + '</span>' : '') + '</td>' : '<td></td>';
    var num = r.price == null ? '' : priceText(r.price, r.est) + (r.n > 1 ? ' each' : '');
    var move = r.id == null ? '' : r.group === 'sell' ? '<button type="button" class="k-btn sm bx-dmove" data-keep="' + esc(r.id) + '">Keep</button>' :
      r.group === 'keep' ? '<button type="button" class="k-btn sm bx-dmove" data-sell="' + esc(r.id) + '">Sell</button>' : '';
    return '<tr class="bx-dr"><td><div class="bx-ditem">' + pic + '<span class="mid"><span class="name">' + (r.name ? esc(r.name) : 'Something from your bag') + (r.n > 1 ? ' ×' + r.n : '') + '</span>' +
      (quiet ? '<span class="made">' + quiet + '</span>' : '') + '</span></div></td>' + crate +
      '<td class="num">' + (r.rate != null ? esc(rateText(r.rate)) : '') + '</td><td class="num">' + esc(num) + '</td>' +
      (all ? '<td class="bx-dstate">' + esc(WORDS[r.group] || 'to check') + '</td>' : '') + '<td class="bx-dact">' + move + '</td></tr>';
  }
  // the column heads: a button each to sort by it, the sorted one with aria-sort and an arrow
  var COLS = [['name', 'Item'], ['crate', 'Crate'], ['rate', 'Chance'], ['price', 'Price']];
  function headHtml(sorted, all) {
    var key = FIRST[sorted.key] ? sorted.key : 'price', down = FIRST[key] * (sorted.dir === -1 ? -1 : 1) < 0;
    return '<thead><tr>' + COLS.map(function (c) {
      var on = c[0] === key, num = c[0] === 'rate' || c[0] === 'price';
      return '<th scope="col"' + (num ? ' class="num"' : '') + (on ? ' aria-sort="' + (down ? 'descending' : 'ascending') + '"' : '') + '><button type="button" data-sort="' + c[0] + '">' +
        c[1] + (on ? ' <span aria-hidden="true">' + (down ? '▼' : '▲') + '</span>' : '') + '</button></th>';
    }).join('') + (all ? '<th scope="col">State</th>' : '') + '<th scope="col"><span class="bx-dsr">Keep or sell</span></th></tr></thead>';
  }

  // the scan's status in words: where it is (nobag, wrongtab, naming, scroll, done), n the items in the list so far
  var SAY = { nobag: "Can't see your bag. Open it." + (typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent) ? ' On Firefox, share Entire Screen, not the game window.' : ''), wrongtab: 'Open the Deco tab.', naming: 'Reading this page.', scroll: 'Scroll down slowly.', worn: 'Now open your Equipment window on its Deco tab.' };
  var items = function (n) { return n + (n === 1 ? ' item' : ' items'); };
  function statusText(st) { return !st ? '' : st.say === 'done' ? 'Done, ' + items(st.n) + '.' : SAY[st.say] || ''; }
  function statusHtml(st) {
    return st ? '<p class="bx-dstatus" role="status"><b>' + esc(statusText(st)) + '</b>' + (st.say !== 'done' && st.n ? ' <span>' + items(st.n) + ' so far</span>' : '') + '</p>' : '';
  }

  var NAMES = { all: 'All my NX', sell: 'Could sell', keep: 'Keeping', worn: 'Worn', check: 'To check' };
  var ABOUT = { all: 'Click a column head to sort, and again to flip it.', sell: 'Quick seller means a common item that should sell fast.', keep: 'Yours to hold. Still counted in the total.',
    worn: 'On you, or worn once, so these can never be sold or traded.', check: 'Rings and marks that could not be read. Hover each ring in your bag while sharing. It moves over by itself.' };
  var EMPTY = { all: 'Nothing read yet.', sell: 'Nothing to sell right now.', keep: 'Click Keep on anything you want to hold on to.', worn: 'Nothing worn in your bag.', check: '' };

  // what the part shows: b from build (or null before anything was read), whole: top and bottom both seen,
  // show: the counter that's open (all, sell, keep, worn, check). To check is only there when something is in it,
  // so the counters always add up to All
  function view(b, o) {
    var head = '<div class="bx-dhead"><h3>My Deco</h3><span class="bx-dwhen">' + (b ? esc((o.when ? 'read ' + o.when + ', ' : '') + b.count + (b.count === 1 ? ' item' : ' items')) : '') + '</span></div>';
    // New scan with a list saved (sharing or not), Scan my Deco before one (none while that scan is on); asking: the
    // New scan question in its place
    var btn = o.asking ? '<div class="bx-dbar"><span class="bx-dask">Forget this list and scan again?</span><button type="button" class="k-btn sm key" data-ask="yes">Yes</button><button type="button" class="k-btn sm" data-ask="no">No</button></div>'
      : b || !o.sharing || o.stop ? '<div class="bx-dbar">' + (b || !o.sharing ? '<button type="button" class="k-btn sm key" id="bx-deco-read">' + (b ? 'New scan' : 'Scan my Deco') + '</button>' : '') +
        (o.sharing && o.stop ? '<button type="button" class="k-btn sm" id="bx-deco-stop">Stop sharing</button>' : '') + '</div>' : '';
    if (!b) {
      return head + btn + statusHtml(o.status) + '<p class="bx-dnote">' + esc(o.sharing ? "Open your bag's Deco tab and scroll it from the top to the bottom." : 'Share the game, open your bag on its Deco tab and scroll it from the top to the bottom. Everything in it gets listed with its price.') + '</p>';
    }
    var groups = ['all', 'sell', 'keep', 'worn'].concat(b.check.n ? ['check'] : []);
    var show = groups.indexOf(o.show) >= 0 ? o.show : 'all';
    var chips = groups.map(function (k) {
      var s = k === 'all' ? { n: b.count, sum: b.total } : b[k];
      return '<button type="button" class="bx-dchip' + (k === 'all' ? ' all' : '') + '" data-g="' + k + '" aria-pressed="' + (k === show) + '"><b>' + NAMES[k] + '</b>' +
        '<span class="num">' + esc(mes(s.sum)) + '</span><span class="n">' + s.n + (s.n === 1 ? ' item' : ' items') + '</span></button>';
    }).join('');
    var sorted = o.sort || { key: 'price', dir: 1 };
    var rows = sort(b.rows.filter(function (r) { return show === 'all' || r.group === show; }), sorted.key, sorted.dir);
    var notes = [];
    if (o.nobag) notes.push("Open your bag's Deco tab and scroll it from the top to the bottom to add what's in it.");
    else if (!o.whole && !o.status) notes.push('Scroll to the bottom to finish.');
    if (!o.on) notes.push(o.sharing ? "Open your equipment window's Deco tab to count what you have on." : "Scan with your equipment window's Deco tab open to count what you have on.");
    return head + btn + statusHtml(o.status) +
      '<div class="bx-dchips">' + chips + '</div>' +
      notes.map(function (t) { return '<p class="bx-dnote">' + esc(t) + '</p>'; }).join('') +
      (rows.length ? '<table class="bx-dtable">' + headHtml(sorted, show === 'all') + '<tbody>' + rows.map(function (r) { return rowHtml(r, show === 'all'); }).join('') + '</tbody></table>' : '') +
      '<p class="bx-dnote">' + esc(rows.length ? ABOUT[show] : EMPTY[show]) + '</p>';
  }

  function mount(el, o) {
    o = o || {};
    var now = o.now || function () { return Date.now(); };
    var rd = function () { try { return JSON.parse(o.store.get(KEY)); } catch (e) { return null; } };
    var wr = function (v) { try { o.store.set(KEY, JSON.stringify(v)); } catch (e) { /* this visit only */ } };
    // kept: the list { state, ts, whole, n }, whole once top and bottom have both been seen (the bottom may never be: the
    // mouse on the scroll bar hides the thumb). cur: the read going on now, a DecoTab of its own; mend: the kept list
    // with this read's looks put into it, so what was sold goes as soon as its rows are seen again. v2: a v1 list was
    // joined by a rule that could hold half the bag twice, so it is left behind
    var kept = rd(), deps = null, cur = null, mend = null, sharing = false, last = 0, seen = -1e9, html = '';
    // on: what was last read on the character { items, ts }; wornAt, wornOpen: the window is hunted for only every
    // WORN_MS while it's shut (a hunt is a whole frame), every look once it's found
    var on = null, wornAt = -1e9, wornOpen = false, wornNaming = false;
    try { var ov = JSON.parse(o.store.get(ON)); if (ov && Array.isArray(ov.items)) on = ov; } catch (e) { /* none saved */ }
    // keeps: the keep picks, { item id: copies kept }, kept through a new scan; show: the open counter, All on every visit;
    // shown: the last build, for how many of an item really are kept
    // status: where the scan is while sharing ({ say, n }, see statusText), handed to o.onStatus as it changes
    var status = null;
    function setStatus(say) {
      var st = say ? { say: say, n: kept ? kept.n : 0 } : null;
      if (JSON.stringify(st) === JSON.stringify(status)) return;
      status = st; draw();
      if (o.onStatus) { try { o.onStatus(st); } catch (e) { /* the window over the game never stops the read */ } }
    }
    var keeps = {}, show = 'all', shown = null, asking = false, sorted = { key: 'price', dir: 1 };
    try { var so = JSON.parse(o.store.get(SORT)); if (so && FIRST[so.key]) sorted = { key: so.key, dir: so.dir === -1 ? -1 : 1 }; } catch (e) { /* none saved */ }
    try { var kv = JSON.parse(o.store.get(KEEP)); if (kv && typeof kv === 'object' && !Array.isArray(kv)) keeps = kv; } catch (e) { /* none saved */ }
    if (kept && kept.whole == null) kept.whole = true;   // saved before halves were kept: only whole reads were
    if (!kept || !kept.state || !(Array.isArray(kept.state.strips) || Array.isArray(kept.state.rows))) kept = null;
    // rings: the hover answers kept by kind; bagWin: the bag's window from its last Deco read (a tooltip covers its meso
    // box, so the bag can't be found while one is up); heard: the last look's answer, saved once the next agrees
    var rings = {}, bagWin = null, heard = null, ringImgs = {};
    try { var rv = JSON.parse(o.store.get(RINGS)); if (rv && typeof rv === 'object' && !Array.isArray(rv)) rings = rv; } catch (e) { /* none saved */ }
    var saveRings = function () { try { o.store.set(RINGS, JSON.stringify(rings)); } catch (e) { /* this visit only */ } };
    Promise.resolve(o.deps).then(function (d) { deps = d; draw(); }, function () {});

    function draw() {
      var T = deps && deps.tab, b = null, whole = false, when = null;
      var mine = on ? on.items : null, nobag = false;
      if (kept && T) { var k = T.create(kept.state); b = build(k.items(), o.crates, o.priceOf, keeps, mine, rings); whole = k.done(); when = cur && cur.state().strips.length ? 'now' : day(kept.ts, now()); }
      else if (mine && mine.length) { b = build([], o.crates, o.priceOf, keeps, mine, rings); nobag = true; when = day(on.ts, now()); }
      shown = b;
      if (!b) asking = false;
      var h = view(b, { stop: !!o.stop, status: status, asking: asking, sharing: sharing, whole: whole, when: when, show: show, on: !!on, nobag: nobag, sort: sorted });
      if (h !== html) { el.innerHTML = h; html = h; }
    }
    // New scan: the bag list and the on you list are forgotten and the read starts from empty, so nothing old can stay.
    // The keep picks and ring answers stay (hovering every ring again is slow)
    function scan() {
      if (o.canStart && !o.canStart()) return;   // box.js: signed out it shows the sign in, and nothing is forgotten
      [KEY, ON].forEach(function (k) { try { if (o.store.remove) o.store.remove(k); else o.store.set(k, ''); } catch (e) { /* this visit only */ } });
      kept = null; on = null; cur = null; mend = null; status = null;   // no line or done timer left from the last scan
      draw();
      if (o.start) o.start();   // box.js: the window over the game, and the share unless it's on
    }
    // one copy in or out of Keeping, counted from what really is kept now (a saved count can be more than the bag holds)
    function move(id, d) {
      var n = Math.max(0, ((shown && shown.kept[id]) || 0) + d);
      if (n) keeps[id] = n; else delete keeps[id];
      try { o.store.set(KEEP, JSON.stringify(keeps)); } catch (e) { /* this visit only */ }
      draw();
    }
    el.addEventListener('click', function (e) {
      var t = e.target, c;
      if (!t || !t.closest) return;
      if (t.closest('#bx-deco-read')) { if (shown) { asking = true; draw(); } else scan(); return; }
      if (t.closest('#bx-deco-stop')) { o.stop(); return; }
      if ((c = t.closest('[data-ask]'))) { asking = false; if (c.getAttribute('data-ask') === 'yes') scan(); else draw(); return; }
      if ((c = t.closest('[data-keep]'))) move(c.getAttribute('data-keep'), 1);
      else if ((c = t.closest('[data-sell]'))) move(c.getAttribute('data-sell'), -1);
      else if ((c = t.closest('[data-g]'))) { show = c.getAttribute('data-g'); draw(); }
      else if ((c = t.closest('[data-sort]'))) {
        var k = c.getAttribute('data-sort');
        sorted = { key: k, dir: sorted.key === k ? -sorted.dir : 1 };
        try { o.store.set(SORT, JSON.stringify(sorted)); } catch (e) { /* this visit only */ }
        draw();
      }
    });

    // the equipment window on its Deco tab: every slot named (or known not to be), then the list replaces the last one.
    // Covered, shut or on another tab changes nothing. True while slots are still being named.
    function wornLook(src, t) {
      if (!deps.screen.readWorn || (!wornOpen && t - wornAt < WORN_MS)) return false;
      wornAt = t;
      var w; try { w = deps.screen.readWorn(src); } catch (e) { w = null; }
      wornOpen = !!(w && w.ok);
      if (!wornOpen || w.covered || !w.slots) return false;
      var slots = deps.reader.name(src, w, { budget: BUDGET });
      if (slots.some(function (q) { return q.pending; })) return true;
      var items = slots.filter(function (q) { return !q.empty; }).map(function (q) {
        var it = { id: q.id != null ? q.id : null, slot: q.slot };
        if (q.id == null && q.pic) it.pic = q.pic;
        if (q.prism) it.recoloured = true;
        return it;
      });
      if (!on || JSON.stringify(on.items) !== JSON.stringify(items)) {
        on = { items: items, ts: now() };
        try { o.store.set(ON, JSON.stringify(on)); } catch (e) { /* this visit only */ }
        // the scan was waiting on this: done, and the line holds as long as a bag just seen (the bag may be shut by now)
        if (status && status.say === 'worn') { seen = t; setStatus('done'); }
        draw();
      }
      // a ring that has been on can never be traded, whatever a hover said before
      var flip = false;
      items.forEach(function (q) { if (q.id != null && /^Ring/.test(q.slot || '') && !(rings[q.id] && rings[q.id].say === 'worn')) { rings[q.id] = { say: 'worn', ts: now() }; flip = true; } });
      if (flip) { saveRings(); draw(); }
      return false;
    }

    // the rings in the bag's list, with their crate pictures, for the hover reader
    function bagRings() {
      if (!shown || !deps.screen.readRingTip) return [];
      var mk = deps.img || function (u) { var i = new Image(); i.src = u; return i; }, out = [], had = {}, wait = false;
      shown.rows.forEach(function (r) {
        if (!r.ring || r.id == null || !r.icon || had[r.id]) return;
        had[r.id] = true;
        var im = ringImgs[r.id] || (ringImgs[r.id] = mk(r.icon));
        if (im.complete !== false && im.naturalWidth !== 0) out.push({ id: r.id, img: im }); else wait = true;
      });
      // every ring's picture or none: with one missing, a lookalike (Frog Label for Frog Word Bubble) could take its place
      return wait ? [] : out;
    }
    // a ring's tooltip over the bag: the same ring and answer on two looks running is kept, anything else starts over
    function ringLook(src) {
      var list = bagWin ? bagRings() : [];
      if (!list.length) { heard = null; return; }
      var r; try { r = deps.screen.readRingTip(src, { win: bagWin }, list); } catch (e) { r = null; }
      if (!r || !r.ok || !r.say) { heard = null; return; }
      if (heard && heard.id === r.id && heard.say === r.say) {
        heard = null;
        if (!rings[r.id] || rings[r.id].say !== r.say) { rings[r.id] = { say: r.say, ts: now() }; saveRings(); draw(); }
        else rings[r.id].ts = now();
        return;
      }
      heard = { id: r.id, say: r.say };
    }

    // the bag is whole but nothing was read on the character yet (a new scan forgets that list): the scan isn't done,
    // or the share would end before the equipment window is ever looked at (Rimmah's report, 2026-12-04)
    function owed() { return !!(kept && kept.whole && !on && deps.screen.readWorn); }
    function frame(src) {
      if (!deps || !deps.screen || !deps.reader) return;
      var t = performance.now();
      if (t - last < ((cur && (cur.naming || cur.fresh)) || wornNaming ? NAMING_MS : LOOK_MS)) return;
      last = t;
      wornNaming = wornLook(src, t);
      if (wornNaming) return;
      var bag; try { bag = deps.screen.readBag(src); } catch (e) { return; }
      if (!bag || !bag.ok || bag.tab !== 'Deco') {
        ringLook(src);
        // the Deco tab was shut: the next opening is a new read. A tooltip over the bag for a moment changes nothing
        if (t - seen > GONE_MS) { setStatus(owed() ? 'worn' : bag && bag.ok ? 'wrongtab' : 'nobag'); if (cur) { cur = null; draw(); } }
        return;
      }
      seen = t;
      if (bag.win) bagWin = bag.win;
      if (!cur) { cur = deps.tab.create(); mend = deps.tab.create(kept && kept.state); }
      var slots = deps.reader.name(src, bag, { budget: BUDGET });
      cur.naming = slots.some(function (q) { return q.pending; });
      if (cur.naming) { setStatus('naming'); return; }   // a page goes in once every slot on it is named (or known not to be)
      // a page only counts once it was seen twice running (deco-tab.js take), so a new one gets its second look soon
      var sig = slots.map(function (q) { return q.empty ? '' : q.id == null ? '?' : q.id; }).join(',');
      cur.fresh = sig !== cur.sig; cur.sig = sig;
      // a tooltip can leave the meso box clear (a ring in the right hand columns), so the bag still reads: look here too
      ringLook(src);
      var pics = [0, 1, 2, 3, 4, 5].map(function () { return null; });
      slots.forEach(function (q) { if (q.pic) (pics[q.r] || (pics[q.r] = {}))[q.c] = q.pic; });
      var pg = deps.tab.pageOf(slots, bag.scroll, pics), a = cur.take(pg), c = mend.take(pg);
      // a whole read replaces the list. Until this one is whole its looks mend the list, though never so that a whole
      // list comes apart (a page that fits nowhere in it)
      var best = cur.done() ? cur : mend;
      if ((a || c) && (best.done() || !(kept && kept.whole))) {
        kept = { state: best.state(), ts: now(), whole: best.done(), n: best.items().reduce(function (x, i) { return x + i.n; }, 0) }; wr(kept);
      }
      setStatus(cur.fresh ? 'naming' : owed() ? 'worn' : kept && kept.whole ? 'done' : 'scroll');
      if (a || c) draw();
    }
    draw();
    return { frame: frame, draw: draw, status: function () { return status; }, sharing: function (on) { sharing = !!on; if (!on) { cur = null; setStatus(null); } draw(); } };
  }

  window.MyDeco = { build: build, sort: sort, view: view, statusText: statusText, mount: mount, KEY: KEY, KEEP: KEEP, SORT: SORT, ON: ON, RINGS: RINGS };
})();
