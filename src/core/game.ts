import { cardKey, choose, combinations, range, SUIT_SYMBOLS } from "./cards";
import { GameConfig, totalBoardCards, validateConfig } from "./config";
import { HandEvaluator } from "./hands";

export interface GameOptions {
  /**
   * Treat hands and boards by rank only. Exact whenever suits can't affect a
   * result (no flushes), and much smaller. Defaults to true in that case.
   */
  byRank?: boolean;
}

/** A possible set of board cards to come, and how many real deals it stands for. */
export interface Runout {
  cards: number[];
  weight: number;
}

/**
 * Everything derived from a GameConfig that doesn't depend on betting:
 * the deck, the list of possible private hands, and hand evaluation.
 *
 * The solver works with "hands", indexed 0..numHands-1. Normally a hand is one
 * set of real cards. In a by-rank game a hand is a set of ranks (e.g. "KQ"),
 * standing for every real hand with those ranks: `hands[h]` then holds
 * representative cards (the lowest copies of each rank), which are good for
 * reading ranks and scoring but are not real cards, and every count of
 * possible hands or deals is a count of real ones. Card removal is then done
 * by counting the copies of each rank still unseen.
 */
export class Game {
  readonly config: GameConfig;
  readonly deckSize: number;
  readonly byRank: boolean;
  /** Every possible private hand (sorted card arrays; representative cards in a by-rank game). */
  readonly hands: number[][];
  /** Number of real hands each hand stands for (all 1 unless by rank). */
  readonly handWeights: Float64Array;
  /** Total number of real private hands. */
  readonly totalHands: number;
  /** For each card, the ids of hands containing it (card-by-card games only). */
  readonly handsByCard: number[][];
  readonly evaluator: HandEvaluator;
  /** Number of real opponent hands compatible with any one real hand (before the board). */
  readonly opponentHandsPerHand: number;
  private readonly handIndex = new Map<string, number>();
  private readonly scoreCache = new Map<string, Float64Array>();
  /** Per hand: count of each rank. */
  private readonly handRanks: Int32Array[];

  constructor(config: GameConfig, options: GameOptions = {}) {
    const errors = validateConfig(config);
    if (errors.length) throw new Error(`Invalid game config: ${errors.join(" ")}`);
    this.config = config;
    this.deckSize = config.ranks.length * config.suits;
    this.byRank = options.byRank ?? !config.flushes;
    if (this.byRank && config.flushes) throw new Error("A game with flushes can't be solved by rank.");
    const R = config.ranks.length;

    if (this.byRank) {
      // Same order as card-by-card hands: lexicographic by (sorted) cards.
      this.hands = this.rankMultisets(new Int32Array(R), config.holeCards)
        .map((counts) => this.representative(counts))
        .sort((a, b) => {
          for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
          return 0;
        });
    } else {
      this.hands = combinations(range(this.deckSize), config.holeCards);
    }
    this.handRanks = this.hands.map((h) => this.rankCounts(h));
    this.handWeights = Float64Array.from(this.hands, (_, h) =>
      this.byRank ? this.handRanks[h].reduce((w, c) => w * choose(config.suits, c), 1) : 1,
    );
    this.totalHands = this.handWeights.reduce((s, w) => s + w, 0);
    this.hands.forEach((h, i) => this.handIndex.set(this.dealKey(h), i));
    this.handsByCard = range(this.deckSize).map(() => []);
    if (!this.byRank) this.hands.forEach((h, i) => h.forEach((c) => this.handsByCard[c].push(i)));
    this.evaluator = new HandEvaluator({
      numRanks: R,
      suits: config.suits,
      handSize: config.holeCards + totalBoardCards(config),
      straights: config.straights,
      flushes: config.flushes,
    });
    this.opponentHandsPerHand = choose(this.deckSize - config.holeCards, config.holeCards);
  }

  get numHands(): number {
    return this.hands.length;
  }

  /** The hand id for a set of real cards. */
  handId(cards: readonly number[]): number {
    const id = this.handIndex.get(this.dealKey(cards));
    if (id === undefined) throw new Error(`Not a hand: ${cards}`);
    return id;
  }

  rankOf(card: number): number {
    return Math.floor(card / this.config.suits);
  }

  suitOf(card: number): number {
    return card % this.config.suits;
  }

  /** Count of each rank among `cards`. */
  rankCounts(cards: readonly number[]): Int32Array {
    const counts = new Int32Array(this.config.ranks.length);
    for (const c of cards) counts[this.rankOf(c)]++;
    return counts;
  }

  /** Key identifying a set of cards: by rank in a by-rank game, otherwise by card. */
  dealKey(cards: readonly number[]): string {
    return this.byRank ? [...cards].map((c) => this.rankOf(c)).sort((a, b) => a - b).join(",") : cardKey(cards);
  }

  /** Label of a card as the solver sees it: by rank only in a by-rank game. */
  cardLabel(card: number): string {
    return this.byRank ? this.config.ranks[this.rankOf(card)] : this.realCardLabel(card);
  }

  /** Label of a real card, with its suit, e.g. "K♥". */
  realCardLabel(card: number): string {
    const rank = this.config.ranks[this.rankOf(card)];
    return this.config.suits > 1 ? rank + SUIT_SYMBOLS[this.suitOf(card)] : rank;
  }

