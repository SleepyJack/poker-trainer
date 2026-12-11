import { Game } from "../core/game";
import { DecisionNode, pathFromRoot } from "../core/tree";
import {
  actionAnalysis,
  ActionAnalysis,
  equityAgainstHand,
  opponentRange,
  RangeEntry,
  reachProbabilities,
  Spot,
  uniformRange,
} from "../analysis/spot";
import { Strategy } from "../solver/cfr";

/**
 * The training steps the player goes through before each of their actions,
 * and the "true" answer for each one. Everything here is pure: the UI asks
 * which steps apply, collects the player's answers, and shows these values.
 */

export type StepId =
  | "equityRandom"
  | "range"
  | "equityRange"
  | "potOdds"
  | "oddsGiven"
  | "bluffBreakeven"
  | "callOnPotOdds"
  | "evCall"
  | "evBet"
  | "act";

export interface StepInfo {
  id: StepId;
  number: number;
  title: string;
  /** What the player is asked. */
  prompt: string;
  defaultOn: boolean;
  /** The act step can't be switched off. */
  required?: boolean;
}

export const STEPS: StepInfo[] = [
  { id: "equityRandom", number: 1, title: "Equity vs. a random card", prompt: "If every card they could hold were equally likely, what's your equity?", defaultOn: true },
  { id: "range", number: 2, title: "Estimate their range", prompt: "Given how they've played, how likely is each card?", defaultOn: false },
  { id: "equityRange", number: 3, title: "Equity vs. their range", prompt: "Given how they've played, what's your equity against what they're likely to hold?", defaultOn: true },
  { id: "potOdds", number: 4, title: "Pot odds", prompt: "What equity do you need for calling to break even?", defaultOn: true },
  { id: "oddsGiven", number: 5, title: "Pot odds you'd give by betting", prompt: "If you bet or raise, what equity would they need to call?", defaultOn: true },
  { id: "bluffBreakeven", number: 6, title: "How often a bluff must work", prompt: "If you bet or raise, how often must they fold for a pure bluff to break even?", defaultOn: false },
  { id: "callOnPotOdds", number: 7, title: "Call or fold on pot odds alone?", prompt: "Going only by your equity and the pot odds: call or fold?", defaultOn: true },
  { id: "evCall", number: 8, title: "EV of calling", prompt: "How many chips is calling worth, compared with folding, if there's no more betting?", defaultOn: false },
  { id: "evBet", number: 9, title: "EV of betting or raising", prompt: "How often will they fold, and what's betting or raising worth compared with giving up now?", defaultOn: false },
  { id: "act", number: 10, title: "Act", prompt: "Your move.", defaultOn: true, required: true },
];

export const stepInfo = (id: StepId): StepInfo => STEPS.find((s) => s.id === id)!;

export interface Decision {
  game: Game;
  strategy: Strategy;
  node: DecisionNode;
  hero: 0 | 1;
  heroHand: number;
}

export interface RankEquity {
  label: string;
  /** Probability the opponent holds this rank. */
  weight: number;
  /** Hero's equity against this rank. */
  equity: number;
  /** Number of individual cards (or hands) of this rank they could hold. */
  combos: number;
}

export interface EquityBreakdown {
  equity: number;
  byRank: RankEquity[];
  /** True when no board cards are still to come (equity is pure counting). */
  final: boolean;
}

export interface Truths {
  equityRandom: EquityBreakdown;
  /** Null when the opponent hasn't acted yet this hand. */
  equityRange: EquityBreakdown | null;
  pot: number;
  toCall: number;
  potOdds: number | null;
  /** Chips the hero puts in by betting or raising (call part included). */
  betAmount: number | null;
  oddsGiven: number | null;
  bluffBreakeven: number | null;
  /** How often the opponent folds to the hero's bet or raise, under the solver's strategy. */
  foldFrequency: number | null;
  /** Whether the opponent can re-raise a bet (then the EV formula treats a raise as a call). */
  opponentCanRaise: boolean;
  /** Solver EVs per action, for the whole hand. */
  actions: ActionAnalysis[];
  /** Solver EV of calling / betting relative to folding (or giving up) now. */
  solverEvCall: number | null;
  solverEvBet: number | null;
}

export function opponentHasActed(d: Decision): boolean {
  return pathFromRoot(d.node).some((n) => n.kind === "decision" && n.player !== d.hero && n !== d.node);
}

const betIndex = (node: DecisionNode) => node.actions.findIndex((a) => a.code === "b");
const callIndex = (node: DecisionNode) => node.actions.findIndex((a) => a.code === "c");

export function applicableSteps(d: Decision, enabled: ReadonlySet<StepId>): StepId[] {
  const acted = opponentHasActed(d);
  const facing = d.node.toCall > 0;
  const canBet = betIndex(d.node) >= 0;
  const applies: Record<StepId, boolean> = {
    equityRandom: true,
    range: acted,
    equityRange: acted,
    potOdds: facing,
    oddsGiven: canBet,
    bluffBreakeven: canBet,
    callOnPotOdds: facing,
    evCall: facing,
    evBet: canBet,
    act: true,
  };
  return STEPS.filter((s) => applies[s.id] && (s.required || enabled.has(s.id))).map((s) => s.id);
}

