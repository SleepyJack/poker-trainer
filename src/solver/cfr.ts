import { Game } from "../core/game";
import { buildTree, DecisionNode, GameNode, Tree } from "../core/tree";
import { terminalValues } from "./terminal";

/**
 * CFR+ over the public tree, with every private hand handled at once as a
 * vector ("vectorized" CFR). An information set is (public decision node,
 * acting player's hand), so the strategy at a node is a hands × actions table.
 *
 * Values are counterfactual: v[h] for player i is the sum over opponent hands
 * and chance outcomes of (opponent reach × chance probability × payoff). Divide
 * by Game.opponentHandsPerHand to get chips per hand.
 */

/** Per decision node: row-major hands × actions probabilities. */
export type Strategy = Float64Array[];

export interface SolveStats {
  iterations: number;
  /** Expected chips per hand for player 0 when both play the average strategy. */
  gameValue: number;
  /** Average gain of a best response against each player, in chips per hand. */
  exploitability: number;
}

export class CfrSolver {
  readonly game: Game;
  readonly tree: Tree;
  iterations = 0;
  private readonly regrets: Float64Array[];
  private readonly strategySums: Float64Array[];

  constructor(game: Game, tree?: Tree) {
    this.game = game;
    this.tree = tree ?? buildTree(game);
    const H = game.numHands;
    this.regrets = this.tree.decisionNodes.map((n) => new Float64Array(H * n.actions.length));
    this.strategySums = this.tree.decisionNodes.map((n) => new Float64Array(H * n.actions.length));
  }

  run(iterations: number): void {
    const ones = new Float64Array(this.game.numHands).fill(1);
    for (let t = 0; t < iterations; t++) {
      this.iterations++;
      for (const player of [0, 1] as const) this.cfr(this.tree.root, player, ones, ones);
    }
  }

  averageStrategy(): Strategy {
    return this.tree.decisionNodes.map((node, idx) => normalizeRows(this.strategySums[idx], node.actions.length));
  }

  stats(strategy = this.averageStrategy()): SolveStats {
    return { iterations: this.iterations, ...evaluateStrategy(this.game, this.tree, strategy) };
  }

  private currentStrategy(node: DecisionNode): Float64Array {
    return normalizeRows(this.regrets[node.decisionIndex], node.actions.length);
  }

  private cfr(node: GameNode, i: 0 | 1, reachI: Float64Array, reachO: Float64Array): Float64Array {
    const H = this.game.numHands;
    if (node.kind === "terminal") return terminalValues(this.game, node, i, reachO);

    if (node.kind === "chance") {
      const v = new Float64Array(H);
      node.children.forEach((child, k) => {
        const mask = node.masks[k];
        const ri = mulVec(reachI, mask);
        const ro = mulVec(reachO, mask, node.probability);
        const cv = this.cfr(child, i, ri, ro);
        for (let h = 0; h < H; h++) v[h] += mask[h] * cv[h];
      });
      return v;
    }

    const A = node.actions.length;
    const sigma = this.currentStrategy(node);
    const v = new Float64Array(H);

    if (node.player !== i) {
      node.children.forEach((child, a) => {
        const ro = new Float64Array(H);
        for (let h = 0; h < H; h++) ro[h] = reachO[h] * sigma[h * A + a];
        const cv = this.cfr(child, i, reachI, ro);
        for (let h = 0; h < H; h++) v[h] += cv[h];
      });
      return v;
    }

    const actionValues: Float64Array[] = node.children.map((child, a) => {
      const ri = new Float64Array(H);
      for (let h = 0; h < H; h++) ri[h] = reachI[h] * sigma[h * A + a];
      return this.cfr(child, i, ri, reachO);
    });
    for (let h = 0; h < H; h++) {
      for (let a = 0; a < A; a++) v[h] += sigma[h * A + a] * actionValues[a][h];
    }
    const regrets = this.regrets[node.decisionIndex];
    const sums = this.strategySums[node.decisionIndex];
    const weight = this.iterations; // linear averaging, as in CFR+
    for (let h = 0; h < H; h++) {
      for (let a = 0; a < A; a++) {
        const idx = h * A + a;
        regrets[idx] = Math.max(0, regrets[idx] + actionValues[a][h] - v[h]);
        sums[idx] += weight * reachI[h] * sigma[idx];
      }
    }
    return v;
  }
}

