# Token Radar — radar-2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/tarik-tty/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/tarik-tty/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A program plus the dashboard it writes: every pre-token protocol in a sealed DefiLlama
snapshot, ranked by implied value, with a farm plan for each one.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22.18 or later, standard library only. It reads the snapshot (758 protocols at or
above $5M of TVL, fetched 2026-11-14), writes `board.json` (198 ranked rows), `data.js`
(the dashboard's dataset), copies `dashboard/` and `screenshots/` to the output, and
writes `dossier.json` with the vendored make.fun library (`vendor/makefun-board.ts`,
the kit's copy byte for byte). Two runs write the same bytes.

## The model

Implied value follows only from the snapshot's own figures:

```
implied = round(tvl_usd x 0.22
  x (1 + clamp(change_7d, -50, 150) / 100 x 0.6)
  x (0.55 + min(age_days, 1460) / 1460 x 0.45)
  x (1 + 0.04 x min(chains - 1, 5)))
```

- **Size** — TVL x 0.22: the economy a token would price.
- **Momentum** — seven-day TVL change, clamped and weighted 0.6.
- **Maturity** — time since first listed (unknown age counts as 365 days): a longer run
  with no token is more to price.
- **Reach** — each extra chain adds 4%, up to 5 extra chains.

No protocol name is special-cased. The dashboard recomputes every row in the page and
checks the number against board.json.

## Who counts as a launch candidate

A protocol that records no token (no market cap, no CoinGecko id, no symbol) and is not
a wrapped, staked or bridged product of a token that already trades — the same rule the
snapshot's watchlist uses, applied to every row: no Bridge, Canonical Bridge, Liquid
Staking, Liquid Restaking, Restaked BTC or CEX category; no version marker at the end of
its name; no whole word wrapped, staked or staking; no exchange name at its start. That
keeps wrapped assets (WBTC, USDT0), exchange bridges and canonical bridges off a board
about launches that have not happened yet. The board covers all 40 watchlist protocols
and 158 more candidates below the floor.

## The dashboard

`dashboard/` is a static page with no network and no framework: a sortable, filterable
board (search, category, chain, watchlist-only), a top-three spotlight, a detail view
for every protocol with its model breakdown and six-step farm plan, a live-token view
for protocols that already trade (by market cap, set aside from the ranking), and a
panel stating the model and the candidate rule. `screenshots/` holds the three views
the requirements ask for: the board, a detail view, and a filtered view.

## Files

- `main.ts` — entrypoint: snapshot in, board, data, dashboard, screenshots, dossier out.
- `lib/model.ts` — the snapshot parser, the candidate rule, the value model, the farm
  plans, the board builder.
- `vendor/makefun-board.ts` — make.fun's dossier library, as the kit ships it.
- `dashboard/` — `index.html`, `app.css`, `app.js`: the page.
- `screenshots/` — `1-board.png`, `2-detail.png`, `3-filtered.png`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=f1vf9e00&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
