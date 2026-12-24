import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (no dependencies). Existing environment variables win.
function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    if (process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}
loadDotEnv();

const num = (name, dflt) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
};

export const config = {
  // On-chain whale discovery
  whaleMinBtc: num('WHALE_MIN_BTC', 100),        // single-tx size that counts as a whale move
  lookbackHours: num('LOOKBACK_HOURS', 24),       // discovery window
  maxTxDetails: num('MAX_TX_DETAILS', 15),        // how many txs to fetch full details for
  fallbackBlocks: num('FALLBACK_BLOCKS', 6),      // blocks to scan when Blockchair is unavailable (~10 min each)
  dormantYears: num('DORMANT_YEARS', 2),          // input age that counts as "dormant coins"
  dormantCheckTxs: num('DORMANT_CHECK_TXS', 6),   // how many top txs get an input-age check

  // Market structure
  largeTradeUsd: num('LARGE_TRADE_USD', 250000),  // single market trade that counts as institutional-sized
  wallRangePct: num('WALL_RANGE_PCT', 5),         // how far from mid-price to scan for limit walls

  // Runtime
  watchIntervalSec: num('WATCH_INTERVAL_SEC', 180),
  port: num('PORT', 3000),
  refreshSec: num('DASHBOARD_REFRESH_SEC', 120),

  // Display currency: EUR (converted from USD sources at the live rate) or USD
  currency: (process.env.CURRENCY || 'EUR').toUpperCase(),

  // Telegram Whale Alert channel (public web preview, no credentials needed).
  // Note: @whale_alert is dead since 2020 — @whale_alert_io is the live one.
  telegramChannel: process.env.TELEGRAM_CHANNEL || 'whale_alert_io',
  telegramPollSec: num('TELEGRAM_POLL_SEC', 30),

  // AI insights via Google Gemini (skipped when no key)
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',

  // Optional keyed sources (left empty = source skipped)
  whaleAlertKey: process.env.WHALE_ALERT_API_KEY || '',
};
