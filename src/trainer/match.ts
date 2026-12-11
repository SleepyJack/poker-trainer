import { range, shuffle } from "../core/cards";
import { Game } from "../core/game";
import { GameNode, TerminalNode, Tree } from "../core/tree";
import { Strategy } from "../solver/cfr";

/**
 * Heads-up play: the player ("hero") against the solver, one hand at a time,
 * with chip stacks carried between hands. Pure functions over plain data so
 * the UI can keep it in React state.
 */

export interface Hand {
  /** Which tree player (0 acts first) the hero is in this hand. */
  heroSeat: 0 | 1;
  /** Hand ids (as the solver sees them) for tree players 0 and 1. */
  hands: [number, number];
  /** The real hole cards of tree players 0 and 1. */
  cards: [number[], number[]];
  /** The real board cards dealt so far. */
  board: number[];
  /** Board cards still to come, in the order they'll be dealt. */
  boardDeck: number[];
  node: GameNode;
}

export interface Match {
  startingStack: number;
  /** [hero, opponent] */
  stacks: [number, number];
  handsPlayed: number;
}

/** The most a player can put in during one hand. */
export function maxRisk(tree: Tree): number {
  let max = 0;
  const walk = (n: GameNode) => {
    if (n.kind === "terminal") max = Math.max(max, n.committed[0], n.committed[1]);
    else n.children.forEach(walk);
  };
  walk(tree.root);
  return max;
}

export function newMatch(startingStack = 100): Match {
  return { startingStack, stacks: [startingStack, startingStack], handsPlayed: 0 };
}

/** The match is over once either stack can't cover a full hand. */
export function matchOver(tree: Tree, match: Match): boolean {
  return Math.min(...match.stacks) < maxRisk(tree);
}

export function dealHand(game: Game, tree: Tree, match: Match, rng: () => number): Hand {
  const k = game.config.holeCards;
  const deck = shuffle(range(game.deckSize), rng);
  // Alternate who acts first; the hero acts first in the first hand.
  const heroSeat = (match.handsPlayed % 2) as 0 | 1;
  const cards: [number[], number[]] = [deck.slice(0, k).sort((a, b) => a - b), deck.slice(k, 2 * k).sort((a, b) => a - b)];
  return {
    heroSeat,
    hands: [game.handId(cards[0]), game.handId(cards[1])],
    cards,
    board: [],
    boardDeck: deck.slice(2 * k),
    node: tree.root,
  };
}

/** Takes an action at the current decision node. */
export function act(hand: Hand, actionIndex: number): Hand {
  if (hand.node.kind !== "decision") throw new Error("Not a decision");
  return { ...hand, node: hand.node.children[actionIndex] };
}

/** Deals the next board card(s) at a chance node. */
export function dealBoard(game: Game, hand: Hand): Hand {
  const node = hand.node;
  if (node.kind !== "chance") throw new Error("Not a chance node");
  const n = node.deals[0].length;
  const deal = hand.boardDeck.slice(0, n);
  const idx = node.childByKey.get(game.dealKey(deal));
  if (idx === undefined) throw new Error(`No deal for ${deal}`);
  return { ...hand, node: node.children[idx], board: [...hand.board, ...deal], boardDeck: hand.boardDeck.slice(n) };
}

/** The solver's choice for whoever is to act, sampled from its mixed strategy. */
export function solverAction(strategy: Strategy, hand: Hand, rng: () => number): number {
  const node = hand.node;
  if (node.kind !== "decision") throw new Error("Not a decision");
  const A = node.actions.length;
  const row = strategy[node.decisionIndex].subarray(hand.hands[node.player] * A, hand.hands[node.player] * A + A);
  let x = rng();
  for (let a = 0; a < A; a++) {
    x -= row[a];
    if (x <= 0) return a;
  }
  return A - 1;
}

export interface HandResult {
  /** Chips the hero wins (negative if lost). */
  heroNet: number;
  showdown: boolean;
  /** Who won: "hero", "opponent" or "split". */
  winner: "hero" | "opponent" | "split";
  heroHandName?: string;
  opponentHandName?: string;
}

export function handResult(game: Game, hand: Hand, node: TerminalNode): HandResult {
  const hero = hand.heroSeat;
  const opp = (1 - hero) as 0 | 1;
  if (node.folder !== null) {
    return node.folder === hero
      ? { heroNet: -node.committed[hero], showdown: false, winner: "opponent" }
      : { heroNet: node.committed[opp], showdown: false, winner: "hero" };
  }
  const full = (seat: 0 | 1) => [...hand.cards[seat], ...hand.board];
  const d = game.evaluator.score(full(hero)) - game.evaluator.score(full(opp));
  return {
    heroNet: d > 0 ? node.committed[opp] : d < 0 ? -node.committed[hero] : 0,
    showdown: true,
    winner: d > 0 ? "hero" : d < 0 ? "opponent" : "split",
    heroHandName: game.evaluator.categoryName(full(hero)),
    opponentHandName: game.evaluator.categoryName(full(opp)),
  };
}

export function settle(match: Match, result: HandResult): Match {
  return {
    ...match,
    stacks: [match.stacks[0] + result.heroNet, match.stacks[1] - result.heroNet],
    handsPlayed: match.handsPlayed + 1,
  };
}
