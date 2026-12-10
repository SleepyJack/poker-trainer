import { describe, expect, it } from "vitest";
import { makeRng } from "../core/cards";
import { GameConfig } from "../core/config";
import { Game } from "../core/game";
import { KUHN, LEDUC } from "../core/presets";
import { buildTree, estimateTreeSize, TerminalNode } from "../core/tree";
import { solve } from "./cfr";
import { terminalValues, terminalValuesBruteForce } from "./terminal";

// Reference values computed with OpenSpiel's CFR+ (kuhn_poker, leduc_poker).
const KUHN_VALUE = -1 / 18;
const LEDUC_VALUE = -0.0856;

describe("solver", () => {
  it("solves Kuhn poker to its known value of -1/18", () => {
    const { stats } = solve(new Game(KUHN), { targetExploitability: 1e-4 });
    expect(stats.exploitability).toBeLessThan(1e-4);
    expect(stats.gameValue).toBeCloseTo(KUHN_VALUE, 3);
  });

  it("solves Leduc hold'em to its known value", () => {
    const { stats } = solve(new Game(LEDUC), { targetExploitability: 5e-4 });
    expect(stats.exploitability).toBeLessThan(5e-4);
    expect(stats.gameValue).toBeCloseTo(LEDUC_VALUE, 3);
  });

  it("estimates tree size exactly", () => {
    for (const cfg of [KUHN, LEDUC]) {
      expect(estimateTreeSize(cfg).decisionNodes).toBe(buildTree(new Game(cfg)).decisionNodes.length);
    }
  });
});

describe("terminal values", () => {
  const twoCard: GameConfig = {
    ...LEDUC,
    id: "two-card",
    ranks: ["T", "J", "Q", "K"],
    holeCards: 2,
    streets: [{ boardCards: 0, betSize: 1, maxBets: 1 }, { boardCards: 1, betSize: 1, maxBets: 1 }],
    straights: true,
    flushes: true,
  };
  for (const cfg of [LEDUC, twoCard]) {
    it(`fast showdown and fold values match brute force (${cfg.id})`, () => {
      const game = new Game(cfg);
      const tree = buildTree(game);
      const rng = makeRng(7);
      const terminals: TerminalNode[] = [];
      const walk = (n: typeof tree.root) => {
        if (n.kind === "terminal") terminals.push(n);
        else n.children.forEach(walk);
      };
      walk(tree.root);
      for (const node of terminals.slice(0, 200)) {
        const reach = game.availabilityMask(node.board).map((m) => m * rng());
        for (const i of [0, 1] as const) {
          const fast = terminalValues(game, node, i, reach);
          const slow = terminalValuesBruteForce(game, node, i, reach);
          for (let h = 0; h < game.numHands; h++) {
            if (!game.handTouchesCards(h, node.board)) expect(fast[h]).toBeCloseTo(slow[h], 9);
          }
        }
      }
    });
  }
});
