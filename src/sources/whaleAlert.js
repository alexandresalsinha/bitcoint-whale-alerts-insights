import { fetchJson } from '../http.js';
import { config } from '../config.js';

// Optional: labeled large-transfer feed (requires free API key in WHALE_ALERT_API_KEY).
// The free plan allows roughly a 1-hour lookback.
export async function getWhaleAlertFeed() {
  if (!config.whaleAlertKey) return null;
  const start = Math.floor(Date.now() / 1000) - 3590;
  const url =
    `https://api.whale-alert.io/v1/transactions` +
    `?api_key=${config.whaleAlertKey}&min_value=10000000&start=${start}&currency=btc`;
  const json = await fetchJson(url);
  const txs = (json.transactions || []).map((t) => ({
    hash: t.hash,
    btc: t.amount,
    usd: t.amount_usd,
    time: t.timestamp * 1000,
    from: t.from?.owner || 'unknown',
    fromType: t.from?.owner_type || 'unknown',
    to: t.to?.owner || 'unknown',
    toType: t.to?.owner_type || 'unknown',
  }));
  let inflowBtc = 0;
  let outflowBtc = 0;
  for (const t of txs) {
    const toEx = t.toType === 'exchange';
    const fromEx = t.fromType === 'exchange';
    if (toEx && !fromEx) inflowBtc += t.btc;
    else if (fromEx && !toEx) outflowBtc += t.btc;
  }
  return { txs, inflowBtc, outflowBtc, netBtc: inflowBtc - outflowBtc, windowHours: 1 };
}
