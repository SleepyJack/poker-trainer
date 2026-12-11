import { choose } from "./cards";
import { BetSize, GameConfig, StreetConfig } from "./config";
import { Game } from "./game";

/**
 * The public game tree: betting actions and board cards, but not private
 * cards. Private hands are handled as vectors over Game.hands by the solver,
 * so one public node stands for that node across every possible deal.
 *
 * Betting is fixed-limit, heads-up. Player 0 acts first on every street.
 */

export type ActionCode = "f" | "c" | "b";

export interface Action {
  code: ActionCode;
  /** Chips the actor adds to the pot with this action. */
  amount: number;
  label: string;
  /** For bets and raises: the size names this amount came from, e.g. "½ pot". */
  sizeLabel?: string;
}

const SIZE_NAMES: Record<string, string> = { min: "min", "0.5": "½ pot", "1": "pot" };
const sizeName = (size: BetSize) => SIZE_NAMES[String(size)] ?? `${size}× pot`;

/**
 * The bets or raises available, as [chips added on top of any call, size names].
 * Pot fractions are of the pot after calling, which heads-up is always even.
 */
export function betOptions(street: StreetConfig, committed: [number, number], me: 0 | 1, lastIncrement: number, minBet: number): [number, string][] {
  if (!street.sizes) return [[street.betSize!, ""]];
  const opp = 1 - me;
  const potAfterCall = 2 * committed[opp];
  const byAmount = new Map<number, string[]>();
  for (const size of street.sizes) {
    const inc = size === "min" ? Math.max(lastIncrement, minBet) : Math.max(minBet, Math.round(size * potAfterCall));
    byAmount.set(inc, [...(byAmount.get(inc) ?? []), sizeName(size)]);
  }
  return [...byAmount.entries()].sort((a, b) => a[0] - b[0]).map(([inc, names]) => [inc, names.join(" / ")]);
}

interface NodeBase {
  /** Unique id in build order (deterministic for a given config). */
  id: number;
  parent: DecisionNode | ChanceNode | null;
  /** Index of this node in its parent's children. */
  childIndex: number;
  street: number;
  /** All board cards dealt so far. */
  board: number[];
  /** Chips each player has put in, antes included. */
  committed: [number, number];
  /** Compact action history, streets separated by "/", e.g. "cb/bc". */
  history: string;
}

export interface DecisionNode extends NodeBase {
  kind: "decision";
  player: 0 | 1;
  /** Index into Tree.decisionNodes. */
  decisionIndex: number;
  toCall: number;
  actions: Action[];
  children: GameNode[];
}

export interface ChanceNode extends NodeBase {
  kind: "chance";
  /** Cards dealt for each child (representative cards in a by-rank game). */
  deals: number[][];
  /**
   * For each child and hand: how many real deals the child stands for that
   * are possible alongside the hand (1 or 0 unless the game is by rank).
   */
  masks: Float64Array[];
  /** For each child: 1 for hands that can still be held, else 0. */
  live: Float64Array[];
  /** Probability of each real deal given both players' hands. */
  probability: number;
  children: GameNode[];
  /** Child index by Game.dealKey of the deal. */
  childByKey: Map<string, number>;
}

export interface TerminalNode extends NodeBase {
  kind: "terminal";
  /** The player who folded, or null at showdown. */
  folder: 0 | 1 | null;
}

export type GameNode = DecisionNode | ChanceNode | TerminalNode;

export interface Tree {
  root: GameNode;
  decisionNodes: DecisionNode[];
  nodeCount: number;
}

interface BettingState {
  street: number;
  committed: [number, number];
  betsThisStreet: number;
  actionsThisStreet: number;
  toAct: 0 | 1;
  /** Size of the last bet or raise on this street, on top of the call (for min-raises). */
  lastIncrement: number;
}

