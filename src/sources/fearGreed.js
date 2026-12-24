import { fetchJson } from '../http.js';

// Crypto Fear & Greed Index (alternative.me — free, keyless).
// 0 = extreme fear, 100 = extreme greed.
export async function getFearGreed() {
  const j = await fetchJson('https://api.alternative.me/fng/?limit=8');
  const rows = (j.data || []).map((d) => ({
    value: Number(d.value),
    classification: d.value_classification,
    time: Number(d.timestamp) * 1000,
  }));
  if (!rows.length) throw new Error('empty fear & greed response');
  return {
    value: rows[0].value,
    classification: rows[0].classification,
    yesterday: rows[1]?.value ?? null,
    weekAgo: rows[7]?.value ?? null,
    history: rows.reverse(), // oldest → newest
  };
}
