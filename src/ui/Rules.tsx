import { pct } from "./Cards";
import { SolvedGame } from "./useSolvedGame";

export function Rules({ solved }: { solved: SolvedGame }) {
  const { game, tree, stats } = solved;
  const cfg = game.config;
  return (
    <div className="panel rules">
      <h2>{cfg.name}</h2>
      <p>{cfg.description}</p>
      <ul>
        <li>
          Deck: {cfg.ranks.join(", ")} × {cfg.suits} suit{cfg.suits > 1 ? "s" : ""} ({game.deckSize} cards).
        </li>
        <li>
          Each player antes {cfg.ante} and gets {cfg.holeCards} private card{cfg.holeCards > 1 ? "s" : ""}.
        </li>
        {cfg.streets.map((s, i) => (
          <li key={i}>
            Round {i + 1}: {s.boardCards > 0 ? `${s.boardCards} board card${s.boardCards > 1 ? "s" : ""} dealt, then b` : "B"}
            etting with {s.sizes ? `bets and raises of ${s.sizes.map((x) => (x === "min" ? "min" : x === 0.5 ? "½ pot" : x === 1 ? "pot" : `${x}× pot`)).join(", ")}` : `bets of ${s.betSize}`}
            {s.maxBets > 1 ? `, at most ${s.maxBets} bets (a bet and ${s.maxBets - 1} raise${s.maxBets > 2 ? "s" : ""})` : ", no raises"}.
          </li>
        ))}
        <li>Player 1 acts first in every round.</li>
        {cfg.streets.some((s) => s.sizes) && (
          <li>
            A min bet is {cfg.ante} chip{cfg.ante > 1 ? "s" : ""}; a min raise matches the size of the bet or raise before it. Pot-sized bets are measured
            against the pot after calling. Sizes that come to the same number of chips are merged.
          </li>
        )}
      </ul>
      <h3>Hand rankings</h3>
      <p className="muted">Your hand is your private card{cfg.holeCards > 1 ? "s" : ""} plus the board. Rarer hands rank higher.</p>
      <table>
        <thead>
          <tr>
            <th>Hand</th>
            <th>Combinations</th>
            <th>Probability</th>
          </tr>
        </thead>
        <tbody>
          {game.evaluator.categories.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>{c.count}</td>
              <td>{pct(c.probability, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Solution</h3>
      <ul>
        <li>
          {tree.decisionNodes.length} public decision points × {game.numHands} possible hands
          {game.byRank ? " (by rank: suits never matter in this game, so the solver treats hands like KQ as one)" : ""}.
        </li>
        <li>Solved with {stats.iterations} iterations of CFR+.</li>
        <li>
          Value of the game to Player 1: {stats.gameValue.toFixed(4)} chips per hand
          {stats.gameValue < 0 ? " (Player 2 has the edge from acting last)" : ""}.
        </li>
        <li>Exploitability: {stats.exploitability.toFixed(5)} chips per hand (how much a perfect opponent could gain).</li>
      </ul>
    </div>
  );
}