  handLabel(hand: number): string {
    if (this.byRank) return this.handRankLabel(hand);
    return [...this.hands[hand]].reverse().map((c) => this.cardLabel(c)).join(" ");
  }

  /** Rank-only label, e.g. "K" or "KQ": groups hands that differ only by suit. */
  handRankLabel(hand: number): string {
    return [...this.hands[hand]]
      .reverse()
      .map((c) => this.config.ranks[this.rankOf(c)])
      .join("");
  }

  /**
   * Number of real hands of `hand` that don't use any of the `dead` cards
   * (real cards, or representative cards of by-rank hands and boards).
   */
  liveCount(hand: number, dead: readonly number[]): number {
    if (!this.byRank) return this.hands[hand].some((c) => dead.includes(c)) ? 0 : 1;
    const deadCounts = this.rankCounts(dead);
    const counts = this.handRanks[hand];
    let n = 1;
    for (let r = 0; r < counts.length; r++) {
      if (counts[r]) n *= choose(this.config.suits - deadCounts[r], counts[r]);
      if (n === 0) return 0;
    }
    return n;
  }

  /** True if the two hands can't both be dealt. */
  handsOverlap(a: number, b: number): boolean {
    return this.liveCount(b, this.hands[a]) === 0;
  }

  /** True if the hand can't be held alongside `cards`. */
  handTouchesCards(hand: number, cards: readonly number[]): boolean {
    return this.liveCount(hand, cards) === 0;
  }

  /** 1 for hands that can still be held given the `dead` cards, else 0. */
  availabilityMask(dead: readonly number[]): Float64Array {
    return Float64Array.from(this.hands, (_, h) => (this.liveCount(h, dead) > 0 ? 1 : 0));
  }

  /**
   * The possible deals of `n` more board cards after `board`, each listed
   * once (by rank: once per set of ranks, as representative cards that don't
   * repeat a card already on the board).
   */
  dealOptions(board: readonly number[], n: number): number[][] {
    if (!this.byRank) return combinations(range(this.deckSize).filter((c) => !board.includes(c)), n);
    const used = this.rankCounts(board);
    return this.rankMultisets(used, n).map((counts) => {
      const cards: number[] = [];
      counts.forEach((c, r) => {
        for (let k = 0; k < c; k++) cards.push(r * this.config.suits + used[r] + k);
      });
      return cards;
    });
  }

  /**
   * For each hand: how many real deals of `deal` are possible alongside it,
   * given the board so far (1 or 0 unless by rank).
   */
  dealCounts(board: readonly number[], deal: readonly number[]): Float64Array {
    if (!this.byRank) return this.availabilityMask(deal);
    const used = this.rankCounts(board);
    const counts = this.rankCounts(deal);
    return Float64Array.from(this.hands, (_, h) => {
      const mine = this.handRanks[h];
      let n = 1;
      for (let r = 0; r < counts.length && n > 0; r++) {
        if (counts[r]) n *= choose(this.config.suits - used[r] - mine[r], counts[r]);
      }
      return n;
    });
  }

  /** Every way the next `n` board cards could come given the `dead` cards, with how many real deals each stands for. */
  runouts(dead: readonly number[], n: number): Runout[] {
    if (n === 0) return [{ cards: [], weight: 1 }];
    if (!this.byRank) {
      return combinations(range(this.deckSize).filter((c) => !dead.includes(c)), n).map((cards) => ({ cards, weight: 1 }));
    }
    const deadCounts = this.rankCounts(dead);
    return this.rankMultisets(deadCounts, n).map((counts) => {
      let weight = 1;
      counts.forEach((c, r) => (weight *= choose(this.config.suits - deadCounts[r], c)));
      return { cards: this.representative(counts), weight };
    });
  }

  /** Showdown scores of every hand on a complete board (NaN for hands that can't be held with it). */
  scoresOnBoard(board: readonly number[]): Float64Array {
    const key = this.dealKey(board);
    let scores = this.scoreCache.get(key);
    if (!scores) {
      scores = new Float64Array(this.numHands);
      for (let h = 0; h < this.numHands; h++) {
        scores[h] = this.liveCount(h, board) === 0 ? NaN : this.evaluator.score([...this.hands[h], ...board]);
      }
      this.scoreCache.set(key, scores);
    }
    return scores;
  }

  /** All rank-count vectors adding up to n, each rank limited to the copies `used` leaves. */
  private rankMultisets(used: Int32Array, n: number): Int32Array[] {
    const R = this.config.ranks.length;
    const out: Int32Array[] = [];
    const cur = new Int32Array(R);
    const rec = (r: number, left: number) => {
      if (left === 0) {
        out.push(cur.slice());
        return;
      }
      if (r === R) return;
      for (let c = Math.min(left, this.config.suits - used[r]); c >= 0; c--) {
        cur[r] = c;
        rec(r + 1, left - c);
      }
      cur[r] = 0;
    };
    rec(0, n);
    return out.reverse();
  }

  /** Lowest copies of each rank: the stand-in cards for a by-rank hand or runout. */
  private representative(counts: Int32Array): number[] {
    const cards: number[] = [];
    counts.forEach((c, r) => {
      for (let k = 0; k < c; k++) cards.push(r * this.config.suits + k);
    });
    return cards;
  }
}
