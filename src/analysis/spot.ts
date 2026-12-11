import { combinations, range } from "../core/cards";
import { Game } from "../core/game";
import { DecisionNode, GameNode, pathFromRoot } from "../core/tree";
import { nodeValues, Strategy } from "../solver/cfr";

/** A decision for one player holding one hand, at a public node. */
export interface Spot {
  node: DecisionNode;
  hero: 0 | 1;
  heroHand: number;
  /** The opponent's actual hand (hidden in the quiz, shown afterwards). */
  villainHand: number;
}

/**
 * Each player's probability of reaching `node` with each hand under
 * `strategy` (zero for hands colliding with the board). Chance probabilities
 * are left out: they're the same for every hand at a given node.
 */
export function reachProbabilities(game: Game, node: GameNode, strategy: Strategy): [Float64Array, Float64Array] {
  const reach: [Float64Array, Float64Array] = [
    new Float64Array(game.numHands).fill(1),
    new Float64Array(game.numHands).fill(1),
  ];
  const path = pathFromRoot(node);
  for (let k = 0; k < path.length - 1; k++) {
    const n = path[k];
    const childIndex = path[k + 1].childIndex;
    if (n.kind === "decision") {
      const A = n.actions.length;
      const sigma = strategy[n.decisionIndex];
      const r = reach[n.player];
      for (let h = 0; h < game.numHands; h++) r[h] *= sigma[h * A + childIndex];
    } else if (n.kind === "chance") {
      const mask = n.masks[childIndex];
      for (const r of reach) for (let h = 0; h < game.numHands; h++) r[h] *= mask[h];
    }
  }
  return reach;
}

export interface RangeEntry {
  hand: number;
  label: string;
  /** Probability the opponent holds this hand, given everything the hero knows. */
  weight: number;
}

/** The opponent's range at the spot, as the hero sees it (card removal included). */
export function opponentRange(game: Game, spot: Spot, strategy: Strategy): RangeEntry[] {
  const villain = (1 - spot.hero) as 0 | 1;
  const reach = reachProbabilities(game, spot.node, strategy)[villain];
  const entries: RangeEntry[] = [];
  let total = 0;
  for (let h = 0; h < game.numHands; h++) {
    if (reach[h] === 0 || game.handsOverlap(h, spot.heroHand)) continue;
    entries.push({ hand: h, label: game.handLabel(h), weight: reach[h] });
    total += reach[h];
  }
  for (const e of entries) e.weight /= total;
  return entries;
}

/** Groups a range by rank (suits merged), strongest rank first. */
export function rangeByRank(game: Game, rangeEntries: RangeEntry[]): { label: string; weight: number }[] {
  const byLabel = new Map<string, { weight: number; order: number }>();
  for (const e of rangeEntries) {
    const label = game.handRankLabel(e.hand);
    const order = game.hands[e.hand].reduce((s, c) => s * 100 + game.rankOf(c), 0);
    const cur = byLabel.get(label) ?? { weight: 0, order };
    cur.weight += e.weight;
    byLabel.set(label, cur);
  }
  return [...byLabel.entries()]
    .sort((a, b) => b[1].order - a[1].order)
    .map(([label, { weight }]) => ({ label, weight }));
}

/**
 * The hero's share of the pot against one specific opponent hand if the hand
 * were checked down from here: averaged over the board cards still to come,
 * ties counting as half.
 */
export function equityAgainstHand(game: Game, heroHand: number, board: readonly number[], oppHand: number): number {
  const toCome = game.config.streets.reduce((s, st) => s + st.boardCards, 0) - board.length;
  const dead = new Set([...game.hands[heroHand], ...game.hands[oppHand], ...board]);
  const live = range(game.deckSize).filter((c) => !dead.has(c));
  const runouts = toCome > 0 ? combinations(live, toCome) : [[]];
  let share = 0;
  for (const runout of runouts) {
    const scores = game.scoresOnBoard([...board, ...runout]);
    const d = scores[heroHand] - scores[oppHand];
    share += d > 0 ? 1 : d === 0 ? 0.5 : 0;
  }
  return share / runouts.length;
}

/** Showdown equity against a weighted range (weights summing to 1). */
export function equityVsRange(game: Game, heroHand: number, board: readonly number[], rangeEntries: RangeEntry[]): number {
  return rangeEntries.reduce((sum, e) => sum + e.weight * equityAgainstHand(game, heroHand, board, e.hand), 0);
}

/** Every hand the opponent could hold, equally likely (what you know with no reads at all). */
export function uniformRange(game: Game, heroHand: number, board: readonly number[]): RangeEntry[] {
  const hands: number[] = [];
  for (let h = 0; h < game.numHands; h++) {
    if (!game.handsOverlap(h, heroHand) && !game.handTouchesCards(h, board)) hands.push(h);
  }
  return hands.map((h) => ({ hand: h, label: game.handLabel(h), weight: 1 / hands.length }));
}

export interface PotOdds {
  pot: number;
  toCall: number;
  /** Equity needed for a call to break even at showdown: toCall / (pot + toCall). */
  requiredEquity: number;
}

export function potOdds(node: DecisionNode): PotOdds {
  const pot = node.committed[0] + node.committed[1];
  return { pot, toCall: node.toCall, requiredEquity: node.toCall > 0 ? node.toCall / (pot + node.toCall) : 0 };
}

export interface ActionAnalysis {
  label: string;
  /** Expected net chips for the whole hand (antes included) if the hero takes this action. */
  ev: number;
  /** How often the solver takes this action with the hero's hand. */
  frequency: number;
}

/** EV of each action for the hero's hand, assuming both players follow `strategy` afterwards. */
export function actionAnalysis(game: Game, spot: Spot, strategy: Strategy): ActionAnalysis[] {
  const { node, hero, heroHand } = spot;
  const villain = (1 - hero) as 0 | 1;
  const reachVillain = reachProbabilities(game, node, strategy)[villain];
  let norm = 0;
  for (let h = 0; h < game.numHands; h++) if (!game.handsOverlap(h, heroHand)) norm += reachVillain[h];
  const A = node.actions.length;
  return node.actions.map((action, a) => ({
    label: action.label,
    ev: nodeValues(game, node.children[a], hero, reachVillain, strategy)[heroHand] / norm,
    frequency: strategy[node.decisionIndex][heroHand * A + a],
  }));
}

export interface SpotAnalysis {
  potOdds: PotOdds;
  range: RangeEntry[];
  equity: number;
  actions: ActionAnalysis[];
  bestAction: number;
}

export function analyzeSpot(game: Game, spot: Spot, strategy: Strategy): SpotAnalysis {
  const range = opponentRange(game, spot, strategy);
  const actions = actionAnalysis(game, spot, strategy);
  let bestAction = 0;
  actions.forEach((a, i) => {
    if (a.ev > actions[bestAction].ev) bestAction = i;
  });
  return {
    potOdds: potOdds(spot.node),
    range,
    equity: equityVsRange(game, spot.heroHand, spot.node.board, range),
    actions,
    bestAction,
  };
}
