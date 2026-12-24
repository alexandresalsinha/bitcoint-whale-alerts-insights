import { fetchJson } from '../http.js';

// Live USD→EUR rate. All upstream sources are USD-denominated; display-time
// conversion happens against this rate.
export async function getUsdToEur() {
  try {
    const p = await fetchJson('https://mempool.space/api/v1/prices');
    if (p.USD && p.EUR) return { usdToEur: p.EUR / p.USD, source: 'mempool.space' };
    throw new Error('missing USD/EUR fields');
  } catch {
    // Fallback: Binance EUR/USDT spot price (~1 EUR in USD)
    const t = await fetchJson('https://api.binance.com/api/v3/ticker/price?symbol=EURUSDT');
    return { usdToEur: 1 / Number(t.price), source: 'binance EURUSDT' };
  }
}
