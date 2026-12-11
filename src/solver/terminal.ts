import { Game } from "../core/game";
import { TerminalNode } from "../core/tree";

/**
 * Counterfactual values at terminal nodes, for every hand of player `i` at
 * once, given the opponent's reach probabilities `reachOpp` (already zero for
 * hands that collide with the board, and already scaled by chance).
 *
 * v[h] = sum over opponent hands h' not sharing a card with h of
 *        reachOpp[h'] * payoff(h, h').
 *
 * In card-by-card games, card removal is handled by inclusion–exclusion over
 * per-card sums, which is exact for 1- and 2-card hands. In by-rank games it's
 * done by counting the copies of each rank left (see byRankValues).
 *
 * These run millions of times per solve, so they write into a caller-supplied
 * buffer and use flat arrays rather than allocating.
 */
export function terminalValues(
  game: Game,
  node: TerminalNode,
  i: 0 | 1,
  reachOpp: Float64Array,
  out: Float64Array = new Float64Array(game.numHands),
): Float64Array {
  const s = scratchFor(game);
  if (game.byRank) return byRankValues(game, s, node, i, reachOpp, out);
  return node.folder === null ? showdownValues(game, s, node, reachOpp, out) : foldValues(game, s, node, i, reachOpp, out);
}

/**
 * By-rank games have few hands, so a direct sum is fast. counts[h][o] is the
 * number of real opponent hands of o possible alongside one real hand of h
 * and the board; signed[h][o] is that times the showdown result (+1, 0, -1).
 */
interface RankMatrices {
  counts: Float64Array;
  signed: Float64Array;
}

function rankMatrices(game: Game, s: Scratch, board: readonly number[]): RankMatrices {
  const key = game.dealKey(board);
  let m = s.rankMatrices.get(key);
  if (!m) {
    const H = game.numHands;
    // Scores only exist once the board is complete (folds can come earlier).
    const complete = board.length === game.config.streets.reduce((n, st) => n + st.boardCards, 0);
    const scores = complete ? game.scoresOnBoard(board) : null;
    const counts = new Float64Array(H * H);
    const signed = new Float64Array(H * H);
    for (let h = 0; h < H; h++) {
      if (game.liveCount(h, board) === 0) continue;
      const dead = [...game.hands[h], ...board];
      for (let o = 0; o < H; o++) {
        const n = game.liveCount(o, dead);
        if (n === 0) continue;
        counts[h * H + o] = n;
        if (scores) signed[h * H + o] = n * Math.sign(scores[h] - scores[o]);
      }
    }
    m = { counts, signed };
    s.rankMatrices.set(key, m);
  }
  return m;
}

function byRankValues(game: Game, s: Scratch, node: TerminalNode, i: 0 | 1, reachOpp: Float64Array, out: Float64Array): Float64Array {
  const H = game.numHands;
  const showdown = node.folder === null;
  const { counts, signed } = rankMatrices(game, s, node.board);
  const matrix = showdown ? signed : counts;
  const payoff = showdown ? node.committed[0] : node.folder === i ? -node.committed[i] : node.committed[node.folder!];
  for (let h = 0; h < H; h++) {
    let sum = 0;
    const row = h * H;
    for (let o = 0; o < H; o++) sum += reachOpp[o] * matrix[row + o];
    out[h] = payoff * sum;
  }
  return out;
}

interface Scratch {
  cardSums: Float64Array;
  /** First and second card of each hand (second is -1 for 1-card hands). */
  card0: Int32Array;
  card1: Int32Array;
  orders: Map<string, ShowdownOrder>;
  nodeOrders: WeakMap<TerminalNode, ShowdownOrder>;
  rankMatrices: Map<string, RankMatrices>;
}

const scratchByGame = new WeakMap<Game, Scratch>();

function scratchFor(game: Game): Scratch {
  let s = scratchByGame.get(game);
  if (!s) {
    const H = game.numHands;
    s = {
      cardSums: new Float64Array(game.deckSize),
      card0: Int32Array.from(game.hands, (h) => h[0]),
      card1: Int32Array.from({ length: H }, (_, i) => (game.hands[i].length > 1 ? game.hands[i][1] : -1)),
      orders: new Map(),
      nodeOrders: new WeakMap(),
      rankMatrices: new Map(),
    };
    scratchByGame.set(game, s);
  }
  return s;
}