/** Normalizes each hand's row; rows with no positive mass become uniform. */
export function normalizeRows(values: Float64Array, A: number): Float64Array {
  const out = new Float64Array(values.length);
  for (let start = 0; start < values.length; start += A) {
    let total = 0;
    for (let a = 0; a < A; a++) total += Math.max(0, values[start + a]);
    for (let a = 0; a < A; a++) out[start + a] = total > 0 ? Math.max(0, values[start + a]) / total : 1 / A;
  }
  return out;
}

function mulVec(x: Float64Array, mask: Float64Array, scale = 1): Float64Array {
  const out = new Float64Array(x.length);
  for (let h = 0; h < x.length; h++) out[h] = x[h] * mask[h] * scale;
  return out;
}

/**
 * Counterfactual values for player i at `node`, with both players following
 * `strategy` below it, or with player i best-responding if `bestResponse`.
 */
export function nodeValues(
  game: Game,
  node: GameNode,
  i: 0 | 1,
  reachO: Float64Array,
  strategy: Strategy,
  bestResponse = false,
): Float64Array {
  const H = game.numHands;
  if (node.kind === "terminal") return terminalValues(game, node, i, reachO);
  const v = new Float64Array(H);
  if (node.kind === "chance") {
    node.children.forEach((child, k) => {
      const mask = node.masks[k];
      const cv = nodeValues(game, child, i, mulVec(reachO, mask, node.probability), strategy, bestResponse);
      for (let h = 0; h < H; h++) v[h] += mask[h] * cv[h];
    });
    return v;
  }
  const A = node.actions.length;
  const sigma = strategy[node.decisionIndex];
  if (node.player !== i) {
    node.children.forEach((child, a) => {
      const ro = new Float64Array(H);
      for (let h = 0; h < H; h++) ro[h] = reachO[h] * sigma[h * A + a];
      const cv = nodeValues(game, child, i, ro, strategy, bestResponse);
      for (let h = 0; h < H; h++) v[h] += cv[h];
    });
    return v;
  }
  const actionValues = node.children.map((child) => nodeValues(game, child, i, reachO, strategy, bestResponse));
  for (let h = 0; h < H; h++) {
    if (bestResponse) {
      let best = -Infinity;
      for (let a = 0; a < A; a++) best = Math.max(best, actionValues[a][h]);
      v[h] = best;
    } else {
      for (let a = 0; a < A; a++) v[h] += sigma[h * A + a] * actionValues[a][h];
    }
  }
  return v;
}

export function evaluateStrategy(game: Game, tree: Tree, strategy: Strategy): { gameValue: number; exploitability: number } {
  const ones = new Float64Array(game.numHands).fill(1);
  const norm = game.numHands * game.opponentHandsPerHand;
  const sum = (v: Float64Array) => v.reduce((s, x) => s + x, 0) / norm;
  const gameValue = sum(nodeValues(game, tree.root, 0, ones, strategy));
  const br0 = sum(nodeValues(game, tree.root, 0, ones, strategy, true));
  const br1 = sum(nodeValues(game, tree.root, 1, ones, strategy, true));
  return { gameValue, exploitability: (br0 + br1) / 2 };
}

export interface SolveOptions {
  /** Stop once exploitability (chips per hand) falls below this. */
  targetExploitability?: number;
  maxIterations?: number;
  /** Iterations between exploitability checks. */
  checkEvery?: number;
  onProgress?: (stats: SolveStats) => void;
}

export function solve(game: Game, options: SolveOptions = {}): { solver: CfrSolver; strategy: Strategy; stats: SolveStats } {
  const target = options.targetExploitability ?? 0.0003 * game.config.ante;
  const maxIterations = options.maxIterations ?? 5000;
  const checkEvery = options.checkEvery ?? 100;
  const solver = new CfrSolver(game);
  let strategy = solver.averageStrategy();
  let stats = solver.stats(strategy);
  while (solver.iterations < maxIterations) {
    solver.run(Math.min(checkEvery, maxIterations - solver.iterations));
    strategy = solver.averageStrategy();
    stats = solver.stats(strategy);
    options.onProgress?.(stats);
    if (stats.exploitability <= target) break;
  }
  return { solver, strategy, stats };
}
