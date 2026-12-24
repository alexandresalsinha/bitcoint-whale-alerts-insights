import { fetchJson } from '../http.js';

// Discover recent large BTC transactions (the PDF's "Setup Alerts" step).
// Blockchair's free tier allows ~1440 requests/day without a key.
export async function findLargeTxs({ minBtc, lookbackHours, limit = 40 }) {
  const cutoff = Date.now() - lookbackHours * 3600_000;
  // Date-only in the query keeps the URL clean; precise cutoff filtering happens below.
  const fromDate = new Date(cutoff).toISOString().slice(0, 10);
  const sats = Math.round(minBtc * 1e8);
  const url =
    `https://api.blockchair.com/bitcoin/transactions` +
    `?q=time(${fromDate}..),output_total(${sats}..)&s=output_total(desc)&limit=${limit}`;
  const json = await fetchJson(url);
  return (json.data || [])
    .map((t) => ({
      txid: t.hash,
      time: t.time ? new Date(t.time + 'Z').getTime() : null,
      btc: t.output_total / 1e8,
    }))
    .filter((t) => t.time === null || t.time >= cutoff);
}
