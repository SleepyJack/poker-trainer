import { range, shuffle } from "../core/cards";
import { Game } from "../core/game";
import { DecisionNode, GameNode, Tree } from "../core/tree";
import { analyzeSpot, Spot, SpotAnalysis } from "../analysis/spot";
import { Strategy } from "../solver/cfr";

export interface QuizOptions {
  /** Probability of preferring a spot where the hero faces a bet (pot-odds practice). */
  facingBetBias?: number;
}

function sample(probs: ArrayLike<number>, start: number, count: number, rng: () => number): number {
  let x = rng();
  for (let a = 0; a < count; a++) {
    x -= probs[start + a];
    if (x <= 0) return a;
  }
  return count - 1;
}

/**
 * Deals a random hand and plays it out with both players following the
 * solver's strategy, then picks one of the hero's decisions along the way.
 */
export function generateSpot(game: Game, tree: Tree, strategy: Strategy, rng: () => number, options: QuizOptions = {}): Spot {
  const bias = options.facingBetBias ?? 0.6;
  const k = game.config.holeCards;
  for (let attempt = 0; attempt < 1000; attempt++) {
    const deck = shuffle(range(game.deckSize), rng);
    const hands = [game.handId(deck.slice(0, k)), game.handId(deck.slice(k, 2 * k))];
    const boardCards = deck.slice(2 * k);
    let dealt = 0;
    const hero = (rng() < 0.5 ? 0 : 1) as 0 | 1;
    const candidates: DecisionNode[] = [];
    let node: GameNode = tree.root;
    while (node.kind !== "terminal") {
      if (node.kind === "chance") {
        const n = node.deals[0].length;
        const deal = boardCards.slice(dealt, dealt + n);
        dealt += n;
        node = node.children[node.childByKey.get([...deal].sort((a, b) => a - b).join(","))!];
      } else {
        const hand = hands[node.player];
        if (node.player === hero) candidates.push(node);
        const A = node.actions.length;
        node = node.children[sample(strategy[node.decisionIndex], hand * A, A, rng)];
      }
    }
    if (!candidates.length) continue;
    const facing = candidates.filter((c) => c.toCall > 0);
    const pool = facing.length && rng() < bias ? facing : candidates;
    const chosen = pool[Math.floor(rng() * pool.length)];
    return { node: chosen, hero, heroHand: hands[hero], villainHand: hands[1 - hero] };
  }
  throw new Error("Could not generate a spot");
}

export type Verdict = "best" | "fine" | "mistake";

export interface Grade {
  verdict: Verdict;
  /** EV given up compared with the best action, in chips. */
  loss: number;
  analysis: SpotAnalysis;
  chosen: number;
}

/**
 * At equilibrium, every action the solver mixes between has (almost) the same
 * EV, so grading is by EV lost rather than by matching the solver's choice.
 */
export function gradeAnswer(game: Game, spot: Spot, strategy: Strategy, chosen: number): Grade {
  const analysis = analyzeSpot(game, spot, strategy);
  const loss = analysis.actions[analysis.bestAction].ev - analysis.actions[chosen].ev;
  const tolerance = 0.02 * game.config.ante;
  const verdict: Verdict =
    loss <= tolerance ? "best" : analysis.actions[chosen].frequency >= 0.1 || loss <= 0.1 * game.config.ante ? "fine" : "mistake";
  return { verdict, loss: Math.max(0, loss), analysis, chosen };
}
