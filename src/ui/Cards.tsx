import { Game } from "../core/game";

export function CardView({ game, card }: { game: Game; card: number }) {
  const suit = game.suitOf(card);
  const red = game.config.suits > 1 && (suit === 1 || suit === 2);
  return <span className={`card ${red ? "red" : ""}`}>{game.cardLabel(card)}</span>;
}

export function CardBack() {
  return <span className="card back">?</span>;
}

export function HandView({ game, hand }: { game: Game; hand: number }) {
  return (
    <>
      {[...game.hands[hand]].reverse().map((c) => (
        <CardView key={c} game={game} card={c} />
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
