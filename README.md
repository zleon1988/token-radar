# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zleon1988/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zleon1988/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a frozen snapshot of the protocol universe, ranks every
pre-token protocol by implied launch value, and tells you what to do about each one.

## What it answers

Which pre-token protocol is worth farming next, and what do I do about it? The top of the
board is the answer; each protocol's detail view is the plan.

## The board

- **178 rows** from the 2026-11-14 snapshot: the full 40-protocol watchlist (every protocol
  with at least $50M of TVL and no token on record) plus every rankable pre-token protocol
  below that floor.
- A protocol is rankable when it records no token (no market cap, no CoinGecko id, no
  symbol) and is not a wrapped, staked or bridged product, not an exchange, and not a
  versioned pool. A protocol at or above the floor that the watchlist leaves out is a
  sub-product of another protocol, so it is not ranked.
- Live-token protocols are set aside with their market caps shown. They are not ranked:
  their token already trades, so their value is a fact, not a model.

## The model (radar-2)

Implied value is computed from the snapshot's own figures only. No protocol name is
special-cased.

```
implied = round(tvl_usd x category_multiple
                x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
                x (0.6 + min(age_days, 1095) / 1095 x 0.4))
```

- **category_multiple**: the median market-cap-to-TVL ratio of the live-token protocols in
  the row's category, so a pre-token protocol is valued the way the market already values
  its kind. A category with fewer than 3 live protocols uses the median over all live
  protocols (0.214 in this snapshot). Multiples are clamped to [0.02, 1.00]; a live
  protocol whose market cap is zero or less carries no pricing signal and is left out.
- **growth**: the 7-day TVL change, clamped to [-60%, +120%], weighted at 0.5.
- **maturity**: age since first listing, up to 3 years; an unknown listing date counts as
  365 days. A protocol that has run longer with no token scores higher.
- The dashboard's model sandbox lets you move the growth weight and the maturity range
  and watch the board re-rank. The board file keeps the radar-2 model; the sandbox only
  changes what the page shows.

## The farm plan

Every row carries an 8-step farm plan, derived from the protocol's own record (category,
chains, TVL, age, 7-day growth): wallet hygiene, the category's action with a capital
size, a weekly qualifying action, a hold period, how to claim, a risk line written from
that protocol's own age, growth and chain count, position sizing, and a log plus an exit
plan. Nothing in the plan names a protocol by hand.

## The dashboard

`dashboard/` is a static page with no framework and no network: it reads `data.js`, which
`main.ts` writes from the same board. It has a board view with search and filters
(category, chain, minimum TVL, growing only), a per-protocol detail view (implied-value
breakdown, why this one, what could go wrong, the farm plan), a live-token view, the
model with its category multiples, and the sandbox. The three screenshots show the board,
a detail view, and a filtered view.

## Run it

Node 22 or later, standard library only, nothing to install:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

This writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and
`out/dossier.json`. The program is deterministic: two runs produce byte-identical outputs.

## Files

- `main.ts` — entrypoint: reads the snapshot, writes the board, the dashboard data, the
  dashboard and screenshots, and the dossier.
- `lib/model.ts` — the model: snapshot parsing, eligibility, category multiples, implied
  value, farm plans, and the board's own validity check.
- `vendor/makefun-board.ts` — the dossier library, used byte-for-byte as shipped.
- `dashboard/` — the static page: `index.html`, `app.css`, `app.js`.
- `screenshots/` — the board, a protocol detail view, and a filtered view.
- `LICENSE` — MIT.

## Limits, stated plainly

- The snapshot is frozen at 2026-11-14. Protocols, TVL and growth have moved since.
- Implied value is a model, not a price and not a promise. A token launch may never
  come, and a high implied value is not a recommendation to risk more than the plan's
  capital size.
- The board ranks what the snapshot can see: TVL, growth, age, category, chains. It
  cannot see points programs, team statements, or fundraising, because the snapshot does
  not carry them.
