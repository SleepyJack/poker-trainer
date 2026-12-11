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
  | { status: "loading" }
  | { status: "solving"; progress: SolveStats | null }
  | { status: "ready"; solved: SolvedGame }
  | { status: "error"; message: string };

const cache = new Map<string, SolvedGame>();

/** Presets come solved with the site, one file each, loaded on first use; other games are solved in a worker. */
async function loadPrecomputed(config: GameConfig): Promise<SolvedGame | null> {
  const load = precomputed[config.id];
  if (!load) return null;
  const saved = (await load()).default;
  const game = new Game(config);
  const tree = buildTree(game);
  return { game, tree, strategy: decodeStrategy(saved.strategy, tree, game.numHands), stats: saved.stats };
}

function cached(config: GameConfig): SolvedGame | undefined {
  return cache.get(config.id);
}

const isPrecomputed = (config: GameConfig) => PRESETS.includes(config) && config.id in precomputed;

/** What to show while a game isn't ready yet. */
const pending = (config: GameConfig): SolveState => (isPrecomputed(config) ? { status: "loading" } : { status: "solving", progress: null });

export function useSolvedGame(config: GameConfig): SolveState {
  const [state, setState] = useState<SolveState>(() => {
    const hit = cached(config);
    return hit ? { status: "ready", solved: hit } : pending(config);
  });

  useEffect(() => {
    const hit = cached(config);
    if (hit) {
      setState({ status: "ready", solved: hit });
      return;
    }
    if (isPrecomputed(config)) {
      let cancelled = false;
      setState({ status: "loading" });
      loadPrecomputed(config).then(
        (solved) => {
          if (cancelled || !solved) return;
          cache.set(config.id, solved);
          setState({ status: "ready", solved });
        },
        (e: unknown) => !cancelled && setState({ status: "error", message: `Couldn't load the solution: ${String(e)}` }),
      );
      return () => {
        cancelled = true;
      };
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
    return hit ? { status: "ready", solved: hit } : pending(config);
  }
  return state;
}
