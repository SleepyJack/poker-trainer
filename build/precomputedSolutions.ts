import type { Plugin } from "vite";
import { Game } from "../src/core/game";
import { PRESETS } from "../src/core/presets";
import { solve } from "../src/solver/cfr";

const MODULE_ID = "virtual:solutions";
const RESOLVED_ID = "\0" + MODULE_ID;

/**
 * Solves every preset game when the site is built (or the dev server starts)
 * and bundles the strategies as the module "virtual:solutions", so the page
 * doesn't have to solve them on load. Generated from the current code on
 * every build, so it can't go stale.
 */
export function precomputedSolutions(): Plugin {
  return {
    name: "precomputed-solutions",
    resolveId(id) {
      return id === MODULE_ID ? RESOLVED_ID : undefined;
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      const solutions: Record<string, unknown> = {};
      for (const config of PRESETS) {
        const start = Date.now();
        const { strategy, stats } = solve(new Game(config));
        // Six decimal places is far more precision than the trainer shows, and keeps the bundle small.
        solutions[config.id] = {
          stats,
          strategy: strategy.map((row) => Array.from(row, (p) => Math.round(p * 1e6) / 1e6)),
        };
        this.info?.(`solved ${config.id} in ${Date.now() - start} ms (exploitability ${stats.exploitability.toFixed(5)})`);
      }
      return `export default ${JSON.stringify(solutions)};`;
    },
  };
}
