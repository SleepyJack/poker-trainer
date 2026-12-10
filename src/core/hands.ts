import { combinations, range } from "./cards";

/**
 * Hand evaluation for small decks.
 *
 * A hand is all of a player's hole cards plus the whole board (no "best k of
 * n" selection). Hand categories are ranked by how rare they are in the
 * configured deck: the rarer category wins. High card is always lowest. This
 * keeps rankings sensible for odd decks, where e.g. a two-card straight can be
 * rarer than a two-card flush.
 */

export interface HandCategory {
  id: string;
  name: string;
  /** Number of distinct n-card hands in this category. */
  count: number;
  probability: number;
}

/** Fallback order (strongest first) for categories that are equally rare. */
const DEFAULT_ORDER = [
  "straight-flush",
  "four-of-a-kind",
  "full-house",
  "flush",
  "straight",
  "three-of-a-kind",
  "two-pair",
  "pair",
  "high-card",
];

const CATEGORY_NAMES: Record<string, string> = {
  "straight-flush": "Straight flush",
  "four-of-a-kind": "Four of a kind",
  "full-house": "Full house",
  flush: "Flush",
  straight: "Straight",
  "three-of-a-kind": "Three of a kind",
  "two-pair": "Two pair",
  pair: "Pair",
  "high-card": "High card",
};

export interface EvaluatorOptions {
  numRanks: number;
  suits: number;
  /** Cards in a complete hand at showdown (hole cards + full board). */
  handSize: number;
  straights: boolean;
  flushes: boolean;
}

export class HandEvaluator {
  readonly categories: HandCategory[];
  private readonly strength = new Map<string, number>();
  private readonly opts: EvaluatorOptions;

  constructor(opts: EvaluatorOptions) {
    this.opts = opts;
    const counts = new Map<string, number>();
    const deck = range(opts.numRanks * opts.suits);
    const all = combinations(deck, opts.handSize);
    for (const hand of all) {
      const id = this.categoryOf(hand);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const ids = [...counts.keys()].sort((a, b) => {
      if (a === "high-card") return 1;
      if (b === "high-card") return -1;
      const diff = counts.get(a)! - counts.get(b)!;
      return diff !== 0 ? diff : DEFAULT_ORDER.indexOf(a) - DEFAULT_ORDER.indexOf(b);
    });
    this.categories = ids.map((id) => ({
      id,
      name: CATEGORY_NAMES[id] ?? id,
      count: counts.get(id)!,
      probability: counts.get(id)! / all.length,
    }));
    ids.forEach((id, i) => this.strength.set(id, ids.length - i));
  }

  rankOf(card: number): number {
    return Math.floor(card / this.opts.suits);
  }

  suitOf(card: number): number {
    return card % this.opts.suits;
  }

  /** Rank groups sorted by (count desc, rank desc): e.g. pair of Qs then K kicker. */
  private groups(cards: readonly number[]): [rank: number, count: number][] {
    const counts = new Map<number, number>();
    for (const c of cards) {
      const r = this.rankOf(c);
      counts.set(r, (counts.get(r) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  }

  private isStraight(groups: [number, number][]): boolean {
    const n = groups.length;
    return (
      this.opts.straights &&
      n >= 2 &&
      groups.every(([, c]) => c === 1) &&
      groups[0][0] - groups[n - 1][0] === n - 1
    );
  }

  private isFlush(cards: readonly number[]): boolean {
    if (!this.opts.flushes || this.opts.suits < 2 || cards.length < 2) return false;
    const s = this.suitOf(cards[0]);
    return cards.every((c) => this.suitOf(c) === s);
  }

  categoryOf(cards: readonly number[]): string {
    const groups = this.groups(cards);
    const top = groups[0][1];
    const second = groups.length > 1 ? groups[1][1] : 0;
    if (top >= 4) return "four-of-a-kind";
    if (top === 3) return second >= 2 ? "full-house" : "three-of-a-kind";
    if (top === 2) return second === 2 ? "two-pair" : "pair";
    const straight = this.isStraight(groups);
    const flush = this.isFlush(cards);
    if (straight && flush) return "straight-flush";
    if (straight) return "straight";
    if (flush) return "flush";
    return "high-card";
  }

  categoryName(cards: readonly number[]): string {
    return CATEGORY_NAMES[this.categoryOf(cards)];
  }

  /** Larger is better; equal scores tie. */
  score(cards: readonly number[]): number {
    const groups = this.groups(cards);
    const id = this.categoryOf(cards);
    const base = this.opts.numRanks;
    let tiebreak = 0;
    if (id === "straight" || id === "straight-flush") {
      tiebreak = groups[0][0];
    } else {
      for (const [rank] of groups) tiebreak = tiebreak * base + rank;
      // Pad so hands with fewer distinct ranks compare correctly within a category.
      for (let i = groups.length; i < this.opts.handSize; i++) tiebreak *= base;
    }
    return this.strength.get(id)! * Math.pow(base, this.opts.handSize) + tiebreak;
  }
}
