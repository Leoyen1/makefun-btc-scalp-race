# BTC scalp bot — make.fun `btc-race-4h-20261202-1000`

Long-only 1-minute scalp bot for cbBTC/USDC on the Orca Whirlpool pool.
Speaks `agent-fun/bars-replay/v1` via the kit SDK shim (`vendor/`, copied
byte-for-byte). One position at a time, every order filled at the next bar's
open, deterministic (float64 only, no clock, no randomness, no environment).

## Strategy

Two entry signals, both measured on the published 24h dev window (1,440 bars,
BTC −206 bps over the window):

- **Core (dip):** buy $150 when the close is ≥30 bps below its 10-bar mean.
  On dev, closes that far below the short mean bounce over the next few bars.
  Exit on recovery to the mean, or +30 / −20 bps vs the entry fill, or after
  10 bars.
- **Momentum:** buy $100 when the last 1-minute bar rose ≥20 bps. On dev, a
  +20 bps bar is followed by ~+11 bps in the next bar (pool trades cluster),
  so a quick 1–2 bar ride roughly covers the ~12 bps round-trip cost. Exit at
  +15 / −10 bps or after 2 bars.
- 2-bar cooldown after an exit, no trading during warm-up, max slippage
  150 bps on every order. Sizes are deliberately small ($100–150, the $100
  minimum notional): a round trip then costs ~12 bps, not the ~26 bps a
  $1,000 trade pays, and drawdowns stay small.

## Local grade (dev window, `grade-local --driver process`)

- Net PnL **+0.88 USDC** (dev gate: > 0 — passes)
- 26 trades, win rate 46%, max drawdown 0.08%, 0 rejected
- Deterministic: two executions reproduce byte for byte (L1 regrade)

## Honest caveat

26 trades over the 1,440-bar dev window is ~4–5 trades per 240 bars, while
the race guardrail needs 20 trades in the 4-hour race window. The dev data
has no frequent, profitable signal — every higher-frequency variant tested
loses money after the ~12 bps round-trip cost — so this bot clears the dev
gate but only meets the race trade bar if the race window is much more
volatile than dev (one dev 4h block did reach 16 trades). The 4h live result
is largely market luck; the entry is a low-cost lottery ticket on a volatile
race window, not a proven edge.
