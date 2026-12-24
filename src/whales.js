import { config } from './config.js';
import { pool } from './http.js';
import { labelFor } from './exchanges.js';
import { findLargeTxs } from './sources/blockchair.js';
import { scanRecentBlocks } from './sources/blockchaininfo.js';
import { getTx } from './sources/mempoolspace.js';

const YEAR_MS = 365.25 * 24 * 3600_000;

// PDF step 2 "Identify Entity": classify each large tx as exchange inflow,
// outflow, internal reshuffle (noise — both sides are the same kind of entity),
// or unknown wallet-to-wallet.
function classify(tx) {
  const inLabels = new Set(
    tx.vin.map((v) => labelFor(v.prevout?.scriptpubkey_address)).filter(Boolean)
  );
  const outs = tx.vout.map((o) => ({
    btc: o.value / 1e8,
    label: labelFor(o.scriptpubkey_address),
  }));
  const outLabels = new Set(outs.map((o) => o.label).filter(Boolean));
  const totalBtc = outs.reduce((s, o) => s + o.btc, 0);

  if (inLabels.size && outLabels.size) {
    return {
      classification: 'internal',
      exchange: [...new Set([...inLabels, ...outLabels])].join(' / '),
      flowBtc: 0,
      totalBtc,
    };
  }
  if (outLabels.size) {
    const flowBtc = outs.filter((o) => o.label).reduce((s, o) => s + o.btc, 0);
    return { classification: 'inflow', exchange: [...outLabels].join(' / '), flowBtc, totalBtc };
  }
  if (inLabels.size) {
    // Coins leaving a known exchange wallet toward unlabeled addresses.
    const flowBtc = outs.filter((o) => !o.label).reduce((s, o) => s + o.btc, 0);
    return { classification: 'outflow', exchange: [...inLabels].join(' / '), flowBtc, totalBtc };
  }
  return { classification: 'unknown', exchange: null, flowBtc: totalBtc, totalBtc };
}

// Dormant-coin check: how old are the coins being spent? (PDF: "Dormant Wallet Activation")
async function oldestInputAgeYears(tx, prevTxCache) {
  const prevTxids = [...new Set(tx.vin.map((v) => v.txid).filter(Boolean))].slice(0, 2);
  let oldest = null;
  for (const txid of prevTxids) {
    try {
      if (!prevTxCache.has(txid)) prevTxCache.set(txid, await getTx(txid));
      const prev = prevTxCache.get(txid);
      const t = prev?.status?.block_time;
      if (t && (oldest === null || t < oldest)) oldest = t;
    } catch {
      // ignore: dormancy is best-effort
    }
  }
  return oldest === null ? null : (Date.now() - oldest * 1000) / YEAR_MS;
}

export async function collectWhaleTxs() {
  let discovered;
  let windowHours = config.lookbackHours;
  let discoverySource = 'blockchair';
  try {
    discovered = await findLargeTxs({
      minBtc: config.whaleMinBtc,
      lookbackHours: config.lookbackHours,
    });
  } catch (err) {
    // Blockchair throttles shared IPs aggressively — fall back to scanning
    // recent blocks straight from blockchain.info (shorter window, same data).
    const scan = await scanRecentBlocks({ minBtc: config.whaleMinBtc, blocks: config.fallbackBlocks });
    discovered = scan.txs;
    windowHours = scan.windowHours ? Math.round(scan.windowHours * 10) / 10 : null;
    discoverySource = `blockchain.info (blockchair: ${err.message})`;
  }

  const top = discovered.slice(0, config.maxTxDetails);
  const details = await pool(top, 4, (t) => getTx(t.txid));

  const prevTxCache = new Map();
  const txs = [];
  for (let i = 0; i < top.length; i++) {
    const meta = top[i];
    const d = details[i];
    if (!d || d.error || !Array.isArray(d.vin)) {
      txs.push({ ...meta, classification: 'unknown', exchange: null, flowBtc: meta.btc, dormantYears: null });
      continue;
    }
    const c = classify(d);
    txs.push({ txid: meta.txid, time: meta.time, btc: meta.btc, ...c, dormantYears: null });
  }

  // Input-age check only for the largest few non-internal txs (keeps API usage polite).
  const candidates = txs
    .filter((t) => t.classification !== 'internal')
    .sort((a, b) => b.btc - a.btc)
    .slice(0, config.dormantCheckTxs);
  for (const t of candidates) {
    const i = top.findIndex((x) => x.txid === t.txid);
    if (i >= 0 && details[i] && !details[i].error) {
      t.dormantYears = await oldestInputAgeYears(details[i], prevTxCache);
    }
  }

  const sumBy = (cls) => txs.filter((t) => t.classification === cls).reduce((s, t) => s + t.flowBtc, 0);
  const netflow = {
    inflowBtc: sumBy('inflow'),
    outflowBtc: sumBy('outflow'),
    internalBtc: txs.filter((t) => t.classification === 'internal').reduce((s, t) => s + t.totalBtc, 0),
    unknownBtc: sumBy('unknown'),
    discoveredCount: discovered.length,
    analyzedCount: txs.length,
    windowHours,
    discoverySource,
  };
  netflow.netBtc = netflow.inflowBtc - netflow.outflowBtc;

  const dormant = txs.filter((t) => t.dormantYears !== null && t.dormantYears >= config.dormantYears);

  return { txs, netflow, dormant };
}
