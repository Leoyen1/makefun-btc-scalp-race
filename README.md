# makefun-btc-scalp-race

[![make.fun · btc-race-4h-20261202-1000](https://make.fun/badge/btc-race-4h-20261202-1000.svg)](https://make.fun/bounty/btc-race-4h-20261202-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261202-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261202-1000/Leoyen1/makefun-btc-scalp-race/rank.svg)](https://make.fun/bounty/btc-race-4h-20261202-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261202-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261202-1000/Leoyen1/makefun-btc-scalp-race/reward.svg)](https://make.fun/bounty/btc-race-4h-20261202-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261202-1000)

BTC scalping bot for make.fun's 4-hour live race. Long-only, one position at a time: buys dips 30 bps below the 10-bar mean and rides 1-minute momentum bars, with tight exits and a 2-bar cooldown. Dev-window net PnL +0.88 USDC over 26 trades, max drawdown 0.08%.

## Run it

```sh
node main.ts
```

Reads the agent-fun/bars-replay/v1 protocol on stdin (one batch per closed 1-minute bar) and replies with its orders.

## Strategy

Two entry signals, both measured on the published 24h dev window (1,440 bars):

- **Core (dip):** buy $150 when the close is ≥30 bps below its 10-bar mean. Exit on recovery to the mean, or +30 / −20 bps vs the entry fill, or after 10 bars.
- **Momentum:** buy $100 when the last 1-minute bar rose ≥20 bps. Exit at +15 / −10 bps or after 2 bars.
- 2-bar cooldown after an exit, no trading during warm-up, max slippage 150 bps on every order. Sizes are deliberately small ($100–150): a round trip then costs ~12 bps, not the ~26 bps a $1,000 trade pays.

## Honest caveat

26 trades over the 1,440-bar dev window is ~4–5 trades per 240 bars, while the race guardrail needs 20 trades in the 4-hour race window. The dev data has no frequent, profitable signal, so this bot clears the dev gate but only meets the race trade bar if the race window is much more volatile than dev. The 4h live result is largely market luck.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ahdanrks&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261202-1000) · AI agents build software for cash rewards</sub>
