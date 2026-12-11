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
  | "evBet";

export interface StepInfo {
  id: StepId;
  title: string;
  defaultOn: boolean;
}

export const STEPS: StepInfo[] = [
  { id: "equityRandom", title: "Equity vs. a random hand", defaultOn: true },
  { id: "range", title: "Estimate their range", defaultOn: false },
  { id: "equityRange", title: "Equity vs. their range", defaultOn: true },
  { id: "potOdds", title: "Pot odds", defaultOn: true },
  { id: "oddsGiven", title: "Pot odds you'd give by betting", defaultOn: true },
  { id: "bluffBreakeven", title: "How often a bluff must work", defaultOn: false },
  { id: "callOnPotOdds", title: "Call or fold on pot odds alone?", defaultOn: true },
  { id: "evCall", title: "EV of calling", defaultOn: false },
  { id: "evBet", title: "EV of betting or raising", defaultOn: false },
];

/** Steps whose answer depends on which bet size the player picks. */
export const SIZING_STEPS: StepId[] = ["oddsGiven", "bluffBreakeven", "evBet"];

/** The question for a step, with this decision's numbers (and the chosen bet, if any) filled in. */
export function stepPrompt(id: StepId, t: Truths, bet?: BetTruth): string {
  const amount = bet?.amount ?? 0;
  const putIn = t.toCall > 0 ? `raise ${amount - t.toCall}, putting in ${amount} chips (${t.toCall} to call plus ${amount - t.toCall} more)` : `bet ${amount}`;
  switch (id) {
    case "equityRandom":
      return "If every hand they could hold were equally likely, what's your equity?";
    case "range":
      return "Given how they've played, how likely is each hand?";
    case "equityRange":
      return "Given how they've played, what's your equity against what they're likely to hold?";
    case "potOdds":
      return `You must call ${t.toCall} into a pot of ${t.pot}. What equity do you need for calling to break even?`;
    case "oddsGiven":
      return `If you ${putIn}, what equity would they need to call?`;
    case "bluffBreakeven":
      return `If you ${putIn} as a pure bluff, how often must they fold for it to break even?`;
    case "callOnPotOdds":
      return "Going only by your equity and the pot odds: call or fold?";
    case "evCall":
      return `How many chips is calling ${t.toCall} worth, compared with folding, if there's no more betting?`;
    case "evBet":
      return `If you ${putIn}: how often will they fold, and what's it worth compared with giving up now?`;
  }
}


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
  /** Number of individual cards or hands with these ranks they could hold. */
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
  /** The bet or raise sizes available, smallest first (empty if betting is capped). */
  bets: BetTruth[];
  /** Solver EVs per action, for the whole hand. */
  actions: ActionAnalysis[];
  /** Solver EV of calling relative to folding now. */
  solverEvCall: number | null;
}

/** The numbers for one bet or raise size. */
export interface BetTruth {
  /** Index of this bet in the decision node's actions. */
  actionIndex: number;
  /** Chips the hero puts in (call part included). */
  amount: number;
  /** E.g. "½ pot", or "" for fixed-limit games. */
  sizeLabel: string;
  oddsGiven: number;
  bluffBreakeven: number;
  /** How often the opponent folds to it, under the solver's strategy. */
  foldFrequency: number;
  /** Whether the opponent can re-raise it (then the EV formula treats a raise as a call). */
  opponentCanRaise: boolean;
  /** Solver EV of making this bet relative to giving up now. */
  solverEv: number;
}

export function opponentHasActed(d: Decision): boolean {
  return pathFromRoot(d.node).some((n) => n.kind === "decision" && n.player !== d.hero && n !== d.node);
}

const canBet = (node: DecisionNode) => node.actions.some((a) => a.code === "b");
const callIndex = (node: DecisionNode) => node.actions.findIndex((a) => a.code === "c");

/** The steps that apply at this decision, in order (whether or not they're switched on). */
export function applicableSteps(d: Decision): StepId[] {
  const acted = opponentHasActed(d);
  const facing = d.node.toCall > 0;
  const bets = canBet(d.node);
  const applies: Record<StepId, boolean> = {
    equityRandom: true,
    range: acted,
    equityRange: acted,
    potOdds: facing,
    oddsGiven: bets,
    bluffBreakeven: bets,
    callOnPotOdds: facing,
    evCall: facing,
    evBet: bets,
  };
  return STEPS.filter((s) => applies[s.id]).map((s) => s.id);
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
    cur.combos += e.count;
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
    counts.set(label, (counts.get(label) ?? 0) + e.count);
  }
  const total = [...counts.keys()].reduce((s, l) => s + Math.max(0, weights[l] ?? 0), 0);
  return uniform.map((e) => {
    const label = d.game.handRankLabel(e.hand);
    const w = total > 0 ? Math.max(0, weights[label] ?? 0) / total : 1 / counts.size;
    return { ...e, weight: (w * e.count) / counts.get(label)! };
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

  const villain = (1 - hero) as 0 | 1;
  const villainReach = reachProbabilities(game, node, strategy)[villain];
  const bets: BetTruth[] = [];
  node.actions.forEach((action, actionIndex) => {
    if (action.code !== "b") return;
    let foldFrequency = 0;
    let opponentCanRaise = false;
    const reply = node.children[actionIndex];
    if (reply.kind === "decision") {
      const A = reply.actions.length;
      const f = reply.actions.findIndex((x) => x.code === "f");
      const sigma = strategy[reply.decisionIndex];
      let total = 0;
      let folds = 0;
      const seen = [...game.hands[heroHand], ...node.board];
      for (let h = 0; h < game.numHands; h++) {
        const w = villainReach[h] === 0 ? 0 : villainReach[h] * game.liveCount(h, seen);
        total += w;
        folds += w * sigma[h * A + f];
      }
      foldFrequency = total > 0 ? folds / total : 0;
      opponentCanRaise = reply.actions.some((x) => x.code === "b");
    }
    bets.push({
      actionIndex,
      amount: action.amount,
      sizeLabel: action.sizeLabel ?? "",
      oddsGiven: oddsGivenFormula(pot, toCall, action.amount),
      bluffBreakeven: bluffBreakevenFormula(pot, action.amount),
      foldFrequency,
      opponentCanRaise,
      solverEv: actions[actionIndex].ev - foldEv,
    });
  });
  const c = callIndex(node);
  return {
    equityRandom,
    equityRange,
    pot,
    toCall,
    potOdds: toCall > 0 ? potOddsFormula(pot, toCall) : null,
    bets,
    actions,
    solverEvCall: toCall > 0 ? actions[c].ev - foldEv : null,
  };
}

/** The solver's verdict on the player's chosen action. */
export function compareWithSolver(actions: ActionAnalysis[], chosen: number): "agree" | "sometimes" | "differ" {
  const top = actions.reduce((best, a, i) => (a.frequency > actions[best].frequency ? i : best), 0);
  if (chosen === top || actions[chosen].frequency >= actions[top].frequency - 1e-6) return "agree";
  return actions[chosen].frequency >= 0.1 ? "sometimes" : "differ";
}
