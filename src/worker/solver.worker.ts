/// <reference lib="webworker" />
import { Game } from "../core/game";
import { solve } from "../solver/cfr";
import { SolveMessage, SolveRequest } from "./protocol";

// Solving runs here so the page stays responsive. The main thread builds the
// same (deterministic) tree from the same config and attaches the strategy.
const post = (msg: SolveMessage) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);

self.onmessage = (event: MessageEvent<SolveRequest>) => {
  try {
    const game = new Game(event.data.config);
    const { strategy, stats } = solve(game, { onProgress: (s) => post({ type: "progress", stats: s }) });
    post({ type: "done", stats, strategy });
  } catch (e) {
    post({ type: "error", message: e instanceof Error ? e.message : String(e) });
  }
};
