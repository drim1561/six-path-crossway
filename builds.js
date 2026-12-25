// Builds tab: Classic damage formulas, the mob ranking and the personal guide, plus the tab's UI.
// Formulas are meowdb's Classic ones (meowdb.com/msclassic/formulas/damage), and a class only gets a
// calculator once they reproduce a real stat window from a player of that class (see tests/builds-logic.test.js).
(function () {
'use strict';

/* ---------- Classes ---------- */

// jobMask is the client's reqJob bit: 1 warrior, 2 mage, 4 bowman, 8 thief.
const CLASSES = {
  cleric: { id: 'cleric', name: 'Cleric', family: 'spell', jobMask: 2, job2: 230,
    mainStat: 'int', reqStat: 'luk', weaponSlot: 'Wand', weapons: ['Wand', 'Staff'], attack: 2301004, attack1: 2001003, element: 'H',
    fields: ['level', 'str', 'dex', 'int', 'luk', 'magic', 'acc'],
    skills: [2301004, 2301001, 2301002, 2301003, 2300000, 2301000],
    // Holy Arrow is usually maxed by now; MP Eater stays at 1 (monsters near this level have too little MP).
    skillOrder: [[2301004, 30], [2301001, 30], [2301002, 20], [2301003, 20], [2301000, 20]] },
  assassin: { id: 'assassin', name: 'Assassin', family: 'claw', jobMask: 8, job2: 410,
    mainStat: 'luk', reqStat: 'dex', weaponSlot: 'Claw', weapons: ['Claw'], attack: 4001003, attack1: 4001003, mastery: 4100000,
    fields: ['level', 'str', 'dex', 'int', 'luk', 'atk', 'acc', 'crit'],
    skills: [4001003, 4100000, 4100001, 4100002, 4101000, 4101001, 4101002],
    // Claw Booster's speed is the same at level 1, so its points come last.
    skillOrder: [[4100000, 20], [4100001, 30], [4100002, 3], [4101001, 20], [4101002, 30], [4101000, 20]] },
  // Warriors: Power Strike stays the attack in 2nd job. Mastery, booster and final attack follow the weapon type.
  fighter: { id: 'fighter', name: 'Fighter', family: 'phys', jobMask: 1, job2: 110, mainStat: 'str', reqStat: 'dex',
    weapons: ['Two-handed Sword', 'One-Handed Sword', 'Two-handed Axe', 'One-Handed Axe'], attack: 1001001, attack1: 1001001,
    mastery: { 'One-Handed Sword': 1100000, 'Two-handed Sword': 1100000, 'One-Handed Axe': 1100001, 'Two-handed Axe': 1100001 },
    byType: { sword: [1100000, 1101002, 1101000], axe: [1100001, 1101003, 1101001] }, typeOf: slot => /Axe/.test(slot) ? 'axe' : 'sword',
    skillOrder: [['M', 20], ['B', 20], ['F', 30], [1101004, 30], [1101005, 20]] },
  page: { id: 'page', name: 'Page', family: 'phys', jobMask: 1, job2: 120, mainStat: 'str', reqStat: 'dex',
    weapons: ['Two-handed Blunt Weapon', 'One-Handed Sword', 'Two-handed Sword', 'One-Handed Blunt Weapon'], attack: 1001001, attack1: 1001001,
    mastery: { 'One-Handed Sword': 1200000, 'Two-handed Sword': 1200000, 'One-Handed Blunt Weapon': 1200001, 'Two-handed Blunt Weapon': 1200001 },
    byType: { sword: [1200000, 1201002, 1201000], blunt: [1200001, 1201003, 1201001] }, typeOf: slot => /Blunt/.test(slot) ? 'blunt' : 'sword',
    skillOrder: [['M', 20], ['B', 20], ['F', 30], [1201004, 20], [1201005, 20]] },
  spearman: { id: 'spearman', name: 'Spearman', family: 'phys', jobMask: 1, job2: 130, mainStat: 'str', reqStat: 'dex',
    weapons: ['Polearm', 'Spear'], attack: 1001001, attack1: 1001001, mastery: { Spear: 1300000, Polearm: 1300001 },
    byType: { spear: [1300000, 1301002, 1301000], polearm: [1300001, 1301003, 1301001] }, typeOf: slot => slot === 'Spear' ? 'spear' : 'polearm',
    skillOrder: [['M', 20], ['B', 20], ['F', 30], [1301004, 20], [1301005, 20]] },
  fpwizard: { id: 'fpwizard', name: 'Fire/Poison Wizard', family: 'spell', jobMask: 2, job2: 210, mainStat: 'int', reqStat: 'luk',
    weapons: ['Wand', 'Staff'], weaponSlot: 'Wand', attack: 2101003, attack1: 2001003, element: 'F',
    skillOrder: [[2101003, 30], [2101001, 20], [2100000, 1], [2101000, 20], [2101004, 30], [2101002, 20]] },
  ilwizard: { id: 'ilwizard', name: 'Ice/Lightning Wizard', family: 'spell', jobMask: 2, job2: 220, mainStat: 'int', reqStat: 'luk',
    weapons: ['Wand', 'Staff'], weaponSlot: 'Wand', attack: 2201003, attack1: 2001003, element: 'I',
    // the 2nd job attacks a build may lead with: Cold Beam, or Thunder Bolt with no points in Cold Beam (Bolt first)
    attacks: [2201003, 2201004],
    skillOrder: [[2201003, 30], [2201004, 30], [2201001, 20], [2201000, 20], [2200000, 1], [2201002, 20]] },
  hunter: { id: 'hunter', name: 'Hunter', family: 'phys', jobMask: 4, job2: 310, mainStat: 'dex', reqStat: 'str',
    weapons: ['Bow'], attack: 3001002, attack1: 3001002, mastery: { Bow: 3100000 },
    skillOrder: [[3100000, 20], [3101001, 20], [3101003, 20], [3100001, 30], [3101000, 30], [3101004, 30]] },
  crossbowman: { id: 'crossbowman', name: 'Crossbowman', family: 'phys', jobMask: 4, job2: 320, mainStat: 'dex', reqStat: 'str',
    weapons: ['Crossbow'], attack: 3001002, attack1: 3001002, mastery: { Crossbow: 3200000 },
    skillOrder: [[3200000, 20], [3201001, 20], [3201003, 20], [3200001, 30], [3201000, 30], [3201004, 30]] },
  bandit: { id: 'bandit', name: 'Bandit', family: 'phys', jobMask: 8, job2: 420, mainStat: 'luk', reqStat: 'dex', secBoth: true,
    weapons: ['Dagger'], attack: 4201003, attack1: 4001002, mastery: { Dagger: 4200000 },
    skillOrder: [[4200000, 20], [4201000, 20], [4201003, 30], [4201001, 20], [4200001, 20], [4201002, 1]] },
};
// The four 1st jobs: when they start, who advances them, the 2nd job paths, and the 1st job skill order (my call;
// a thief's depends on where they're heading). Targets cap at each skill's max.
const BRANCHES = {
  warrior: { id: 'warrior', name: 'Warrior', job1: 100, advance: 10, npc: 'Dances with Balrog in Perion', paths: ['fighter', 'page', 'spearman'],
    skillOrder: [[1001001, 1], [1001002, 1], [1001001, 20], [1000002, 15], [1000000, 3], [1000001, 15], [1001002, 20], [1001000, 20]] },
  magician: { id: 'magician', name: 'Magician', job1: 200, advance: 10, npc: 'Grendel the Really Old in Ellinia', paths: ['fpwizard', 'ilwizard', 'cleric'],
    skillOrder: [[2001002, 1], [2001003, 20], [2001000, 20], [2000000, 15], [2000001, 10], [2001001, 20]] },
  bowman: { id: 'bowman', name: 'Bowman', job1: 300, advance: 10, npc: 'Athena Pierce in Henesys', paths: ['hunter', 'crossbowman'],
    skillOrder: [[3001001, 1], [3001002, 20], [3000001, 20], [3000000, 20], [3001000, 20], [3001001, 20]] },
  thief: { id: 'thief', name: 'Thief', job1: 400, advance: 10, npc: 'the Dark Lord in Kerning City', paths: ['assassin', 'bandit'],
    skillOrder: [[4001003, 20], [4000000, 20], [4000001, 8], [4001001, 1]],
    byPath: { bandit: [[4001002, 20], [4000000, 20], [4001001, 1], [4000001, 8]] } },
};
// Community roads (2026-11-10): the roads the community's guides wrote down, per class, in the order a card list shows them. order2 is the
// 2nd job order (M, B and F are a warrior's weapon type, as skillOrder writes them); reset says an SP Reset Scroll at that level puts every
// 2nd job point back down reset.order2. early and order1 play the 1st job another way (a Bandit's claw), aim says what a guide saves.
// The Discord guides have no link (a visitor can't open the server without joining), so they carry a place line only. A step that
// raises a prerequisite (MP Eater 3 before Meditation, Mastery 5 before Booster) is written out so each order reads in game order.
const WIKI = 'https://meowdb.com/msclassic/forum/guides/';
const SP_GUIDE = { title: 'Cleric SP Guide', place: 'Pinned in the Classic World Discord' };
const FAQ = { title: 'Bowman FAQ', link: 'https://docs.google.com/document/d/e/2PACX-1vTN014YxKEIWW93XAFKQHjbzFd6LRjYUfq49t9MPRiLrbZCYbiqXpkO8ZGPHRfj8shlf-kXTEiq2pM2/pub', place: 'The Bowman FAQ on Google Docs' };
const NEOLAKIA = { by: 'Neolakia', title: 'Complete Warrior Progression Guide', link: WIKI + 'Neolakia/complete-warrior-1-30-progression-guide', place: "Neolakia's guide on meowdb" };
const MRSHINY = { by: 'MrShiny', title: 'Bandit guide', link: 'https://shinybanditguide.pages.dev/', place: "MrShiny's guide site" };
const QCHAOS = { by: 'Qchaos', title: 'wizard guide', place: "In the Classic World Discord's guide threads" };
const ROADS = {
  cleric: [
    { id: 'teleport', name: 'Teleport first', guides: [SP_GUIDE], aim: 'hours',
      order2: [[2300000, 1], [2301001, 1], [2301000, 20], [2301004, 30], [2301001, 30], [2301002, 20], [2301003, 20], [2300000, 20]] },
    { id: 'heal', name: 'Heal first', guides: [SP_GUIDE], aim: 'hours',
      order2: [[2300000, 1], [2301001, 30], [2301000, 20], [2301004, 30], [2301002, 20], [2301003, 20], [2300000, 20]] },
    { id: 'arrow', name: 'Holy Arrow first', guides: [{ by: 'Rimmah', title: "Rimmah's road", place: 'From the Cleric who runs this site' }], aim: 'hours', from: "Rimmah's road",
      order2: [[2300000, 1], [2301004, 30], [2301001, 5], [2301000, 20], [2301001, 30], [2301002, 20], [2301003, 20]] },
    { id: 'meso', name: 'Meso saver', aim: 'mesos', note: "Aims to save mesos: Heal and MP Eater cut potions, which our numbers don't count.",
      guides: [{ by: 'Grummash', title: 'Cleric Meso Management Guide', link: WIKI + 'Grummash/cleric-meso-management-guide', place: "Grummash's guide on meowdb" }],
      order2: [[2300000, 1], [2301000, 1], [2301001, 5], [2301002, 5], [2301003, 1], [2300000, 10]],
      reset: { at: 38, order2: [[2300000, 1], [2301000, 1], [2301001, 2], [2301004, 21], [2301001, 5], [2301002, 5], [2301003, 1], [2300000, 20], [2301001, 7],
        [2301004, 30], [2301001, 15], [2301003, 20], [2301002, 20], [2301001, 30], [2301000, 20]] } }],
  ilwizard: [
    { id: 'beam', name: 'Beam first', aim: 'hours', guides: [{ by: 'Polly', title: 'I/L build', link: 'https://meowdb.com/msclassic/character-builder/gNpM60Rowd', place: "Polly's build on meowdb" }],
      order2: [[2201004, 1], [2201003, 30], [2201004, 30], [2200000, 3], [2201000, 20], [2201001, 20], [2200000, 20], [2201002, 1]] },
    { id: 'qchaos', name: 'Beam, then Teleport', aim: 'hours', guides: [QCHAOS],
      order2: [[2201001, 1], [2200000, 1], [2201003, 30], [2201001, 20], [2200000, 3], [2201000, 20], [2200000, 20], [2201004, 30], [2201002, 1]] }],
  fpwizard: [
    { id: 'qchaos', name: 'Fire Arrow, then Teleport', aim: 'hours', guides: [QCHAOS],
      order2: [[2101001, 1], [2100000, 1], [2101003, 30], [2101001, 20], [2100000, 3], [2101000, 20], [2100000, 20], [2101004, 30], [2101002, 1]] }],
  hunter: [
    { id: 'bomb', name: 'Mastery, then Arrow Bomb', aim: 'hours',
      guides: [FAQ, { by: 'Kiwi', title: "Simple Bowman's Guide", link: WIKI + 'Kiwi/simple-bowmans-guide', place: "Kiwi's guide on meowdb" }],
      order2: [[3101004, 1], [3100000, 5], [3101001, 1], [3100000, 20], [3101001, 5], [3101003, 1], [3100001, 1], [3101004, 30], [3100001, 20], [3101003, 7],
        [3101000, 30], [3101003, 11], [3101001, 10]] },
    { id: 'judge', name: 'Mastery, then Judgement', aim: 'hours', guides: [{ by: 'Cyhlen', title: 'Hunter guide', place: "In the Classic World Discord's guide threads" }],
      order2: [[3100000, 20], [3100001, 20], [3101000, 30], [3101001, 10], [3101003, 11], [3101004, 30]] }],
  crossbowman: [
    { id: 'iron', name: 'Mastery, then Iron Arrow', aim: 'hours', guides: [FAQ],
      order2: [[3201004, 1], [3200000, 5], [3201001, 1], [3200000, 20], [3201001, 5], [3201003, 1], [3200001, 1], [3201004, 30], [3200001, 20], [3201003, 11],
        [3201001, 10], [3201000, 30]] }],
  fighter: [
    { id: 'neolakia', name: 'Mastery, then Rush', aim: 'hours', guides: [NEOLAKIA],
      order2: [['M', 5], ['B', 1], ['F', 1], ['M', 20], [1101004, 1], [1101005, 20], ['F', 30], [1101004, 30], ['B', 20]] }],
  page: [
    { id: 'neolakia', name: 'Mastery, then Rush', aim: 'hours', guides: [NEOLAKIA],
      order2: [['M', 5], ['B', 1], ['F', 1], ['M', 20], [1201004, 1], [1201005, 20], ['F', 30], ['B', 20], [1201004, 30]] }],
  spearman: [
    { id: 'neolakia', name: 'Mastery, then Rush', aim: 'hours', guides: [NEOLAKIA],
      order2: [['M', 5], ['B', 1], ['F', 1], ['M', 20], [1301005, 20], ['F', 30], ['B', 20], [1301004, 30]] }],
  bandit: [
    { id: 'sindit', name: 'Sindit', aim: 'hours', early: 'assassin', order1: BRANCHES.thief.skillOrder, note: "MrShiny's guide resets at 45 instead.",
      guides: [{ by: 'RandomStylez', title: 'Sindit guide', link: 'https://docs.google.com/document/d/e/2PACX-1vR--dHIW3EhK8lQp-3sq7uJ175lh_CZbdk8vJ5gKoNC6uMflRYVenKvnYWcV5MGP9ueijcTairAnbUi/pub', place: "RandomStylez's guide on Google Docs" }, MRSHINY],
      order2: [[4201001, 20], [4200001, 20]],
      reset: { at: 42, order2: [[4201003, 21], [4200000, 15], [4201000, 1], [4201001, 1], [4200000, 20], [4201003, 30], [4201001, 20], [4200001, 20], [4201002, 30]] } },
    { id: 'dstab', name: 'Double Stab', aim: 'hours',
      guides: [{ by: 'Allog', title: 'Path of the Ruffian', link: WIKI + 'Allog/path-of-the-ruffian-guide-to-strength-bandit-8', place: "Allog's guide on meowdb" }, { ...MRSHINY, title: 'Purist build' }],
      order2: [[4200000, 5], [4201000, 1], [4201001, 1], [4200000, 20], [4201003, 30], [4201001, 5], [4201002, 30], [4201001, 20], [4200001, 20]] }],
};
// The class's 2nd job skill ids; a warrior keeps only the mastery, booster and final attack of the held weapon type.
function roadIds(clsId, slot) {
  const cls = CLASSES[clsId], other = new Set();
  if (cls.byType) for (const [t, ids] of Object.entries(cls.byType)) if (t !== cls.typeOf(slot)) ids.forEach(id => other.add(id));
  return Object.keys(DATA.skills).map(Number).filter(id => DATA.skills[id].job === cls.job2 && DATA.skills[id].name && !other.has(id));
}
// What someone who followed the road holds after n 2nd job points from zero (the order after the reset once the level is at it).
function roadState(road, clsId, n, level, slot) {
  const cls = CLASSES[clsId], plan = {};
  for (const id of roadIds(clsId, slot)) plan[id] = 0;
  const o = road.reset && level >= road.reset.at ? road.reset.order2 : road.order2;
  spend(cls.byType ? orderFor(cls, { order: o }, slot) : o, plan, n);
  return plan;
}
// Which road a build is on: the typed 2nd job points against what each road holds after the same number of points. off is half
// the sum of the differences (points in the wrong place), and a road fits when it's within max(2, n / 5) of the typed build.
function recognize(raw, clsId, data) {
  if (data) DATA = data;
  const cls = CLASSES[clsId], roads = ROADS[clsId], lv = Number(raw.level);
  if (!roads || !cls || lv >= NEXT_ADVANCE) return null;
  const v = validateStats(raw, clsId);
  const w = cls.family === 'phys' && DATA ? weaponOf(cls, lv, raw.weapon) : null;
  const slot = w ? w.slot : cls.weaponSlot || (cls.weapons && cls.weapons[0]);
  const ids = roadIds(clsId, slot), sk = v.stats.skills || {};
  const typed = {};
  for (const id of ids) typed[id] = Number(sk[id]) || 0;
  const n = ids.reduce((t, id) => t + typed[id], 0);
  const order = (cls.skills || []).concat(ids).filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i);
  const points = order.filter(id => typed[id] > 0).map(id => ({ id, n: typed[id] })).sort((a, b) => b.n - a.n);
  const threshold = Math.max(2, Math.floor(n / 5));
  const out = { kind: 'fresh', road: null, fits: [], off: {}, n, threshold, top: points.slice(0, 2).map(p => p.id), points };
  if (v.levelOnly) return { ...out, kind: 'levelonly' };
  if (n === 0) return out;
  for (const r of roads) {
    const st = roadState(r, clsId, n, lv, slot);
    out.off[r.id] = ids.reduce((t, id) => t + Math.abs(typed[id] - (st[id] || 0)), 0) / 2;
  }
  out.fits = roads.map(r => r.id).filter(id => out.off[id] <= threshold)
    .sort((a, b) => out.off[a] - out.off[b]);
  const best = out.fits.filter(id => out.off[id] === out.off[out.fits[0]]);
  out.kind = !out.fits.length ? 'own' : best.length === 1 ? 'on' : 'several';
  if (out.kind === 'on') out.road = best[0];
  // our own roads (Cleric and I/L only) join after the guide roads: on one only when the points fit it and sit strictly closer
  // to it than to every guide road
  const base = MODEL_ATTACKS[clsId] ? closestRoad(clsId, out.off) : null, gmin = base ? out.off[base.id] : 0, mine = [];
  for (const m of base ? modelRoads(clsId, base) : []) {
    const st = roadState(m, clsId, n, lv, slot);
    out.off[m.id] = ids.reduce((t, id) => t + Math.abs(typed[id] - (st[id] || 0)), 0) / 2;
    if (out.off[m.id] <= threshold && out.off[m.id] < gmin) mine.push(m.id);
  }
  if (mine.length) {
    mine.sort((a, b) => out.off[a] - out.off[b]);
    out.fits = mine.concat(out.fits); out.kind = 'on'; out.road = mine[0];
  }
  return out;
}
// The guide road with the fewest points off (the first listed on a tie), from a recognize off map.
const closestRoad = (clsId, off) => ROADS[clsId].reduce((b, r) => off[r.id] < off[b.id] ? r : b);
// Our own roads: the base road with one 2nd job attack's steps first among the attack steps (they keep their places in the
// order, and that attack fills them first). Only the Cleric and I/L Wizard have two 2nd job attacks the model prices.
const MODEL_ATTACKS = { cleric: [2301004, 2301001], ilwizard: [2201003, 2201004] };
const modelId = a => a === 2201004 ? 'bolt' : 'ours-' + a;
// "Clearly faster" means saving at least a tenth of the hours it is measured against, or 5 hours.
const roadBar = h => Math.max(0.1 * h, 5);
function modelRoads(clsId, base) {
  const atks = MODEL_ATTACKS[clsId], out = [];
  if (!atks || !base) return out;
  const put = (order, a) => {
    const fill = order.filter(x => x[0] === a).concat(order.filter(x => atks.includes(x[0]) && x[0] !== a));
    let k = 0;
    return order.map(x => atks.includes(x[0]) ? fill[k++] : x);
  };
  for (const a of atks) {
    const order2 = put(base.order2, a), reset = base.reset ? { ...base.reset, order2: put(base.reset.order2, a) } : null;
    // a 1 point attack step only unlocks the skill, so moving it isn't another order (Cold Beam first on Beam first is Beam first)
    const key = o => JSON.stringify((o || []).filter(x => !atks.includes(x[0]) || x[1] > 1));
    if (key(order2) === key(base.order2) && (!reset || key(reset.order2) === key(base.reset.order2))) continue;
    const nm = SHORT[a] + ' first';
    out.push({ ...base, id: modelId(a), name: ROADS[clsId].some(r => r.name === nm) ? nm + ', ours' : nm, model: true, guides: base.guides,
      note: null, from: undefined, attack: a, order2, ...(reset ? { reset } : {}) });
  }
  return out;
}
// The Skill paths switch, "Monsters a Bolt really hits": the skill it's about and where it starts. A Wizard starts at 2 (most
// casts don't hit 2 or more when monsters are spread out), a Cleric at 3 (Rimmah groups undead for Heal). Classes without
// one run their roads uncapped.
const REACH = { ilwizard: { skill: 2201004, start: 2 }, cleric: { skill: 2301001, start: 3 } };
// A road stays on a spot while it's within 15% of the best one at that level; 40 simulated kills a level keeps a road
// within about an hour of 150 at a quarter of the time. Roads look 20 levels ahead (40 at the least, 70 at the most).
const HOLD = 0.85, ROAD_KILLS = 40;
const roadTarget = lv => Math.min(70, Math.max(40, lv + 20));
for (const c of Object.values(CLASSES)) if (!c.fields) c.fields = c.family === 'spell' ? CLASSES.cleric.fields : ['level', 'str', 'dex', 'int', 'luk', 'weapon', 'atk', 'acc', 'crit'];
const branchOf = clsId => { const b = Object.values(BRANCHES).find(b => b.paths.includes(clsId)); return b ? b.id : undefined; };
const ADVANCE = 30, NEXT_ADVANCE = 70;

/* ---------- Formulas ---------- */

const mastery = level => (level / 10 + 0.1) * 0.7;
// Physical (melee, bow, crossbow and claw alike): MAX = S·W·(1 + (P·mult + sec)/100 + ap/50); MIN swaps 1 for 0.8 and P for
// P·M. VERIFIED on osmsdataexplorer.com's Formulas page, Dealing Damage (saved 2026-12-04, checked 2026-12-24): Physical Damage
// and its two separate rolls (physAct), mastery's 0.7, WEAPONS, the swing and stab shares, Weapon Defense, the level penalty,
// Critical Hit and Iron Arrow's falloff. Not VERIFIED, so attackModel gives it an estimated line: Lucky Seven's lowest hit,
// Power Knockback's animation. Not mirrored: Spear Mastery's chance to ignore defense and Axe Mastery's bleed (they say
// estimated too), and a hit that lands doing 1 to 99,999.
function physRange({ S, W, P, sec, mult, M, ap }) {
  return [S * W * (0.8 + (P * M * mult + sec) / 100 + ap / 50), S * W * (1 + (P * mult + sec) / 100 + ap / 50)];
}
// One attack's roll: [its share of the casts, lowest, highest, how much of the spread the stat roll makes]. The game rolls the
// stat part (P·M to P) and the base part (0.8 to 1) apart, so hits cluster toward the middle.
function physAct(share, o) {
  const [lo, hi] = physRange(o), stat = o.S * o.W * o.P * (1 - o.M) * o.mult / 100;
  return [share, lo, hi, hi > lo ? stat / (hi - lo) : 0];
}
// Spells: MAX = S·Magic·(1 + INT/125), MIN = S·Magic·(1 + INT·M/125). VERIFIED on osmsdataexplorer.com's Formulas page,
// Dealing Damage, 2026-12-22: Magical Damage, mastery's 0.7, Physical & Magical Accuracy (hitChance), Magic Defense (defend),
// Elemental Modifier, Level Difference Penalty (levelScale) and Critical Hit (physical and magic) all read the same as here.
// Not mirrored: a hit that lands does at least 1.
function spellRange({ S, magic, int, M }) {
  return [S * magic * (1 + int * M / 125), S * magic * (1 + int / 125)];
}
// The stat window shows the claw's normal throw (S = 1), so its max gives the total weapon attack back.
function weaponAttackFromMax(max, { P, sec, mult, ap }) {
  const W = max / (1 + (P * mult + sec) / 100 + ap / 50);
  return W > 0 && isFinite(W) ? W : NaN;
}
// Classic weapon multipliers on the main stat. VERIFIED on the same page (Weapon Min/Max Multipliers); mixed is its Other.
// The stat window shows MAX with the largest one and MIN with the smallest melee one (or shoot for ranged weapons); real
// windows matched it for a claw (808s, JPark), a sword and a polearm (Ohmohnah).
const WEAPONS = {
  'One-Handed Sword': { swing: 1.8, stab: 1.8, mixed: 1.8 }, 'Two-handed Sword': { swing: 2.5, stab: 2.5, mixed: 2.5 },
  'One-Handed Axe': { swing: 2.4, stab: 1.2, mixed: 1.8 }, 'One-Handed Blunt Weapon': { swing: 2.4, stab: 1.2, mixed: 1.8 },
  'Two-handed Axe': { swing: 3.0, stab: 2.0, mixed: 2.5 }, 'Two-handed Blunt Weapon': { swing: 3.0, stab: 2.0, mixed: 2.5 },
  Spear: { swing: 1.5, stab: 3.5, mixed: 2.5 }, Polearm: { swing: 3.5, stab: 1.5, mixed: 2.5 }, Dagger: { swing: 1.0, stab: 2.0, mixed: 1.5 },
  Bow: { swing: 1.0, stab: 1.0, shoot: 2.5, mixed: 1.0 }, Crossbow: { swing: 1.0, stab: 1.0, shoot: 2.5, mixed: 1.0 },
  Claw: { swing: 1.0, stab: 1.0, shoot: 2.5, mixed: 1.0 },
};
// A skill without its own animation (Power Strike, Slash Blast) plays the weapon's normal attacks: 60% swings, 40% stabs.
// Double Stab and Savage Blow always stab.
const SWING = 0.6, STABS = [4001002, 4201003];
const windowMults = slot => { const w = WEAPONS[slot]; return w.shoot ? [w.shoot, w.shoot] : [Math.min(w.swing, w.stab), Math.max(w.swing, w.stab)]; };
// The stat window's ATTACK range for a weapon type: S 1, floored like the game shows it.
function windowRange({ W, P, sec, slot, M, ap = 0 }) {
  const [lo, hi] = windowMults(slot);
  return [Math.floor(physRange({ S: 1, W, P, sec, mult: lo, M, ap })[0]), Math.floor(physRange({ S: 1, W, P, sec, mult: hi, M, ap })[1])];
}
function levelScale(mobLv, lv) {
  const g = mobLv - lv;
  return g <= 0 ? 1 : g < 10 ? 1 / (1 + g * g * 0.005) : 1 / (1 + g * 0.05);
}
function hitChance(acc, lv, mob) {
  const L = Math.max(0, mob.level - lv), A = acc * 100 / (10 * L + 255), D = A - mob.eva;
  if (D >= 25 + L * (0.5 * lv + 15)) return 1;
  const f = 0.15 + 0.2 / (1 + Math.exp(D / 12)), q = mob.eva / A;
  if (q <= 1 - f) return 1;
  if (q >= 1 + f) return 0;
  return (1 + f - q) / (2 * f);
}
const defend = (dmg, def) => dmg * 100 / (def + 100);
// Client elemAttr is letter + digit pairs: 1 immune, 2 resist, 3 weak. Undead count as Holy weak.
function elemMult(mob, element) {
  if (!element) return 1;
  const m = new RegExp(element + '([123])').exec(mob.elem || '');
  if (m) return { 1: 0, 2: 0.75, 3: 1.25 }[m[1]];
  return element === 'H' && mob.undead ? 1.25 : 1;
}
function makeRng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
// Average casts over n simulated kills; null when the monster is effectively unkillable (over 20 casts).
function castsToKill({ hp, range, acts, hits, crit, hit, mult }, rng, n = 2000) {
  if (!(hit * mult > 0)) return null;
  // Far past 20 casts on average damage: no need to simulate it to know.
  if (hp / (hits * hit * mult * (range[0] + range[1]) / 2 * (1 + crit.rate * crit.dmg)) > 25) return null;
  const mean = killCounts({ hp, range, acts, hits, crit, hit, mult }, rng, n).reduce((t, c, i) => t + c * i, 0) / n;
  return mean > 20 ? null : mean;
}
// n simulated kills: how many took each number of casts (index = casts). acts: a physical attack's rolls (physAct), one picked
// a cast; a spell has none and rolls once over its range.
function killCounts({ hp, range, acts, hits, crit, hit, mult }, rng, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    let left = hp, casts = 0;
    while (left > 0 && casts < 50) {
      casts++;
      const a = acts && (acts.length > 1 && rng() >= acts[0][0] ? acts[1] : acts[0]);
      for (let k = 0; k < hits; k++) {
        if (rng() >= hit) continue;
        let x = (a ? a[1] + (a[2] - a[1]) * (a[3] * rng() + (1 - a[3]) * rng()) : range[0] + rng() * (range[1] - range[0])) * mult;
        if (rng() < crit.rate) x *= 1 + crit.dmg;
        left -= Math.floor(x);
      }
    }
    out[casts] = (out[casts] || 0) + 1;
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i] || 0;
  return out;
}

/* ---------- Inputs ---------- */

const LABEL = { apLeft: 'AP left', level: 'level', str: 'STR', dex: 'DEX', int: 'INT', luk: 'LUK', magic: 'Magic', acc: 'accuracy', wat: 'weapon attack',
  atkMin: 'attack', atkMax: 'attack', critRate: 'crit rate', critDmg: 'crit damage' };
const LIMIT = { apLeft: 999, str: 999, dex: 999, int: 999, luk: 999, magic: 9999, acc: 999, wat: 999, atkMin: 99999, atkMax: 99999, critRate: 100, critDmg: 500 };
const blank = v => v === undefined || v === null || String(v).trim() === '';
// A skill's numbers at level n, or undefined at level 0 (no points, no bonus).
const level = (row, n) => row && n >= 1 ? row.lv[Math.min(n, row.lv.length) - 1] : undefined;
const num = v => Number(v) || 0;
let DATA = null; // set by rankMobs/buildGuide, used for gear based defaults
function bestWeapon(slot, lv, key) {
  if (!DATA) return 0;
  return DATA.gear.filter(g => g.slot === slot && g.level <= lv).reduce((m, g) => Math.max(m, g.inc[key] || 0), 0);
}
// The weapons a class can hold at a level, best attack first per type, in the order of cls.weapons.
function weaponsFor(clsId, lv) {
  const cls = CLASSES[clsId];
  if (!cls || !DATA) return [];
  return DATA.gear.filter(g => cls.weapons.includes(g.slot) && fits(g, cls) && g.level <= lv)
    .sort((a, b) => cls.weapons.indexOf(a.slot) - cls.weapons.indexOf(b.slot) || (b.inc.wat || 0) - (a.inc.wat || 0) || a.level - b.level);
}
// The weapon a physical build holds: the picked one when the class can use it, else the best of its first type.
const weaponOf = (cls, lv, id) => { const all = weaponsFor(cls.id, Math.max(lv, 10)); return all.find(g => g.id === Number(id)) || all[0] || null; };

// Under the 2nd job advancement a character plays its branch's 1st job; from 30 its class.
const ADV1 = clsId => BRANCHES[branchOf(clsId)].advance;
function phaseOf(cls, lv) {
  const br = BRANCHES[branchOf(cls.id)];
  if (lv < ADVANCE) return { phase: 1, job: br.job1, until: ADVANCE, attack: cls.attack1,
    order: cls.order1 || (br.byPath && br.byPath[cls.id]) || br.skillOrder, branch: br };
  return { phase: 2, job: cls.job2, until: NEXT_ADVANCE, attack: cls.attack, order: cls.skillOrder, branch: br };
}
// The attack a build leads with: the phase's own, unless it has no points in 2nd job and another of the class's 2nd job
// attacks does (a Bolt first Wizard: Thunder Bolt with no Cold Beam).
// A 2nd job class with roads may have no points in any 2nd job attack (a Cleric on Teleport, Heal and Mastery): it fights with its 1st job attack.
const ZERO_OK = clsId => ['cleric', 'fpwizard', 'ilwizard', 'bandit'].includes(clsId);
function mainAttack(cls, P, skills) {
  if (P.phase !== 2) return P.attack;
  const own = cls.attacks || [P.attack], has = id => (skills[id] || 0) >= 1;
  if (has(P.attack)) return P.attack;
  const other = own.find(has);
  if (other) return other;
  // outside ZERO_OK a class's attack1 is its attack (phase 2's P.attack), so only a ZERO_OK class falls back to its 1st job attack
  return cls.attack1 || P.attack;
}
// A physical class's skill order names its mastery, booster and final attack as 'M', 'B', 'F': the ids for its weapon type.
function orderFor(cls, P, slot) {
  if (!cls.byType) return P.order;
  const t = cls.byType[cls.typeOf(slot)];
  return P.order.map(([id, n]) => [id === 'M' ? t[0] : id === 'B' ? t[1] : id === 'F' ? t[2] : id, n]);
}
// The skill boxes the form shows: the 1st job's skills under 30, the class's own (plus its attack) from 30. A 2nd job mage
// also gets a Magic Claw box (plenty of mages never took it, so the guide's 1st job can't just be assumed; Rimmah, 2026-11-10).
// 2nd job forms (Rimmah, 2026-11-10) also get boxes for the 1st job skills the numbers read: the 1st job attacks, the crit and
// accuracy passives, and for mages Magic Guard and Magic Armor (not read by the math, but a reset build puts its points there).
const JOB1_BOXES = {
  warrior: [1001001, 1001002, 1000002], magician: [2001003, 2001002, 2001000, 2001001],
  bowman: [3001001, 3001002, 3000000, 3001000], thief: [4001003, 4001002, 4000000, 4000001] };
const job1Boxes = cls => DATA ? (JOB1_BOXES[branchOf(cls.id)] || []).filter(id => DATA.skills[id]) : [];
function skillsFor(cls, lv) {
  if (!DATA) return cls.skills || [];
  const P = phaseOf(cls, lv);
  let ids;
  if (P.phase === 2 && cls.skills) ids = cls.skills.slice();
  else {
    ids = Object.keys(DATA.skills).map(Number).filter(id => DATA.skills[id].job === P.job && DATA.skills[id].name);
    if (P.attack && !ids.includes(P.attack)) ids.unshift(P.attack);
  }
  return P.phase === 2 ? ids.concat(job1Boxes(cls).filter(id => !ids.includes(id))) : ids;
}

