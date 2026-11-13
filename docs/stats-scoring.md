# The stats page and its points

The "All the stats" sheet (`public/js/stats.js`) has two faces:

- **Home:** the overall score for both of you, a line of how it moved (with a dot wherever the lead
  changed hands), "How points work" folded under it, then a paper slip per game: *Every game*, the
  seven games on the shelf, and *Rock, paper, scissors*. Each slip shows the game's box, your points
  and your partner's in that game, who's won how many, and one handwritten highlight.
- **One card:** tap a slip for that game's full stats: head to head, form, who wins after winning the
  toss, what the next win is worth to each of you, records as paired bars, habits and patterns in
  handwriting, and the game's own points line. *All the stats* (top and bottom) goes back.

Everything is worked out again from the finished games every time the sheet opens. Nothing derived is
stored, both phones get the same numbers, and games finished before the stats existed count too.

## The goal

Niramay asked for one overall score per player that:

1. is a plain number,
2. no single game can swamp,
3. lets the one behind inch closer and overtake, so winning the same game over and over brings less
   and less, and
4. rewards how you played, not only whether you won.

## The model: each game is a 100-point tug of war

Each game on the shelf is worth **100 points, split between you**. Every game starts 50–50, so with
seven games you both start on **350 of 700**.

Behind each game's split is an Elo-style *lead* `L` in rating points (host minus guest). The host's
share of that game's 100 points is

    share = 100 / (1 + 10^(−L / 400))

After each finished game of that kind, in the order they finished:

    E = share / 100                      (how likely the host was to win, by the points so far)
    r = 1 host won, 0 guest won, ½ draw
    m = 0.75 + 0.5 × q                   (q: how convincing the result was, 0 … 1; m = 1 for a draw)
    L ← L + 2 × 32 × m × (r − E)

The lead is rounded to six decimals after each game, so phones with different JavaScript engines can't
drift apart. Each game's points are rounded to whole numbers (host, and 100 minus that for the guest),
and the overall score adds those up: host = Σ points, guest = 700 − host. So the cards always add up to
the score at the top.

### Why this shape

- **Surprise drives it.** `r − E` is small when the expected player wins and large when the other
  does. Between equals a win is worth about **5 points**. Once you lead a game 80–20, another win
  there is worth about 1 and a loss costs about 5. A long run slows down by itself, and the one
  behind always has more to gain. That is the diminishing return Niramay asked for, without a hard cap
  that would feel arbitrary.
- **No game can swamp the total.** A game's share can only move between 0 and 100 (and in practice
  stays inside about 8–92), so one game is at most a seventh of the score. Games you rarely play stay
  near 50–50 because a few results barely move them.
- **It's a tug of war, so the numbers mean something.** Your points are taken from your partner, never
  printed out of nothing. The lead is the gap between two numbers that always add up to 700, and an
  overtake is the moment the lines cross the middle.
- **It stays the same on both phones.** It replays `table.results` in `at` order (ties by id), uses only
  the logs both phones read, and has no clock or randomness in it.
- **Old games still count.** A result whose match document is missing counts as an ordinary win
  (`q = ½`). It still moves the points, just without the performance part.

### How convincing (`q`)

Each game's `add()` in `STATS_GAME` returns a `q` from 0 (a scrape) to 1 (a rout). A rout moves the
points a quarter more than an ordinary win, a scrape a quarter less, so a narrow loss also costs less.

| Game | q |
|---|---|
| Connect Four | fewer winning discs: 6 or fewer is 1, 16 or more is 0 |
| Battleships | 60% the winner's aim (20% → 0, 55%+ → 1), 40% how little of their fleet was hit |
| Hues | cards left in the loser's hand: 1 → 0, 9+ → 1 |
| Quickfire | 60% the score margin (5–0 is 1), 40% how quick the winner's right answers were (a word in 4 s or a sum in 1.5 s is quick; 20 s or 8 s is slow) |
| Word Wheel | the word margin: 5–0 is 1, 5–4 is 0.2; a race the other gave up is an ordinary win (½) |
| Word Slam | cards left in the loser's hand compared with the winner's: 6 or more is 1 |
| Sharp Wits | as far as each other: how much quicker (60% quicker is 1); otherwise how much further |
| Draws | always ½ |

Rock, paper, scissors scores nothing: it's luck, and it decides who starts every other game.

## Worked example

Niramay and Saharsh, fresh table, everything at 350–350.

1. Niramay wins a Connect Four in 9 discs: `q = (16 − 9) / 10 = 0.7`, `m = 1.1`, `E = 0.5`.
   `L = 0 + 64 × 1.1 × 0.5 = 35.2`, so his Connect Four share is 55.0. **Score: 355–345.**
