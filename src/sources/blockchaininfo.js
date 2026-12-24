import { fetchJson } from '../http.js';

const BASE = 'https://blockchain.info';

// Fallback whale discovery when Blockchair is unavailable: walk the last N
// blocks via blockchain.info's raw-block API (keyless, one request per block)
// and keep transactions whose total output clears the threshold.
export async function scanRecentBlocks({ minBtc, blocks = 6 }) {
  const minSats = Math.round(minBtc * 1e8);
  const latest = await fetchJson(`${BASE}/latestblock`);
  let hash = latest.hash;
  const found = [];
  let oldestBlockTime = null;

  for (let i = 0; i < blocks && hash; i++) {
    const block = await fetchJson(`${BASE}/rawblock/${hash}`, { timeoutMs: 45000, retries: 1 });
    oldestBlockTime = block.time;
    for (const tx of block.tx || []) {
      const sats = (tx.out || []).reduce((s, o) => s + (o.value || 0), 0);
      if (sats >= minSats) {
        found.push({ txid: tx.hash, time: (tx.time || block.time) * 1000, btc: sats / 1e8 });
      }
    }
    hash = block.prev_block;
  }

  found.sort((a, b) => b.btc - a.btc);
  const windowHours = oldestBlockTime ? (Date.now() - oldestBlockTime * 1000) / 3600_000 : null;
  return { txs: found, windowHours };
}
