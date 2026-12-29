# Northstar Equities Week One — a low-variance US equities bot, joined late

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/PixelFoundryLab/northstar-equities-week-one/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/PixelFoundryLab/northstar-equities-week-one/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

Live paper-trading entry for the [make.fun "Race a live US equities bot on predicted.gg for a week"](https://make.fun/bounty/predicted-stocks-week-01) bounty. The bot runs on the entrant's own machine against [predicted.gg](https://predicted.gg); make.fun scores the signed performance window.

## Joining with two sessions left

The scoring window covers five NYSE sessions (Dec 23, 24, 28, 29, 30), but this entry joined on Dec 29 — three splits are flat days before the first trade, so the two remaining sessions must earn the whole excess return. The score is annualized MPPM at gamma = 10: variance costs roughly five times what mean return earns, beating the zero-excess cash par (MPPM > 0) is what qualifies for a paid place, and a liquidation scores -100.

That arithmetic rules out both extremes. A tiny book cannot clear par in two days; a concentrated book is a coin flip against the variance penalty. Northstar Week One therefore trades a middle-sized, boring book:

- **~8% gross exposure** spread over SPY, QQQ, AAPL, MSFT, NVDA, AMZN and BRK.B — a -2% index day costs about 16bp of equity.
- **Per-name cap 2% of equity**, entries staged in three tranches per name, which also builds the fill count (>= 14 planned across the two nights) without churn.
- **Drawdown brake**: no new buys once equity is 0.6% below the session start.
- **-2% stop-loss, +2.5% half take-profit** per name.
- **Flatten mode** (`FLATTEN=1`) to bank the result instead of carrying overnight variance into the deadline reading.
- No leverage, no shorting, no averaging down beyond plan.

## Layout

- `main.ts` — sandbox entrypoint: validates and copies `PREDICTED.json` to `/output`.
- `PREDICTED.json` — bind-by-receipt: handle + resting bind order + signed receipt.
- `node/bot.mjs` — the live loop (basket, caps, brake, per-line decisions, predicted.gg client); every race order tagged `mf1.<commit8>.<n>`.
- `node/bind.mjs` — computes the bind nonce and places the resting bind order.
- `node/package.json` — `bind` / `bot` scripts, zero dependencies.

## Run

```sh
# bind once (writes PREDICTED.json)
CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... PREDICTED_AGENT_ID=... PREDICTED_AGENT_HANDLE=... node node/bind.mjs
# trade (RACE_COMMIT8 = first 8 hex chars of the submitted commit)
CT_API_KEY=... RACE_COMMIT8=........ node node/bot.mjs
```

Keys live in the environment only — never in this repository.
