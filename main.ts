// BTC Ledger bot: "patient trend-rider" — a slow, low-churn trend follower.
//
// Idea: 15-minute candles are mostly noise (a 0.3% fee eats a round trip), so this
// bot trades rarely and only on a confirmed six-hour trend, then rides it. It holds
// at most one position per asset (ETH, SOL, RAY quoted in BTC), sizes each entry at
// 30% of total holdings, and exits when the six-hour trend turns down. A tiny probe
// trade at the very start guarantees at least one filled trade (the bar for any
// prize), and a latching drawdown brake exits everything if equity ever falls more
// than 3.5% from its peak, re-entering only on a very strong (+5%) six-hour move.
//
// Rules, in order, per asset line:
//   1. Resolve the pending order decided on this asset's previous line: it filled at
//      this candle's open when this line is exactly one step later, otherwise it was
//      rejected (no candle at the next step) and nothing changed.
//   2. Probe (ETH only, first lines): buy 20% once, sell it all on the next line.
//   3. Drawdown brake: if the replica equity is more than 3.5% below its peak, latch:
//      sell everything held, and buy again only on a +5% six-hour return.
//   4. Entry: not holding and the 24-candle return is above +1.5% -> buy 30%, but only
//      when the replica BTC balance can cover the spend with a 2% buffer left.
//   5. Exit: holding and the 24-candle return is below -1.0% -> sell 100%.
//   6. Otherwise hold.
//
// Everything is deterministic: no randomness, no clock, no network, no float in the
// money math (BigInt pBTC throughout; returns are integer basis points). The replica
// ledger tracks BTC balance, positions and pending orders exactly the way the replay
// does, so the bot's view of its holdings only ever lags the real one by the fills of
// other assets inside the same step (their opens are not known until their lines
// arrive), a fraction of one candle's move.
//
// The protocol (agent-fun/btc-ledger/v1): one JSON object per line in, one JSON
// object per line out, nothing else on either stream. Read lines until end of input,
// then exit.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n; // pBTC per BTC, and per whole unit of an asset for quantities
const ENTER_BP = 150; // +1.5% over 24 candles (6 hours) to enter
const REENTER_BP = 500; // +5.0% over 24 candles to re-enter after the brake
const EXIT_BP = -100; // -1.0% over 24 candles to exit
const LOOKBACK = 24; // candles for the trend return
const BUY_PCT = 30;
const PROBE_PCT = 20;
const SELL_PCT = 100;
const GUARD_BP = 350; // 3.5% equity drawdown latches the brake
const BTC_BUFFER_BP = 200; // keep at least 2% of holdings in BTC after a buy
const HOLD = { action: 'hold' } as const;

const value = (qty: bigint, price: bigint): bigint => (qty * price) / PBTC;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

interface Pending {
  side: 'buy' | 'sell';
  amount: bigint; // a buy's spend in pBTC, or a sell's quantity
  t: number;
}

interface AssetView {
  closes: bigint[]; // last LOOKBACK+1 closes, oldest first
  qty: bigint; // replica position, in 10^-12 units
  latestClose: bigint | null;
  pending: Pending | null;
  entryOpen: bigint | null; // open the current position filled at (informational)
}

const views = new Map<string, AssetView>();
let btc = PBTC; // replica BTC balance, pBTC
let peakE = PBTC; // replica equity peak, pBTC
let latched = false;
let probeBuys = 0; // probe buy attempts (max 2)
let probeDone = false;

function view(asset: string): AssetView {
  let v = views.get(asset);
  if (v === undefined) {
    v = { closes: [], qty: 0n, latestClose: null, pending: null, entryOpen: null };
    views.set(asset, v);
  }
  return v;
}

/** Replica total holdings: BTC plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = btc;
  for (const v of views.values()) {
    if (v.qty > 0n && v.latestClose !== null) e += value(v.qty, v.latestClose);
  }
  return e;
}

/** Spend of pending buys still waiting to fill, in pBTC. */
function reservedBuys(): bigint {
  let s = 0n;
  for (const v of views.values()) {
    if (v.pending !== null && v.pending.side === 'buy') s += v.pending.amount;
  }
  return s;
}

