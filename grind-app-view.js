// The Grind tab as one window (2026-11-24 in the Six Path Overlay app, on the site too since 2026-11-26): grind.js builds the nodes
// and hands them in; this only lays them out. Top to bottom: the walking strip, one bar (2026-11-25:
// the map's pick with the light and the run's length under it, EXP an hour, Profit an hour, the buttons, a thin rule, then
// Settings and Quit as icon squares), the first time steps and the lines that need you (never the bag's Equip, Use, Etc rows: the
// overlay asks for the bag), the Party section in a party (2026-12-11), then What you picked up with Drops here folded to a row
// under it, or open beside it (each scrolls by itself and keeps at least 280px, a window too short for that scrolls the page; both
// clean tables, GrindNow.table), a quiet More row, and the small print.
// window.GrindAppView.build({ el, parts, more, K, pic }) -> { el, update(state), live({ len, mins, profit, tone, party }), open(key) }
//   parts = { strip, where, nums, share, pop, set, quit, steps, view, lines, loot, foot, chat }: grind.js's own nodes (loot is What you picked up's
//   block, cls the class picker for the Drops here head (null in the app), view the bar over a run being looked at (Back to live, Delete: it joins the buttons, the line names the run), foot the tab's own small print, which joins the drops' credit,
//   chat the app's Maple Chat { btn, strip } from chat-strip.js or null: its button is an icon square before Settings, its strip sits under the bar)
//   more = [{ key, label, el, show }]: blocks that open one at a time in place of the panes (show() runs as one opens; a hidden
//   el is not offered)
//   state = { session, sharing, noMap, mobs, D, cls, level, lootOn, log, total, ended }, ended = null | { id, head, expHr, profit, tone, small, lemons, title, lemon, rows: [{ label, value, sub, tone }], sold }, a saved run being looked at
(function () {
'use strict';

const fmt = n => Math.round(n).toLocaleString('en-US');
const FLOOR = 280;   // each list keeps at least this much (Rimmah, 2026-11-25)

function build({ el, parts, more, K, pic, mobPic }) {
  const N = window.GrindNow;
  const strip = el('div', { class: 'ga-strip' }, parts.strip);
  const lbl = parts.where && parts.where.querySelector('h2');
  if (lbl) lbl.classList.add('ga-lbl');   // Now grinding, or Run ended at 12:08 PM
  // the line keeps a saved run's final numbers here (the live number card stops drawing once a run is being looked at)
  const endBig = el('b', { class: 'g-gbig' }), endSmall = el('span', { class: 'g-gsmall' });
  const endNums = el('div', { class: 'ga-endnums', hidden: '' }, el('div', { class: 'g-gleadrow' }, endBig, el('span', { class: 'g-glbl' }, 'EXP an hour'), endSmall));
  // Profit an hour beside EXP an hour: live from grind.js (live()), the run's own once it has ended
  const profBig = el('b', { class: 'g-gbig' });
  const profit = el('div', { class: 'ga-profit', hidden: '' }, profBig, el('span', { class: 'g-glbl' }, 'Profit an hour'));
  const put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  // a fold remembered on this device (Party starts open, Drops here folded)
  const kept = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* no storage: the fold lasts this visit */ } return null; };
  // the Party section (2026-12-11, was Your share in the bar): only in a party, grind.js's numbers from live() (party = { head,
  // folded, nums: [{ v, label, tone }] }), a fold remembered on the device, and the Party page from More by the minute
  let partyOpen = kept('grind.partyFold') !== '1', partyNow = null;
  const pHead = el('small', {}), pNums = el('div', { class: 'ga-kpis' });
  const pFold = el('button', { type: 'button', class: 'ga-fold', id: 'ga-partyfold', 'aria-expanded': String(partyOpen), onclick: () => { partyOpen = !partyOpen; kept('grind.partyFold', partyOpen ? '0' : '1'); drawParty(); fit(); } }, 'Party');
  const pMin = el('button', { type: 'button', class: 'linkish', id: 'ga-partymin', onclick: () => open('party') }, 'See it by the minute');
  const pBody = el('div', { class: 'ga-pbody' }, pNums, pMin);
  const partySec = el('section', { class: 'ga-party', id: 'ga-party', hidden: '', 'aria-label': 'Party' }, el('div', { class: 'ga-ph' }, el('h3', {}, pFold), pHead), pBody);
  // the run's length beside the light, under the map's pick
  const len = el('span', { class: 'ga-len' });
  const lamp = parts.where && parts.where.querySelector('.push');
  if (lamp) lamp.append(len);
  const where = el('div', { class: 'ga-where' }, parts.where);
  // Settings and Quit as icon squares: the words stay for screen readers, and name the square on hover
  const ico = b => { if (!b) return null; const t = b.textContent.trim(); b.title = t; b.setAttribute('aria-label', t); b.classList.add('ga-ico'); return b; };
  const chat = parts.chat || null;
  const icons = [chat && chat.btn, ico(parts.set), ico(parts.quit)].filter(Boolean);
  // Show the overlay (the app) and Pop out over the game (a browser) both read Overlay, so the bar keeps one row at 953:
  // the long words stay for screen readers and hover
  const popWords = parts.pop && parts.pop.querySelector('span');
  const popSays = popWords ? popWords.textContent : '';
  if (popSays === 'Show the overlay' || popSays === 'Pop out over the game') {
    if (popSays === 'Show the overlay') popWords.replaceChildren(el('span', { class: 'ga-sr' }, 'Show the '), 'Overlay');
    else { popWords.textContent = 'Overlay'; parts.pop.setAttribute('aria-label', popSays); }
    parts.pop.title = popSays;
  }
  const runBtns = el('div', { class: 'ga-runbtns' }, parts.share || null, parts.pop || null, parts.view || null);
  const line = el('div', { class: 'ga-line' }, where, parts.nums, endNums, profit,
    el('div', { class: 'ga-btns' }, runBtns, icons.length ? el('span', { class: 'ga-rule', 'aria-hidden': 'true' }) : null, ...icons));
  const needs = el('div', { class: 'ga-needs' }, parts.steps, ...(parts.lines || []));
  const pane = (id, title, small) => {
    const body = el('div', { class: 'ga-scroll' });
    const sec = el('section', { class: 'ga-pane', id }, el('div', { class: 'ga-ph' }, el('h3', {}, title), small), body);
    return { sec, body };
  };
  const dropsSmall = el('small', {});
  const total = el('small', { id: 'ga-total' }), sold = el('small', { id: 'ga-sold', hidden: '' });
  const drops = pane('ga-drops', 'Drops here', dropsSmall);
  if (parts.cls) dropsSmall.before(parts.cls);
  if (parts.dropAsk) drops.body.before(parts.dropAsk);   // what the shared drop rates take from a run, until Got it
  // Drops here folds to one row under What you picked up (2026-12-11): folded the first time, kept on the device. Folded, the row
  // says the monster, how many of its drops were seen and shows its three priciest drops, and What you picked up has the width
  let dropsOpen = kept('grind.dropsOpen') === '1';
  const peek = el('span', { class: 'ga-peek', id: 'ga-peek' }), peeks = new Map();
  const dFold = el('button', { type: 'button', class: 'ga-fold', id: 'ga-dropsfold', 'aria-expanded': String(dropsOpen), onclick: () => { dropsOpen = !dropsOpen; kept('grind.dropsOpen', dropsOpen ? '1' : '0'); shutDrops(); fit(); } }, el('span', {}, 'Drops here'), peek);
  drops.sec.querySelector('h3').replaceChildren(dFold);
  const picked = pane('ga-picked', 'What you picked up', el('span', {}, total, sold));
  const wentSmall = el('small', {}), went = pane('ga-went', 'How it went', wentSmall);
  went.sec.hidden = true;
  const lem = el('div', { class: 'ga-lem', role: 'img' }), lemHow = el('p', { class: 'ga-lemhow', id: 'ga-lemhow' }), wentRows = el('div', { class: 'k-rows' });
  went.body.append(lem, lemHow, wentRows);
  // an empty list says why, with the switch right there while Count my loot is off
  const noSay = el('p', { class: 'g-note' }), lootBtn = el('button', { type: 'button', class: 'k-btn', id: 'ga-lootbtn', hidden: '', onclick: () => parts.onLoot() }, 'Count my loot');
  const noLoot = el('div', { class: 'ga-noloot', hidden: '' }, noSay, lootBtn);
  picked.body.append(parts.loot, noLoot);
  const panes = el('div', { class: 'ga-panes', id: 'ga-panes' }, drops.sec, went.sec, picked.sec);
  function shutDrops() {
    dFold.setAttribute('aria-expanded', String(dropsOpen));
    drops.sec.classList.toggle('shut', !dropsOpen); panes.classList.toggle('shut', !dropsOpen && !drops.sec.hidden);
  }
  const back = el('button', { type: 'button', class: 'linkish', id: 'ga-back', onclick: () => open(null) }, 'Back');
  const holder = el('div', { class: 'ga-holder' });
  const moreView = el('div', { class: 'ga-moreview', id: 'ga-moreview', hidden: '' }, back, holder);
  const btns = {};
  // a block with a button of its own (Settings' gear) has no word in More
  for (const m of more) if (m.btn) { btns[m.key] = m.btn; m.btn.setAttribute('aria-pressed', 'false'); }
  const moreRow = el('nav', { class: 'ga-more', id: 'ga-more', 'aria-label': 'More' }, ...more.filter(m => !m.btn).map(m => btns[m.key] =el('button', { type: 'button', class: 'linkish', 'data-key': m.key, 'aria-expanded': 'false', onclick: () => open(openKey === m.key ? null : m.key) }, m.label)));
  const credit = el('div', { class: 'ga-credit', hidden: '' });
  const print = el('div', { class: 'ga-print' }, credit, parts.foot || null);
  const win = el('section', { class: 'ga-win', id: 'ga-win' }, strip, line, chat ? chat.strip : null, needs, partySec, panes, moreView, moreRow, print);
  const home = new Map(more.map(m => [m.key, { parent: m.el.parentNode, next: m.el.nextSibling }]));

  let openKey = null, last = null, endId = null;
  const inBrowser = () => !document.body.classList.contains('in-app');
  // in More a block's fold head is only its title: nothing to fold
  const headOff = (m, on) => { const h = m.el.querySelector(':scope > .g-foldhead'); if (h) h.disabled = on; };
  function open(key) {
    if (openKey && openKey !== key) { const m = more.find(x => x.key === openKey), h = home.get(openKey); headOff(m, false); if (h && h.parent) h.parent.insertBefore(m.el, h.next && h.next.parentNode === h.parent ? h.next : null); }
    openKey = key || null;
    for (const m of more) btns[m.key].setAttribute(m.btn ? 'aria-pressed' : 'aria-expanded', String(m.key === openKey));
    const m = more.find(x => x.key === openKey);
    if (m) { holder.replaceChildren(m.el); headOff(m, true); if (m.show) m.show(); }
    moreView.hidden = !m; win.classList.toggle('more', !!m);   // a block from More has the room: the lines that need you come back with the panes
    if (last) update(last, true);
  }

  // a monster's drops as a clean table (GrindNow.table, 2026-12-11): the bare picture, the short name with its For you tag, then Got
  // this run (lime once picked up, a dim 0 before), and NPC and FM for one (FM links to Cozy)
  let dropOpen = null;   // an item opened to its rate map by map: { mob, id }
  const goDrop = (item, to) => { dropOpen = item; if (last) drawDrops(last); drops.body.scrollTop = 0; const b = drops.body.querySelector(to); if (b) b.focus({ preventScroll: true }); };
  const dropTable = (mob, rows, X) => N.table({ el, fmtK: K }, X ? ['Got', 'Rate', 'NPC', 'FM'] : ['Got', 'NPC', 'FM'], rows.map(r => ({ id: r.id, src: pic(r.id), name: r.short, got: r.n, npc: r.npcEach,
    rate: X && X.cell(mob, r.id), open: X ? () => goDrop({ mob, id: r.id }, '.dr-back') : null,
    fm: r.cozy || r.fm ? r.price : null, cozy: r.cozy, tag: r.fresh ? el('span', { class: 'k-tag dr-new' }, 'new') : r.you ? el('span', { class: 'k-tag y' }, 'For you') : null, sub: r.about })));
  // a monster's picture: the first frame of its walking sheet, shrunk to fit its box
  const spriteOf = id => (mobPic && mobPic(id)) || null;
  const face = m => {
    const box = el('span', { class: 'ga-mpic', 'aria-hidden': 'true' }), s = spriteOf(m.id);
    if (s) box.append(el('i', { style: 'width:' + s[0] + 'px;height:' + s[1] + 'px;background-image:url(sprites/mobs/' + m.id + '.png);transform:translate(-50%,-50%) scale(' + Math.min(1, 56 / s[0], 44 / s[1]).toFixed(3) + ')' }));
    return box;
  };
  const headOf = m => el('h4', { class: 'ga-mob', 'data-mob': m.id }, face(m), el('b', {}, m.name),
    el('span', { class: 'g-mobs' }, 'Lv ' + m.level + ' · ' + fmt(m.exp) + ' EXP · ' + m.count + ' here'));
  // one monster's drops at a time: its chip at the top picks it (the most numerous one to start)
  let mobSel = null;
  const pickMob = (id, top) => { mobSel = id;
    for (const c of drops.body.querySelectorAll('.ga-mchip')) c.setAttribute('aria-pressed', String(c.dataset.mob === String(id)));
    for (const g of drops.body.querySelectorAll('.ga-group')) g.hidden = g.dataset.mob !== String(id);
    peek.replaceChildren(...(peeks.get(String(id)) || []));
    if (top) drops.body.scrollTop = 0; };
  // the monster walking in the strip picks its drops too (through its chip, so one monster alone does nothing)
  strip.addEventListener('click', e => { const w = e.target.closest('.g-walker'), c = w && drops.body.querySelector('.ga-mchip[data-mob="' + w.dataset.mob + '"]'); if (c) c.click(); });

  const drawn = {};
  const changed = (part, ...now) => { const k = JSON.stringify(now); if (drawn[part] === k) return false; drawn[part] = k; return true; };
  function drawDrops(x) {
    const mobs = x.mobs || [], caught = x.log && x.log.rows ? new Map(x.log.rows.map(r => [r.id, r.count])) : null;
    const L = x.D ? N.dropList(mobs.map(m => m.id), x.D, x.cls, x.level, caught) : null;
    const X = x.rates || null;
    if (dropOpen && !(X && mobs.some(m => m.id === dropOpen.mob))) dropOpen = null;
    if (!changed('drops', dropOpen, X && X.key, mobs, L, x.D && x.D.date, mobs.map(m => !!spriteOf(m.id)))) return L;
    if (dropOpen) { const { mob, id } = dropOpen; drops.body.replaceChildren(X.view(mob, id, () => goDrop(null, '.ga-group:not([hidden]) [data-item="' + id + '"] button'))); return L; }
    const top = drops.body.scrollTop;
    peeks.clear();
    // with more than one monster here, all of them are named at the top, so the second one isn't hidden under the first's drops
    drops.body.replaceChildren(...(mobs.length > 1 ? [el('div', { class: 'ga-mobrow' }, ...mobs.map(m => el('button', { type: 'button', class: 'ga-mchip', 'data-mob': m.id, onclick: () => pickMob(m.id, true) }, face(m), el('span', {}, m.name))))] : []),
      ...(L && !L.any && mobs.length ? [el('p', { class: 'g-nline ga-none' }, 'No drops logged for these monsters yet.')] : []),
      ...mobs.map((m, i) => { const g = L && L.groups[i], rows = g ? g.rows.concat(X ? X.extra(m.id, caught) : []) : [];
        // while the pickup lines count, how many of its drops this run has picked up (2026-12-01: what it still owes you)
        const seen = caught && rows.length ? el('p', { class: 'g-nline ga-seen' }, rows.filter(r => r.n > 0).length + ' of ' + rows.length + ' drops seen') : null;
        const best = [...rows].sort((a, b) => (b.price || 0) - (a.price || 0)).slice(0, 3).map(r => pic(r.id)).filter(Boolean);
        peeks.set(String(m.id), [el('span', {}, m.name + ' · ' + (seen ? seen.textContent.replace(/ drops seen$/, ' seen') : rows.length + ' drops')),
          ...best.map(src => el('img', { src, alt: '' })), rows.length > 3 ? el('span', {}, '+' + (rows.length - 3)) : null].filter(Boolean));
        return el('div', { class: 'ga-group', 'data-mob': m.id }, headOf(m), seen, rows.length ? dropTable(m.id, rows, X) : L && L.any ? el('p', { class: 'g-nline' }, 'No drops logged for this one yet.') : null, X && rows.length ? el('p', { class: 'g-nline dr-foot' }, X.foot(m.id)) : null); }));
    pickMob(mobs.some(m => m.id === mobSel) ? mobSel : mobs.length ? mobs[0].id : null);
    drops.body.scrollTop = top;
    dropsSmall.textContent = mobs.length > 1 ? mobs.length + ' monsters' : '';
    const date = x.D && new Date(x.D.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    credit.replaceChildren(...(L && L.any ? [el('p', { class: 'g-note' }, (L.anyCozy ? 'Prices from ' : 'No FM prices here yet.'),
      L.anyCozy ? [el('a', { href: 'https://cozy.markets/', target: '_blank', rel: 'noopener' }, 'Cozy Markets'), ', ' + date + '.' + (L.anyGearCozy ? ' Gear varies by stats.' : '')] : null)] : []));
    return L;
  }

  // How it went: the Lemon rating, then one row each (name, one quiet line, right aligned number)
  function drawWent(E) {
    if (!changed('went', E.id, E.rows, E.lemons, E.lemon, E.how)) return;
    lemHow.textContent = E.how || ''; lemHow.title = E.howTip || '';   // where the Lemons came from, the EXP steps in the hover
    lem.replaceChildren(...[0, 1, 2, 3, 4].map(i => el('img', { src: E.lemon || '', alt: '', class: i >= E.lemons ? 'off' : '' })), el('span', { class: 'ga-lemt' }, E.title));
    lem.setAttribute('aria-label', E.title);
    wentRows.replaceChildren(...E.rows.map(r => el('div', { class: 'k-row' }, el('span', { class: 'g-nnm' }, el('span', { class: 'g-nl' }, r.label), r.sub ? el('small', {}, r.sub) : null),
      el('span', { class: 'g-nv' + (r.tone ? ' ' + r.tone : '') }, r.value))));
  }

  function update(x, force) {
    last = x;
    if (force) for (const k of Object.keys(drawn)) delete drawn[k];
    const E = x.ended || null, done = !!E;
    // a saved run opened (from Your runs, or See the summary in the pop-out) takes the window back from whatever More had open
    if (done && E.id !== endId) { endId = E.id; if (openKey) return open(null); } else if (!done) endId = null;
    win.classList.toggle('ended', !!E); win.classList.toggle('done', done);
    // a block from More closes with Back, naming the run only while there is one
    const backSays = done || (!E && (x.session || x.sharing)) ? 'Back to this run' : 'Back';
    if (back.textContent !== backSays) back.textContent = backSays;
    strip.classList.toggle('still', !!E);
    endNums.hidden = !done;
    if (done) { if (endBig.textContent !== E.expHr) endBig.textContent = E.expHr; if (endSmall.textContent !== E.small) endSmall.textContent = E.small; setProfit(E.profit, E.tone); if (len.textContent !== E.len) len.textContent = E.len; drawWent(E); }
    else if (!x.session) setProfit('', '');
    if (E || !x.session) partyNow = null;
    drawParty();
    if (lbl && done && lbl.textContent !== E.head) lbl.textContent = E.head;
    const going = !!(x.session || x.sharing), live = !x.noMap && going;
    const L = live && !done ? drawDrops(x) : null;
    // the lists stay with no map known, so What you picked up is never gone: Drops here asks for the map
    const ask = going && !!x.noMap && !done;
    if (ask && changed('drops', 'ask')) { drops.body.replaceChildren(el('p', { class: 'g-nline ga-none' }, 'Pick your map above to see what drops here.')); dropsSmall.textContent = ''; peeks.clear(); peek.replaceChildren(el('span', {}, 'Pick your map to see them')); }
    drops.sec.hidden = done; went.sec.hidden = !done;
    shutDrops();
    sold.hidden = !done; if (done && sold.textContent !== E.sold) sold.textContent = E.sold;
    total.hidden = done;
    panes.hidden = !(live || done || ask) || !!openKey;
    credit.hidden = panes.hidden || !(L && L.any);
    print.hidden = credit.hidden && !parts.foot;
    noLoot.hidden = !parts.loot.hidden;
    const off = x.lootOn === false;
    const say = off ? 'Count my loot lists what you pick up, as you pick it up.' : 'Nothing picked up yet.';
    if (noSay.textContent !== say) noSay.textContent = say;
    lootBtn.hidden = !off;
    drawTotal();
    for (const m of more) btns[m.key].hidden = !!m.el.hidden && m.key !== openKey;
    fit();
  }

  function setProfit(v, tone) {
    profit.hidden = !v;
    if (profBig.textContent !== v) profBig.textContent = v;
    const c = 'g-gbig' + (tone ? ' ' + tone : '');
    if (profBig.className !== c) profBig.className = c;
  }
  // grind.js's live numbers for the bar, each frame: the run's length and Profit an hour (empty with no run)
  // the total, and the same an hour once the run is 5 minutes old (2026-12-01: maps compare by drops too)
  let mins = 0;
  function drawTotal() {
    const v = last && last.total, t = v != null ? K(v) + (v > 0 && mins >= 5 ? ' · ' + K(v * 60 / mins) + ' an hour' : '') : '';
    if (total.textContent !== t) total.textContent = t;
  }
  function live(v) {
    if (last && last.ended) return;   // an ended run keeps its own length and profit
    mins = v.mins || 0; drawTotal();
    if (len.textContent !== v.len) len.textContent = v.len;
    setProfit(v.profit, v.tone);
    partyNow = v.party || null; drawParty();
  }
  function drawParty() {
    const o = partyNow, was = partySec.hidden;
    partySec.hidden = !o || !!openKey;
    if (was !== partySec.hidden) fit();
    if (!o) return;
    pFold.setAttribute('aria-expanded', String(partyOpen)); pBody.hidden = !partyOpen;
    put(pHead, partyOpen ? o.head : o.folded);
    if (changed('party', o.nums)) pNums.replaceChildren(...o.nums.map(n => el('div', { class: 'ga-k' }, el('b', { class: n.tone || '' }, n.v), el('small', {}, n.label))));
  }

  // the window fills what the app leaves under the tabs: its height is the view's less everything else on the page, but never so
  // little that a list drops under FLOOR (then the page scrolls)
  function fit() {
    if (!win.isConnected) return;
    // in a browser a block from More is a normal part of the page: no height of its own, so it never scrolls inside a strip
    if (openKey && inBrowser()) { if (win.style.height) win.style.height = ''; return; }
    // measured around the window, never by shrinking it, so a pane's scroll is never reset
    const r = win.getBoundingClientRect(), b = document.body.getBoundingClientRect(), mb = parseFloat(getComputedStyle(document.body).marginBottom) || 0;
    let h = Math.max(320, Math.floor(innerHeight - (r.top + scrollY) - (b.bottom - r.bottom) - mb));
    // the lists grow and shrink with the window one for one (two stacked ones share it): what the window needs so the shortest has FLOOR
    const lists = panes.hidden ? [] : [...panes.querySelectorAll('.ga-pane:not([hidden]):not(.shut) .ga-scroll')];
    if (lists.length) {
      const stacked = lists.length > 1 && new Set(lists.map(e => Math.round(e.getBoundingClientRect().left))).size === 1;
      const short = Math.min(...lists.map(e => e.getBoundingClientRect().height));
      h = Math.max(h, Math.ceil(r.height + (FLOOR - short) * (stacked ? lists.length : 1)));
    }
    h += 'px';
    if (win.style.height !== h) win.style.height = h;
  }
  addEventListener('resize', fit);
  // and again whenever something around it changes size (a line that comes up, the foot wrapping): the window's own new height
  // measures the same, so this settles at once
  if (window.ResizeObserver) new ResizeObserver(() => fit()).observe(document.body);
  return { el: win, update, live, open, dropsShow: () => dropsOpen && drops.body.getClientRects().length > 0, opened: () => openKey, fit };
}

window.GrindAppView = { build };
})();
