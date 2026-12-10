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
 * Card removal is handled by inclusion–exclusion over per-card sums, which is
 * exact for 1- and 2-card hands.
 */
export function terminalValues(game: Game, node: TerminalNode, i: 0 | 1, reachOpp: Float64Array): Float64Array {
  return node.folder === null
    ? showdownValues(game, node, reachOpp)
    : foldValues(game, node, i, reachOpp);
}

function perCardSums(game: Game, reach: Float64Array): Float64Array {
  const sums = new Float64Array(game.deckSize);
  for (let h = 0; h < game.numHands; h++) {
    const r = reach[h];
    if (r !== 0) for (const c of game.hands[h]) sums[c] += r;
  }
  return sums;
}

function foldValues(game: Game, node: TerminalNode, i: 0 | 1, reachOpp: Float64Array): Float64Array {
  const folder = node.folder!;
  const payoff = folder === i ? -node.committed[i] : node.committed[folder];
  let total = 0;
  for (let h = 0; h < game.numHands; h++) total += reachOpp[h];
  const cardSums = perCardSums(game, reachOpp);
  const twoCards = game.config.holeCards === 2;
  const v = new Float64Array(game.numHands);
  for (let h = 0; h < game.numHands; h++) {
    let compatible = total;
    for (const c of game.hands[h]) compatible -= cardSums[c];
    // A 2-card hand identical to h was subtracted twice above.
    if (twoCards) compatible += reachOpp[h];
    v[h] = payoff * compatible;
  }
  return v;
}

interface ShowdownOrder {
  /** Hands that don't touch the board, sorted by score ascending. */
  order: Int32Array;
  /** Start index in `order` of each group of equal scores, plus a final sentinel. */
  groupStarts: Int32Array;
}

const orderCache = new WeakMap<Game, Map<string, ShowdownOrder>>();

function showdownOrder(game: Game, board: readonly number[]): ShowdownOrder {
  let cache = orderCache.get(game);
  if (!cache) orderCache.set(game, (cache = new Map()));
  const key = [...board].sort((a, b) => a - b).join(",");
  let result = cache.get(key);
  if (!result) {
    const scores = game.scoresOnBoard(board);
    const hands: number[] = [];
    for (let h = 0; h < game.numHands; h++) if (!Number.isNaN(scores[h])) hands.push(h);
    hands.sort((a, b) => scores[a] - scores[b]);
    const starts: number[] = [];
    hands.forEach((h, idx) => {
      if (idx === 0 || scores[h] !== scores[hands[idx - 1]]) starts.push(idx);
    });
    starts.push(hands.length);
    result = { order: Int32Array.from(hands), groupStarts: Int32Array.from(starts) };
    cache.set(key, result);
  }
  return result;
}

function showdownValues(game: Game, node: TerminalNode, reachOpp: Float64Array): Float64Array {
  const stake = node.committed[0]; // equal for both players at showdown
  const { order, groupStarts } = showdownOrder(game, node.board);
  const v = new Float64Array(game.numHands);
  const cardSums = new Float64Array(game.deckSize);
  const groups = groupStarts.length - 1;

  // Pass 1, weakest to strongest: add the reach of every weaker compatible hand.
  let below = 0;
  cardSums.fill(0);
  for (let g = 0; g < groups; g++) {
    for (let k = groupStarts[g]; k < groupStarts[g + 1]; k++) {
      const h = order[k];
      let w = below;
      for (const c of game.hands[h]) w -= cardSums[c];
      v[h] = w;
    }
    for (let k = groupStarts[g]; k < groupStarts[g + 1]; k++) {
      const h = order[k];
      below += reachOpp[h];
      for (const c of game.hands[h]) cardSums[c] += reachOpp[h];
    }
  }
  // Pass 2, strongest to weakest: subtract the reach of every stronger compatible hand.
  let above = 0;
  cardSums.fill(0);
  for (let g = groups - 1; g >= 0; g--) {
    for (let k = groupStarts[g]; k < groupStarts[g + 1]; k++) {
      const h = order[k];
      let l = above;
      for (const c of game.hands[h]) l -= cardSums[c];
      v[h] = (v[h] - l) * stake;
    }
    for (let k = groupStarts[g]; k < groupStarts[g + 1]; k++) {
      const h = order[k];
      above += reachOpp[h];
      for (const c of game.hands[h]) cardSums[c] += reachOpp[h];
    }
  }
  return v;
}

/** Straightforward O(H²) version, used to test the fast one. */
export function terminalValuesBruteForce(game: Game, node: TerminalNode, i: 0 | 1, reachOpp: Float64Array): Float64Array {
  const v = new Float64Array(game.numHands);
  const scores = node.folder === null ? game.scoresOnBoard(node.board) : null;
  for (let h = 0; h < game.numHands; h++) {
    if (game.handTouchesCards(h, node.board)) continue;
    let sum = 0;
    for (let o = 0; o < game.numHands; o++) {
      if (reachOpp[o] === 0 || game.handsOverlap(h, o)) continue;
      let payoff: number;
      if (node.folder !== null) {
        payoff = node.folder === i ? -node.committed[i] : node.committed[node.folder];
      } else {
        const d = scores![h] - scores![o];
        payoff = d > 0 ? node.committed[0] : d < 0 ? -node.committed[0] : 0;
      }
      sum += reachOpp[o] * payoff;
    }
    v[h] = sum;
  }
  return v;
}
