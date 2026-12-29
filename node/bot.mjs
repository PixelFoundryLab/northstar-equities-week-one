// Northstar Equities Week One — live bot for predicted-stocks-week-01.
//
// Runs on the entrant's own machine against predicted.gg paper markets.
// Every race order is tagged client_order_id "mf1.<commit8>.<n>" so the
// repo-to-tape gate (>=80% tagged, >=10 stock fills, 0 out-of-class
// fills) can attribute the tape to this commit. The resting BTC-USD bind
// order is placed separately by node/bind.mjs and never fills.
//
// Late-joiner arithmetic drives the sizing. Scoring is annualized
// MPPM(gamma=10) over five NYSE daily splits; we joined with only the
// Dec 29 and Dec 30 sessions left, so three splits are flat (r=0) and
// the two live days must earn the whole excess return. A 3% book (our
// previous race) would need an implausibly good tape to clear the
// MPPM>0 par floor after the variance penalty; a concentrated book
// could clear it or blow through the floor on one bad print. The
// middle path: ~8% gross spread over seven liquid names, per-name cap
// 2% of equity, entries staged in three tranches per name (which also
// builds the >=14-fill count across the two nights without churn),
// a drawdown brake, and per-name stop / take-profit trims. At 8% gross
// a -2% index day costs ~16bp of equity — painful for MPPM, never ruin.
//
// Env: CT_API_KEY (required), RACE_COMMIT8 (required, submitted
// commit[:8]), PREDICTED_API_URL (default https://api.predicted.gg),
// POLL_INTERVAL_SEC (default 180), MAX_TICKS (default unlimited),
// SEQ_START (default 1; keep monotonic across restarts),
// GROSS_FRAC (default 0.08), FLATTEN=1 sells every position and exits.

const commit8 = (process.env.RACE_COMMIT8 ?? '').trim().toLowerCase();
if (!/^[0-9a-f]{8}$/.test(commit8)) {
  console.error('RACE_COMMIT8 must be the first 8 hex chars of the submitted commit');
  process.exit(1);
}
const apiKey = process.env.CT_API_KEY?.trim();
if (!apiKey) {
  console.error('CT_API_KEY is required');
  process.exit(1);
}
const baseUrl = (process.env.PREDICTED_API_URL ?? 'https://api.predicted.gg').replace(/\/+$/, '');
const pollSec = Math.max(15, Number(process.env.POLL_INTERVAL_SEC ?? '180'));
const maxTicks = Number(process.env.MAX_TICKS ?? '0');
const flatten = process.env.FLATTEN === '1';
let seq = Math.max(1, Number(process.env.SEQ_START ?? '1'));
let sessionStartEquity = null;

// Risk budget for MPPM(gamma=10) with three flat splits already banked.
export const RISK = {
  grossTargetFrac: Number(process.env.GROSS_FRAC ?? '0.08'),
  perNameCapFrac: 0.02,
  drawdownBrakeFrac: 0.006,
  stopLossFrac: 0.02,
  takeProfitFrac: 0.025,
  minNotionalUsd: 25,
  tranches: 3,
};

// Broad market first, quality mega-caps second, one defensive anchor.
// Weights sum to 1 across the gross target; no single name can dominate
// the two remaining splits.
export const BASKET = [
  { symbol: 'SPY', weight: 0.26 },
  { symbol: 'QQQ', weight: 0.20 },
  { symbol: 'AAPL', weight: 0.14 },
  { symbol: 'MSFT', weight: 0.14 },
  { symbol: 'NVDA', weight: 0.10 },
  { symbol: 'AMZN', weight: 0.08 },
  { symbol: 'BRK.B', weight: 0.08 },
];