// Turns the form into numbers. Blank fields get a typical value for the class and level and are listed in assumed.
function validateStats(raw, clsId) {
  const cls = CLASSES[clsId], errors = [], assumed = [], stats = { skills: {} };
  const lv = Number(raw.level);
  if (blank(raw.level) || !Number.isInteger(lv) || lv < 1 || lv > 200) {
    errors.push('Type your level, a whole number from 1 to 200.');
    return { stats, assumed, errors, levelOnly: false };
  }
  stats.level = lv;
  const take = (k, dflt) => {
    if (blank(raw[k])) { assumed.push(k); stats[k] = dflt(); return; }
    const n = Number(raw[k]);
    if (!isFinite(n) || n < 0) errors.push('That ' + LABEL[k] + " doesn't look like a number.");
    else if (n > LIMIT[k]) errors.push('That ' + LABEL[k] + ' looks too high.');
    stats[k] = n;
  };
  // AP left: points from the stat window not spent yet. Blank means all spent, not a guess.
  if (!blank(raw.apLeft)) { const n = Number(raw.apLeft); if (!Number.isInteger(n) || n < 0 || n > LIMIT.apLeft) errors.push("That AP left doesn't look like a number."); else stats.apLeft = n; }
  const main = cls && cls.mainStat, req = cls && cls.reqStat;
  // The second stat meets what the held weapon asks for (a Zard at 40 needs 40 DEX), paid for out of the main stat.
  const held = cls && cls.family === 'phys' && DATA ? weaponOf(cls, lv, raw.weapon) : null;
  const reqGuess = Math.max(25, held ? held.req[req] || 0 : 0);
  for (const k of ['str', 'dex', 'int', 'luk']) take(k, () => k === main ? 4 + 5 * (lv - 1) - (reqGuess - 25) : k === req ? reqGuess : 4);
  const sk = raw.skills || {}, P = cls && phaseOf(cls, lv);
  // No skill typed at all: assume the guide's own skill order was followed (1st job passives included).
  const noneTyped = cls && DATA && skillsFor(cls, lv).every(id => blank(sk[id]));
  if (noneTyped) {
    const w = cls.family === 'phys' ? weaponOf(cls, lv, raw.weapon) : null;
    Object.assign(stats.skills, typicalSkills(cls, lv, w ? w.slot : cls.weaponSlot || cls.weapons[0]));
    assumed.push('skills');
  }
  const zeroOk = !!cls && !noneTyped && P.phase === 2 && ZERO_OK(cls.id);
  if (cls && !noneTyped) {
    const ids = skillsFor(cls, lv), claw = P.phase === 2 && cls.family === 'spell' && cls.attack1 !== P.attack && ids.includes(cls.attack1) ? cls.attack1 : null;
    // 1st job boxes on a 2nd job form: once any has a point typed, a blank one is not taken (a reset build), never the guide's
    const j1 = P.phase === 2 ? job1Boxes(cls) : [], j1typed = j1.some(id => !blank(sk[id]));
    for (const id of ids) {
      // a blank 1st job box waits for the guide, unless one of them was typed (then it's not taken)
      if (j1.includes(id) && id !== P.attack && blank(sk[id])) { if (j1typed) stats.skills[id] = 0; continue; }
      const max = DATA && DATA.skills[id] ? DATA.skills[id].max : 30;
      // A blank attack skill: as high as the points spent in this job allow (3 a level), up to its max.
      const typical = Math.max(1, Math.min(max, 1 + 3 * (lv - (P.phase === 1 ? ADV1(cls.id) : ADVANCE))));
      if (blank(sk[id])) { stats.skills[id] = zeroOk ? 0 : id === P.attack ? (cls.skills && P.phase === 2 ? max : typical) : 0; if (id === P.attack && !zeroOk) assumed.push('skills'); }
      else stats.skills[id] = Math.max(0, Math.min(max, Math.floor(Number(sk[id]) || 0)));
    }
    // a guide needs a point in an attack: the phase's own, or for I/L either 2nd job attack (Bolt first is a real build)
    const need = (P.phase === 2 && cls.attacks ? cls.attacks : [P.attack]).filter(id => ids.includes(id));
    if (DATA && zeroOk && !need.some(id => stats.skills[id] >= 1))
      stats.skills = { ...firstJobSkills(cls, cls.weaponSlot || cls.weapons[0]), ...stats.skills };
    // with a 2nd job attack to fight with, a blank Magic Claw is one never taken, so a road can't lay the guide's 20 under it
    if (claw && stats.skills[claw] === undefined) stats.skills[claw] = 0;
    // and a Magic Claw typed 0 with no 2nd job attack (nor Heal) leaves nothing to fight with
    const heals = cls.id === 'cleric' && stats.skills[HEAL] >= 1;
    if (DATA && claw && zeroOk && !need.some(id => stats.skills[id] >= 1) && !(stats.skills[claw] >= 1) && !heals)
      errors.push('Put at least 1 point in ' + need.concat(claw).map(id => DATA.skills[id] ? DATA.skills[id].name : 'your attack skill').join(' or ') + ' for a guide.');
    if (!zeroOk && need.length && !need.some(id => stats.skills[id] >= 1))
      errors.push('Put at least 1 point in ' + need.map(id => DATA && DATA.skills[id] ? DATA.skills[id].name : 'your attack skill').join(' or ') + ' for a guide.');
  }
  if (cls && cls.family === 'spell') {
    // no crit box on the mage form: a read crit counts, a blank one is the game's base and not listed as a guess
    // Past 40% or 140% it's another class's crit, saved here before mages counted it (gear alone can't get a mage there)
    const crit = [raw.critRate, raw.critDmg].map(x => blank(x) ? NaN : Number(x)), odd = !(crit[0] >= 0) || crit[0] > 40 || crit[1] < 100 || crit[1] > 140;
    stats.critRate = odd ? 5 : crit[0]; stats.critDmg = odd || !(crit[1] >= 100) ? 120 : crit[1];
    take('magic', () => Math.floor(stats.int / 2) + bestWeapon(cls.weaponSlot, lv, 'mad'));
    take('acc', () => lv + 60);
    if (!errors.length && !(stats.magic > 0)) errors.push('That Magic looks too low.');
  }
  if (cls && cls.family === 'claw') {
    const cm = DATA && DATA.skills[cls.mastery], ap = (level(cm, stats.skills[cls.mastery]) || {}).x || 0;
    const shape = { P: stats.luk, sec: stats.str + stats.dex, mult: 2.5, ap };
    const W = bestWeapon(cls.weaponSlot, lv, 'wat') + 15;
    const M = mastery((level(cm, stats.skills[cls.mastery]) || {}).mastery || 0);
    const r = physRange({ S: 1, W, ...shape, M });
    take('atkMin', () => Math.round(r[0]));
    take('atkMax', () => Math.round(r[1]));
    if (assumed.includes('atkMin') !== assumed.includes('atkMax')) errors.push('Type both ends of the attack range.');
    take('acc', () => baseAcc(cls, stats) + 15);
    const ct = DATA && DATA.skills[4100001], c = level(ct, stats.skills[4100001]) || {};
    take('critRate', () => 5 + (c.crtX || 0));
    take('critDmg', () => 120 + (c.crdX || 0));
    if (!errors.length) {
      if (stats.atkMax < stats.atkMin) errors.push('The attack range looks backwards.');
      else if (Number.isNaN(weaponAttackFromMax(stats.atkMax, shape))) errors.push('That attack range looks too low.');
    }
  }
  if (cls && cls.family === 'phys') {
    const w = weaponOf(cls, lv, raw.weapon);
    stats.weapon = w ? w.id : null;
    take('wat', () => w ? w.inc.wat || 0 : 0);
    const shape = physShape(stats, cls, w ? w.slot : cls.weapons[0]);
    const r = windowRange({ W: stats.wat, ...shape });
    take('atkMin', () => r[0]);
    take('atkMax', () => r[1]);
    if (assumed.includes('atkMin') !== assumed.includes('atkMax')) errors.push('Type both ends of the attack range.');
    const c = passives(stats.skills, cls, shape.slot);
    take('acc', () => baseAcc(cls, stats) + c.acc);
    take('critRate', () => 5 + c.rate);
    take('critDmg', () => 120 + c.dmg);
    if (!errors.length && stats.atkMax < stats.atkMin) errors.push('The attack range looks backwards.');
  }
  return { stats, assumed, errors, levelOnly: !!noneTyped };
}
// Main stat, secondary and mastery for a physical class holding a weapon type. Attack Power comes only from buffs and Claw
// Mastery: the other masteries' x is something else (MASTERY_X).
function physShape(s, cls, slot) {
  const ms = cls.mastery && cls.mastery[slot], row = level(DATA && DATA.skills[ms], s.skills[ms]) || {};
  return { slot, P: s[cls.mainStat], sec: cls.secBoth ? s.str + s.dex : s[cls.reqStat], M: mastery(num(row.mastery)), ap: 0 };
}
// Accuracy from stats and level (the same site's Accuracy page, VERIFIED), by jobMask: warrior, bowman, thief.
const baseAcc = (cls, s) => { const [div, add] = { 1: [2.5, 10], 4: [4.8, 20], 8: [4, 15] }[cls.jobMask]; return Math.trunc((1.2 * s.dex + 2 * s.level + 0.6 * s.luk) / div + add); };
// What a weapon mastery's x raises, by the client's own words. Polearm Mastery's is speed, Axe and Spear Mastery have none.
const MASTERY_X = { 1100000: 'acc', 1200000: 'acc', 1200001: 'dmg', 3100000: 'rate', 3200000: 'dmg', 4200000: 'rate' };
// Accuracy, crit rate and crit damage a phys class gets from its skills with this weapon in hand.
function passives(skills, cls, slot) {
  const t = { acc: 0, rate: 0, dmg: 0 }, ms = cls.mastery && cls.mastery[slot];
  for (const id in skills) {
    const r = level(DATA && DATA.skills[id], skills[id]) || {};
    t.acc += num(r.accX); t.rate += num(r.crtX); t.dmg += num(r.crdX);
    if (+id === ms && MASTERY_X[id]) t[MASTERY_X[id]] += num(r.x);
  }
  return t;
}

/* ---------- Ranking ---------- */

// Damaging skills that hit several monsters a cast (Thunder Bolt, Iron Arrow, Power Knockback, Double Shot). Rush is left
// out: it's a dash that shoves monsters along, nobody trains with it, and at 1 point it sent a level 60 Spearman to Wraiths.
const MULTI = [2201004, 3201004, 3001003, 3001002];
const SKILL_ELEMENT = { 2201004: 'L' };
// Monsters one cast reaches: about one for every 8 the map spawns, up to what the skill can hit. Gathering them costs
// a cast of walking for each one past the first, so a crowd only wins when its monsters are worth the trip.
const CROWD = 8;
// cap: what the player says a cast really hits (the Skill paths switch); a thin map still gives what it spawns.
const crowdHits = (count, mobCount, cap = Infinity) => Math.min(mobCount, cap, Math.max(1, Math.floor(count / CROWD)));
const groupGap = k => KILL_GAP + (k - 1);

// Heal (Clerics): hurts undead monsters only. HEAL_SOURCE: osmsdataexplorer.com's Formulas page, Dealing Damage, Heal (read
// 2026-12-22), marked PARTLY VERIFIED: the damage to undead is confirmed, which targets it picks isn't. pool = ((INT·r + LUK)/1000 + 2.5) · Magic · S · (1 + 0.5(t - 1)) with r from 0.1 to 1.2 and S the
// recovery rate; each undead takes trunc(trunc(pool) / t / 1.5), t = you plus every undead hit (6 slots, you take one).
// Not checked against a real Heal hit yet, so the card says Estimated.
const HEAL = 2301001;
function healRange({ int, luk, magic, x, targets }) {
  const t = 1 + Math.max(1, targets), each = r => Math.trunc(Math.trunc(((int * r + luk) / 1000 + 2.5) * magic * x / 100 * (1 + 0.5 * (t - 1))) / t / 1.5);
  return [each(0.1), each(1.2)];
}

// What one cast does: damage range per hit, hits per cast, crits, which defense and element apply.
// skillId picks the skill cast (the phase's attack when left out).
function attackModel(s, cls, Wover, skillId) {
  const sk = id => level(DATA.skills[id], s.skills[id]) || {};
  if (cls.family === 'claw') {
    const cm = sk(cls.mastery), ap = cm.x || 0, sec = s.str + s.dex;
    const W = Wover !== undefined ? Wover : s.W !== undefined ? s.W : weaponAttackFromMax(s.atkMax, { P: s.luk, sec, mult: 2.5, ap });
    const l7 = sk(cls.attack);
    // Lucky Seven's 3.0 is VERIFIED; its own mastery isn't on the page, 0.5 is meowdb's
    const act = physAct(1, { S: (l7.damage || 0) / 100, W, P: s.luk, sec, mult: 3, M: 0.5, ap });
    return { range: [act[1], act[2]], acts: [act], hits: l7.bulletCount || 2, estimated: "Lucky Seven's lowest hit isn't confirmed yet.",
      crit: { rate: s.critRate / 100, dmg: s.critDmg / 100 - 1 }, def: 'pdd', element: null, W, skill: cls.attack, targets: 1 };
  }
  const P = phaseOf(cls, s.level), id = skillId || mainAttack(cls, P, s.skills), targets = Math.max(1, num(sk(id).mobCount));
  if (id === HEAL) {
    const h = sk(HEAL), heal = n => healRange({ int: s.int, luk: s.luk, magic: s.magic, x: num(h.x), targets: n });
    return { range: heal(1), rangeFor: heal, hits: 1, crit: { rate: s.critRate / 100, dmg: s.critDmg / 100 - 1 }, def: 'mdd', element: null, skill: HEAL,
      targets: Math.max(1, targets - 1), undeadOnly: true, estimated: true };
  }
  if (cls.family === 'phys') {
    const g = DATA.gear.find(x => x.id === s.weapon), slot = g ? g.slot : cls.weapons[0], sh = physShape(s, cls, slot);
    // A typed attack range gives the weapon attack back (as the claw does); otherwise the attack box is used.
    const W = Wover !== undefined ? Wover : s.W !== undefined ? s.W : weaponAttackFromMax(s.atkMax, { P: sh.P, sec: sh.sec, mult: windowMults(slot)[1], ap: sh.ap });
    const a = sk(id), w = WEAPONS[slot], push = id === 3001003;
    // Power Knockback always crits and swings the bow (the client files it with the melee skills, the page doesn't list it)
    const list = push ? [[1, w.swing]] : w.shoot ? [[1, w.shoot]] : STABS.includes(id) || w.swing === w.stab ? [[1, w.stab]] : [[SWING, w.swing], [1 - SWING, w.stab]];
    const acts = list.map(([share, mult]) => physAct(share, { S: num(a.damage) / 100, W, P: sh.P, sec: sh.sec, mult, M: sh.M, ap: sh.ap }));
    const mean = i => acts.length > 1 ? acts[0][0] * acts[0][i] + acts[1][0] * acts[1][i] : acts[0][i], ms = cls.mastery && s.skills[cls.mastery[slot]] >= 1;
    return { range: [mean(1), mean(2)], acts, fall: id === 3201004 ? 0.8 : 1,
      estimated: push ? "Power Knockback's damage isn't confirmed yet." : ms && slot === 'Spear' ? "Spear Mastery's chance to ignore defense isn't counted."
        : ms && /Axe/.test(slot) ? "Axe Mastery's bleed isn't counted." : null,
      hits: Math.max(1, num(a.attackCount)) * Math.max(1, num(a.bulletCount)),
      crit: { rate: push ? 1 : s.critRate / 100, dmg: s.critDmg / 100 - 1 }, def: 'pdd', element: null, W, slot, skill: id, targets };
  }
  // the class element is its own 2nd job attack's (Cold Beam's Ice); Magic Claw and other 1st job spells have none
  const ha = sk(id), el = SKILL_ELEMENT[id] || (P.phase === 2 && id === cls.attack ? cls.element : null);
  return { range: spellRange({ S: (ha.mad || 0) / 100, magic: s.magic, int: s.int, M: mastery(num(ha.mastery)) }), hits: num(ha.attackCount) || 1,
    crit: { rate: s.critRate / 100, dmg: s.critDmg / 100 - 1 }, def: 'mdd', element: el, skill: id, targets };
}
// Time between kills (walking to the next monster, respawns, loot) in casts. Without it, anything one cast kills
// looked as good as a monster three levels of EXP richer, so a level 49 Cleric was sent to Zombie Mushrooms.
const KILL_GAP = 2;
// Each monster is fought with whichever skill the character has points in gives the best pace: the attack, or a
// multi-target skill that kills a group (every monster in reach takes the same casts) for one walk.
// road (Skill paths only; Train leaves it out): reach caps the monsters a cast of every skill, and first also tries the
// class's 1st job attack in 2nd job (Magic Claw until Thunder Bolt overtakes it).
function fightModels(s, cls, road) {
  const P = phaseOf(cls, s.level);
  // the lead attack first; a multi target skill that is the lead (Bolt first) isn't ranked twice
  const lead = attackModel(s, cls);
  const multi = MULTI.filter(id => id !== lead.skill && s.skills[id] >= 1 && DATA.skills[id]).map(id => attackModel(s, cls, undefined, id));
  const one = road && road.first && P.phase === 2 && cls.attack1 && s.skills[cls.attack1] >= 1 && DATA.skills[cls.attack1]
    && ![lead, ...multi].some(m => m.skill === cls.attack1) ? [attackModel(s, cls, undefined, cls.attack1)] : [];
  return [lead].concat(multi, one, hasHeal(s, cls) ? [attackModel(s, cls, undefined, HEAL)] : []);
}
// One skill on one monster: hit chance, damage multiplier, monsters per cast, range, and a quick pace guess on average damage.
function fightOf(s, mob, am, count, cap) {
  const hit = hitChance(s.acc, s.level, mob), k = crowdHits(count, am.targets, cap);
  let mult = defend(1, mob[am.def]) * elemMult(mob, am.element) * levelScale(mob.level, s.level);
  // Iron Arrow: each monster it passes through takes 80% of the one before.
  // shortcut: the whole group takes the average share, simulate each place in line if a real run disagrees
  if (am.fall < 1) mult *= (1 - am.fall ** k) / (1 - am.fall) / k;
  const range = am.rangeFor ? am.rangeFor(k) : am.range;
  const avg = am.hits * hit * mult * (range[0] + range[1]) / 2 * (1 + am.crit.rate * am.crit.dmg);
  return { am, hit, mult, k, range, avg, guess: avg > 0 ? k * mob.exp / (Math.max(1, mob.hp / avg) + groupGap(k)) : 0 };
}
// The best way this build fights one monster. countFor(am): how many monsters the skill has around it to gather.
function bestFight(s, mob, models, countFor, cap, seed, n) {
  let best = null;
  // A skill whose pace on average damage is well behind another's isn't worth simulating.
  const fights = models.filter(am => !am.undeadOnly || mob.undead).map(am => fightOf(s, mob, am, countFor(am), cap));
  const top = Math.max(...fights.map(f => f.guess));
  for (const { am, hit, mult, k, range, guess } of fights) {
    if (guess < 0.8 * top) continue;
    const casts = castsToKill({ hp: mob.hp, range, acts: am.acts, hits: am.hits, crit: am.crit, hit, mult }, makeRng(seed ^ mob.id), n);
    if (casts === null) continue;
    const pace = k * mob.exp / (casts + groupGap(k));
    if (best && best.pace >= pace) continue;
    best = { pace, casts, k, hit, am };
  }
  return best;
}
function rankWith(s, cls, data, n, seed, road) {
  const out = [], cap = road && road.reach || Infinity, models = fightModels(s, cls, road);
  if (seed === undefined) seed = hash(JSON.stringify(s));
  for (const mob of data.mobs) {
    const best = bestFight(s, mob, models, () => mob.maps[0][1], cap, seed, n);
    if (!best) continue;
    const { casts, k, hit, am } = best;
    out.push({ id: mob.id, name: mob.name, level: mob.level, hp: mob.hp, exp: mob.exp, def: mob[am.def], casts: Math.round(casts * 100) / 100,
      expPerCast: Math.round(k * mob.exp / casts * 10) / 10, pace: Math.round(best.pace * 10) / 10, hits: k, skill: am.skill,
      hit: Math.round(hit * 100), map: mob.maps[0][0], mapId: mob.maps[0][2], count: mob.maps[0][1] });
  }
  return out.sort((a, b) => b.pace - a.pace || b.exp - a.exp);
}
// Where to train (2026-11-24): maps, not monsters. Everything on a map that this build can kill counts, by how many of it
// live there: a skill gathers from the whole map's crowd (Heal from its undead), each monster is fought the way rankWith
// fights it, and the map's pace is all their EXP over all the casts and walks it takes to clear them once. So a map of one
// monster gives rankWith's number. Monsters the build can't kill are left out, of the crowd too.
function rankMaps(s, cls, data, n, seed) {
  const models = fightModels(s, cls), byId = new Map(data.mobs.map(m => [m.id, m])), memo = new Map(), out = [];
  if (seed === undefined) seed = hash(JSON.stringify(s));
  const mobOf = id => byId.get(id) || (data.mapMobs && data.mapMobs[id] ? { id, ...data.mapMobs[id] } : null);
  const fight = (mob, all, undead) => {
    // the crowd only matters through how many each skill gathers, so most maps share a monster's fight
    const key = mob.id + ':' + models.map(am => crowdHits(am.undeadOnly ? undead : all, am.targets)).join();
    if (!memo.has(key)) memo.set(key, bestFight(s, mob, models, am => am.undeadOnly ? undead : all, Infinity, seed, n));
    return memo.get(key);
  };
  for (const [mapId, map, list] of data.maps || []) {
    let live = list.map(([id, count]) => ({ mob: mobOf(id), count })).filter(x => x.mob && x.mob.exp > 0), rows = [];
    for (let pass = 0; pass < 2 && live.length; pass++) {
      const all = live.reduce((a, x) => a + x.count, 0), undead = live.reduce((a, x) => a + (x.mob.undead ? x.count : 0), 0);
      rows = live.map(x => ({ ...x, f: fight(x.mob, all, undead) }));
      if (rows.every(r => r.f)) break;
      live = rows.filter(r => r.f); rows = [];
    }
    if (!rows.length || rows.some(r => !r.f)) continue;
    const exp = rows.reduce((a, r) => a + r.count * r.mob.exp, 0), steps = rows.reduce((a, r) => a + r.count * (r.f.casts + groupGap(r.f.k)) / r.f.k, 0);
    out.push({ mapId, map, pace: Math.round(exp / steps * 10) / 10, count: rows.reduce((a, r) => a + r.count, 0),
      mobs: rows.map(r => ({ id: r.mob.id, name: r.mob.name, level: r.mob.level, count: r.count, share: r.count * r.mob.exp / exp,
        casts: Math.round(r.f.casts * 100) / 100, hits: r.f.k, hit: Math.round(r.f.hit * 100), skill: r.f.am.skill })).sort((a, b) => b.share - a.share || a.id - b.id) });
  }
  return out.sort((a, b) => b.pace - a.pace || b.count - a.count || a.mapId - b.mapId);
}
// A Cleric in 2nd job with at least a point in Heal.
const hasHeal = (s, cls) => cls.id === 'cleric' && s.level >= ADVANCE && s.skills[HEAL] >= 1 && !!DATA.skills[HEAL];
/* ---------- EXP an hour ---------- */

// EXP to the next level, by level (the classic table: the client keeps it in the program, not the data files). Rimmah's
// Grind frames at 47 read 98,856 EXP as 17.79%, which is 555,680.
const EXP_TABLE = [0, 15, 34, 57, 92, 135, 372, 560, 840, 1242, 1716, 2360, 3216, 4200, 5460, 7050, 8840, 11040, 13716, 16680, 20216,
  24402, 28980, 34320, 40512, 47216, 54900, 63666, 73080, 83720, 95700, 108480, 122760, 138666, 155540, 174216, 194832, 216600, 240550,
  266682, 294216, 324240, 356916, 391160, 428280, 468450, 510420, 555680, 604416, 655200, 709716, 748608, 789631, 832902, 878545, 926689,
  977471, 1031036, 1087536, 1147132, 1209994, 1276301, 1346242, 1420016, 1497832, 1579913, 1666492, 1757815, 1854143, 1955750, 2062925];
// Seconds a pace step takes (one cast, or one cast's worth of walking to the next monster). Rimmah at 47 on Mummydogs at
// the Tomb made about 113K an hour on a friend's tracker (2026-10-31), where the ranking's pace is 19.1 EXP a step.
const STEP_SEC = 0.61;
const expHour = (pace, sec = STEP_SEC) => Math.round(pace * 3600 / sec / 100) * 100;
// Grinding hours from the start of s.level to toLevel at the best spot each level, following the guide's plan.
function hoursTo(s, cls, toLevel, sec = STEP_SEC, ap = planAP(s, cls)) {
  let h = 0;
  for (let lv = s.level; lv < toLevel; lv++) {
    const t = lv === s.level ? s : statsAt(s, cls, lv, ap), top = rankWith(t, cls, DATA, 150)[0];
    if (!top || !EXP_TABLE[lv]) return Infinity;
    h += EXP_TABLE[lv] / expHour(top.pace, sec);
  }
  return h;
}

// A run's minutes are its grinding minutes, idle time left out: expMinOf is a copy of GrindSession.expMinOf (this file
// never loads grind-session.js; builds-logic.test.js checks the two agree). A run saved with grinding seconds in its
// minutes, or with no minutes, keeps its clock; an older one counts only its minutes that gained or lost EXP, and the
// minute where grinding starts or stops as a part (its EXP against a slow full minute's).
function expMinOf(row) {
  const saved = row.exp_min != null ? row.exp_min : row.active_min || 0, ms = row.minutes;
  if (!Array.isArray(ms) || !ms.length || ms.some(m => !Array.isArray(m) || m.length > 5)) return saved;
  const on = ms.filter(m => m[1]), has = new Set(on.map(m => m[0])), full = m => has.has(m[0] - 1) && has.has(m[0] + 1);
  const usual = on.filter(full).map(m => Math.abs(m[1])).sort((a, b) => a - b), slow = usual[Math.floor((usual.length - 1) / 4)];
  const n = usual.length < 3 ? on.length : on.reduce((a, m) => a + (full(m) ? 1 : Math.min(1, Math.abs(m[1]) / slow)), 0);
  return Math.min(saved, Math.round(n * 1000) / 1000);
}
// Where to train: the player's own saved Grind sessions as EXP an hour for each map, solo apart from party. A run's
// grinding minutes and EXP are split by the party size saved with each of its minutes (a party of only you, or no party
// reading, is solo), so a run all one way gives the Grind's own number. A number counts when the run ended within
// RUN_LEVELS below the build's level and its solo or party minutes on the map, pooled over runs, reach RUN_MIN. Of several
// party sizes the one held longest shows. Runs outside those levels give old (the nearest level's, never today's number),
// and only while the map has no real number. Sessions don't say which character played.
const RUN_LEVELS = 3, RUN_MIN = 10;
function mapRuns(rows, level) {
  const maps = {}, out = {};
  for (const r of rows || []) {
    if (!r) continue;
    const lv = r.level_end || r.level_start, min = expMinOf(r);
    if (!lv || !(r.exp > 0) || !(min > 0)) continue;
    let parts = new Map(), W = 0, E = 0;
    // a minute weighs its grinding seconds; a run whose minutes carry none (an older run, or all zeros) weighs each minute with EXP as one.
    // Split by map too: a minute's eighth number is the map its EXP came from (since 2026-12-11), else the run's map
    const list = (Array.isArray(r.minutes) ? r.minutes : []).filter(Array.isArray), timed = list.some(m => m[5] > 0);
    for (const m of list) {
      const size = m[3] > 1 ? m[3] : 0, k = (m[7] != null ? m[7] : r.map_id) + ':' + size, w = timed ? m[5] || 0 : m[1] ? 1 : 0, p = parts.get(k) || { w: 0, e: 0, id: Number(m[7] != null ? m[7] : r.map_id), size };
      p.w += w; p.e += m[1] || 0; W += w; E += m[1] || 0; parts.set(k, p);
    }
    if (!(W > 0)) { parts = new Map([['', { w: 1, e: 1, id: Number(r.map_id), size: 0 }]]); W = E = 1; }
    const key = lv >= level - RUN_LEVELS && lv <= level ? 'now' : lv;
    for (const p of parts.values()) {
      const id = p.id, size = p.size;
      if (!id || !(p.w > 0)) continue;
      const at = maps[id] || (maps[id] = {}), pool = at[key] || (at[key] = new Map());
      const b = pool.get(size) || { min: 0, exp: 0, runs: 0, size, ids: new Set() };
      b.min += min * p.w / W; b.exp += r.exp * (E > 0 ? p.e / E : p.w / W); b.runs++; b.ids.add(r); pool.set(size, b);
    }
  }
  const hour = b => Math.round(b.exp / b.min * 60 / 100) * 100, row = b => ({ expHour: hour(b), min: Math.round(b.min * 10) / 10, runs: b.runs });
  const pick = pool => {
    const ok = [...pool.values()].filter(b => b.min >= RUN_MIN && b.exp > 0);
    return { solo: ok.find(b => !b.size), party: ok.filter(b => b.size).sort((a, b) => b.min - a.min || a.size - b.size)[0] };
  };
  for (const id of Object.keys(maps)) {
    const now = pick(maps[id].now || new Map()), o = {};
    if (now.solo) o.solo = row(now.solo);
    if (now.party) o.party = { ...row(now.party), size: now.party.size };
    // sessions behind the numbers shown (one that was solo then a party counts once)
    if (now.solo || now.party) o.runs = new Set([...(now.solo ? now.solo.ids : []), ...(now.party ? now.party.ids : [])]).size;
    if (!o.solo && !o.party) {
      const lvs = Object.keys(maps[id]).filter(k => k !== 'now').map(Number).sort((a, b) => Math.abs(a - level) - Math.abs(b - level) || a - b);
      for (const lv of lvs) {
        const p = pick(maps[id][lv]), b = p.solo || p.party;
        if (b) { o.old = { expHour: hour(b), level: lv, size: b.size }; break; }
      }
    }
    if (o.solo || o.party || o.old) out[id] = o;
  }
  return out;
}
// The one list: maps by the player's solo number, else their party number, else the estimate (est). A map is listed when
// it has WHERE_MIN or more monsters the build can kill, or a run of the player's own (an old one too, which never sorts).
const WHERE_MIN = 8, WHERE_ROWS = 5, WHERE_MORE = 15;
function whereList(maps, runs) {
  const out = [];
  for (const m of maps || []) {
    const r = runs && runs[m.mapId] || {}, real = !!(r.solo || r.party);
    if (m.count < WHERE_MIN && !real && !r.old) continue;
    out.push({ mapId: m.mapId, map: m.map, count: m.count, mobs: m.mobs, est: m.expHour, solo: r.solo || null, party: r.party || null, old: r.old || null, real, runs: r.runs || 0,
      sort: r.solo ? r.solo.expHour : r.party ? r.party.expHour : m.expHour });
  }
  return out.sort((a, b) => b.sort - a.sort || b.count - a.count || a.mapId - b.mapId);
}
// Seconds a step takes for this player, from their saved Grind sessions: those of 10 minutes or more within 5 levels of
// the build (sessions don't say which character, and an alt or older, weaker stats would skew it), each scored with the
// build's stats at the best monster the ranking has on that map. The median, or STEP_SEC when none fit.
// With maps (rankMaps rows) tuneSeconds also gives the map list's own clock, mapSec: the same runs scored against their
// whole map's pace (lower than its best monster's), so a map's estimate lands on what the player got there. Null when none fit.
const TUNE_MIN = 10, TUNE_LEVELS = 5;
function tuneSeconds(s, cls, rows, maps) {
  const rank = rankWith(s, cls, DATA), secs = [], mapSecs = [], paceOf = new Map((maps || []).map(m => [m.mapId, m.pace]));
  for (const r of rows || []) {
    const min = expMinOf(r), lv = r.level_end || r.level_start;
    if (!(min >= TUNE_MIN) || !(r.exp > 0) || !lv || Math.abs(lv - s.level) > TUNE_LEVELS) continue;
    const here = new Set(DATA.mobs.filter(m => m.maps.some(x => x[2] === Number(r.map_id))).map(m => m.id));
    const best = rank.filter(x => here.has(x.id)).reduce((b, x) => Math.max(b, x.pace), 0);
    if (best > 0) secs.push(best * 60 / (r.exp / min));
    const mp = paceOf.get(Number(r.map_id));
    if (mp > 0) mapSecs.push(mp * 60 / (r.exp / min));
  }
  const mid = a => { a.sort((x, y) => x - y); const n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : null; };
  const n = secs.length, mapSec = mid(mapSecs);
  return { sec: n ? mid(secs) : STEP_SEC, n, mapSec, mapN: mapSecs.length };
}
/* ---------- Skill paths ---------- */

// A class with a road's skill orders in place of its own.
const pathClass = (cls, path) => ({ ...cls, ...(path.order1 ? { order1: path.order1 } : {}), ...(path.order2 ? { skillOrder: path.order2 } : {}),
  ...(path.reset ? { reset: path.reset } : {}), ...(path.early ? { early: path.early } : {}) });
