import { describe, expect, it } from "vitest";
import { makeRng } from "../core/cards";
import { Game } from "../core/game";
import { BROADWAY, FLOP, LEDUC } from "../core/presets";
import { DecisionNode } from "../core/tree";
import { CfrSolver, solve } from "../solver/cfr";
import { act, dealBoard, dealHand, newMatch, solverAction } from "./match";
import {
  applicableSteps,
  bluffBreakevenFormula,
  computeTruths,
  Decision,
  evCallFormula,
  oddsGivenFormula,
  rangeFromRankWeights,
} from "./steps";

const game = new Game(LEDUC);
const { solver, strategy } = solve(game, { targetExploitability: 1e-3 });
const tree = solver.tree;
const card = (label: string) => {
  // e.g. "K0" = K of suit 0
  return LEDUC.ranks.indexOf(label[0]) * LEDUC.suits + Number(label[1]);
};

/** Collects decisions reached by solver-vs-solver play. */
function sampleDecisions(n: number): Decision[] {
  const rng = makeRng(3);
  const out: Decision[] = [];
  let match = newMatch();
  while (out.length < n) {
    let hand = dealHand(game, tree, match, rng);
    while (hand.node.kind !== "terminal") {
      if (hand.node.kind === "chance") hand = dealBoard(game, hand);
      else {
        const node: DecisionNode = hand.node;
        out.push({ game, strategy, node, hero: node.player, heroHand: hand.hands[node.player] });
        hand = act(hand, solverAction(strategy, hand, rng));
      }
    }
    match = { ...match, handsPlayed: match.handsPlayed + 1 };
  }
  return out;
}

describe("formulas", () => {
  it("computes the odds given and bluff break-even", () => {
    expect(oddsGivenFormula(2, 0, 2)).toBeCloseTo(1 / 3, 12); // bet 2 into 2: they call 2 to win 4
    expect(oddsGivenFormula(4, 2, 4)).toBeCloseTo(0.2, 12); // raise: they call 2 to win 8
    expect(bluffBreakevenFormula(2, 2)).toBeCloseTo(0.5, 12);
  });
});

describe("steps", () => {
  it("shows the right steps at the first decision of a hand", () => {
    const d: Decision = { game, strategy, node: tree.root as DecisionNode, hero: 0, heroHand: game.handId([card("K0")]) };
    expect(applicableSteps(d)).toEqual(["equityRandom", "oddsGiven", "bluffBreakeven", "evBet"]);
  });

  it("computes equity against a random card by counting", () => {
    // K before the board: ties the other K (the board can't pair either), beats Q and J unless the board pairs them (3 of 4 boards).
    const d: Decision = { game, strategy, node: tree.root as DecisionNode, hero: 0, heroHand: game.handId([card("K0")]) };
    const t = computeTruths(d);
    expect(t.equityRandom.equity).toBeCloseTo((0.5 + 4 * 0.75) / 5, 12);
    expect(t.equityRange).toBeNull();
  });

  it("matches the solver's EV when no more betting is possible", () => {
    // On the last street, calling a raise that can't be re-raised goes straight to showdown,
    // so the simple formula with the true equity must equal the solver's EV.
    const spots = sampleDecisions(3000).filter(
      (d) => d.node.street === 1 && d.node.toCall > 0 && !d.node.actions.some((a) => a.code === "b"),
    );
    expect(spots.length).toBeGreaterThan(5);
    for (const d of spots) {
      const t = computeTruths(d);
      expect(t.solverEvCall!).toBeCloseTo(evCallFormula(t.equityRange!.equity, t.pot, t.toCall), 9);
    }
  });

  it("produces consistent truths across many decisions", () => {
    for (const d of sampleDecisions(300)) {
      const t = computeTruths(d);
      for (const eb of [t.equityRandom, t.equityRange]) {
        if (!eb) continue;
        expect(eb.byRank.reduce((s, r) => s + r.weight, 0)).toBeCloseTo(1, 9);
        expect(eb.equity).toBeGreaterThanOrEqual(0);
        expect(eb.equity).toBeLessThanOrEqual(1);
      }
      for (const b of t.bets) {
        expect(b.foldFrequency).toBeGreaterThanOrEqual(0);
        expect(b.foldFrequency).toBeLessThanOrEqual(1);
      }
    }
  });

  it("turns rank weights into a range", () => {
    const d: Decision = { game, strategy, node: tree.root as DecisionNode, hero: 0, heroHand: game.handId([card("K0")]) };
    const r = rangeFromRankWeights(d, { K: 50, Q: 50, J: 0 });
    expect(r.reduce((s, e) => s + e.weight, 0)).toBeCloseTo(1, 12);
    const k = r.filter((e) => game.handRankLabel(e.hand) === "K");
    expect(k).toHaveLength(1); // the hero holds the other K
    expect(k[0].weight).toBeCloseTo(0.5, 12);
  });
});

describe("steps with several bet sizes (Broadway)", () => {
  // A short solve is enough: these properties hold for any strategy, not just the equilibrium.
  const bgame = new Game(BROADWAY);
  const bsolver = new CfrSolver(bgame);
  bsolver.run(30);
  const bstrategy = bsolver.averageStrategy();

  it("gives each bet size its own numbers", () => {
    const root = bsolver.tree.root as DecisionNode;
    const d: Decision = { game: bgame, strategy: bstrategy, node: root, hero: 0, heroHand: 0 };
    const t = computeTruths(d);
    expect(t.bets.map((b) => b.amount)).toEqual([1, 2]);
    expect(t.bets[0].oddsGiven).toBeCloseTo(1 / 4, 12); // bet 1 into 2: they call 1 to win 3
    expect(t.bets[1].bluffBreakeven).toBeCloseTo(2 / 4, 12);
  });

  for (const [name, cfg] of [["Broadway", BROADWAY], ["Flop hold'em, by rank", FLOP]] as const) {
    it(`matches the solver's EV for calls that end the betting (${name})`, () => {
      const game = cfg === BROADWAY ? bgame : new Game(cfg);
      const solver = cfg === BROADWAY ? bsolver : new CfrSolver(game);
      if (cfg !== BROADWAY) solver.run(30);
      const strategy = cfg === BROADWAY ? bstrategy : solver.averageStrategy();
      let checked = 0;
      for (const node of solver.tree.decisionNodes) {
        if (node.street !== 1 || node.toCall === 0 || node.actions.some((a) => a.code === "b")) continue;
        for (let hand = 0; hand < game.numHands && checked < 200; hand += cfg === BROADWAY ? 3 : 1) {
          if (game.handTouchesCards(hand, node.board)) continue;
          const d: Decision = { game, strategy, node, hero: node.player, heroHand: hand };
          const t = computeTruths(d);
          if (!t.equityRange) continue;
          expect(t.solverEvCall!).toBeCloseTo(evCallFormula(t.equityRange.equity, t.pot, t.toCall), 9);
          checked++;
        }
        if (checked >= 200) break;
      }
      expect(checked).toBeGreaterThan(50);
    });
  }
});
