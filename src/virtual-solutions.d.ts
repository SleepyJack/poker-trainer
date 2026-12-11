declare module "virtual:solutions" {
  import type { SolveStats } from "./solver/cfr";
  /** Strategies for every preset, solved at build time and encoded as integers (see build/precomputedSolutions.ts, src/solver/encoding.ts). */
  const solutions: Record<string, { stats: SolveStats; strategy: number[] }>;
  export default solutions;
}
