# Poker Trainer

Learn poker concepts (pot odds, equity, ranges, bluffing frequencies) on games small enough to reason about by hand, with every answer checked against an exact equilibrium solution.

The starting games are **Leduc hold'em** (6 cards, one private card, one board card, two betting rounds) and **Kuhn poker** (3 cards, no board). Both are solved when the site is built, so the page starts instantly.

## What's in it

- **Play**: heads-up hands against the solver, with chip stacks and alternating positions. Before each of your actions you can go through training steps (equity, the opponent's range, pot odds, odds you'd give, bluff break-even, call-or-fold on pot odds, EV of calling, EV of betting), entering your estimate before the true value is revealed. You can carry your own estimates into later steps to see where they lead. Each step can be switched on or off; the action itself is always compared with the solver.
- **Strategy**: walk the game tree and see what the solver does with every hand at every point.
- **Rules**: the game's structure, hand rankings with their probabilities, and the solution's game value and exploitability.

## Design

Every game is a `GameConfig` (`src/core/config.ts`): ranks, suits, hole cards, board cards and bet size per street, ante, and whether straights and flushes count. Kuhn and Leduc are just presets (`src/core/presets.ts`).

```
src/core/      config, deck, hand evaluator, public game tree       (no UI)
src/solver/    vectorized CFR+, best response, exploitability
src/analysis/  ranges, equity, pot odds, per-action EV at a spot
src/trainer/   heads-up play (match.ts) and the training steps (steps.ts)
src/worker/    runs the solver off the main thread (for games that aren't presets)
build/         Vite plugin that solves the presets at build time
src/ui/        React front end
```

- **Hand ranking** is by rarity in the configured deck (rarer hands win), so odd decks get sensible rankings automatically.
- **The solver** runs CFR+ on the *public* tree, handling all private hands at once as vectors. Showdowns are O(H log H) with exact card removal for 1- and 2-card hands.
- **Precomputed presets**: `build/precomputedSolutions.ts` solves every preset during `npm run build` (and when the dev server starts) and bundles the strategies, so they always match the current code and nothing generated is committed.
- **Correctness**: tests check that Kuhn solves to its known value of −1/18 and Leduc to −0.0856, both matching OpenSpiel's CFR+, and that the fast showdown code matches a brute-force version.

## Development

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests
npm run build    # type-check and build to dist/
```

## Deployment

`.github/workflows/deploy.yml` runs the tests and deploys `dist/` to GitHub Pages on every push to `main`. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. Pages on a private repository needs a paid GitHub plan; otherwise make the repository public first.
