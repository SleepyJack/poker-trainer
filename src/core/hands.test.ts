import { describe, expect, it } from "vitest";
import { HandEvaluator } from "./hands";

describe("HandEvaluator", () => {
  it("ranks Leduc hands: pair beats high card, then higher card wins", () => {
    // 3 ranks (J,Q,K) x 2 suits; card = rank * 2 + suit
    const ev = new HandEvaluator({ numRanks: 3, suits: 2, handSize: 2, straights: false, flushes: false });
    expect(ev.categories.map((c) => c.id)).toEqual(["pair", "high-card"]);
    expect(ev.categories.map((c) => c.count)).toEqual([3, 12]);
    const JJ = ev.score([0, 1]);
    const KQ = ev.score([5, 2]);
    const KJ = ev.score([4, 0]);
    expect(JJ).toBeGreaterThan(KQ);
    expect(KQ).toBeGreaterThan(KJ);
    expect(ev.score([4, 2])).toBe(ev.score([5, 3])); // KQ vs KQ in other suits ties
  });

  it("ranks categories by rarity in the configured deck", () => {
    // 9 ranks x 4 suits, two-card hands: straight flush 32, pair 54, straight 96, flush 112
    const ev = new HandEvaluator({ numRanks: 9, suits: 4, handSize: 2, straights: true, flushes: true });
    expect(ev.categories.map((c) => [c.id, c.count])).toEqual([
      ["straight-flush", 32],
      ["pair", 54],
      ["straight", 96],
      ["flush", 112],
      ["high-card", 336],
    ]);
  });
});
