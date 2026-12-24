import { fetchJson } from '../http.js';

// Stablecoin supply tracking (PDF: "Stablecoin Reserves" — minted supply is
// dry powder waiting to buy). Keyless proxy: for a $1-pegged stablecoin,
// CoinGecko market cap ≈ circulating supply, so supply deltas ≈ net mint/burn.
const COINS = [
  { id: 'usd-coin', symbol: 'USDC' },
  { id: 'tether', symbol: 'USDT' },
];

async function coinSupply({ id, symbol }) {
  const url = `https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=8&interval=daily`;
  const j = await fetchJson(url);
  const caps = (j.market_caps || []).map(([, cap]) => cap).filter((c) => c > 0);
  if (caps.length < 3) throw new Error(`not enough supply history for ${symbol}`);
  const now = caps[caps.length - 1];
  const prev1d = caps[caps.length - 2];
  const prev7d = caps[Math.max(0, caps.length - 8)];
  return {
    symbol,
    supplyUsd: now,
    minted1dUsd: now - prev1d,
    minted7dUsd: now - prev7d,
    minted7dPct: ((now - prev7d) / prev7d) * 100,
  };
}

export async function getStablecoinSupply() {
  const settled = await Promise.allSettled(COINS.map(coinSupply));
  const coins = settled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!coins.length) throw new Error('all stablecoin supply lookups failed');
  return {
    coins,
    totalMinted1dUsd: coins.reduce((s, c) => s + c.minted1dUsd, 0),
    totalMinted7dUsd: coins.reduce((s, c) => s + c.minted7dUsd, 0),
  };
}
