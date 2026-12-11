import { Game } from "../core/game";

/** A real card, with its suit. */
export function CardView({ game, card }: { game: Game; card: number }) {
  const suit = game.suitOf(card);
  const red = game.config.suits > 1 && (suit === 1 || suit === 2);
  return <span className={`card ${red ? "red" : ""}`}>{game.realCardLabel(card)}</span>;
}

/** A card as the solver sees it: rank only in a by-rank game. */
export function SolverCardView({ game, card }: { game: Game; card: number }) {
  if (!game.byRank) return <CardView game={game} card={card} />;
  return <span className="card">{game.cardLabel(card)}</span>;
}

export function CardBack() {
  return <span className="card back">?</span>;
}

/** Real cards, highest first. */
export function CardsView({ game, cards }: { game: Game; cards: readonly number[] }) {
  return (
    <>
      {[...cards]
        .sort((a, b) => b - a)
        .map((c) => (
          <CardView key={c} game={game} card={c} />
        ))}
    </>
  );
}

/** A hand as the solver sees it (by rank only in a by-rank game). */
export function HandView({ game, hand }: { game: Game; hand: number }) {
  return (
    <>
      {[...game.hands[hand]].reverse().map((c, i) => (
        <SolverCardView key={i} game={game} card={c} />
      ))}
    </>
  );
}

export function pct(x: number, digits = 0): string {
  return `${(100 * x).toFixed(digits)}%`;
}

export function chips(x: number): string {
  const s = x.toFixed(2);
  return x > 0.005 ? `+${s}` : x < -0.005 ? s : "0.00";
}
