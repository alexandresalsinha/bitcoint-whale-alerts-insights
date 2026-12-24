import { fetchJson } from '../http.js';

const BASE = 'https://fapi.binance.com';
const SYMBOL = 'BTCUSDT';

// Derivatives positioning (PDF: "Derivative Metrics" + section 3A "Smart Money & Top Trader Data").
export async function getDerivatives() {
  const tasks = {
    premium: fetchJson(`${BASE}/fapi/v1/premiumIndex?symbol=${SYMBOL}`),
    fundingHist: fetchJson(`${BASE}/fapi/v1/fundingRate?symbol=${SYMBOL}&limit=21`),
    oiHist: fetchJson(`${BASE}/futures/data/openInterestHist?symbol=${SYMBOL}&period=1h&limit=25`),
    topPos: fetchJson(`${BASE}/futures/data/topLongShortPositionRatio?symbol=${SYMBOL}&period=1h&limit=2`),
    topAcc: fetchJson(`${BASE}/futures/data/topLongShortAccountRatio?symbol=${SYMBOL}&period=1h&limit=2`),
    globalAcc: fetchJson(`${BASE}/futures/data/globalLongShortAccountRatio?symbol=${SYMBOL}&period=1h&limit=2`),
    taker: fetchJson(`${BASE}/futures/data/takerlongshortRatio?symbol=${SYMBOL}&period=1h&limit=12`),
  };
  const keys = Object.keys(tasks);
  const settled = await Promise.allSettled(Object.values(tasks));
  const r = {};
  keys.forEach((k, i) => (r[k] = settled[i].status === 'fulfilled' ? settled[i].value : null));

  const last = (arr) => (Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null);
  const avg = (arr) => (arr && arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null);

  const out = {
    fundingRatePct: r.premium ? Number(r.premium.lastFundingRate) * 100 : null, // % per 8h
    fundingAvg7dPct: r.fundingHist ? avg(r.fundingHist.map((f) => Number(f.fundingRate) * 100)) : null,
    markPrice: r.premium ? Number(r.premium.markPrice) : null,
    oiBtc: null,
    oiUsd: null,
    oiChange24hPct: null,
    topPositionRatio: last(r.topPos) ? Number(last(r.topPos).longShortRatio) : null,
    topAccountRatio: last(r.topAcc) ? Number(last(r.topAcc).longShortRatio) : null,
    globalAccountRatio: last(r.globalAcc) ? Number(last(r.globalAcc).longShortRatio) : null,
    takerBuySellRatio12h: r.taker ? avg(r.taker.map((t) => Number(t.buySellRatio))) : null,
  };

  if (r.oiHist && r.oiHist.length >= 2) {
    const first = r.oiHist[0];
    const latest = r.oiHist[r.oiHist.length - 1];
    out.oiBtc = Number(latest.sumOpenInterest);
    out.oiUsd = Number(latest.sumOpenInterestValue);
    out.oiChange24hPct = ((out.oiBtc - Number(first.sumOpenInterest)) / Number(first.sumOpenInterest)) * 100;
  }

  const gotAnything = Object.values(out).some((v) => v !== null);
  if (!gotAnything) throw new Error('all Binance futures endpoints failed');
  return out;
}