// A road's SP Reset ({ at, order2 }) on a class from pathClass, or null.
const resetOf = cls => cls.reset && typeof cls.reset === 'object' ? cls.reset : null;
// One road's levels: { level, t, cls, held, top, sig }, where held is every ranking row within HOLD of the level's best (none
// when nothing can be killed), each with the MP it would cost to gain that level there, and sig is the road's 2nd job points at
// that level (two roads that match at every level fold into one card). An early road (Sindit) plays its 1st job class (Lucky
// Seven with a claw) below its reset, with only 1st job points past 30, and the class's own from the reset, which skillsAt plays.
// A level only build has no points of its own, so each level holds what the road would hold by then (roadState). cache keeps
// rankWith's rows for a class and stats seen already, since roads that spend the same way rank the same.
function roadLevels(raw, clsId, road, levels, reach, levelOnly, cache) {
  const base = { level: raw.level, str: raw.str, dex: raw.dex, int: raw.int, luk: raw.luk, skills: { ...(raw.skills || {}) } };
  const opt = { reach, first: true };
  // MP to gain the level at a spot: groups to kill (the level's EXP over a group's) x casts a group x the skill's MP a cast
  const at = (lv, t, c) => {
    const key = c.id + '|' + JSON.stringify(t);
    let r = cache && cache.get(key);
    if (!r) { r = rankWith(t, c, DATA, ROAD_KILLS, undefined, opt); if (cache) cache.set(key, r); }
    const top = r.length ? r[0].pace : 0;
    const held = r.filter(x => x.pace >= HOLD * top).map(x => ({ ...x,
      mp: EXP_TABLE[lv] * x.casts * num((level(DATA.skills[x.skill], t.skills[x.skill]) || {}).mpCon) / (x.hits * x.exp) }));
    return { level: lv, t, cls: c, held, top };
  };
  const own = pathClass(CLASSES[clsId], road), s0 = validateStats(road.early ? base : raw, clsId).stats, ap0 = planAP(s0, own);
  const slot = slotOf(s0, own), ids = roadIds(clsId, slot);
  const sigOf = skills => ids.map(id => Number(skills[id]) || 0).join();
  const hold = (lv, skills) => levelOnly && lv >= ADVANCE ? { ...skills, ...roadState(road, clsId, 1 + 3 * (lv - ADVANCE), lv, slot) } : skills;
  let E = null;
  if (road.early && road.reset) {
    // the 1st job class with the road's 1st job order; from 30 a 2nd job form has no 1st job boxes, so the road's own 1st job at 29
    const ce = { ...CLASSES[road.early], order1: road.order1 }, se = validateStats(base, road.early).stats;
    E = { ce, se, ape: planAP(se, ce),
      job1: s0.level < ADVANCE ? skillsAt(se, ce, ADVANCE - 1, slotOf(se, ce)) : firstJobSkills(ce, ce.weaponSlot || ce.weapons[0]) };
  }
  return levels.map(lv => {
    let r;
    if (E && lv < road.reset.at) {
      const t = lv === E.se.level ? { ...E.se } : statsAt(E.se, E.ce, lv, E.ape);
      r = at(lv, lv >= ADVANCE ? { ...t, skills: E.job1 } : t, E.ce);
      r.sig = sigOf(hold(lv, skillsAt(s0, own, lv, slot)));
    } else {
      const t = roadStats(s0, own, lv, ap0);
      if (levelOnly && lv >= ADVANCE) {
        const before = t.skills;
        t.skills = hold(lv, t.skills);
        if (own.family === 'spell') t.magic += indieMagic(t.skills) - indieMagic(before);
      }
      r = at(lv, t, own);
      r.sig = sigOf(t.skills);
    }
    return r;
  });
}
// A road's levels folded into stops: from the current level, the held spot (monster and skill) that stays held for the
// longest run of levels, the first in rank order winning a tie, then the next stop from where it ends. A level with
// nothing held is skipped (gap). Hours and MP add up each stop's own spot at each of its levels, so the totals match the
// rows shown, not the best spot each level.
function foldStops(runs) {
  const stops = [];
  let i = 0, gap = false, hours = 0, mp = 0;
  while (i < runs.length) {
    if (!runs[i].held.length) { gap = true; i++; continue; }
    let best = null;
    for (const c of runs[i].held) {
      const hit = [];
      for (let j = i; j < runs.length; j++) { const m = runs[j].held.find(x => x.id === c.id && x.skill === c.skill); if (!m) break; hit.push(m); }
      if (!best || hit.length > best.hit.length) best = { c, hit };
    }
    const { c, hit } = best;
    hit.forEach((m, k) => { hours += EXP_TABLE[runs[i + k].level] / expHour(m.pace); mp += m.mp; });
    stops.push({ id: c.id, name: c.name, mobLevel: c.level, map: c.map, mapId: c.mapId, skill: c.skill, hits: c.hits,
      from: runs[i].level, to: runs[i + hit.length - 1].level, paces: hit.map(m => m.pace) });
    i += hit.length;
  }
  return { stops, gap, hours, mp };
}
// Every road for the class as cards, or null when it has none. opts.reach is the switch (monsters a cast, 1 to 4, else the
// class's start), opts.pick the road the player picked (pressing a card's head), opts.full the full pass, opts.target the level the
// roads run to (roadTarget when not given; the Mage guide's bands stop at 40 and 50). Hours are grinding hours to the
// target at the default clock. Kept for the last few forms and switch values: the guide reruns on every keystroke, and roads
// are the slow part. The first pass times the guide roads; the full pass starts from it and adds our own roads and the SP
// Reset line.
const pathMemo = new Map();
const setups = new WeakMap();
function comparePaths(raw, clsId, data, opts) {
  if (data) DATA = data;
  const R = REACH[clsId], want = opts && opts.reach, full = !!(opts && opts.full), pick = opts && opts.pick;
  const target = opts && Number.isInteger(opts.target) ? opts.target : null;
  const reach = R ? (Number.isInteger(want) && want >= 1 && want <= 4 ? want : R.start) : null;
  const key = clsId + JSON.stringify(raw) + '|' + reach + '|' + target;
  const memo = (k, make) => {
    if (!pathMemo.has(k)) { pathMemo.set(k, make()); if (pathMemo.size > 20) pathMemo.delete(pathMemo.keys().next().value); }
    return pathMemo.get(k);
  };
  // our own roads wait for the full pass, unless the player is on one or picked one: Next SP reads the first pass, so the
  // road it follows has to be the same in both
  const mids = (MODEL_ATTACKS[clsId] || []).map(modelId), rc0 = raw && typeof raw === 'object' ? recognize(raw, clsId) : null;
  const early = !!(rc0 && (mids.includes(rc0.road) || mids.includes(pick)));
  const first = memo(key + '|first', () => comparePathsNow(raw, clsId, reach, target));
  const withM = () => memo(key + '|models', () => first && withModels(first));
  const cp = full ? memo(key + '|full', () => first && { ...withM(), full: true, ...resetCands(withM(), first) }) : early ? withM() : first;
  if (!cp) return null;
  // the pick goes on a copy, so the memo stays the same for every pick. A pick that doesn't show (a road gone from the
  // table) falls back quietly; a pick folded into another card follows that card.
  const rc = cp.recog, holds = (c, id) => c.id === id || c.same.some(x => x.id === id);
  const pc = pick ? cp.cards.find(c => holds(c, pick)) || null : null;
  const offOf = c => Math.min(...[c.id, ...c.same.map(x => x.id)].map(id => rc && rc.off[id] != null ? rc.off[id] : Infinity));
  const follow = pc || (rc && rc.kind === 'levelonly' ? cp.cards[0] : null) || (rc && rc.road && cp.cards.find(c => holds(c, rc.road)))
    || cp.cards.filter(c => !c.model).reduce((b, c) => offOf(c) < offOf(b) ? c : b);
  return { ...cp, resetLine: full ? pickReset(cp, roadBar) : null, picked: pc ? pick : null, followed: follow.id };
}
// The SP Reset line's candidates, timed once in the full pass: every road on a shown card (folded ones too) that the points are
// not on, as a build with that road's points laid over the player's own stats at their level, to the same target as the cards.
// Never for a fresh or level only build. pickReset applies a bar to them, so a different bar doesn't time anything again.
function resetCands(cp, first) {
  const st = setups.get(first), rc = cp.recog, out = [];
  if (!st || !rc || rc.kind === 'fresh' || rc.kind === 'levelonly') return { resetCands: out };
  const have = [...ROADS[st.clsId], ...modelRoads(st.clsId, closestRoad(st.clsId, rc.off))];
  for (const c of cp.cards) for (const id of [c.id, ...c.same.map(x => x.id)]) {
    const road = have.find(r => r.id === id);
    if (road && rc.off[id] > rc.threshold && !out.some(o => o.road === id)) out.push({ road: id, name: road.name, hours: st.time(road) });
  }
  return { resetCands: out };
}
// The biggest saver among the candidates when it beats the fastest shown card by the bar, else null.
function pickReset(cp, bar) {
  const hrs = cp.cards.map(c => c.hours).filter(isFinite);
  if (!hrs.length || !cp.resetCands) return null;
  const best = Math.min(...hrs);
  const top = cp.resetCands.filter(o => isFinite(o.hours)).reduce((b, o) => !b || o.hours < b.hours ? o : b, null);
  const saves = top ? Math.round((best - top.hours) * 10) / 10 : 0;
  return top && saves >= bar(best) ? { road: top.road, name: top.name, hours: top.hours, saves } : null;
}
// Where a player's reset onto a road would land: null, or { road, name, hours, saves }. opts.reach is the switch, opts.bar the
// bar to beat (the full pass's own is roadBar).
function resetLine(raw, clsId, data, opts) {
  const cp = comparePaths(raw, clsId, data, { reach: opts && opts.reach, full: true });
  return cp ? pickReset(cp, (opts && opts.bar) || roadBar) : null;
}
function comparePathsNow(raw, clsId, reach, tgt) {
  const lv0 = Number(raw && raw.level), roads = ROADS[clsId];
  // from 70 there are no 2nd job points left to plan (the roads would read 0 hours to 70)
  if (!roads || !CLASSES[clsId] || !(lv0 >= 1) || lv0 >= NEXT_ADVANCE) return null;
  const cls = CLASSES[clsId], target = tgt || roadTarget(lv0), levels = Array.from({ length: Math.max(0, target - lv0) }, (_, i) => lv0 + i);
  const L = DATA.lemon, recog = recognize(raw, clsId), v = validateStats(raw, clsId), cache = new Map();
  const levelOnly = !!v.levelOnly, slot = slotOf(v.stats, cls);
  const run = road => {
    const runs = roadLevels(raw, clsId, road, levels, reach, levelOnly, cache), { stops, gap, hours, mp } = foldStops(runs);
    const lemons = gap || !L ? null : Math.round(mp / L.mp);
    // the road's next two skills: a level only build has the road's own points by now
    const sN = levelOnly && lv0 >= ADVANCE ? { ...v.stats, skills: { ...v.stats.skills, ...roadState(road, clsId, 1 + 3 * (lv0 - ADVANCE), lv0, slot) } } : v.stats;
    const next = [];
    for (const x of planSkills(sN, pathClass(cls, road)).steps)
      if (x.id && x.target > 1 && next.length < 2 && !next.some(n => n.id === x.id)) next.push({ id: x.id, target: x.target });
    return { sig: runs.map(r => r.sig).join('|'), card: { id: road.id, name: road.name, guides: road.guides || [], note: road.note || null,
      aim: road.aim, model: false, hours: gap ? Infinity : Math.round(hours * 10) / 10, lemons, mesos: lemons === null ? null : lemons * L.price,
      stops, next, same: [], resetAt: road.reset && lv0 < road.reset.at ? road.reset.at : null,
      off: recog && recog.off[road.id] != null ? recog.off[road.id] : null } };
  };
  const made = roads.map(run);
  // the road the points are on first, then the table's order; a later road that spends every point the same way at every
  // level from here folds into the first card that does
  const on = recog && recog.kind === 'on' ? made.find(m => m.card.id === recog.road) : null;
  const cards = [], sigs = [];
  for (const m of on ? [on, ...made.filter(x => x !== on)] : made) {
    const i = sigs.indexOf(m.sig);
    if (i >= 0) cards[i].same.push({ id: m.card.id, name: m.card.name });
    else { cards.push(m.card); sigs.push(m.sig); }
  }
  const res = { target, reach, reachSkill: REACH[clsId] ? REACH[clsId].skill : null, recog, cards, full: false, resetLine: null };
  // hours to the target if the player reset onto a road now: its points laid over their own skills at their level
  const time = road => {
    const rawX = { ...raw, skills: { ...(raw.skills || {}), ...roadState(road, clsId, recog.n, lv0, slot) } };
    const { gap, hours } = foldStops(roadLevels(rawX, clsId, road, levels, reach, false, cache));
    return gap ? Infinity : Math.round(hours * 10) / 10;
  };
  setups.set(res, { run, sigs, clsId, time });
  return res;
}
// The pass with our own roads in: each shows when its hours beat the fastest guide card's by the bar, or when the player is on
// it (first in the cards then); a copy that spends every point like a shown card is dropped, or folds into it when it's the
// road the points are on (and that card goes first). They come after the guide cards.
function withModels(cp) {
  const st = setups.get(cp), rc = cp.recog;
  if (!st || !MODEL_ATTACKS[st.clsId] || !rc || rc.kind === 'levelonly') return { ...cp };
  // sigs stays in step with cards: a sig is kept only for a card that is shown
  const cards = cp.cards.map(c => ({ ...c, same: [...c.same] })), sigs = [...st.sigs];
  const hrs = cards.map(c => c.hours).filter(isFinite), fastest = hrs.length ? Math.min(...hrs) : null;
  for (const m of modelRoads(st.clsId, closestRoad(st.clsId, rc.off))) {
    const { sig, card } = st.run(m), on = rc.road === m.id, beat = fastest !== null && card.hours <= fastest - roadBar(fastest), i = sigs.indexOf(sig);
    if (i >= 0) { if (on) { cards[i].same.push({ id: m.id, name: m.name }); cards.unshift(...cards.splice(i, 1)); sigs.unshift(...sigs.splice(i, 1)); } continue; }
    if (!on && !beat) continue;
    const g = (m.guides || [])[0] || {};
    card.model = true; card.beat = beat;
    card.credit = 'Not from a guide. ' + (g.by ? g.by + "'s order" : 'the ' + g.title + "'s order") + ' with ' + SHORT[m.attack] + ' maxed first' + (beat ? '; faster on our numbers' : '') + '.';
    if (on) { cards.unshift(card); sigs.unshift(sig); } else { cards.push(card); sigs.push(sig); }
  }
  return { ...cp, cards };
}
// The Overview's line about roads: which one the points are on and the next skill on it (or on the road it follows).
function roadLine(cp) {
  const rc = cp.recog, find = id => cp.cards.find(c => c.id === id || c.same.some(x => x.id === id));
  const nameOf = id => { const c = find(id); return !c ? '' : c.id === id ? c.name : c.same.find(x => x.id === id).name; };
  const skill = c => c && c.next[0] && DATA.skills[c.next[0].id] ? DATA.skills[c.next[0].id].name : null;
  if (rc && rc.kind === 'levelonly') return "Put in your skill points to see which road you're on.";
  if (rc && rc.kind === 'on') {
    // a pick of another card says whose next skill it is, so the line never names one Next SP doesn't follow
    const on = find(rc.road), f = find(cp.followed), away = !!cp.picked && !!f && f !== on, c = away ? f : on;
    return "Looks like you're on " + nameOf(rc.road) + '.' + (skill(c) ? (away ? ' Next on ' + c.name + ': ' : ' Next: ') + skill(c) + '.' : '');
  }
  if (rc && rc.kind === 'several') {
    const c = find(rc.fits[0]);
    return 'So far your points fit several roads.' + (skill(c) ? ' Next on ' + nameOf(rc.fits[0]) + ': ' + skill(c) + '.' : '');
  }
  const c = find(cp.followed);
  return (rc && rc.kind === 'own' ? 'Your own road so far.' : 'Every road starts here.') + (skill(c) ? ' Next on ' + c.name + ': ' + skill(c) + '.' : '');
}

// The Overview's where to train: a Cleric with Heal gets its best Heal spot and its best Holy Arrow spot, anyone else the
// two best spots; then the attack maxed (what the points still to come change), when it isn't yet.
function overviewSpots(s, cls, rank) {
  const name = id => DATA.skills[id] ? DATA.skills[id].name : '', atk = mainAttack(cls, phaseOf(cls, s.level), s.skills);
  const spots = (hasHeal(s, cls) ? [rank.find(r => r.skill === HEAL), rank.find(r => r.skill === atk)].filter(Boolean) : rank.slice(0, 2))
    .map(r => ({ label: name(r.skill) || name(atk), row: r }));
  const sk = DATA.skills[atk], cur = s.skills[atk] || 0;
  let maxed = null;
  if (sk && cur < sk.max) {
    const r2 = rankWith({ ...s, skills: { ...s.skills, [atk]: sk.max } }, cls, DATA, 150), r = r2.find(x => x.skill === atk) || r2[0];
    if (r) { r.expHour = expHour(r.pace); maxed = { label: name(atk) + ' maxed', row: r, more: sk.max - cur }; }
  }
  return { spots, maxed };
}
// Grinding hours over the forecast's stages (each level at its own top pace), to the forecast's last level.
function stageHours(s, stages) {
  let h = 0;
  for (const st of stages) for (let lv = st.from; lv <= st.to; lv++) if (lv < stages[stages.length - 1].to && EXP_TABLE[lv]) h += EXP_TABLE[lv] / expHour(st.paces[lv - st.from] || st.picks[0].pace);
  return h;
}

function rankMobs(raw, clsId, data) {
  DATA = data;
  const cls = CLASSES[clsId];
  if (!cls) return [];
  const v = validateStats(raw, clsId);
  return v.errors.length ? [] : rankWith(v.stats, cls, data);
}

/* ---------- Guide ---------- */

const STAT_NAME = { str: 'STR', dex: 'DEX', int: 'INT', luk: 'LUK', wat: 'weapon attack', mad: 'magic attack', crt: 'crit rate', acc: 'accuracy' };
const ARMOR = ['Hat', 'Top', 'Bottom', 'Overall', 'Shoes', 'Gloves', 'Cape', 'Earrings'];
const fits = (g, cls) => g.job === 0 || (g.job & cls.jobMask) !== 0;
const physical = cls => cls.family === 'claw' || cls.family === 'phys';
// The weapon type a guide plans around: the one held, else the class's first.
const slotOf = (s, cls) => { const g = cls.family === 'phys' && DATA.gear.find(x => x.id === s.weapon); return g ? g.slot : cls.weaponSlot || cls.weapons[0]; };

// Expected damage of one cast with a few stats changed (d), for "what is +1 of this worth".
function avgCast(s, cls, d) {
  d = d || {};
  if (physical(cls)) {
    const base = attackModel(s, cls), s2 = { ...s, critRate: s.critRate + (d.crt || 0) };
    for (const k of ['str', 'dex', 'int', 'luk']) s2[k] = s[k] + (d[k] || 0);
    const am = attackModel(s2, cls, base.W + (d.wat || 0));
    return am.hits * (am.range[0] + am.range[1]) / 2 * (1 + am.crit.rate * am.crit.dmg);
  }
  const s2 = { ...s, int: s.int + (d.int || 0), magic: s.magic + (d.mad || 0) + (d.int || 0) / 2 };
  const am = attackModel(s2, cls);
  return am.hits * (am.range[0] + am.range[1]) / 2;
}
const gainPct = (s, cls, d) => Math.round((avgCast(s, cls, d) / avgCast(s, cls) - 1) * 10000) / 100;

// 3 SP a level until the next job advancement, spent down the phase's skill order (prerequisites first). A road with an SP
// Reset Scroll plays its own order to the level before the reset, then puts every 2nd job point back down reset.order2 from zero:
// 1 + 3 * (at - 30) points at the reset level, then 3 a level (that row has no id).
function planSkills(s, cls) {
  let P = phaseOf(cls, s.level);
  const R = P.phase === 2 ? resetOf(cls) : null, slot = slotOf(s, cls), before = R && s.level < R.at, steps = [];
  if (R && !before) P = { ...P, order: R.order2 };
  const order = orderFor(cls, P, slot), ids = skillsFor(cls, s.level).filter(id => DATA.skills[id] && DATA.skills[id].job === P.job);
  const now = {}, plan = {};
  for (const id of ids) now[id] = plan[id] = s.skills[id] || 0;
  const atLevel = i => s.level + 1 + Math.floor(i / 3), add = (lvl, id, n) => ({ from: lvl.from, to: lvl.to, id, target: plan[id],
    text: DATA.skills[id].name + ' to ' + plan[id] + ' (' + n + (n === 1 ? ' point)' : ' points)') });
  let spare = spend(order, plan, 3 * ((before ? R.at - 1 : P.until) - s.level), (id, from, n) => steps.push(add({ from: atLevel(from), to: atLevel(from + n - 1) }, id, n)));
  if (before) {
    steps.push({ kind: 'sp', from: R.at, to: R.at, id: null, target: null,
      text: 'SP Reset Scroll at ' + R.at + ": your 2nd job points come back and go down this road's next order" });
    for (const id of ids) plan[id] = 0;
    const first = 1 + 3 * (R.at - 30), lvlOf = i => i < first ? R.at : R.at + 1 + Math.floor((i - first) / 3);
    spare = spend(orderFor(cls, { ...P, order: R.order2 }, slot), plan, first + 3 * (P.until - R.at),
      (id, from, n) => steps.push(add({ from: lvlOf(from), to: lvlOf(from + n - 1) }, id, n)));
  }
  return { now, plan, steps, spare, until: P.until };
}
// Spends points down a skill order into plan (only the ids it holds), prerequisites first; onAdd(id, pointsUsedBefore, added).
function spend(order, plan, points, onAdd) {
  let left = Math.max(0, points), used = 0;
  function raise(id, target) {
    for (const [rid, rlv] of Object.entries(DATA.skills[id].req || {})) if (plan[rid] !== undefined) raise(Number(rid), rlv);
    const add = Math.min(Math.max(0, target - plan[id]), left);
    if (!add) return;
    plan[id] += add; left -= add;
    if (onAdd) onAdd(id, used, add);
    used += add;
  }
  for (const [id, target] of order) if (plan[id] !== undefined && DATA.skills[id]) raise(id, Math.min(target, DATA.skills[id].max));
  return left;
}
// The skills of someone who followed the guide: 1 point at each advancement plus 3 a level, down each job's order.
function typicalSkills(cls, lv, slot) {
  const out = {}, jobs = [phaseOf(cls, Math.min(lv, ADVANCE - 1))].concat(lv >= ADVANCE ? [phaseOf(cls, lv)] : []);
  for (const P of jobs) {
    const start = P.phase === 1 ? ADV1(cls.id) : ADVANCE, end = P.phase === 1 ? Math.min(lv, ADVANCE - 1) : lv;
    const plan = {};
    for (const id of Object.keys(DATA.skills).map(Number)) if (DATA.skills[id].job === P.job) plan[id] = 0;
    // A warrior's 2nd job still swings Power Strike, so the attack carries its 1st job points in.
    if (P.attack !== undefined && plan[P.attack] === undefined) plan[P.attack] = out[P.attack] || 0;
    spend([[P.attack, 1]].concat(orderFor(cls, P, slot)), plan, 1 + 3 * (end - start));
    // The attack always has a point, even when its prerequisite took the only one (Double Shot at 10).
    if (P.attack !== undefined && plan[P.attack] < 1) plan[P.attack] = 1;
    Object.assign(out, plan);
  }
  return out;
}

// The weapon tiers ahead of a level in one weapon type: the lowest second stat each level needs.
function weaponTiers(s, cls, slot, until) {
  const tiers = {};
  for (const g of DATA.gear) if (g.slot === slot && fits(g, cls) && g.level > s.level && g.level <= until) {
    const t = tiers[g.level];
    if (!t || g.req[cls.reqStat] < t.need) tiers[g.level] = { need: g.req[cls.reqStat], name: g.name.replace(/^\S+ /, ''), full: g };
  }
  return tiers;
}
// 5 AP a level into the main stat, except what the next weapon needs in its second stat, put in just before that level.
function planAP(s, cls) {
  // AP doesn't change at a job advancement, so the plan runs to 70 in either job.
  const until = NEXT_ADVANCE, tiers = weaponTiers(s, cls, slotOf(s, cls), until);
  // Points not spent yet (AP left) are a row of their own at your level, before the next level up.
  const per = {}, left = s.apLeft || 0, first = left ? s.level : s.level + 1, cap = lv => lv === s.level ? left : 5;
  for (let lv = first; lv < until; lv++) per[lv] = { req: 0, why: '' };
  let have = s[cls.reqStat];
  for (const T of Object.keys(tiers).map(Number).sort((a, b) => a - b)) {
    let need = tiers[T].need - have;
    if (need <= 0) continue;
    have += need;
    for (let lv = T - 1; lv >= first && need > 0; lv--) {
      const take = Math.min(cap(lv) - per[lv].req, need);
      if (take <= 0) continue;
      per[lv].req += take; need -= take; per[lv].why = 'So you can wear a ' + tiers[T].name + ' at ' + T + ' (it needs ' + tiers[T].need + ' ' + STAT_NAME[cls.reqStat] + ').';
      per[lv].wear = { name: tiers[T].name, level: T, need: tiers[T].need };
    }
  }
  const rows = [];
  for (let lv = first; lv < until; lv++) {
    const p = per[lv], main = cap(lv) - p.req, now = lv === s.level;
    const put = p.req ? p.req + ' ' + STAT_NAME[cls.reqStat] + (main ? ', ' + main + ' ' + STAT_NAME[cls.mainStat] : '') : cap(lv) + ' ' + STAT_NAME[cls.mainStat];
    const why = p.why || 'Your main stat, it adds the most damage.';
    const last = rows[rows.length - 1];
    if (last && !last.now && !now && last.put === put && last.why === why && last.to === lv - 1) last.to = lv;
    else rows.push({ from: lv, to: lv, put, why, req: p.req, ...(now ? { now: true } : {}), ...(p.wear ? { wear: p.wear } : {}) });
  }
  return rows;
}

// The best item per level tier in each slot, scored by what it adds to this class's damage.
function planGear(s, cls) {
  const atk = physical(cls) ? 'wat' : 'mad', until = phaseOf(cls, s.level).until;
  const score = g => (g.inc[atk] || 0) * 6 + (g.inc[cls.mainStat] || 0) + (g.inc.crt || 0) * 1.5 + (g.inc[cls.reqStat] || 0) * 0.3;
  const out = [];
  for (const slot of [slotOf(s, cls)].concat(ARMOR)) {
    const best = {};
    for (const g of DATA.gear) {
      if (g.slot !== slot || !fits(g, cls) || g.level < s.level - 12 || g.level > until || !(score(g) > 0)) continue;
      if (!best[g.level] || score(g) > score(best[g.level])) best[g.level] = g;
    }
    const rows = Object.values(best).sort((a, b) => a.level - b.level).slice(0, 4)
      .map(g => ({ id: g.id, level: g.level, name: g.name, inc: g.inc, craft: g.craft, slots: g.slots, cozy: g.cozy || null }));
    if (rows.length) out.push({ slot, rows });
  }
  return out;
}

/* ---------- Scrolls ---------- */

// Stats with a few gains applied (d), the way avgCast applies them: magic attack and INT/2 into a mage's magic,
// weapon attack into the physical W override.
function withGain(s, cls, d) {
  const s2 = { ...s, skills: s.skills };
  for (const k of ['str', 'dex', 'int', 'luk']) s2[k] = s[k] + (d[k] || 0);
  if (physical(cls)) { s2.critRate = s.critRate + (d.crt || 0); s2.W = attackModel(s, cls).W + (d.wat || 0); }
  else s2.magic = s.magic + (d.mad || 0) + (d.int || 0) / 2;
  return s2;
}

// How a gain plays at your spot: the Train tab's simulation rerun on the few monsters that matter, with the dice
// pinned to your stats as they are now, so the only thing that changes is the gain.
function spotModel(s, cls, rank, seed = hash(JSON.stringify(s))) {
  const ids = new Set(rank.slice(0, 6).map(m => m.id)), mobs = DATA.mobs.filter(m => ids.has(m.id));
  const memo = {}, at = d => memo[JSON.stringify(d)] || (memo[JSON.stringify(d)] = rankWith(withGain(s, cls, d), cls, { ...DATA, mobs }, 150, seed));
  // Your spot is the Train tab's pick; the gains are measured on it, so both tabs name the same monster.
  const base = at({}), here = rank[0] && base.find(m => m.id === rank[0].id);
  const pct = rows => { const m = here && rows.find(x => x.id === here.id); return m ? Math.round((m.pace / here.pace - 1) * 1000) / 10 : 0; };
  return { here, base, at, pct, gain: d => here ? pct(at(d)) : 0 };
}

// Where you stand: how much more magic or weapon attack keeps raising EXP an hour at your spot, where it stops
// helping (stops), when it only starts helping past +5 (starts), and when nothing to +40 moves your spot (flat), how much
// it takes for one cast fewer.
function standing(s, cls, spot) {
  const { here, at, pct } = spot;
  if (!here) return null;
  const stat = physical(cls) ? 'wat' : 'mad', castsAt = add => (at({ [stat]: add }).find(m => m.id === here.id) || here).casts;
  const steps = [5, 10, 15, 20, 25, 30, 35, 40].map(add => { const rows = at({ [stat]: add }); return { add, pct: pct(rows), mob: rows[0].name }; });
  const top = steps[steps.length - 1].pct, flat = top < 1, first = steps.find(x => x.pct >= 1);
  let stops = null;
  if (top >= 1) {
    const i = steps.findIndex(x => top - x.pct < 1);
    let lo = i ? steps[i - 1].add : 0, hi = steps[i].add;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; top - pct(at({ [stat]: mid })) < 1 ? hi = mid : lo = mid; }
    stops = hi;
  }
  let fewer = null;
  if (flat) {
    const goal = here.casts - 1 + 0.05;
    let hi = null, lo = 0;
    for (let add = 10; add <= 80; add += 10) { if (castsAt(add) <= goal) { hi = add; break; } lo = add; }
    if (hi !== null) { while (hi - lo > 1) { const mid = (lo + hi) >> 1; castsAt(mid) <= goal ? hi = mid : lo = mid; } fewer = hi; }
  }
  const far = at({ [stat]: 40 });
  const moved = far.find(m => m.id !== here.id && (spot.base.find(b => b.id === m.id) || m).casts - m.casts >= 0.3);
  return { mob: here.name, skill: here.skill, casts: here.casts, stat, steps, starts: first && first.add > 5 ? first.add : null, stops: flat ? null : stops, flat, fewer, next: moved ? moved.name : null };
}

// The bracket (2026-12-06): where to train on the main attack only (a Cleric's Heal never sets it), and for each monster how
// much more magic or weapon attack takes one cast off the kill. A row's strip is 13 squares, now to +60 in steps of 5, each
// the share of kills done in `target` casts or fewer. starts, half and every are the first + where that share passes 5%,
// 50% and 98%, everyAlt the same in the main stat. The best step is the row whose every time reach pays most. route is
// How to get there: leveling on the AP plan, then the scrolls (planScrolls' rows), each with the levels where the best step
// lands half the time and every time, and the cheapest rows that reach it together marked.
const BRACKET_N = 500, SQUARES = 13, SQUARE = 5, SURE = 0.98, LEVELS_AHEAD = 20;
function bracket(s, cls, scrolls, ap, swaps = [], seed = hash(JSON.stringify(s))) {
  const stat = physical(cls) ? 'wat' : 'mad', alt = cls.mainStat, memo = new Map(), lvMemo = new Map();
  const statsFor = lv => lv === s.level ? s : lvMemo.get(lv) || (lvMemo.set(lv, statsAt(s, cls, lv, ap)), lvMemo.get(lv));
  // one monster at a level with a gain: the kills per cast count and the pace (dice pinned to your stats now)
  const sim = (mob, d = {}, lv = s.level) => {
    const key = mob.id + '@' + lv + JSON.stringify(d);
    if (memo.has(key)) return memo.get(key);
    const t = withGain(statsFor(lv), cls, d), am = attackModel(t, cls), f = fightOf(t, mob, am, mob.maps[0][1], Infinity);
    let out = null;
    if (f.hit * f.mult > 0 && mob.hp / (f.avg || 1e-9) <= 25) {
      const c = killCounts({ hp: mob.hp, range: f.range, acts: am.acts, hits: am.hits, crit: am.crit, hit: f.hit, mult: f.mult }, makeRng(seed ^ mob.id), BRACKET_N);
      const mean = c.reduce((a, n, i) => a + n * i, 0) / BRACKET_N;
      if (mean <= 20) out = { c, mean, pace: f.k * mob.exp / (mean + groupGap(f.k)), skill: am.skill };
    }
    memo.set(key, out);
    return out;
  };
  const share = (r, target) => r ? r.c.slice(0, target + 1).reduce((a, n) => a + n, 0) / BRACKET_N : 0;
  // the first + (0 to max) of key where the share passes goal, by halving (more only ever helps)
  // (sq: the shares at each square already known, for the strip's own stat)
  const reach = (mob, target, goal, key, max = (SQUARES - 1) * SQUARE, sq) => {
    const at = add => sq && add % SQUARE === 0 && add / SQUARE < sq.length ? sq[add / SQUARE] : share(sim(mob, add ? { [key]: add } : {}), target);
    if (at(max) < goal) return null;
    let lo = 0, hi = max;
    while (lo < hi) { const mid = (lo + hi) >> 1; at(mid) >= goal ? hi = mid : lo = mid + 1; }
    return hi;
  };
  // rank on the quick guess, simulate the front of it
  const am0 = attackModel(s, cls);
  const cands = DATA.mobs.map(mob => ({ mob, guess: fightOf(s, mob, am0, mob.maps[0][1], Infinity).guess })).filter(x => x.guess > 0)
    .sort((a, b) => b.guess - a.guess).slice(0, 10).map(x => ({ mob: x.mob, now: sim(x.mob) })).filter(x => x.now)
    .sort((a, b) => b.now.pace - a.now.pace || b.mob.exp - a.mob.exp).slice(0, 6);
  const rowOf = ({ mob, now }) => {
    const common = now.c.map((n, i) => n / BRACKET_N >= 0.1 ? i : 0).filter(Boolean), lo = Math.min(...common), hi = Math.max(...common);
    const mode = now.c.indexOf(Math.max(...now.c)), target = mode - 1;
    const row = { id: mob.id, name: mob.name, level: mob.level, skill: now.skill, pace: Math.round(now.pace * 10) / 10, casts: mode,
      other: lo < mode ? lo : hi > mode ? hi : null, solid: lo, dim: hi - lo, target, strip: null, starts: null, half: null, every: null, everyAlt: null, then: null };
    if (target < 1) return row;
    // shortcut: past the first square where every kill takes target casts or fewer, the squares and paces repeat it
    // (more could still shave the odd kill below target); simulate them if the passing check ever looks off.
    const sq = [], paces = [];
    for (let i = 0, r; i < SQUARES; i++) {
      if (!i || sq[i - 1] < 1) r = sim(mob, i ? { [stat]: i * SQUARE } : {});
      sq.push(share(r, target)); paces.push(r.pace);
    }
    row.strip = sq.map(x => Math.round(x * 100));
    row.paces = paces;
    if (sq[0] < 0.05) row.starts = reach(mob, target, 0.05, stat, undefined, sq);
    row.half = reach(mob, target, 0.5, stat, undefined, sq);
    row.every = reach(mob, target, SURE, stat, undefined, sq);
    if (row.every !== null) row.then = Math.round(sim(mob, { [stat]: row.every }).pace * 10) / 10;
    return row;
  };
  // past the top three, only monsters near them on EXP an hour now can pass one inside the strip
  const all = cands.filter((x, i) => i < 3 || x.now.pace >= 0.8 * cands[2].now.pace).map(rowOf), rows = all.slice(0, 3);
  // a monster further down that passes one of the top three somewhere on the strip joins them
  for (const r of all.slice(3)) {
    if (rows.length >= 5 || !r.paces) continue;
    for (let i = 1; i < SQUARES && !r.passes; i++) {
      const by = rows.find(x => x.paces && r.paces[i] > x.paces[i]);
      if (by) r.passes = { name: by.name, at: i * SQUARE };
    }
    if (r.passes) rows.push(r);
  }
  for (const r of rows) {
    delete r.paces;
    if (r.every) r.everyAlt = reach(DATA.mobs.find(m => m.id === r.id), r.target, SURE, alt, 100);
  }
  const best = rows.filter(r => r.every !== null).reduce((a, r) => !a || r.then > a.then || r.then === a.then && r.every < a.every ? r : a, null);
  const bestStep = best && { id: best.id, name: best.name, add: best.every, target: best.target, pace: best.then };

  // How to get there: the levels where the best step lands with a gain on top of leveling.
  const levelsWith = d => {
    if (!best) return { half: null, every: null, end };
    const mob = DATA.mobs.find(m => m.id === best.id);
    // the first level from lo where the share passes goal, by halving (leveling only ever adds damage)
    const first = (lo, goal) => {
      const ok = lv => share(sim(mob, d, lv), best.target) >= goal;
      if (!ok(end)) return null;
      let hi = end;
      while (lo < hi) { const mid = (lo + hi) >> 1; ok(mid) ? hi = mid : lo = mid + 1; }
      return hi;
    };
    const half = first(s.level, 0.5);
    return { half, every: half === null ? null : first(half, SURE), end };
  };
  // the AP plan stops at the next job advancement, so leveling is only played to there
  const end = Math.max(s.level, Math.min(s.level + LEVELS_AHEAD, NEXT_ADVANCE));
  const sum = list => list.reduce((d, r) => { for (const k in r.gain) d[k] = (d[k] || 0) + r.gain[k]; return d; }, {});
  const level = levelsWith({});
  // levels sooner, every time against every time, else half against half
  const gap = l => level.every !== null && l.every !== null ? level.every - l.every : level.half !== null && l.half !== null ? level.half - l.half : null;
  // one row a slot: planScrolls' cheapest family per 1% damage on it (two families on one pair of gloves can't both go on)
  // and the swaps (swapRows), all in order of mesos per 1% damage
  const paid = scrolls.filter((c, i) => c.deal && !scrolls.slice(0, i).some(x => x.deal && x.slot === c.slot)).map(c => ({ slot: c.slot, item: c.item, itemId: c.itemId, read: c.read, slots: c.slots, family: c.family, stat: c.stat, tier: c.deal.tier,
    price: c.deal.price, cost: c.deal.cost, sure: c.deal.rate === 100, lo: c.deal.lo, hi: c.deal.hi, expect: c.deal.expect, per1: c.deal.per1,
    gain: { [c.stat]: c.deal.expect }, dmg: c.deal.dmg })).concat(swaps).sort((a, b) => a.per1 - b.per1);
  for (const r of paid) { r.levels = levelsWith(r.gain); r.sooner = gap(r.levels); r.marked = false; }
  // marked: of the rows that get you there sooner, the cheapest (per 1% damage, planScrolls' order) until they reach the
  // best step together, else all of them
  const need = bestStep ? gainPct(s, cls, { [stat]: bestStep.add }) : Infinity;
  // (a swap and a scroll on the same slot can't both go on, so one a slot)
  for (const r of paid.filter(x => x.sooner > 0)) { if (paid.some(x => x.marked && x.slot === r.slot)) continue; r.marked = true; if (gainPct(s, cls, sum(paid.filter(x => x.marked))) >= need) break; }
  const marked = paid.filter(r => r.marked), set = marked.length > 1 ? { cost: marked.reduce((a, r) => a + r.cost, 0), levels: levelsWith(sum(marked)) } : null;
  if (set) set.sooner = gap(set.levels);
  // the ringed square: where the marked rows put you, as the same damage in the strip's stat
  let ring = null;
  if (marked.length) {
    const goal = gainPct(s, cls, sum(marked));
    ring = 0;
    while (ring < (SQUARES - 1) * SQUARE && gainPct(s, cls, { [stat]: ring + 1 }) <= goal) ring++;
    ring = Math.round(ring / SQUARE);
  }
  return { stat, alt, rows, best: bestStep, ring, route: { level, rows: paid, set } };
}

// Scroll families that raise this class's damage, one card per slot you have an item in: Lesser, Intermediate and
// Greater side by side with what filling the item's slots should get you (odds x gain), its damage and EXP an hour at
// your spot, and with a Cozy price, the cost and the cost of each 1% of damage.
// worn (readTip's gear, keepWorn's map): a read slot plans on the real item and its slots left (read: true), an unread
// one on the guide's usual item, clean
function planScrolls(s, cls, gear, spot, worn) {
  const useful = usefulStats(cls), out = [];
  for (const f of DATA.scrolls) {
    if (!useful.includes(f.stat) || !f.tiers) continue;
    const armor = ARMOR.includes(f.slot), w = !worn ? null : armor ? worn[f.slot] : worn.Weapon && worn.Weapon.kind === f.slot ? worn.Weapon : null;
    // another kind of weapon in hand, or an overall on where the guide plans a top (and the other way): not this family
    if (worn && !w && (armor ? (f.slot === 'Overall' ? worn.Top || worn.Bottom : (f.slot === 'Top' || f.slot === 'Bottom') && worn.Overall) : worn.Weapon)) continue;
    const g = gear.find(x => x.slot === f.slot);
    const cur = w ? { name: w.name, id: w.id, slots: w.slots, cozy: (DATA.gear.find(x => x.id === w.id) || {}).cozy } : g && g.rows.filter(r => r.level <= s.level).pop();
    if (!cur || !cur.slots) continue;
    const tiers = f.tiers.map(t => {
      const expect = Math.round(cur.slots * t.rate / 100 * t.gain * 10) / 10, dmg = gainPct(s, cls, { [f.stat]: expect });
      const cost = t.price ? cur.slots * t.price : null;
      const range = gainRange(cur.slots, t.rate, t.gain);
      return { tier: t.tier, rate: t.rate, cozy: t.cozy, price: t.price, sales: t.sales, src: t.src, hene: t.hene, expect, lo: range.lo, hi: range.hi, trusted: trusted(t), dmg, exp: spot.gain({ [f.stat]: expect }),
        cost, per1: cost && dmg > 0 ? Math.round(cost / dmg) : null };
    });
    // The deal and the sort rest on trusted prices only; per1 stays on every priced tier for the Compare table.
    const good = tiers.filter(t => t.trusted && t.per1 !== null);
    const deal = good.length ? good.reduce((a, b) => b.per1 < a.per1 ? b : a) : null;
    const show = deal || tiers.reduce((a, b) => b.dmg > a.dmg ? b : a);
    out.push({ slot: f.slot, family: f.family, stat: f.stat, slots: cur.slots, item: cur.name, itemId: cur.id, itemCozy: cur.cozy || null, read: !!w, tiers, deal, show,
      best: deal ? deal.per1 : null, top: Math.max(...tiers.map(t => t.dmg)) });
  }
  return out.sort((a, b) => (a.best === null) - (b.best === null) || (a.best - b.best) || b.top - a.top);
}

