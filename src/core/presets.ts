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

export const PRESETS: GameConfig[] = [BROADWAY, LEDUC, KUHN];
