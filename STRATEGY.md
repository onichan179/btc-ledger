# BTC Ledger bot: patient trend-rider

A paper-trading bot for the make.fun bounty **"BTC Ledger: Trade 3 Assets, Keep the
Most BTC"**. It starts with 1 BTC of paper money and trades ETH, SOL and RAY quoted
in BTC on 15-minute candles, paying a 0.3% fee per trade. The score is the final BTC
times one minus the worst drawdown, so this bot is built to keep drawdown shallow
first and to catch a real trend second.

## How it decides

One decision per candle line, in this order:

1. **Settle the previous order.** An order decided on this asset's previous line
   filled at this candle's open when this line is exactly one step later; otherwise
   the asset had no candle at the next step and the order was rejected. The bot
   tracks its own replica ledger (BTC balance, positions, pending orders) the same
   way the replay does, so it always knows what it holds.
2. **Probe trade (ETH, first lines only).** Buy 20% once, sell it all on the next
   line. This guarantees at least one filled trade — the bar for any prize — even
   in a flat or falling window where the trend rules never fire. If both buy
   attempts fail to fill, the probe is abandoned and ETH trades on the main rules.
3. **Drawdown brake (latching).** If replica equity falls more than 3.5% below its
   peak, the bot sells everything it holds and stops buying until some asset's
   24-candle return exceeds +5% *and* the drawdown is back under 3.5%.
4. **Entry.** Not holding, and the asset's 24-candle return (6 hours) is above
   +1.5%: buy 30% of total holdings — but only when the replica BTC balance covers
   the spend with a 2% buffer left, so a buy is never rejected for insufficient BTC.
5. **Exit.** Holding, and the 24-candle return falls below −1.0%: sell 100%.
6. **Otherwise hold.**

## Why this shape

- 15-minute candles are mostly noise, and a round trip costs 0.6% in fees, so
  one-candle momentum churns itself to death: the kit's momentum baseline makes
  440 trades on the practice window and finishes at 0.79 BTC. This bot makes 11.
- A six-hour return is slow enough to ignore the noise and fast enough to catch a
  multi-day move in either direction. In a downtrend it simply stays in BTC.
- Sizing at 30% per asset caps the portfolio at 90% invested, keeps a BTC buffer,
  and keeps any single asset's dip from becoming a deep portfolio drawdown.

## Practice-window result (dev dataset, 1–4 Dec 2026)

Graded with the kit's own grader (`grade-local --driver process`, run twice,
identical result):

| | |
|---|---|
| Score | **1.0306 BTC** |
| Final BTC | 1.0484 BTC |
| Worst drawdown | 1.70% |
| Filled trades | 11 (ETH 3, SOL 1, RAY 7) |
| Rejected orders | 0 |

For comparison on the same window: the momentum baseline scores 0.6209 BTC
(440 trades, 21.2% drawdown) and holding scores 1.0000 BTC but with zero trades,
which ranks below every entry that traded and takes no prize.

## Determinism

No randomness, no clock, no network, no floats in the money math (BigInt pBTC
throughout; returns are integer basis points). The same candles always give the
same decisions, which is what the grader requires (it runs every entry twice).