/* ---------- Worn gear, read from hovered tooltips (screen.js readTip, spec 2026-12-06 path brackets gear) ---------- */

// the stats a scroll is worth buying for
const usefulStats = cls => physical(cls) ? ['wat', cls.mainStat, 'crt'] : ['mad', cls.mainStat];
// how far under its clean number a dropped item's total can sit
const TIP_SWING = { str: 3, dex: 3, int: 3, luk: 3, wat: 6, mad: 6 };
const STATS4 = ['str', 'dex', 'int', 'luk'];
// A tooltip read checked against the one item it names: { slot, kind, id, name, slots, v } to keep, or null when two
// items share the picture or a number can't be that item's (a blank beats a wrong number). slot is the armor slot or
// 'Weapon', kind the weapon's type
function wornFrom(read) {
  const items = ((read && read.ids) || []).map(id => DATA.gear.find(g => g.id === id)).filter(Boolean);
  if (items.length !== 1 || items[0].slot === 'Shield') return null;
  const g = items[0], v = read.vals || {};
  if (!Number.isInteger(read.slots) || read.slots < 0 || read.slots > g.slots) return null;
  for (const k in TIP_SWING) if ((v[k] || 0) < (g.inc[k] || 0) - TIP_SWING[k]) return null;
  return { slot: ARMOR.includes(g.slot) ? g.slot : 'Weapon', kind: g.slot, id: g.id, name: g.name, slots: read.slots, v: { ...v } };
}
// worn with one more item on: a new hover takes its slot, and an overall takes the top's and bottom's (and back)
function keepWorn(worn, w) {
  const out = { ...(worn || {}), [w.slot]: w };
  if (w.slot === 'Overall') { delete out.Top; delete out.Bottom; }
  if (w.slot === 'Top' || w.slot === 'Bottom') delete out.Overall;
  return out;
}
// The items a class could have on at a level (readTip's list to look through)
const wearable = (cls, level) => DATA.gear.filter(g => g.slot !== 'Shield' && fits(g, cls) && g.level <= level).map(g => g.id);
// The strip's slots: the weapon, then every armor slot a useful scroll goes on, then whatever else was read
function wornSlots(cls, worn) {
  const scroll = ARMOR.filter(a => DATA.scrolls.some(f => f.slot === a && f.tiers && usefulStats(cls).includes(f.stat)));
  const has = k => worn && worn[k], out = ['Weapon', ...scroll.filter(a => !(a === 'Overall' ? has('Top') || has('Bottom') : (a === 'Top' || a === 'Bottom') && has('Overall')))];
  return out.concat(Object.keys(worn || {}).filter(k => !out.includes(k)));
}
// How much of the gear is in, from the stat window alone: its four stats hold 25 points at level 1 and 5 more a level,
// so anything over that is gear (buffs too, which is why this is a hint and never a gate). { owed, seen }, owed null
// before the four stats are known (assumed: the ones validateStats filled in with a guess)
function wornCount(s, worn, assumed) {
  const seen = Object.values(worn || {}).reduce((n, w) => n + STATS4.reduce((a, k) => a + (w.v[k] || 0), 0), 0);
  const known = s && STATS4.every(k => Number.isFinite(s[k]) && !(assumed || []).includes(k)) && Number.isFinite(s.level);
  return { seen, owed: known ? Math.max(0, STATS4.reduce((a, k) => a + s[k], 0) - (25 + 5 * (s.level - 1) - (s.apLeft || 0))) : null };
}

/* ---------- Upgrade or wait (step 3, 2026-12-08): swaps and the next gear set from the read totals ---------- */

// the stats on an item that raise this class's damage, as a gain map (v: a read item's totals or a clean item's inc)
const usefulOf = (cls, v) => Object.fromEntries(usefulStats(cls).filter(k => v[k]).map(k => [k, v[k]]));
const diff = (a, b) => { const d = { ...a }; for (const k in b) d[k] = (d[k] || 0) - b[k]; for (const k in d) if (!d[k]) delete d[k]; return d; };
// The gear a worn slot can hold: the same weapon type, or the same armor slot, that the class can wear
const sameSlot = (cls, w) => DATA.gear.filter(g => g.slot === w.kind && fits(g, cls) && g.id !== w.id);
// a read item as a planning row: { slot, kind, id, name, level, slots, v }
const wornItems = worn => Object.values(worn || {}).map(w => ({ ...w, kind: w.kind || w.slot, level: (DATA.gear.find(g => g.id === w.id) || {}).level || 0 }));
// what stops you wearing g today: a stat short, or the level
const needsOf = (s, g) => STATS4.filter(k => g.req[k] > (s[k] || 0)).map(k => ({ k, need: g.req[k], have: s[k] || 0 }))
  .concat(g.level > s.level ? [{ k: 'level', need: g.level, have: s.level }] : []);
// The cheapest sure thing scroll (100%) for a slot kind that raises a useful stat, with a trusted price: { stat, gain, price }
function sureScroll(s, cls, kind) {
  let best = null;
  for (const f of DATA.scrolls) {
    if (f.slot !== kind || !f.tiers || !usefulStats(cls).includes(f.stat)) continue;
    const t = f.tiers.find(x => x.rate === 100 && trusted(x));
    if (!t) continue;
    const dmg = gainPct(s, cls, { [f.stat]: t.gain });
    if (dmg > 0 && (!best || t.price / dmg < best.price / best.dmg)) best = { stat: f.stat, gain: t.gain, price: t.price, dmg };
  }
  return best;
}
// Swap rows for How to get there: per read slot, the item you can wear now (level and stats) with a trusted Cozy price
// that buys the most damage per meso over what you wear, clean. Same shape as a scroll row, with swap, from and gain.
function swapRows(s, cls, worn) {
  const out = [];
  for (const w of wornItems(worn)) {
    const have = usefulOf(cls, w.v);
    let best = null;
    for (const g of sameSlot(cls, w)) {
      if (needsOf(s, g).length || !trusted(g)) continue;
      const gain = diff(usefulOf(cls, g.inc), have), dmg = gainPct(s, cls, gain);
      if (dmg > 0 && (!best || g.price / dmg < best.per1)) best = { swap: true, slot: w.kind, from: w.name, item: g.name, itemId: g.id, read: true, slots: g.slots,
        cost: g.price, price: g.price, sales: g.sales, gain, dmg, per1: Math.round(g.price / dmg) };
    }
    if (best) out.push(best);
  }
  return out;
}
// Next gear set, upgrade or wait: a row per read slot with the best item for the class in the next ten levels of gear
// above what you wear (any you could wear or not), its change clean, what it needs, and the bar: your item finished with
// sure thing scrolls (fin), plus one (beats), plus the points moved to wear it (beatsPaid: short stats come out of your
// main stat). A row is worth it when the next item finished beats yours finished, after those points, and the meso it
// costs over finishing yours buys each 1% damage for no more than per1Bar (How to get there's cheapest row). null
// before any gear is read.
function nextSet(s, cls, worn, per1Bar) {
  const items = wornItems(worn);
  if (!items.length) return null;
  const main = cls.mainStat, rows = [];
  for (const w of items) {
    const pool = sameSlot(cls, w).filter(g => g.level > w.level && gainPct(s, cls, usefulOf(cls, g.inc)) > 0);
    if (!pool.length) continue;
    const lo = Math.min(...pool.map(g => g.level));
    const next = pool.filter(g => g.level < lo + 10).reduce((a, g) => { const d = gainPct(s, cls, usefulOf(cls, g.inc)) - gainPct(s, cls, usefulOf(cls, a.inc)); return d > 0 || !d && g.level < a.level ? g : a; });
    const have = usefulOf(cls, w.v), change = diff(usefulOf(cls, next.inc), have), sure = sureScroll(s, cls, w.kind);
    // the stat the bar is told in: the sure scroll's, else the one worth most on the next item (one it can reach)
    const big = k => gainPct(s, cls, { [k]: next.inc[k] || 0 });
    const key = sure ? sure.stat : usefulStats(cls).reduce((a, k) => big(k) > big(a) ? k : a);
    const needs = needsOf(s, next), short = needs.filter(n => n.k !== 'level' && n.k !== main).reduce((a, n) => Math.max(a, n.need - n.have), 0);
    const add = n => sure ? n * sure.gain : 0, fin = (have[key] || 0) + add(w.slots), ends = (next.inc[key] || 0) + add(next.slots);
    // the points moved, as the same damage in the key stat
    const lost = short ? -gainPct(s, cls, { [main]: -short }) : 0;
    let paid = 0;
    while (paid < 200 && lost > 0 && gainPct(s, cls, { [key]: paid }) < lost) paid++;
    const finDmg = gainPct(s, cls, sure ? { [sure.stat]: add(w.slots) } : {}), finCost = sure ? w.slots * sure.price : 0;
    const endDmg = gainPct(s, cls, { ...change, [key]: (change[key] || 0) + add(next.slots) }) - lost;
    const cost = trusted(next) ? next.price + (sure ? next.slots * sure.price : 0) : null;
    const per1 = cost !== null && endDmg > finDmg ? Math.round((cost - finCost) / (endDmg - finDmg)) : null;
    rows.push({ slot: w.slot, wearing: { id: w.id, name: w.name, level: w.level, slots: w.slots, v: w.v },
      next: { id: next.id, name: next.name, level: next.level, slots: next.slots, inc: next.inc, price: trusted(next) ? next.price : null, sales: next.sales, cozy: next.cozy || null },
      change, clean: gainPct(s, cls, change), needs, key, fin, ends, beats: fin + 1, beatsPaid: fin + 1 + paid, sure, cost, per1, worth: per1 !== null && per1 <= per1Bar });
  }
  const worth = rows.filter(r => r.worth).sort((a, b) => a.per1 - b.per1);
  // the row that comes closest: the one whose finished next item gets nearest your finished item, in the key stat
  const close = rows.filter(r => r.per1 !== null).sort((a, b) => a.per1 - b.per1)[0] || null;
  return { rows, verdict: worth.length ? 'worth' : 'wait', best: worth[0] || null, close, bar: per1Bar };
}

// The most likely outcomes of `slots` tries at rate% (each gaining `gain`), taken from likeliest down until they cover 85%.
function gainRange(slots, rate, gain) {
  const p = rate / 100, pm = [];
  let c = 1;
  for (let k = 0; k <= slots; k++) {
    pm.push(c * Math.pow(p, k) * Math.pow(1 - p, slots - k));
    c = c * (slots - k) / (k + 1);
  }
  const order = pm.map((q, k) => ({ q, k })).filter(x => x.q > 0).sort((a, b) => b.q - a.q || a.k - b.k);
  let cover = 0, lo = Infinity, hi = -Infinity;
  for (const x of order) {
    cover += x.q; lo = Math.min(lo, x.k); hi = Math.max(hi, x.k);
    if (cover >= 0.85 - 1e-9) break;
  }
  return { lo: lo * gain, hi: hi * gain, avg: Math.round(slots * p * gain * 10) / 10 };
}
const FEW_SALES = 5;
const trusted = t => t.price != null && (t.src !== 'sold3d' || t.sales >= FEW_SALES);
// The scrolls' prices by the source picked: each tier keeps the file's own (Cozy's) and gets HeneFM's usual price in its place.
// One HeneFM hasn't got has no price: Cozy's never stands in. rows: /api/fm's items, icons: loot-icons' items
function reprice(data, hene, rows, icons) {
  const byName = new Map();
  if (hene && rows && icons) for (const id in rows) {
    const [price, shops] = rows[id], name = icons[id] && icons[id][1].trim(), was = byName.get(name);
    if (name && price > 0 && (!was || shops > was.sales)) byName.set(name, { price, sales: shops, src: 'hene', hene: id });
  }
  for (const f of data.scrolls) for (const t of f.tiers) {
    t.was = t.was || { price: t.price, sales: t.sales, src: t.src, hene: null };
    Object.assign(t, hene ? byName.get(f.family + ' Scroll: ' + t.tier) || { price: null, sales: 0, src: 'hene', hene: null } : t.was);
  }
}
const FEW_SHOPS = 3;
const bestScroll = scrolls => scrolls.find(c => c.deal) || scrolls.reduce((a, b) => !a || b.top > a.top ? b : a, null);
const money = n => n >= 999500 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
const plural = n => /y$/.test(n) ? n.slice(0, -1) + 'ies' : /(ch|sh|x)$/.test(n) ? n + 'es' : /s$/.test(n) ? n : n + 's';
// "7 Lessers on a Fairy Wand" and "+0 to +6 INT, average +3" (or "+14 magic attack" when the range is one number):
// shared by the Best scroll tile and the Scrolls tab row so they can't drift apart.
const aItem = name => (/^[aeiou]/i.test(name) ? 'an ' : 'a ') + name;
const dealName = (c, t) => plain(c.slots, t.tier) + ' on ' + aItem(c.item);
const gainText = (c, t) => t.lo === t.hi ? '+' + t.lo + ' ' + STAT_NAME[c.stat] : '+' + t.lo + ' to +' + t.hi + ' ' + STAT_NAME[c.stat] + ', average +' + t.expect;

// What +1, +5 and +10 of each stat is worth to you in damage, and +10 in EXP an hour at your spot.
function worthTable(s, cls, spot) {
  const atk = physical(cls) ? 'wat' : 'mad';
  const keys = [atk, cls.mainStat, ...['str', 'dex', 'int', 'luk'].filter(k => k !== cls.mainStat), ...(physical(cls) ? ['crt'] : [])];
  const cap = k => STAT_NAME[k].length > 3 ? STAT_NAME[k][0].toUpperCase() + STAT_NAME[k].slice(1) : STAT_NAME[k];
  const rows = keys.map(k => {
    const d = [1, 5, 10].map(n => gainPct(s, cls, { [k]: n }));
    return { what: cap(k), stat: k, d, exp10: d[2] > 0 ? spot.gain({ [k]: 10 }) : null };
  });
  return rows.slice(0, 2).concat(rows.slice(2).sort((a, b) => b.d[2] - a.d[2]));
}

// What's ahead: the next weapon worth buying, the job advancement, and the next skill in the plan.
function planNext(s, cls, P, skills, W) {
  const out = [], slot = slotOf(s, cls), key = physical(cls) ? 'wat' : 'mad';
  const up = DATA.gear.filter(g => g.slot === slot && fits(g, cls) && g.level > s.level && g.level <= P.until && (g.inc[key] || 0) > (W || 0))
    .sort((a, b) => a.level - b.level || (b.inc[key] || 0) - (a.inc[key] || 0))[0];
  if (up) {
    const needs = ['str', 'dex', 'int', 'luk'].filter(k => up.req[k]).map(k => up.req[k] + ' ' + STAT_NAME[k]).join(' and ');
    out.push({ kind: 'gear', level: up.level, name: up.name, gain: Math.round((up.inc[key] || 0) - (W || 0)), stat: STAT_NAME[key], needs,
      text: up.name + ' (' + (up.inc[key] || 0) + ' ' + STAT_NAME[key] + ')' + (needs ? ', it needs ' + needs : '') + '.' });
  }
  if (P.phase === 1) out.push({ kind: 'job', level: ADVANCE, text: '2nd job advancement: talk to ' + P.branch.npc + ' and become a ' + cls.name + '.' });
  const step = skills.steps.find(x => x.id);
  if (step) out.push({ kind: 'skill', level: step.from, text: 'Start ' + step.text + '.' });
  return out.sort((a, b) => a.level - b.level);
}

// roads: the Skill paths switch and pick ({ reach, pick }); the road it follows drives Next SP, the Points tab and the forecast.
function buildGuide(raw, clsId, data, roads) {
  DATA = data;
  const cls = CLASSES[clsId];
  if (!cls) return { ok: false, errors: ['Pick your class.'] };
  const lv = Number(raw && raw.level), br = BRANCHES[branchOf(clsId)];
  if (Number.isInteger(lv) && lv >= 1 && lv < br.advance) return { ok: false, beginner: true, advance: br.advance, npc: br.npc };
  const v = validateStats(raw, clsId);
  if (v.errors.length) return { ok: false, errors: v.errors };
  const s = v.stats, P = phaseOf(cls, s.level), am = attackModel(s, cls), sum = am.range[0] + am.range[1];
  const paths = comparePaths(raw, clsId, undefined, roads);
  const followed = paths && (ROADS[clsId].find(x => x.id === paths.followed) || modelRoads(clsId, closestRoad(clsId, paths.recog.off)).find(x => x.id === paths.followed));
  // the followed road's orders (the player's pick, else the road the points are on, else the closest) drive Next SP, the
  // Points tab and the forecast (an early road's too, since skillsAt plays its reset)
  const planCls = followed ? pathClass(cls, followed) : cls;
  // a level only build has no points of its own, so the plan starts from what the followed road holds by now (as its card does)
  const sp = v.levelOnly && followed && s.level >= ADVANCE ? { ...s, skills: { ...s.skills, ...roadState(followed, clsId, 1 + 3 * (s.level - ADVANCE), s.level, slotOf(s, cls)) } } : s;
  if (sp !== s && cls.family === 'spell') sp.magic += indieMagic(sp.skills) - indieMagic(s.skills);
  const gear = planGear(s, cls), skills = planSkills(sp, planCls), slot = slotOf(s, cls), rank = rankWith(s, cls, data), ap = planAP(s, cls), spot = spotModel(s, cls, rank);
  const stages = forecast(sp, planCls, ap);
  const worn = (raw && raw.worn) || null, scrolls = planScrolls(s, cls, gear, spot, worn), b = bracket(s, cls, scrolls, ap, swapRows(s, cls, worn));
  const bar = Math.min(...b.route.rows.filter(r => r.per1).map(r => r.per1));
  const held = cls.family === 'phys' && DATA.gear.find(x => x.id === s.weapon);
  const weapon = physical(cls) ? { id: held ? held.id : null, slot, name: held ? held.name : null, wat: held ? held.inc.wat || 0 : null, W: am.W } : null;
  for (const r of rank) r.expHour = expHour(r.pace);
  return withMaps({ ok: true, sec: STEP_SEC, phase: P.phase, estimated: am.estimated || null, weapon, assumed: v.assumed, stats: s,
    attack: { min: Math.round(am.acts ? Math.min(...am.acts.map(a => a[1])) : am.range[0]), max: Math.round(am.acts ? Math.max(...am.acts.map(a => a[2])) : am.range[1]), avg: Math.round(sum / 2 * am.hits), skill: am.skill },
    heal: hasHeal(s, cls) ? (h => ({ min: h.range[0], max: h.range[1], level: s.skills[HEAL], targets: h.targets }))(attackModel(s, cls, undefined, HEAL)) : null,
    paths, overview: overviewSpots(s, cls, rank), ranked: rank, train: rank.slice(0, 10), here: rank[0] || null, tryNext: worthTry(rank, s.level, rank[0] && rank[0].id), stages,
    stageHours: stageHours(s, stages),
    skills, ap, gear, next: planNext(s, cls, P, skills, physical(cls) ? am.W : bestWeapon(slot, s.level, 'mad')),
    scrolls, worn, wornCount: wornCount(s, worn, v.assumed), bracket: b, nextSet: nextSet(s, cls, worn, bar), standing: standing(s, cls, spot), worth: worthTable(s, cls, spot), prices: data.prices || null }, s, cls, data);
}
// g.maps, ranked the first time it is asked for: a guide is built far more often (every forecast, every test) than the
// Train page is opened, and ranking every map costs about as much as the rest of the guide.
function withMaps(g, s, cls, data) {
  let maps = null;
  return Object.defineProperty(g, 'maps', { enumerable: false, get() {
    if (!maps) { DATA = data; maps = rankMaps(s, cls, data); for (const m of maps) m.expHour = expHour(m.pace); }
    return maps;
  } });
}

/* ---------- The road ahead ---------- */

// Monsters above your level, up to 8 levels up, that you hit at least 70% of the time: worth trying now.
const worthTry = (rank, lv, nowId) => rank.filter(m => m.level > lv && m.level <= lv + 8 && m.hit >= 70 && m.id !== nowId).slice(0, 3);

/* ---------- Drops ---------- */

// Who drops what, from community-data/drops.json folded into builds.json as data.drops (no rates: nobody has them).
// These take data as a parameter so they work before the guide has set DATA.
const gearById = (() => { const memo = new WeakMap(); return data => {
  if (!memo.has(data)) memo.set(data, new Map((data.gear || []).map(g => [g.id, g])));
  return memo.get(data);
}; })();
const WEAPON_SLOTS = new Set([...Object.keys(WEAPONS), 'Wand', 'Staff']);
// A monster's drops for a class and level, useful first: gear the class wears within 10 levels either way (wearable now
// before soon, then highest level first), then scrolls, ores, and everything else in the sheet's order.
function dropGroups(mobId, clsId, lv, data) {
  const list = data.drops && data.drops.mobs[mobId];
  if (!list) return null;
  const cls = CLASSES[clsId], gear = gearById(data), out = { mine: [], scrolls: [], ores: [], rest: [], total: list.length };
  for (const id of list) {
    const name = data.drops.names[id] || '', g = gear.get(id), e = { id, name };
    if (g) Object.assign(e, { slot: g.slot, level: g.level, soon: g.level > lv });
    const mine = g && cls && fits(g, cls) && g.level >= lv - 10 && g.level <= lv + 10 && (!WEAPON_SLOTS.has(g.slot) || cls.weapons.includes(g.slot));
    (mine ? out.mine : Math.floor(id / 10000) === 204 ? out.scrolls : / Ore$/.test(name) ? out.ores : out.rest).push(e);
  }
  out.mine.sort((a, b) => a.soon - b.soon || b.level - a.level);
  return out;
}
// Lowercase letters, digits and single spaces, so "cats eye" finds Cat's Eye and "(" finds nothing.
const shortItem = n => window.ItemNames ? window.ItemNames.shortName(n) : n, shortFam = f => window.ItemNames ? window.ItemNames.shortFam(f) : f, nameTip = n => window.ItemNames ? window.ItemNames.tip(n) : {};   // pixel-icons.js
const normName = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
// Items on the drop list whose name holds the query: names that start with it first, then shorter, then A to Z. One entry
// per item id, so the few names two items share (Lemon, Blue Moon) show twice.
function findItems(query, data) {
  const q = normName(query);
  if (!q || !data.drops) return [];
  return Object.entries(data.drops.names).map(([id, name]) => ({ id: +id, name, n: normName(name), short: normName(shortItem(name)) })).filter(x => x.n.includes(q) || x.short.includes(q))
    .sort((a, b) => (b.n.startsWith(q) || b.short.startsWith(q)) - (a.n.startsWith(q) || a.short.startsWith(q)) || a.name.length - b.name.length || (a.n < b.n ? -1 : a.n > b.n ? 1 : a.id - b.id))
    .slice(0, 8).map(({ id, name }) => ({ id, name }));
}
// Every monster that drops an item. ranked: rows of the guide's ranking, by EXP an hour, then kills an hour (EXP an hour
// over its EXP: with no drop rates, more kills is more tries). weak: in the mob list but not ranked for this build.
// others: not in the mob list (bosses, too few on any map), with the map they spawn on most, or none.
function droppers(itemId, ranked, data) {
  const d = data.drops, out = { ranked: [], weak: [], others: [] };
  if (!d) return out;
  const ids = new Set(Object.keys(d.mobs).filter(m => d.mobs[m].includes(itemId)).map(Number)), seen = new Set();
  for (const r of ranked) if (ids.has(r.id)) { out.ranked.push({ ...r, kills: Math.round(r.expHour / r.exp) }); seen.add(r.id); }
  out.ranked.sort((a, b) => b.expHour - a.expHour || b.kills - a.kills);
  for (const m of data.mobs) if (ids.has(m.id) && !seen.has(m.id)) out.weak.push({ id: m.id, name: m.name, level: m.level, map: m.maps[0][0], mapId: m.maps[0][2] });
  for (const id of ids) if (d.others[id]) out.others.push({ id, ...d.others[id] });
  out.weak.sort((a, b) => a.level - b.level);
  out.others.sort((a, b) => a.level - b.level);
  return out;
}
// The map's page on meowdb (it has Find path here): the client map id padded to 9 digits, or it says Map Not Found.
const meowMap = mapId => 'https://meowdb.com/msclassic/maps/' + String(mapId).padStart(9, '0');
const JOB_NAMES = [[1, 'Warrior'], [2, 'Magician'], [4, 'Bowman'], [8, 'Thief']];
const wearers = job => job === 0 ? 'Any class' : JOB_NAMES.filter(([bit]) => job & bit).map(([, n]) => n).join(' or ');
const kindOf = (id, name) => Math.floor(id / 10000) === 204 ? 'Scroll' : / Ore$/.test(name) ? 'Ore'
  : ({ 1: 'Equip', 2: 'Use', 3: 'Setup', 4: 'Etc' })[Math.floor(id / 1000000)] || 'Etc';

// The best weapon of a type this class can wear by a level, by its attack (weapon attack, or magic attack for mages).
function bestGearAt(cls, slot, lv) {
  const key = physical(cls) ? 'wat' : 'mad';
  return DATA.gear.filter(g => g.slot === slot && fits(g, cls) && g.level <= lv).reduce((b, g) => !b || (g.inc[key] || 0) > (b.inc[key] || 0) ? g : b, null);
}
// Skills at a later level for someone who follows the guide: the 1st job's order to 29, then 1 point at 30 and 3 a level.
// A road with an SP Reset: its own order to the level before the reset, then every 2nd job point back down reset.order2 from zero
// (an early road, Lucky Seven with a claw, also puts its 1st job attack back and lays the class's own 1st job over it).
function skillsAt(s, cls, lv, slot) {
  const out = { ...s.skills };
  // lead: the leading point goes to the attack the build leads with (Thunder Bolt for a Bolt first Wizard, not Cold Beam);
  // a reset road writes its order out in full, so it leads with nothing
  const run = (P, points, lead = true) => {
    const plan = {};
    for (const id of Object.keys(DATA.skills).map(Number)) if (DATA.skills[id].job === P.job) plan[id] = out[id] || 0;
    if (P.attack !== undefined && plan[P.attack] === undefined) plan[P.attack] = out[P.attack] || 0;
    spend((lead ? [[mainAttack(cls, P, out), 1]] : []).concat(orderFor(cls, P, slot)), plan, points);
    Object.assign(out, plan);
  };
  const P0 = phaseOf(cls, s.level), R = resetOf(cls);
  if (R) {
    const P2 = phaseOf(cls, Math.max(lv, ADVANCE)), after = { ...P2, order: R.order2 };
    if (P0.phase === 2 && s.level >= R.at) run(after, 3 * (lv - s.level), false);
    else {
      // before the reset: the road's own order, 1st job to 29 (when still under 30) then 2nd job
      const to = Math.min(lv, R.at - 1);
      if (P0.phase === 1) {
        run(P0, 3 * (Math.min(to, ADVANCE - 1) - s.level), false);
        if (to >= ADVANCE) run(P2, 1 + 3 * (to - ADVANCE), false);
      } else run(P0, 3 * (to - s.level), false);
      if (lv >= R.at) {
        for (const id of Object.keys(DATA.skills).map(Number)) if (DATA.skills[id].job === P2.job) out[id] = 0;
        if (cls.early) { out[CLASSES[cls.early].attack1] = 0; Object.assign(out, firstJobSkills(CLASSES[cls.id], slot)); }
        run(after, 1 + 3 * (lv - 30), false);
      }
    }
    return out;
  }
  if (P0.phase === 2) run(P0, 3 * (lv - s.level));
  else {
    run(P0, 3 * (Math.min(lv, ADVANCE - 1) - s.level));
    if (lv >= ADVANCE) run(phaseOf(cls, lv), 1 + 3 * (lv - ADVANCE));
  }
  return out;
}
// The character at a later level following the plan: AP rows, skill order, and the best weapon they can wear by then.
// Only the stats typed now are real; everything after is the guide's own plan.
function statsAt(s, cls, lv, ap) {
  const d = { str: 0, dex: 0, int: 0, luk: 0 }, slot = slotOf(s, cls), key = physical(cls) ? 'wat' : 'mad';
  for (const r of ap) for (let l = r.from; l <= Math.min(r.to, lv); l++) { d[cls.reqStat] += r.req; d[cls.mainStat] += 5 - r.req; }
  const t = { ...s, level: lv, skills: skillsAt(s, cls, lv, slot) };
  for (const k in d) t[k] = s[k] + d[k];
  const held = cls.family === 'phys' && DATA.gear.find(x => x.id === s.weapon), now = bestGearAt(cls, slot, s.level), then = bestGearAt(cls, slot, lv);
  const cur = held ? held.inc.wat || 0 : now ? now.inc[key] || 0 : 0, gain = Math.max(0, (then ? then.inc[key] || 0 : 0) - cur);
  if (physical(cls)) {
    t.W = attackModel(s, cls).W + gain;
    t.acc = s.acc + baseAcc(cls, t) - baseAcc(cls, s);
    if (cls.family === 'phys') { const a = passives(s.skills, cls, slot), b = passives(t.skills, cls, slot);
      t.acc += b.acc - a.acc; t.critRate = Math.min(100, s.critRate + b.rate - a.rate); t.critDmg = s.critDmg + b.dmg - a.dmg; }
  } else {
    t.magic = s.magic + Math.floor(d.int / 2) + gain;
    t.acc = s.acc + (lv - s.level);
  }
  return t;
}
// The guide's 1st job at 29 (Magic Claw 20 and Energy Bolt 1 for a mage), for a 2nd job form, which has no 1st job boxes.
function firstJobSkills(cls, slot) {
  const job1 = BRANCHES[branchOf(cls.id)].job1, all = typicalSkills(cls, ADVANCE - 1, slot), out = {};
  for (const [id, n] of Object.entries(all)) if (DATA.skills[id] && DATA.skills[id].job === job1) out[id] = n;
  return out;
}
// The Magic skills add on their own (Meditation), summed at each skill's level.
const indieMagic = skills => Object.entries(skills || {}).reduce((t, [id, n]) => t + num((level(DATA.skills[id], n) || {}).indieMad), 0);
// A Skill paths road at a level: the build as typed at its own level, else the plan played forward (statsAt). From 30 the
// guide's 1st job sits under the points (typed ones win), and a mage gains the Meditation Magic the road adds beyond what's
// typed now, so Magic read with Meditation running is never counted twice. Always a copy, never s0 itself.
function roadStats(s0, cls, lv, ap) {
  const t = lv === s0.level ? { ...s0, skills: { ...s0.skills } } : statsAt(s0, cls, lv, ap);
  if (lv >= ADVANCE) {
    t.skills = { ...firstJobSkills(cls, slotOf(s0, cls)), ...t.skills };
    if (cls.family === 'spell') t.magic += indieMagic(t.skills) - indieMagic(s0.skills);
  }
  return t;
}
// The next 10 levels (or to 70) as stages: the ranking rerun at each level, grouped while the top pick holds. A one level
// blip folds into the stage before it (or after, at the start), and each stage says what changed to start it.
function forecast(s, cls, ap) {
  const end = Math.max(s.level, Math.min(s.level + 10, NEXT_ADVANCE)), slot = slotOf(s, cls), runs = [];
  for (let lv = s.level; lv <= end; lv++) {
    const t = lv === s.level ? s : statsAt(s, cls, lv, ap), r = rankWith(t, cls, DATA, 150);
    if (r.length) runs.push({ lv, t, r });
  }
  const byLv = {};
  for (const x of runs) byLv[x.lv] = x;
  let st = [];
  for (const x of runs) {
    const last = st[st.length - 1];
    if (last && last.top === x.r[0].id) last.to = x.lv;
    else st.push({ from: x.lv, to: x.lv, top: x.r[0].id, run: x });
  }
  for (let i = 0; i < st.length - 1; i++) if (st[i].from === st[i].to && st.length > 1) {
    if (i > 0) st[i - 1].to = st[i].to; else { st[1].from = st[0].from; st[1].run = st[0].run; st[1].top = st[0].top; }
    st.splice(i, 1); i = -1;
  }
  // Neighbours with the same pick after folding become one.
  st = st.reduce((a, x) => { const l = a[a.length - 1]; if (l && l.top === x.top) l.to = x.to; else a.push(x); return a; }, []);
  return st.map((x, i) => {
    const r = x.run.r, picks = [r[0]].concat(r[1] && r[1].pace >= 0.9 * r[0].pace ? [r[1]] : []);
    // The latest change in the 3 levels leading into the stage, so a reason from long before doesn't take the credit.
    let why = '';
    for (let lv = x.from; i && !why && lv > Math.max(st[i - 1].from, x.from - 3); lv--)
      why = whyStage(byLv[lv - 1].t, byLv[lv].t, cls, slot, r[0], lv === x.from ? st[i - 1].run.r[0] : null, x.from);
    // each level's own top pace, for the hours it takes (the stage's picks are from its first level)
    return { from: x.from, to: x.to, picks, why, paces: runs.filter(y => y.lv >= x.from && y.lv <= x.to).map(y => y.r[0].pace) };
  });
}
// What changed from level a to the next level b of the plan: the 2nd job, a skill the stage's pick uses maxing or
// taking over from the last stage's (was, only at the stage's first level), a better weapon, any skill maxed. Changes
// before the stage's first level (from) say their level.
function whyStage(a, b, cls, slot, pick, was, from) {
  const at = b.level < from ? ' at ' + b.level : '';
  if (a.level < ADVANCE && b.level >= ADVANCE) return '2nd job at ' + ADVANCE;
  const maxed = id => DATA.skills[id] && DATA.skills[id].name && b.skills[id] >= DATA.skills[id].max && !(a.skills[id] >= DATA.skills[id].max);
  if (maxed(pick.skill)) return DATA.skills[pick.skill].name + ' maxed' + at;
  if (was && pick.skill !== was.skill) return DATA.skills[pick.skill].name + ' ' + b.skills[pick.skill] + ' takes over';
  const wa = bestGearAt(cls, slot, a.level), wb = bestGearAt(cls, slot, b.level);
  if (wb && wb !== wa) return wb.name + ' at ' + wb.level;
  const any = Object.keys(b.skills).map(Number).find(maxed);
  return any ? DATA.skills[any].name + ' maxed' + at : '';
}

// The ability points, skill points and upgrades ahead as one list by level, split at the next milestone (the next level a
// weapon needs the second stat, the next weapon, or the job advancement), and at least 5 levels ahead.
function pointsPlan(g) {
  const lv = g.stats.level, order = { up: 0, job: 1, ap: 2, sp: 3 };
  const events = [
    ...g.ap.map(a => ({ kind: 'ap', from: a.from, to: a.to, now: a.now, text: a.put, note: a.wear ? 'so you can wear a ' + a.wear.name + ' at ' + a.wear.level + ' (needs ' + a.wear.need + ')' : 'your main stat' })),
    ...g.skills.steps.map(st => ({ kind: 'sp', from: st.from, to: st.to, text: st.text })),
    ...g.next.filter(n => n.kind !== 'skill').map(n => ({ kind: n.kind === 'gear' ? 'up' : 'job', from: n.level, to: n.level, text: n.kind === 'gear' ? 'Equip ' + n.name : n.text })),
  ].sort((a, b) => a.from - b.from || order[a.kind] - order[b.kind]);
  const marks = [...g.ap.filter(a => a.wear).map(a => a.wear.level), ...g.next.filter(n => n.kind !== 'skill').map(n => n.level)].filter(x => x > lv);
  const horizon = Math.max(lv + 5, marks.length ? Math.min(...marks) : 0);
  return { horizon, until: events.length ? Math.max(...events.map(e => e.to)) : lv,
    shown: events.filter(e => e.from <= horizon), rest: events.filter(e => e.from > horizon) };
}

/* ---------- UI ---------- */

const INPUTS = { level: [['level', 'Level']], str: [['str', 'STR']], dex: [['dex', 'DEX']], int: [['int', 'INT']], luk: [['luk', 'LUK']],
  magic: [['magic', 'Magic']], acc: [['acc', 'Accuracy']], atk: [['atkMin', 'Attack low'], ['atkMax', 'Attack high']],
  crit: [['critRate', 'Crit rate %'], ['critDmg', 'Crit damage %']], weapon: [['weapon', 'Weapon'], ['wat', 'Weapon attack']] };
const ASSUMED_LABEL = { ...LABEL, atkMin: 'attack range', atkMax: 'attack range', skills: 'attack skill level' };
// read: boxes the screen reader filled ('v:luk', 's:4100000'), marked until the player edits them
// form.from: where the numbers came from, for a Something off? report ('mine' or 'community' for a loaded build, 'read'
// for Read from game, none when typed by hand), and form.edited once the player changed something after that
// lastPic: the picture Read from game read last ({ img, at }), kept for a report until the next one or a reload
// find: the Train tab's item finder ({ q typed, id picked }), not saved anywhere; findBox is built once and kept
// firstVisit: no form kept on this device yet, so the class pills start open
const ui = { deps: null, data: null, root: null, form: { cls: 'cleric', v: {}, s: {} }, firstVisit: true, timer: 0, read: new Set(), lastPic: null,
  find: { q: '', id: null }, findBox: null, findG: null };
const FROM = ['mine', 'community', 'read', 'friend'];
const E = (...a) => ui.deps.el(...a);
const fieldsOf = cls => cls.fields.flatMap(f => INPUTS[f]).concat([['apLeft', 'AP left']]);
const formLevel = () => Number(ui.form.v.level) || ADVANCE;
// The weapon the form shows: the picked one when this class can hold it, else the best for the level.
const formWeapon = cls => weaponOf(cls, formLevel(), ui.form.v.weapon);
const fmt = n => Math.round(n).toLocaleString('en-US');