export function buildTree(game: Game): Tree {
  const cfg = game.config;
  const decisionNodes: DecisionNode[] = [];
  let nextId = 0;
  const lastStreet = cfg.streets.length - 1;

  const base = (
    parent: DecisionNode | ChanceNode | null,
    childIndex: number,
    street: number,
    board: number[],
    committed: [number, number],
    history: string,
  ): NodeBase => ({ id: nextId++, parent, childIndex, street, board, committed, history });

  // Called when betting on `street` has closed (or before the first street).
  const startStreet = (
    parent: DecisionNode | ChanceNode | null,
    childIndex: number,
    street: number,
    board: number[],
    committed: [number, number],
    history: string,
  ): GameNode => {
    const newCards = cfg.streets[street].boardCards;
    if (newCards === 0) {
      return betting(parent, childIndex, board, history, {
        street,
        committed,
        betsThisStreet: 0,
        actionsThisStreet: 0,
        toAct: 0,
        lastIncrement: 0,
      });
    }
    const deals = game.dealOptions(board, newCards);
    const node: ChanceNode = {
      ...base(parent, childIndex, street, board, committed, history),
      kind: "chance",
      deals,
      masks: [],
      live: [],
      probability: 1 / choose(game.deckSize - 2 * cfg.holeCards - board.length, newCards),
      children: [],
      childByKey: new Map(),
    };
    deals.forEach((deal, i) => {
      const newBoard = [...board, ...deal];
      const counts = game.dealCounts(board, deal);
      node.masks.push(counts);
      node.live.push(counts.map((c) => (c > 0 ? 1 : 0)));
      node.childByKey.set(game.dealKey(deal), i);
      node.children.push(
        betting(node, i, newBoard, history, {
          street,
          committed,
          betsThisStreet: 0,
          actionsThisStreet: 0,
          toAct: 0,
          lastIncrement: 0,
        }),
      );
    });
    return node;
  };

  const betting = (
    parent: DecisionNode | ChanceNode | null,
    childIndex: number,
    board: number[],
    history: string,
    s: BettingState,
  ): GameNode => {
    const me = s.toAct;
    const opp = (1 - me) as 0 | 1;
    const toCall = s.committed[opp] - s.committed[me];
    const street = cfg.streets[s.street];
    const actions: Action[] = [];
    if (toCall > 0) {
      actions.push({ code: "f", amount: 0, label: "Fold" });
      actions.push({ code: "c", amount: toCall, label: `Call ${toCall}` });
    } else {
      actions.push({ code: "c", amount: 0, label: "Check" });
    }
    if (s.betsThisStreet < street.maxBets) {
      for (const [inc, sizeLabel] of betOptions(street, s.committed, me, s.lastIncrement, cfg.ante)) {
        actions.push({
          code: "b",
          amount: toCall + inc,
          label: toCall > 0 ? `Raise ${inc}` : `Bet ${inc}`,
          ...(sizeLabel ? { sizeLabel } : {}),
        });
      }
    }
    const node: DecisionNode = {
      ...base(parent, childIndex, s.street, board, s.committed, history),
      kind: "decision",
      player: me,
      decisionIndex: decisionNodes.length,
      toCall,
      actions,
      children: [],
    };
    decisionNodes.push(node);

    actions.forEach((action, i) => {
      const h = history + action.code;
      const committed: [number, number] = [...s.committed];
      committed[me] += action.amount;
      let child: GameNode;
      if (action.code === "f") {
        child = { ...base(node, i, s.street, board, committed, h), kind: "terminal", folder: me };
      } else if (action.code === "c" && (toCall > 0 || s.actionsThisStreet > 0)) {
        // A call, or a check behind: the street is over.
        if (s.street === lastStreet) {
          child = { ...base(node, i, s.street, board, committed, h), kind: "terminal", folder: null };
        } else {
          child = startStreet(node, i, s.street + 1, board, committed, h + "/");
        }
      } else {
        child = betting(node, i, board, h, {
          street: s.street,
          committed,
          betsThisStreet: s.betsThisStreet + (action.code === "b" ? 1 : 0),
          actionsThisStreet: s.actionsThisStreet + 1,
          toAct: opp,
          lastIncrement: action.code === "b" ? action.amount - toCall : s.lastIncrement,
        });
      }
      node.children.push(child);
    });
    return node;
  };

  const ante = cfg.ante;
  const root = startStreet(null, 0, 0, [], [ante, ante], "");
  return { root, decisionNodes, nodeCount: nextId };
}

/**
 * Counts decision nodes without building the tree, to warn before an expensive
 * solve. Exact for fixed bet sizes in a card-by-card game; an upper bound when
 * sizes can merge or the game is solved by rank.
 */
export function estimateTreeSize(cfg: GameConfig): { decisionNodes: number; boards: number } {
  const deck = cfg.ranks.length * cfg.suits;
  // Betting sequences on a street: returns [decision nodes, sequences that continue].
  const streetShape = (maxBets: number, k: number): [number, number] => {
    let decisions = 0;
    let continuing = 0;
    // `w` = number of betting sequences reaching this state (k bet sizes each time).
    const rec = (bets: number, actions: number, facing: boolean, w: number) => {
      decisions += w;
      if (facing) {
        continuing += w; // call
        if (bets < maxBets) rec(bets + 1, actions + 1, true, w * k);
      } else {
        if (actions > 0) continuing += w;
        else rec(bets, actions + 1, false, w);
        if (bets < maxBets) rec(bets + 1, actions + 1, true, w * k);
      }
    };
    rec(0, 0, false, 1);
    return [decisions, continuing];
  };
  let paths = 1; // public paths reaching the start of the current street
  let decisions = 0;
  let boardCount = 1;
  let dealt = 0;
  cfg.streets.forEach((s) => {
    if (s.boardCards > 0) {
      const deals = choose(deck - dealt, s.boardCards);
      paths *= deals;
      boardCount *= deals;
      dealt += s.boardCards;
    }
    const [d, cont] = streetShape(s.maxBets, s.sizes?.length ?? 1);
    decisions += paths * d;
    paths *= cont;
  });
  return { decisionNodes: decisions, boards: boardCount };
}

/** Describes a node's action history in words, e.g. "P1 checks, P2 bets 2 | board K♥ | P1 calls". */
export function describePath(game: Game, node: GameNode): string[] {
  const steps: string[] = [];
  const chain: GameNode[] = [];
  for (let n: GameNode | null = node; n; n = n.parent) chain.unshift(n);
  for (let i = 0; i < chain.length - 1; i++) {
    const n = chain[i];
    const child = chain[i + 1];
    if (n.kind === "decision") {
      const a = n.actions[child.childIndex];
      const who = `P${n.player + 1}`;
      const verb =
        a.code === "f"
          ? "folds"
          : a.code === "c"
            ? n.toCall > 0
              ? `calls ${a.amount}`
              : "checks"
            : n.toCall > 0
              ? `raises ${a.amount - n.toCall}`
              : `bets ${a.amount}`;
      steps.push(`${who} ${verb}`);
    } else if (n.kind === "chance") {
      steps.push(`Board: ${n.deals[child.childIndex].map((c) => game.cardLabel(c)).join(" ")}`);
    }
  }
  return steps;
}

export function pathFromRoot(node: GameNode): GameNode[] {
  const chain: GameNode[] = [];
  for (let n: GameNode | null = node; n; n = n.parent) chain.unshift(n);
  return chain;
}
