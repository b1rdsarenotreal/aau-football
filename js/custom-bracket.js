// Custom brackets: the format the bracket editor (AAU Dynasty, #/brackets)
// saves and the sport apps play (the owner's ask, Dec. 2026). This file is
// shared word for word with the apps that play custom brackets (copied as
// js/custom-bracket.js); it has no imports.
//
// A bracket:
//   { v: 1, id, name, teams: N, updated,
//     pools: [{ key: 'A', name: 'Pool A', seeds: [0, 3, 4, 7] }],   // optional
//     games: [{ key, code, label, day, order, a, b, pool?, cond?, flip?, sec?, col? }],
//     final: ['CH', 'IF'] }        // the games that can crown the champion, in order
// Seeds are 0-based (seed 0 is the No. 1 seed). A game's slots (a, b) are refs:
//   { seed: i }               the i-th seed
//   { bye: true }             nobody: the other team moves on
//   { w: key } / { l: key }   the winner / loser of a game
//   { pool: 'A', place: 1 }   a pool's 1st (2nd, ...) place team, once its games are done
//   { place: 2, rank: 1 }     the best (rank 1), second best ... of all pools' 2nd-place teams
// A game with `pool` counts in that pool's standings (wins, then head to
// head between two tied teams, then run/goal/point difference in pool
// games, then fewer allowed, then the better seed).
// `cond` makes a game happen only sometimes:
//   { ifWins: 'CH', slot: 'b' }      only if game CH's b team (the team from
//                                     the elimination bracket) won it: the
//                                     "if necessary" game
//   { split: ['F1', 'F2'] }          only if F1 and F2 had different winners
//   { untilWins: 3, games: [...] }   only while nobody has 3 wins in those games
// `flip: key` swaps home and away from that game (series game 2, the
// if-necessary game). `day` is the day of the tournament week (Mon–Sun) and
// `order` the order within the day. `sec` ('W', 'L', 'F', 'P') and `col` are
// the editor's layout hints.

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_NAMES = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
export const BYE = 'BYE';
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
export const ordinal = n => ORD[n] || `${n}th`;
export const LIBRARY_DB = 'aau-brackets';

// When a game is played: day, then order (also the order to play them).
export const gameTime = g => DAYS.indexOf(g.day) * 100 + (+g.order || 0);

// ---------- playing a bracket ----------
// An event is { seeds: [team, ...], pools, nodes: games with winner, loser,
// rw (the winner's runs/goals/points) and rl, final }. The apps keep their
// own events; these functions read them.
const nodeOf = (ev, key) => ev.nodes.find(n => n.key === key);

export function poolStandings(ev, key) {
  const pool = (ev.pools || []).find(p => p.key === key);
  if (!pool) return null;
  const teams = pool.seeds.map(i => ev.seeds[i] ?? BYE).filter(t => t !== BYE);
  const games = ev.nodes.filter(n => n.pool === key);
  const rec = Object.fromEntries(teams.map(t => [t, { team: t, w: 0, l: 0, t: 0, f: 0, a: 0, seed: ev.seeds.indexOf(t) }]));
  for (const n of games) {
    if (!n.winner) continue;
    const W = rec[n.winner], L = rec[n.loser];
    if (n.tie) { if (W) { W.t++; W.f += n.rw || 0; W.a += n.rl || 0; } if (L) { L.t++; L.f += n.rl || 0; L.a += n.rw || 0; } continue; }
    if (W) { W.w++; W.f += n.rw || 0; W.a += n.rl || 0; }
    if (L) { L.l++; L.f += n.rl || 0; L.a += n.rw || 0; }
  }
  const pct = r => (r.w + r.l + r.t ? (r.w + r.t / 2) / (r.w + r.l + r.t) : 0);
  const h2h = (x, y) => games.filter(n => n.winner && !n.tie && ((n.winner === x && n.loser === y) || (n.winner === y && n.loser === x))).reduce((s, n) => s + (n.winner === x ? 1 : -1), 0);
  const list = Object.values(rec).sort((x, y) => pct(y) - pct(x) || (y.f - y.a) - (x.f - x.a) || x.a - y.a || x.seed - y.seed);
  // Head to head settles two teams tied on record.
  for (let i = 0; i + 1 < list.length; i++) {
    const x = list[i], y = list[i + 1];
    if (pct(x) !== pct(y)) continue;
    if ((i > 0 && pct(list[i - 1]) === pct(x)) || (i + 2 < list.length && pct(list[i + 2]) === pct(x))) continue;
    if (h2h(y.team, x.team) > 0) [list[i], list[i + 1]] = [y, x];
  }
  return { teams: list, done: games.length > 0 && games.every(n => n.winner) };
}