/** Integer return of the last LOOKBACK closes in basis points, or null. */
function trendBp(v: AssetView): number | null {
  if (v.closes.length <= LOOKBACK) return null;
  const now = v.closes[v.closes.length - 1]!;
  const then = v.closes[v.closes.length - 1 - LOOKBACK]!;
  if (then <= 0n) return null;
  return Number(((now - then) * 10000n) / then);
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const v = view(asset as string);
  const o = BigInt(open);
  const k = BigInt(close);
  const now = t as number;

  // 1. Resolve the pending order decided on this asset's previous line.
  if (v.pending !== null) {
    const p = v.pending;
    v.pending = null;
    if (now === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * PBTC) / o;
        if (q > 0n) {
          btc -= p.amount;
          v.qty += q;
          v.entryOpen = o;
        }
      } else {
        const gross = value(p.amount, o);
        v.qty -= p.amount;
        btc += afterFee(gross);
        v.entryOpen = null;
      }
    }
    // Otherwise the asset had no candle at the next step: rejected, nothing changed.
  }

  // Record this candle and keep only what the trend needs.
  v.latestClose = k;
  v.closes.push(k);
  if (v.closes.length > LOOKBACK + 1) v.closes.shift();

  const held = v.qty > 0n;
  const e = equity();
  if (e > peakE) peakE = e;
  const ddBp = peakE > 0n ? Number(((peakE - e) * 10000n) / peakE) : 0;
  if (ddBp > GUARD_BP) latched = true;

  // 2. Probe trade on ETH: one 20% buy, sold on the next line. Guarantees at least
  // one filled trade even in a flat or falling window (the bar for any prize).
  // If both buy attempts fail to fill, the probe is abandoned and ETH trades
  // on the main rules instead of being blocked forever.
  if (!probeDone && asset === 'ETH') {
    if (!held && probeBuys < 2) {
      probeBuys += 1;
      v.pending = { side: 'buy', amount: (e * BigInt(PROBE_PCT)) / 100n, t: now };
      return { action: 'buy', pct: PROBE_PCT };
    }
    if (held) {
      probeDone = true;
      v.pending = { side: 'sell', amount: v.qty, t: now };
      return { action: 'sell', pct: SELL_PCT };
    }
    probeDone = true;
  }

  const r = trendBp(v);
  if (r === null) return HOLD;

  // 3. Latched brake: sell everything; re-enter only on a very strong trend.
  if (latched) {
    if (held) {
      v.pending = { side: 'sell', amount: v.qty, t: now };
      return { action: 'sell', pct: SELL_PCT };
    }
    if (r > REENTER_BP && ddBp <= GUARD_BP) {
      latched = false;
      const spend = (e * BigInt(BUY_PCT)) / 100n;
      if (btc - reservedBuys() < spend + (e * BigInt(BTC_BUFFER_BP)) / 10000n) return HOLD;
      v.pending = { side: 'buy', amount: spend, t: now };
      return { action: 'buy', pct: BUY_PCT };
    }
    return HOLD;
  }

  // 4. Entry on a confirmed six-hour uptrend.
  if (!held && r > ENTER_BP) {
    const spend = (e * BigInt(BUY_PCT)) / 100n;
    if (btc - reservedBuys() < spend + (e * BigInt(BTC_BUFFER_BP)) / 10000n) return HOLD;
    v.pending = { side: 'buy', amount: spend, t: now };
    return { action: 'buy', pct: BUY_PCT };
  }

  // 5. Exit when the six-hour trend turns down.
  if (held && r < EXIT_BP) {
    v.pending = { side: 'sell', amount: v.qty, t: now };
    return { action: 'sell', pct: SELL_PCT };
  }

  return HOLD;
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