function loadForm() {
  try {
    const f = JSON.parse(ui.deps.store.get('bt.calc'));
    if (f && CLASSES[f.cls]) { ui.form = { cls: f.cls, v: f.v || {}, s: f.s || {}, ...(FROM.includes(f.from) ? { from: f.from } : {}), ...(f.edited === true ? { edited: true } : {}),
      ...(f.gear && typeof f.gear === 'object' && !Array.isArray(f.gear) ? { gear: Object.fromEntries(Object.entries(f.gear).filter(([, w]) => w && Number.isInteger(w.id) && Number.isInteger(w.slots) && w.v && typeof w.v === 'object')), ...(f.gearDone === true ? { gearDone: true } : {}) } : {}) }; ui.firstVisit = false; }
  } catch { /* nothing saved yet */ }
}
// The Overlay's "Full path on the site": #builds/fighter?level=47&…&t=<when read, ms>, made by steps.rs link(). Puts that character in the
// form and the address back to #builds. Anything odd in it and the page stays as it was (false).
function takeLink() {
  const link = window.btLink; window.btLink = null;   // index.html took it out of the address before anything else ran
  if (!link) return false;
  const [, cls, rest] = /^#builds\/([a-z]+)\?(.*)$/.exec(link) || [], q = new URLSearchParams(rest), v = {};
  for (const k of [...BASE_KEYS, ...DETAIL_KEYS]) if (q.has(k)) v[k] = q.get(k);
  const t = Number(q.get('t')), whole = k => /^\d{1,5}$/.test(v[k]) && Number(v[k]) <= (k === 'level' ? 200 : LIMIT[k]);
  if (!Object.hasOwn(CLASSES, cls || '') || BASE_KEYS.some(k => !(k in v)) || !Object.keys(v).every(whole) || Number(v.level) < 1 || !(t > 0 && t < 8.64e15)
    || 'atkMin' in v !== 'atkMax' in v || Number(v.atkMin) > Number(v.atkMax) || 'critRate' in v !== 'critDmg' in v) return false;
  // the same character, by its class and level: the skills, weapon and gear given here before are still its own
  const old = ui.form, same = old.cls === cls && old.from !== 'friend' && old.from !== 'community' && Number(old.v.level) <= Number(v.level);
  const { weapon, wat } = old.v, kept = same && !blank(weapon) ? { weapon, wat } : {};
  ui.form = { cls, v: { ...kept, ...v }, s: same ? old.s : {}, from: 'read', ...(same && old.gear ? { gear: old.gear, ...(old.gearDone ? { gearDone: true } : {}) } : {}) };
  ui.read = new Set(Object.keys(v).map(k => 'v:' + k));
  ui.editing = null; ui.loaded = null; ui.linked = t; ui.firstVisit = false;
  // a link has no name in it, and a second character can be the same class: Save build asks for the name again
  ui.lastIgn = ''; ui.deps.store.set('bt.ign', '');
  saveForm();
  if (window.track) window.track('overlay_link', { cls });
  return true;
}
function renderLinked() {
  const line = ui.root && ui.root.querySelector('#b-linked'), m = Math.max(0, Math.floor((Date.now() - ui.linked) / 60000));
  if (!line) return;
  line.hidden = !ui.linked;
  const ago = (n, word) => n + ' ' + word + (n === 1 ? '' : 's') + ' ago';
  if (ui.linked) line.textContent = 'From your Overlay, read ' + (m < 1 ? 'just now' : m < 60 ? ago(m, 'minute') : m < 2880 ? ago(Math.floor(m / 60), 'hour') : ago(Math.floor(m / 1440), 'day'));
}
// The Skill paths switch and pick, per class on the device (bt.roads): { reach: { cls: n }, pick: { cls: roadId } }.
// Broken or odd values are left to comparePaths, which falls back to the class's start and the road the points are on.
function loadRoads() {
  ui.roads = { reach: {}, pick: {} };
  try {
    const r = JSON.parse(ui.deps.store.get('bt.roads'));
    for (const k of ['reach', 'pick']) if (r && r[k] && typeof r[k] === 'object' && !Array.isArray(r[k])) ui.roads[k] = r[k];
  } catch { /* nothing saved yet, or broken */ }
}
const roadsFor = clsId => ({ reach: ui.roads.reach[clsId], pick: ui.roads.pick[clsId] });
function setRoad(kind, clsId, v) { if (window.track && kind === 'pick') window.track('road_picked', { cls: clsId }); ui.roads[kind][clsId] = v; ui.deps.store.set('bt.roads', JSON.stringify(ui.roads)); renderGuide(); }
// The player changed the form by hand after it was loaded or read.
const edited = () => { if (ui.form.from) ui.form.edited = true; };
const saveForm = () => ui.deps.store.set('bt.calc', JSON.stringify(ui.form));
// gear: the worn items read from their tooltips (keepWorn's map), kept with the character; gearDone once they added up
const rawStats = () => ({ ...ui.form.v, skills: { ...ui.form.s }, ...(ui.form.gear ? { worn: ui.form.gear } : {}) });

// The Points tab's stat table and skill rows (everything but the level, which sits on the character card) and the card's name and level.
function buildForm() {
  const cls = CLASSES[ui.form.cls], box = ui.root.querySelector('#b-stats');
  const cell = (id, label, value, on, key) => E('input', { id, 'aria-label': label, inputmode: 'numeric', autocomplete: 'off', value: value == null ? '' : String(value),
    ...(ui.read.has(key) ? { class: 'b-read' } : {}), oninput: e => { ui.read.delete(key); e.target.classList.remove('b-read'); on(e); typedIn(key); } });
  const heads = [], cells = [];
  let weapon = null;
  ui.root.querySelector('#b-name').textContent = cls.name;
  ui.root.querySelector('#b-branch').textContent = BRANCHES[branchOf(cls.id)].name;
  renderLinked();
  const lvBox = ui.root.querySelector('#b-f-level'), lv = ui.form.v.level == null ? '' : String(ui.form.v.level);
  if (lvBox.value !== lv) lvBox.value = lv;
  lvBox.classList.toggle('b-read', ui.read.has('v:level'));
  for (const [k, label] of fieldsOf(cls)) {
    if (k === 'level') continue;
    if (k === 'weapon') {
      const w = formWeapon(cls);
      weapon = E('label', { class: 'b-weapon' }, label, E('select', { id: 'b-f-weapon', onchange: e => {
        const g = ui.data.gear.find(x => x.id === Number(e.target.value));
        ui.form.v.weapon = e.target.value; ui.form.v.wat = g ? String(g.inc.wat || 0) : '';
        const wat = ui.root.querySelector('#b-f-wat'); if (wat) wat.value = ui.form.v.wat;
        changed();
      } }, weaponsFor(cls.id, Math.max(formLevel(), 10)).map(g => {
        const o = E('option', { value: String(g.id) }, g.name + ' (' + g.slot + ', ' + (g.inc.wat || 0) + ' attack, level ' + g.level + ')');
        if (w && g.id === w.id) o.selected = true; return o;
      })));
    } else if (k === 'wat') {
      const w = formWeapon(cls), shown = blank(ui.form.v.wat) ? (w ? w.inc.wat || 0 : '') : ui.form.v.wat;
      heads.push(label); cells.push(cell('b-f-wat', label, shown, e => { ui.form.v.wat = e.target.value; changed(); }, 'v:wat'));
    } else { heads.push(label); cells.push(cell('b-f-' + k, label, ui.form.v[k], e => { ui.form.v[k] = e.target.value; changed(); }, 'v:' + k)); }
  }
  ui.formPhase = phaseOf(cls, formLevel()).phase;
  const ids = skillsFor(cls, formLevel()).filter(id => ui.data.skills[id]);
  const kids = [E('h4', { class: 'b-sec' }, 'Your numbers'),
    E('p', { class: 'small' }, 'Type what your character window says. A blank box is guessed from your level.'),
    weapon,
    E('div', { class: 'b-tablewrap' }, E('table', { class: 'b-stable' },
      E('thead', {}, E('tr', {}, heads.map(h => E('th', { scope: 'col' }, h)))),
      E('tbody', {}, E('tr', {}, cells.map(c => E('td', {}, c))))))];
  const skillBox = id => E('label', { class: 'b-skill' }, E('span', {}, ui.data.skills[id].name),
    cell('b-s-' + id, ui.data.skills[id].name, ui.form.s[id], e => { ui.form.s[id] = e.target.value; changed(); }, 's:' + id));
  // from 30 the 1st job skills the numbers read sit in their own fold (open once any of them has a value)
  const job1 = ui.formPhase === 2 ? ids.filter(id => ui.data.skills[id].job === BRANCHES[branchOf(cls.id)].job1 && id !== phaseOf(cls, formLevel()).attack) : [], main = ids.filter(id => !job1.includes(id));
  if (main.length) kids.push(E('h4', { class: 'b-sec' }, ui.formPhase === 1 ? BRANCHES[branchOf(cls.id)].name + ' skill levels' : 'Skill levels'),
    E('div', { class: 'b-skills' }, main.map(skillBox)));
  if (job1.length) {
    const fold = E('details', { id: 'b-job1', class: 'b-job1' }, E('summary', { class: 'b-sec' }, BRANCHES[branchOf(cls.id)].name + ' skill levels (1st job)'),
      E('p', { class: 'small' }, 'Leave all blank to use the guide. Once one has a level, a blank box counts as not taken (an SP reset).'),
      E('div', { class: 'b-skills' }, job1.map(skillBox)));
    if (job1.some(id => !blank(ui.form.s[id]))) fold.open = true;
    kids.push(fold);
  }
  box.replaceChildren(...kids.filter(Boolean));
  // every way the class changes (tiles, the select, a loaded card, Read from game) redraws the form, so the tiles follow here
  renderTiles();
}
// A level that crosses 30 swaps the skill boxes (1st job or 2nd job) and the weapon list, so the drawer is redrawn.
// The level box itself is on the card and is never redrawn, so the cursor stays put.
function levelChanged() {
  const cls = CLASSES[ui.form.cls];
  if (phaseOf(cls, formLevel()).phase !== ui.formPhase || cls.family === 'phys') buildForm();
  changed();
}
function typeLevel(e) {
  ui.read.delete('v:level'); e.target.classList.remove('b-read');
  ui.form.v.level = e.target.value; levelChanged(); typedIn('v:level');
}
// The minus and plus buttons next to the level.
function stepLevel(d) {
  const n = Math.min(200, Math.max(1, (parseInt(ui.form.v.level, 10) || ADVANCE) + d)), box = ui.root.querySelector('#b-f-level');
  ui.form.v.level = box.value = String(n);
  ui.read.delete('v:level'); box.classList.remove('b-read');
  levelChanged(); typedIn('v:level');
}
// The drawer of stat and skill boxes, and the save and community panels: open or shut, remembered on this device.
function setOpen(id, open, key) {
  const box = ui.root.querySelector('#' + id), btn = ui.root.querySelector('[aria-controls="' + id + '"]');
  box.hidden = !open;
  if (btn) btn.setAttribute('aria-expanded', String(open));
  if (key) ui.deps.store.set(key, open ? '1' : '');
}
const toggle = (id, key) => setOpen(id, ui.root.querySelector('#' + id).hidden, key);
// A mage's form has no crit box, so another class's typed crit would count unseen: dropped. A read one is the character's own.
function dropHiddenCrit(id) {
  if (CLASSES[id].family === 'spell') for (const k of ['critRate', 'critDmg']) if (!ui.read.has('v:' + k)) delete ui.form.v[k];
}
// Switching class keeps the numbers but drops a weapon the new class can't hold.
function pickClass(id) {
  if (!CLASSES[id]) return;
  if (window.track && ui.form.cls !== id) window.track('class_picked', { cls: id });
  if (ui.form.cls !== id) { ui.linked = 0; delete ui.form.gear; delete ui.form.gearDone; dropHiddenCrit(id); }
  ui.form.cls = id;
  const w = ui.form.v.weapon && ui.data.gear.find(x => x.id === Number(ui.form.v.weapon));
  if (w && !(CLASSES[id].weapons || []).includes(w.slot)) { delete ui.form.v.weapon; delete ui.form.v.wat; }
  edited(); saveForm(); buildForm(); renderGuide();
}
// The four 1st job tiles and, under them, the picked tile's 2nd job paths.
function renderTiles() {
  const br = branchOf(ui.form.cls), lv = formLevel();
  ui.root.querySelector('#b-tiles').replaceChildren(...Object.values(BRANCHES).map(b => E('button', { type: 'button', class: 'b-tile k-btn sm', 'data-branch': b.id,
    'aria-pressed': String(b.id === br), onclick: () => pickClass(b.paths.includes(ui.form.cls) ? ui.form.cls : b.paths[0]) }, b.name)));
  ui.root.querySelector('#b-paths').replaceChildren(E('span', { class: 'b-paths-label' }, lv < ADVANCE ? "Where you're heading" : 'Your 2nd job'),
    ...BRANCHES[br].paths.map(id => E('button', { type: 'button', class: 'k-btn sm', 'data-path': id, 'aria-pressed': String(id === ui.form.cls), onclick: () => pickClass(id) }, CLASSES[id].name)));
}
// The signed in player's own builds (the My builds tab), one tap to open each; signed out, a nudge to sign in.
async function renderMine() {
  const box = ui.root.querySelector('#b-mine'), s = me(), gen = ui.mineGen = (ui.mineGen || 0) + 1;
  if (!s) {
    ui.mineRows = [];
    box.replaceChildren(E('p', { class: 'small' }, 'Sign in with Discord to keep your characters here. ',
      E('button', { type: 'button', class: 'linkish', onclick: () => ui.deps.signIn && ui.deps.signIn() }, 'Sign in')));
    return;
  }
  try {
    const rows = await ui.deps.api.listBuilds({ userId: s.user_id, sort: 'new' });
    if (gen !== ui.mineGen) return;
    const mine = ui.mineRows = rows.filter(b => b.user_id === s.user_id);
    // after a reload the remembered character name (bt.ign) is the build Save writes back to, once the list is here
    const sb = ui.root.querySelector('#b-savebtn'), rem = !ui.loaded && !ui.editing && ui.lastIgn && saveTarget(ui.lastIgn);
    if (sb && rem) sb.textContent = saveLabel(null, rem);
    box.replaceChildren(mine.length
      ? E('div', { class: 'b-mine-list' }, mine.map(b => E('button', { type: 'button', class: 'b-mine-card k-card', 'aria-pressed': String(!!ui.loaded && ui.loaded.id === b.id), onclick: () => load(b, true) },
        E('b', {}, b.ign), ' Lv ' + b.level + ' ' + (CLASSES[b.class] ? CLASSES[b.class].name : b.class))))
      : E('p', { class: 'small' }, 'Builds you save show up here.'));
    syncTicks();
  } catch (e) { if (gen === ui.mineGen) box.replaceChildren(E('p', { class: 'small' }, "Couldn't load your builds: " + e.message)); }
}
// Opens a saved build in the calculator; one of yours is remembered as the build Save writes back to.
function load(b, mine) {
  if (ui.editing && ui.editing.id !== b.id) ui.editing = null;
  // set before fill draws the guide, so the Quests tab already knows whose ticks to show
  ui.loaded = mine ? b : null;
  if (mine) { ui.lastIgn = b.ign; ui.deps.store.set('bt.ign', b.ign); }
  fill(b.stats, b.class, mine ? 'mine' : 'community');
  renderSave(); renderMine();
}
function changed() { edited(); saveForm(); clearTimeout(ui.timer); ui.timer = setTimeout(renderGuide, 150); }