export function resolveRef(ev, ref) {
  if (!ref) return null;
  if (ref.bye) return BYE;
  if ('seed' in ref) return ev.seeds[ref.seed] ?? BYE;
  if (ref.w || ref.l) { const n = nodeOf(ev, ref.w || ref.l); return n ? (ref.w ? n.winner : n.loser) || null : null; }
  if (ref.pool) { const st = poolStandings(ev, ref.pool); return st?.done ? st.teams[ref.place - 1]?.team || BYE : null; }
  if (ref.place) {
    const rows = [];
    for (const p of ev.pools || []) { const st = poolStandings(ev, p.key); if (!st?.done) return null; if (st.teams[ref.place - 1]) rows.push(st.teams[ref.place - 1]); }
    const pct = r => (r.w + r.l + r.t ? (r.w + r.t / 2) / (r.w + r.l + r.t) : 0);
    rows.sort((x, y) => pct(y) - pct(x) || (y.f - y.a) - (x.f - x.a) || x.a - y.a || x.seed - y.seed);
    return rows[ref.rank - 1]?.team || BYE;
  }
  return null;
}

// Whether a game happens: 'yes', 'no', or 'wait' (not known yet).
export function condState(ev, node) {
  const c = node.cond;
  if (!c) return 'yes';
  if (c.ifWins) {
    const g = nodeOf(ev, c.ifWins);
    if (!g?.winner) return 'wait';
    return g.winner === resolveRef(ev, g[c.slot || 'b']) ? 'yes' : 'no';
  }
  if (c.split) {
    const [x, y] = c.split.map(k => nodeOf(ev, k));
    if (!x?.winner || !y?.winner) return 'wait';
    return x.winner !== y.winner ? 'yes' : 'no';
  }
  if (c.untilWins) {
    const wins = {};
    for (const k of c.games || []) {
      const g = nodeOf(ev, k);
      if (!g) continue;
      if (!g.winner) { if (condState(ev, g) === 'no') continue; return 'wait'; }
      wins[g.winner] = (wins[g.winner] || 0) + 1;
    }
    return Object.values(wins).some(n => n >= c.untilWins) ? 'no' : 'yes';
  }
  return 'yes';
}

// The champion: the winner of the last game in `final` that was played; a
// game that turned out not to be needed is skipped.
export function bracketChampion(ev) {
  const fin = ev.final?.length ? ev.final : [ev.nodes[ev.nodes.length - 1]?.key];
  for (let i = fin.length - 1; i >= 0; i--) {
    const n = nodeOf(ev, fin[i]);
    if (!n) continue;
    if (n.winner) return n.winner === BYE ? null : n.winner;
    if (condState(ev, n) === 'no') continue;
    return null;
  }
  return null;
}

// ---------- describing ----------
export function refText(br, ref) {
  if (!ref) return '—';
  if (ref.bye) return 'Bye';
  if ('seed' in ref) return `No. ${ref.seed + 1} seed`;
  if (ref.w || ref.l) { const g = br.games.find(x => x.key === (ref.w || ref.l)); return `${ref.w ? 'Winner' : 'Loser'} of ${g?.code || ref.w || ref.l}`; }
  if (ref.pool) { const p = (br.pools || []).find(x => x.key === ref.pool); return `${p?.name || 'Pool ' + ref.pool} ${ordinal(ref.place)}`; }
  if (ref.place) return `${ref.rank === 1 ? 'Best' : ordinal(ref.rank) + '-best'} ${ordinal(ref.place)}-place team`;
  return '—';
}
export function condText(br, g) {
  const c = g.cond;
  if (!c) return '';
  const code = k => br.games.find(x => x.key === k)?.code || k;
  if (c.ifWins) return `Only if ${refText(br, br.games.find(x => x.key === c.ifWins)?.[c.slot || 'b'])} wins ${code(c.ifWins)}`;
  if (c.split) return `Only if ${code(c.split[0])} and ${code(c.split[1])} split`;
  if (c.untilWins) return `Only until a team wins ${c.untilWins} of ${(c.games || []).map(code).join(', ')}`;
  return '';
}

