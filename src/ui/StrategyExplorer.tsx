import { useState } from "react";
import { reachProbabilities } from "../analysis/spot";
import { DecisionNode, describePath, GameNode, pathFromRoot } from "../core/tree";
import { HandView, pct, SolverCardView } from "./Cards";
import { SolvedGame } from "./useSolvedGame";

const BET_SHADES = ["#e0b062", "#c9873a", "#9c5f1f", "#6e3f10"];

/** Fold, check/call and bet colours; several bet sizes get progressively darker shades. */
function actionColor(node: DecisionNode, i: number): string {
  const code = node.actions[i].code;
  if (code === "f") return "var(--fold)";
  if (code === "c") return "var(--call)";
  const firstBet = node.actions.findIndex((a) => a.code === "b");
  return BET_SHADES[Math.min(i - firstBet, BET_SHADES.length - 1)];
}

/** Walk the public game tree and see what the solver does with every hand. */
export function StrategyExplorer({ solved }: { solved: SolvedGame }) {
  const { game, tree, strategy } = solved;
  const [node, setNode] = useState<GameNode>(tree.root);
  const path = pathFromRoot(node);
  const steps = describePath(game, node);

  return (
    <div className="panel explorer">
      <div className="breadcrumbs">
        <button className="link" onClick={() => setNode(tree.root)}>
          Start
        </button>
        {steps.map((s, i) => (
          <span key={i}>
            {" › "}
            <button className="link" onClick={() => setNode(path[i + 1])}>
              {s}
            </button>
          </span>
        ))}
      </div>

      {node.kind === "terminal" && (
        <p>
          Hand over: {node.folder === null ? "showdown" : `P${node.folder + 1} folded`}. Pot {node.committed[0] + node.committed[1]}.
        </p>
      )}

      {node.kind === "chance" && (
        <>
          <p>Deal the board:</p>
          <div className="cards">
            {node.deals.map((deal, i) => (
              <button key={i} className="card-button" onClick={() => setNode(node.children[i])}>
                {deal.map((c) => (
                  <SolverCardView key={c} game={game} card={c} />
                ))}
              </button>
            ))}
          </div>
        </>
      )}

      {node.kind === "decision" &&
        (() => {
          const A = node.actions.length;
          const sigma = strategy[node.decisionIndex];
          const reach = reachProbabilities(game, node, strategy)[node.player];
          const maxReach = Math.max(...reach);
          const hands = game.hands.map((_, h) => h).filter((h) => game.liveCount(h, node.board) > 0).reverse();
          return (
            <>
              <p>
                <b>P{node.player + 1}</b> to act. Pot {node.committed[0] + node.committed[1]}
                {node.toCall > 0 ? `, ${node.toCall} to call` : ""}.
                {node.board.length > 0 && (
                  <>
                    {" "}
                    Board:{" "}
                    {node.board.map((c) => (
                      <SolverCardView key={c} game={game} card={c} />
                    ))}
                  </>
                )}
              </p>
              <div className="legend">
                {node.actions.map((a, i) => (
                  <button key={i} onClick={() => setNode(node.children[i])}>
                    <span className="swatch" style={{ background: actionColor(node, i) }} /> {a.label} →
                  </button>
                ))}
              </div>
              <table className="strategy">
                <thead>
                  <tr>
                    <th>Hand</th>
                    <th title="How often this player reaches this point with each hand, relative to the most common one">Gets here</th>
                    <th>Strategy</th>
                  </tr>
                </thead>
                <tbody>
                  {hands.map((h) => (
                    <tr key={h} className={reach[h] === 0 ? "unreached" : ""}>
                      <td>
                        <HandView game={game} hand={h} />
                      </td>
                      <td className="muted">{maxReach > 0 ? pct(reach[h] / maxReach) : "–"}</td>
                      <td>
                        <div className="stack">
                          {node.actions.map((a, i) => {
                            const p = sigma[h * A + i];
                            return p > 0.005 ? (
                              <span key={i} style={{ width: `${100 * p}%`, background: actionColor(node, i) }} title={`${a.label}: ${pct(p, 1)}`}>
                                {p >= 0.12 ? pct(p) : ""}
                              </span>
                            ) : null;
                          })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted">Hands the player never reaches this point with are faded; their strategy here doesn't matter.</p>
            </>
          );
        })()}
    </div>
  );
}
