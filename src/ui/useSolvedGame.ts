import { useEffect, useState } from "react";
import { GameConfig } from "../core/config";
import { Game } from "../core/game";
import { buildTree, Tree } from "../core/tree";
import { SolveStats, Strategy } from "../solver/cfr";
import { SolveMessage } from "../worker/protocol";
import { PRESETS } from "../core/presets";
import precomputed from "virtual:solutions";
import { decodeStrategy } from "../solver/encoding";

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

/** Presets come solved with the site; other games are solved in a worker. */
function precomputedSolution(config: GameConfig): SolvedGame | null {
  const saved = precomputed[config.id];
  if (!saved || !PRESETS.includes(config)) return null;
  const game = new Game(config);
  const tree = buildTree(game);
  return { game, tree, strategy: decodeStrategy(saved.strategy, tree, game.numHands), stats: saved.stats };
}

function cached(config: GameConfig): SolvedGame | undefined {
  if (!cache.has(config.id)) {
    const solved = precomputedSolution(config);
    if (solved) cache.set(config.id, solved);
  }
  return cache.get(config.id);
}

export function useSolvedGame(config: GameConfig): SolveState {
  const [state, setState] = useState<SolveState>(() => {
    const hit = cached(config);
    return hit ? { status: "ready", solved: hit } : { status: "solving", progress: null };
  });

  useEffect(() => {
    const hit = cached(config);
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

  // Right after the config changes, `state` can still hold the previous game
  // until the effect above runs. Never hand that to the views.
  if (state.status === "ready" && state.solved.game.config !== config) {
    const hit = cached(config);
    return hit ? { status: "ready", solved: hit } : { status: "solving", progress: null };
  }
  return state;
}
