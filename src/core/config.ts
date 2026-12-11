/**
 * A game is described entirely by data. Kuhn, Leduc and custom variants are
 * all just GameConfig values; everything else (tree, solver, trainer) is
 * derived from one of these.
 */

/**
 * A bet size: "min" (a bet of one ante, or a raise by the size of the bet
 * being faced), or a fraction of the pot after calling (0.5 = half pot).
 */
export type BetSize = "min" | number;

export interface StreetConfig {
  /** Board cards dealt face up at the start of this street (0 for the first, pre-board street). */
  boardCards: number;
  /** Fixed size of every bet or raise on this street (fixed-limit betting). Ignored if `sizes` is set. */
  betSize?: number;
  /** A choice of bet and raise sizes on this street. */
  sizes?: BetSize[];
  /** Maximum number of bets on this street, counting the opening bet (1 = bet only, 2 = bet + one raise). */
  maxBets: number;
}

export interface GameConfig {
  id: string;
  name: string;
  description: string;
  /** Rank labels, lowest first. */
  ranks: string[];
  /** Number of suits; also the number of copies of each rank. */
  suits: number;
  /** Private cards per player. */
  holeCards: 1 | 2;
  /** Chips each player puts in before any cards are dealt. */
  ante: number;
  streets: StreetConfig[];
  /** Whether consecutive ranks form a straight. */
  straights: boolean;
  /** Whether same-suit cards form a flush. */
  flushes: boolean;
}

export const MAX_SUITS = 4;
export const MAX_HAND_CARDS = 5;

export function totalBoardCards(config: GameConfig): number {
  return config.streets.reduce((sum, s) => sum + s.boardCards, 0);
}

/** Returns a list of problems; empty means the config is usable. */
export function validateConfig(config: GameConfig): string[] {
  const errors: string[] = [];
  if (config.ranks.length < 2) errors.push("Need at least 2 ranks.");
  if (new Set(config.ranks).size !== config.ranks.length) errors.push("Rank labels must be unique.");
  if (!Number.isInteger(config.suits) || config.suits < 1 || config.suits > MAX_SUITS) {
    errors.push(`Suits must be between 1 and ${MAX_SUITS}.`);
  }
  if (config.holeCards !== 1 && config.holeCards !== 2) errors.push("Hole cards must be 1 or 2.");
  if (!(config.ante > 0)) errors.push("Ante must be positive.");
  if (config.streets.length < 1) errors.push("Need at least one street.");
  config.streets.forEach((s, i) => {
    if (!Number.isInteger(s.boardCards) || s.boardCards < 0) errors.push(`Street ${i + 1}: board cards must be 0 or more.`);
    if (s.sizes) {
      if (!s.sizes.length || s.sizes.some((x) => x !== "min" && !(x > 0))) {
        errors.push(`Street ${i + 1}: sizes must be "min" or positive pot fractions.`);
      }
    } else if (!((s.betSize ?? 0) > 0)) errors.push(`Street ${i + 1}: bet size must be positive.`);
    if (!Number.isInteger(s.maxBets) || s.maxBets < 0) errors.push(`Street ${i + 1}: max bets must be 0 or more.`);
  });
  const deck = config.ranks.length * config.suits;
  const used = 2 * config.holeCards + totalBoardCards(config);
  if (used > deck) errors.push(`The deck has ${deck} cards but a hand needs ${used}.`);
  if (config.holeCards + totalBoardCards(config) > MAX_HAND_CARDS) {
    errors.push(`A player's hole cards plus the board can be at most ${MAX_HAND_CARDS} cards.`);
  }
  return errors;
}
