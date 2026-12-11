import { describe, expect, it } from "vitest";
import { GameConfig } from "../core/config";
import { Game } from "../core/game";
import { FLOP } from "../core/presets";
import { equityVsRange, uniformRange } from "./spot";

describe("equity by rank", () => {
  // Small enough to enumerate card by card.
  const small: GameConfig = { ...FLOP, id: "small", ranks: ["K", "A"], suits: 3, streets: [{ boardCards: 0, betSize: 1, maxBets: 1 }, { boardCards: 2, betSize: 1, maxBets: 1 }] };

  it("gives the same equity against a random hand as counting every card", () => {
    const byCard = new Game(small, { byRank: false });
    const byRank = new Game(small);
    for (let h = 0; h < byCard.numHands; h++) {
      const cards = byCard.hands[h];
      const r = byRank.handId(cards);
      const a = equityVsRange(byCard, h, [], uniformRange(byCard, h, []));
      const b = equityVsRange(byRank, r, [], uniformRange(byRank, r, []));
      expect(b).toBeCloseTo(a, 12);
    }
  });

  it("counts the real hands behind each range entry", () => {
    const game = new Game(FLOP);
    const aa = game.handId([16, 17]); // two aces
    const range = uniformRange(game, aa, []);
    expect(range.reduce((s, e) => s + e.count, 0)).toBe(153); // C(18, 2)
    expect(range.find((e) => e.label === "AA")!.count).toBe(1);
    expect(range.find((e) => e.label === "KK")!.count).toBe(6);
  });
});
