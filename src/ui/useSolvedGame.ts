import { useEffect, useState } from "react";
import { GameConfig } from "../core/config";
import { Game } from "../core/game";
import { buildTree, Tree } from "../core/tree";
import { SolveStats, Strategy } from "../solver/cfr";
import { SolveMessage } from "../worker/protocol";

export interface SolvedGame {
  game: Game;
  tree: Tree;
  strategy: Strategy;
  stats: SolveStats;
}

export type SolveState =
  | { status: "solving"; progress: SolveStats | null }
  | { status: "ready"; solved: SolvedGame }
  | { status: "error"; message: string };

const cache = new Map<string, SolvedGame>();

export function useSolvedGame(config: GameConfig): SolveState {
  const [state, setState] = useState<SolveState>(() => {
    const hit = cache.get(config.id);
    return hit ? { status: "ready", solved: hit } : { status: "solving", progress: null };
  });

  useEffect(() => {
    const hit = cache.get(config.id);
    if (hit) {
      setState({ status: "ready", solved: hit });
      return;
    }
    setState({ status: "solving", progress: null });
    const worker = new Worker(new URL("../worker/solver.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<SolveMessage>) => {
      const msg = event.data;
      if (msg.type === "progress") setState({ status: "solving", progress: msg.stats });
      else if (msg.type === "error") setState({ status: "error", message: msg.message });
      else {
        const game = new Game(config);
        const solved = { game, tree: buildTree(game), strategy: msg.strategy, stats: msg.stats };
        cache.set(config.id, solved);
        setState({ status: "ready", solved });
        worker.terminate();
      }
    };
    worker.postMessage({ type: "solve", config });
    return () => worker.terminate();
  }, [config]);

  return state;
}
