// Settings for the Grind panel: one panel, opened by ⚙ Settings on the panel's top strip. Shared code: on the site it sits
// under the panel inside the pop-out (grind-overlay.js grows the window to fit it and shrinks it back); the Windows app
// opens the same panel in its own small window and adds its own rows (o.app). It keeps no state of its own: grind.js owns
// the layout, Count my loot, the map, who is signed in, See-through, Size and the app's two switches, and hands them in
// through update(), so Settings and the page always agree. Approved look: .superpowers/brainstorm/132005-1793697090/content/overlay-settings.html
// window.GrindSettings = { build(o), picture(layout), updateLine(r) } -> build: { el, update({ layout, loot, byPerson, user, see, scale, onTop, pass }) };
//   picture: the little SVG of a layout (⇆ Layout's row on the panel uses them too)
//   updateLine: the app's update check in words (the main window's version line)
//   o = { el, app, layouts, onLayout(l), onLoot(on), onByPerson(on), onShareDrops(on), onRemoveDrops() -> a promise, onSignIn(), onSignOut(), onProfile(), onFull() (the app: its big window),
//         links: { builds }, onClose(), onReport() or null, onSee(v), onSize(scale), onTop(on), onPass(on), chat }; user { name, avatar }
//   chat (the app's Maple Chat, else null): { onRemove() -> a promise, credits(el) -> the credits line }, the Remove Chat files row
//   or null. With o.app (the app's bridge): See-through (25 to 100%), Size (60 to 160% by 10), Always on top of the game
//   and Clicks pass through to the game. This map is on the page (Rimmah, 2026-11-04)
(function () {
'use strict';

// a little picture of each layout as the panel draws it: [x, y, width, height, corner, what it is]. e is EXP an hour, l a
// timer tile, and nothing is the top strip's bits and the little columns
const PICS = {
  // the top strip across, EXP an hour with the four columns under it on the left, the timers stacked on the right
  tile: [[2, 3, 24, 3, 1], [48, 3, 14, 3, 1], [2, 8, 42, 11, 2, 'e'], [2, 21, 9, 11, 2], [13, 21, 9, 11, 2], [24, 21, 9, 11, 2], [35, 21, 9, 11, 2], [46, 8, 16, 11, 2, 'l'], [46, 21, 16, 11, 2, 'l']],
  // the slim line: the light, EXP an hour, Level in and Mesos an hour, the timers, the arrow at the right end
  bar: [[2, 16, 4, 4, 2], [8, 13, 14, 10, 2, 'e'], [24, 15, 9, 6, 1], [35, 15, 9, 6, 1], [46, 14, 6, 8, 2, 'l'], [53, 14, 6, 8, 2, 'l'], [60, 16, 3, 4, 1]],
  // stacked down the side: the top strip, EXP an hour, the timers, the numbers as rows
  column: [[22, 1, 20, 2, 1], [22, 4, 20, 7, 2, 'e'], [22, 12, 20, 5, 1, 'l'], [22, 18, 20, 5, 1, 'l'], [22, 24, 20, 2, 1], [22, 27, 20, 2, 1], [22, 30, 20, 2, 1], [22, 33, 20, 2, 1]],
};
const NS = 'http://www.w3.org/2000/svg';
function picture(l) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 36'); svg.setAttribute('aria-hidden', 'true');
  for (const [x, y, width, height, rx, what] of PICS[l] || []) {
    const r = document.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({ x, y, width, height, rx })) r.setAttribute(k, v);
    if (what) r.setAttribute('class', what);
    svg.append(r);
  }
  return svg;
}
const nameOf = l => l === 'bar' ? 'Line' : l.charAt(0).toUpperCase() + l.slice(1);   // Bar became the slim line (2026-12-17), kept as bar
// the app's update check, in words
function updateLine(r) {
  const v = r && r.version ? 'Version ' + r.version : 'A new version';
  switch (r && r.state) {
    case 'latest': return 'Up to date, checks each time it starts';
    case 'available': return v + ' is downloading';
    case 'ready': return v + ' is ready, it installs when you close the app';
    case 'dev': return 'Not an installed copy, updates are off';
    default: return "Couldn't check for updates";
  }
}