const incText = inc => Object.entries(inc).filter(([k]) => STAT_NAME[k]).map(([k, v]) => STAT_NAME[k] + ' +' + v).join(', ');
const range = (a, b) => a === b ? String(a) : a + ' to ' + b;
// A row that waits behind "show more": hidden until the panel's button opens it.
const extra = (node, i, keep) => { if (i >= keep) { node.classList.add('b-extra'); node.hidden = true; } return node; };
// The panel's "show more" button, or nothing when every row already shows.
function moreButton(box, label) {
  if (!box.querySelector('.b-extra')) return;
  box.append(E('button', { type: 'button', class: 'b-more', onclick: e => {
    const rows = [...box.querySelectorAll('.b-extra')], show = rows.some(x => x.hidden);
    rows.forEach(x => { x.hidden = !show; });
    e.target.textContent = show ? 'Show less' : label;
  } }, label));
}
const castsText = m => m.casts.toFixed(1) === '1.0' ? '1 cast a kill' : m.casts.toFixed(1) + ' casts a kill';
const tile = (k, label, v, s) => E('div', { class: 'b-nowt k-card', 'data-k': k }, E('div', { class: 'k' }, label), E('div', { class: 'v' }, v), E('div', { class: 's' }, s || ''));
// A linkish button that shows or hides the block beside it: Compare the scrolls, What a stat is worth.
function fold(label, node) {
  node.hidden = true;
  const btn = E('button', { type: 'button', class: 'linkish b-go', 'aria-expanded': 'false', onclick: () => {
    node.hidden = !node.hidden;
    btn.setAttribute('aria-expanded', String(!node.hidden));
  } }, label);
  return btn;
}
// Cozy Market's credit line under the Scrolls tab, naming whether its prices are what sold or just the usual asking price.
function priceWhen(prices) { return prices && new Date(prices.date + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
function priceCredit(prices) {
  if (!prices) return '';
  return 'Prices from Cozy Markets, ' + priceWhen(prices) + ': ' + (prices.sold3d ? 'the middle price of what sold in the past 3 days.' : "Cozy's usual price.");
}

// The card's big numbers: the two stats this class cares about, magic or weapon attack, the attack per hit, and what a point is worth.
function renderBig(g, cls) {
  const guess = k => g.assumed.includes(k);
  const big = (k, v, sub, guessed) => E('div', { class: 'b-bigone k-card' }, E('div', { class: 'k' }, k), E('div', { class: 'v' + (guessed ? ' guess' : '') }, v),
    guessed || sub ? E('div', { class: 's' }, guessed ? 'guessed' : sub) : null);
  const atk = ui.data.skills[g.attack.skill].name;
  // the attacks first and big (Heal ahead of Holy Arrow for a Cleric with points in it), then the stats: a six column
  // grid (CSS) where the attacks share one row and the three stats the next, so every row is full
  const skills = (g.heal ? [['heal', 'Heal, Lv ' + g.heal.level, fmt(g.heal.min) + ' to ' + fmt(g.heal.max), 'per undead hit, up to ' + g.heal.targets + ' at once. Estimated']] : [])
    .concat([['atk', atk, fmt(g.attack.min) + ' to ' + fmt(g.attack.max), 'per hit']]);
  ui.root.querySelector('#b-big').replaceChildren(
    ...skills.map(([k, name, v, sub]) => { const t = big(name, v, sub); t.classList.add('sk', k); return t; }),
    big(STAT_NAME[cls.mainStat], fmt(g.stats[cls.mainStat]), '', guess(cls.mainStat)),
    big(STAT_NAME[cls.reqStat], fmt(g.stats[cls.reqStat]), '', guess(cls.reqStat)),
    physical(cls) ? big('Weapon attack', fmt(g.weapon.W), '', ['wat', 'weapon', 'atkMin', 'atkMax'].some(guess)) : big('Magic', fmt(g.stats.magic), '', guess('magic')));
}

// The bracket's words for one row (2026-12-06): "2 Holy Arrows: starts at +5, half the time at +22, every time at +44 magic or
// about +40 INT. Then 269K." The stat word follows the last number only.
const STRIP_WORD = { mad: 'magic', wat: 'weapon attack' }, BRACKET_TOP = (SQUARES - 1) * SQUARE, BRACKET_FAR = 40;
const castWord = (n, skill) => n + ' ' + (n === 1 ? skill : plural(skill));
function bracketLine(r, b, skill, hr) {
  const word = STRIP_WORD[b.stat], max = '+' + BRACKET_TOP + ' ' + word;
  if (!r.strip) return castWord(1, skill) + ' every time.';
  const head = castWord(r.target, skill) + ': ';
  if (r.half === null && (r.starts === null || r.starts > BRACKET_FAR))
    return head + (r.starts === null ? 'nothing moves by ' + max + '.' : 'nothing moves until +' + r.starts + '. Not worth chasing at this level.');
  const parts = [];
  if (r.starts !== null) parts.push('starts at +' + r.starts);
  if (r.half !== null) parts.push(r.half === 0 ? 'half the time already' : 'half the time at +' + r.half);
  if (r.every !== null) parts.push('every time at +' + r.every + ' ' + word + (r.everyAlt !== null ? ' or about +' + r.everyAlt + ' ' + STAT_NAME[b.alt] : ''));
  let text = parts.join(', ');
  if (r.every === null) text += (r.half === 0 && parts.length === 1 ? ', not every time by ' : ' ' + word + ', not every time by ') + max;
  return head + text + '.' + (r.then !== null ? ' Then ' + hr(r.then) + '.' : '') + (r.passes ? ' Passes ' + r.passes.name + ' at +' + r.passes.at + '.' : '');
}
// "level 65" or "past level 80" for How to get there
const atLevel = (lv, g, end) => lv === null ? 'not by level ' + end : lv === g.stats.level ? 'now' : 'at level ' + lv;
const sooner = n => n > 0 ? plain(n, 'level') + ' sooner.' : 'No sooner on its own.';
// "4 magic less, +1 INT" for a swap or a next item, clean
const SHORT_STAT = { ...STAT_NAME, ...STRIP_WORD };
const changeText = d => Object.entries(d).map(([k, n]) => n > 0 ? '+' + n + ' ' + SHORT_STAT[k] : -n + ' ' + SHORT_STAT[k] + ' less').join(', ') || 'no change';
const needText = n => n.k === 'level' ? 'level ' + n.need : STAT_NAME[n.k] + ' ' + n.need + ', you have ' + n.have;
const cozyName = (name, cozy) => cozy ? E('a', { href: 'https://cozy.markets/items/' + cozy, target: '_blank', rel: 'noopener' }, name) : name;
// Next gear set (step 3, 2026-12-08): the verdict with its reason, then a row per read slot
function gearSetBlock(ns, g, sec) {
  if (!ns || !ns.rows.length) return E('div', { class: 'b-block' }, sec('Next gear set: upgrade or wait'), E('p', { class: 'small' }, ns ? 'No item sits a step above the gear you hovered.' : 'Hover your gear to see if the next set is worth it.'));
  const w = r => SHORT_STAT[r.key], b = ns.best, c = ns.close;
  const need = ns.rows.flatMap(r => r.needs).filter(n => n.k !== 'level').sort((x, y) => x.need - y.need)[0];
  const why = b ? 'A ' + b.next.name + (b.sure ? ' with ' + plain(b.next.slots, 'sure scroll') : '') + ' ends at ' + b.ends + ' ' + w(b) + ', past your ' + b.wearing.name + ' finished at ' + b.fin + ', for ' + money(b.per1) + ' a 1% of damage' + (ns.bar === Infinity ? ', and nothing cheaper is left in How to get there.' : ', less than the rows above.')
    : 'Clean, the next set is ' + (ns.rows.reduce((a, r) => a + r.clean, 0) > 0 ? 'ahead of' : 'behind') + ' what you wear' + (need ? ' and wants ' + needText(need).replace(', you have', ' (you have') + ')' : '') + '.'
      + (c ? ' A finished ' + c.next.name + ' beats your ' + c.wearing.name + ', but at ' + money(c.per1) + ' a 1% of damage, more than the rows above. It can turn once those are done.' : '');
  const row = r => E('div', { class: 'b-ovrow k-row' + (r.worth ? ' on' : '') }, itemPic(r.next.id),
    E('div', { class: 'b-bbody' }, E('div', { class: 'b-ovt' }, E('b', { class: 'b-name' }, cozyName(r.next.name, r.next.cozy)), ' ', E('span', { class: 'small' }, 'level ' + r.next.level + ', ' + plain(r.next.slots, 'slot'))),
      E('div', { class: 'small' }, 'You wear ' + aItem(r.wearing.name) + (r.wearing.slots ? ', ' + plain(r.wearing.slots, 'slot') + ' left' : '') + '. Clean, ' + changeText(r.change) + '.'
        + (r.needs.length ? ' Needs ' + r.needs.map(needText).join(' and ') + '.' : '')
        + ' Beats yours at ' + r.beats + ' ' + w(r) + (r.beatsPaid > r.beats ? ', about ' + r.beatsPaid + ' with the points moved to wear it' : '') + '.')),
    E('div', { class: 'num b-hr' }, r.next.price ? money(r.next.price) : 'no price'));
  return E('div', { class: 'b-block' }, sec('Next gear set: upgrade or wait'),
    E('p', { class: 'b-best' }, E('b', {}, b ? 'Worth it now. ' : 'Wait. '), why), ...ns.rows.map(row),
    E('p', { class: 'small' }, 'Clean is the item without your scrolls. Finished is its slots filled with sure thing scrolls. Only the items you hovered are here.'));
}

// The Overview is the bracket page (2026-12-06, step 1): Where to train now on the main attack only, How to get there with
// leveling first, the scrolls and swaps (on the read gear, else the guide's usual), Next gear set once gear is read, then the next skill
// and ability points as two quiet rows.
function renderOverview(g, cls) {
  const box = ui.root.querySelector('#overview'), b = g.bracket, sec = text => E('h4', { class: 'b-sec' }, text);
  const go = (tab, text) => E('button', { type: 'button', class: 'linkish b-go', 'data-go': tab, onclick: () => showTab(tab) }, text);
  const hr = pace => perHour(expHour(pace, g.sec)).replace('/hr', '');
  const skill = b.rows[0] ? ui.data.skills[b.rows[0].skill].name : 'cast', word = STRIP_WORD[b.stat];
  const best = b.best ? E('p', { class: 'b-best' }, E('b', {}, 'Best step: '), '+' + b.best.add + ' ' + word + ' gets ' + b.best.name + ' in ' + castWord(b.best.target, skill) + ', ' + hr(b.best.pace) + ' an hour.')
    : E('p', { class: 'b-best' }, 'Nothing within +' + BRACKET_TOP + ' ' + word + ' takes a cast off these yet. Leveling is your step.');
  const pips = r => E('span', { class: 'b-pips', 'aria-hidden': 'true' }, ...Array.from({ length: r.solid + r.dim }, (_, i) => E('i', i >= r.solid ? { class: 'dim' } : {})));
  const strip = r => E('div', { class: 'b-scale' }, E('span', {}, 'now'),
    E('span', { class: 'b-squares', role: 'img', 'aria-label': r.strip.map((v, i) => '+' + i * 5 + ' ' + v + '%').join(', ') },
      ...r.strip.map((v, i) => E('i', { style: '--v:' + v, ...(i === b.ring ? { class: 'mk' } : {}) }))),
    E('span', {}, '+' + BRACKET_TOP + ' ' + word));
  const mobRow = r => E('div', { class: 'b-ovrow b-brow k-row' }, mobPic(r.id),
    E('div', { class: 'b-bbody' }, E('div', { class: 'b-ovt' }, E('b', { class: 'b-name' }, r.name)),
      E('div', { class: 'small' }, pips(r), castWord(r.casts, skill) + ' now' + (r.other ? ', ' + r.other + ' now and then' : '')),
      r.strip ? strip(r) : null, E('div', { class: 'small' }, bracketLine(r, b, skill, hr))),
    E('div', { class: 'num b-hr' }, perHour(expHour(r.pace, g.sec))));
  const trainBlock = E('div', { class: 'b-block' }, sec('Where to train now'), best,
    E('p', { class: 'small' }, 'One dot is one ' + skill + ', a hollow one only sometimes needed. Each square is 5 more ' + word + ', brighter the more often the kill takes one fewer.'
      + (b.ring !== null ? ' The ringed square is where the marked scrolls below take you.' : '')),
    ...(b.rows.length ? b.rows.map(mobRow) : [E('p', { class: 'small' }, 'Nothing you can kill yet.')]), go('train', 'Every map on the Train tab'));

  const route = b.route, lv = route.level, main = STAT_NAME[cls.mainStat], ap = g.ap.find(r => !r.now) || g.ap[0];
  const plainRow = (title, num, line, on) => E('div', { class: 'b-ovrow k-row' + (on ? ' on' : '') },
    E('div', {}, E('div', { class: 'b-ovt' }, ...title), E('div', { class: 'small' }, line)), E('div', { class: 'num b-hr' }, num));
  const lands = l => b.best ? castWord(b.best.target, skill) + ' on ' + b.best.name + ' half the time ' + atLevel(l.half, g, l.end) + (l.half === null ? '' : ', every time ' + atLevel(l.every, g, l.end)) + '.' : '';
  const levelRow = plainRow([E('b', {}, 'Just leveling')], 'free',
    (ap ? 'Your ' + main + ' goes up ' + (5 - ap.req) + ' a level. ' : '') + lands(lv));
  const tag = E('span', { class: 'k-tag' }, 'cheapest way');
  const paid = route.rows.map(r => r.swap ? plainRow([E('b', {}, 'Swap to ' + aItem(r.item)), ...(r.marked ? [' ', tag.cloneNode(true)] : [])], money(r.cost),
    'In place of your ' + r.from + ': ' + changeText(r.gain) + ', clean. ' + money(r.price) + ' on Cozy. ' + sooner(r.sooner))
    : plainRow([E('b', {}, r.item + ', ' + plain(r.slots, 'slot') + ' left'), ...(r.marked ? [' ', tag.cloneNode(true)] : [])], money(r.cost),
    (r.read ? '' : 'Guessing a clean ' + r.item + '. ') + r.slots + ' ' + r.tier + ' ' + shortFam(r.family) + (r.slots === 1 ? ' scroll, ' : ' scrolls, ') + gainText(r, r) + (r.sure ? ' for sure' : '') + '. ' + money(r.price) + ' each on ' + (onHene() ? 'HeneFM' : 'Cozy') + '.'
    + (physical(cls) && r.per1 ? ' About ' + money(r.per1) + ' per 1% damage.' : '') + ' ' + sooner(r.sooner)));
  const set = route.set && plainRow([E('b', {}, 'All the marked ones and leveling')], route.set.sooner > 0 ? plain(route.set.sooner, 'level') + ' sooner' : money(route.set.cost),
    money(route.set.cost) + ' for all of them. ' + lands(route.set.levels), true);
  const getBlock = E('div', { class: 'b-block' }, sec('How to get there'), levelRow, ...paid, ...(set ? [set] : []),
    E('p', { class: 'small' }, route.rows.length ? (route.rows.every(r => r.read) ? 'These are your own items, read from their tooltips.'
      : (route.rows.some(r => r.read) ? 'The guessed ones are the usual item for that slot, clean.' : "Your gear isn't read yet, so the scrolls go on the usual items, clean.") + ' Press Read from game, open your Equipment window and hover each item to use your own.')
      + ' Every number here moves as your stat window is read.' : g.worn && !g.scrolls.length ? 'No slots left on the gear you hovered.' : g.scrolls.length ? noScrollPrices() : 'No damage scrolls for your gear yet.'));

  const gearBlock = gearSetBlock(g.nextSet, g, sec);
  const a = g.ap[0], st = g.skills.steps.find(x => x.id), sk = g.skills;
  const quiet = E('div', { class: 'b-block b-quiet' },
    E('p', { class: 'small' }, E('b', {}, 'Next skill point: '), st ? ui.data.skills[st.id].name + ', from ' + st.from + ' up to ' + st.target + '.' : sk.spare ? plain(sk.spare, 'point') + ' spare by level ' + sk.until + '.' : 'All planned.'),
    E('p', { class: 'small' }, E('b', {}, 'Next ability points: '), (a ? a.put : '5 ' + main) + (a && a.wear ? ', for a ' + a.wear.name + ' at ' + a.wear.level : '') + '.'));

  const pw = priceWhen(g.prices);
  box.replaceChildren(trainBlock, getBlock, gearBlock, quiet,
    E('div', { class: 'b-ovgo' }, go('train', 'Train tab'), ...(g.paths ? [go('paths', 'Skill paths tab')] : []), go('points', 'Points tab')),
    E('p', { class: 'small b-foot' }, 'EXP an hour: ' + tuneText(g.tune) + (pw ? (onHene() ? ' Gear prices' : ' Prices') + ' from Cozy Markets, ' + pw + '.' : '')), ...priceFoot('overview'));
  loadMobPics(); loadPics();
}

// ---------- Path in Grind's panel (step 5.3, spec 2026-12-13-panel-more-sections) ----------
// The Overview's own numbers made small: level and class, the Best step, the top three monsters (EXP an hour, the ladder as
// one line of words, the map), the Next gear set verdict, and Read stats: Read from game pressed from the panel.
function panel(box) { ui.panelBox = box; loadMobPics(); drawPanel(); }
// "2 at +22 to +50 magic": the casts it gets to, half the time at the first +, every time at the second
function ladder(r, b) {
  const w = STRIP_WORD[b.stat];
  if (!r.strip) return 'every time';
  if (r.every !== null) return r.half ? r.target + ' at +' + r.half + ' to +' + r.every + ' ' + w : r.target + ' half the time now, every time at +' + r.every + ' ' + w;
  if (r.half !== null) return r.target + ' half the time at +' + r.half + ' ' + w;
  return r.starts !== null ? 'nothing until +' + r.starts : 'nothing by +' + BRACKET_TOP;
}
// a monster's first frame fit to the row's picture cell; the address in full, since the panel's window has no page of its own
function mobIcon(id) {
  const m = ui.mobs && ui.mobs[id];
  if (!m) return E('i');
  const k = Math.min(1, 20 / Math.max(m[0], m[1]));
  return E('i', { style: 'justify-self:center;width:' + m[0] * k + 'px;height:' + m[1] * k + 'px;background:url(' + new URL('sprites/mobs/' + id + '.png', location.href).href + ') 0 0/' + m[0] * m[2] * k + 'px ' + m[1] * k + 'px no-repeat;image-rendering:pixelated' });
}
// the read's line in the panel's words: its button is Read stats, and it names what is still to open (the page has a checklist for that)
function panelNote() {
  const s = rd.status.replace('Press Share the game window', 'Press Read stats'), ck = checklist();
  const left = CHECK.filter(([k]) => ck[k].state !== 'done' && !ck[k].skip).map(([, n]) => n);
  return s && left.length ? s + ' Still to read: ' + left.join(', ') + '.' : s;
}
function readStats() {
  const sh = ui.root.querySelector('#r-share');
  if (ui.capture && sh && sh.hidden) return;   // already reading
  ui.panelAsk = true; drawPanel();
  openReader().then(() => {
    const b = ui.root.querySelector('#r-share');
    if (!b) { rd.status = "The reader didn't load. Press Read stats to try again."; drawPanel(); } else if (!b.hidden && !b.disabled) b.click();
  });
}
// The one next step, the page's own order: the next gear when it's worth it, then the scroll or swap marked in How to get there, then leveling
function nextStep(g) {
  const b = g.bracket, r = b && b.route && (b.route.rows.find(x => x.marked) || b.route.rows[0]), up = g.nextSet && g.nextSet.best, pct = d => '+' + d.toFixed(1) + '%';
  if (up) return { id: up.next.id, title: 'Upgrade to ' + aItem(up.next.name), line: 'Beats your ' + up.wearing.name + ' once finished, ' + money(up.cost), gain: '' };
  if (r && r.swap) return { id: r.itemId, title: 'Swap to ' + aItem(r.item), line: 'You wear ' + aItem(r.from) + ', ' + money(r.cost), gain: pct(r.dmg) };
  if (r) return { id: r.itemId, title: 'Scroll your ' + r.item, line: plain(r.slots, 'slot') + ', ' + money(r.cost), gain: pct(r.dmg) };
  return { title: 'Level up', line: 'Nothing to buy takes a cast off yet.', gain: '' };
}
function drawPanel() {
  const box = ui.panelBox;
  if (!ui.pg) return;
  const [g, cls] = ui.pg, read = ui.form.from !== 'friend' && ui.form.from !== 'community';
  // for Home in Grind's panel, which shows it without loading this file. A friend's build leaves yours there, and so does
  // a page still without HeneFM's scroll prices: its step would leave the scrolls out
  if (read && !(g.ok && onHene() && !fm.rows)) ui.deps.store.set('grind.pathStep', g.ok ? JSON.stringify(nextStep(g)) : '');
  if (!box) return;
  const note = ui.panelAsk && panelNote();
  const btn = E('button', { type: 'button', class: 'g-smore', 'data-read': '', onclick: readStats }, 'Read stats');
  const head = E('h3', { class: 'g-sh' }, E('span', {}, 'Your Path'), E('small', {}, g.ok && read ? 'Lv ' + g.stats.level + ' ' + cls.name : ''));
  if (!g.ok || !read) return box.replaceChildren(head, E('p', { class: 'g-snote' }, note || 'Open your stat window and press Read stats.'), E('div', { class: 'g-sfoot' }, E('span'), btn), ...priceFoot('panel'));
  const b = g.bracket, skill = b.rows[0] ? ui.data.skills[b.rows[0].skill].name : 'cast', word = STRIP_WORD[b.stat];
  const hr = pace => perHour(expHour(pace, g.sec)).replace('/hr', '');
  const best = b.best ? ['Best step: +' + b.best.add + ' ' + word + ' gets ' + b.best.name + ' in ' + castWord(b.best.target, skill) + ', ', E('b', {}, hr(b.best.pace))]
    : ['Nothing within +' + BRACKET_TOP + ' ' + word + ' takes a cast off these yet. Leveling is your step.'];
  const row = r => { const mob = DATA.mobs.find(m => m.id === r.id);
    return E('div', { class: 'bx-sr' }, mobIcon(r.id), E('span', { class: 'nm' }, r.name), E('span', { class: 'num' }, hr(r.pace)),
      E('small', {}, (r.other ? r.casts + ', sometimes ' + r.other : castWord(r.casts, skill)) + ' · ' + ladder(r, b)), mob ? E('small', {}, mob.maps[0][0].split(' : ').pop()) : null); };
  const ns = g.nextSet, verdict = ns && ns.rows.length ? (ns.best ? 'Worth it now' : 'Wait') : 'not read';
  box.replaceChildren(head, E('p', { class: 'g-snote' }, ...best),
    ...(b.rows.length ? b.rows.slice(0, 3).map(row) : [E('p', { class: 'g-snote' }, 'Nothing you can kill yet.')]),
    ...(note ? [E('p', { class: 'g-snote' }, note)] : []),
    E('div', { class: 'g-sfoot' }, E('span', {}, 'Next gear set: ', E('b', {}, verdict)), btn), ...priceFoot('panel'));
}

// EXP an hour in short: 118K/hr.
const perHour = x => x >= 10000 ? Math.round(x / 1000) + 'K/hr' : x >= 1000 ? (x / 1000).toFixed(1) + 'K/hr' : x + '/hr';
// The clock EXP an hour runs on: tuned from the player's own saved Grind sessions when the build is theirs (from My
// builds or Read from game), else the rough default. Sessions load once per signed in player.
function tuneFor(g) {
  const from = ui.form.from, base = { sec: STEP_SEC, n: 0 };
  if (from === 'friend') return { ...base, why: 'friend' };
  if (!me()) return { ...base, why: 'signedout' };
  if (from !== 'mine' && from !== 'read') return { ...base, why: 'notyours' };
  if (!ui.grind || ui.grind.user !== me().user_id) loadGrind();
  if (!ui.grind.rows) return { ...base, why: 'none' };
  const t = tuneSeconds(g.stats, CLASSES[ui.form.cls], ui.grind.rows);
  return { ...t, why: t.n ? 'tuned' : 'none' };
}
// again: a reload (coming back to Your Path after a run was saved) keeps the rows it has until the new ones land
function loadGrind(again) {
  const g = ui.grind = { user: me().user_id, rows: again && ui.grind && ui.grind.user === me().user_id ? ui.grind.rows : null };
  if (!ui.deps.api.listGrind) { g.rows = []; return; }
  ui.deps.api.listGrind().then(r => { g.rows = r || []; }, () => { g.rows = []; }).then(() => { if (ui.grind === g) renderGuide(); });
}
const TUNE_TEXT = {
  tuned: t => 'Tuned from your ' + t.n + ' Grind session' + (t.n === 1 ? '' : 's') + ' near this level.',
  friend: () => "A rough guess, since this isn't your character.",
  notyours: () => 'A rough guess. Load your build from My builds or Read from game to tune it to your Grind sessions.',
  signedout: () => 'A rough guess. Sign in and save a Grind session to tune it to how fast you play.',
  none: () => "A rough guess until you've saved a Grind session near this level." };
const tuneText = t => TUNE_TEXT[t.why](t);
// Where to train's real numbers: the signed in player's own runs, for any build but a friend's (sessions don't say which
// character played, so a build typed in by hand gets them too).
function runsFor(g) {
  if (ui.form.from === 'friend' || !me()) return {};
  if (!ui.grind || ui.grind.user !== me().user_id) loadGrind();
  return ui.grind.rows ? mapRuns(ui.grind.rows, g.stats.level) : {};
}
// The map list's clock: wherever the list shows the player's runs, its estimates run on the clock those runs set (a typed
// build too), so an About number can be read against a You got number. Null: the page's clock.
function mapClock(g) {
  if (ui.form.from === 'friend' || !me() || !ui.grind || !ui.grind.rows) return null;
  return tuneSeconds(g.stats, CLASSES[ui.form.cls], ui.grind.rows, g.maps).mapSec;
}
// Puts the tuned clock on every ranking row the guide shows, and builds Where to train (g.where) from the tuned map
// estimates and the player's runs.
function applyTune(g, t, runs, mapSec) {
  g.sec = t.sec; g.tune = t;
  for (const m of g.maps) m.expHour = expHour(m.pace, mapSec || t.sec);
  g.where = whereList(g.maps, runs);
  const o = g.overview;
  // g.ranked too, so the item finder's numbers match the ranking's
  for (const r of [...g.ranked, ...g.train, ...g.tryNext, ...g.stages.flatMap(st => st.picks), ...o.spots.map(x => x.row), ...(o.maxed ? [o.maxed.row] : [])]) r.expHour = expHour(r.pace, t.sec);
}

// Drops on Train here now and Worth a try (2026-11-03): the best few for this build by name, the rest as counts, and
// See all opening the whole list in groups. No drop rates anywhere: nobody has them.
const plain = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
// "Cape, lv 50 (in 4)", without the slot when the name already says it (Gold Moon Shoes, lv 40).
const gearText = (d, lv) => (d.slot && !(' ' + d.name.toLowerCase() + ' ').includes(' ' + d.slot.toLowerCase() + ' ') ? d.slot + ', ' : '') + 'lv ' + d.level
  + (lv !== undefined && d.soon ? ' (in ' + (d.level - lv) + ')' : '');
const dropRow = (d, cls, lv) => E('div', { class: cls }, itemPic(d.id), E('span', {}, E('b', nameTip(d.name), shortItem(d.name)), d.slot ? [' ', E('span', { class: 'small' }, gearText(d, lv))] : null));
// The whole list for a monster, grouped: For you, Scrolls, Ores, then Everything else folded behind its own show more
// (.b-dextra and .b-dmore, so the maps' show more doesn't open it).
function dropList(m, dg, lv) {
  const grp = (title, note, rows, fold) => rows.length ? E('div', { class: 'b-dgrp' }, E('div', { class: 'b-dgt' }, title + ' ', E('span', { class: 'small' }, note)),
    E('div', { class: 'b-dgrid' }, rows.map(d => { const r = dropRow(d, 'b-drow', undefined); if (fold) { r.classList.add('b-dextra'); r.hidden = true; } return r; })),
    fold ? E('button', { type: 'button', class: 'b-dmore', onclick: e => {
      const box = e.target.closest('.b-dgrp'), rows = [...box.querySelectorAll('.b-dextra')], show = rows.some(x => x.hidden);
      rows.forEach(x => { x.hidden = !show; });
      e.target.textContent = show ? 'Show less' : fold;
    } }, fold) : null) : null;
  const cls = CLASSES[ui.form.cls];
  return [E('div', { class: 'b-dhead' }, E('b', { class: 'b-name' }, m.name + ' drops'), ' ', E('span', { class: 'small' }, plain(dg.total, 'item') + ', no drop rates')),
    grp('For you', 'gear ' + (/^[aeiou]/i.test(cls.name) ? 'an ' : 'a ') + cls.name + ' wears, lv ' + Math.max(1, lv - 10) + ' to ' + (lv + 10), dg.mine),
    grp('Scrolls', String(dg.scrolls.length), dg.scrolls), grp('Ores', String(dg.ores.length), dg.ores),
    grp('Everything else', String(dg.rest.length), dg.rest, "Show " + dg.rest.length + " more: other classes' gear, potions, etc items")].filter(Boolean);
}
// A spot's drops line: up to `shown` named drops for you, then the counts and See all. open(button, m, dg) toggles the list.
function dropsLine(m, lv, shown, open) {
  const dg = dropGroups(m.id, ui.form.cls, lv, ui.data);
  if (!dg) return null;
  const more = dg.mine.length - Math.min(shown, dg.mine.length);
  const parts = [more ? more + ' more for you' : '', dg.scrolls.length ? plain(dg.scrolls.length, 'scroll') : '', dg.ores.length ? plain(dg.ores.length, 'ore') : ''].filter(Boolean);
  const see = 'See all ' + dg.total + ' drops';
  return E('div', { class: 'b-drops' }, dg.mine.slice(0, shown).map(d => dropRow(d, 'b-drop', lv)),
    E('div', { class: 'small b-dropsum' }, parts.length ? parts.join(', ') + '. ' : '',
      E('button', { type: 'button', class: 'linkish b-seeall', 'data-label': see, onclick: e => open(e.target, m, dg) }, see)));
}

// The Train tab's short map name: the part after "Area : ".
const shortMap = map => map.replace(/^.*? : /, '');

// The item finder (2026-11-03): who drops an item, sorted by the EXP an hour this build gets farming it, with a meowdb
// map link. Built once and kept in ui.findBox, so the guide's re-renders (every form edit, Grind tuning) never take its
// text, focus or results; typing redraws only the finder.
function findBox() {
  if (ui.findBox) return ui.findBox;
  const q = E('input', { id: 'b-find-q', type: 'search', autocomplete: 'off', 'aria-label': 'Find an item', placeholder: 'Hunting for an item? Type its name, like Arc Staff',
    oninput: e => {
      ui.find.q = e.target.value;
      const n = normName(ui.find.q), same = n ? findItems(ui.find.q, ui.data).find(x => normName(x.name) === n) : null;
      ui.find.id = same ? same.id : null;
      drawFind();
    },
    onkeydown: e => {
      if (e.key !== 'Enter' || ui.find.id !== null) return;
      const first = findItems(ui.find.q, ui.data)[0];
      if (first) { e.preventDefault(); pickFind(first); }
    } });
  ui.findBox = E('section', { id: 'b-find' }, q, E('div', { id: 'b-find-list', hidden: '' }), E('div', { id: 'b-find-out' }));
  return ui.findBox;
}
function pickFind(it) {
  const q = ui.findBox.querySelector('#b-find-q');
  ui.find.id = it.id; ui.find.q = it.name; q.value = it.name;
  drawFind();
  q.focus();
}
function renderFind(g) { ui.findG = g; drawFind(); }
function drawFind() {
  const box = ui.findBox, g = ui.findG;
  if (!box || !g) return;
  const list = box.querySelector('#b-find-list'), out = box.querySelector('#b-find-out'), q = ui.find.q.trim();
  const hits = ui.find.id === null ? findItems(q, ui.data) : [];
  list.replaceChildren(...hits.map(it => E('button', { type: 'button', class: 'b-sug', onclick: () => pickFind(it), ...nameTip(it.name) }, itemPic(it.id), shortItem(it.name))));
  list.hidden = !hits.length;
  if (!q) return out.replaceChildren(E('p', { class: 'small' }, "Type an item to see who drops it and where you'd level best farming it."));
  if (ui.find.id === null) return out.replaceChildren(...(hits.length ? [] : [E('p', { class: 'small' }, 'No drops logged for “' + q + '” yet.')]));
  const id = ui.find.id, name = ui.data.drops.names[id], gear = gearById(ui.data).get(id), d = droppers(id, g.ranked, ui.data);
  const n = d.ranked.length + d.weak.length + d.others.length;
  const most = d.ranked.reduce((b, r) => !b || r.kills > b.kills ? r : b, null);
  const link = mapId => E('a', { class: 'b-out', href: meowMap(mapId), target: '_blank', rel: 'noopener' }, 'Map on meowdb ↗');
  const head = m => E('div', {}, E('b', { class: 'b-name' }, m.name), ' ', E('span', { class: 'small' }, 'lv ' + m.level));
  const small = t => E('div', { class: 'small' }, t);
  const boxes = [
    ...d.ranked.map((r, i) => E('div', { class: 'b-fbox k-card' + (i ? '' : ' first') }, head(r), small(shortMap(r.map) + ', ' + r.hit + '% hit'),
      E('div', { class: 'b-fbig' }, 'About ', E('b', { class: 'num' }, perHour(r.expHour))),
      E('div', { class: 'small' }, fmt(Math.round(r.kills / 10) * 10) + ' kills an hour', i && r === most ? [' ', E('span', { class: 'k-tag' }, 'most kills')] : null),
      link(r.mapId))),
    ...d.weak.map(m => E('div', { class: 'b-fbox k-card dim' }, head(m), small('Too strong for you yet'), small(shortMap(m.map)), link(m.mapId))),
    ...d.others.map(m => E('div', { class: 'b-fbox k-card dim' }, head(m),
      m.mapId != null ? [small('Not a training spot'), small(shortMap(m.map)), link(m.mapId)] : small('No map for it in the game files')))];
  out.replaceChildren(
    E('div', { class: 'b-fhead' }, itemPic(id), E('div', {}, E('b', { class: 'b-name', ...nameTip(name) }, shortItem(name)), small(gear ? gear.slot + ', lv ' + gear.level + ', ' + wearers(gear.job) : kindOf(id, name)))),
    E('p', { class: 'small' }, (n === 1 ? '1 monster drops it.' : n + ' monsters drop it.')
      + (d.ranked.length > 1 ? " They're sorted by the EXP you'd get an hour while you farm." : '')
      + (d.ranked.length ? ' Nobody knows the drop rates, so kills an hour is your chances: more kills, more tries.' : '')),
    E('div', { class: 'b-fboxes' }, boxes));
}

function renderPanels(g) {
  loadPics();
  const lv = g.stats.level;
  const train = ui.root.querySelector('#train');
  const sec = text => E('h4', { class: 'b-sec' }, text), ahead = g.stages.length ? g.stages[g.stages.length - 1].to - lv : 0;
  const where = m => shortMap(m.map);
  // Where to train (2026-11-24): one list of maps. A row is its place, the map, the number (the player's own where they
  // have one, solo then party, else the estimate with any old run greyed under it) and one quiet line: the two monsters
  // with the most EXP there, and the runs behind a real number. The drops line is the top monster's; See all opens its
  // list under its own row.
  const openDrops = (btn, m, dg) => {
    const box = btn.closest('.b-wmap'), cur = box.querySelector('.b-dropall');
    if (cur) { cur.remove(); btn.textContent = btn.dataset.label; return; }
    box.append(E('div', { class: 'b-dropall' }, dropList(m, dg, lv)));
    btn.textContent = 'Hide drops';
  };
  const got = (r, party) => E('div', { class: 'b-wgot' }, E('span', { class: 'small' }, 'You got '), E('b', { class: 'num b-hr' }, perHour(r.expHour)),
    party ? E('span', { class: 'small' }, ' in a party of ' + r.size) : null);
  const mapRow = (w, place, i) => {
    const top = w.mobs[0], runs = w.runs;
    return E('div', { class: 'b-wmap' + (i ? '' : ' first') },
      E('div', { class: 'b-wrow k-row' }, mobPic(top.id),
        E('div', { class: 'b-wbody' }, E('div', { class: 'b-wname' }, E('span', { class: 'b-wn' }, String(place)), ' ', E('b', { class: 'b-name' }, where(w))),
          E('div', { class: 'small b-wline' }, w.mobs.slice(0, 2).map(m => m.name).join(', ') + (runs ? ' · ' + plain(runs, 'run') : ''))),
        E('div', { class: 'b-wnum' }, w.solo ? got(w.solo) : null, w.party ? got(w.party, true) : null,
          w.real ? null : E('div', { class: 'b-west' }, E('span', { class: 'small' }, 'About '), E('b', { class: 'num b-hr' }, perHour(w.est))),
          w.real || !w.old ? null : E('div', { class: 'small b-wold' }, 'You got ' + perHour(w.old.expHour) + ' at level ' + w.old.level + (w.old.size ? ' in a party of ' + w.old.size : '')))),
      dropsLine(top, lv, i ? 1 : 3, openDrops));
  };
  // five rows, then show more: the next ten, and any map further down with a number of the player's own
  const whereBox = E('div', { id: 'b-where' }, g.where.map((w, i) => ({ w, place: i + 1 })).filter(x => x.place <= WHERE_MORE || x.w.real).map((x, i) => extra(mapRow(x.w, x.place, i), i, WHERE_ROWS)));
  moreButton(whereBox, 'Show more maps');
  // The finder stays first and is never taken out of the page (taking it out, even to put it straight back, drops its
  // focus), so everything after it is cleared and redrawn.
  const why = E('span', { class: 'b-why' }, 'A map counts every monster on it that you can kill, by how many of each live there. Casts to kill come from a few thousand simulated kills with your damage range, crits, monster defense and hit chance, plus about 2 casts of walking between kills. So a monster you one shot only wins if its EXP holds up. ',
    'Skills that hit several monsters get credit for about one monster in reach for every ' + CROWD + ' the map spawns, and each extra one costs a cast of walking to gather. ',
    'A number that says You got is your own, from your saved Grind sessions on that map within ' + RUN_LEVELS + ' levels of this build (up to ' + RUN_LEVELS + ' levels below), ' + RUN_MIN + ' minutes or more. ',
    'Only "Where to train" uses your numbers. The next levels assume you follow this guide: its AP, skill points and the best weapon you can wear.');
  const finder = findBox();
  for (const c of [...train.childNodes]) if (c !== finder) c.remove();
  if (train.firstChild !== finder) train.prepend(finder);
  train.append(
    sec('Where to train'),
    g.where.length ? whereBox : E('p', { class: 'small' }, 'Nothing you can kill yet.'),
    E('p', { class: 'small b-tune' }, 'EXP an hour: ' + tuneText(g.tune)),
    sec(ahead > 0 ? 'Your next ' + ahead + ' levels' : 'From here'),
    E('ul', { class: 'b-time' }, g.stages.map(st => E('li', { class: 'b-ev b-stage' }, E('span', { class: 'num' }, range(st.from, st.to)),
      E('span', {}, E('b', {}, st.picks.map(m => m.name).join(', ')), ' ', E('span', { class: 'small' }, st.picks.map(where).filter((x, i, a) => a.indexOf(x) === i).join(', ')),
        st.why ? [' ', E('span', { class: 'k-tag' }, st.why)] : null)))),
    E('p', { class: 'small b-foot' }, 'Ranked by EXP over time, using your damage, crits and hit chance. ',
      fold("How it's ranked", why), ' ', why));
  renderFind(g);

  const pts = pointsPlan(g), chip = { ap: 'AP', sp: 'SP', up: 'upgrade', job: 'job' };
  const row = e => E('li', { class: 'b-ev', 'data-from': String(e.from) }, E('span', { class: 'num' }, e.now ? 'Now' : range(e.from, e.to)),
    E('span', {}, E('b', {}, e.text), e.note ? E('span', { class: 'small' }, ' ' + e.note) : null, ' ', E('span', { class: 'k-tag' + (e.kind === 'sp' ? ' y' : '') }, chip[e.kind])));
  const now = Object.keys(g.skills.now).map(id => ui.data.skills[id].name + ' ' + g.skills.now[id]).join(', ');
  const points = ui.root.querySelector('#b-pointsplan');
  points.replaceChildren(E('ul', { class: 'b-time' }, pts.shown.map(row), pts.rest.map(e => extra(row(e), 1, 0))),
    E('p', { class: 'small b-foot' }, 'Skills now: ' + now + '.' + (g.skills.spare ? ' ' + g.skills.spare + ' SP left over by level ' + g.skills.until + '.' : '')));
  moreButton(points, 'Show the plan to ' + pts.until);
  points.append(points.querySelector('.b-foot'));

  const gear = ui.root.querySelector('#gear');
  gear.replaceChildren(E('div', { class: 'b-gear' }, g.gear.map(s => {
    const cur = s.rows.filter(r => r.level <= lv).pop(), nxt = s.rows.find(r => r.level > lv);
    const item = r => [E('b', {}, r.name), ' (' + r.level + (incText(r.inc) ? ', ' + incText(r.inc) : '') + ') ', r.craft ? E('span', { class: 'b-craft' }, 'craft') : null];
    return E('div', { class: 'b-gcard k-card' }, E('div', { class: 'k' }, s.slot),
      E('div', { class: 'b-item' }, cur ? item(cur) : E('span', { class: 'small' }, 'Nothing for your level yet')),
      nxt ? E('div', { class: 'small' }, 'Next: ', E('b', {}, nxt.name), ' at ' + nxt.level) : null,
      extra(E('ul', { class: 'b-ladder' }, s.rows.map(r => E('li', {}, item(r)))), 1, 0));
  })), E('p', { class: 'small b-foot' }, 'Gear comes from the game files. Type an item on the Train tab to see who drops it.'));
  moreButton(gear, 'Show every item by level');
  gear.append(gear.querySelector('.b-foot'));

  renderScrolls(g);
}

// The Where you stand sentences: where more attack starts helping, where it tops out, or that nothing moves this spot.
// Skill paths on the guide roads (Community roads, 2026-11-10): a sign saying which road the points look like, the switch for
// how many monsters a multi target skill really hits, then the roads two across (the followed one tagged and outlined when
// there's more than one, its head
// the button that follows it), one reset line when a reset clearly pays, and the foot. A class without roads shows its one
// plan. The first pass draws at once; the full pass is asked for after it and redraws.
const SHORT = { 2201004: 'Bolt', 2201003: 'Beam', 2001003: 'Magic Claw', 2301001: 'Heal', 2301004: 'Holy Arrow' };
const shortName = id => SHORT[id] || (ui.data.skills[id] ? ui.data.skills[id].name : '');
// "Three roads": the count in words up to six, digits past that
const COUNT_WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const roadsWord = n => (COUNT_WORDS[n - 1] || String(n)) + (n === 1 ? ' road' : ' roads');
// "A", "A and B", "A, B and C"
const andJoin = list => list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
// a guide's place mid sentence: its first letter lowered, unless it starts with someone's name ("MrShiny's guide site")
const lowerPlace = s => /^\S+'s\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
// who a guide road comes from: its own from line, else the guides' authors, else the guides by title
// ("from RandomStylez's and MrShiny's guides", "from the Cleric SP Guide", "from the Bowman FAQ and Kiwi's guide")
function roadFrom(road) {
  if (road.from) return 'from ' + road.from;
  const gs = road.guides || [];
  if (!gs.length) return '';
  if (gs.every(x => x.by)) return 'from ' + andJoin(gs.map(x => x.by + "'s")) + (gs.length > 1 ? ' guides' : ' guide');
  return 'from ' + andJoin(gs.map(x => x.by ? x.by + "'s guide" : 'the ' + x.title));
}
// A card's credit, one part per guide joined with " and ": a guide by its author and title ("Grummash's Cleric Meso Management
// Guide", the author left out when the title starts with it), linked when it has a link, else followed by its place ("Cleric SP
// Guide, pinned in the Classic World Discord", "Qchaos's wizard guide, in the Classic World Discord's guide threads"); our own
// model road keeps the credit comparePaths wrote. same is one sentence naming every road folded into this one.
function creditOf(card) {
  const folded = card.same.map(s => s.name);
  const same = folded.length ? 'Same as the ' + andJoin(folded) + (folded.length > 1 ? ' roads' : ' road') + ' from here.' : '';
  if (card.model) return { parts: [{ text: card.credit }], same };
  const parts = (card.guides || []).map(x => {
    const text = x.by && !x.title.startsWith(x.by) ? x.by + "'s " + x.title : x.title;
    return x.link ? { text, link: x.link } : { text: text + (x.place ? ', ' + lowerPlace(x.place) : '') };
  });
  return { parts, same };
}
// a list of { text, link? } as text and links that open in a new tab, joined with " and "
const linkParts = parts => parts.flatMap((x, i) => [i ? ' and ' : null,
  x.link ? E('a', { href: x.link, target: '_blank', rel: 'noopener' }, x.text) : x.text]).filter(Boolean);
// The sign at the top of Skill paths, the six cases of the spec: on a guide road, on our model road, an own road, fits several,
// fresh (no 2nd job points) and level only (no skills typed). under is the line under the big one, as text and links (a guide's
// place links to the guide when it has one); points is the "Your points" line, or null.
function signOf(cp, clsId, level) {
  const rc = cp.recog || { kind: 'fresh', points: [] }, sk = id => ui.data.skills[id] ? ui.data.skills[id].name : '';
  const guide = id => (ROADS[clsId] || []).find(r => r.id === id);
  const nameOf = id => {
    const r = guide(id), c = cp.cards.find(x => x.id === id || x.same.some(s => s.id === id)), m = /^ours-(\d+)$/.exec(id);
    return r ? r.name : c ? (c.id === id ? c.name : c.same.find(s => s.id === id).name) : id === 'bolt' ? 'Bolt first' : m ? shortName(+m[1]) + ' first' : '';
  };
  const have = (rc.points || []).filter(p => sk(p.id)), points = have.length ? 'Your points: ' + have.map(p => sk(p.id) + ' ' + p.n).join(', ') + '.' : null;
  if (rc.kind === 'on') {
    const r = guide(rc.road);
    const places = r ? (r.guides || []).filter(x => x.place) : [];
    if (r) return { small: "Looks like you're on", big: r.name + ', ' + roadFrom(r), points,
      under: places.length ? [...linkParts(places.map((x, i) => ({ text: i ? lowerPlace(x.place) : x.place, link: x.link }))), '.'] : [] };
    return { small: "Looks like you're on", big: nameOf(rc.road).replace(/, ours$/, '') + ', our own road', under: ['Not from a guide; our numbers found it.'], points };
  }
  if (rc.kind === 'own') {
    const top = (rc.top || []).map(sk).filter(Boolean);
    return { small: 'Your own road so far', big: top.length ? andJoin(top) + ' first' : 'Your own road', points,
      under: ['No guide we know goes this way. ' + (cp.cards.length === 1 ? 'This road still works from here.' : 'These roads still work from here.')] };
  }
  if (rc.kind === 'several') return { small: 'So far your points fit', big: andJoin(rc.fits.map(nameOf).filter(Boolean)), under: ['Your next points decide which.'], points };
  if (rc.kind === 'levelonly') return { small: 'Which road are you on?', big: 'Put in your skill points', under: ["Until then, each road below runs as if you'd followed it from 30."], points: null };
  // counts: the big line already counts the roads, so the "Three roads from here" label under it would say it twice
  return { small: 'Every road starts here', big: roadsWord(cp.cards.length) + ' from ' + Math.max(ADVANCE, level), under: ['Tap one to follow it in Next SP and Points.'], points: null, counts: true };
}
// What each class's roads spend points on that the numbers give no worth to (the spec's Non-goals), named in the foot, so a
// Fighter never reads Teleport; a class missing here has none and its foot leaves the sentence out
const UNPRICED = { cleric: 'Teleport and MP Eater', ilwizard: 'Teleport and MP Eater', fpwizard: 'Teleport and MP Eater', bandit: 'Haste and Dagger Booster' };
for (const c of ['fighter', 'page', 'spearman', 'hunter', 'crossbowman']) UNPRICED[c] = 'the booster and Final Attack';
function renderPaths(g, cls) {
  const box = ui.root.querySelector('#paths'), name = id => ui.data.skills[id] ? ui.data.skills[id].name : '';
  // every draw drops an older draw's full pass, roads or not, so a class switched right after a Cleric draw keeps its own box
  ui.pathsPass = null;
  if (!g.paths) {
    const P = phaseOf(cls, g.stats.level), order = orderFor(cls, P, slotOf(g.stats, cls)).filter(([id]) => name(id));
    box.replaceChildren(E('h4', { class: 'b-sec' }, 'Your plan'),
      E('p', {}, order.map(([id, n]) => name(id) + ' to ' + Math.min(n, ui.data.skills[id].max)).join(', then ') + '.'),
      E('p', { class: 'small' }, cls.id === 'assassin' ? 'This is the one way to go for ' + plural(cls.name) + ': its attack is the only one worth points.'
        : ROADS[cls.id] && g.stats.level >= NEXT_ADVANCE ? 'Skill paths compare ways to spend 2nd job points, up to level 70.' : 'Comparisons for this class are coming.'));
    return;
  }
  const P = g.paths, rc = P.recog, scale = g.sec / STEP_SEC, L = ui.data.lemon;
  // the full pass, after the first one is on screen, on the form and roads this draw had (the first pass's memo key and the g
  // it draws over), never on whatever the form holds when the timer fires; a newer draw drops an older one's
  if (!P.full) {
    const token = ui.pathsPass = {}, raw = rawStats(), roads = roadsFor(cls.id);
    setTimeout(() => {
      if (ui.pathsPass !== token) return;
      const F = comparePaths(raw, cls.id, ui.data, { ...roads, full: true });
      if (F) { g.paths = F; renderPaths(g, cls); }
    }, 0);
  }
  // the sign: which road the points look like
  const S = signOf(P, cls.id, g.stats.level);
  const sign = E('div', { class: 'b-sign k-card' }, E('div', { class: 'small b-sign-small' }, S.small), E('div', { class: 'b-sign-big' }, S.big),
    E('p', { class: 'small' }, E('span', { class: 'b-sign-under' }, S.under), S.points ? [' ', E('span', { class: 'b-sign-points' }, S.points)] : null));
  // the switch: only for a class whose main skill hits several monsters, and only while there's more than one road to weigh,
  // or while it's off its start, so a setting that left one road can always be set back
  const reach = P.reachSkill && (P.cards.length > 1 || P.reach !== REACH[cls.id].start) ? E('div', { class: 'b-reach' },
    E('span', { class: 'b-rlab' }, 'Monsters a ' + shortName(P.reachSkill) + ' really hits'),
    E('span', { class: 'b-rbtns' }, [1, 2, 3, 4].map(n => E('button', { type: 'button', class: 'k-btn sm', 'data-reach': String(n), 'aria-pressed': String(n === P.reach),
      onclick: () => setRoad('reach', cls.id, n) }, String(n)))),
    E('span', { class: 'small' }, 'Set it to what you see in game.')) : null;
  const road = x => {
    const hours = isFinite(x.hours) ? String(Math.round(x.hours * scale)) : 'A long time';
    const stop = s => E('div', { class: 'b-stop k-row' }, mobPic(s.id),
      E('div', {}, E('div', { class: 'b-ovt' }, E('b', { class: 'b-name' }, s.name), ' ', E('span', { class: 'k-tag' }, shortName(s.skill) + (s.hits > 1 ? ', ' + s.hits + ' a cast' : ''))),
        // the place after the region never breaks inside ("Line 2 <Area 1>"), so a long map wraps after its region
        E('div', { class: 'small' }, 'Level ' + range(s.from, s.to) + ', ', ...(i => i < 0 ? [s.map] : [s.map.slice(0, i) + ': ', E('span', { class: 'b-place' }, s.map.slice(i + 3))])(s.map.indexOf(' : ')))),
      E('div', { class: 'num b-hr' }, range(money(expHour(s.paces[0], g.sec)), money(expHour(s.paces[s.paces.length - 1], g.sec)))));
    // a lone card has nothing to pick between, so it goes without the tag and the outline (its head still says it's followed)
    const followed = x.id === P.followed && P.cards.length > 1, cr = creditOf(x), note = [x.note, cr.same].filter(Boolean).join(' ');
    const nx = x.next.filter(n => name(n.id));
    const next = nx.length ? 'Next for you: ' + name(nx[0].id) + ' to ' + nx[0].target + (nx[1] ? ', then ' + name(nx[1].id) : '') + '.' : '';
    // the tag says so when the followed road is the guide road the points are on
    const onGuide = rc && rc.kind === 'on' && (ROADS[cls.id] || []).some(r => r.id === rc.road) && (x.id === rc.road || x.same.some(s => s.id === rc.road));
    // five rows shared across a row of roads (tag, head, credit, tiles, stops), so names and tiles line up
    return E('div', { class: 'b-road' + (followed ? ' followed' : ''), 'data-road': x.id },
      followed ? E('span', { class: 'k-tag y b-rtag' }, onGuide ? "The guide's next step" : 'Following') : null,
      E('button', { type: 'button', class: 'b-rhead', 'aria-pressed': String(x.id === P.followed), onclick: () => setRoad('pick', cls.id, x.id) },
        skillPic(nx[0] ? nx[0].id : x.stops[0] && x.stops[0].skill),
        E('span', { class: 'b-rtext' }, E('span', { class: 'b-rname' }, x.name), next ? E('span', { class: 'small b-rnext' }, next) : null)),
      E('div', { class: 'b-rabout' }, E('p', { class: 'small b-credit' }, linkParts(cr.parts)),
        note ? E('p', { class: 'small b-rnote' }, note) : null,
        x.resetAt ? E('p', { class: 'small b-rreset' }, 'This road uses an SP Reset Scroll at ' + x.resetAt + ', as the guide does.') : null),
      E('div', { class: 'b-rtiles' },
        E('div', { class: 'b-rtile k-card' }, E('div', { class: 'k' }, 'Hours to ' + P.target), E('div', { class: 'v' }, hours)),
        x.lemons === null ? null : E('div', { class: 'b-rtile k-card lemon' }, E('div', { class: 'k' }, 'Lemons to ' + P.target + ', ' + money(x.mesos) + ' mesos'),
          E('div', { class: 'v' }, itemPic(L.id), money(x.lemons)))),
      x.stops.length ? E('div', { class: 'b-grind' }, E('div', { class: 'b-rgh small' }, E('span', {}, "Where you'd grind"), E('span', {}, 'EXP an hour')),
        E('div', { class: 'k-rows' }, x.stops.map(stop))) : null);
  };
  // one reset line at most, and only when it saves at least an hour on the clock the tiles use
  const RL = P.resetLine, saved = RL ? Math.round(RL.saves * scale) : 0;
  const resetBox = saved >= 1 ? E('p', { class: 'small b-resetline' }, 'An SP Reset Scroll onto ' + RL.name + ' could get you to ' + P.target
    + (saved === 1 ? ' about an hour sooner.' : ' about ' + saved + ' hours sooner.')) : null;
  const leave = UNPRICED[cls.id] ? ' They leave out what ' + UNPRICED[cls.id] + ' are worth, so roads that take those early do better than shown.' : '';
  const foot = (g.tune && g.tune.why === 'tuned' ? "Estimates from the game's numbers. " + tuneText(g.tune)
    : "Estimates from the game's numbers, at a typical pace until a saved Grind run tunes them to yours.") + leave;
  box.replaceChildren(...[sign, reach, S.counts ? null : E('p', { class: 'small b-roadlabel' }, roadsWord(P.cards.length) + ' from here'),
    E('div', { class: 'b-roads' }, P.cards.map(road)), resetBox, E('p', { class: 'small b-foot' }, foot)].filter(Boolean));
  loadMobPics(); loadSkillPics(); loadPics();
}

function standingText(st) {
  const att = STAT_NAME[st.stat], mobs = plural(st.mob), top = st.steps[st.steps.length - 1];
  if (st.flat) return ["More " + att + " won't speed this spot up yet: even +40 kills " + mobs + ' no faster.',
    st.fewer ? ' One cast fewer takes about +' + st.fewer + ' ' + att + '.' : ''];
  const start = !st.starts ? 'Every bit of ' + att + ' helps here. '
    : st.starts <= 10 ? '+5 ' + att + ' changes nothing here. It starts helping at about +' + st.starts + '. '
    : '+5 and +10 ' + att + ' change nothing here. It starts helping at about +' + st.starts + '. ';
  return [start, st.stops && st.stops < 40
    ? 'At about +' + st.stops + ' it tops out at ' + top.pct + '% more EXP an hour' + (st.next ? ', and past that only ' + plural(st.next) + ' get faster.' : '; past that nothing changes here.')
    : '+40 is about ' + top.pct + '% more EXP an hour, and it keeps helping past that.'];
}

// Scrolls tab: where you stand, a card per slot with the three tiers priced from Cozy, and what a stat is worth.
// Item pictures from the client, the same sheet the loot count uses (data/loot-icons.*, npm run boss:grind), loaded the
// first time the Scrolls tab draws a card; a card drawn before then gets its picture when the sheet arrives.
// the picture sits in a ring (the kit's) wherever a row has one: .b-icon is the 38 pixel cell inside it
function itemPic(id) { const e = E('div', { class: 'b-icon', 'data-item': String(id || ''), 'aria-hidden': 'true' }); paintPic(e); return E('span', { class: 'k-ring', 'aria-hidden': 'true' }, e); }
function paintPic(e) {
  const L = ui.pics, k = L && L.items[e.dataset.item] ? L.items[e.dataset.item][3] : null;
  if (k == null) return;
  e.style.backgroundImage = 'url(data/loot-icons.png)';
  e.style.backgroundPosition = -(k % L.cols) * L.cell + 'px ' + -Math.floor(k / L.cols) * L.cell + 'px';
  e.style.width = e.style.height = L.cell + 'px';
}
function loadPics() {
  if (ui.pics !== undefined) return ui.picsLoad;
  ui.pics = null;
  return ui.picsLoad = fetch('data/loot-icons.json').then(r => r.json()).then(L => { ui.pics = L; ui.root.querySelectorAll('.b-icon').forEach(paintPic); }, () => { ui.pics = undefined; });   // (asked again the next time)
}

// ---------- the scrolls' prices from HeneFM or Cozy, the one choice the page keeps (index.html priceFrom) ----------
// HeneFM is asked at most once an hour, a minute after no answer, and not while on Cozy. fm.is is what its foot says of it
const HOUR = 3600000, fm = { next: 0, rows: null, is: { of: null, came: null, down: false }, feet: {}, hooked: false };
const onHene = () => !!(ui.deps && ui.deps.prices && ui.deps.prices.on() === 'hene');
const noScrollPrices = () => !onHene() ? 'No recent Cozy prices for the scrolls your gear takes.' : fm.rows ? 'No HeneFM prices for the scrolls your gear takes.'
  : fm.is.down ? "HeneFM isn't answering." : "Getting HeneFM's prices.";
const setPrices = () => reprice(ui.data, onHene(), fm.rows, ui.pics && ui.pics.items);
async function askHene() {
  if (!onHene() || !ui.deps.fmUrl || Date.now() < fm.next) return;
  fm.next = Date.now() + 60000;
  let got = null;
  try {
    await loadPics();
    const names = new Set(ui.data.scrolls.flatMap(f => f.tiers.map(t => f.family + ' Scroll: ' + t.tier)));
    const ids = Object.keys(ui.pics.items).filter(id => names.has(ui.pics.items[id][1].trim())).map(Number);
    const r = await fetch(ui.deps.fmUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) });
    if (r.ok) got = await r.json();
  } catch { /* said on the foot, asked again in a minute */ }
  if (got && got.at && got.items) { fm.rows = got.items; fm.is = { of: got.asOf ?? null, came: got.at, down: false }; fm.next = Date.now() + HOUR; }
  else fm.is = { ...fm.is, down: true };
  setPrices(); renderGuide(); ui.deps.prices.drawFeet();
}
// The foot under a list of prices, one for each place it shows: the same element goes back in on every render
function priceFoot(where) {
  const P = ui.deps && ui.deps.prices;
  return P ? [fm.feet[where] = fm.feet[where] || P.foot({ cozy: () => ui.data.prices && ui.data.prices.date, hene: () => fm.is })] : [];
}
function hookPrices() {
  setPrices(); askHene();
  if (fm.hooked || !ui.deps.prices) return;
  fm.hooked = true;
  ui.deps.prices.onSwitch(() => { setPrices(); askHene(); renderGuide(); });
  setInterval(askHene, 60000);
}

