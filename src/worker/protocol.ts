import { GameConfig } from "../core/config";
import { SolveStats } from "../solver/cfr";

export type SolveRequest = { type: "solve"; config: GameConfig };

export type SolveMessage =
  | { type: "progress"; stats: SolveStats }
  | { type: "done"; stats: SolveStats; strategy: Float64Array[] }
  | { type: "error"; message: string };
