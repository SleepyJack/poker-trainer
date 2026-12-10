import { describe, expect, it } from "vitest";
import { makeRng } from "../core/cards";
import { Game } from "../core/game";
import { LEDUC } from "../core/presets";
import { solve } from "../solver/cfr";
import { analyzeSpot, potOdds } from "../analysis/spot";
import { generateSpot, gradeAnswer } from "./quiz";

describe("quiz", () => {
  const game = new Game(LEDUC);
  const { solver, strategy } = solve(game, { targetExploitability: 1e-3 });

  it("generates valid spots and grades them consistently", () => {
    const rng = makeRng(1);
    for (let n = 0; n < 50; n++) {
      const spot = generateSpot(game, solver.tree, strategy, rng);
      expect(spot.node.player).toBe(spot.hero);
      expect(game.handTouchesCards(spot.heroHand, spot.node.board)).toBe(false);
      const a = analyzeSpot(game, spot, strategy);
      expect(a.range.reduce((s, e) => s + e.weight, 0)).toBeCloseTo(1, 9);
      expect(a.equity).toBeGreaterThanOrEqual(0);
      expect(a.equity).toBeLessThanOrEqual(1);
      // At equilibrium, any action played often should be close to the best EV.
      for (const act of a.actions) {
        if (act.frequency > 0.2) expect(a.actions[a.bestAction].ev - act.ev).toBeLessThan(0.05);
      }
      expect(gradeAnswer(game, spot, strategy, a.bestAction).verdict).toBe("best");
    }
  });

  it("computes pot odds", () => {
    const rng = makeRng(2);
    let spot = generateSpot(game, solver.tree, strategy, rng, { facingBetBias: 1 });
    while (spot.node.toCall === 0) spot = generateSpot(game, solver.tree, strategy, rng, { facingBetBias: 1 });
    const po = potOdds(spot.node);
    expect(po.requiredEquity).toBeCloseTo(po.toCall / (po.pot + po.toCall), 12);
  });
});
