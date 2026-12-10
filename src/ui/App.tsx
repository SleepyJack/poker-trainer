import { useState } from "react";
import { PRESETS } from "../core/presets";
import { Quiz } from "./Quiz";
import { Rules } from "./Rules";
import { StrategyExplorer } from "./StrategyExplorer";
import { useSolvedGame } from "./useSolvedGame";

type Tab = "quiz" | "strategy" | "rules";

export function App() {
  const [presetId, setPresetId] = useState(PRESETS[0].id);
  const [tab, setTab] = useState<Tab>("quiz");
  const config = PRESETS.find((p) => p.id === presetId)!;
  const state = useSolvedGame(config);

  return (
    <div className="app">
      <header>
        <h1>Poker Trainer</h1>
        <select value={presetId} onChange={(e) => setPresetId(e.target.value)} aria-label="Game">
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <nav>
          {(["quiz", "strategy", "rules"] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
              {t === "quiz" ? "Quiz" : t === "strategy" ? "Strategy" : "Rules"}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {state.status === "solving" && (
          <div className="panel">
            Solving {config.name}…
            {state.progress && (
              <span className="muted">
                {" "}
                {state.progress.iterations} iterations, exploitability {state.progress.exploitability.toFixed(4)} chips/hand
              </span>
            )}
          </div>
        )}
        {state.status === "error" && <div className="panel error">Solver error: {state.message}</div>}
        {state.status === "ready" &&
          (tab === "quiz" ? (
            <Quiz key={config.id} solved={state.solved} />
          ) : tab === "strategy" ? (
            <StrategyExplorer key={config.id} solved={state.solved} />
          ) : (
            <Rules solved={state.solved} />
          ))}
      </main>
    </div>
  );
}
