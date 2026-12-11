import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { GameConfig } from "../src/core/config";
import { Game } from "../src/core/game";
import { PRESETS } from "../src/core/presets";
import { evaluateStrategy, solve } from "../src/solver/cfr";
import { decodeStrategy, encodeStrategy } from "../src/solver/encoding";

const MODULE_ID = "virtual:solutions";
const RESOLVED_ID = "\0" + MODULE_ID;
/** One module per preset, "virtual:solutions/<id>", so each loads only when its game is opened. */
const PRESET_PREFIX = MODULE_ID + "/";
const ROOT = join(import.meta.dirname, "..");
const CACHE_DIR = join(ROOT, "node_modules", ".cache", "poker-trainer");

/** Solver accuracy per preset, in chips per hand; bigger games get a looser target to keep builds quick. */
const TARGET: Record<string, number> = { broadway: 0.001, flop: 0.001 };

/** Hash of everything a solution depends on: the solver and game code, and the config. */
function sourceHash(config: object): string {
  const hash = createHash("sha256");
  for (const dir of ["src/core", "src/solver", "build"]) {
    for (const f of readdirSync(join(ROOT, dir)).sort()) {
      if (f.endsWith(".ts") && !f.endsWith(".test.ts")) hash.update(f).update(readFileSync(join(ROOT, dir, f)));
    }
  }
  return hash.update(JSON.stringify(config)).digest("hex").slice(0, 16);
}

/** The solution for one preset: from the disk cache, or solved now. */
function solutionFor(config: GameConfig, log: (msg: string) => void): unknown {
  const cacheFile = join(CACHE_DIR, `${config.id}-${sourceHash(config)}.json`);
  if (existsSync(cacheFile)) {
    log(`${config.id}: using cached solution`);
    return JSON.parse(readFileSync(cacheFile, "utf8"));
  }
  const start = Date.now();
  const game = new Game(config);
  const { solver, strategy, stats } = solve(game, { targetExploitability: TARGET[config.id], checkEvery: 250 });
  const tree = solver.tree;
  const encoded = encodeStrategy(game, tree, strategy);
  // Report the accuracy of what's actually shipped, after rounding.
  const shipped = { ...stats, ...evaluateStrategy(game, tree, decodeStrategy(encoded, tree, game.numHands)) };
  const solution = { stats: shipped, strategy: encoded };
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(solution));
  log(
    `${config.id}: solved in ${Date.now() - start} ms, ${stats.iterations} iterations, ` +
      `exploitability ${stats.exploitability.toFixed(5)} (${shipped.exploitability.toFixed(5)} after encoding)`,
  );
  return solution;
}

/**
 * Solves every preset when the site is built (or the dev server starts) and
 * bundles the strategies, so the page doesn't have to solve them on load.
 * "virtual:solutions" exports a loader per preset id; each loader imports
 * "virtual:solutions/<id>", which Vite splits into its own file, so a visitor
 * only downloads the games they open. Results are cached on disk under
 * node_modules/.cache, keyed on the code they depend on, so they never go
 * stale and the dev server only re-solves after a relevant change.
 */
export function precomputedSolutions(): Plugin {
  return {
    name: "precomputed-solutions",
    resolveId(id) {
      if (id === MODULE_ID) return RESOLVED_ID;
      if (id.startsWith(PRESET_PREFIX)) return "\0" + id;
      return undefined;
    },
    load(id) {
      if (id === RESOLVED_ID) {
        const loaders = PRESETS.map((c) => `${JSON.stringify(c.id)}: () => import(${JSON.stringify(PRESET_PREFIX + c.id)})`);
        return `export default { ${loaders.join(", ")} };`;
      }
      if (!id.startsWith("\0" + PRESET_PREFIX)) return undefined;
      const config = PRESETS.find((c) => c.id === id.slice(1 + PRESET_PREFIX.length));
      if (!config) throw new Error(`No preset for ${id}`);
      return `export default ${JSON.stringify(solutionFor(config, (msg) => this.info(msg)))};`;
    },
  };
}
