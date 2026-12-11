import { Game } from "../core/game";
import { buildTree, DecisionNode, GameNode, Tree } from "../core/tree";
import { terminalValues } from "./terminal";

/**
 * CFR+ over the public tree, with every private hand handled at once as a
 * vector ("vectorized" CFR). An information set is (public decision node,
 * acting player's hand), so the strategy at a node is a hands × actions table.
 *
 * Values are counterfactual: v[h] for player i is the sum over real opponent
 * hands and chance outcomes of (opponent reach × chance probability × payoff),
 * for one real hand of h. Divide by Game.opponentHandsPerHand to get chips per
 * hand.
 *
 * The traversal runs millions of times per solve, so every node has
 * preallocated buffers (indexed by node id) and the hot loops avoid
 * allocation and closures.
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

const enum Mode {
  /** CFR+ update for player i, using the current (regret-matched) strategies. */
  Cfr,
  /** Values when both players follow a fixed strategy. */
  Evaluate,
  /** Values when player i best-responds to a fixed strategy. */
  BestResponse,
}

/** Per-node scratch buffers for one tree. */
class Traversal {
  readonly game: Game;
  private readonly H: number;
  /** Value vector returned by each node. */
  private readonly v: Float64Array[];
  /** Reach vectors passed into each node by its parent. */
  private readonly ri: Float64Array[];
  private readonly ro: Float64Array[];

  constructor(game: Game, root: GameNode) {
    this.game = game;
    this.H = game.numHands;
    let maxId = 0;
    const walk = (n: GameNode) => {
      maxId = Math.max(maxId, n.id);
      if (n.kind !== "terminal") for (const c of n.children) walk(c);
    };
    walk(root);
    const make = () => Array.from({ length: maxId + 1 }, () => new Float64Array(this.H));
    this.v = make();
    this.ri = make();
    this.ro = make();
  }

  /**
   * Counterfactual values for player i at `node`. `strategyOf` gives the
   * strategy to follow at each decision node; in Cfr mode `update` is called
   * for player i's nodes with the action values.
   */
  walk(
    node: GameNode,
    i: 0 | 1,
    reachI: Float64Array,
    reachO: Float64Array,
    mode: Mode,
    strategyOf: (n: DecisionNode) => Float64Array,
    update?: (n: DecisionNode, sigma: Float64Array, reachI: Float64Array, v: Float64Array) => void,
  ): Float64Array {
    const H = this.H;
    const v = this.v[node.id];
    if (node.kind === "terminal") return terminalValues(this.game, node, i, reachO, v);

    if (node.kind === "chance") {
      v.fill(0);
      const p = node.probability;
      for (let k = 0; k < node.children.length; k++) {
        const child = node.children[k];
        const mask = node.masks[k];
        const live = node.live[k];
        const ri = this.ri[child.id];
        const ro = this.ro[child.id];
        // Reach only says whether a hand is still possible; how many real deals
        // a child stands for is counted once, in this player's value below (and
        // for the opponent's cards, at the terminal nodes).
        for (let h = 0; h < H; h++) {
          ri[h] = reachI[h] * live[h];
          ro[h] = reachO[h] * live[h] * p;
        }
        const cv = this.walk(child, i, ri, ro, mode, strategyOf, update);
        for (let h = 0; h < H; h++) v[h] += mask[h] * cv[h];
      }
      return v;
    }

    const A = node.actions.length;
    const sigma = strategyOf(node);
    if (node.player !== i) {
      v.fill(0);
      for (let a = 0; a < A; a++) {
        const child = node.children[a];
        const ro = this.ro[child.id];
        for (let h = 0; h < H; h++) ro[h] = reachO[h] * sigma[h * A + a];
        const cv = this.walk(child, i, reachI, ro, mode, strategyOf, update);
        for (let h = 0; h < H; h++) v[h] += cv[h];
      }
      return v;
    }

    for (let a = 0; a < A; a++) {
      const child = node.children[a];
      const ri = this.ri[child.id];
      for (let h = 0; h < H; h++) ri[h] = reachI[h] * sigma[h * A + a];
      this.walk(child, i, ri, reachO, mode, strategyOf, update);
    }
    // Children's value buffers stay valid: their subtrees don't overlap.
    for (let h = 0; h < H; h++) {
      let x = mode === Mode.BestResponse ? -Infinity : 0;
      for (let a = 0; a < A; a++) {
        const cv = this.v[node.children[a].id][h];
        if (mode === Mode.BestResponse) x = cv > x ? cv : x;
        else x += sigma[h * A + a] * cv;
      }
      v[h] = x;
    }
    if (update) update(node, sigma, reachI, v);
    return v;
  }

