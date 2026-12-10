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

export const PRESETS: GameConfig[] = [LEDUC, KUHN];