// Monster pictures for the Overview's Where to train rows: the client's own walk sprite, scaled down to fit the
// 38 pixel cell (never scaled up). Sizes come from data/mob-sprites.json ([w, h, frames] per client mob id),
// loaded lazily like loadPics; with no entry for an id the ring stays empty.
function mobFit([w, h, frames]) {
  const scale = Math.min(1, 38 / Math.max(w, h));
  return { w: w * scale, h: h * scale, sheet: w * frames * scale };
}
function mobPic(id) { const e = E('div', { class: 'b-icon', 'data-mob': String(id || ''), 'aria-hidden': 'true' }); paintMob(e); return E('span', { class: 'k-ring', 'aria-hidden': 'true' }, e); }
function paintMob(e) {
  const M = ui.mobs, s = M && M[e.dataset.mob];
  if (!s) return;
  const { w, h, sheet } = mobFit(s);
  e.style.backgroundImage = 'url(sprites/mobs/' + e.dataset.mob + '.png)';
  e.style.backgroundSize = sheet + 'px ' + h + 'px';
  e.style.backgroundPosition = '0 0';
  e.style.width = w + 'px';
  e.style.height = h + 'px';
}
function loadMobPics() {
  if (ui.mobs !== undefined) return;
  ui.mobs = null;
  fetch('data/mob-sprites.json').then(r => r.json()).then(M => { ui.mobs = M; ui.root.querySelectorAll('[data-mob]').forEach(paintMob); drawPanel(); }, () => {});
}
// Skill pictures for the Skill paths roads: the client's own icons (data/skill-icons.*, npm run boss:icons, the sheet the
// reader matches against), { size, icons: { id: { x, y } } } in pixels, loaded lazily like loadMobPics.
function skillPic(id) { const e = E('div', { class: 'b-icon', 'data-skill': String(id || ''), 'aria-hidden': 'true' }); paintSkill(e); return E('span', { class: 'k-ring', 'aria-hidden': 'true' }, e); }
function paintSkill(e) {
  const S = ui.skillPics, c = S && S.icons[e.dataset.skill];
  if (!c) return;
  e.style.backgroundImage = 'url(data/skill-icons.png)';
  e.style.backgroundPosition = -c.x + 'px ' + -c.y + 'px';
  e.style.width = e.style.height = S.size + 'px';
}
function loadSkillPics() {
  if (ui.skillPics !== undefined) return;
  ui.skillPics = null;
  fetch('data/skill-icons.json').then(r => r.json()).then(S => { ui.skillPics = S; ui.root.querySelectorAll('[data-skill]').forEach(paintSkill); }, () => {});
}

// A tier's Each cell when it isn't the shown deal: a price (maybe thin on sales), or none seen at all.
function tierEach(t) {
  if (t.price == null) return t.src === 'sold3d' ? 'none in 3 days' : 'no price';
  return money(t.price) + ' each' + (t.src === 'hene' ? (t.sales < FEW_SHOPS ? ', few shops' : '') : trusted(t) ? '' : ', few sales');
}
// The Compare table's compact You'd expect cell: a range or a flat number, the stat, then the damage it's worth.
function compactGain(c, t) {
  return (t.lo === t.hi ? '+' + t.lo : '+' + t.lo + ' to +' + t.hi + ', avg +' + t.expect) + ' ' + STAT_NAME[c.stat] + ' · ' + t.dmg + '%';
}
// a scroll's own page where its price is from
const scrollLink = (t, words) => t.hene || t.cozy ? E('a', { href: t.hene ? 'https://henefm.com/items/' + t.hene : 'https://cozy.markets/items/' + t.cozy, target: '_blank', rel: 'noopener' }, words) : words;
function compareCard(c) {
  const row = t => E('tr', { class: c.deal && t === c.deal ? 'best' : '' },
    E('td', {}, scrollLink(t, t.tier)),
    E('td', { class: 'n' }, t.rate + '%'),
    E('td', { class: 'n', title: t.src === 'hene' ? plain(t.sales, 'shop') + ' on HeneFM' : t.sales + ' sales on Cozy' }, tierEach(t)),
    E('td', { class: 'n' }, compactGain(c, t)),
    E('td', { class: 'n' }, t.exp > 0 ? '+' + t.exp + '%' : 'no change'),
    E('td', { class: 'n' }, t.cost ? money(t.cost) : ''),
    E('td', { class: 'n' }, t.per1 !== null ? money(t.per1) : ''));
  return E('div', { class: 'b-scard k-card' },
    E('div', { class: 'top' }, itemPic(c.itemId), E('div', {}, E('b', { title: c.family }, shortFam(c.family)))),
    E('div', { class: 'small' }, plain(c.slots, 'slot') + ' on ' + aItem(c.item) + '.'),
    E('table', { class: 'b-table' }, E('thead', {}, E('tr', {}, ...['Scroll', 'Odds', 'Each', "You'd expect", 'EXP an hour', 'Cost', 'Per 1%']
      .map((h, j) => E('th', { class: j ? 'n' : '' }, h)))), E('tbody', {}, c.tiers.map(row))));
}
// Scrolls tab: where you stand, one row a family (the best per meso deal first), compare and what a stat is worth
// folded away. Item pictures from the client, the same sheet the loot count uses (data/loot-icons.*, npm run
// boss:grind), loaded the first time the tab draws; a row drawn before then gets its picture when the sheet arrives.
function renderScrolls(g) {
  const box = ui.root.querySelector('#scrolls'), st = g.standing;
  const mobs = st ? plural(st.mob) : '';
  const say = st ? E('div', { class: 'b-here k-card' }, 'You train best at ', E('b', {}, mobs), ': ' + (ui.data.skills[st.skill] ? ui.data.skills[st.skill].name : 'your attack') + ' takes about ',
    E('b', { class: 'num' }, st.casts.toFixed(1)), ' casts each.', E('div', { class: 'small', style: 'margin-top:6px' }, ...standingText(st))) : null;

  const row = (c, i) => {
    const t = c.deal || c.show;
    const right = c.deal
      ? scrollLink(t, money(t.cost))
      : tierEach(t);
    return E('div', { class: 'k-row b-srow' },
      itemPic(c.itemId),
      E('div', {},
        i === 0 && c.deal ? [E('span', { class: 'k-tag' }, 'Best per meso'), ' '] : null,
        E('b', { title: c.family }, shortFam(c.family)), ' ',
        dealName(c, t) + ': ' + gainText(c, t) + ', ' + t.dmg + '% more damage.',
        c.deal && c.itemCozy ? [' ', E('a', { href: 'https://cozy.markets/items/' + c.itemCozy, target: '_blank', rel: 'noopener' }, 'Or buy one scrolled')] : null),
      right);
  };

  const compareBox = E('div', { id: 'b-compare' }, ...(g.scrolls.length ? g.scrolls.map(compareCard) : [E('p', { class: 'small' }, 'No damage scrolls for your gear yet.')]));
  const used = g.worth.filter(w => w.d[2] > 0), idle = g.worth.filter(w => w.d[2] === 0);
  const worth = E('table', { class: 'b-table b-worth' },
    E('thead', {}, E('tr', {}, E('th', {}, ''), E('th', { class: 'n' }, '+1'), E('th', { class: 'n' }, '+5'), E('th', { class: 'n' }, '+10'),
      E('th', { class: 'n' }, st ? 'EXP an hour at ' + mobs + ', +10' : 'EXP an hour, +10'))),
    E('tbody', {}, used.map(w => E('tr', {}, E('td', {}, w.what), ...w.d.map(x => E('td', { class: 'n' }, x + '%')), E('td', { class: 'n' }, w.exp10 === null ? '' : (w.exp10 > 0 ? '+' + w.exp10 + '%' : 'no change')))),
      idle.length ? E('tr', {}, E('td', {}, idle.map(w => w.what).join(', ')), E('td', { class: 'n' }, '0%'), E('td', { class: 'n' }, '0%'), E('td', { class: 'n' }, '0%'), E('td', { class: 'n' }, 'only for gear')) : null));
  // One line on which point is worth more, from the +10 column (a smoother read than +1's rounding).
  const ranked = used.slice().sort((a, b) => b.d[2] - a.d[2]), per = w => (w.d[2] / 10).toFixed(2) + '%';
  const verdict = ranked.length < 2 ? null : E('p', { class: 'small' }, 'Per point: ' + ranked.slice(0, 3).map(w => w.what + ' ' + per(w)).join(', ') + '. ' +
    (ranked[0].d[2] - ranked[1].d[2] <= ranked[0].d[2] * 0.05 ? ranked[0].what + ' and ' + ranked[1].what + ' are about even.' : ranked[0].what + ' is worth the most.'));
  const worthBox = E('div', { id: 'b-worthbox' }, worth, verdict);

  const credit = priceCredit(g.prices), footKids = ['A 60% scroll fails about 4 in 10, so if you want a clean item, plan on rebuying it. '];
  if (onHene()) footKids.push("Scroll prices are HeneFM's usual price, what shops ask.");
  else if (credit) {
    const idx = credit.indexOf('Cozy Markets');
    footKids.push(credit.slice(0, idx), E('a', { href: 'https://cozy.markets', target: '_blank', rel: 'noopener' }, 'Cozy Markets'), credit.slice(idx + 'Cozy Markets'.length));
  }

  box.replaceChildren(
    E('div', { class: 'b-block' }, E('h4', { class: 'b-sec' }, 'Where you stand'), say || E('p', { class: 'small' }, 'Nothing to train on yet.')),
    E('div', { class: 'b-block' }, E('h4', { class: 'b-sec' }, 'Start here: cheapest first'),
      ...(g.scrolls.length ? g.scrolls.map(row) : [E('p', { class: 'small' }, 'No damage scrolls for your gear yet.')])),
    E('div', { class: 'b-ovgo' }, fold('Compare Lesser, 60% and 10%', compareBox), fold('What a stat is worth', worthBox)),
    compareBox, worthBox,
    E('p', { class: 'small b-foot' }, ...footKids), ...priceFoot('scrolls'));
  loadPics();
}

// Quests tab: the script plus data/quests.json, loaded once and lazily like reader.js. Flips ui.quests between
// undefined (not asked), null (loading), false (failed) and the data, re-rendering the guide at each step.
let questsLoading = null;
function loadQuests() {
  if (questsLoading) return questsLoading;
  ui.quests = null;
  const script = window.Quests ? Promise.resolve() : new Promise((resolve, reject) => {
    document.head.append(E('script', { src: 'quests.js', onload: resolve, onerror: () => reject(new Error('quests.js')) }));
  });
  questsLoading = script.then(() => fetch('data/quests.json')).then(r => { if (!r.ok) throw new Error('quests.json'); return r.json(); })
    .then(data => { if (!window.Quests) throw new Error('Quests'); ui.quests = data; renderGuide(); })
    .catch(() => { ui.quests = false; renderGuide(); });
  return questsLoading;
}

// Cozy Market's listing date, named only in the Quests foot's gear note, since freezeQuests never fakes it in tests.
const listWhen = prices => prices && prices.listDate && new Date(prices.listDate + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// Quest ticks: only a signed in player's own saved build has them. tickState says which build they belong to, or which
// line the Quests foot shows instead (sign in, load yours, save yours, or ticks that didn't load). key changes whenever
// what the tab should show for ticks changes, so syncTicks knows when to draw again.
function tickState() {
  const s = me();
  if (!s) return { build: null, prompt: 'signin', key: 'signin' };
  const name = (ui.loaded && ui.loaded.ign) || (ui.editing && ui.editing.ign) || ui.lastIgn;
  const from = ui.form.from, t = from !== 'community' && from !== 'friend' ? saveTarget(name) : null;
  if (t && t.id && t.user_id === s.user_id) return { build: t, prompt: ui.done[t.id] === false ? 'failed' : null, key: 'b:' + t.id };
  const prompt = ui.mineRows === null ? null : ui.mineRows.length ? 'load' : 'save';
  return { build: null, prompt, key: prompt || '' };
}
const TICK_PROMPT = {
  signin: "Sign in and save your build to tick off quests you've done.",
  load: "Load yours from My builds to tick off quests you've done.",
  save: "Save your build to tick off quests you've done.",
  failed: "Your ticks didn't load. Try reloading the page.",
};
// A build's ticks, once: null while loading, a Set of quest ids, or false when they didn't load. An answer for a player who
// has since signed out (or in as someone else) is dropped.
function loadDone(id) {
  const done = ui.done, who = ui.who;
  done[id] = null;
  Promise.resolve().then(() => ui.deps.api.listQuestDone(id))
    .then(rows => new Set((rows || []).map(r => Number(r.quest_id))))
    .catch(() => false)
    .then(set => { if (ui.done !== done || ui.who !== who) return; done[id] = set; if (ui.qArgs) { const [g, cls] = ui.qArgs; g.questPlan = renderQuests(g, cls); renderOverview(g, cls); } else renderGuide(); });
}
// Draws the guide again only when the ticks the Quests tab shows would change (My builds landed, a first save).
function syncTicks() { if (tickState().key !== ui.tickKey) renderGuide(); }

// A pixel picture from the bitmap tool at 2 px a dot (the level steps, the quest tick); its markup comes from a fixed bitmap, never from text.
function pixelGlyph(rows) {
  const t = document.createElement('template'); t.innerHTML = window.PixelIcons.pixelSvg(rows);
  const s = t.content.firstChild; s.setAttribute('width', String(rows[0].length * 2)); s.setAttribute('height', String(rows.length * 2)); return s;
}
const CHECK_BITS = ['........#', '.......##', '......##.', '#....##..', '##..##...', '.####....', '..##.....'];
// A quest row's right side once ticks have loaded: the price and the tick (a check), or, once ticked this visit, Done and Undo.
// Both buttons name the giver and the row for a screen reader and carry the quest id for focus. While their save is out
// they wait as aria-disabled, not disabled, so focus can stay on them (pressTick turns a press away until the answer).
function tickEnd(r, price, tick) {
  const id = String(r.id), what = r.who + "'s quest for " + r.title, wait = tick.busy ? { 'aria-disabled': 'true' } : {};
  return E('div', { class: 'b-qend' }, tick.done
    ? [E('span', { class: 'b-qdone' }, 'Done'),
      E('button', { type: 'button', class: 'linkish b-qundo', 'data-q': id, 'aria-label': 'Undo the tick on ' + what, onclick: () => untickQuest(r.id), ...wait }, 'Undo')]
    : [price,
      E('button', { type: 'button', class: 'b-qtick', 'data-q': id, title: 'Done it', 'aria-label': 'Mark ' + what + ' done', onclick: () => tickQuest(r.id), ...wait },
        E('i', { 'aria-hidden': 'true' }, pixelGlyph(CHECK_BITS)))]);
}

// Ticking: the change shows at once (the row greys in place, ui.fresh keeps it on screen), the save goes out behind it with the
// row's button waiting, and only the Quests box redraws. A failed save puts things back and says so under the first block.
// The row leaves the plan when the player comes back to the tab (showTab), a reload, or a change of player.
const tickNow = () => { const b = tickState().build; return b && ui.done[b.id] ? b.id : null; };
// press: a press starts this build's fresh list when another build's is there; putting a failed save back (press false)
// touches the fresh list only when it is still this build's, so a late answer for build A can't wipe build B's
function setTick(bid, id, on, press) {
  const set = ui.done[bid];
  if (on) set.add(id); else set.delete(id);
  if (press && ui.fresh.build !== bid) ui.fresh = { build: bid, ids: new Set() };
  if (ui.fresh.build === bid) { if (on) ui.fresh.ids.add(id); else ui.fresh.ids.delete(id); }
}
// the failed save is also spoken from a hidden status element outside the Quests box (which is redrawn), so it is announced once
function tickSay(t) { const e = ui.root.querySelector('#b-tickstatus'); if (e) e.textContent = t; }
function pressTick(id, on) {
  const bid = tickNow();
  if (!bid || ui.busy.has(bid + ':' + id)) return;
  const done = ui.done, who = ui.who, busy = ui.busy, key = bid + ':' + id;
  ui.tickNote = null; tickSay('');
  setTick(bid, id, on, true);
  busy.add(key);
  if (ui.qArgs) renderQuests(...ui.qArgs);
  // the row's other button (Undo after a tick, the tick after Undo) takes the focus, waiting until the save answers
  const q = ui.root.querySelector('#quests [data-q="' + id + '"]');
  if (q && !q.closest('[hidden]')) q.focus();
  Promise.resolve().then(() => on ? ui.deps.api.addQuestDone(bid, id) : ui.deps.api.removeQuestDone(bid, id)).then(() => {
    busy.delete(key);
    if (ui.done !== done || ui.who !== who) return;
    if (ui.qArgs) renderQuests(...ui.qArgs);
  }, e => {
    busy.delete(key);
    if (ui.done !== done || ui.who !== who || !ui.done[bid]) return;
    setTick(bid, id, !on, false);
    ui.tickNote = (on ? "Couldn't save that tick: " : "Couldn't undo that tick: ") + ((e && e.message) || 'something went wrong');
    tickSay(ui.tickNote);
    renderGuide();
  });
}
const tickQuest = id => pressTick(id, true);
const untickQuest = id => pressTick(id, false);

// questsFor(g, cls, tick) -> { plan, look, parties, gearPriced }, the pure shaping of ui.quests for this character.
// me matches quests.js's shape: level, the job for rewards keyed by job, the class's reqJob bit, and its weapon stem,
// plus done: the build's ticked quests once they've loaded (minus the ones ticked this visit, which stay on screen greyed).
function questsFor(g, cls, tick) {
  const Q = ui.quests;
  const me = { level: g.stats.level, job: phaseOf(cls, g.stats.level).job, mask: cls.jobMask, weapon: slotOf(g.stats, cls) };
  const id = tick && tick.build && tick.build.id, set = id && ui.done[id];
  if (set) me.done = ui.fresh.build === id ? new Set([...set].filter(q => !ui.fresh.ids.has(q))) : set;
  const plan = window.Quests.plan(Q, me, window.Quests.stamp(new Date()));
  const mobs = [...g.overview.spots.map(x => x.row), ...g.stages.map(st => st.picks[0])];
  const look = window.Quests.lookOut(plan.wanting, Q, mobs, (ui.data.drops && ui.data.drops.mobs) || {});
  const parties = (Q.parties || []).filter(pt => me.level >= pt.from);
  const gearPriced = [...plan.open, ...plan.soon].some(r => r.gearPriced);
  return { plan, look, parties, gearPriced };
}

// A quest row: the item's picture, a title (with an optional tag, At 48) and small say line, and the right side
// value, linked to Cozy when the row names one priced item. tick is null (no ticks here) or { done, busy }: the price
// and the tick button, or a greyed row (is-done) with Done and Undo in place of the price.
function questRow(row, tag, tick) {
  const price = row.link
    ? E('a', { class: 'b-hr', href: 'https://cozy.markets/items/' + row.link, target: '_blank', rel: 'noopener' }, row.right)
    : E('div', { class: 'b-hr' }, row.right);
  return E('div', { class: 'k-row b-qrow' + (tick && tick.done ? ' is-done' : '') },
    itemPic(row.pic),
    E('div', {},
      E('div', { class: 'b-ovt' }, row.title, tag ? [' ', E('span', { class: 'k-tag' }, tag)] : null),
      E('div', { class: 'small' }, row.say)),
    tick ? tickEnd(row, price, tick) : price);
}

// Quests tab: what's open now, what's coming up, what to look out for towards it, and parties for a change of pace.
// Returns the plan (for Task 8) or null while loading, failed, or before the level is known.
function renderQuests(g, cls) {
  const box = ui.root.querySelector('#quests'), tick = tickState();
  ui.tickKey = tick.key; ui.qArgs = [g, cls];
  if (ui.quests === null) { box.replaceChildren(E('p', { class: 'small' }, 'Loading the quests.')); return null; }
  if (ui.quests === false) { box.replaceChildren(E('p', { class: 'small' }, "Quests didn't load. Try reloading the page.")); return null; }

  // the first time a build is met, its ticks load (and draw the guide again when they land); buttons only once they have
  if (tick.build && ui.done[tick.build.id] === undefined) loadDone(tick.build.id);
  const bid = tick.build && ui.done[tick.build.id] ? tick.build.id : null;
  const tickOf = r => bid ? { done: ui.fresh.build === bid && ui.fresh.ids.has(r.id), busy: ui.busy.has(bid + ':' + r.id) } : null;
  const { plan, look, parties, gearPriced } = questsFor(g, cls, tick);
  const sec = text => E('h4', { class: 'b-sec' }, text);
  const partyRow = pt => questRow({ pic: pt.pic, title: pt.name, say: pt.say, right: pt.right, link: null });
  // while the tab is showing, a redraw keeps an opened list open and the focus on the button it was on
  const showing = !box.hidden, unfold = showing && !!box.querySelector('.b-qopen .b-extra:not([hidden])');
  const was = document.activeElement, inBox = !!was && box.contains(was), keepQ = inBox && was.dataset ? was.dataset.q : null;

  let openBlock = null;
  if (plan.open.length) {
    openBlock = E('div', { class: 'b-block b-qopen' }, sec('Quests open at level ' + g.stats.level),
      ...plan.open.map((r, i) => extra(questRow(r, null, tickOf(r)), i, 5)));
    moreButton(openBlock, 'Show ' + (plan.open.length - 5) + ' more');
    const more = unfold && openBlock.querySelector('.b-more');
    if (more) { for (const x of openBlock.querySelectorAll('.b-extra')) x.hidden = false; more.textContent = 'Show less'; }
  }
  const soonBlock = plan.soon.length
    ? E('div', { class: 'b-block b-qsoon' }, sec('Coming up by level ' + (g.stats.level + 5)), ...plan.soon.map(r => questRow(r, 'At ' + r.at, tickOf(r))))
    : null;
  const nothing = (!plan.open.length && !plan.soon.length)
    ? E('div', { class: 'b-block' }, E('p', { class: 'small' }, 'Nothing worth chasing yet.')) : null;
  const lookBlock = look.length ? E('div', { class: 'b-block b-qlook' }, sec('Look out for these'), ...look.map(r => questRow(r))) : null;
  const boredBlock = parties.length ? E('div', { class: 'b-block b-qbored' }, sec('Bored of grinding?'), ...parties.map(partyRow)) : null;

  const credit = priceCredit(g.prices), footKids = [];
  if (credit) {
    const idx = credit.indexOf('Cozy Markets');
    footKids.push(credit.slice(0, idx), E('a', { href: 'https://cozy.markets', target: '_blank', rel: 'noopener' }, 'Cozy Markets'), credit.slice(idx + 'Cozy Markets'.length));
  }
  if (gearPriced) { const w = listWhen(g.prices); if (w) footKids.push(" Gear is Cozy's usual price, " + w + '.'); }
  if (tick.prompt) footKids.push((footKids.length ? ' ' : '') + TICK_PROMPT[tick.prompt]);

  const footP = footKids.length ? E('p', { class: 'small b-foot' }, ...footKids) : null;
  // a tick that didn't save says so under the first block, until the next press or leaving the tab
  const note = ui.tickNote ? E('p', { class: 'small b-qnote' }, ui.tickNote) : null;
  const blocks = [openBlock, soonBlock, nothing].filter(Boolean);
  box.replaceChildren(...[blocks[0], note, ...blocks.slice(1), lookBlock, boredBlock, footP].filter(Boolean));
  loadPics();

  const now = document.activeElement;
  if (showing && keepQ && (!now || now === document.body)) {
    const to = box.querySelector('[data-q="' + keepQ + '"]');
    if (to) to.focus();
  }
  return plan;
}

// Closed since the bracket page (2026-12-06): their panels still draw and showTab still opens them, only the tab buttons
// are hidden and a saved one isn't reopened.
const CLOSED_TABS = new Set(['quests', 'gear', 'scrolls']);
const TABS = [['overview', 'Overview'], ['train', 'Train'], ['quests', 'Quests'], ['paths', 'Skill paths'], ['points', 'Points'], ['gear', 'Gear'], ['scrolls', 'Scrolls'], ['mybuilds', 'My builds']];
// The Points tab holds the stat table, so its plan lives in a box of its own that a redraw can replace without losing the typing.
const panelBox = id => ui.root.querySelector(id === 'points' ? '#b-pointsplan' : '#' + id);
// the tab the player left on, unless it has closed since
const savedTab = () => { const t = ui.deps.store.get('bt.btab'); return CLOSED_TABS.has(t) ? 'overview' : t; };
// persist false: a tab shown for a moment (the stat table, while a typed number is being turned down) isn't the tab the player chose
function showTab(t, persist = true) {
  if (!TABS.some(([id]) => id === t)) t = 'overview';
  for (const [id] of TABS) {
    ui.root.querySelector('#' + id).hidden = id !== t;
    ui.root.querySelector('[data-tab="' + id + '"]').setAttribute('aria-selected', String(id === t));
  }
  if (persist) ui.deps.store.set('bt.btab', t);
  // leaving Quests: rows ticked this visit leave the plan and a note about a failed save goes, so the box draws again
  if (t !== 'quests' && (ui.fresh.ids.size || ui.tickNote)) { ui.fresh = { build: null, ids: new Set() }; ui.tickNote = null; tickSay(''); renderGuide(); }
}
// Add them, and Read from game: the Points tab, on the first box still empty.
function goStats() {
  showTab('points');
  const first = [...ui.root.querySelectorAll('#b-stats input')].find(i => !i.value) || ui.root.querySelector('#b-stats input');
  if (first) first.focus();
}

function renderGuide() {
  const cls = CLASSES[ui.form.cls], msg = ui.root.querySelector('#b-msg'), out = ui.root.querySelector('#b-guide');
  const g = buildGuide(rawStats(), ui.form.cls, ui.data, roadsFor(ui.form.cls));
  ui.wornCount = g.ok ? g.wornCount : null; ui.pg = [g, cls];
  msg.className = '';
  if (!g.ok) {
    // no guide yet (a beginner, no level, a number turned down): the window stays up with just the two tabs that still work, the stat
    // table to fix a box where it is and My builds to load a saved one
    // ui.qArgs goes too, so a save answering late can't draw the emptied Quests box from the last character's guide
    ui.limited = true; out.hidden = false; ui.pathsPass = null; ui.qArgs = null;
    ui.root.querySelector('#b-big').replaceChildren();
    for (const [id] of TABS) if (id !== 'mybuilds') panelBox(id).replaceChildren();
    for (const [id] of TABS) ui.root.querySelector('[data-tab="' + id + '"]').hidden = id !== 'points' && id !== 'mybuilds';
    const cur = ui.root.querySelector('.b-dtabs [aria-selected="true"]');
    if (!cur || cur.hidden) showTab('points', false);
    ui.root.querySelector('#b-estimated').hidden = true;
    if (g.beginner) { msg.className = 'note'; msg.textContent = 'Your 1st job starts at level ' + g.advance + '. Talk to ' + g.npc + ' then come back for a guide.'; }
    else { msg.className = 'error'; msg.textContent = g.errors.join(' '); }
    drawPanel();
    return g;
  }
  out.hidden = false;
  if (ui.limited) {
    ui.limited = false;
    for (const [id] of TABS) ui.root.querySelector('[data-tab="' + id + '"]').hidden = CLOSED_TABS.has(id);
    showTab(savedTab());
  }
  { const runs = runsFor(g); applyTune(g, tuneFor(g), runs, mapClock(g)); }
  const guessed = [...new Set(g.assumed.map(k => ASSUMED_LABEL[k]))];
  if (guessed.length) {
    msg.className = 'note';
    msg.replaceChildren('Guessed from your level: ' + guessed.join(', ') + '. ',
      E('button', { type: 'button', class: 'linkish', onclick: goStats }, 'Add them'), ' for a sharper guide.');
  } else msg.replaceChildren();
  out.querySelector('#b-estimated').hidden = !g.estimated;
  out.querySelector('#b-estimated-why').textContent = g.estimated || '';
  renderBig(g, cls); renderPanels(g); renderPaths(g, cls);
  if (ui.quests === undefined) loadQuests();
  g.questPlan = renderQuests(g, cls);
  renderOverview(g, cls);
  drawPanel();
  return g;
}

// New build: a blank form in the same class for another character. Saved builds stay as they are, and Save makes a new one.
function newBuild() {
  ui.form = { cls: ui.form.cls, v: {}, s: {} };
  ui.read.clear(); ui.linked = 0; ui.editing = null; ui.loaded = null; ui.lastIgn = ''; ui.deps.store.set('bt.ign', '');
  saveForm(); buildForm(); renderGuide(); renderSave();
}

// New friend's build: the same blank form, marked as someone else's character (EXP an hour isn't tuned from your sessions).
function newFriendBuild() {
  ui.form = { cls: ui.form.cls, v: {}, s: {}, from: 'friend' };
  ui.read.clear(); ui.linked = 0; ui.editing = null; ui.loaded = null; ui.lastIgn = ''; ui.deps.store.set('bt.ign', '');
  saveForm(); buildForm(); renderGuide(); renderSave();
}

// Puts a build's stats into the calculator (from a saved card: from is 'mine' or 'community').
function fill(raw, clsId, from) {
  const { skills, friend, ...v } = raw || {};
  if (friend) from = 'friend';
  ui.form = { cls: CLASSES[clsId] ? clsId : ui.form.cls, v: {}, s: {}, ...(FROM.includes(from) ? { from } : {}) };
  ui.read.clear(); ui.linked = 0;
  for (const [k, x] of Object.entries(v)) if (x != null) ui.form.v[k] = String(x);
  for (const [k, x] of Object.entries(skills || {})) if (x != null) ui.form.s[k] = String(x);
  saveForm(); buildForm(); renderGuide();
}

/* ---------- Read from game ---------- */

const BASE_KEYS = ['level', 'str', 'dex', 'int', 'luk'], DETAIL_KEYS = ['atkMin', 'atkMax', 'magic', 'acc', 'critRate', 'critDmg'];
const formKeys = cls => fieldsOf(cls).map(([k]) => k);
const inputLabel = k => (Object.values(INPUTS).flat().find(([x]) => x === k) || [k, k])[1];
const jobOf = id => Math.floor(Number(id) / 10000);
const tierOf = job => job > 0 ? (job % 100 === 0 ? 1 : 2) : 0;

// The class a read belongs to: the job line when it names one, else the class whose skills were read.
function classOf(job, skills) {
  if (job && CLASSES[job]) return job;
  const jobs = new Set(Object.keys(skills || {}).map(jobOf));
  const c = Object.values(CLASSES).find(c => c.skillOrder && c.skillOrder.some(([id]) => jobs.has(jobOf(id))));
  return c ? c.id : undefined;
}
// Whether validateStats takes these read values on their own (any class that has the box, at a typical level).
function readOk(keys, vals) {
  const raw = { level: keys.includes('level') ? vals.level : 50 };
  for (const k of keys) raw[k] = vals[k];
  return !validateStats(raw, keys.some(k => /^(atk|crit)/.test(k)) ? 'assassin' : 'cleric').errors.length;
}

// Puts what the screen reader read into the form without clearing anything else. A value validateStats rejects or a
// skill level above its max is skipped. Boxes the form doesn't show are kept for when the class changes. Filled boxes are marked.
function take({ cls, values = {}, skills = {} } = {}) {
  const filled = [], skipped = [];
  if (CLASSES[cls] && cls !== ui.form.cls) { ui.form.cls = cls; delete ui.form.gear; delete ui.form.gearDone; dropHiddenCrit(cls); }
  const c = CLASSES[ui.form.cls], shown = formKeys(c), vals = {};
  for (const [k, x] of Object.entries(values)) if (LABEL[k] && !blank(x)) vals[k] = x;
  if ('atkMin' in vals || 'atkMax' in vals) {
    const pair = { atkMin: 'atkMin' in vals ? vals.atkMin : vals.atkMax, atkMax: 'atkMax' in vals ? vals.atkMax : vals.atkMin };
    if (!readOk(['atkMin', 'atkMax'], pair)) for (const k of ['atkMin', 'atkMax']) if (k in vals) { skipped.push(k); delete vals[k]; }
  }
  for (const k of Object.keys(vals)) if (!/^atk/.test(k) && !readOk([k], vals)) { skipped.push(k); delete vals[k]; }
  // A box this class hides is kept too: a 1st job window names no class, so the player often picks it after reading.
  for (const [k, x] of Object.entries(vals)) { ui.form.v[k] = String(x); ui.read.add('v:' + k); if (shown.includes(k)) filled.push(k); }
  for (const [id, x] of Object.entries(skills)) {
    const row = ui.data.skills[id], n = Number(x);
    if (!row || !Number.isInteger(n) || n < 0 || n > row.max) { skipped.push(String(id)); continue; }
    if (skillsFor(c, formLevel()).includes(Number(id))) { ui.form.s[id] = String(n); ui.read.add('s:' + id); filled.push(String(id)); }
  }
  // the first box a read fills makes the form the reader's; a fix typed after that stays marked edited
  if ((Object.keys(vals).length || filled.length) && ui.form.from !== 'read') { ui.form.from = 'read'; delete ui.form.edited; }
  clearTimeout(ui.timer);
  saveForm(); buildForm(); renderGuide();
  if (window.track) window.track('read_applied', { cls: ui.form.cls, filled: filled.length, skipped: skipped.length });
  return { filled, skipped };
}

// reader.js and the skill icons load the first time someone opens Read from game.
let readerLoading = null;
function loadReader() {
  if (readerLoading) return readerLoading;
  const script = window.Reader ? Promise.resolve() : new Promise((resolve, reject) => {
    document.head.append(E('script', { src: 'reader.js', onload: resolve, onerror: () => reject(new Error('reader.js')) }));
  });
  const json = fetch('data/skill-icons.json').then(r => { if (!r.ok) throw new Error('skill-icons.json'); return r.json(); });
  const png = new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new Error('skill-icons.png')); im.src = 'data/skill-icons.png'; });
  readerLoading = Promise.all([script, json, png]).then(([, j, im]) => window.Reader.setIcons(j, im));
  readerLoading.catch(() => { readerLoading = null; });
  return readerLoading;
}

/* Worn gear from hovered tooltips (screen.js readTip): only on this share, never in a Grind session. screen.js, its
   pictures and the item sheet load when a share starts; until then, and if they fail, the stat reader works as before */
