declare module "virtual:solutions" {
  import type { SolveStats } from "./solver/cfr";
  /** A strategy solved at build time and encoded as integers (see build/precomputedSolutions.ts, src/solver/encoding.ts). */
  export interface SavedSolution {
    stats: SolveStats;
    strategy: number[];
  }
  /** A loader for each preset's solution, by preset id; each is split into its own file. */
  const loaders: Record<string, () => Promise<{ default: SavedSolution }>>;
  export default loaders;
}
