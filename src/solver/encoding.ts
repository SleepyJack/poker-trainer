import { Game } from "../core/game";
import { Tree } from "../core/tree";
import { reachProbabilities } from "../analysis/spot";
import { Strategy } from "./cfr";

/**
 * Compact storage for solved strategies, so they can ship with the site.
 *
 * - Each probability is an integer 0–1000 (steps of 0.1%). One byte per
 *   number (steps of 0.4%) was tried and visibly hurt accuracy: small
 *   bluffing frequencies matter.
 * - Rows for hands the acting player never reaches a node with are stored as
 *   "always the first action": their strategy can't affect anything.
 * - Plain integers rather than base64, because the site is served gzipped
 *   and repetitive number text compresses well.
 *
 * Rows are renormalized on decoding.
 */

const SCALE = 1000;
const UNREACHED = 1e-9;

export function encodeStrategy(game: Game, tree: Tree, strategy: Strategy): number[] {
  const out: number[] = [];
  for (const node of tree.decisionNodes) {
    const row = strategy[node.decisionIndex];
    const A = node.actions.length;
    const reach = reachProbabilities(game, node, strategy)[node.player];
    for (let h = 0; h < game.numHands; h++) {
      for (let a = 0; a < A; a++) {
        out.push(reach[h] < UNREACHED ? (a === 0 ? SCALE : 0) : Math.round(row[h * A + a] * SCALE));
      }
    }
  }
  return out;
}

export function decodeStrategy(encoded: ArrayLike<number>, tree: Tree, numHands: number): Strategy {
  let k = 0;
  const strategy = tree.decisionNodes.map((node) => {
    const A = node.actions.length;
    const row = new Float64Array(numHands * A);
    for (let h = 0; h < numHands; h++) {
      let sum = 0;
      for (let a = 0; a < A; a++) sum += row[h * A + a] = encoded[k++];
      for (let a = 0; a < A; a++) row[h * A + a] = sum > 0 ? row[h * A + a] / sum : 1 / A;
    }
    return row;
  });
  if (k !== encoded.length) throw new Error("Encoded strategy doesn't match the tree");
  return strategy;
}
