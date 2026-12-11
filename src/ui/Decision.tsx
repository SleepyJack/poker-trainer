import { ReactNode, useMemo, useState } from "react";
import {
  applicableSteps,
  compareWithSolver,
  computeTruths,
  Decision,
  equityBreakdown,
  EquityBreakdown,
  evBetFormula,
  evCallFormula,
  possibleRanks,
  rangeFromRankWeights,
  StepId,
  stepInfo,
  Truths,
} from "../trainer/steps";
import { ActionAnalysis } from "../analysis/spot";
import { chips, pct } from "./Cards";

/** What the player did at one decision, for the hand log. */
export interface DecisionReview {
  label: string;
  verdict: "agree" | "sometimes" | "differ";
  actions: ActionAnalysis[];
  chosen: number;
  /** Solver EV of the chosen action minus the best action's, in chips. */
  evGap: number;
}

type Answers = Partial<{
  equityRandom: number;
  range: Record<string, number>;
  equityRange: number;
  potOdds: number;
  oddsGiven: number;
  bluffBreakeven: number;
  callOnPotOdds: "call" | "fold";
  evCall: number;
  evBet: { fold: number; ev: number };
}>;

type Carry = "mine" | "solver";

interface Props {
  decision: Decision;
  enabled: ReadonlySet<StepId>;
  onAct: (actionIndex: number, review: DecisionReview) => void;
}

