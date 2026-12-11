import { ReactNode, useMemo, useState } from "react";
import { Game } from "../core/game";
import { ActionAnalysis } from "../analysis/spot";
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
  SIZING_STEPS,
  StepId,
  stepInfo,
  stepPrompt,
  Truths,
} from "../trainer/steps";
import { chips, pct } from "./Cards";

/*
 * Training for one decision. Every step that applies is listed: steps that
 * are switched on ask for an estimate before revealing the answer; steps that
 * are off just show the answer, collapsed. Finished steps collapse to a
 * one-line summary and can be reopened.
 */

export type Answers = Partial<{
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

/** Everything needed to show a decision's training steps, now or later in the hand log. */
export interface TrainingRecord {
  decision: Decision;
  truths: Truths;
  steps: StepId[];
  /** Steps the player answered (switched on). */
  asked: StepId[];
  answers: Answers;
  carry: Partial<Record<StepId, Carry>>;
  /** Index into truths.bets of the bet size the betting steps use. */
  betChoice: number;
}

export interface Training extends TrainingRecord {
  /** Index into `steps` of the step being answered, or steps.length when done. */
  current: number;
  revealed: boolean;
  /** True once every switched-on step is done: the player may act. */
  ready: boolean;
  submit: (patch: Answers) => void;
  next: (choice?: Carry) => void;
  setBetChoice: (index: number) => void;
  /** True while the bet-size slider should be frozen. */
  sizingLocked: boolean;
}

interface State {
  key: string;
  index: number;
  revealed: boolean;
  answers: Answers;
  carry: Partial<Record<StepId, Carry>>;
  betChoice: number | null;
}

/** Training state for the current decision; resets whenever `key` changes. */
export function useTraining(decision: Decision, enabled: ReadonlySet<StepId>, key: string): Training {
  const truths = useMemo(() => computeTruths(decision), [decision]);
  const steps = useMemo(() => applicableSteps(decision), [decision]);
  // Freeze which steps are asked when the decision starts, so toggling mid-decision can't scramble it.
  const fresh = (): State => ({ key, index: 0, revealed: false, answers: {}, carry: {}, betChoice: null });
  const [raw, setRaw] = useState<State>(fresh);
  const [askedFor, setAskedFor] = useState<{ key: string; asked: StepId[] }>({ key: "", asked: [] });
  const state = raw.key === key ? raw : fresh();
  const asked = askedFor.key === key ? askedFor.asked : steps.filter((s) => enabled.has(s));
  if (askedFor.key !== key) setAskedFor({ key, asked });
  const update = (f: (s: State) => State) => setRaw((prev) => f(prev.key === key ? prev : fresh()));

  // Skip over steps that aren't asked.
  let current = state.index;
  while (current < steps.length && !asked.includes(steps[current])) current++;

  const ready = current >= steps.length;
  // Default to half pot where it's offered.
  const defaultBet = Math.max(0, truths.bets.findIndex((b) => b.sizeLabel.includes("½")));
  const betChoice = state.betChoice ?? defaultBet;
  // The slider is free at the first betting step (until answered) and once training is done.
  const sizingAnswered = asked.some((id) => SIZING_STEPS.includes(id) && steps.indexOf(id) < current);
  const atFirstSizingStep = !ready && SIZING_STEPS.includes(steps[current]) && !state.revealed && !sizingAnswered;
  const sizingLocked = !(ready || atFirstSizingStep);

  return {
    decision,
    truths,
    steps,
    asked,
    answers: state.answers,
    carry: state.carry,
    betChoice,
    setBetChoice: (index) => update((s) => ({ ...s, betChoice: index })),
    sizingLocked,
    current,
    revealed: state.revealed,
    ready,
    submit: (patch) => update((s) => ({ ...s, index: current, answers: { ...s.answers, ...patch }, revealed: true })),
    next: (choice) =>
      update((s) => ({
        ...s,
        index: current + 1,
        revealed: false,
        carry: choice ? { ...s.carry, [steps[current]]: choice } : s.carry,
      })),
  };
}

/** The numbers carried from earlier steps into later ones. */
function derived(r: TrainingRecord) {
  const { truths, steps, answers, carry } = r;
  const equitySource: StepId = steps.includes("equityRange") ? "equityRange" : "equityRandom";
  const trueEquity = truths.equityRange?.equity ?? truths.equityRandom.equity;
  const mine = (id: StepId) => carry[id] === "mine";
  const yourEquity = mine(equitySource) ? answers[equitySource as "equityRange" | "equityRandom"]! / 100 : trueEquity;
  const yourPotOdds = mine("potOdds") ? answers.potOdds! / 100 : truths.potOdds ?? 0;
  const consumers: Partial<Record<StepId, StepId[]>> = {
    range: ["equityRange"],
    potOdds: ["callOnPotOdds", "evCall"],
    [equitySource]: ["callOnPotOdds", "evCall", "evBet"],
  };
  return {
    trueEquity,
    yourEquity,
    yourPotOdds,
    usedYourNumbers: mine(equitySource) || mine("potOdds"),
    /** Whether a later step that the player answers uses this step's answer. */
    feedsLater: (id: StepId) => (consumers[id] ?? []).some((c) => r.asked.includes(c) && steps.indexOf(c) > steps.indexOf(id)),
  };
}

type Derived = ReturnType<typeof derived>;

/** The live training panel for the decision being played. */
export function TrainingPanel({ training }: { training: Training }) {
  const { steps, current, revealed, ready, asked } = training;
  const d = derived(training);
  const visible = ready ? steps : steps.slice(0, current + 1);
  return (
    <div className="panel decision">
      {visible.map((id, i) => {
        const isCurrent = i === current && !ready;
        if (!isCurrent) return <DoneStep key={id} id={id} number={i + 1} record={training} d={d} />;
        return (
          <div key={id} className="step current">
            <StepTitle id={id} number={i + 1} />
            <p>{stepPrompt(id, training.truths, training.truths.bets[training.betChoice])}</p>
            {!revealed && !training.sizingLocked && training.truths.bets.length > 1 && (
              <p className="hint">Choose your bet size with the slider on the table.</p>
            )}
            {!revealed ? (
              <StepInput id={id} record={training} d={d} onSubmit={training.submit} />
            ) : (
              <>
                <Reveal id={id} record={training} d={d} />
                <div className="row">
                  {d.feedsLater(id) ? (
                    <>
                      <button onClick={() => training.next("mine")}>Continue with my answer</button>
                      <button onClick={() => training.next("solver")}>Continue with the solver's</button>
                    </>
                  ) : (
                    <button className="primary" autoFocus onClick={() => training.next()}>
                      Next
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })}
      {ready && <div className="your-move">{asked.length ? "Training done: your move on the table." : "Your move on the table."}</div>}
    </div>
  );
}

/** A decision's training steps, all collapsed: for the hand log. */
export function TrainingRecap({ record }: { record: TrainingRecord }) {
  const d = derived(record);
  return (
    <>
      {record.steps.map((id, i) => (
        <DoneStep key={id} id={id} number={i + 1} record={record} d={d} />
      ))}
    </>
  );
}

function DoneStep({ id, number, record, d }: { id: StepId; number: number; record: TrainingRecord; d: Derived }) {
  const asked = record.asked.includes(id);
  return (
    <details className={`step done ${asked ? "" : "skipped"}`}>
      <summary>
        <span className="step-number">{number}</span> {stepInfo(id).title}
        <span className="summary">{summaryText(id, record, d)}</span>
      </summary>
      <p className="muted small">{stepPrompt(id, record.truths, record.truths.bets[record.betChoice])}</p>
      <Reveal id={id} record={record} d={d} />
      {record.carry[id] && (
        <div className="muted small">Continued with {record.carry[id] === "mine" ? "your answer" : "the solver's answer"}.</div>
      )}
    </details>
  );
}

function StepTitle({ id, number }: { id: StepId; number: number }) {
  return (
    <div className="step-title">
      <span className="step-number">{number}</span> {stepInfo(id).title}
    </div>
  );
}

const fmtPct = (x: number) => `${x.toFixed(1)}%`;

function summaryText(id: StepId, r: TrainingRecord, d: Derived): string {
  const { truths: t, answers: a } = r;
  const bet = t.bets[r.betChoice];
  const vs = (yours: string | undefined, solver: string) => (yours !== undefined ? `You ${yours} · Solver ${solver}` : solver);
  const p = (x: number | undefined) => (x === undefined ? undefined : fmtPct(x));
  switch (id) {
    case "equityRandom":
      return vs(p(a.equityRandom), pct(t.equityRandom.equity, 1));
    case "equityRange":
      return vs(p(a.equityRange), pct(t.equityRange!.equity, 1));
    case "range":
      return t.equityRange!.byRank.map((x) => `${x.label} ${pct(x.weight)}`).join(" · ");
    case "potOdds":
      return vs(p(a.potOdds), pct(t.potOdds!, 1));
    case "oddsGiven":
      return vs(p(a.oddsGiven), pct(bet.oddsGiven, 1));
    case "bluffBreakeven":
      return vs(p(a.bluffBreakeven), pct(bet.bluffBreakeven, 1));
    case "callOnPotOdds":
      return vs(a.callOnPotOdds, d.trueEquity >= t.potOdds! ? "call" : "fold");
    case "evCall":
      return vs(a.evCall === undefined ? undefined : chips(a.evCall), chips(evCallFormula(d.trueEquity, t.pot, t.toCall)));
    case "evBet":
      return vs(
        a.evBet === undefined ? undefined : chips(a.evBet.ev),
        chips(evBetFormula(d.trueEquity, bet.foldFrequency, t.pot, t.toCall, bet.amount)),
      );
  }
}

function NumberInput({ unit, onSubmit }: { unit: "%" | "chips"; onSubmit: (v: number) => void }) {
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
      <input autoFocus type="number" step="any" value={text} onChange={(e) => setText(e.target.value)} />
      <span>{unit}</span>
      <button className="primary" disabled={!valid}>
        Submit
      </button>
    </form>
  );
}

function StepInput({ id, record, d, onSubmit }: { id: StepId; record: TrainingRecord; d: Derived; onSubmit: (a: Answers) => void }) {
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
      return <RangeInput record={record} onSubmit={(r) => onSubmit({ range: r })} />;
    case "callOnPotOdds":
      return (
        <div className="row">
          <span className="muted">
            Using {d.usedYourNumbers ? "your" : "the solver's"} numbers: equity {pct(d.yourEquity, 1)}, pot odds {pct(d.yourPotOdds, 1)}.
          </span>
          <button onClick={() => onSubmit({ callOnPotOdds: "call" })}>Call</button>
          <button onClick={() => onSubmit({ callOnPotOdds: "fold" })}>Fold</button>
        </div>
      );
    case "evBet":
      return <EvBetInput onSubmit={(fold, ev) => onSubmit({ evBet: { fold, ev } })} />;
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

function RangeInput({ record, onSubmit }: { record: TrainingRecord; onSubmit: (r: Record<string, number>) => void }) {
  const ranks = useMemo(() => possibleRanks(record.decision), [record.decision]);
  const [weights, setWeights] = useState<Record<string, number>>(() => Object.fromEntries(ranks.map((r) => [r, 50])));
  const total = ranks.reduce((s, r) => s + weights[r], 0);
  return (
    <div>
      {ranks.map((r) => (
        <div key={r} className="range-row">
          <span className="range-label">{r}</span>
          <input type="range" min={0} max={100} value={weights[r]} onChange={(e) => setWeights((w) => ({ ...w, [r]: Number(e.target.value) }))} />
          <span className="muted">{total > 0 ? pct(weights[r] / total) : "–"}</span>
        </div>
      ))}
      <p className="muted small">Slide to show how likely each hand is relative to the others; the percentages are scaled to add up to 100%.</p>
      <button className="primary" disabled={total === 0} onClick={() => onSubmit(weights)}>
        Submit
      </button>
    </div>
  );
}

function Compare({ yours, truth, unit = "%" }: { yours: number | undefined; truth: number; unit?: "%" | "chips" }) {
  const f = (x: number) => (unit === "%" ? fmtPct(x) : `${chips(x)} chips`);
  return (
    <div className="compare">
      {yours !== undefined && (
        <span>
          You: <b>{f(yours)}</b>
        </span>
      )}
      <span>
        {yours !== undefined ? "Solver" : "Answer"}: <b>{f(truth)}</b>
      </span>
    </div>
  );
}

/** "cards" in one-card games, "hands" otherwise. */
const handWord = (game: Game, n: number) => (game.config.holeCards > 1 ? (n === 1 ? "hand" : "hands") : n === 1 ? "card" : "cards");

function EquityTable({ breakdown, game }: { breakdown: EquityBreakdown; game: Game }) {
  return (
    <table className="small-table">
      <thead>
        <tr>
          <th>{game.config.holeCards > 1 ? "Their hand" : "Their card"}</th>
          <th>Chance they hold it</th>
          <th>Your equity vs. it</th>
        </tr>
      </thead>
      <tbody>
        {breakdown.byRank.map((r) => (
          <tr key={r.label}>
            <td>
              <b>{r.label}</b> <span className="muted">({r.combos} {handWord(game, r.combos)})</span>
            </td>
            <td>{pct(r.weight)}</td>
            <td>{pct(r.equity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function countingSentence(b: EquityBreakdown, game: Game): string | null {
  if (!b.final || !b.byRank.every((r) => [0, 0.5, 1].includes(r.equity))) return null;
  const n = (e: number) => b.byRank.filter((r) => r.equity === e).reduce((s, r) => s + r.combos, 0);
  const total = b.byRank.reduce((s, r) => s + r.combos, 0);
  const parts = [`${n(1)} lose to you`, n(0.5) ? `${n(0.5)} tie` : null, `${n(0)} beat you`].filter(Boolean);
  return `Of the ${total} ${handWord(game, total)} they could hold, ${parts.join(", ")}.`;
}

function Reveal({ id, record, d }: { id: StepId; record: TrainingRecord; d: Derived }): ReactNode {
  const { truths, answers, decision, carry } = record;
  const chosenBet = truths.bets[record.betChoice];
  switch (id) {
    case "equityRandom": {
      const b = truths.equityRandom;
      return (
        <>
          <Compare yours={answers.equityRandom} truth={100 * b.equity} />
          <p className="muted small">
            {countingSentence(b, decision.game) ??
              `Your equity against each ${handWord(decision.game, 1)} they could hold, averaged over the board cards still to come, then averaged over the ${handWord(decision.game, 2)} (each equally likely):`}
          </p>
          <EquityTable breakdown={b} game={decision.game} />
        </>
      );
    }
    case "range": {
      const real = truths.equityRange!;
      const mine = answers.range
        ? equityBreakdown(decision.game, decision.heroHand, decision.node.board, rangeFromRankWeights(decision, answers.range))
        : null;
      const max = Math.max(...real.byRank.map((r) => r.weight), ...(mine?.byRank.map((r) => r.weight) ?? []));
      return (
        <div className="range">
          {real.byRank.map((r) => {
            const y = mine?.byRank.find((m) => m.label === r.label)?.weight ?? 0;
            return (
              <div key={r.label} className="range-pair">
                <span className="range-label">{r.label}</span>
                <div>
                  {mine && (
                    <div className="range-row">
                      <span className="bar yours" style={{ width: `${(60 * y) / max}%` }} /> <span className="muted">You {pct(y)}</span>
                    </div>
                  )}
                  <div className="range-row">
                    <span className="bar" style={{ width: `${(60 * r.weight) / max}%` }} /> <span className="muted">Solver {pct(r.weight)}</span>
                  </div>
                </div>
              </div>
            );
          })}
          <p className="muted small">The solver's range: how likely each hand is, given how the solver plays and the cards you can see.</p>
        </div>
      );
    }
    case "equityRange": {
      const b = truths.equityRange!;
      const implied =
        answers.range && carry.range === "mine"
          ? equityBreakdown(decision.game, decision.heroHand, decision.node.board, rangeFromRankWeights(decision, answers.range)).equity
          : null;
      return (
        <>
          <Compare yours={answers.equityRange} truth={100 * b.equity} />
          {implied !== null && <p className="small">Your range estimate gives an equity of {pct(implied, 1)}.</p>}
          <EquityTable breakdown={b} game={decision.game} />
          <p className="muted small">Equity = sum of (chance they hold it × your equity against it).</p>
        </>
      );
    }
    case "potOdds":
      return (
        <>
          <Compare yours={answers.potOdds} truth={100 * truths.potOdds!} />
          <p className="muted small">
            Call {truths.toCall} to win a pot of {truths.pot}: {truths.toCall} ÷ ({truths.pot} + {truths.toCall}) = {pct(truths.potOdds!, 1)}.
          </p>
        </>
      );
    case "oddsGiven": {
      const bet = chosenBet.amount;
      const theirCall = bet - truths.toCall;
      return (
        <>
          <Compare yours={answers.oddsGiven} truth={100 * chosenBet.oddsGiven} />
          <p className="muted small">
            You'd put in {bet}, so they'd call {theirCall} to win a pot of {truths.pot + bet}: {theirCall} ÷ ({truths.pot + bet} + {theirCall}) ={" "}
            {pct(chosenBet.oddsGiven, 1)}.
          </p>
        </>
      );
    }
    case "bluffBreakeven": {
      const bet = chosenBet.amount;
      return (
        <>
          <Compare yours={answers.bluffBreakeven} truth={100 * chosenBet.bluffBreakeven} />
          <p className="muted small">
            You risk {bet} to win the {truths.pot} already in the pot: {bet} ÷ ({truths.pot} + {bet}) = {pct(chosenBet.bluffBreakeven, 1)}. If they fold more
            often than that, betting makes money even with a card that can never win at showdown.
          </p>
        </>
      );
    }
    case "callOnPotOdds": {
      const yourCall = d.yourEquity >= d.yourPotOdds;
      const trueCall = d.trueEquity >= truths.potOdds!;
      return (
        <>
          <p>
            {answers.callOnPotOdds && (
              <>
                You said <b>{answers.callOnPotOdds}</b>.{" "}
              </>
            )}
            {answers.callOnPotOdds && d.usedYourNumbers && (
              <>
                Your numbers say <b>{yourCall ? "call" : "fold"}</b> ({pct(d.yourEquity, 1)} {yourCall ? "≥" : "<"} {pct(d.yourPotOdds, 1)}).{" "}
              </>
            )}
            The true numbers say <b>{trueCall ? "call" : "fold"}</b> ({pct(d.trueEquity, 1)} {trueCall ? "≥" : "<"} {pct(truths.potOdds!, 1)}).
          </p>
          <p className="muted small">This ignores any betting still to come. The review after you act shows what the solver actually does.</p>
        </>
      );
    }
    case "evCall": {
      const formula = evCallFormula(d.trueEquity, truths.pot, truths.toCall);
      return (
        <>
          <Compare yours={answers.evCall} truth={formula} unit="chips" />
          <p className="muted small">
            equity × (pot + call) − call = {pct(d.trueEquity, 1)} × {truths.pot + truths.toCall} − {truths.toCall} = {chips(formula)}.
            {answers.evCall !== undefined && d.usedYourNumbers && <> With your numbers: {chips(evCallFormula(d.yourEquity, truths.pot, truths.toCall))}.</>}
          </p>
          <p className="small">
            The solver, which accounts for the betting still to come, values calling at <b>{chips(truths.solverEvCall!)}</b> chips compared with folding.
          </p>
        </>
      );
    }
    case "evBet": {
      const bet = chosenBet.amount;
      const fold = chosenBet.foldFrequency;
      const formula = evBetFormula(d.trueEquity, fold, truths.pot, truths.toCall, bet);
      const finalPot = truths.pot + bet + (bet - truths.toCall);
      const a = answers.evBet;
      return (
        <>
          <div className="compare">
            <span>
              They fold: {a && <>you <b>{a.fold.toFixed(1)}%</b>, </>}solver <b>{pct(fold, 1)}</b>
            </span>
          </div>
          <Compare yours={a?.ev} truth={formula} unit="chips" />
          <p className="muted small">
            fold% × pot + (1 − fold%) × (equity × final pot − your bet) = {pct(fold, 1)} × {truths.pot} + {pct(1 - fold, 1)} × ({pct(d.trueEquity, 1)} ×{" "}
            {finalPot} − {bet}) = {chips(formula)}.
            {a && <> With your numbers: {chips(evBetFormula(d.yourEquity, a.fold / 100, truths.pot, truths.toCall, bet))}.</>}
            {chosenBet.opponentCanRaise && " The formula treats a raise from them as a call."}
          </p>
          <p className="small">
            The solver, which accounts for the betting still to come, values this bet at <b>{chips(chosenBet.solverEv)}</b> chips compared with giving up now.
          </p>
        </>
      );
    }
  }
}

/** What the player did at one decision, for the hand log. */
export interface DecisionReview {
  label: string;
  verdict: "agree" | "sometimes" | "differ";
  actions: ActionAnalysis[];
  chosen: number;
  /** Solver EV of the chosen action minus the best action's, in chips. */
  evGap: number;
  training: TrainingRecord;
  /** Set when the player bet a different size from the one their training steps used. */
  trainedBetLabel?: string;
}

export function makeReview(training: TrainingRecord, chosen: number): DecisionReview {
  const actions = training.truths.actions;
  const best = Math.max(...actions.map((x) => x.ev));
  const review: DecisionReview = {
    label: training.decision.node.actions[chosen].label,
    verdict: compareWithSolver(actions, chosen),
    actions,
    chosen,
    evGap: actions[chosen].ev - best,
    training,
  };
  const trained = training.truths.bets[training.betChoice];
  const usedSizing = training.asked.some((id) => SIZING_STEPS.includes(id));
  const chosenAction = training.decision.node.actions[chosen];
  if (usedSizing && trained && chosenAction.code === "b" && trained.actionIndex !== chosen) {
    review.trainedBetLabel = training.decision.node.actions[trained.actionIndex].label;
  }
  return review;
}

export function ReviewView({ review }: { review: DecisionReview }) {
  const mix = review.actions
    .filter((a) => a.frequency >= 0.005)
    .map((a) => `${a.label.toLowerCase()} ${pct(a.frequency)}`)
    .join(", ");
  return (
    <div className={`review ${review.verdict}`}>
      <div>
        <b>You: {review.label}.</b>{" "}
        {review.verdict === "agree" ? "The solver agrees" : review.verdict === "sometimes" ? "The solver sometimes does this" : "The solver differs"} ({mix}).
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
      {review.trainedBetLabel && (
        <div className="muted small">Your training steps used {review.trainedBetLabel.toLowerCase()}; you chose a different size.</div>
      )}
      <details className="recap">
        <summary className="small">Training steps for this decision</summary>
        <TrainingRecap record={review.training} />
      </details>
    </div>
  );
}
