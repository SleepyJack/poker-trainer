import { describe, expect, it } from "vitest";
import { Game } from "./game";
import { BROADWAY } from "./presets";
import { betOptions, buildTree, DecisionNode } from "./tree";

const street = BROADWAY.streets[0];

describe("bet sizing", () => {
  it("merges sizes that come to the same chips", () => {
    // Pot of 2 (antes): min 1, half pot 1, pot 2.
    expect(betOptions(street, [1, 1], 0, 0, 1)).toEqual([
      [1, "min / ½ pot"],
      [2, "pot"],
    ]);
  });

  it("sizes raises against the pot after calling", () => {
    // P1 bet 1 (committed 2 vs 1). After calling the pot is 4: min raise 1 (the bet size), half pot 2, pot 4.
    expect(betOptions(street, [2, 1], 1, 1, 1)).toEqual([
      [1, "min"],
      [2, "½ pot"],
      [4, "pot"],
    ]);
  });

  it("only ever produces whole chips and caps raises per round", () => {
    const tree = buildTree(new Game(BROADWAY));
    const check = (n: DecisionNode) => {
      for (const a of n.actions) expect(Number.isInteger(a.amount)).toBe(true);
    };
    tree.decisionNodes.forEach(check);
    // After a bet and a raise no further raise is offered.
    const root = tree.root as DecisionNode;
    const afterBet = root.children[1] as DecisionNode;
    const afterRaise = afterBet.children[2] as DecisionNode;
    expect(afterRaise.actions.map((a) => a.code)).toEqual(["f", "c"]);
  });

  it("ranks Broadway hands by rarity", () => {
    const game = new Game(BROADWAY);
    expect(game.evaluator.categories.map((c) => [c.id, c.count])).toEqual([
      ["straight-flush", 16],
      ["flush", 24],
      ["pair", 30],
      ["straight", 48],
      ["high-card", 72],
    ]);
  });
});