function build(o) {
  const el = o.el, app = o.app || null;
  const btn = (label, onclick, cls) => el('button', { type: 'button', class: 'g-set-btn k-btn sm' + (cls === 'k' ? ' key k' : cls ? ' ' + cls : ''), onclick }, label);
  const section = (cls, title, ...kids) => el('section', { class: 'g-set-sec ' + cls }, title ? el('h3', {}, title) : null, ...kids);
  const sw = (id, label, onclick) => el('button', { type: 'button', id, class: 'g-set-sw', 'aria-pressed': 'false', 'aria-label': label, onclick });
  const flip = b => b.getAttribute('aria-pressed') !== 'true';

  // Overlay: the layouts as pictures, the one showing pressed
  const pics = o.layouts.map(l => el('button', { type: 'button', class: 'g-set-pic', 'data-l': l, 'aria-pressed': 'false', onclick: () => o.onLayout(l) }, picture(l), nameOf(l)));

  // the app's rows under the pictures: See-through and Size (kept on the device), and the app's two switches
  const A = {};
  const appRows = [];
  if (app) {
    A.see = el('input', { type: 'range', id: 'g-set-see', class: 'g-set-see', min: '25', max: '100', step: '5', value: '100', oninput: () => o.onSee(+A.see.value) });
    A.seeN = el('span', { class: 'g-set-num' }, '100%');
    A.scale = 100;
    A.smaller = el('button', { type: 'button', id: 'g-set-smaller', class: 'g-set-btn g-set-step k-sq', 'aria-label': 'Smaller', onclick: () => o.onSize(Math.max(60, A.scale - 10)) }, '−');
    A.sizeN = el('span', { class: 'g-set-num' }, '100%');
    A.bigger = el('button', { type: 'button', id: 'g-set-bigger', class: 'g-set-btn g-set-step k-sq', 'aria-label': 'Bigger', onclick: () => o.onSize(Math.min(160, A.scale + 10)) }, '+');
    A.top = sw('g-set-top', 'Always on top of the game', () => o.onTop(flip(A.top)));
    A.pass = sw('g-set-pass', 'Clicks pass through to the game', () => o.onPass(flip(A.pass)));
    appRows.push(
      el('div', { class: 'g-set-row' }, el('label', { class: 'g-set-lbl g-set-tight', for: 'g-set-see' }, 'See-through'), A.see, A.seeN),
      el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Size'), A.smaller, A.sizeN, A.bigger),
      el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Always on top of the game'), A.top),
      el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Clicks pass through to the game', el('small', {}, 'Its buttons still take clicks')), A.pass));
  }

  // Tracking: Count my loot, the same switch as the page's Count my loot button. This map stays on the page only (Rimmah,
  // 2026-11-04: not needed here)
  const loot = el('button', { type: 'button', id: 'g-set-loot', class: 'g-set-sw', 'aria-pressed': 'false', 'aria-label': 'Count my loot',
    onclick: () => o.onLoot(loot.getAttribute('aria-pressed') !== 'true') });

  // Party by person (spec 2026-12-13-by-person): one row a member in the Party section. Off, no rows and the party readers rest
  const byPerson = el('button', { type: 'button', id: 'g-set-person', class: 'g-set-sw', 'aria-pressed': 'false', 'aria-label': 'Party by person',
    onclick: () => o.onByPerson(byPerson.getAttribute('aria-pressed') !== 'true') });

  // Playful lines (the light's little cheers, as the Overlay's)
  const playful = sw('g-set-playful', 'Playful lines', () => o.onPlayful(flip(playful)));

  // Share my drops (spec 2026-12-18-community-drop-rates): a finished run's kills and pickups go into everyone's drop rates; Remove mine takes them back out
  const shareDrops = sw('g-set-drops', 'Share my drops', () => o.onShareDrops(flip(shareDrops)));
  const dropSay = el('small', {}, 'Your kills and pickups help fill in the drop rates. No names are sent');
  const dropRm = btn('Remove mine', () => { dropRm.disabled = true; Promise.resolve().then(() => o.onRemoveDrops()).then(() => { dropSay.textContent = 'Removed. New runs still count while this is on'; }, e => { dropSay.textContent = /Sign in/.test(e && e.message) ? 'Sign in first, then press Remove mine' : "Couldn't remove them. Try again"; }).then(() => { dropRm.disabled = false; }); });
  dropRm.id = 'g-set-dropsrm';

  // You: who is signed in (the Discord picture, or the name's first letter), then the way to your record and the other tabs
  const who = el('div', { class: 'g-set-row g-set-who' });
  const open = url => () => window.open(url, '_blank');
  function drawYou(user) {
    if (!user) {
      who.replaceChildren(el('span', { class: 'g-set-lbl' }, 'Not signed in. Sessions stay on this device'), btn('Sign in with Discord', () => o.onSignIn()));
      return;
    }
    const letter = (user.name || '?').trim().charAt(0).toUpperCase() || '?';
    const av = el('span', { class: 'g-set-av', 'aria-hidden': 'true' });
    if (user.avatar) av.append(el('img', { src: user.avatar, alt: '', referrerpolicy: 'no-referrer', onerror: () => av.replaceChildren(letter) }));
    else av.append(letter);
    who.replaceChildren(av, el('span', { class: 'g-set-lbl' }, user.name, el('small', {}, 'Signed in with Discord')), btn('Sign out', () => o.onSignOut()));
  }

  // Chat: Remove Chat files frees the space; Get Chat brings them back
  let chatRow = null;
  if (o.chat) {
    const say = el('small', {}, 'Frees the space. Get Chat brings them back');
    const rm = btn('Remove Chat files', () => { rm.disabled = true; Promise.resolve().then(() => o.chat.onRemove()).then(() => { say.textContent = 'Removed. Get Chat brings them back'; }, () => { say.textContent = "Couldn't remove them. Try again"; }).then(() => { rm.disabled = false; }); });
    rm.id = 'g-set-chatrm';
    chatRow = section('g-set-chat', 'Chat', el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Chat files', say), rm),
      o.chat.credits ? el('details', { class: 'gc-credits' }, el('summary', {}, 'Credits'), o.chat.credits(el)) : null);
  }

  // which version this is, the site's (the page's own foot has it) and the app's, so a player can say it (Rimmah, 2026-12-15).
  // The app's update check stays on the main window: grind.js, with updateLine
  const site = document.getElementById('credit-ver'), ver = el('small', { class: 'gc-credits' }, [site && 'Version ' + site.textContent, app && app.version && 'app ' + app.version].filter(Boolean).join(' · '));
  ver.style.margin = 'auto 0 auto auto';
  const root = el('div', { id: 'g-set', class: 'g-set', role: 'dialog', 'aria-label': 'Settings' },
    el('header', { class: 'g-set-h' }, el('h2', {}, 'Settings'),
      el('button', { type: 'button', class: 'g-set-x k-sq', title: 'Close Settings', 'aria-label': 'Close Settings', onclick: () => o.onClose() }, (window.Grind && window.Grind.railIcon && window.Grind.railIcon('close')) || '×')),
    el('div', { class: 'g-set-body' },
      section('g-set-ov', 'Overlay', el('div', { class: 'g-set-pics' }, pics), ...appRows),
      section('g-set-tr', 'Tracking',
        el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Count my loot', el('small', {}, 'Counts your drops and mesos as you pick them up')), loot),
        el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Party by person', el('small', {}, 'Who counts in your EXP split right now')), byPerson),
        el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Playful lines', el('small', {}, 'A little cheer beside the light when you level up, find a new map or fill a stamp.')), playful),
        el('div', { class: 'g-set-row' }, el('span', { class: 'g-set-lbl' }, 'Share my drops', dropSay), dropRm, shareDrops)),
      chatRow,
      section('g-set-you', 'You', who,
        el('div', { class: 'g-set-links' }, btn('Open my profile', () => o.onProfile(), 'k'), btn('Builds ↗', open(o.links.builds)),
          // the app's big window, which waits in the tray while you live in the panel (one panel step 4)
          o.onFull ? btn('Full window', () => o.onFull()) : null))),
    // the foot: the version, and a report goes from here (the pop out used to have a flag of its own), only where the page can send one
    el('footer', { class: 'g-set-foot' }, o.onReport ? el('button', { type: 'button', id: 'g-set-wonky', class: 'g-set-btn k-btn sm', onclick: () => o.onReport() }, 'Report a problem') : null, ver));

  let userKey;   // who You was last drawn for, so a picture isn't fetched again on every update
  function update(s) {
    for (const p of pics) p.setAttribute('aria-pressed', String(p.dataset.l === s.layout));
    loot.setAttribute('aria-pressed', String(!!s.loot));
    byPerson.setAttribute('aria-pressed', String(s.byPerson !== false));
    playful.setAttribute('aria-pressed', String(s.playful !== false));
    shareDrops.setAttribute('aria-pressed', String(s.shareDrops !== false));
    const key = s.user ? s.user.name + '\n' + (s.user.avatar || '') : '';
    if (key !== userKey) { userKey = key; drawYou(s.user); }
    if (app) {
      if (s.see != null) { if (+A.see.value !== s.see) A.see.value = String(s.see); A.seeN.textContent = s.see + '%'; }
      if (s.scale != null) { A.scale = s.scale; A.sizeN.textContent = s.scale + '%'; A.smaller.disabled = s.scale <= 60; A.bigger.disabled = s.scale >= 160; }
      A.top.setAttribute('aria-pressed', String(!!s.onTop));
      A.pass.setAttribute('aria-pressed', String(!!s.pass));
    }
  }
  return { el: root, update };
}

window.GrindSettings = { build, picture, updateLine };
})();
