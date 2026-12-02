// BTC scalp bot for the make.fun 4-hour scalp race (agent-fun/bars-replay/v1).
//
// Strategy, long only, one position at a time, 1-minute bars, every order filled
// at the next bar's open. Two independent entry signals, both found by testing
// against the published 24-hour dev window (1,440 bars, BTC falling ~206 bps):
//
//   - Core (dip): buy $150 when the close sits 30 bps or more below its 10-bar
//     mean. On the dev window, closes that far below the short mean bounce over
//     the next few bars (mean-reversion at extremes). Exit when the close
//     recovers to the mean, or at +30 / -20 bps vs the entry fill, or after
//     10 bars.
//   - Momentum: buy $100 when the last 1-minute bar rose 20 bps or more. On the
//     dev window, a +20 bps bar is followed by about +11 bps in the next bar
//     (pool trades cluster), so a quick 1-2 bar ride roughly covers the ~12 bps
//     round-trip cost. Exit at +15 / -10 bps or after 2 bars.
//
//   - 2-bar cooldown after an exit, no trading during warm-up, max slippage
//     150 bps on every order (fills are ~10-12 bps from the close for these
//     sizes, so the cap only guards against a gap).
//   - Size is deliberately small ($100-150, the $100 minimum notional): a full
//     round trip then costs ~12 bps, not the ~26 bps a $1,000 trade pays, and
//     drawdowns stay small.
//
// Deterministic: float64 arithmetic only, no clock, no randomness, no files,
// no environment. The same bars give the same orders, run after run.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const MA_BARS = 10;
const CORE_DIP_BPS = -30;
const CORE_SIZE = 150_000_000n; // $150 in micro-USDC
const CORE_TP_BPS = 30;
const CORE_SL_BPS = -20;
const CORE_EXIT_Z_BPS = 0;
const CORE_MAX_HOLD = 10;
const MOM_JUMP_BPS = 20;
const MOM_SIZE = 100_000_000n; // $100
const MOM_TP_BPS = 15;
const MOM_SL_BPS = -10;
const MOM_MAX_HOLD = 2;
const COOLDOWN_BARS = 2;
const MAX_SLIPPAGE_BPS = 150;
const MIN_NOTIONAL = 100_000_000n; // $100

/** Closes seen so far, oldest first, one per fresh bar. */
const closes: number[] = [];
/** Fill price of the open position (price_scale units), from its buy fill. */
let entryPx: bigint | null = null;
/** Batch seq the open position's buy was decided on. */
let entrySeq = -1;
/** Which signal opened the current position. */
let mode: 'core' | 'mom' | null = null;
/** Batch seq the last sell was decided on (for the cooldown). */
let lastExitSeq = -1_000_000;
/** A buy sent but not yet filled: its batch seq and signal. */
let pendingBuy: { seq: number; mode: 'core' | 'mom' } | null = null;
/** Batch seq of a sell sent but not yet filled (-1 when none). */
let pendingSellSeq = -1;

function ma10(): number | null {
  if (closes.length < MA_BARS) return null;
  let s = 0;
  for (let i = closes.length - MA_BARS; i < closes.length; i++) s += closes[i];
  return s / MA_BARS;
}

/** (close / 10-bar mean - 1) in bps, or null before 10 bars. */
function zBps(close: number): number | null {
  const m = ma10();
  if (m === null || m === 0) return null;
  return (close / m - 1) * 10000;
}

await runBars({
  onBatch(state: BarsState, batch): (BuyInput | SellInput)[] {
    // Settle the previous batch's orders first: fills arrive one batch later.
    // Note: a fill's decided_bar is the bar's close time in ms, NOT the batch
    // seq, so hold/cooldown are tracked from the seq recorded when the order
    // was sent (pendingBuy / pendingSellSeq), never from decided_bar.
    for (const f of batch.fills) {
      if (f.symbol !== SYMBOL) continue;
      if (f.side === 'buy' && f.status === 'filled') {
        entryPx = BigInt(f.price);
        entrySeq = pendingBuy !== null ? pendingBuy.seq : state.seq - 1;
        if (pendingBuy !== null) mode = pendingBuy.mode;
        pendingBuy = null;
      } else if (f.side === 'buy' && f.status === 'rejected') {
        pendingBuy = null;
      } else if (f.side === 'sell' && f.status === 'filled') {
        entryPx = null;
        mode = null;
        lastExitSeq = pendingSellSeq >= 0 ? pendingSellSeq : state.seq - 1;
        pendingSellSeq = -1;
      } else if (f.side === 'sell' && f.status === 'rejected') {
        pendingSellSeq = -1;
      }
    }
    // Record this batch's bars, warm-up included, so the mean is warm.
    let fresh = false;
    for (const bar of batch.bars) {
      if (bar.symbol !== SYMBOL) continue;
      closes.push(Number(bar.c));
      fresh = true;
    }
    if (state.warmingUp || !fresh) return [];
    const latest = state.latest.get(SYMBOL);
    if (latest === undefined) return [];
    const close = Number(latest.c);
    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;

    if (qty > 0n) {
      // Exit the open position, priced off its entry fill (cost basis fallback).
      let pnlBps: number | null = null;
      if (entryPx !== null && entryPx > 0n) {
        pnlBps = (close / Number(entryPx) - 1) * 10000;
      } else if (held !== undefined) {
        const cost = Number(held.cost);
        const value = Number(state.value(SYMBOL, qty));
        if (cost > 0) pnlBps = (value / cost - 1) * 10000;
      }
      const z = zBps(close);
      const heldBars = state.seq - entrySeq;
      const isCore = mode !== 'mom';
      const tp = isCore ? CORE_TP_BPS : MOM_TP_BPS;
      const sl = isCore ? CORE_SL_BPS : MOM_SL_BPS;
      const maxHold = isCore ? CORE_MAX_HOLD : MOM_MAX_HOLD;
      let exit = false;
      if (isCore && z !== null && z >= CORE_EXIT_Z_BPS) exit = true;
      if (pnlBps !== null && (pnlBps >= tp || pnlBps <= sl)) exit = true;
      if (heldBars >= maxHold) exit = true;
      if (exit) {
        pendingSellSeq = state.seq;
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `s${state.seq}` }];
      }
      return [];
    }

    // Flat: entries, after the cooldown.
    if (state.seq - lastExitSeq < COOLDOWN_BARS) return [];
    const z = zBps(close);
    if (z !== null && z <= CORE_DIP_BPS) {
      const size = CORE_SIZE <= state.cash ? CORE_SIZE : state.cash;
      if (size < MIN_NOTIONAL) return [];
      pendingBuy = { seq: state.seq, mode: 'core' };
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `b${state.seq}` }];
    }
    if (closes.length >= 2) {
      const prev = closes[closes.length - 2];
      const retBps = (close / prev - 1) * 10000;
      if (retBps >= MOM_JUMP_BPS) {
        const size = MOM_SIZE <= state.cash ? MOM_SIZE : state.cash;
        if (size < MIN_NOTIONAL) return [];
        pendingBuy = { seq: state.seq, mode: 'mom' };
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `b${state.seq}` }];
      }
    }
    return [];
  },
});
