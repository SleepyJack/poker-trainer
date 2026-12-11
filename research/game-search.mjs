// Search simplified poker games for hold'em-likeness and simplicity.
// Usage: node research/game-search.mjs [quick]   (quick: smaller samples, about 2 minutes; full: about 7)
// Writes research/results.json and prints the Pareto front and the closest games.
import { writeFileSync } from "node:fs";

const QUICK = process.argv.includes("quick");
const HOLDEM_ORDER = ["high", "pair", "twopair", "trips", "straight", "flush", "fullhouse", "quads", "sflush"];

function makeRng(seed) { let s = seed | 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function choose(n, k) { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return Math.round(r); }
function forEachCombo(n, k, fn) { const c = Array.from({ length: k }, (_, i) => i); if (k > n) return; for (;;) { fn(c); let i = k - 1; while (i >= 0 && c[i] === n - k + i) i--; if (i < 0) return; c[i]++; for (let j = i + 1; j < k; j++) c[j] = c[j - 1] + 1; } }
function spearman(xs, ys) {
  const rk = (v) => { const idx = v.map((_, i) => i).sort((a, b) => v[a] - v[b]); const r = new Array(v.length); let i = 0; while (i < idx.length) { let j = i; while (j + 1 < idx.length && v[idx[j + 1]] === v[idx[i]]) j++; for (let k = i; k <= j; k++) r[idx[k]] = (i + j) / 2; i = j + 1; } return r; };
  const a = rk(xs), b = rk(ys), n = a.length, ma = a.reduce((x, y) => x + y) / n, mb = b.reduce((x, y) => x + y) / n;
  let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

// ---------------- generic small game ----------------
// Hand = all hole cards + whole board (at most 5 cards), categories as in the trainer.
function smallGame(cfg) {
  const { ranks, suits, hole, board, straights, flushes, order } = cfg;
  const N = ranks * suits, k = hole + board;
  const rank = (c) => Math.floor(c / suits), suit = (c) => c % suits;
  function cat(cards) {
    const cnt = new Array(ranks).fill(0); for (const c of cards) cnt[rank(c)]++;
    const groups = []; for (let r = ranks - 1; r >= 0; r--) if (cnt[r]) groups.push([r, cnt[r]]);
    groups.sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const n = cards.length, top = groups[0][1];
    let str = straights && n >= 2 && groups.length === n && groups[0][0] - groups[n - 1][0] === n - 1;
    if (straights && !str && ranks === 13 && n >= 2 && groups.length === n && groups[0][0] === 12) { // wheel: A plays low
      const lows = groups.slice(1).map((g) => g[0]); str = lows[0] === n - 2 && lows[lows.length - 1] === 0;
    }
    const fl = flushes && suits > 1 && n >= 2 && cards.every((c) => suit(c) === suit(cards[0]));
    let id;
    if (str && fl) id = "sflush"; else if (top === 4) id = "quads"; else if (top === 3 && groups.length === 2 && n === 5) id = "fullhouse";
    else if (fl) id = "flush"; else if (str) id = "straight"; else if (top === 3) id = "trips";
    else if (top === 2 && groups[1] && groups[1][1] === 2) id = "twopair"; else if (top === 2) id = "pair"; else id = "high";
    return { id, groups };
  }
  // category counts over all k-card hands -> ranking
  const counts = new Map();
  const tmp = new Array(k);
  forEachCombo(N, k, (c) => { for (let i = 0; i < k; i++) tmp[i] = c[i]; const id = cat(tmp).id; counts.set(id, (counts.get(id) ?? 0) + 1); });
  const ids = [...counts.keys()];
  const rarity = ids.slice().sort((a, b) => (a === "high" ? -1 : b === "high" ? 1 : counts.get(b) - counts.get(a) || HOLDEM_ORDER.indexOf(a) - HOLDEM_ORDER.indexOf(b)));
  const standard = ids.slice().sort((a, b) => HOLDEM_ORDER.indexOf(a) - HOLDEM_ORDER.indexOf(b));
  const naturalMatches = rarity.join() === standard.join();
  const used = order === "rarity" ? rarity : standard;
  const strength = new Map(used.map((id, i) => [id, i]));
  const memo = new Map();
  function score(cards) { // cards: array, any order
    const s = cards.slice().sort((a, b) => a - b); let key = 0; for (const c of s) key = key * 64 + c;
    let v = memo.get(key); if (v !== undefined) return v;
    const { id, groups } = cat(s); let x = strength.get(id); for (const [r] of groups) x = x * 16 + r; for (let i = groups.length; i < 5; i++) x *= 16;
    v = { x, id }; memo.set(key, v); return v;
  }
  return { cfg, N, k, rank, suit, score, order: used, naturalMatches, rarity, numCategories: ids.length, deal: dealer(N), hole, board };
}

function dealer(N) {
  return (rng, excl, n) => { const out = []; while (out.length < n) { const c = Math.floor(rng() * N); if (!excl.includes(c) && !out.includes(c)) out.push(c); } return out; };
}

// ---------------- hold'em reference (best 5 of 7) ----------------
function holdemGame() {
  const rank = (c) => c >> 2, suit = (c) => c & 3;
  const straightTop = (mask) => { for (let r = 12; r >= 3; r--) { let ok = true; for (let k = 0; k < 5; k++) { const rr = r - k < 0 ? 12 : r - k; if (!((mask >> rr) & 1)) { ok = false; break; } } if (ok) return r; } return -1; };
  function score(cards) {
    const rc = new Array(13).fill(0), sc = [0, 0, 0, 0]; for (const c of cards) { rc[rank(c)]++; sc[suit(c)]++; }
    const enc = (cat, ks) => { let x = cat; for (let i = 0; i < 5; i++) x = x * 16 + (ks[i] ?? 0); return { x, id: HOLDEM_ORDER[cat] }; };
    const fs = sc.findIndex((x) => x >= 5);
    if (fs >= 0) { let m = 0; for (const c of cards) if (suit(c) === fs) m |= 1 << rank(c); const st = straightTop(m); if (st >= 0) return enc(8, [st]); }
    const groups = []; for (let r = 12; r >= 0; r--) if (rc[r]) groups.push([rc[r], r]); groups.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const singles = groups.filter((g) => g[0] === 1).map((g) => g[1]);
    if (groups[0][0] === 4) return enc(7, [groups[0][1], Math.max(...groups.slice(1).map((g) => g[1]))]);
    if (groups[0][0] === 3 && groups[1] && groups[1][0] >= 2) return enc(6, [groups[0][1], groups[1][1]]);
    if (fs >= 0) return enc(5, cards.filter((c) => suit(c) === fs).map(rank).sort((a, b) => b - a).slice(0, 5));
    let m = 0; for (let r = 0; r < 13; r++) if (rc[r]) m |= 1 << r; const st = straightTop(m); if (st >= 0) return enc(4, [st]);
    if (groups[0][0] === 3) return enc(3, [groups[0][1], ...singles.slice(0, 2)]);
    if (groups[0][0] === 2 && groups[1][0] === 2) return enc(2, [groups[0][1], groups[1][1], Math.max(...groups.slice(2).map((g) => g[1]))]);
    if (groups[0][0] === 2) return enc(1, [groups[0][1], ...singles.slice(0, 3)]);
    return enc(0, singles.slice(0, 5));
  }
  return { cfg: { name: "Texas hold'em", ranks: 13, suits: 4, hole: 2, board: 5 }, N: 52, rank, suit, score, order: HOLDEM_ORDER, naturalMatches: true, numCategories: 9, deal: dealer(52), hole: 2, board: 5 };
}

// ---------------- metrics ----------------
function measure(g, seed = 1) {
  const rng = makeRng(seed), { hole, board, N } = g;
  const S = QUICK ? 0.4 : 1;
  const res = (h, o, b) => { const A = g.score([...h, ...b]), B = g.score([...o, ...b]); return [A.x > B.x ? 1 : A.x < B.x ? 0 : 0.5, A.id, B.id, A.x >= B.x ? A.id : B.id]; };

  // 1) equity vs a random hand, per starting hand
  const starts = []; if (hole === 1) for (let c = 0; c < N; c++) starts.push([c]); else forEachCombo(N, 2, (c) => starts.push([c[1], c[0]]));
  const sample = starts.length > 400 ? Array.from({ length: 400 }, () => starts[Math.floor(rng() * starts.length)]) : starts;
  const eqs = [], tops = [], isPair = [], isSuited = [];
  const per = hole === 1 && board <= 2 ? 0 : Math.round(4000 * S);
  for (const h of sample) {
    let w = 0, n = 0;
    if (per === 0) { for (let o = 0; o < N; o++) { if (o === h[0]) continue; forEachCombo(N, board, (bc) => { if (bc.includes(h[0]) || bc.includes(o)) return; w += res(h, [o], bc.slice())[0]; n++; }); } }
    else for (let i = 0; i < per; i++) { const o = g.deal(rng, h, hole); const b = g.deal(rng, [...h, ...o], board); w += res(h, o, b)[0]; n++; }
    eqs.push(w / n); tops.push(Math.max(...h.map(g.rank)));
    if (hole === 2) { isPair.push(g.rank(h[0]) === g.rank(h[1])); isSuited.push(g.suit(h[0]) === g.suit(h[1])); }
  }
  const mean = eqs.reduce((a, b) => a + b) / eqs.length, sd = Math.sqrt(eqs.reduce((a, x) => a + (x - mean) ** 2, 0) / eqs.length);
  const avg = (f) => { const v = eqs.filter((_, i) => f(i)); return v.length ? v.reduce((a, b) => a + b) / v.length : NaN; };
  const pairPremium = hole === 2 ? avg((i) => isPair[i]) - avg((i) => !isPair[i]) : NaN;
  const suitedBonus = hole === 2 ? avg((i) => isSuited[i]) - avg((i) => !isSuited[i] && !isPair[i]) : NaN;

  // 2) random matchups: favourite's equity, showdown make-up
  const M = Math.round(2500 * S), B = 200; const fav = []; let same = 0, bothHigh = 0, tot = 0; const win = new Map();
  for (let m = 0; m < M; m++) {
    const h = g.deal(rng, [], hole), o = g.deal(rng, h, hole); let w = 0;
    for (let i = 0; i < B; i++) { const b = g.deal(rng, [...h, ...o], board); const [r, a, bb, wc] = res(h, o, b); w += r; tot++; if (a === bb) same++; if (a === "high" && bb === "high") bothHigh++; win.set(wc, (win.get(wc) ?? 0) + 1); }
    fav.push(Math.max(w / B, 1 - w / B));
  }
  // 3) with one board card to come: the trailing hand's equity (draws)
  const T = Math.round(2500 * S); let trail = 0;
  for (let t = 0; t < T; t++) {
    const h = g.deal(rng, [], hole), o = g.deal(rng, h, hole), b = g.deal(rng, [...h, ...o], board - 1); const used = [...h, ...o, ...b]; let w = 0, n = 0;
    for (let c = 0; c < N; c++) if (!used.includes(c)) { w += res(h, o, [...b, c])[0]; n++; }
    trail += Math.min(w / n, 1 - w / n);
  }
  const winShare = {}; for (const [kk, v] of win) winShare[kk] = v / tot;
  return {
    sd, best: Math.max(...eqs), worst: Math.min(...eqs), rankCorr: spearman(tops, eqs), favMean: fav.reduce((a, b) => a + b) / fav.length,
    fav80: fav.filter((x) => x >= 0.8).length / fav.length, sameCat: same / tot, bothHigh: bothHigh / tot, lastCardTrail: trail / T, winShare, pairPremium, suitedBonus,
  };
}

// distance from hold'em: each metric scaled by how big a difference "feels" significant
const SCALES = { sd: 0.03, favMean: 0.03, fav80: 0.05, sameCat: 0.08, bothHigh: 0.05, rankCorr: 0.15, lastCardTrail: 0.05, winTV: 0.15 };
function distance(m, ref) {
  const tv = 0.5 * [...new Set([...Object.keys(m.winShare), ...Object.keys(ref.winShare)])].reduce((a, kk) => a + Math.abs((m.winShare[kk] ?? 0) - (ref.winShare[kk] ?? 0)), 0);
  const parts = { winTV: tv / SCALES.winTV };
  for (const kk of ["sd", "favMean", "fav80", "sameCat", "bothHigh", "rankCorr", "lastCardTrail"]) parts[kk] = (m[kk] - ref[kk]) / SCALES[kk];
  const d = Math.sqrt(Object.values(parts).reduce((a, x) => a + x * x, 0) / Object.keys(parts).length);
  return { d, parts, tv };
}

// simplicity: things a learner has to take in, plus anything that differs from hold'em
function simplicity(c, g) {
  let s = 0; const notes = [];
  s += c.ranks * c.suits / 10;                         // cards to know (Broadway = 2)
  s += (c.hole - 1) * 1.5;                             // two hole cards: more combinations to read
  s += (c.board - 1) * 1.0;                            // each extra board card (and street)
  s += Math.max(0, g.numCategories - 3) * 0.3;          // hand categories to learn
  if (!c.straights) { s += 0.5; notes.push("no straights"); }
  if (!c.flushes) { s += 0.5; notes.push("no flushes"); }
  if (c.suits !== 4) { s += 0.5; notes.push(`${c.suits} suits`); }
  if (c.order === "rarity" && !g.naturalMatches) { s += 1.5; notes.push("odd hand order"); }
  if (c.order === "holdem" && !g.naturalMatches) notes.push("hold'em order (not by rarity)");
  return { s, notes };
}

// rough solve cost relative to Broadway (20 hands x 20 boards ~ 40 s, 460 KB), board dealt on one street
function cost(c) {
  const N = c.ranks * c.suits, H = choose(N, c.hole), boards = choose(N, c.board);
  return (H * boards) / (20 * 20);
}

const RANK_NAMES = "23456789TJQKA";
const label = (c) => `${RANK_NAMES[13 - c.ranks]}-A x${c.suits}, ${c.hole} hole, ${c.board} board${!c.straights && !c.flushes ? ", pairs only" : !c.straights ? ", no straights" : !c.flushes ? ", no flushes" : ""}${c.order === "holdem" ? ", hold'em order" : ""}`;

const cands = [];
for (const ranks of [5, 6, 7, 8, 9, 13]) for (const suits of [2, 3, 4]) for (const hole of [1, 2]) for (const board of [1, 2, 3]) {
  const N = ranks * suits; if (hole + board > 5 || 2 * hole + board > N - 2) continue;
  for (const [straights, flushes] of [[true, true], [false, true], [true, false], [false, false]]) for (const order of ["rarity", "holdem"]) cands.push({ ranks, suits, hole, board, straights, flushes, order });
}

const t0 = Date.now();
const ref = measure(holdemGame(), 7);
console.error(`hold'em reference done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
const rows = [];
for (const c of cands) {
  if (cost(c) > 2000) continue; // far beyond anything we could ship
  const g = smallGame(c);
  if (c.order === "holdem" && g.naturalMatches) continue; // identical to the rarity version
  const m = measure(g, 3);
  const { d, parts } = distance(m, ref); const simp = simplicity(c, g);
  rows.push({ name: label(c), c, order: g.order.join("<"), natural: g.naturalMatches, m, d, parts, simp: simp.s, notes: simp.notes, cost: cost(c) });
}
console.error(`${rows.length} games measured in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify({ ref, rows }, null, 1));

// Pareto front: no other game is both simpler and closer
const front = rows.filter((r) => !rows.some((o) => o !== r && o.simp <= r.simp && o.d <= r.d && (o.simp < r.simp || o.d < r.d)));
const p = (x) => (100 * x).toFixed(0);
const show = (r) => `${r.d.toFixed(2).padStart(5)} | ${r.simp.toFixed(1).padStart(4)} | ${r.cost < 1 ? r.cost.toFixed(1) : r.cost.toFixed(0)}x | ${r.name} | ${r.order} | sd ${p(r.m.sd)} fav ${p(r.m.favMean)} fav80 ${p(r.m.fav80)} same ${p(r.m.sameCat)} high ${p(r.m.bothHigh)} corr ${r.m.rankCorr.toFixed(2)} trail ${p(r.m.lastCardTrail)} | ${Object.entries(r.m.winShare).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([kk, v]) => kk + " " + p(v)).join(", ")}${r.notes.length ? " | " + r.notes.join(", ") : ""}`;
console.log(`REFERENCE hold'em: sd ${p(ref.sd)} fav ${p(ref.favMean)} fav80 ${p(ref.fav80)} same ${p(ref.sameCat)} high ${p(ref.bothHigh)} corr ${ref.rankCorr.toFixed(2)} trail ${p(ref.lastCardTrail)} pairPrem ${p(ref.pairPremium)} suited ${p(ref.suitedBonus)} | ${Object.entries(ref.winShare).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([kk, v]) => kk + " " + p(v)).join(", ")}`);
console.log("\nPARETO FRONT (distance | simplicity | solve cost vs Broadway | game ...)");
front.sort((a, b) => a.simp - b.simp).forEach((r) => console.log(show(r)));
console.log("\nCLOSEST 25");
rows.slice().sort((a, b) => a.d - b.d).slice(0, 25).forEach((r) => console.log(show(r)));
