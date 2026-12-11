# Which small game feels most like hold'em?

`game-search.mjs` scores hundreds of simplified poker games on how much they
play like Texas hold'em, and on how simple they are, so the trainer's games
can be chosen on evidence rather than gut feel.

```
node research/game-search.mjs quick   # about 2 minutes
node research/game-search.mjs         # about 7 minutes, used for results.txt
```

## Candidates

Every combination of:

- deck: the top 5, 6, 7, 8, 9 or 13 ranks, in 2, 3 or 4 suits;
- 1 or 2 hole cards, 1 to 3 board cards (at most 5 cards per hand, which is
  what the trainer's evaluator supports: the hand is all hole cards plus the
  board);
- straights and flushes each on or off;
- hands ranked by rarity in that deck (as the trainer does), or in hold'em's
  order.

## Hold'em-likeness

Each measure is computed for the candidate (exactly or by sampling) and for
real hold'em (by simulation), all to showdown with no betting:

| Measure | What it captures | Hold'em |
|---|---|---|
| Spread of starting-hand equity (sd vs a random hand) | How much your starting hand matters | 10 pts |
| Rank ↔ equity correlation | Whether higher cards are better | 0.76 |
| Average favourite in a random matchup | How lopsided typical matchups are | 64% |
| Matchups with an 80%+ favourite | Domination | 4% |
| Showdowns where both hands are the same kind | Kickers and ranks within a hand type matter | 39% |
| Showdowns where both hands are high card | How often nobody makes anything | 6% |
| Trailing hand's equity with one card to come | How much the last card can still change | 14% |
| Distribution of winning hand types | What usually wins (pair 37%, two pair 31%, …) | – |

Each difference is divided by a "noticeable difference" scale (for example 3
points of equity spread) and the distance is the root mean square. 0 means
indistinguishable on these measures; the trainer's first Broadway game scores
2.7. The scales are judgment calls, listed in `SCALES`.

## Simplicity

A rough, hand-made score: cards in the deck, hole and board cards, number of
hand types to learn, and a penalty for anything that differs from hold'em
(missing straights or flushes, fewer than 4 suits, a hand order that differs
from hold'em's). Lower is simpler. The script also estimates solve cost
relative to the first Broadway game (hands × boards, with suits mattering).

## Findings (results.txt)

- **The shape matters more than the deck.** Everything close to hold'em has
  two hole cards and a three-card board, so each hand is a five-card poker
  hand. One-hole-card games bottom out around 1.3–1.5: no pocket pairs or
  kickers, and the last card swings far more than in hold'em.
- **Bigger decks don't help much.** 9–A and T–A score about the same.
- **"Flop hold'em"** (T–A in four suits, two hole cards, a three-card flop, no
  straights or flushes) scores 0.77 against a best of 0.70, keeps hold'em's
  hand order (which is also its rarity order), and gives pocket pairs a real
  premium (+14 points vs +21 in hold'em). In a five-rank deck, five unpaired
  cards are always T J Q K A and a flush can only be a royal flush, so
  dropping straights and flushes removes degenerate hands, not real ones.
- With no flushes, suits never matter, so the solver can work with ranks
  only: 15 kinds of starting hand and 35 flops. That makes this game about as
  cheap to solve as the first Broadway game, against roughly 540 times the
  work if every card were tracked separately.
