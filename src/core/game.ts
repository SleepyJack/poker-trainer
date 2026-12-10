import { cardKey, choose, combinations, range, SUIT_SYMBOLS } from "./cards";
import { GameConfig, totalBoardCards, validateConfig } from "./config";
import { HandEvaluator } from "./hands";

/**
 * Everything derived from a GameConfig that doesn't depend on betting:
 * the deck, the list of possible private hands, and hand evaluation.
 */
export class Game {
  readonly config: GameConfig;
  readonly deckSize: number;
  /** Every possible private hand (sorted card arrays). Index = hand id. */
  readonly hands: number[][];
  /** For each card, the ids of hands containing it. */
  readonly handsByCard: number[][];
  readonly evaluator: HandEvaluator;
  /** Number of opponent hands compatible with any one hand (before the board). */
  readonly opponentHandsPerHand: number;
  private readonly handIndex = new Map<string, number>();
  private readonly scoreCache = new Map<string, Float64Array>();

  constructor(config: GameConfig) {
    const errors = validateConfig(config);
    if (errors.length) throw new Error(`Invalid game config: ${errors.join(" ")}`);
    this.config = config;
    this.deckSize = config.ranks.length * config.suits;
    this.hands = combinations(range(this.deckSize), config.holeCards);
    this.hands.forEach((h, i) => this.handIndex.set(cardKey(h), i));
    this.handsByCard = range(this.deckSize).map(() => []);
    this.hands.forEach((h, i) => h.forEach((c) => this.handsByCard[c].push(i)));
    this.evaluator = new HandEvaluator({
      numRanks: config.ranks.length,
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

  handId(cards: readonly number[]): number {
    const id = this.handIndex.get(cardKey(cards));
    if (id === undefined) throw new Error(`Not a hand: ${cards}`);
    return id;
  }

  rankOf(card: number): number {
    return Math.floor(card / this.config.suits);
  }

  suitOf(card: number): number {
    return card % this.config.suits;
  }

  cardLabel(card: number): string {
    const rank = this.config.ranks[this.rankOf(card)];
    return this.config.suits > 1 ? rank + SUIT_SYMBOLS[this.suitOf(card)] : rank;
  }

  handLabel(hand: number): string {
    return [...this.hands[hand]].reverse().map((c) => this.cardLabel(c)).join(" ");
  }

  /** Rank-only label, e.g. "K" or "KQ": groups hands that differ only by suit. */
  handRankLabel(hand: number): string {
    return [...this.hands[hand]]
      .reverse()
      .map((c) => this.config.ranks[this.rankOf(c)])
      .join("");
  }

  handsOverlap(a: number, b: number): boolean {
    return this.hands[a].some((c) => this.hands[b].includes(c));
  }

  handTouchesCards(hand: number, cards: readonly number[]): boolean {
    return this.hands[hand].some((c) => cards.includes(c));
  }

  /** 1 for hands not using any of `cards`, else 0. */
  availabilityMask(cards: readonly number[]): Float64Array {
    const mask = new Float64Array(this.numHands).fill(1);
    for (const c of cards) for (const h of this.handsByCard[c]) mask[h] = 0;
    return mask;
  }

  /** Showdown scores of every hand on a complete board (NaN for hands that use a board card). */
  scoresOnBoard(board: readonly number[]): Float64Array {
    const key = cardKey(board);
    let scores = this.scoreCache.get(key);
    if (!scores) {
      scores = new Float64Array(this.numHands);
      for (let h = 0; h < this.numHands; h++) {
        scores[h] = this.handTouchesCards(h, board) ? NaN : this.evaluator.score([...this.hands[h], ...board]);
      }
      this.scoreCache.set(key, scores);
    }
    return scores;
  }
}