/** Equity against a range, broken down by rank (suits merged). */
export function equityBreakdown(game: Game, heroHand: number, board: readonly number[], range: RangeEntry[]): EquityBreakdown {
  const byLabel = new Map<string, RankEquity & { order: number }>();
  let equity = 0;
  for (const e of range) {
    const eq = equityAgainstHand(game, heroHand, board, e.hand);
    equity += e.weight * eq;
    const label = game.handRankLabel(e.hand);
    const order = game.hands[e.hand].reduce((s, c) => s * 100 + game.rankOf(c), 0);
    const cur = byLabel.get(label) ?? { label, weight: 0, equity: 0, combos: 0, order };
    cur.equity += e.weight * eq; // weighted sum for now
    cur.weight += e.weight;
    cur.combos += 1;
    byLabel.set(label, cur);
  }
  const byRank = [...byLabel.values()]
    .sort((a, b) => b.order - a.order)
    .map(({ label, weight, equity: sum, combos }) => ({ label, weight, combos, equity: weight > 0 ? sum / weight : 0 }));
  const final = game.config.streets.reduce((s, st) => s + st.boardCards, 0) === board.length;
  return { equity, byRank, final };
}

/** The ranks (suits merged) the opponent could hold: the options for the range-estimate step. */
export function possibleRanks(d: Decision): string[] {
  return equityBreakdown(d.game, d.heroHand, d.node.board, uniformRange(d.game, d.heroHand, d.node.board)).byRank.map((r) => r.label);
}

/** Turns per-rank weights (any scale) into a range, splitting each rank's weight over its cards. */
export function rangeFromRankWeights(d: Decision, weights: Record<string, number>): RangeEntry[] {
  const uniform = uniformRange(d.game, d.heroHand, d.node.board);
  const counts = new Map<string, number>();
  for (const e of uniform) {
    const label = d.game.handRankLabel(e.hand);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const total = [...counts.keys()].reduce((s, l) => s + Math.max(0, weights[l] ?? 0), 0);
  return uniform.map((e) => {
    const label = d.game.handRankLabel(e.hand);
    const w = total > 0 ? Math.max(0, weights[label] ?? 0) / total : 1 / counts.size;
    return { ...e, weight: w / counts.get(label)! };
  });
}

// The formulas the player is practising. All EVs are relative to folding (or giving up) now.

export const potOddsFormula = (pot: number, toCall: number) => toCall / (pot + toCall);

/** Equity the opponent needs to call a bet or raise where the hero puts in `bet` chips. */
export function oddsGivenFormula(pot: number, toCall: number, bet: number): number {
  const theirCall = bet - toCall;
  return theirCall / (pot + bet + theirCall);
}

export const bluffBreakevenFormula = (pot: number, bet: number) => bet / (pot + bet);

export const evCallFormula = (equity: number, pot: number, toCall: number) => equity * (pot + toCall) - toCall;

export function evBetFormula(equity: number, foldFrequency: number, pot: number, toCall: number, bet: number): number {
  const finalPot = pot + bet + (bet - toCall);
  return foldFrequency * pot + (1 - foldFrequency) * (equity * finalPot - bet);
}

export function computeTruths(d: Decision): Truths {
  const { game, strategy, node, hero, heroHand } = d;
  const pot = node.committed[0] + node.committed[1];
  const toCall = node.toCall;
  const spot: Spot = { node, hero, heroHand, villainHand: -1 };
  const equityRandom = equityBreakdown(game, heroHand, node.board, uniformRange(game, heroHand, node.board));
  const range = opponentRange(game, spot, strategy);
  const equityRange = opponentHasActed(d) ? equityBreakdown(game, heroHand, node.board, range) : null;
  const actions = actionAnalysis(game, spot, strategy);
  const foldEv = -node.committed[hero];

  const b = betIndex(node);
  const betAmount = b >= 0 ? node.actions[b].amount : null;
  let foldFrequency: number | null = null;
  let opponentCanRaise = false;
  if (b >= 0) {
    const reply = node.children[b];
    if (reply.kind === "decision") {
      const villain = (1 - hero) as 0 | 1;
      const reach = reachProbabilities(game, node, strategy)[villain];
      const A = reply.actions.length;
      const f = reply.actions.findIndex((a) => a.code === "f");
      const sigma = strategy[reply.decisionIndex];
      let total = 0;
      let folds = 0;
      for (let h = 0; h < game.numHands; h++) {
        if (reach[h] === 0 || game.handsOverlap(h, heroHand)) continue;
        total += reach[h];
        folds += reach[h] * sigma[h * A + f];
      }
      foldFrequency = total > 0 ? folds / total : 0;
      opponentCanRaise = reply.actions.some((a) => a.code === "b");
    }
  }
  const c = callIndex(node);
  return {
    equityRandom,
    equityRange,
    pot,
    toCall,
    potOdds: toCall > 0 ? potOddsFormula(pot, toCall) : null,
    betAmount,
    oddsGiven: betAmount !== null ? oddsGivenFormula(pot, toCall, betAmount) : null,
    bluffBreakeven: betAmount !== null ? bluffBreakevenFormula(pot, betAmount) : null,
    foldFrequency,
    opponentCanRaise,
    actions,
    solverEvCall: toCall > 0 ? actions[c].ev - foldEv : null,
    solverEvBet: b >= 0 ? actions[b].ev - foldEv : null,
  };
}

/** The solver's verdict on the player's chosen action. */
export function compareWithSolver(actions: ActionAnalysis[], chosen: number): "agree" | "sometimes" | "differ" {
  const top = actions.reduce((best, a, i) => (a.frequency > actions[best].frequency ? i : best), 0);
  if (chosen === top || actions[chosen].frequency >= actions[top].frequency - 1e-6) return "agree";
  return actions[chosen].frequency >= 0.1 ? "sometimes" : "differ";
}
