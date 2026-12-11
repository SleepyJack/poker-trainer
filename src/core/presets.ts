import { GameConfig } from "./config";

export const KUHN: GameConfig = {
  id: "kuhn",
  name: "Kuhn poker",
  description:
    "Three cards, one each, no board, one betting round with a single bet. The smallest interesting poker game: it already has bluffing and slow-playing.",
  ranks: ["J", "Q", "K"],
  suits: 1,
  holeCards: 1,
  ante: 1,
  streets: [{ boardCards: 0, betSize: 1, maxBets: 1 }],
  straights: false,
  flushes: false,
};

export const LEDUC: GameConfig = {
  id: "leduc",
  name: "Leduc hold'em",
  description:
    "Six cards (J, Q, K in two suits). One private card each, a betting round, one board card, a second betting round. Pairing the board wins; otherwise high card.",
  ranks: ["J", "Q", "K"],
  suits: 2,
  holeCards: 1,
  ante: 1,
  streets: [
    { boardCards: 0, betSize: 2, maxBets: 2 },
    { boardCards: 1, betSize: 4, maxBets: 2 },
  ],
  straights: false,
  flushes: false,
};

export const BROADWAY: GameConfig = {
  id: "broadway",
  name: "Broadway hold'em",
  description:
    "Twenty cards (10 to A in four suits). One private card each, a betting round, one board card, a second betting round. Bets and raises can be min, half pot or pot. Two cards in a row make a straight and two of a suit a flush, ranked by how rare they are in this deck.",
  ranks: ["T", "J", "Q", "K", "A"],
  suits: 4,
  holeCards: 1,
  ante: 1,
  streets: [
    { boardCards: 0, sizes: ["min", 0.5, 1], maxBets: 2 },
    { boardCards: 1, sizes: ["min", 0.5, 1], maxBets: 2 },
  ],
  straights: true,
  flushes: true,
};

export const FLOP: GameConfig = {
  id: "flop",
  name: "Flop hold'em",
  description:
    "Twenty cards (10 to A in four suits). Two private cards each, a betting round, a three-card flop, a second betting round. Your hand is your two cards plus the flop, ranked as in hold'em: pair, two pair, three of a kind, full house, four of a kind. There are no straights or flushes: with only five ranks, five unpaired cards are always 10-J-Q-K-A, and a flush would have to be a royal flush. Bets and raises can be min, half pot or pot.",
  ranks: ["T", "J", "Q", "K", "A"],
  suits: 4,
  holeCards: 2,
  ante: 1,
  streets: [
    { boardCards: 0, sizes: ["min", 0.5, 1], maxBets: 2 },
    { boardCards: 3, sizes: ["min", 0.5, 1], maxBets: 2 },
  ],
  straights: false,
  flushes: false,
};

export const PRESETS: GameConfig[] = [FLOP, BROADWAY, LEDUC, KUHN];
