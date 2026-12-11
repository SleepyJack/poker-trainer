import { describe, expect, it } from "vitest";
import { makeRng } from "../core/cards";
import { GameConfig } from "../core/config";
import { Game } from "../core/game";
import { FLOP, KUHN, LEDUC } from "../core/presets";
import { buildTree, estimateTreeSize, TerminalNode } from "../core/tree";
import { CfrSolver, solve } from "./cfr";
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

  it("estimates tree size exactly (card by card)", () => {
    for (const cfg of [KUHN, LEDUC]) {
      expect(estimateTreeSize(cfg).decisionNodes).toBe(buildTree(new Game(cfg, { byRank: false })).decisionNodes.length);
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
  const cases: [string, Game][] = [
    ["leduc by card", new Game(LEDUC, { byRank: false })],
    ["leduc by rank", new Game(LEDUC)],
    ["two-card", new Game(twoCard)],
    ["flop by rank", new Game(FLOP)],
  ];
  for (const [name, game] of cases) {
    it(`fast showdown and fold values match brute force (${name})`, () => {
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

describe("solving by rank", () => {
  // Small games with no flushes, so suits never matter: solving by rank must
  // give exactly the same iterates as tracking every card.
  const pairsOnly: GameConfig = {
    id: "pairs-only",
    name: "Pairs only",
    description: "",
    ranks: ["Q", "K", "A"],
    suits: 3,
    holeCards: 2,
    ante: 1,
    streets: [
      { boardCards: 0, sizes: [0.5, 1], maxBets: 1 },
      { boardCards: 1, betSize: 1, maxBets: 1 },
      { boardCards: 1, betSize: 2, maxBets: 1 },
    ],
    straights: false,
    flushes: false,
  };
  // The same game, so the first iterations agree to rounding error. Later ones
  // can drift: a regret that should be exactly 0 comes out as ±1e-16 in one
  // version, and regret matching jumps there. So also check that both converge
  // to the same game value.
  for (const cfg of [LEDUC, pairsOnly]) {
    it(`agrees with card-by-card solving (${cfg.id})`, () => {
      const byCard = new CfrSolver(new Game(cfg, { byRank: false }));
      const byRank = new CfrSolver(new Game(cfg));
      expect(byRank.game.numHands).toBeLessThan(byCard.game.numHands);
      for (let n = 0; n < 2; n++) {
        const a = byCard.stats();
        const b = byRank.stats();
        expect(b.gameValue).toBeCloseTo(a.gameValue, 9);
        expect(b.exploitability).toBeCloseTo(a.exploitability, 9);
        byCard.run(1);
        byRank.run(1);
      }
      const a = solve(byCard.game, { targetExploitability: 1e-3 }).stats;
      const b = solve(byRank.game, { targetExploitability: 1e-3 }).stats;
      expect(Math.abs(a.gameValue - b.gameValue)).toBeLessThan(2e-3);
    }, 60_000);
  }

  it("Flop hold'em has 15 kinds of starting hand and 35 flops", () => {
    const game = new Game(FLOP);
    const tree = buildTree(game);
    expect(game.numHands).toBe(15);
    expect(game.totalHands).toBe(190);
    const flop = tree.decisionNodes.find((n) => n.street === 1)!.parent!;
    expect(flop.kind).toBe("chance");
    if (flop.kind === "chance") {
      expect(flop.deals.length).toBe(35);
      // Every hand's flop counts add up to all the real flops left: C(18, 3).
      for (let h = 0; h < game.numHands; h++) {
        expect(flop.masks.reduce((s, m) => s + m[h], 0)).toBe(816);
      }
    }
  });
});
