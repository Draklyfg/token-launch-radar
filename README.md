# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Draklyfg/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Draklyfg/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Every protocol that records no token yet, ranked by what its launch would be worth — with the
working shown and a farm plan for every row.

The program reads a sealed snapshot of the protocol universe (DefiLlama's protocol list, frozen by
the competition) and scores every protocol whose record shows no token: no market cap, no CoinGecko
id, no symbol. That set always covers the snapshot's watchlist and reaches below its floor to the
smaller pre-token protocols a radar exists to catch early.

## The model

A protocol that already trades gives the market's own answer to "what is a token on this much TVL
worth": its market cap over its TVL. The model reads that answer off the snapshot itself, category
by category, and applies it to the protocols that have not launched:

```
implied value = TVL x peer multiple x launch prior x momentum x maturity x chain breadth x derivative factor
```

- **Peer multiple** — the median market-cap/TVL ratio of the category's token-bearing protocols
  (the global median when a category has fewer than three such peers), clamped to [0.03, 1.5].
- **Launch prior** — how often the category's protocols already bear tokens, mapped to a factor.
  Categories that launch often earn a higher prior; ones that mostly never do are discounted.
- **Momentum** — the protocol's 7-day TVL change, clamped, at a 0.45 weight.
- **Maturity** — tracked age from the snapshot's `listed_at`, saturating at three years.
- **Chain breadth** — a small premium per additional chain, up to five.
- **Derivative factor** — a wrapped, staked or bridged product of a token that already trades is
  not waiting on a launch of its own: WBTC is Bitcoin on Ethereum, and its TVL is already priced
  inside Bitcoin's market cap. Such protocols stay on the board, badged as derivatives, at a 0.01
  factor — at most a thin governance claim would ever be worth a cent on their peer-priced dollar.

No protocol name is special-cased: the same code scores any snapshot of the same shape, including a
future one whose protocols do not exist yet. Each row's farm plan is likewise derived from its own
record (category, chains, TVL, age, momentum), never from a hand-written list.

## Run it

Node 22.18 or later, standard library only:

```
node main.ts --input <snapshot.json|directory>
```

Outside the grader's container, set `MAKEFUN_OUTPUT_DIR` to choose where the hand-in is written
(it defaults to `/output`). The program writes `board.json` (the ranked board), `data.js` (the
dashboard's dataset), a copy of `dashboard/` and `screenshots/`, and `dossier.json` built with the
vendored library in `vendor/`. Two runs on the same snapshot write the same bytes.

## The dashboard

Open `dashboard/index.html` from the program's output (it reads `../data.js`): the ranked board
with search, category and chain filters, a watchlist-only view and re-sorting; a detail view for
every protocol showing each factor of its implied value and its farm plan; the category evidence
table the multiples came from; and an "Already trading" view of the live-token protocols whose
market caps anchor the model.

A protocol is listed when its record in the snapshot shows no token — read that as "records no
token", never as proof none exists. Implied values are this model's stated claim, not a prediction
that any token will launch, and farm plans are checklists, not financial advice.

## Layout

- `main.ts` — the entrypoint: snapshot in, hand-in out.
- `lib/model.ts` — the model: peer multiples, factors, farm plans, gate self-check.
- `dashboard/` — the static page (no network, no framework).
- `screenshots/` — the board, a detail view and a filtered view, as handed in.
- `vendor/makefun-board.ts` — the competition's dossier library, vendored byte for byte.

MIT licensed — see `LICENSE`.

---

<sub>Built for a make.fun bounty: [Build the best token launch radar](https://make.fun/c/token-radar-01) · [Build software for cash rewards](https://make.fun/r/5w65hma6)</sub>
