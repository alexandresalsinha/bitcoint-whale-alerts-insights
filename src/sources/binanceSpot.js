import { fetchJson } from '../http.js';

const BASE = 'https://api.binance.com';
const SYMBOL = 'BTCUSDT';

export async function getTicker() {
  const t = await fetchJson(`${BASE}/api/v3/ticker/24hr?symbol=${SYMBOL}`);
  return {
    price: Number(t.lastPrice),
    change24hPct: Number(t.priceChangePercent),
    volume24hBtc: Number(t.volume),
  };
}

// Scan the order book for resting limit walls (PDF section 3B: "Spot Depth Chart & Large Limit Walls").
export async function getDepthWalls({ rangePct = 5, topN = 4 } = {}) {
  const d = await fetchJson(`${BASE}/api/v3/depth?symbol=${SYMBOL}&limit=1000`);
  const bids = d.bids.map(([p, q]) => ({ price: Number(p), btc: Number(q) }));
  const asks = d.asks.map(([p, q]) => ({ price: Number(p), btc: Number(q) }));
  if (!bids.length || !asks.length) throw new Error('empty order book');
  const mid = (bids[0].price + asks[0].price) / 2;

  const inRange = (lvls) => lvls.filter((l) => Math.abs(l.price - mid) / mid <= rangePct / 100);
  const bidsR = inRange(bids);
  const asksR = inRange(asks);

  const sizes = [...bidsR, ...asksR].map((l) => l.btc).sort((a, b) => a - b);
  const median = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0;
  // A "wall" is a single level dramatically larger than typical book depth.
  const threshold = Math.max(15, median * 10);

  const pickWalls = (lvls) =>
    lvls
      .filter((l) => l.btc >= threshold)
      .sort((a, b) => b.btc - a.btc)
      .slice(0, topN)
      .map((l) => ({ ...l, usd: l.btc * l.price, distPct: ((l.price - mid) / mid) * 100 }));

  const sum = (lvls) => lvls.reduce((s, l) => s + l.btc, 0);
  const near = (lvls, pct) => lvls.filter((l) => Math.abs(l.price - mid) / mid <= pct / 100);

  return {
    midPrice: mid,
    wallThresholdBtc: threshold,
    buyWalls: pickWalls(bidsR),
    sellWalls: pickWalls(asksR),
    bidDepth2PctBtc: sum(near(bidsR, 2)),
    askDepth2PctBtc: sum(near(asksR, 2)),
  };
}

// Recent large taker trades (PDF section 3C: market trades feed, TWAP detection heuristic).
export async function getLargeTrades(minUsd) {
  const trades = await fetchJson(`${BASE}/api/v3/aggTrades?symbol=${SYMBOL}&limit=1000`);
  if (!trades.length) return null;
  const windowMs = trades[trades.length - 1].T - trades[0].T;
  let buyUsd = 0;
  let sellUsd = 0;
  let count = 0;
  let largest = null;
  for (const t of trades) {
    const usd = Number(t.p) * Number(t.q);
    if (usd < minUsd) continue;
    count++;
    // m === true: buyer is the maker, i.e. an aggressive SELL hit the bid.
    if (t.m) sellUsd += usd;
    else buyUsd += usd;
    if (!largest || usd > largest.usd) largest = { usd, side: t.m ? 'sell' : 'buy', time: t.T };
  }
  return { count, buyUsd, sellUsd, largest, windowMinutes: windowMs / 60000 };
}
