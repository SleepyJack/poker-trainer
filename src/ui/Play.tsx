import { useEffect, useMemo, useState } from "react";
import { DecisionNode } from "../core/tree";
import { act, dealBoard, dealHand, Hand, handResult, HandResult, Match, matchOver, newMatch, settle, solverAction } from "../trainer/match";
import { Decision, STEPS, StepId } from "../trainer/steps";
import { CardBack, CardView, HandView } from "./Cards";
import { DecisionPanel, DecisionReview, ReviewView } from "./Decision";
import { SolvedGame } from "./useSolvedGame";

const PAUSE_MS = 800;
const STORAGE_KEY = "poker-trainer.steps";

type LogEntry = { kind: "event"; text: string; who?: "hero" | "opponent" } | { kind: "review"; review: DecisionReview };

function loadEnabled(): Set<StepId> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(saved)) return new Set(saved as StepId[]);
  } catch {
    // ignore unreadable settings
  }
  return new Set(STEPS.filter((s) => s.defaultOn).map((s) => s.id));
}

function actionVerb(node: DecisionNode, i: number): string {
  const a = node.actions[i];
  if (a.code === "f") return "fold";
  if (a.code === "c") return node.toCall > 0 ? `call ${a.amount}` : "check";
  return node.toCall > 0 ? `raise ${a.amount - node.toCall}` : `bet ${a.amount}`;
}

export function Play({ solved }: { solved: SolvedGame }) {
  const { game, tree, strategy } = solved;
  const [enabled, setEnabled] = useState<Set<StepId>>(loadEnabled);
  const [match, setMatch] = useState<Match>(() => newMatch());
  const [hand, setHand] = useState<Hand>(() => dealHand(game, tree, match, Math.random));
  const [log, setLog] = useState<LogEntry[]>([]);
  const [result, setResult] = useState<HandResult | null>(null);

  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify([...enabled])), [enabled]);

  const node = hand.node;
  const heroSeat = hand.heroSeat;
  const heroToAct = node.kind === "decision" && node.player === heroSeat;

  // Drive the opponent, the board and the end of the hand, with a short pause between steps.
  useEffect(() => {
    if (node.kind === "terminal") {
      if (!result) {
        const r = handResult(game, hand, node);
        setResult(r);
        setMatch((m) => settle(m, r));
      }
      return;
    }
    if (heroToAct) return;
    const timer = setTimeout(() => {
      if (node.kind === "chance") {
        const next = dealBoard(hand);
        setLog((l) => [...l, { kind: "event", text: `Board: ${next.node.board.slice(node.board.length).map((c) => game.cardLabel(c)).join(" ")}` }]);
        setHand(next);
      } else {
        const a = solverAction(strategy, hand, Math.random);
        const verb = actionVerb(node, a);
        setLog((l) => [...l, { kind: "event", who: "opponent", text: `Opponent ${verb.replace(/^(\w+)/, (w) => (w === "check" ? "checks" : w + "s"))}` }]);
        setHand(act(hand, a));
      }
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [hand, node, heroToAct, result, game, strategy]);

  const decision: Decision | null = useMemo(
    () => (heroToAct ? { game, strategy, node: node as DecisionNode, hero: heroSeat, heroHand: hand.hands[heroSeat] } : null),
    [heroToAct, game, strategy, node, heroSeat, hand.hands],
  );

  const onHeroAct = (i: number, review: DecisionReview) => {
    setLog((l) => [...l, { kind: "review", review }]);
    setHand(act(hand, i));
  };

  const nextHand = (m: Match) => {
    setHand(dealHand(game, tree, m, Math.random));
    setLog([]);
    setResult(null);
  };

  const restart = () => {
    const m = newMatch();
    setMatch(m);
    nextHand(m);
  };

  const pot = node.committed[0] + node.committed[1];
  const boardSlots = game.config.streets.reduce((n, s) => n + s.boardCards, 0);
  const opponentSeat = 1 - heroSeat;
  const over = result && matchOver(game, match);
  // Stacks shown during the hand exclude what's already in the pot.
  const stackNow = (who: 0 | 1) => match.stacks[who] - (result ? 0 : node.committed[who === 0 ? heroSeat : opponentSeat]);

  return (
    <div className="play">
      <details className="panel settings">
        <summary>Training steps ({STEPS.filter((s) => s.required || enabled.has(s.id)).length} of {STEPS.length} on)</summary>
        <div className="toggles">
          {STEPS.map((s) => (
            <label key={s.id} className={s.required ? "muted" : ""}>
              <input
                type="checkbox"
                checked={s.required || enabled.has(s.id)}
                disabled={s.required}
                onChange={(e) =>
                  setEnabled((cur) => {
                    const next = new Set(cur);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    return next;
                  })
                }
              />{" "}
              <span className="step-number">{s.number}</span> {s.title}
            </label>
          ))}
        </div>
        <p className="muted small">Changes apply from your next decision.</p>
      </details>

      <div className="panel table">
        <div className="seat-row">
          <div className="seat">
            <div className="label">
              Opponent · {stackNow(1)} chips {opponentSeat === 0 ? "· acts first" : ""}
            </div>
            <div className="cards">
              {result ? <HandView game={game} hand={hand.hands[opponentSeat]} /> : game.hands[0].map((_, i) => <CardBack key={i} />)}
            </div>
          </div>
          <div className="pot">
            Pot <b>{pot}</b>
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
          <div className="label">
            You · {stackNow(0)} chips {heroSeat === 0 ? "· act first" : ""}
          </div>
          <div className="cards">
            <HandView game={game} hand={hand.hands[heroSeat]} />
          </div>
        </div>
        {node.kind === "decision" && node.toCall > 0 && heroToAct && <div>To call: <b>{node.toCall}</b></div>}
        {!heroToAct && !result && <div className="muted">{node.kind === "chance" ? "Dealing…" : "Opponent is thinking…"}</div>}
      </div>

      {decision && <DecisionPanel key={`${match.handsPlayed}-${node.id}`} decision={decision} enabled={enabled} onAct={onHeroAct} />}

      {result && (
        <div className={`panel result ${result.winner}`}>
          <h2>
            {result.winner === "hero" ? `You win ${result.heroNet}` : result.winner === "opponent" ? `You lose ${-result.heroNet}` : "Split pot"}
            {result.showdown ? ` · ${result.heroHandName} vs. ${result.opponentHandName}` : result.winner === "hero" ? " · opponent folded" : " · you folded"}
          </h2>
          <p className="muted">
            After {match.handsPlayed} hand{match.handsPlayed > 1 ? "s" : ""}: you're {match.stacks[0] >= match.startingStack ? "up" : "down"}{" "}
            {Math.abs(match.stacks[0] - match.startingStack)} chips.
          </p>
          {over ? (
            <>
              <p>{match.stacks[0] < match.stacks[1] ? "You can't cover another hand." : "The opponent can't cover another hand."}</p>
              <button className="primary" onClick={restart}>
                Start again
              </button>
            </>
          ) : (
            <button className="primary" autoFocus onClick={() => nextHand(match)}>
              Next hand
            </button>
          )}
        </div>
      )}

      {log.length > 0 && (
        <div className="panel log">
          <div className="label">This hand</div>
          {log.map((e, i) =>
            e.kind === "event" ? (
              <div key={i} className="log-event">
                {e.text}
              </div>
            ) : (
              <ReviewView key={i} review={e.review} />
            ),
          )}
        </div>
      )}
    </div>
  );
}