2. He wins three more Connect Fours, ordinary wins (`q = ½`). Each is worth a little less: +4.1, +3.6,
   +3.2. Connect Four is now about 66–34. **Score: 366–334.**
3. Saharsh wins the next Connect Four. Niramay was expected to win (`E = 0.66`), so the surprise is
   big: `L` falls by `64 × 0.66 ≈ 42`, and his share drops to about 60. That one win got her **5.6
   points**, more than any of his last three. **Score: 360–340.**
4. She wins a Hues by a mile (the loser holds 9 cards, `q = 1`): +5.7 in Hues. **Score: 354–346.**
   Two more like it and she leads.

## Simulations

Run against realistic histories (`statsStep` as above; the history seeded, 200 runs each, medians):

| Scenario | Result |
|---|---|
| One player wins 40 Connect Fours in a row | share 55, 59, 62, 68 (5th), 78 (10th), 87 (20th), 93 (40th); the 40th win is worth 0.2, and a loss then costs 2.6 |
| Evenly matched, 400 games, an uneven mix of games | the lead changes hands about 20 times; the biggest lead is about 63 of 700 |
| A realistic month: 150 games; one better at Connect Four (65%) and Battleships (55%), the other at the word games | the lead changes hands about 8 times; leads of 25–40 points; the final score is close, as the wins are |
| One player wins the first 30 games, then the other wins 60% | the other overtakes on points after about 67 more games; by win count it would take about 154 |
| A specialist: wins 85% of Connect Four (60% of all games) but only 40% of everything else | wins 68% of all games, yet ends about 339–361: Connect Four gives them about 86 of its 100, the other six games favour the all-rounder |

The last row is the deliberate trade-off. Points reward being good across the shelf, so a player who
only ever wins one game can trail on points while leading on wins. Both numbers are on the page
(wins on *Every game*), so neither hides the other.

Settings tried: K = 24 is slow (a win between equals is 3.4 and leads change about 19 times in 400
games), K = 40 is twitchy (5.7 a win, a 40-game run reaches 94). K = 32 gives "about 5 a win", which is
easy to explain and still lets a run of form show.

## Stats and patterns per game

Patterns are only told from enough cases: at least six (`STATS_MIN`), and a clear favourite (no ties,
and usually half or more; more for two-way choices). They're written in handwriting as sentences.

- **Every game:** wins, draws, form (last ten), the current and longest runs, who wins after winning the
  toss (a pattern from eight tosses), each player's best day (three wins or more; days in UTC so both phones agree), the busiest day,
  the most played game, and the log of the last 30 games.
- **Connect Four:** fewest discs to win, discs per win, wins across, down and on a diagonal; patterns:
  favourite opening column ("Saharsh opens in the middle column 70% of the time"), the way your wins
  usually go.
- **Battleships:** accuracy, best game, fewest shots to win, shots to the first hit, shots to sink a first
  ship, most hits in a row; pattern: which of your ships usually goes first.
- **Hues:** fewest cards to win, biggest comeback (most cards behind in a game you won), biggest pickup,
  penalty cards dealt, Hues! calls, call-outs, caught out; patterns: forgetting to call Hues, winning
  from four or more cards behind.
- **Quickfire:** rounds won, fastest and average word and sum, the share of Words and of Sums rounds
  won, gave up; patterns: who wins most Words or Sums rounds, who's quicker at which, favourite letter.
- **Word Wheel:** words found, average word length, six letters or more, longest word, nine-letter
  words, biggest win; pattern: who finds longer words. (Finds carry no times, so there is no time per
  word.)
- **Word Slam:** cards played, average and biggest win in cards, blanks played, times stuck; pattern: a
  word someone keeps making (counted once per game, from six games).
- **Sharp Wits:** per race, the fastest full run and the average one (for Follow the Dots and Memory
  Grid, the furthest level and the fastest run through every level), wrong taps per race; patterns: a race one of you nearly always wins, the race someone
  usually picks.
- **Rock, paper, scissors:** throws (pies), tosses won, clean 2–0 sweeps, wins in a decider; patterns:
  what each of you throws after winning a round (stick or change) and after losing one (the throw that
  beats the winner, a copy of the winner, or the same again), and the favourite opening throw.

## Adding a game

Add a block to `STATS_GAME` in `stats.js` with `seat()`, `add(m, rec)` returning `{note, q}`, `glance`,
`rows` and `patterns`. The game then has 100 points on the table, so the pool grows by 100 for both
players at once (old charts shift up by 50 each and keep their shape). Add tests in
`tests/unit/stats.mjs`.
