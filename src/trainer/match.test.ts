import { describe, expect, it } from "vitest";
import { makeRng } from "../core/cards";
import { Game } from "../core/game";
import { FLOP, KUHN, LEDUC } from "../core/presets";
import { solve } from "../solver/cfr";
import { buildTree } from "../core/tree";
import { act, dealBoard, dealHand, handResult, matchOver, maxRisk, newMatch, settle, solverAction } from "./match";

describe("match", () => {
  it("knows the most a Leduc hand can cost", () => {
    expect(maxRisk(buildTree(new Game(LEDUC)))).toBe(13);
    expect(maxRisk(buildTree(new Game(KUHN)))).toBe(2);
  });

  for (const cfg of [KUHN, LEDUC, FLOP]) {
    it(`plays full hands, conserving chips and alternating seats (${cfg.id})`, () => {
      const game = new Game(cfg);
      const { solver, strategy } = solve(game, { targetExploitability: 1e-3, maxIterations: cfg === FLOP ? 20 : 1000 });
      const rng = makeRng(11);
      let match = newMatch(1000);
      for (let i = 0; i < 200; i++) {
        let hand = dealHand(game, solver.tree, match, rng);
        expect(hand.heroSeat).toBe(i % 2);
        while (hand.node.kind !== "terminal") {
          hand = hand.node.kind === "chance" ? dealBoard(game, hand) : act(hand, solverAction(strategy, hand, rng));
        }
        const result = handResult(game, hand, hand.node);
        expect(Math.abs(result.heroNet)).toBeLessThanOrEqual(maxRisk(solver.tree));
        match = settle(match, result);
        expect(match.stacks[0] + match.stacks[1]).toBe(2000);
      }
      expect(match.handsPlayed).toBe(200);
      expect(matchOver(solver.tree, { ...match, stacks: [maxRisk(solver.tree) - 1, 0] })).toBe(true);
    });
  }
});