/** Walks the player through the enabled training steps, then takes their action. */
export function DecisionPanel({ decision, enabled, onAct }: Props) {
  const truths = useMemo(() => computeTruths(decision), [decision]);
  const steps = useMemo(() => applicableSteps(decision, enabled), [decision, enabled]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [carry, setCarry] = useState<Partial<Record<StepId, Carry>>>({});

  const has = (id: StepId) => steps.includes(id);
  const equitySource: StepId | null = has("equityRange") ? "equityRange" : has("equityRandom") ? "equityRandom" : null;
  // Which later steps use a step's answer.
  const consumers: Partial<Record<StepId, StepId[]>> = {
    range: ["equityRange"],
    potOdds: ["callOnPotOdds", "evCall"],
    ...(equitySource ? { [equitySource]: ["callOnPotOdds", "evCall", "evBet"] } : {}),
  };
  const isConsumed = (id: StepId) => (consumers[id] ?? []).some((c) => steps.indexOf(c) > steps.indexOf(id));

  const trueEquity = truths.equityRange?.equity ?? truths.equityRandom.equity;
  const truthOfEquity = (id: StepId) => (id === "equityRange" ? truths.equityRange!.equity : truths.equityRandom.equity);
  const yourEquity = equitySource
    ? carry[equitySource] === "mine"
      ? answers[equitySource as "equityRange" | "equityRandom"]! / 100
      : truthOfEquity(equitySource)
    : trueEquity;
  const yourPotOdds = has("potOdds") && carry.potOdds === "mine" ? answers.potOdds! / 100 : truths.potOdds ?? 0;
  const usedYourNumbers =
    (equitySource !== null && carry[equitySource] === "mine") || (has("potOdds") && carry.potOdds === "mine");

  const current = steps[index];
  const submit = (patch: Answers) => {
    setAnswers((a) => ({ ...a, ...patch }));
    setRevealed(true);
  };
  const next = (choice?: Carry) => {
    if (choice) setCarry((c) => ({ ...c, [current]: choice }));
    setIndex((i) => i + 1);
    setRevealed(false);
  };

  const ctx: StepContext = { decision, truths, answers, carry, yourEquity, yourPotOdds, trueEquity, usedYourNumbers };

  return (
    <div className="panel decision">
      {steps.slice(0, index).map((id) => (
        <div key={id} className="step done">
          <StepTitle id={id} />
          <Reveal id={id} ctx={ctx} />
          {carry[id] && <div className="muted small">Continued with {carry[id] === "mine" ? "your answer" : "the solver's answer"}.</div>}
        </div>
      ))}
      {current && current !== "act" && (
        <div className="step current">
          <StepTitle id={current} />
          <p>{stepInfo(current).prompt}</p>
          {!revealed ? (
            <StepInput key={current} id={current} ctx={ctx} onSubmit={submit} />
          ) : (
            <>
              <Reveal id={current} ctx={ctx} />
              <div className="row">
                {isConsumed(current) ? (
                  <>
                    <button onClick={() => next("mine")}>Continue with my answer</button>
                    <button onClick={() => next("solver")}>Continue with the solver's</button>
                  </>
                ) : (
                  <button className="primary" onClick={() => next()}>
                    Next
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {current === "act" && (
        <div className="step current">
          <StepTitle id="act" />
          <div className="actions">
            {decision.node.actions.map((a, i) => (
              <button
                key={i}
                onClick={() => {
                  const best = Math.max(...truths.actions.map((x) => x.ev));
                  onAct(i, {
                    label: a.label,
                    verdict: compareWithSolver(truths.actions, i),
                    actions: truths.actions,
                    chosen: i,
                    evGap: truths.actions[i].ev - best,
                  });
                }}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface StepContext {
  decision: Decision;
  truths: Truths;
  answers: Answers;
  carry: Partial<Record<StepId, Carry>>;
  yourEquity: number;
  yourPotOdds: number;
  trueEquity: number;
  usedYourNumbers: boolean;
}

function StepTitle({ id }: { id: StepId }) {
  const s = stepInfo(id);
  return (
    <div className="step-title">
      <span className="step-number">{s.number}</span> {s.title}
    </div>
  );
}

function NumberInput({ unit, onSubmit, label }: { unit: "%" | "chips"; onSubmit: (v: number) => void; label?: string }) {
  const [text, setText] = useState("");
  const value = Number(text);
  const valid = text.trim() !== "" && Number.isFinite(value);
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSubmit(value);
      }}
    >
      {label && <span>{label}</span>}
      <input autoFocus type="number" step="any" value={text} onChange={(e) => setText(e.target.value)} />
      <span>{unit}</span>
      <button className="primary" disabled={!valid}>
        Submit
      </button>
    </form>
  );
}

function StepInput({ id, ctx, onSubmit }: { id: StepId; ctx: StepContext; onSubmit: (a: Answers) => void }) {
  switch (id) {
    case "equityRandom":
    case "equityRange":
    case "potOdds":
    case "oddsGiven":
    case "bluffBreakeven":
      return <NumberInput unit="%" onSubmit={(v) => onSubmit({ [id]: v })} />;
    case "evCall":
      return <NumberInput unit="chips" onSubmit={(v) => onSubmit({ evCall: v })} />;
    case "range":
      return <RangeInput ctx={ctx} onSubmit={(r) => onSubmit({ range: r })} />;
    case "callOnPotOdds":
      return (
        <div className="row">
          <span className="muted">
            Using {ctx.usedYourNumbers ? "your" : "the solver's"} numbers: equity{" "}
            {pct(ctx.yourEquity, 1)}, pot odds {pct(ctx.yourPotOdds, 1)}.
          </span>
          <button onClick={() => onSubmit({ callOnPotOdds: "call" })}>Call</button>
          <button onClick={() => onSubmit({ callOnPotOdds: "fold" })}>Fold</button>
        </div>
      );
    case "evBet":
      return <EvBetInput onSubmit={(fold, ev) => onSubmit({ evBet: { fold, ev } })} />;
    default:
      return null;
  }
}

function EvBetInput({ onSubmit }: { onSubmit: (fold: number, ev: number) => void }) {
  const [fold, setFold] = useState("");
  const [ev, setEv] = useState("");
  const valid = [fold, ev].every((t) => t.trim() !== "" && Number.isFinite(Number(t)));
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSubmit(Number(fold), Number(ev));
      }}
    >
      <span>They fold</span>
      <input autoFocus type="number" step="any" value={fold} onChange={(e) => setFold(e.target.value)} />
      <span>% · EV</span>
      <input type="number" step="any" value={ev} onChange={(e) => setEv(e.target.value)} />
      <span>chips</span>
      <button className="primary" disabled={!valid}>
        Submit
      </button>
    </form>
  );
}

function RangeInput({ ctx, onSubmit }: { ctx: StepContext; onSubmit: (r: Record<string, number>) => void }) {
  const ranks = useMemo(() => possibleRanks(ctx.decision), [ctx.decision]);
  const [weights, setWeights] = useState<Record<string, number>>(() => Object.fromEntries(ranks.map((r) => [r, 50])));
  const total = ranks.reduce((s, r) => s + weights[r], 0);
  return (
    <div>
      {ranks.map((r) => (
        <div key={r} className="range-row">
          <span className="range-label">{r}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={weights[r]}
            onChange={(e) => setWeights((w) => ({ ...w, [r]: Number(e.target.value) }))}
          />
          <span className="muted">{total > 0 ? pct(weights[r] / total) : "–"}</span>
        </div>
      ))}
      <p className="muted small">Slide to show how likely each card is relative to the others; the percentages are scaled to add up to 100%.</p>
      <button className="primary" disabled={total === 0} onClick={() => onSubmit(weights)}>
        Submit
      </button>
    </div>
  );
}

function Compare({ yours, truth, unit = "%" }: { yours: number; truth: number; unit?: "%" | "chips" }) {
  const f = (x: number) => (unit === "%" ? `${x.toFixed(1)}%` : `${chips(x)} chips`);
  return (
    <div className="compare">
      <span>
        You: <b>{f(yours)}</b>
      </span>
      <span>
        Solver: <b>{f(truth)}</b>
      </span>
    </div>
  );
}

function EquityTable({ breakdown, title }: { breakdown: EquityBreakdown; title: string }) {
  return (
    <table className="small-table">
      <thead>
        <tr>
          <th>{title}</th>
          <th>Chance they hold it</th>
          <th>Your equity vs. it</th>
        </tr>
      </thead>
      <tbody>
        {breakdown.byRank.map((r) => (
          <tr key={r.label}>
            <td>
              <b>{r.label}</b> <span className="muted">({r.combos} card{r.combos > 1 ? "s" : ""})</span>
            </td>
            <td>{pct(r.weight)}</td>
            <td>{pct(r.equity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function countingSentence(b: EquityBreakdown): string | null {
  if (!b.final || !b.byRank.every((r) => [0, 0.5, 1].includes(r.equity))) return null;
  const n = (e: number) => b.byRank.filter((r) => r.equity === e).reduce((s, r) => s + r.combos, 0);
  const total = b.byRank.reduce((s, r) => s + r.combos, 0);
  const parts = [`${n(1)} lose to you`, n(0.5) ? `${n(0.5)} tie` : null, `${n(0)} beat you`].filter(Boolean);
  return `Of the ${total} cards they could hold, ${parts.join(", ")}.`;
}

function Reveal({ id, ctx }: { id: StepId; ctx: StepContext }): ReactNode {
  const { truths, answers, decision } = ctx;
  switch (id) {
    case "equityRandom": {
      const b = truths.equityRandom;
      return (
        <>
          <Compare yours={answers.equityRandom!} truth={100 * b.equity} />
          <p className="muted small">
            {countingSentence(b) ??
              "Your equity against each card they could hold, averaged over the board cards still to come, then averaged over the cards (each equally likely):"}
          </p>
          <EquityTable breakdown={b} title="Their card" />
        </>
      );
    }
    case "range": {
      const yours = rangeFromRankWeights(decision, answers.range!);
      const mine = equityBreakdown(decision.game, decision.heroHand, decision.node.board, yours);
      const real = truths.equityRange!;
      const max = Math.max(...real.byRank.map((r) => r.weight), ...mine.byRank.map((r) => r.weight));
      return (
        <div className="range">
          {real.byRank.map((r) => {
            const y = mine.byRank.find((m) => m.label === r.label)?.weight ?? 0;
            return (
              <div key={r.label} className="range-pair">
                <span className="range-label">{r.label}</span>
                <div>
                  <div className="range-row">
                    <span className="bar yours" style={{ width: `${(60 * y) / max}%` }} /> <span className="muted">You {pct(y)}</span>
                  </div>
                  <div className="range-row">
                    <span className="bar" style={{ width: `${(60 * r.weight) / max}%` }} /> <span className="muted">Solver {pct(r.weight)}</span>
                  </div>
                </div>
              </div>
            );
          })}
          <p className="muted small">The solver's range: how likely each card is, given how the solver plays and the cards you can see.</p>
        </div>
      );
    }
    case "equityRange": {
      const b = truths.equityRange!;
      const implied =
        answers.range && ctx.carry.range === "mine"
          ? equityBreakdown(decision.game, decision.heroHand, decision.node.board, rangeFromRankWeights(decision, answers.range)).equity
          : null;
      return (
        <>
          <Compare yours={answers.equityRange!} truth={100 * b.equity} />
          {implied !== null && <p className="small">Your range from step 2 gives an equity of {pct(implied, 1)}.</p>}
          <EquityTable breakdown={b} title="Their card" />
          <p className="muted small">Equity = sum of (chance they hold it × your equity against it).</p>
        </>
      );
    }
    case "potOdds":
      return (
        <>
          <Compare yours={answers.potOdds!} truth={100 * truths.potOdds!} />
          <p className="muted small">
            Call {truths.toCall} to win a pot of {truths.pot}: {truths.toCall} ÷ ({truths.pot} + {truths.toCall}) = {pct(truths.potOdds!, 1)}.
          </p>
        </>
      );
    case "oddsGiven": {
      const bet = truths.betAmount!;
      const theirCall = bet - truths.toCall;
      return (
        <>
          <Compare yours={answers.oddsGiven!} truth={100 * truths.oddsGiven!} />
          <p className="muted small">
            You'd put in {bet}, so they'd call {theirCall} to win a pot of {truths.pot + bet}: {theirCall} ÷ ({truths.pot + bet} + {theirCall}) ={" "}
            {pct(truths.oddsGiven!, 1)}.
          </p>
        </>
      );
    }
    case "bluffBreakeven": {
      const bet = truths.betAmount!;
      return (
        <>
          <Compare yours={answers.bluffBreakeven!} truth={100 * truths.bluffBreakeven!} />
          <p className="muted small">
            You risk {bet} to win the {truths.pot} already in the pot: {bet} ÷ ({truths.pot} + {bet}) = {pct(truths.bluffBreakeven!, 1)}. If they fold more
            often than that, betting makes money even with a card that can never win at showdown.
          </p>
        </>
      );
    }
    case "callOnPotOdds": {
      const yourCall = ctx.yourEquity >= ctx.yourPotOdds;
      const trueCall = ctx.trueEquity >= truths.potOdds!;
      return (
        <>
          <p>
            You said <b>{answers.callOnPotOdds}</b>.{" "}
            {ctx.usedYourNumbers && (
              <>
                Your numbers say <b>{yourCall ? "call" : "fold"}</b> ({pct(ctx.yourEquity, 1)} {yourCall ? "≥" : "<"} {pct(ctx.yourPotOdds, 1)}).{" "}
              </>
            )}
            The true numbers say <b>{trueCall ? "call" : "fold"}</b> ({pct(ctx.trueEquity, 1)} {trueCall ? "≥" : "<"} {pct(truths.potOdds!, 1)}).
          </p>
          <p className="muted small">This ignores any betting still to come. Step 10 shows what the solver actually does.</p>
        </>
      );
    }
    case "evCall": {
      const formula = evCallFormula(ctx.trueEquity, truths.pot, truths.toCall);
      return (
        <>
          <Compare yours={answers.evCall!} truth={formula} unit="chips" />
          <p className="muted small">
            equity × (pot + call) − call = {pct(ctx.trueEquity, 1)} × {truths.pot + truths.toCall} − {truths.toCall} = {chips(formula)}.
            {ctx.usedYourNumbers && <> With your numbers: {chips(evCallFormula(ctx.yourEquity, truths.pot, truths.toCall))}.</>}
          </p>
          <p className="small">
            The solver, which accounts for the betting still to come, values calling at <b>{chips(truths.solverEvCall!)}</b> chips compared with folding.
          </p>
        </>
      );
    }
    case "evBet": {
      const bet = truths.betAmount!;
      const fold = truths.foldFrequency ?? 0;
      const formula = evBetFormula(ctx.trueEquity, fold, truths.pot, truths.toCall, bet);
      const yours = evBetFormula(ctx.yourEquity, answers.evBet!.fold / 100, truths.pot, truths.toCall, bet);
      const finalPot = truths.pot + bet + (bet - truths.toCall);
      return (
        <>
          <div className="compare">
            <span>
              They fold: you <b>{answers.evBet!.fold.toFixed(1)}%</b>, solver <b>{pct(fold, 1)}</b>
            </span>
          </div>
          <Compare yours={answers.evBet!.ev} truth={formula} unit="chips" />
          <p className="muted small">
            fold% × pot + (1 − fold%) × (equity × final pot − your bet) = {pct(fold, 1)} × {truths.pot} + {pct(1 - fold, 1)} × ({pct(ctx.trueEquity, 1)} ×{" "}
            {finalPot} − {bet}) = {chips(formula)}. With your numbers: {chips(yours)}.
            {truths.opponentCanRaise && " The formula treats a raise from them as a call."}
          </p>
          <p className="small">
            The solver, which accounts for the betting still to come, values betting at <b>{chips(truths.solverEvBet!)}</b> chips compared with giving up now.
          </p>
        </>
      );
    }
    default:
      return null;
  }
}

/** The review shown in the hand log after the player acts. */
export function ReviewView({ review }: { review: DecisionReview }) {
  const mix = review.actions
    .filter((a) => a.frequency >= 0.005)
    .map((a) => `${a.label.toLowerCase()} ${pct(a.frequency)}`)
    .join(", ");
  return (
    <div className={`review ${review.verdict}`}>
      <div>
        <b>You: {review.label}.</b>{" "}
        {review.verdict === "agree"
          ? "The solver agrees"
          : review.verdict === "sometimes"
            ? "The solver sometimes does this"
            : "The solver differs"}{" "}
        ({mix}).
      </div>
      <div className="muted small">
        Solver EV per action:{" "}
        {review.actions.map((a, i) => (
          <span key={i} className={i === review.chosen ? "chosen-ev" : ""}>
            {a.label} {chips(a.ev)}
            {i < review.actions.length - 1 ? " · " : ""}
          </span>
        ))}
        {review.evGap < -0.005 && <> — your choice gives up {(-review.evGap).toFixed(2)} chips on average.</>}
      </div>
    </div>
  );
}