let gearLoading = null, gearReady = false, gearCanvas = null;
function loadGear() {
  if (gearLoading) return gearLoading;
  const script = window.MapleScreen ? Promise.resolve() : new Promise((resolve, reject) => {
    document.head.append(E('script', { src: 'screen.js', onload: resolve, onerror: () => reject(new Error('screen.js')) }));
  });
  const json = f => fetch('data/' + f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
  const png = new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new Error('loot-icons.png')); im.src = 'data/loot-icons.png'; });
  gearLoading = Promise.all([script, json('grind-pictures.json'), json('loot-icons.json'), png])
    .then(([, pics, index, sheet]) => window.MapleScreen.load(pics).then(() => { window.MapleScreen.loadLoot(sheet, index); gearReady = true; }));
  gearLoading.catch(() => { gearLoading = null; });
  return gearLoading;
}
// where the gear stands against the stat window's own count: '' nothing read, 'part', 'done', or 'changed' (more seen
// than the window has, or it added up once and no longer does)
function gearState() {
  const worn = ui.form.gear, c = ui.wornCount;
  if (!worn || !Object.keys(worn).length) return '';
  if (!c || c.owed === null) return 'part';
  return c.seen === c.owed ? 'done' : c.seen > c.owed || ui.form.gearDone ? 'changed' : 'part';
}
const GEAR_WAIT = 15000, GEAR_MISS = 2000, GEAR_OPEN = 10000;
const PAUSED = 'Paused while the Something off? box is open. Close it and the reading goes on.';
// One shared frame: the hovered tooltip, when the Equipment window is open on its Equip tab. A read that passes the
// item's checks fills its slot; a tooltip that stays unread for two seconds says so
function readGear(img) {
  const cls = CLASSES[ui.form.cls], lv = Number(ui.form.v.level);
  if (!gearReady || !cls || !DATA) return;
  if (!gearCanvas) gearCanvas = document.createElement('canvas');
  if (gearCanvas.width !== img.w || gearCanvas.height !== img.h) { gearCanvas.width = img.w; gearCanvas.height = img.h; }
  gearCanvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
  // shields are looked for too, only to say they're left out (the plan has no shield slot yet)
  const top = lv >= 1 ? lv : 200, shields = DATA.gear.filter(g => g.slot === 'Shield' && fits(g, cls) && g.level <= top).map(g => g.id);
  const r = window.MapleScreen.readTip(gearCanvas, { ids: wearable(cls, top).concat(shields) }), now = Date.now(), G = rd.gear;
  // the Equipment window is up (on any tab, with or without a tooltip): the share waits for the gear
  if (r.reason !== 'no equipment window' && r.reason !== 'no pictures') G.tipAt = now;
  const w = r.ok ? wornFrom(r) : null;
  if (r.ok && r.ids.every(id => shields.includes(id))) { G.miss = null; G.msg = "That's a shield. Shields aren't in the plan yet, so it's left out."; }
  else if (w) {
    G.miss = null; G.msg = '';
    if (JSON.stringify((ui.form.gear || {})[w.slot]) !== JSON.stringify(w)) {
      ui.form.gear = keepWorn(ui.form.gear, w);
      saveForm(); renderGuide();
      const st = gearState();
      if (st === 'done' && !ui.form.gearDone) { ui.form.gearDone = true; saveForm(); }
      if (window.track) window.track('gear_read', { cls: ui.form.cls, slot: w.slot, state: st });
    }
  } else if (r.at) {
    if (!G.miss || Math.abs(G.miss.x - r.at.x) > 3 || Math.abs(G.miss.y - r.at.y) > 3) G.miss = { x: r.at.x, y: r.at.y, since: now };
    G.msg = now - G.miss.since >= GEAR_MISS ? "Couldn't read that one, try hovering it over a darker spot." : '';
  } else { G.miss = null; G.msg = ''; }
}
// the share goes on while the Equipment window is up (seen in the last 15 seconds) and the gear doesn't add up yet
// (or, once the stats and skills are all in, for 10 seconds so there's time to open it)
const gearBusy = () => { const G = rd.gear, now = Date.now(); return gearReady && gearState() !== 'done' && ((G.tipAt && now - G.tipAt < GEAR_WAIT) || (G.readAt && now - G.readAt < GEAR_OPEN)); };
// The Gear strip in the reader panel: a ring a slot, lit with the item and its slots left once read, and a foot that says
// how much of the stat window's gear points are in. Tucked to its foot line with the panel
function renderGear() {
  const box = ui.root.querySelector('#r-gear'), cls = CLASSES[ui.form.cls];
  if (!box || !cls || !DATA) return;
  const worn = ui.form.gear || {}, st = gearState(), c = ui.wornCount, sharing = ui.capture && ui.capture.sharing();
  const cell = k => { const w = worn[k]; return E('div', { class: 'b-gcell' + (w ? ' on' : '') }, w ? itemPic(w.id) : E('span', { class: 'k-ring', 'aria-hidden': 'true' }),
    E('div', { class: 'small' }, E('b', {}, w ? w.name : k), E('div', {}, w ? plain(w.slots, 'slot') + ' left' : 'not seen'))); };
  const foot = rd.gear.msg || (st === 'done' ? 'All your gear is in.' : st === 'changed' ? 'Your gear changed, hover what you swapped.'
    : st === 'part' && c && c.owed !== null ? c.seen + ' of your ' + c.owed + ' stat points from gear seen, hover the rest.'
    : 'For your own gear, open your Equipment window while sharing and hover each item.');
  box.hidden = ui.tucked && !st;
  box.replaceChildren(E('h4', { class: 'b-sec' }, 'Gear'), E('div', { class: 'b-grings', ...(ui.tucked || (st === 'done' && !sharing) ? { hidden: '' } : {}) }, ...wornSlots(cls, worn).map(cell)),
    E('p', { class: 'small' + (rd.gear.msg ? ' b-gmiss' : ''), id: 'r-gearfoot' }, foot));
  loadPics();
}

const CHECK = [['stat', 'Stats'], ['detail', 'Detail'], ['t1', '1st job skills'], ['t2', '2nd job skills']];
// A reading session (one share, or pastes until the next share). Keys are 'luk' or 's4100000'.
// got: read and filled; bad: the last read of a key, when the form turned it down (key to value); asked: keys on the
// "please type" line; typed: asked keys the player then typed in; tiers: the job and row count each skill tab showed last.
// gear: when the Equipment window was last seen (tipAt), when the stats and skills were all in (readAt), the tooltip
// that won't read (miss) and its line (msg)
const newSession = () => ({ got: new Set(), bad: new Map(), asked: new Set(), typed: new Set(), stat: false, detail: false, tiers: {}, last: null, status: '', gear: { tipAt: 0, readAt: 0, miss: null, msg: '' } });
let rd = newSession();
const formValue = k => /^s\d+$/.test(k) ? ui.form.s[k.slice(1)] : ui.form.v[k];
// read, or typed in by the player after the panel asked for it (and not left empty)
const have = k => rd.got.has(k) || (rd.typed.has(k) && !blank(formValue(k)));
function typedIn(inputKey) {
  const k = inputKey.startsWith('s:') ? 's' + inputKey.slice(2) : inputKey.slice(2);
  if (rd.asked.has(k)) { rd.typed.add(k); renderReader(); }
}

// Whether the form has a box for a key ('luk', or 's4100000' for a skill), so the player could type it.
function inForm(k) {
  const c = CLASSES[ui.form.cls];
  return /^s\d+$/.test(k) ? skillsFor(c, formLevel()).includes(Number(k.slice(1))) : formKeys(c).includes(k);
}
// Where each checklist item stands: 'done', 'part' (some read) or '' (nothing yet), with a count for skill tabs.
// A skill tab only needs the skills the form has a box for (a Cleric's form has none for the 1st job tab), and a
// character under level 30 has no 2nd job tab yet, so that item is skipped.
function checklist() {
  const need = keys => keys.filter(inForm);
  const of = (seen, keys) => !seen ? '' : keys.every(have) ? 'done' : 'part';
  const out = { stat: { state: of(rd.stat, need(BASE_KEYS)) }, detail: { state: of(rd.detail, need(DETAIL_KEYS)) } };
  const lv = Number(ui.form.v.level), firstJob = have('level') && lv >= 1 && lv < ADVANCE;
  for (const t of [1, 2]) {
    if (t === 2 && firstJob) { out.t2 = { state: 'done', skip: true }; continue; }
    const tab = rd.tiers[t];
    if (!tab) { out['t' + t] = { state: '' }; continue; }
    // every skill of the tab's job (to tell a cut off tab), and the ones the form asks for
    const all = Object.keys(ui.data.skills).filter(id => jobOf(id) === tab.job && ui.data.skills[id].name);
    const ids = all.filter(id => inForm('s' + id)), missing = ids.filter(id => !have('s' + id));
    out['t' + t] = { state: missing.length ? 'part' : 'done', have: ids.length - missing.length, of: ids.length, missing, cut: tab.rows < all.length };
  }
  return out;
}
const allDone = () => Object.values(checklist()).every(x => x.state === 'done');

function renderReader() {
  drawPanel();
  const box = ui.root.querySelector('#r-check');
  if (!box) return;
  const ck = checklist(), lines = [], ask = [], scroll = [];
  box.replaceChildren(...CHECK.map(([k, name]) => E('li', ck[k].state ? { class: ck[k].state } : {},
    name + (ck[k].skip ? ' (none until level ' + ADVANCE + ')' : ck[k].state === 'part' && ck[k].of ? ' (' + ck[k].have + ' of ' + ck[k].of + ')' : ''))));
  const skill = id => ui.data.skills[id] ? ui.data.skills[id].name : id;
  // only boxes the form has are asked for: anything else can't be typed
  if (rd.stat) for (const k of BASE_KEYS) if (inForm(k) && !have(k)) ask.push(k);
  if (rd.detail) for (const k of DETAIL_KEYS) if (inForm(k) && !have(k)) ask.push(k);
  for (const k of rd.bad.keys()) if (inForm(k) && !have(k)) ask.push(k);
  for (const t of ['t1', 't2']) if (ck[t].missing) (ck[t].cut ? scroll : ask).push(...ck[t].missing.map(id => 's' + id));
  rd.asked = new Set([...rd.asked, ...ask]);
  const name = k => /^s\d+$/.test(k) ? skill(k.slice(1)) : inputLabel(k), last = rd.last;
  if (ask.length) lines.push("Couldn't read, please type: " + [...new Set(ask.map(name))].join(', '));
  if (scroll.length) lines.push('Scroll down to show ' + [...new Set(scroll.map(name))].join(', '));
  if (rd.stat && !rd.detail) lines.push('Open DETAIL too, for attack and accuracy');
  // a share can't be pasted again, so a share is told to fix the game's size instead
  if (last && last.error === 'scale') lines.push(last.from === 'share' ? "Your game window looks an unusual size, so it can't be read. Try the game at its normal size." : 'Please paste a plain unscaled screenshot');
  else if (last && last.error && last.from === 'paste') lines.push("Couldn't find a stat or skill window in that picture.");
  else if (last && last.unreadTab) lines.push("Couldn't read that skill tab. Move the mouse off it and try again.");
  ui.root.querySelector('#r-msg').replaceChildren(...lines.map(t => E('p', {}, t)));
  ui.root.querySelector('#r-status').textContent = rd.status;
  renderGear();
}

// One picture or shared frame: read it, put what's new into the form, and tick the checklist.
function onImage(img, { from }) {
  // the pixels the reader is handed are already its own copy, so keeping the last one costs no extra copying
  ui.lastPic = { img, at: Date.now() };
  const share = from === 'share';
  // a read holds the page for about a third of a second, so typing in the Something off? box lagged: wait while it's open
  // and say so, or the share looks dead (Rimmah, 2026-12-07: "the stats and skills aren't picking up", typed into that box)
  if (share && document.getElementById('flag-panel')) { if (rd.status !== PAUSED) { rd.was = rd.status; rd.status = PAUSED; renderReader(); } return {}; }
  if (rd.status === PAUSED) { rd.status = rd.was || ''; if (rd.gear.readAt) rd.gear.readAt = Date.now(); }
  const r = window.Reader.readAll(img);
  // While sharing, the same frame comes in twice a second: leave out what was read, typed, or turned down at this value,
  // so the form is only rebuilt when something new turns up.
  const fresh = (k, x) => !share || !(have(k) || rd.typed.has(k) || rd.bad.get(k) === String(x));
  const values = {}, skills = {};
  for (const [k, x] of Object.entries(r.values)) if (k !== 'job' && fresh(k, x)) values[k] = x;
  for (const [id, x] of Object.entries(r.skills)) if (fresh('s' + id, x)) skills[id] = x;
  const cls = classOf(r.values.job, r.skills);
  let skipped = [];
  if (Object.keys(values).length || Object.keys(skills).length || (CLASSES[cls] && cls !== ui.form.cls)) skipped = take({ cls, values, skills }).skipped;
  // a turned down read takes the key off got, so the panel asks for it again
  const keep = (k, key, x) => { if (skipped.includes(k)) { rd.bad.set(key, String(x)); rd.got.delete(key); } else { rd.got.add(key); rd.bad.delete(key); } };
  for (const [k, x] of Object.entries(values)) keep(k, k, x);
  for (const [id, x] of Object.entries(skills)) keep(id, 's' + id, x);
  if (Object.keys(r.values).length || r.missing.length) rd.stat = true;
  if (r.detail) rd.detail = true;
  const ids = Object.keys(r.skills);
  for (const job of new Set(ids.map(jobOf))) {
    const t = tierOf(job);
    if (t) rd.tiers[t] = { job, rows: ids.filter(id => jobOf(id) === job).length + r.unknownRows };
  }
  rd.last = { from, error: r.error, unreadTab: !ids.length && r.unknownRows > 0 };
  if (share) try { readGear(img); } catch (e) { setTimeout(() => { throw e; }); }
  // stats and skills first: the share stays on a little longer for the gear (it used to stop before any was hovered)
  const all = allDone();
  if (share && all && !rd.gear.readAt) rd.gear.readAt = Date.now();
  const done = all && !(share && gearBusy());
  if (done && !share) rd.status = 'All read. Check the marked boxes, then save.';
  if (share && all && !done) rd.status = 'Stats and skills are in. For your gear, open your Equipment window and hover each item. It stops by itself when the gear adds up or the window is closed.';
  renderReader();
  // everything is read: tuck the panel away to its status line once the share has had its say
  if (done) setTimeout(() => tuckReader(true));
  return { done };
}

// The reader panel opens under the card, with the drawer, so the boxes it fills (marked) and the ones it asks for show.
function tuckReader(tuck) {
  const panel = ui.root.querySelector('#b-reader');
  for (const sel of ['.r-area', '#r-check', '#r-msg', '#b-readnote']) { const e = panel.querySelector(sel); if (e) e.hidden = tuck; }
  ui.tucked = tuck; renderGear();
  const btn = ui.root.querySelector('#b-readbtn');
  btn.hidden = !tuck; btn.disabled = false;
}
// In the app: find MapleStory and pick it (the first one when there are several, as Box Odds does). None: say so, ask for nothing.
async function findGameForReader() {
  const app = window.sixPathApp, none = () => { rd.status = "Can't find MapleStory. Open the game, then try again."; renderReader(); return false; };
  let wins = [];
  try { wins = (await app.findGame()) || []; } catch (e) { /* the same as none */ }
  if (!wins.length) return none();
  try { await app.pickGame(wins[0].id); } catch (e) { return none(); }
  return true;
}
function openReader() {
  const panel = ui.root.querySelector('#b-reader'), btn = ui.root.querySelector('#b-readbtn'), note = panel.querySelector('#b-readnote');
  // read again: the panel is already built, so open it back up for a fresh read
  if (ui.capture) { rd = newSession(); rd.status = ''; renderReader(); tuckReader(false); showTab('points'); return Promise.resolve(); }
  panel.hidden = false; showTab('points');
  btn.disabled = true; note.textContent = 'Loading the reader...';
  return loadReader().then(() => {
    btn.hidden = true; note.textContent = "Open your Character Stat window with DETAIL, then your Skill window, and click through your 1st and 2nd job tabs. Every box it fills is marked so you can check it. For your gear, open your Equipment window while sharing and hover each item. Reading happens on your computer, and your game pictures stay there unless you send one with a Something off? report.";
    const area = E('div', { class: 'r-area' });
    panel.append(area, E('ul', { id: 'r-check' }), E('p', { id: 'r-status' }), E('div', { id: 'r-msg' }), E('div', { id: 'r-gear', class: 'b-gstrip' }));
    // join: reads Grind's share with no picker and leaves it running; keepWhenHidden: a read asked from the panel (Read stats) goes on with Your Path out of sight, one started on the page stops when the tab is left
    ui.capture = window.Reader.capture(area, { el: (t, a, ...k) => E(t, t === 'button' ? { ...a, class: 'k-btn sm' } : a, ...k), onImage, join: true, keepWhenHidden: () => !!ui.panelAsk,
      // the Windows app shares only a window it picked just before (its shim refuses the rest), so find the game first, as Grind does
      beforeStart: window.sixPathApp && typeof window.sixPathApp.findGame === 'function' ? () => window.Reader.sharing() || findGameForReader() : null,   // joining Grind's share keeps the game it picked
      say: t => { rd.status = t; renderReader(); },
      onState: (state, why) => {
        if (state === 'sharing') { rd = newSession(); rd.status = 'Watching your game window. It stops by itself once everything is read.'; loadGear().catch(() => {}); }
        else rd.status = { done: 'All read. Check the marked boxes, then save.', time: 'Stopped sharing after 2 minutes. Press Share the game window to try again.',
          stop: 'Stopped sharing.', ended: 'Stopped sharing.', hidden: 'Stopped sharing because you left the Builds tab.' }[why] || '';
        if (why === 'done') ui.panelAsk = false;
        renderReader();
      } });
    renderReader();
  }, () => { btn.disabled = false; note.textContent = "The reader didn't load. Try again."; });
}

/* ---------- Saving and browsing ---------- */

// Shrinks a screenshot to at most 1000 px wide and under 1 MB before it's uploaded.
async function shrinkImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error("That file isn't a picture.");
  let img;
  try { img = await createImageBitmap(file); } catch { throw new Error("That file isn't a picture."); }
  const scale = Math.min(1, 1000 / img.width), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.85, 0.6]) {
    let blob = await new Promise(r => c.toBlob(r, 'image/webp', q));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= 1048576) return blob;
  }
  throw new Error('That picture is too big, try a smaller screenshot.');
}

const me = () => ui.deps.session && ui.deps.session();
// What a card shows in one line, from whatever stats the player typed.
function statLine(b) {
  const s = b.stats || {}, bits = [];
  for (const k of ['str', 'dex', 'int', 'luk']) if (s[k] != null) bits.push(STAT_NAME[k] + ' ' + s[k]);
  if (s.atkMin != null && s.atkMax != null) bits.push('Attack ' + s.atkMin + ' to ' + s.atkMax);
  if (s.magic != null) bits.push('Magic ' + s.magic);
  if (s.acc != null) bits.push('Accuracy ' + s.acc);
  return bits.join(', ');
}
// The typed numbers only: blank boxes are left out rather than saved as guesses.
function typedStats() {
  const stats = { skills: {} };
  for (const [k, x] of Object.entries(ui.form.v)) if (!blank(x) && isFinite(Number(x))) stats[k] = Number(x);
  for (const [k, x] of Object.entries(ui.form.s)) if (!blank(x) && isFinite(Number(x))) stats.skills[k] = Number(x);
  // a friend's build keeps saying so, so EXP an hour is never tuned from your own sessions
  if (ui.form.from === 'friend') stats.friend = 1;
  return stats;
}

// What a Save would write to: the build being edited, the one loaded from My builds, or a saved build of yours with the same character name.
function saveTarget(ign) {
  if (ui.editing) return ui.editing;
  if (ui.loaded && (!ign || ui.loaded.ign.toLowerCase() === ign.toLowerCase())) return ui.loaded;
  return ign ? (ui.mineRows || []).find(b => b.ign.toLowerCase() === ign.toLowerCase()) || null : null;
}
// The Save button's words: the build it writes back to, or a plain Save build.
const saveLabel = (ed, target) => ed ? 'Save changes' : target ? 'Save to ' + target.ign : 'Save build';
function renderSave() {
  const box = ui.root.querySelector('#b-savebody'), s = me(), ed = ui.editing, target = ed || ui.loaded;
  if (!s) {
    box.replaceChildren(E('p', {}, 'Sign in with Discord to save this build. Saved builds show the character name you type, never your Discord name.'),
      E('button', { type: 'button', class: 'k-btn', onclick: () => ui.deps.signIn && ui.deps.signIn() }, 'Sign in with Discord'));
    return;
  }
  const field = (id, label, value, max, cls) => E('label', cls ? { class: cls } : {}, label, E('input', { id, maxlength: String(max), value: value || '', autocomplete: 'off' }));
  box.replaceChildren(E('p', { class: 'small' }, target ? 'Saves the numbers above back to ' + target.ign + '. Anyone can see saved builds.'
      : 'Saves the numbers above to your profile. Type the name once and it is remembered. Anyone can see saved builds.'),
    E('div', { class: 'b-row' },
      field('b-ign', 'Character name', target ? target.ign : ui.lastIgn, 12),
      E('button', { id: 'b-savebtn', type: 'button', class: 'k-btn key', onclick: () => save() }, saveLabel(ed, target)),
      ed ? E('button', { type: 'button', class: 'k-btn', onclick: () => { ui.editing = null; renderSave(); } }, 'Cancel') : null),
    E('details', { class: 'b-more-details', ...(ed ? { open: '' } : {}) }, E('summary', {}, 'Where you train, a note, a screenshot (optional)'),
      E('div', { class: 'b-row' },
        field('b-trains', 'Where you train', target ? target.trains_at : '', 80, 'grow'),
        field('b-note', 'Note (gear, scrolls, anything)', target ? target.note : '', 280, 'grow'),
        E('label', {}, target && target.shot_path ? 'Replace equip screenshot' : 'Equip screenshot (optional)', E('input', { id: 'b-shot', type: 'file', accept: 'image/*' })))),
    E('p', { id: 'b-savemsg' }));
}

// The toolbar's Save build: one click for a signed in player who has a name to save under. Otherwise the My builds tab opens on the name.
function quickSave() {
  const s = me(), name = (ui.loaded && ui.loaded.ign) || (ui.editing && ui.editing.ign) || ui.lastIgn;
  if (!s || !name) {
    showTab('mybuilds'); renderSave();
    const box = ui.root.querySelector('#b-ign');
    if (box) { box.focus(); const m = ui.root.querySelector('#b-savemsg'); if (m) m.textContent = 'Type your character name once, then Save.'; }
    return;
  }
  save(name, true);
}

async function save(quickName, quiet) {
  const say = t => { const m = ui.root.querySelector('#b-savemsg'); if (m) m.textContent = t; if (quiet) { const g = ui.root.querySelector('#b-msg'); g.className = 'note'; g.textContent = t; } };
  const btn = ui.root.querySelector('#b-savebtn'), val = id => { const e = ui.root.querySelector(id); return e ? e.value.trim() : ''; };
  const ign = quickName || val('#b-ign');
  if (!ign) return say('Type your character name first.');
  const v = validateStats(rawStats(), ui.form.cls);
  if (v.errors.length) return say(v.errors.join(' '));
  // one save at a time, from either Save button, so a double press can't write two builds
  if (ui.saving) return;
  ui.saving = true; if (btn) btn.disabled = true;
  let target = saveTarget(ign);
  // right after a reload My builds may not be here yet: wait for it, so a build of this name is updated and not saved twice
  if (!target && ui.mineRows === null && me()) {
    say('Checking your saved builds...');
    await renderMine(); target = saveTarget(ign);
    if (ui.mineRows === null) { ui.saving = false; const b2 = ui.root.querySelector('#b-savebtn'); if (b2) b2.disabled = false; return say("Couldn't check your saved builds. Try again."); }
  }
  const fileBox = ui.root.querySelector('#b-shot'), file = fileBox && fileBox.files[0];
  // a quick save keeps what the saved build already says; the form's boxes are only read when it is on screen
  const typed = !quiet && ui.root.querySelector('#b-trains');
  say('Saving...');
  let shot = target ? target.shot_path || null : null, note = '';
  try {
    if (file) {
      try { shot = await ui.deps.api.uploadShot(await shrinkImage(file)); }
      catch (e) { note = 'Saved without the picture: ' + e.message; }
    }
    const row = { ign, class: ui.form.cls, level: v.stats.level, stats: typedStats(),
      trains_at: typed ? val('#b-trains') : target ? target.trains_at || '' : '', note: typed ? val('#b-note') : target ? target.note || '' : '', shot_path: shot };
    if (target) row.id = target.id;
    const saved = await ui.deps.api.saveBuild(row);
    // A replaced picture is no longer used by anything.
    if (target && target.shot_path && shot !== target.shot_path) ui.deps.api.removeShot(target.shot_path).catch(() => {});
    if (window.track) { const lv = v.stats.level; window.track('build_saved', { cls: ui.form.cls, level_band: lv < 30 ? '1-29' : lv < 50 ? '30-49' : lv < 70 ? '50-69' : '70+', is_new: target ? 0 : 1 }); }
    const newId = !target && saved && saved.id;
    if (newId && ui.done) ui.done[newId] = new Set();
    ui.lastIgn = ign; ui.editing = null; ui.loaded = { ...row, id: (saved && saved.id) || row.id, user_id: me() && me().user_id };
    ui.deps.store.set('bt.ign', ign);
    if (ui.form.from === 'community') { ui.form.from = 'mine'; saveForm(); }
    // a first save shows its tick buttons straight away (before say, since drawing the guide clears its note line)
    renderSave(); syncTicks(); say(note || 'Saved ' + ign + '.');
    loadList(); renderMine();
  } catch (e) {
    if (shot && (!target || shot !== target.shot_path)) ui.deps.api.removeShot(shot).catch(() => {});
    say("Couldn't save: " + e.message);
  } finally { ui.saving = false; const b2 = ui.root.querySelector('#b-savebtn'); if (b2) b2.disabled = false; }
}

function renderFilters() {
  const f = ui.filter, on = () => { clearTimeout(ui.listTimer); ui.listTimer = setTimeout(loadList, 250); };
  const num = (id, label, key) => E('label', {}, label, E('input', { id, inputmode: 'numeric', value: f[key], oninput: e => { f[key] = e.target.value.trim(); on(); } }));
  return E('div', { class: 'b-row' },
    E('label', {}, 'Class', E('select', { id: 'b-filter-class', onchange: e => { f.cls = e.target.value; loadList(); } },
      E('option', { value: '' }, 'All classes'), Object.values(CLASSES).map(c => E('option', { value: c.id }, c.name)))),
    num('b-filter-min', 'Level from', 'minLv'), num('b-filter-max', 'Level to', 'maxLv'),
    E('label', {}, 'Sort', E('select', { id: 'b-filter-sort', onchange: e => { f.sort = e.target.value; loadList(); } },
      E('option', { value: 'level' }, 'Highest level'), E('option', { value: 'new' }, 'Newest'))));
}

function card(b) {
  const s = me(), mine = s && b.user_id === s.user_id, admin = ui.deps.admin && ui.deps.admin();
  const cls = CLASSES[b.class];
  return E('article', { class: 'b-card k-card' },
    E('h4', {}, b.ign),
    E('p', { class: 'b-nums' }, 'Lv ' + b.level + ' ' + (cls ? cls.name : b.class) + (b.hidden ? ', hidden' : '')),
    E('p', {}, statLine(b)),
    b.trains_at ? E('p', {}, 'Trains at ', E('b', {}, b.trains_at)) : null,
    b.note ? E('p', { class: 'muted' }, b.note) : null,
    b.shot_path ? E('img', { src: ui.deps.api.shotUrl(b.shot_path), alt: b.ign + "'s equipment", loading: 'lazy' }) : null,
    E('div', { class: 'b-actions' },
      E('button', { type: 'button', class: 'k-btn sm', onclick: () => { load(b, !!mine); ui.root.scrollIntoView({ behavior: 'smooth' }); } }, 'Load into calculator'),
      mine ? E('button', { type: 'button', class: 'k-btn sm', onclick: () => { ui.editing = b; fill(b.stats, b.class, 'mine'); ui.loaded = b; renderSave(); ui.root.querySelector('#b-savebody').scrollIntoView({ behavior: 'smooth' }); } }, 'Edit') : null,
      mine ? E('button', { type: 'button', class: 'k-btn sm', onclick: () => remove(b) }, 'Delete') : null,
      admin && !mine ? E('button', { type: 'button', class: 'k-btn sm', onclick: () => ui.deps.api.hideBuild(b.id).then(loadList, e => alert(e.message)) }, 'Hide') : null));
}

async function remove(b) {
  if (!confirm('Delete ' + b.ign + '? This also deletes its screenshot.')) return;
  try {
    await ui.deps.api.deleteBuild(b.id);
    if (b.shot_path) await ui.deps.api.removeShot(b.shot_path).catch(() => {});
    if (ui.editing && ui.editing.id === b.id) ui.editing = null;
    if (ui.loaded && ui.loaded.id === b.id) ui.loaded = null;
    renderSave(); loadList(); renderMine();
  } catch (e) { alert("Couldn't delete: " + e.message); }
}

async function loadList() {
  const list = ui.root.querySelector('#b-list'), gen = ++ui.listGen, f = ui.filter;
  const lv = x => { const n = parseInt(x, 10); return n >= 1 && n <= 200 ? n : undefined; };
  try {
    const rows = await ui.deps.api.listBuilds({ cls: f.cls || undefined, minLv: lv(f.minLv), maxLv: lv(f.maxLv), sort: f.sort });
    if (gen !== ui.listGen) return;
    list.replaceChildren(...(rows.length ? rows.map(card) : [E('p', { class: 'empty' }, 'No builds yet for these filters.')]));
  } catch (e) {
    if (gen === ui.listGen) list.replaceChildren(E('p', { class: 'empty' }, "Couldn't load builds: " + e.message));
  }
}

// Called on every auth event, including token refreshes and coming back to the tab, so it leaves
// a half typed save form alone unless the signed in player or their admin flag really changed.
function refresh() {
  if (!ui.root) return;
  const s = me(), who = (s ? s.user_id : '') + '|' + !!(ui.deps.admin && ui.deps.admin());
  if (who === ui.who) return;
  ui.who = who; ui.grind = null;
  // ticks and My builds belong to the player: a new one starts with none known, until their list and ticks land
  ui.done = {}; ui.fresh = { build: null, ids: new Set() }; ui.mineRows = null; ui.busy = new Set(); ui.tickNote = null;
  renderSave(); loadList(); renderMine(); renderGuide();
}

// The header's Sign out: a build loaded from My builds is that player's character, so it leaves the form with them.
function signedOut() { if (ui.root && ui.form && ui.form.from === 'mine') newBuild(); }

function mount(root, deps) {
  ui.root = root; ui.deps = deps; ui.data = deps.data; DATA = deps.data;
  ui.editing = null; ui.loaded = null; ui.mineRows = null; ui.done = {}; ui.fresh = { build: null, ids: new Set() }; ui.busy = new Set(); ui.tickNote = null; ui.qArgs = null; ui.limited = false; ui.lastIgn = ''; try { ui.lastIgn = ui.deps.store.get('bt.ign') || ''; } catch { /* no saved name */ } ui.listGen = 0; ui.who = null; ui.filter = { cls: '', minLv: '', maxLv: '', sort: 'level' };
  loadForm(); loadRoads(); ui.linked = 0; takeLink();
  // coming back to Your Path (from the Grind tab, say): a run saved since then should show, so the sessions load again
  if (!ui.hashed && window.addEventListener) { ui.hashed = true; setInterval(renderLinked, 60000); window.addEventListener('hashchange', () => { if (ui.root && takeLink()) { buildForm(); renderGuide(); renderSave(); renderMine(); } if (location.hash === '#builds' && ui.root && me() && ui.grind && ui.grind.rows) loadGrind(true); }); }
  const shut = open => open ? {} : { hidden: '' };
  const P = window.PixelIcons;
  // a flat button with its pixel picture (the Grind page's buttons); the minus is built from the same bitmap tool
  const sign = (id, icon, label, onclick, more) => E('button', { id, type: 'button', class: 'k-btn', onclick, ...more }, E('i', { 'aria-hidden': 'true' }, P.railIcon(icon)), E('span', {}, label));
  const step = (id, label, d, glyph) => E('button', { id, type: 'button', class: 'k-sq', 'aria-label': label, title: label, onclick: () => stepLevel(d) }, glyph);
  const minus = () => pixelGlyph(['#####']), plus = () => pixelGlyph(['..#..', '..#..', '#####', '..#..', '..#..']);
  // a visitor with no class yet sees the class pills open; everyone else finds them behind Change class
  const pickOpen = ui.firstVisit;
  // one column: the character window (name, level, buttons, numbers), the guide window (tabs on its plank), then Save build and Community
  // builds as windows of their own when open
  root.replaceChildren(E('div', { class: 'k-col b-col' },
    E('section', { id: 'b-char', class: 'k-win b-win' },
      E('div', { class: 'k-bar' }, E('h2', { id: 'b-name' }), E('small', { id: 'b-branch' }),
        E('button', { id: 'b-chgclass', type: 'button', class: 'b-chg', 'aria-controls': 'b-picker', 'aria-expanded': String(pickOpen), onclick: () => toggle('b-picker') }, 'Change class'),
        E('span', { class: 'push b-lv' }, E('span', { class: 'b-lvl' }, 'Level'),
          step('b-lvdown', 'Level down', -1, minus()),
          E('input', { id: 'b-f-level', inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Level', oninput: typeLevel }),
          step('b-lvup', 'Level up', 1, plus()))),
      E('div', { class: 'k-pad b-pad' },
        E('div', { class: 'k-tools', id: 'b-tools' },
          E('button', { id: 'b-readbtn', type: 'button', class: 'k-btn key', onclick: openReader }, E('i', { 'aria-hidden': 'true' }, P.railIcon('frame')), E('span', {}, 'Read from game')),
          sign('b-savetoggle', 'save', 'Save build', quickSave, { title: 'Save to your profile' }),
          sign('b-new', 'plus', 'New build', newBuild),
          sign('b-friend', 'plus', "New friend's build", newFriendBuild, { title: "For a build that isn't your character" }),
          E('span', { id: 'b-linked', class: 'push', hidden: '' })),
        E('div', { id: 'b-picker', class: 'b-picker', ...shut(pickOpen) }, E('div', { id: 'b-tiles', class: 'b-tiles' }), E('div', { id: 'b-paths', class: 'b-paths' })),
        E('div', { id: 'b-reader', class: 'b-reader k-card', hidden: '' },
          E('p', { id: 'b-readnote', class: 'small' }, 'Reads your stat and skill windows, from a shared game window or a screenshot.')),
        E('div', { id: 'b-big', class: 'b-big' }),
        E('p', { id: 'b-msg' }))),
    E('div', { id: 'b-guide', hidden: '' },
      E('section', { id: 'b-guidewin', class: 'k-win b-win' },
        E('div', { class: 'k-bar' }, E('div', { class: 'b-dtabs', role: 'tablist' }, TABS.map(([id, name]) =>
          E('button', { type: 'button', role: 'tab', 'data-tab': id, 'aria-controls': id, onclick: () => showTab(id), ...(CLOSED_TABS.has(id) ? { hidden: '' } : {}) }, name)))),
        E('div', { class: 'k-pad b-gpad' },
          TABS.map(([id]) => E('section', { id, class: 'b-dpanel', role: 'tabpanel' },
            // the Points tab carries the stat table above its plan; My builds holds the saved characters, the save form and Community builds
            ...(id === 'points' ? [E('div', { id: 'b-stats', class: 'b-stats' }), E('div', { id: 'b-pointsplan' })]
              : id === 'mybuilds' ? [E('h4', { class: 'b-sec' }, 'My builds'), E('div', { id: 'b-mine', class: 'b-mine' }),
                E('h4', { class: 'b-sec' }, 'Save this build'), E('div', { id: 'b-savebody', class: 'b-panel' }),
                E('h4', { class: 'b-sec' }, 'Community builds'),
                E('p', { class: 'small' }, "Other players' characters, their stats and where they train. Load one into the calculator to see its guide."),
                renderFilters(), E('div', { id: 'b-list' })] : []))),
          E('p', { id: 'b-tickstatus', class: 'k-sr', role: 'status' }), estimatedNote())))));
  showTab(savedTab());
  buildForm();
  hookPrices();
  renderGuide();
  refresh();
  // what a Something off? report carries from this tab (index.html keeps it)
  // (what Read from game filled, what it asked to be typed, and what the form turned down)
  return { report: () => ({ tab: ui.deps.store.get('bt.btab') || 'train', form: ui.form, read: rd.last, filled: [...ui.read],
    asked: [...rd.asked], bad: Object.fromEntries(rd.bad), find: { q: ui.find.q, id: ui.find.id } }),
    // the last picture Read from game read, on a canvas of its own, once the share has stopped (while it runs, the
    // live frame goes instead); null when nothing was read since the page loaded
    frame: () => {
      if (!ui.lastPic || (ui.capture && ui.capture.sharing())) return null;
      const { img, at } = ui.lastPic, c = document.createElement('canvas');
      c.width = img.w; c.height = img.h;
      c.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
      return { canvas: c, at };
    } };
}
const estimatedNote = () => E('p', { id: 'b-estimated', class: 'k-foot b-badge', hidden: '' }, E('b', {}, 'Estimated. '), E('span', { id: 'b-estimated-why' }));

window.Builds = { panel, bracket, planSkills, skillsFor, skillsAt, slotOf, comparePaths, resetLine, roadBar, modelRoads, MODEL_ATTACKS, roadLine, ROADS, roadIds, roadState, recognize, ZERO_OK, REACH, HOLD, ROAD_KILLS, roadTarget, mainAttack, crowdHits, rankWith, attackModel, statsAt, planAP, pathClass, firstJobSkills, indieMagic, roadStats, tuneSeconds, expMinOf, EXP_TABLE, STEP_SEC, expHour, hoursTo, healRange, HEAL, standingText, KILL_GAP, CLASSES, BRANCHES, branchOf, weaponsFor, mastery, physRange, spellRange, weaponAttackFromMax, WEAPONS, physAct, windowRange, levelScale, hitChance, defend, elemMult, makeRng, castsToKill,
  validateStats, rankMobs, rankMaps, mapRuns, whereList, buildGuide, pointsPlan, mount, fill, refresh, signedOut, shrinkImage, take, classOf,
  dropGroups, findItems, droppers, meowMap, wearers, kindOf, gainRange, trusted, bestScroll, money, plural, mobFit, wornFrom, keepWorn, wearable, wornSlots, wornCount, nextSet, nextStep, swapRows,
  fightModels, fightOf, killCounts, spotModel, planScrolls, reprice, sureScroll, planGear, typicalSkills };
})();
