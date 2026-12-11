declare module "virtual:solutions" {
  import type { SolveStats } from "./solver/cfr";
  /** Strategies for every preset, solved at build time (see build/precomputedSolutions.ts). */
  const solutions: Record<string, { stats: SolveStats; strategy: number[][] }>;
  export default solutions;
}
