import { config } from '../config.js';
import { makeMoney } from './money.js';

// Each signal scores -2 (strongly bearish) .. +2 (strongly bullish).
// Weights reflect how much the field manual leans on each indicator.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function signal(id, name, category, weight, score, detail, available = true) {
  score = clamp(score, -2, 2);
  const direction = !available ? 'unavailable' : score > 0.25 ? 'bullish' : score < -0.25 ? 'bearish' : 'neutral';
  return { id, name, category, weight, score: available ? score : 0, direction, detail, available };
}

export function analyze(s) {
  const signals = [];
  const priceChange = s.price?.change24hPct ?? null;
  const { sym, conv } = makeMoney(s.fx);

  // ── 1. Exchange netflow from classified on-chain whale txs ──────────────
  if (s.whales) {
    const nf = s.whales.netflow;
    const classified = nf.inflowBtc + nf.outflowBtc;
    let score = 0;
    if (classified >= 100) {
      const net = nf.netBtc; // positive = coins moving TO exchanges = selling pressure
      score = net >= 2000 ? -2 : net >= 500 ? -1 : net <= -2000 ? 2 : net <= -500 ? 1 : 0;
    }
    signals.push(
      signal(
        'netflow',
        'Exchange netflow (on-chain)',
        'on-chain',
        3,
        score,
        classified >= 100
          ? `${fmt(nf.inflowBtc)} BTC in → exchanges, ${fmt(nf.outflowBtc)} BTC out (net ${fmt(nf.netBtc)} BTC, ${nf.windowHours}h). ` +
            `${fmt(nf.internalBtc)} BTC internal reshuffles filtered out; ${fmt(nf.unknownBtc)} BTC unlabeled wallet-to-wallet.`
          : `Only ${fmt(classified)} BTC of whale volume matched known exchange wallets — too little to judge direction. ` +
            `${fmt(nf.unknownBtc)} BTC moved between unlabeled wallets (possible OTC settlement).`
      )
    );

    // ── 2. Dormant wallet activation ──────────────────────────────────────
    const dormant = s.whales.dormant || [];
    const big = dormant.filter((t) => t.btc >= 500);
    const score2 = big.length >= 2 || big.some((t) => t.dormantYears >= 5 && t.btc >= 1000) ? -2 : big.length === 1 ? -1 : 0;
    signals.push(
      signal(
        'dormant',
        'Dormant wallet activation',
        'on-chain',
        2,
        score2,
        dormant.length
          ? dormant
              .map((t) => `${fmt(t.btc)} BTC moved after ~${t.dormantYears.toFixed(1)}y dormant (${t.txid.slice(0, 12)}…)`)
              .join('; ')
          : `No coins older than ${config.dormantYears}y spotted among the checked whale txs.`
      )
    );
  } else {
    signals.push(signal('netflow', 'Exchange netflow (on-chain)', 'on-chain', 3, 0, 'source unavailable', false));
    signals.push(signal('dormant', 'Dormant wallet activation', 'on-chain', 2, 0, 'source unavailable', false));
  }

  // ── 3. Whale Alert labeled netflow (optional key) ────────────────────────
  if (s.whaleAlert) {
    const wa = s.whaleAlert;
    const score = wa.netBtc >= 1000 ? -2 : wa.netBtc >= 250 ? -1 : wa.netBtc <= -1000 ? 2 : wa.netBtc <= -250 ? 1 : 0;
    signals.push(
      signal(
        'whale-alert',
        'Whale Alert labeled flows (1h)',
        'on-chain',
        1,
        score,
        `${wa.txs.length} large transfers; ${fmt(wa.inflowBtc)} BTC → exchanges, ${fmt(wa.outflowBtc)} BTC withdrawn.`
      )
    );
  }

  // ── 3a. Whale Alert Telegram feed — entity-labeled flows, polled in realtime ──
  if (s.telegram) {
    const tnf = s.telegram.netflow;
    let score = 0;
    if (tnf.btcEventCount > 0) {
      const net = tnf.netBtc; // positive = BTC arriving at exchanges = selling pressure
      score = net >= 1000 ? -2 : net >= 250 ? -1 : net <= -1000 ? 2 : net <= -250 ? 1 : 0;
    }
    const windowTxt = tnf.windowHours ? `~${tnf.windowHours}h` : 'recent feed';
    signals.push(
      signal(
        'telegram-feed',
        'Whale Alert feed (Telegram)',
        'on-chain',
        2,
        score,
        tnf.btcEventCount > 0
          ? `${tnf.btcEventCount} labeled BTC transfers over ${windowTxt}: ${fmt(tnf.inflowBtc)} BTC → exchanges, ` +
            `${fmt(tnf.outflowBtc)} BTC withdrawn (net ${fmt(tnf.netBtc)}), ${fmt(tnf.internalBtc)} internal.` +
            (tnf.stableToExchangeUsd > 0
              ? ` Plus ${sym}${fmtB(conv(tnf.stableToExchangeUsd))} stablecoins moved to exchanges (dry powder).`
              : '')
          : `No BTC transfers in the latest @${s.telegram.channel} messages.` +
            (tnf.stableToExchangeUsd > 0
              ? ` ${sym}${fmtB(conv(tnf.stableToExchangeUsd))} stablecoins moved to exchanges (dry powder).`
              : '')
      )
    );
  } else {
    signals.push(signal('telegram-feed', 'Whale Alert feed (Telegram)', 'on-chain', 2, 0, 'source unavailable', false));
  }

  // ── 3b. Stablecoin supply — minted coins are dry powder (PDF: "Stablecoin Reserves") ──
  if (s.stablecoins) {
    const sc = s.stablecoins;
    const w7 = sc.totalMinted7dUsd;
    const score =
      w7 >= 3e9 ? 2 : w7 >= 750e6 ? 1 : w7 <= -3e9 ? -2 : w7 <= -750e6 ? -1 : 0;
    signals.push(
      signal(
        'stablecoins',
        'Stablecoin supply (dry powder)',
        'on-chain',
        2,
        score,
        sc.coins
          .map(
            (c) =>
              `${c.symbol}: ${c.minted7dUsd >= 0 ? '+' : '-'}${sym}${fmtB(Math.abs(conv(c.minted7dUsd)))} minted 7d ` +
              `(${c.minted7dPct >= 0 ? '+' : ''}${c.minted7dPct.toFixed(2)}%, supply ${sym}${fmtB(conv(c.supplyUsd))})`
          )
          .join('; ') +
          `. ` +
          (score > 0
            ? 'Fresh supply minted — buying power building on the sidelines.'
            : score < 0
              ? 'Net burn — stablecoin capital leaving the market.'
              : 'Supply roughly flat.')
      )
    );
  } else {
    signals.push(signal('stablecoins', 'Stablecoin supply (dry powder)', 'on-chain', 2, 0, 'source unavailable', false));
  }

  // ── 4. Funding rate (contrarian read on leveraged crowding) ─────────────
  const d = s.derivatives;
  if (d && d.fundingRatePct !== null) {
    const f = d.fundingRatePct;
    const score = f >= 0.1 ? -2 : f >= 0.05 ? -1 : f <= -0.05 ? 2 : f <= -0.005 ? 1 : 0;
    signals.push(
      signal(
        'funding',
        'Futures funding rate',
        'derivatives',
        2,
        score,
        `${f.toFixed(4)}%/8h (7d avg ${d.fundingAvg7dPct?.toFixed(4) ?? '?'}%). ` +
          (f >= 0.05
            ? 'Longs crowded and paying heavily — overheated, squeeze risk.'
            : f <= -0.005
              ? 'Shorts paying longs — bearish crowd, short-squeeze fuel.'
              : 'Near neutral.')
      )
    );
  } else {
    signals.push(signal('funding', 'Futures funding rate', 'derivatives', 2, 0, 'source unavailable', false));
  }

  // ── 5. Open interest vs price ────────────────────────────────────────────
  if (d && d.oiChange24hPct !== null && priceChange !== null) {
    const oi = d.oiChange24hPct;
    let score = 0;
    let read = 'Stable positioning.';
    if (oi > 3 && priceChange > 1) {
      score = oi > 8 ? 2 : 1;
      read = 'Rising OI with rising price — new money confirming the up-move.';
    } else if (oi > 3 && priceChange < -1) {
      score = oi > 8 ? -2 : -1;
      read = 'Rising OI with falling price — aggressive shorts / trapped longs.';
    } else if (oi < -5) {
      read = 'Falling OI — deleveraging, previous move losing fuel.';
    }
    signals.push(
      signal('oi', 'Open interest trend (24h)', 'derivatives', 2, score, `OI ${oi >= 0 ? '+' : ''}${oi.toFixed(1)}% to ${fmt(d.oiBtc)} BTC (~${sym}${fmtB(conv(d.oiUsd))}), price ${priceChange >= 0 ? '+' : ''}${priceChange.toFixed(1)}%. ${read}`)
    );
  } else {
    signals.push(signal('oi', 'Open interest trend (24h)', 'derivatives', 2, 0, 'source unavailable', false));
  }

  // ── 6. Top-trader positioning vs the crowd (Binance "Smart Money") ──────
  if (d && d.topPositionRatio !== null && d.topAccountRatio !== null) {
    const dvg = d.topPositionRatio / d.topAccountRatio;
    const score = dvg >= 1.6 ? 2 : dvg >= 1.25 ? 1 : dvg <= 0.6 ? -2 : dvg <= 0.8 ? -1 : 0;
    signals.push(
      signal(
        'top-traders',
        'Top-trader long/short positioning',
        'derivatives',
        2,
        score,
        `Positions ratio ${d.topPositionRatio.toFixed(2)} vs accounts ratio ${d.topAccountRatio.toFixed(2)} ` +
          `(crowd ${d.globalAccountRatio?.toFixed(2) ?? '?'}). ` +
          (score > 0
            ? 'Biggest position sizes skew longer than the account count — whales absorbing.'
            : score < 0
              ? 'Big accounts positioned shorter than the crowd.'
              : 'Big accounts roughly aligned with the crowd.')
      )
    );
  } else {
    signals.push(signal('top-traders', 'Top-trader long/short positioning', 'derivatives', 2, 0, 'source unavailable', false));
  }

  // ── 7. Order-book limit walls ────────────────────────────────────────────
  const ob = s.orderBook;
  if (ob) {
    const buy = ob.buyWalls.reduce((x, w) => x + w.btc, 0);
    const sell = ob.sellWalls.reduce((x, w) => x + w.btc, 0);
    let score = 0;
    if (buy + sell > 0) {
      const r = (buy - sell) / (buy + sell);
      score = r > 0.6 ? 2 : r > 0.3 ? 1 : r < -0.6 ? -2 : r < -0.3 ? -1 : 0;
    }
    signals.push(
      signal(
        'walls',
        'Resting limit walls (±' + config.wallRangePct + '%)',
        'order-book',
        2,
        score,
        `${ob.buyWalls.length} buy wall(s) totalling ${fmt(buy)} BTC vs ${ob.sellWalls.length} sell wall(s) totalling ${fmt(sell)} BTC. ` +
          'Caveat: walls can be spoofed and pulled before execution.'
      )
    );

    const bid = ob.bidDepth2PctBtc;
    const ask = ob.askDepth2PctBtc;
    const ratio = ask > 0 ? bid / ask : null;
    const score8 = ratio === null ? 0 : ratio > 1.6 ? 2 : ratio > 1.25 ? 1 : ratio < 0.62 ? -2 : ratio < 0.8 ? -1 : 0;
    signals.push(
      signal('depth', 'Order-book depth imbalance (±2%)', 'order-book', 1, score8, `${fmt(bid)} BTC bid-side vs ${fmt(ask)} BTC ask-side (ratio ${ratio?.toFixed(2) ?? '?'}).`)
    );
  } else {
    signals.push(signal('walls', 'Resting limit walls', 'order-book', 2, 0, 'source unavailable', false));
    signals.push(signal('depth', 'Order-book depth imbalance', 'order-book', 1, 0, 'source unavailable', false));
  }

  // ── 8. Aggressive large-trade flow (TWAP heuristic) ──────────────────────
  const lt = s.largeTrades;
  if (lt && lt.buyUsd + lt.sellUsd > 0) {
    const share = lt.buyUsd / (lt.buyUsd + lt.sellUsd);
    const score = share > 0.72 ? 2 : share > 0.6 ? 1 : share < 0.28 ? -2 : share < 0.4 ? -1 : 0;
    signals.push(
      signal(
        'large-trades',
        `Large market trades (>${sym}${Math.round(conv(config.largeTradeUsd) / 1000)}k)`,
        'order-book',
        1,
        score,
        `${lt.count} large trades in ~${lt.windowMinutes.toFixed(0)}min: ${sym}${fmtB(conv(lt.buyUsd))} bought vs ${sym}${fmtB(conv(lt.sellUsd))} sold ` +
          `(${(share * 100).toFixed(0)}% buy-side). Consecutive same-side blocks suggest institutional TWAP execution.`
      )
    );
  } else {
    signals.push(signal('large-trades', 'Large market trades', 'order-book', 1, 0, lt ? 'no large trades in window' : 'source unavailable', !!lt));
  }

  // ── 9. Taker buy/sell pressure ───────────────────────────────────────────
  if (d && d.takerBuySellRatio12h !== null) {
    const r = d.takerBuySellRatio12h;
    const score = r > 1.15 ? 2 : r > 1.05 ? 1 : r < 0.87 ? -2 : r < 0.95 ? -1 : 0;
    signals.push(signal('taker', 'Taker buy/sell ratio (12h avg)', 'derivatives', 1, score, `Futures taker flow ratio ${r.toFixed(3)} — ${r > 1 ? 'net aggressive buying' : r < 1 ? 'net aggressive selling' : 'balanced'}.`));
  } else {
    signals.push(signal('taker', 'Taker buy/sell ratio', 'derivatives', 1, 0, 'source unavailable', false));
  }

  // ── 10. Spot ETF flows (institutional demand) ────────────────────────────
  if (s.etf) {
    const m = s.etf.latest.totalM;
    const w = s.etf.sum7M;
    // Guide step 3: a single day is noise — blend the latest day with the 7-session trend.
    const dayScore = m >= 500 ? 2 : m >= 100 ? 1 : m <= -500 ? -2 : m <= -100 ? -1 : 0;
    const weekScore = w >= 2000 ? 2 : w >= 500 ? 1 : w <= -2000 ? -2 : w <= -500 ? -1 : 0;
    const score = clamp(dayScore + weekScore, -2, 2);
    signals.push(
      signal(
        'etf',
        'Spot ETF net flows',
        'institutional',
        3,
        score,
        `Latest day (${s.etf.latest.date}): ${m < 0 ? '-' : '+'}${sym}${Math.abs(conv(m)).toFixed(1)}M. ` +
          `Trailing 7 sessions: ${w < 0 ? '-' : '+'}${sym}${Math.abs(conv(w)).toFixed(0)}M ${weekScore < 0 ? '(sustained outflows)' : weekScore > 0 ? '(sustained inflows)' : ''}.`
      )
    );
  } else {
    signals.push(signal('etf', 'Spot ETF net flows', 'institutional', 3, 0, 'source unavailable', false));
  }

  // ── 11. Fear & Greed Index — contrarian sentiment read ──────────────────
  if (s.fearGreed) {
    const v = s.fearGreed.value;
    const score = v <= 10 ? 2 : v <= 20 ? 1 : v >= 90 ? -2 : v >= 80 ? -1 : 0;
    const trend =
      s.fearGreed.weekAgo !== null ? ` (yesterday ${s.fearGreed.yesterday}, week ago ${s.fearGreed.weekAgo})` : '';
    signals.push(
      signal(
        'fear-greed',
        'Fear & Greed Index',
        'sentiment',
        1,
        score,
        `${v}/100 — ${s.fearGreed.classification}${trend}. ` +
          (score > 0
            ? 'Extreme fear — contrarian buy zone historically.'
            : score < 0
              ? 'Extreme greed — contrarian distribution zone.'
              : 'No extreme — sentiment not actionable on its own.')
      )
    );
  } else {
    signals.push(signal('fear-greed', 'Fear & Greed Index', 'sentiment', 1, 0, 'source unavailable', false));
  }

  // ── Overall bias ─────────────────────────────────────────────────────────
  const avail = signals.filter((x) => x.available);
  const weighted = avail.reduce((x, sg) => x + sg.score * sg.weight, 0);
  const maxWeighted = avail.reduce((x, sg) => x + 2 * sg.weight, 0);
  const totalWeight = signals.reduce((x, sg) => x + sg.weight, 0);
  const score = maxWeighted ? Math.round((weighted / maxWeighted) * 100) : 0;
  const label =
    score >= 40 ? 'Strongly Bullish' : score >= 15 ? 'Bullish' : score <= -40 ? 'Strongly Bearish' : score <= -15 ? 'Bearish' : 'Neutral';

  return {
    signals,
    overall: {
      score,
      label,
      confidencePct: Math.round((avail.reduce((x, sg) => x + sg.weight, 0) / totalWeight) * 100),
      availableSignals: avail.length,
      totalSignals: signals.length,
    },
    caveats: [
      'Single transfers are often noise — the guide\'s step 3: only sustained multi-day netflow shifts signal true direction.',
      'Order-book walls can be spoofed; treat wall signals as the weakest evidence.',
      'Exchange attribution relies on a local address list (data/exchange-addresses.json) — unlabeled flows may still be exchange traffic or OTC settlement.',
      'This is market intelligence, not financial advice.',
    ],
  };
}

const fmt = (n) => (n === null || n === undefined ? '?' : Math.round(n).toLocaleString('en-US'));
const fmtB = (n) => {
  if (n === null || n === undefined) return '?';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'k';
  return String(Math.round(n));
};