function foldValues(game: Game, s: Scratch, node: TerminalNode, i: 0 | 1, reachOpp: Float64Array, out: Float64Array): Float64Array {
  const H = game.numHands;
  const folder = node.folder!;
  const payoff = folder === i ? -node.committed[i] : node.committed[folder];
  const { cardSums, card0, card1 } = s;
  cardSums.fill(0);
  let total = 0;
  for (let h = 0; h < H; h++) {
    const r = reachOpp[h];
    if (r === 0) continue;
    total += r;
    cardSums[card0[h]] += r;
    if (card1[h] >= 0) cardSums[card1[h]] += r;
  }
  for (let h = 0; h < H; h++) {
    let compatible = total - cardSums[card0[h]];
    // A 2-card hand identical to h was subtracted twice.
    if (card1[h] >= 0) compatible += reachOpp[h] - cardSums[card1[h]];
    out[h] = payoff * compatible;
  }
  return out;
}

interface ShowdownOrder {
  /** Hands that don't touch the board, sorted by score ascending. */
  order: Int32Array;
  /** Start index in `order` of each group of equal scores, plus a final sentinel. */
  groupStarts: Int32Array;
}

function showdownOrder(game: Game, s: Scratch, node: TerminalNode): ShowdownOrder {
  let result = s.nodeOrders.get(node);
  if (result) return result;
  const key = [...node.board].sort((a, b) => a - b).join(",");
  result = s.orders.get(key);
  if (!result) {
    const scores = game.scoresOnBoard(node.board);
    const hands: number[] = [];
    for (let h = 0; h < game.numHands; h++) if (!Number.isNaN(scores[h])) hands.push(h);
    hands.sort((a, b) => scores[a] - scores[b]);
    const starts: number[] = [];
    hands.forEach((h, idx) => {
      if (idx === 0 || scores[h] !== scores[hands[idx - 1]]) starts.push(idx);
    });
    starts.push(hands.length);
    result = { order: Int32Array.from(hands), groupStarts: Int32Array.from(starts) };
    s.orders.set(key, result);
  }
  s.nodeOrders.set(node, result);
  return result;
}

function showdownValues(game: Game, s: Scratch, node: TerminalNode, reachOpp: Float64Array, out: Float64Array): Float64Array {
  const stake = node.committed[0]; // equal for both players at showdown
  const { order, groupStarts } = showdownOrder(game, s, node);
  const { cardSums, card0, card1 } = s;
  const groups = groupStarts.length - 1;
  out.fill(0);

  // Pass 1, weakest to strongest: add the reach of every weaker compatible hand.
  let below = 0;
  cardSums.fill(0);
  for (let g = 0; g < groups; g++) {
    const start = groupStarts[g];
    const end = groupStarts[g + 1];
    for (let k = start; k < end; k++) {
      const h = order[k];
      out[h] = below - cardSums[card0[h]] - (card1[h] >= 0 ? cardSums[card1[h]] : 0);
    }
    for (let k = start; k < end; k++) {
      const h = order[k];
      const r = reachOpp[h];
      below += r;
      cardSums[card0[h]] += r;
      if (card1[h] >= 0) cardSums[card1[h]] += r;
    }
  }
  // Pass 2, strongest to weakest: subtract the reach of every stronger compatible hand.
  let above = 0;
  cardSums.fill(0);
  for (let g = groups - 1; g >= 0; g--) {
    const start = groupStarts[g];
    const end = groupStarts[g + 1];
    for (let k = start; k < end; k++) {
      const h = order[k];
      const l = above - cardSums[card0[h]] - (card1[h] >= 0 ? cardSums[card1[h]] : 0);
      out[h] = (out[h] - l) * stake;
    }
    for (let k = start; k < end; k++) {
      const h = order[k];
      const r = reachOpp[h];
      above += r;
      cardSums[card0[h]] += r;
      if (card1[h] >= 0) cardSums[card1[h]] += r;
    }
  }
  return out;
}

/** Straightforward O(H²) version, used to test the fast one. Works for card-by-card and by-rank games. */
export function terminalValuesBruteForce(game: Game, node: TerminalNode, i: 0 | 1, reachOpp: Float64Array): Float64Array {
  const v = new Float64Array(game.numHands);
  const scores = node.folder === null ? game.scoresOnBoard(node.board) : null;
  for (let h = 0; h < game.numHands; h++) {
    if (game.liveCount(h, node.board) === 0) continue;
    const dead = [...game.hands[h], ...node.board];
    let sum = 0;
    for (let o = 0; o < game.numHands; o++) {
      const n = reachOpp[o] === 0 ? 0 : game.liveCount(o, dead);
      if (n === 0) continue;
      let payoff: number;
      if (node.folder !== null) {
        payoff = node.folder === i ? -node.committed[i] : node.committed[node.folder];
      } else {
        const d = scores![h] - scores![o];
        payoff = d > 0 ? node.committed[0] : d < 0 ? -node.committed[0] : 0;
      }
      sum += reachOpp[o] * n * payoff;
    }
    v[h] = sum;
  }
  return v;
}