// ---------- checking ----------
// Errors stop a bracket from being played; warnings are worth a look.
export function validate(br) {
  const errors = [], warnings = [];
  const N = br.teams | 0;
  if (!(N >= 2 && N <= 32)) errors.push('A bracket needs 2 to 32 teams.');
  const keys = new Set();
  for (const g of br.games || []) { if (keys.has(g.key)) errors.push(`Two games are called ${g.key}.`); keys.add(g.key); }
  const byKey = Object.fromEntries((br.games || []).map(g => [g.key, g]));
  const poolKeys = new Set((br.pools || []).map(p => p.key));
  const entered = new Map(); // seed -> where it first plays
  for (const p of br.pools || []) {
    if (!p.seeds?.length) errors.push(`${p.name} has no teams.`);
    for (const s of p.seeds || []) { if (s < 0 || s >= N) errors.push(`${p.name} has a seed outside 1–${N}.`); if (entered.has(s)) errors.push(`No. ${s + 1} seed is placed twice.`); entered.set(s, p.name); }
    const pg = (br.games || []).filter(g => g.pool === p.key);
    if (!pg.length) errors.push(`${p.name} has no games.`);
    for (const g of pg) for (const r of [g.a, g.b]) if (!(r && 'seed' in r && p.seeds.includes(r.seed))) errors.push(`${g.code}: a ${p.name} game must be between ${p.name} teams.`);
  }
  for (const g of br.games || []) {
    if (!DAYS.includes(g.day)) errors.push(`${g.code}: pick a day.`);
    for (const side of ['a', 'b']) {
      const r = g[side];
      if (!r) { errors.push(`${g.code}: both teams need a source.`); continue; }
      if (r.bye) { if (g.pool) errors.push(`${g.code}: a pool game can't be against a bye.`); continue; }
      if ('seed' in r) {
        if (r.seed < 0 || r.seed >= N) errors.push(`${g.code}: seed ${r.seed + 1} is outside 1–${N}.`);
        else if (!g.pool) { if (entered.has(r.seed) && entered.get(r.seed) !== g.code) errors.push(`No. ${r.seed + 1} seed is placed twice (${entered.get(r.seed)} and ${g.code}).`); entered.set(r.seed, g.code); }
      } else if (r.w || r.l) {
        const src = byKey[r.w || r.l];
        if (!src) errors.push(`${g.code}: game ${r.w || r.l} doesn't exist.`);
        else if (gameTime(src) >= gameTime(g)) errors.push(`${g.code} comes before (or with) ${src.code}, which it waits on.`);
      } else if (r.pool) {
        if (!poolKeys.has(r.pool)) errors.push(`${g.code}: pool ${r.pool} doesn't exist.`);
        else { const last = Math.max(...(br.games || []).filter(x => x.pool === r.pool).map(gameTime)); if (last >= gameTime(g)) errors.push(`${g.code} comes before ${r.pool}'s pool games end.`); }
        const p = (br.pools || []).find(x => x.key === r.pool);
        if (p && r.place > p.seeds.length) errors.push(`${g.code}: ${p.name} has only ${p.seeds.length} teams.`);
      } else if (r.place) {
        if (!(br.pools || []).length) errors.push(`${g.code}: there are no pools.`);
      }
    }
  }
  // Each winner and loser should go somewhere at most once.
  const used = {};
  for (const g of br.games || []) for (const r of [g.a, g.b]) if (r && (r.w || r.l)) { const k = (r.w ? 'W:' : 'L:') + (r.w || r.l); used[k] = (used[k] || 0) + 1; }
  for (const [k, n] of Object.entries(used)) if (n > 1) errors.push(`The ${k[0] === 'W' ? 'winner' : 'loser'} of ${byKey[k.slice(2)]?.code || k.slice(2)} is sent to ${n} games.`);
  for (const s of Array.from({ length: N }, (_, i) => i)) if (!entered.has(s)) errors.push(`No. ${s + 1} seed never plays.`);
  // Pool places used twice.
  const places = {};
  for (const g of br.games || []) for (const r of [g.a, g.b]) if (r?.pool) { const k = `${r.pool}${r.place}`; places[k] = (places[k] || 0) + 1; }
  for (const [k, n] of Object.entries(places)) if (n > 1) errors.push(`Pool ${k[0]}'s ${ordinal(+k.slice(1))} place is sent to ${n} games.`);
  if (!(br.final || []).length || br.final.some(k => !byKey[k])) errors.push('Pick the game (or games) that decide the champion.');
  for (const g of br.games || []) {
    const c = g.cond;
    if (!c) continue;
    for (const k of c.ifWins ? [c.ifWins] : c.split || c.games || []) if (!byKey[k]) errors.push(`${g.code}: its condition names a game that doesn't exist.`);
  }
  // A winner nobody plays (except the champion's games): a dead end.
  if (!errors.length) {
    const fin = new Set(br.final);
    for (const g of br.games) if (!g.pool && !fin.has(g.key) && !used['W:' + g.key] && !(br.games.some(x => x.cond && (x.cond.ifWins === g.key || x.cond.split?.includes(g.key) || x.cond.games?.includes(g.key)))))
      warnings.push(`The winner of ${g.code} doesn't go anywhere.`);
  }
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

// Play a bracket with made-up results (better seeds win a bit more often):
// the champion, every game's teams and winner, and how many games each team
// played on a day (warnings for three or more).
export function simulate(br, rand = Math.random) {
  const seeds = Array.from({ length: br.teams }, (_, i) => `Seed ${i + 1}`);
  const ev = { seeds, pools: br.pools || [], final: br.final, nodes: br.games.map(g => ({ ...g, winner: null, loser: null })) };
  const order = [...ev.nodes].sort((x, y) => gameTime(x) - gameTime(y));
  const played = [];
  for (let pass = 0; pass < order.length + 2; pass++) {
    let moved = false;
    for (const n of order) {
      if (n.winner || n.skip) continue;
      const st = condState(ev, n);
      if (st === 'no') { n.skip = true; moved = true; continue; }
      if (st === 'wait') continue;
      const a = resolveRef(ev, n.a), b = resolveRef(ev, n.b);
      if (!a || !b) continue;
      if (a === BYE || b === BYE) { n.winner = a === BYE ? b : a; n.loser = BYE; moved = true; continue; }
      const sa = seeds.indexOf(a), sb = seeds.indexOf(b);
      const pA = 0.5 + Math.max(-0.25, Math.min(0.25, (sb - sa) * 0.03));
      const aw = rand() < pA;
      n.winner = aw ? a : b; n.loser = aw ? b : a; n.rw = 3 + Math.floor(rand() * 5); n.rl = Math.floor(rand() * n.rw);
      n.teams = [a, b]; played.push(n); moved = true;
    }
    if (!moved) break;
  }
  const perDay = {};
  for (const n of played) for (const t of n.teams) { const k = `${t}|${n.day}`; perDay[k] = (perDay[k] || 0) + 1; }
  const heavy = Object.entries(perDay).filter(([, c]) => c >= 3).map(([k, c]) => `${k.split('|')[0]} plays ${c} games on ${DAY_NAMES[k.split('|')[1]]}`);
  const stuck = ev.nodes.filter(n => !n.winner && !n.skip).map(n => n.code);
  const champion = bracketChampion(ev);
  const games = Object.values(perDay).length ? Math.max(...seeds.map(t => played.filter(n => n.teams.includes(t)).length)) : 0;
  return { champion, nodes: ev.nodes, played: played.length, stuck, heavy, maxGames: games };
}

// ---------- templates ----------
const pad = (n, w = 2) => String(n).padStart(w, '0');
let uid = 0;
export const newId = () => `b-${Date.now().toString(36)}${(uid++).toString(36)}`;
// Days for rounds that end on `last` (default Sunday).
function roundDays(count, last = 'Sun') {
  const end = DAYS.indexOf(last);
  return Array.from({ length: count }, (_, i) => DAYS[Math.max(0, end - (count - 1 - i))]);
}
// Finals as one game or a best of three (G2 flips home and away, G3 only if
// they split).
function addFinal(games, a, b, day, series, labelBase = 'Championship') {
  if (series !== 3) { games.push({ key: 'CH', code: 'Final', label: labelBase, day, order: 9, a, b, sec: 'F', col: 0 }); return ['CH']; }
  const d = DAYS.indexOf(day), d1 = DAYS[Math.max(0, d - 1)];
  games.push({ key: 'F1', code: 'Final 1', label: `${labelBase} (game 1)`, day: d1, order: 9, a, b, sec: 'F', col: 0 });
  games.push({ key: 'F2', code: 'Final 2', label: `${labelBase} (game 2)`, day, order: 8, a: { w: 'F1' }, b: { l: 'F1' }, flip: 'F1', sec: 'F', col: 1 });
  // Game 2 is the same two teams: slot a/b refer to F1's winner/loser.
  games.push({ key: 'F3', code: 'Final 3', label: `${labelBase} (game 3, if necessary)`, day, order: 9, a: { w: 'F2' }, b: { l: 'F2' }, cond: { split: ['F1', 'F2'] }, sec: 'F', col: 2 });
  return ['F1', 'F2', 'F3'];
}

// Single elimination. `entry[i]` is the round the (i+1)-th seed starts in
// (1 = first round; 2 = a bye; 3 = a double bye ...). With no entry, the
// field is padded to a power of two and the top seeds get the byes. Each
// round pairs the best remaining slot (by the best seed that can reach it)
// with the worst.
export function singleElimTemplate({ teams, entry = null, finalSeries = 1 }) {
  const N = teams;
  if (!entry) {
    const p = 2 ** Math.ceil(Math.log2(Math.max(2, N)));
    entry = Array.from({ length: N }, (_, i) => (i < p - N ? 2 : 1));
  }
  const rounds = [];
  let alive = [];
  for (let r = 1; r <= 12; r++) {
    alive = [...alive, ...entry.map((e, i) => (e === r ? { ref: { seed: i }, top: i } : null)).filter(Boolean)].sort((x, y) => x.top - y.top);
    const later = entry.some(e => e > r);
    if (alive.length === 1 && !later) break;
    if (alive.length < 2) { continue; }
    const carry = alive.length % 2 ? [alive.shift()] : [];
    const games = [];
    for (let i = 0; i < alive.length / 2; i++) games.push([alive[i], alive[alive.length - 1 - i]]);
    rounds.push(games);
    alive = [...carry, ...games.map((pair, i) => ({ ref: { w: `R${rounds.length}-${i + 1}` }, top: Math.min(pair[0].top, pair[1].top) }))];
  }
  const R = rounds.length;
  const names = ['Final', 'Semifinal', 'Quarterfinal'];
  const days = roundDays(finalSeries === 3 ? R + 1 : R);
  const games = [];
  let final = [];
  rounds.forEach((pairs, ri) => {
    const fromEnd = R - 1 - ri;
    pairs.forEach(([x, y], i) => {
      const key = `R${ri + 1}-${i + 1}`;
      if (fromEnd === 0) { final = addFinal(games, x.ref, y.ref, days[days.length - 1], finalSeries); return; }
      const name = names[fromEnd] || `Round ${ri + 1}`;
      games.push({ key, code: fromEnd <= 2 ? `${['F', 'SF', 'QF'][fromEnd]}${pairs.length > 1 ? i + 1 : ''}` : `R${ri + 1}-${i + 1}`, label: name, day: days[ri], order: i + 1, a: x.ref, b: y.ref, sec: 'W', col: ri });
    });
  });
  return { teams: N, pools: [], games, final };
}

// Double elimination (the field padded to a power of two with byes for the
// top seeds), an elimination bracket fed by the winners' bracket losers, and
// a championship between the two bracket winners, plus an "if necessary"
// game when the team from the elimination bracket wins it.
export function doubleElimTemplate({ teams, ifNecessary = true }) {
  const N = teams, p = 2 ** Math.ceil(Math.log2(Math.max(4, N))), k = Math.log2(p);
  const order = seedOrder(p);
  const games = [];
  const W = [];
  let refs = [];
  const slot = s => (s < N ? { seed: s } : { bye: true });
  for (let i = 0; i < order.length; i += 2) refs.push(slot(order[i]), slot(order[i + 1]));
  for (let r = 1; r <= k; r++) {
    W[r] = [];
    const next = [];
    for (let i = 0; i < refs.length; i += 2) {
      const key = `W${r}-${i / 2 + 1}`, last = r === k;
      games.push({ key, code: last ? 'W-Final' : `W${r}-${i / 2 + 1}`, label: last ? 'Winners final' : `Winners round ${r}`, a: refs[i], b: refs[i + 1], sec: 'W', col: r - 1 });
      W[r].push(key); next.push({ w: key });
    }
    refs = next;
  }
  let lr = 1, prev = [];
  const addL = (pairs, label) => {
    const keys = pairs.map(([a, b], i) => { const key = `L${lr}-${i + 1}`; games.push({ key, code: pairs.length > 1 ? key : `L${lr}`, label, a, b, sec: 'L', col: lr - 1 }); return key; });
    lr++; return keys;
  };
  prev = addL(Array.from({ length: W[1].length / 2 }, (_, i) => [{ l: W[1][2 * i] }, { l: W[1][2 * i + 1] }]), 'Elimination round 1');
  for (let j = 1; j <= k - 1; j++) {
    const drop = [...W[j + 1]].reverse(), last = j === k - 1;
    prev = addL(prev.map((key, i) => [{ w: key }, { l: drop[i] }]), last ? 'Elimination final' : `Elimination round ${lr}`);
    if (!last) prev = addL(Array.from({ length: prev.length / 2 }, (_, i) => [{ w: prev[2 * i] }, { w: prev[2 * i + 1] }]), `Elimination round ${lr}`);
  }
  games.push({ key: 'CH', code: 'Final', label: 'Championship', a: { w: W[k][0] }, b: { w: prev[0] }, sec: 'F', col: 0 });
  if (ifNecessary) games.push({ key: 'IF', code: 'If necessary', label: 'Championship (if necessary)', a: { w: 'CH' }, b: { l: 'CH' }, cond: { ifWins: 'CH', slot: 'b' }, flip: 'CH', sec: 'F', col: 1 });
  // Days: by depth, the championship on Sunday (the if-necessary game right after).
  const byKey = Object.fromEntries(games.map(g => [g.key, g]));
  const depth = g => g._d ??= 1 + Math.max(0, ...[g.a, g.b].map(r => (r && (r.w || r.l) && r.w !== 'CH' && r.l !== 'CH' ? depth(byKey[r.w || r.l]) : 0)));
  const max = Math.max(...games.filter(g => g.key !== 'IF').map(depth));
  const spread = Math.min(7, max) / max;
  for (const g of games) { const d = g.key === 'IF' ? max : depth(g); g.day = DAYS[Math.max(0, 6 - Math.round((max - d) * spread))]; g.order = g.key === 'IF' ? max + 1 : d; delete g._d; }
  return { teams: N, pools: [], games, final: ifNecessary ? ['CH', 'IF'] : ['CH'] };
}
// The standard bracket order of seeds (0-based) for a field of p.
function seedOrder(p) {
  let o = [0];
  while (o.length < p) { const n = o.length * 2; o = o.flatMap(s => [s, n - 1 - s]); }
  return o;
}

// Pool play: the teams dealt into pools like a snake (1, 2, 3, 4, then 8,
// 7, 6, 5 ...), a round robin in each pool, then the playoff:
//   'final'  the two pool winners (two pools), or the best two pool winners
//   'semis'  semifinals and a final: two pools send their top two (A1 v B2,
//            B1 v A2); four pools send their winners (A v D, B v C);
//            three pools send the winners and the best second-place team
// `poolDays` is how many days the pool games take.
export function poolPlayTemplate({ teams, pools = 2, advance = 'semis', poolDays = 2, finalSeries = 1 }) {
  const N = teams, P = Math.max(1, Math.min(pools, Math.floor(N / 2)));
  const letters = 'ABCDEFGH';
  const pl = Array.from({ length: P }, (_, i) => ({ key: letters[i], name: `Pool ${letters[i]}`, seeds: [] }));
  for (let s = 0; s < N; s++) { const row = Math.floor(s / P), i = s % P; pl[row % 2 ? P - 1 - i : i].seeds.push(s); }
  const playoffDays = advance === 'final' ? (finalSeries === 3 ? 2 : 1) : (finalSeries === 3 ? 3 : 2);
  const allDays = roundDays(poolDays + playoffDays);
  const games = [];
  for (const p of pl) {
    const rr = roundRobin(p.seeds);
    rr.forEach((round, ri) => {
      const day = allDays[Math.min(poolDays - 1, Math.floor(ri * poolDays / rr.length))];
      round.forEach(([x, y], gi) => games.push({ key: `${p.key}${ri + 1}-${gi + 1}`, code: `${p.key}${games.filter(g => g.pool === p.key).length + 1}`, label: `${p.name}`, day, order: ri * 10 + gi + 1, a: { seed: x }, b: { seed: y }, pool: p.key, sec: 'P', col: ri }));
    });
  }
  const playDays = allDays.slice(poolDays);
  let final = [];
  if (advance === 'final' || P === 1) {
    const [a, b] = P === 1 ? [{ pool: 'A', place: 1 }, { pool: 'A', place: 2 }] : P === 2 ? [{ pool: 'A', place: 1 }, { pool: 'B', place: 1 }] : [{ place: 1, rank: 1 }, { place: 1, rank: 2 }];
    final = addFinal(games, a, b, playDays[playDays.length - 1], finalSeries);
  } else {
    let semis;
    if (P === 2) semis = [[{ pool: 'A', place: 1 }, { pool: 'B', place: 2 }], [{ pool: 'B', place: 1 }, { pool: 'A', place: 2 }]];
    else if (P === 3) semis = [[{ place: 1, rank: 1 }, { place: 2, rank: 1 }], [{ place: 1, rank: 2 }, { place: 1, rank: 3 }]];
    else semis = [[{ pool: 'A', place: 1 }, { pool: 'D', place: 1 }], [{ pool: 'B', place: 1 }, { pool: 'C', place: 1 }]];
    semis.forEach(([a, b], i) => games.push({ key: `SF${i + 1}`, code: `SF${i + 1}`, label: 'Semifinal', day: playDays[0], order: i + 1, a, b, sec: 'W', col: 0 }));
    final = addFinal(games, { w: 'SF1' }, { w: 'SF2' }, playDays[playDays.length - 1], finalSeries);
  }
  return { teams: N, pools: pl, games, final };
}
// A round robin (circle method): rounds of pairs.
export function roundRobin(list) {
  const t = [...list];
  if (t.length % 2) t.push(null);
  const n = t.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const round = [];
    for (let i = 0; i < n / 2; i++) { const x = t[i], y = t[n - 1 - i]; if (x != null && y != null) round.push(r % 2 ? [y, x] : [x, y]); }
    rounds.push(round);
    t.splice(1, 0, t.pop());
  }
  return rounds;
}

// A bracket ready to save: id, name, version.
export function finish(br, name) {
  return { v: 1, id: br.id || newId(), name: name || br.name || 'New bracket', teams: br.teams, pools: br.pools || [], games: br.games, final: br.final, updated: new Date().toISOString() };
}
export const TEMPLATES = [
  ['single', 'Single elimination (byes for the top seeds)'],
  ['byes', 'Single elimination with your own byes (double, triple ...)'],
  ['double', 'Double elimination'],
  ['pool-final', 'Pool play to a final'],
  ['pool-semis', 'Pool play to semifinals and a final'],
  ['blank', 'Blank: build it game by game'],
];
export { pad };
