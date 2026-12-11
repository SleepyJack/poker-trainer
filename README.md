# Poker Trainer

Learn poker concepts (pot odds, equity, ranges, bluffing frequencies) on games small enough to reason about by hand, with every answer checked against an exact equilibrium solution.

The default game is **Flop hold'em**: 20 cards (T–A in four suits), two private cards each, a three-card flop, and two betting rounds (before and after the flop) with three bet sizes (min, ½ pot, pot). Hands rank as in hold'em: pair, two pair, three of a kind, full house, four of a kind. There are no straights or flushes, because with five ranks five unpaired cards are always T-J-Q-K-A and a flush could only be a royal flush. It was chosen by measuring how closely small games play like Texas hold'em (see [research/](research/README.md)): it comes close on equity spread, typical matchups, what wins at showdown and the value of pocket pairs, while staying small enough to solve exactly.

Also included: **Broadway hold'em** (one private card, one board card, straights and flushes ranked by rarity), **Leduc hold'em** (6 cards, fixed bets) and **Kuhn poker** (3 cards, no board). All are solved when the site is built, so a game starts as soon as its solution has downloaded.

## What's in it

- **Play**: heads-up hands against the solver, with chip stacks and alternating positions. Before each of your actions you can go through training steps (equity, the opponent's range, pot odds, odds you'd give, bluff break-even, call-or-fold on pot odds, EV of calling, EV of betting), entering your estimate before the true value is revealed. You can carry your own estimates into later steps to see where they lead. Each step can be switched on or off; the action itself is always compared with the solver. When there are several bet sizes you pick one with a slider on the table; it unlocks at the first step that depends on the size (odds you'd give, bluff break-even, EV of betting) and those steps use your choice. A hand-ranking table highlights your hand once the board is dealt.
- **Strategy**: walk the game tree and see what the solver does with every hand at every point.
- **Rules**: the game's structure, hand rankings with their probabilities, and the solution's game value and exploitability.

## Design

Every game is a `GameConfig` (`src/core/config.ts`): ranks, suits, hole cards, board cards and bet sizes per street (a fixed size, or a list of `"min"` and pot fractions), ante, and whether straights and flushes count. Every game on the site is just a preset (`src/core/presets.ts`).

```
src/core/      config, deck, hand evaluator, public game tree       (no UI)
src/solver/    vectorized CFR+, best response, exploitability
src/analysis/  ranges, equity, pot odds, per-action EV at a spot
src/trainer/   heads-up play (match.ts) and the training steps (steps.ts)
src/worker/    runs the solver off the main thread (for games that aren't presets)
build/         Vite plugin that solves the presets at build time
src/ui/        React front end
research/      script that scores small games for how much they play like hold'em
```

- **Hand ranking** is by rarity in the configured deck (rarer hands win), so odd decks get sensible rankings automatically.
- **The solver** runs CFR+ on the *public* tree, handling all private hands at once as vectors. Showdowns are O(H log H) with exact card removal for 1- and 2-card hands.
- **Solving by rank**: in a game without flushes, suits can never affect a result, so `Game` treats hands and boards by rank (`byRank`). A hand like "KQ" stands for all 16 real KQ hands, and card removal becomes counting the copies of each rank still unseen. This is exact and much smaller: Flop hold'em has 15 kinds of starting hand and 35 flops instead of 190 hands and 1,140 flops. Leduc and Kuhn use it too. Play still deals real cards, with suits, and maps them to the solver's hands.
- **Precomputed presets**: `build/precomputedSolutions.ts` solves every preset during `npm run build` (and when the dev server starts) and bundles the strategies, so they always match the current code and nothing generated is committed. Each preset's solution is its own file, downloaded when that game is first opened (Flop hold'em about 710 KB gzipped, Broadway 370 KB). Solutions are cached in `node_modules/.cache/poker-trainer`, keyed by a hash of the solver code, so only the first build after a change pays for solving (about 100 s for Flop hold'em and 35 s for Broadway). Strategies ship as probabilities in thousandths; the rounding raises exploitability from about 0.001 to 0.0015–0.002 chips per hand.
- **Bet sizes**: pot fractions are measured against the pot after calling, which heads-up is always an even number of chips, so ½ pot is always whole. The minimum bet is the ante and the minimum raise is the last bet or raise; sizes that come to the same amount are merged (for example "min / ½ pot" on the first bet).
- **Correctness**: tests check that Kuhn solves to its known value of −1/18 and Leduc to −0.0856, both matching OpenSpiel's CFR+; that the fast showdown code matches a brute-force version; and that solving by rank gives the same game as tracking every card (identical early iterations, the same converged value, the same equities).

## Development

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests
npm run build    # type-check and build to dist/
```

## Deployment

`.github/workflows/deploy.yml` runs the tests and deploys `dist/` to GitHub Pages on every push to `main`. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. Pages on a private repository needs a paid GitHub plan; otherwise make the repository public first.
