import { useMemo, useState } from "react";
import { analyzeSpot, rangeByRank, Spot } from "../analysis/spot";
import { describePath } from "../core/tree";
import { generateSpot, Grade, gradeAnswer } from "../trainer/quiz";
import { CardBack, CardView, chips, HandView, pct } from "./Cards";
import { SolvedGame } from "./useSolvedGame";

interface Score {
  answered: number;
  best: number;
  evLost: number;
}

export function Quiz({ solved }: { solved: SolvedGame }) {
  const { game, tree, strategy } = solved;
  const newSpot = () => generateSpot(game, tree, strategy, Math.random);
  const [spot, setSpot] = useState<Spot>(newSpot);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [score, setScore] = useState<Score>({ answered: 0, best: 0, evLost: 0 });

  const analysis = useMemo(() => analyzeSpot(game, spot, strategy), [game, spot, strategy]);
  const { node, hero } = spot;
  const villain = 1 - hero;
  const pot = node.committed[0] + node.committed[1];
  const history = describePath(game, node).map((step) =>
    step.startsWith(`P${hero + 1} `)
      ? step.replace(/^P\d (\w+)s\b/, "You $1") // "P1 bets 2" -> "You bet 2"
      : step.replace(`P${villain + 1} `, "Opponent "),
  );

  const answer = (a: number) => {
    const g = gradeAnswer(game, spot, strategy, a);
    setGrade(g);
    setScore((s) => ({
      answered: s.answered + 1,
      best: s.best + (g.verdict === "best" ? 1 : 0),
      evLost: s.evLost + g.loss,
    }));
  };

  const next = () => {
    setSpot(newSpot());
    setGrade(null);
  };

  const boardSlots = game.config.streets.reduce((n, s) => n + s.boardCards, 0);

  return (
    <div className="quiz">
      <div className="panel table">
        <div className="seat">
          <div className="label">Opponent ({villain === 0 ? "acts first" : "acts second"})</div>
          <div className="cards">
            {grade ? <HandView game={game} hand={spot.villainHand} /> : game.hands[0].map((_, i) => <CardBack key={i} />)}
          </div>
        </div>
        {boardSlots > 0 && (
          <div className="seat">
            <div className="label">Board</div>
            <div className="cards">
              {node.board.map((c) => (
                <CardView key={c} game={game} card={c} />
              ))}
              {Array.from({ length: boardSlots - node.board.length }, (_, i) => (
                <span key={i} className="card empty" />
              ))}
            </div>
          </div>
        )}
        <div className="seat">
          <div className="label">You ({hero === 0 ? "act first" : "act second"})</div>
          <div className="cards">
            <HandView game={game} hand={spot.heroHand} />
          </div>
        </div>
        <div className="facts">
          <div>
            Pot: <b>{pot}</b> (including antes of {game.config.ante} each)
          </div>
          <div>{history.length ? history.join(" · ") : "You're first to act."}</div>
          {node.toCall > 0 && (
            <div>
              To call: <b>{node.toCall}</b>
            </div>
          )}
        </div>
        <div className="actions">
          {node.actions.map((a, i) => (
            <button
              key={i}
              disabled={!!grade}
              className={grade ? (i === grade.chosen ? "chosen" : i === grade.analysis.bestAction ? "best" : "") : ""}
              onClick={() => answer(i)}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      {!grade && (
        <div className="panel">
          <label>
            <input type="checkbox" checked={showHints} onChange={(e) => setShowHints(e.target.checked)} /> Show hints
          </label>
          {showHints && <Hints analysis={analysis} spot={spot} solved={solved} />}
        </div>
      )}

      {grade && (
        <div className={`panel feedback ${grade.verdict}`}>
          <h2>
            {grade.verdict === "best"
              ? "Best play"
              : grade.verdict === "fine"
                ? `Close: costs ${grade.loss.toFixed(2)} chips`
                : `Mistake: costs ${grade.loss.toFixed(2)} chips`}
          </h2>
          <Explanation grade={grade} spot={spot} />
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th>EV of hand</th>
                <th>vs. best</th>
                <th>Solver plays it</th>
              </tr>
            </thead>
            <tbody>
              {grade.analysis.actions.map((a, i) => (
                <tr key={i} className={i === grade.chosen ? "chosen" : ""}>
                  <td>{a.label}</td>
                  <td>{chips(a.ev)}</td>
                  <td>{chips(a.ev - grade.analysis.actions[grade.analysis.bestAction].ev)}</td>
                  <td>{pct(a.frequency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            EV is your expected net chips for the whole hand, antes included, if both players play the solver's strategy
            from here on.
          </p>
          <Hints analysis={grade.analysis} spot={spot} solved={solved} />
          <button className="primary" onClick={next}>
            Next hand
          </button>
        </div>
      )}

      <div className="panel score muted">
        {score.answered} answered · {score.best} best · {score.evLost.toFixed(2)} chips given up in total
        {!grade && (
          <button className="link" onClick={next}>
            Skip
          </button>
        )}
      </div>
    </div>
  );
}

function Hints({ analysis, spot, solved }: { analysis: Grade["analysis"]; spot: Spot; solved: SolvedGame }) {
  const { potOdds, equity } = analysis;
  const byRank = rangeByRank(solved.game, analysis.range);
  const max = Math.max(...byRank.map((r) => r.weight));
  return (
    <div className="hints">
      <div className="numbers">
        {spot.node.toCall > 0 ? (
          <div>
            Pot odds: call {potOdds.toCall} to win {potOdds.pot} → need <b>{pct(potOdds.requiredEquity, 1)}</b> equity
          </div>
        ) : (
          <div>Nothing to call.</div>
        )}
        <div>
          Your showdown equity vs. their range: <b>{pct(equity, 1)}</b>
        </div>
      </div>
      <div className="label">Opponent's range here (given how they've played and the cards you can see)</div>
      <div className="range">
        {byRank.map((r) => (
          <div key={r.label} className="range-row">
            <span className="range-label">{r.label}</span>
            <span className="bar" style={{ width: `${(70 * r.weight) / max}%` }} />
            <span className="muted">{pct(r.weight)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Explanation({ grade, spot }: { grade: Grade; spot: Spot }) {
  const { potOdds, equity, actions } = grade.analysis;
  const lines: string[] = [];
  if (spot.node.toCall > 0) {
    const enough = equity >= potOdds.requiredEquity;
    lines.push(
      `Calling costs ${potOdds.toCall} to win a pot of ${potOdds.pot}, so you need ${pct(potOdds.requiredEquity, 1)} equity to break even if the hand were checked down. ` +
        `Against their range you have ${pct(equity, 1)}, ${enough ? "which is enough" : "which isn't enough"} on pot odds alone.`,
    );
    const callIdx = spot.node.actions.findIndex((a) => a.code === "c");
    const foldIdx = spot.node.actions.findIndex((a) => a.code === "f");
    const callBetter = actions[callIdx].ev > actions[foldIdx].ev + 0.005;
    if (callBetter !== enough) {
      lines.push(
        callBetter
          ? "Calling is still better than folding: there's more betting to come, and the money you win later (or the bluffs you catch) makes up the difference."
          : "Yet folding is better: there's more betting to come, and calling now often means paying more later or folding the best hand to a bet.",
      );
    }
  }
  const mixed = actions.filter((a) => a.frequency > 0.1).length > 1;
  if (mixed) {
    lines.push(
      "The solver mixes between actions here. At equilibrium, actions it mixes between are worth the same; the mix is what keeps the opponent from exploiting you.",
    );
  }
  return (
    <>
      {lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
    </>
  );
}
