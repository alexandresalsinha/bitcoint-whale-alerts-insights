import { fetchJson } from '../http.js';

const BASE = 'https://mempool.space/api';

// Full transaction detail: inputs with prevout addresses, outputs, block time.
export const getTx = (txid) => fetchJson(`${BASE}/tx/${txid}`);

export async function getPriceUsd() {
  const j = await fetchJson(`${BASE}/v1/prices`);
  return j.USD;
}
