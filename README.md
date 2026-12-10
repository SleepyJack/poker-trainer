# Poker Trainer

Learn poker concepts (pot odds, equity, ranges, bluffing frequencies) on games small enough to reason about by hand, with every answer checked against an exact equilibrium solution.

The starting games are **Leduc hold'em** (6 cards, one private card, one board card, two betting rounds) and **Kuhn poker** (3 cards, no board). Both are solved in the browser in about a second.

## What's in it

- **Quiz**: you're dealt into a spot reached by solver-vs-solver play and pick an action. You get graded by how much EV the choice gives up, with the pot-odds math, your equity against the opponent's range, and the solver's own mix.
- **Strategy**: walk the game tree and see what the solver does with every hand at every point.
- **Rules**: the game's structure, hand rankings with their probabilities, and the solution's game value and exploitability.

## Design

Every game is a `GameConfig` (`src/core/config.ts`): ranks, suits, hole cards, board cards and bet size per street, ante, and whether straights and flushes count. Kuhn and Leduc are just presets (`src/core/presets.ts`).

```
src/core/      config, deck, hand evaluator, public game tree       (no UI)
src/solver/    vectorized CFR+, best response, exploitability
src/analysis/  ranges, equity, pot odds, per-action EV at a spot
src/trainer/   quiz spot generation and grading
src/worker/    runs the solver off the main thread
src/ui/        React front end
```

- **Hand ranking** is by rarity in the configured deck (rarer hands win), so odd decks get sensible rankings automatically.
- **The solver** runs CFR+ on the *public* tree, handling all private hands at once as vectors. Showdowns are O(H log H) with exact card removal for 1- and 2-card hands.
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