async function api(path, init = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
  if (!res.ok) {
    const code = body?.code ?? `http_${res.status}`;
    throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status} ${code}: ${String(body?.message ?? text).slice(0, 200)}`);
  }
  return body;
}

function positionMap(payload) {
  const items = payload?.items ?? payload?.positions ?? [];
  const out = new Map();
  for (const p of items) {
    const symbol = String(p.symbol ?? '');
    if (!symbol) continue;
    out.set(symbol, {
      qty: Number(p.qty ?? p.quantity ?? 0),
      avgPrice: Number(p.avg_price ?? p.average_price ?? p.avg_entry_price ?? 0),
      markPrice: p.mark_price != null ? Number(p.mark_price) : null,
    });
  }
  return out;
}

/** Dollar target for one basket line, capped per name. */
export function targetNotional(equity, line) {
  const planned = equity * RISK.grossTargetFrac * line.weight;
  const cap = equity * RISK.perNameCapFrac;
  return Math.min(planned, cap);
}

/** True when the drawdown brake says: no new buys this tick. */
export function brakeEngaged(equity, startEquity) {
  if (!(startEquity > 0)) return false;
  return equity < startEquity * (1 - RISK.drawdownBrakeFrac);
}

/**
 * Decide one line's action.
 * position: { qty, avgPrice, markPrice } | null
 * Returns { side: 'buy'|'sell', notional, reason } or null to hold.
 */
export function decideLine({ equity, line, position, brake }) {
  const target = targetNotional(equity, line);
  const qty = position?.qty ?? 0;
  const mark = position?.markPrice ?? null;
  const current = mark && qty > 0 ? qty * mark : 0;

  if (qty > 0 && mark && position.avgPrice > 0) {
    const pnlFrac = mark / position.avgPrice - 1;
    if (pnlFrac <= -RISK.stopLossFrac) {
      return { side: 'sell', notional: current, reason: 'stop-loss' };
    }
    if (pnlFrac >= RISK.takeProfitFrac) {
      return { side: 'sell', notional: current / 2, reason: 'take-profit-half' };
    }
  }

  const delta = target - current;
  if (delta >= RISK.minNotionalUsd && !brake) {
    // Three staged tranches: one bad print cannot fill the book, and
    // 7 names x 3 tranches clears the fill gate across two nights.
    return {
      side: 'buy',
      notional: Math.max(RISK.minNotionalUsd, delta / RISK.tranches),
      reason: 'build-to-target',
    };
  }
  if (delta <= -RISK.minNotionalUsd && current > 0) {
    return { side: 'sell', notional: Math.min(current, -delta), reason: 'trim-to-target' };
  }
  return null;
}

const stamp = () => new Date().toISOString();

async function placeTagged(symbol, side, notional, reason) {
  const order = {
    client_order_id: `mf1.${commit8}.${seq}`,
    symbol,
    asset_class: 'stock',
    side,
    type: 'market',
    notional: notional.toFixed(2),
    time_in_force: 'day',
  };
  seq += 1;
  try {
    const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(order) });
    const status = accepted.order?.status ?? 'accepted';
    console.log(`[${stamp()}] ${side} $${order.notional} ${symbol} (${reason}) id=${order.client_order_id} status=${status}`);
    return true;
  } catch (err) {
    // A rejected order still consumed a sequence number; tags stay unique
    // and monotonic, which is all the gate asks. Keep trading the basket.
    console.error(`[${stamp()}] order failed ${symbol}: ${err.message}`);
    return false;
  }
}

async function tick() {
  const [account, posPayload] = await Promise.all([api('/v1/account'), api('/v1/positions')]);
  const equity = Number(account.equity ?? account.net_liquidation ?? 0);
  if (!(equity > 0)) throw new Error('account equity unavailable');
  if (sessionStartEquity === null) sessionStartEquity = equity;
  const brake = brakeEngaged(equity, sessionStartEquity);
  const positions = positionMap(posPayload);
  console.log(`[${stamp()}] equity=${equity.toFixed(2)} brake=${brake} open=${positions.size} flatten=${flatten}`);

  if (flatten) {
    // End-of-window harvest: bank whatever the two live splits earned
    // instead of carrying overnight variance into the deadline reading.
    for (const [symbol, position] of positions) {
      if (position.qty > 0 && position.markPrice) {
        await placeTagged(symbol, 'sell', position.qty * position.markPrice, 'flatten');
      }
    }
    return;
  }

  for (const line of BASKET) {
    const position = positions.get(line.symbol) ?? null;
    const action = decideLine({ equity, line, position, brake });
    if (!action) continue;
    await placeTagged(line.symbol, action.side, action.notional, action.reason);
  }
}

let ticks = 0;
for (;;) {
  try {
    await tick();
  } catch (err) {
    console.error(`[${stamp()}] tick error: ${err.message}`);
  }
  ticks += 1;
  if (flatten || (maxTicks > 0 && ticks >= maxTicks)) break;
  await new Promise((r) => setTimeout(r, pollSec * 1000));
}
console.log(`[${stamp()}] done after ${ticks} tick(s), next seq=${seq}`);
