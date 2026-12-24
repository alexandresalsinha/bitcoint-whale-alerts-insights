import { config } from './config.js';
import { collectWhaleTxs } from './whales.js';
import { getTicker, getDepthWalls, getLargeTrades } from './sources/binanceSpot.js';
import { getDerivatives } from './sources/binanceFutures.js';
import { getEtfFlows } from './sources/farside.js';
import { getWhaleAlertFeed } from './sources/whaleAlert.js';
import { getUsdToEur } from './sources/fx.js';
import { getStablecoinSupply } from './sources/stablecoins.js';
import { getTelegramFeed } from './sources/telegram.js';
import { analyze } from './insights/analyzer.js';

// Pull every source in parallel; a failing source degrades the report, never kills it.
export async function collectSnapshot() {
  const tasks = {
    ticker: getTicker(),
    whales: collectWhaleTxs(),
    orderBook: getDepthWalls({ rangePct: config.wallRangePct }),
    largeTrades: getLargeTrades(config.largeTradeUsd),
    derivatives: getDerivatives(),
    etf: getEtfFlows(),
    whaleAlert: getWhaleAlertFeed(),
    fx: getUsdToEur(),
    stablecoins: getStablecoinSupply(),
    telegram: getTelegramFeed(),
  };
  const keys = Object.keys(tasks);
  const settled = await Promise.allSettled(Object.values(tasks));

  const data = {};
  const sources = {};
  keys.forEach((k, i) => {
    if (settled[i].status === 'fulfilled') {
      data[k] = settled[i].value;
      sources[k] = data[k] === null ? 'skipped (no API key)' : 'ok';
    } else {
      data[k] = null;
      sources[k] = `error: ${settled[i].reason?.message || settled[i].reason}`;
    }
  });

  const snapshot = {
    generatedAt: new Date().toISOString(),
    config: {
      whaleMinBtc: config.whaleMinBtc,
      lookbackHours: config.lookbackHours,
      dormantYears: config.dormantYears,
      currency: config.currency,
    },
    fx: data.fx,
    price: data.ticker,
    whales: data.whales,
    orderBook: data.orderBook,
    largeTrades: data.largeTrades,
    derivatives: data.derivatives,
    etf: data.etf,
    whaleAlert: data.whaleAlert,
    stablecoins: data.stablecoins,
    telegram: data.telegram,
    sources,
  };
  snapshot.insights = analyze(snapshot);
  return snapshot;
}