  childValues(node: DecisionNode, a: number): Float64Array {
    return this.v[node.children[a].id];
  }
}

const traversals = new WeakMap<GameNode, Traversal>();

function rootOf(node: GameNode): GameNode {
  let n = node;
  while (n.parent) n = n.parent;
  return n;
}

function traversalFor(game: Game, node: GameNode): Traversal {
  const root = rootOf(node);
  let t = traversals.get(root);
  if (!t || t.game !== game) {
    t = new Traversal(game, root);
    traversals.set(root, t);
  }
  return t;
}

export class CfrSolver {
  readonly game: Game;
  readonly tree: Tree;
  iterations = 0;
  private readonly regrets: Float64Array[];
  private readonly strategySums: Float64Array[];
  private readonly current: Float64Array[];
  private readonly traversal: Traversal;

  constructor(game: Game, tree?: Tree) {
    this.game = game;
    this.tree = tree ?? buildTree(game);
    const H = game.numHands;
    const make = () => this.tree.decisionNodes.map((n) => new Float64Array(H * n.actions.length));
    this.regrets = make();
    this.strategySums = make();
    this.current = make();
    this.traversal = traversalFor(game, this.tree.root);
  }

  run(iterations: number): void {
    const ones = new Float64Array(this.game.numHands).fill(1);
    const strategyOf = (n: DecisionNode) => {
      const out = this.current[n.decisionIndex];
      regretMatch(this.regrets[n.decisionIndex], n.actions.length, out);
      return out;
    };
    const update = (n: DecisionNode, sigma: Float64Array, reachI: Float64Array, v: Float64Array) => {
      const A = n.actions.length;
      const H = this.game.numHands;
      const regrets = this.regrets[n.decisionIndex];
      const sums = this.strategySums[n.decisionIndex];
      const weight = this.iterations; // linear averaging, as in CFR+
      for (let a = 0; a < A; a++) {
        const cv = this.traversal.childValues(n, a);
        for (let h = 0; h < H; h++) {
          const idx = h * A + a;
          const r = regrets[idx] + cv[h] - v[h];
          regrets[idx] = r > 0 ? r : 0;
          sums[idx] += weight * reachI[h] * sigma[idx];
        }
      }
    };
    for (let t = 0; t < iterations; t++) {
      this.iterations++;
      for (const player of [0, 1] as const) this.traversal.walk(this.tree.root, player, ones, ones, Mode.Cfr, strategyOf, update);
    }
  }

  averageStrategy(): Strategy {
    return this.tree.decisionNodes.map((node, idx) => normalizeRows(this.strategySums[idx], node.actions.length));
  }

  stats(strategy = this.averageStrategy()): SolveStats {
    return { iterations: this.iterations, ...evaluateStrategy(this.game, this.tree, strategy) };
  }
}

/** Regret matching into `out`: positive regrets normalized per hand, uniform if none. */
function regretMatch(regrets: Float64Array, A: number, out: Float64Array): void {
  for (let start = 0; start < regrets.length; start += A) {
    let total = 0;
    for (let a = 0; a < A; a++) {
      const r = regrets[start + a];
      if (r > 0) total += r;
    }
    for (let a = 0; a < A; a++) {
      const r = regrets[start + a];
      out[start + a] = total > 0 ? (r > 0 ? r / total : 0) : 1 / A;
    }
  }
}

/** Normalizes each hand's row; rows with no positive mass become uniform. */
export function normalizeRows(values: Float64Array, A: number): Float64Array {
  const out = new Float64Array(values.length);
  regretMatch(values, A, out);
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
  const t = traversalFor(game, node);
  const ones = new Float64Array(game.numHands).fill(1);
  const mode = bestResponse ? Mode.BestResponse : Mode.Evaluate;
  return t.walk(node, i, ones, reachO, mode, (n) => strategy[n.decisionIndex]).slice();
}

export function evaluateStrategy(game: Game, tree: Tree, strategy: Strategy): { gameValue: number; exploitability: number } {
  const ones = new Float64Array(game.numHands).fill(1);
  const norm = game.totalHands * game.opponentHandsPerHand;
  const sum = (v: Float64Array) => v.reduce((s, x, h) => s + x * game.handWeights[h], 0) / norm;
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
