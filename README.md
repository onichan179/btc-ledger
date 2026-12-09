# btc-ledger

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/onichan179/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/onichan179/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A patient trend-rider bot for the make.fun bounty "BTC Ledger: Trade 3 Assets, Keep the Most BTC". It starts with 1 BTC of paper money, trades ETH, SOL and RAY quoted in BTC on 15-minute candles, and is scored on the BTC it keeps times one minus its worst drawdown. See [STRATEGY.md](STRATEGY.md) for how it decides.

Practice window (1–4 Dec 2026, kit grader): score **1.0306 BTC**, final 1.0484 BTC, worst drawdown 1.70%, 11 filled trades, 0 rejected.

## Run it

```sh
node main.ts
```

Reads one JSON candle per line on stdin, writes one JSON decision per line on stdout (`{"action":"hold"}`, `{"action":"buy","pct":N}` or `{"action":"sell","pct":N}`), then exits at end of input. Node 22+ (erasable TypeScript, no dependencies).

---

<sub>Entered on [make.fun](https://make.fun/?ref=6d7rxyjh&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
