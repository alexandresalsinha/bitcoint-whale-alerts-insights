// ANSI console report — no dependencies.
import { makeMoney } from './money.js';
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = (s) => c(1, s);
const dim = (s) => c(2, s);
const red = (s) => c(31, s);
const green = (s) => c(32, s);
const yellow = (s) => c(33, s);
const cyan = (s) => c(36, s);

const fmt = (n, d = 0) => (n === null || n === undefined || Number.isNaN(n) ? '?' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));
// Display-currency formatter for USD-denominated source values.
const moneyFor = (s) => {
  const { sym, conv } = makeMoney(s.fx);
  return { sym, conv, money: (n, d = 0) => (n === null || n === undefined ? '?' : sym + fmt(conv(n), d)) };
};
const glyph = { bullish: green('▲ bullish'), bearish: red('▼ bearish'), neutral: dim('• neutral'), unavailable: dim('– n/a') };

const line = (ch = '─', n = 78) => dim(ch.repeat(n));

export function renderReport(s) {
  const out = [];
  const ins = s.insights;
  const { sym, conv, money } = moneyFor(s);
  out.push('');
  out.push(bold(cyan('  BITCOIN WHALE INSIGHTS')) + dim(`   ${new Date(s.generatedAt).toLocaleString()}`));
  if (s.price) {
    const ch = s.price.change24hPct;
    const chS = (ch >= 0 ? green : red)(`${ch >= 0 ? '+' : ''}${fmt(ch, 2)}% 24h`);
    out.push(`  BTC ${bold(money(s.price.price))}  ${chS}   ${dim(`vol ${fmt(s.price.volume24hBtc)} BTC`)}`);
  }
  out.push(line());

  // Overall verdict first
  const o = ins.overall;
  const colorFor = o.score >= 15 ? green : o.score <= -15 ? red : yellow;
  out.push(`  ${bold('OVERALL BIAS:')} ${bold(colorFor(`${o.label} (${o.score >= 0 ? '+' : ''}${o.score})`))}   ${dim(`${o.availableSignals}/${o.totalSignals} signals live · ${o.confidencePct}% data coverage`)}`);
  out.push(line());

  // Signals table
  out.push(bold('  SIGNALS'));
  for (const sg of ins.signals) {
    out.push(`  ${glyph[sg.direction].padEnd(useColor ? 22 : 12)} ${bold(sg.name)} ${dim(`[w${sg.weight} · ${sg.category}]`)}`);
    out.push(`     ${dim(wrap(sg.detail, 72).join('\n     '))}`);
  }
  out.push(line());

  // AI second opinion
  if (s.ai) {
    const ai = s.ai;
    const biasCol = (b) => (b === 'bullish' ? green : b === 'bearish' ? red : yellow);
    out.push(bold(cyan('  AI INSIGHTS')) + dim(`  ${ai.model} · confidence ${ai.confidence_pct}%`));
    out.push(`  ${bold(ai.headline)}`);
    out.push(`  ${dim(wrap(ai.summary, 74).join('\n  '))}`);
    out.push(
      `  Outlook: short-term ${biasCol(ai.outlook.short_term.bias)(ai.outlook.short_term.bias)} · medium-term ${biasCol(ai.outlook.medium_term.bias)(ai.outlook.medium_term.bias)}`
    );
    for (const o of ai.key_observations ?? []) out.push(`   ${green('›')} ${wrap(o, 72).join('\n     ')}`);
    for (const r of ai.risks ?? []) out.push(`   ${red('!')} ${wrap(r, 72).join('\n     ')}`);
    for (const w of ai.watch_items ?? []) out.push(`   ${yellow('👁')} ${wrap(w, 72).join('\n     ')}`);
    if (ai.contrarian_view) out.push(dim(`   Contrarian: ${wrap(ai.contrarian_view, 68).join('\n   ')}`));
    out.push(line());
  }

  // On-chain whale transactions
  if (s.whales) {
    const nf = s.whales.netflow;
    out.push(bold(`  WHALE TRANSACTIONS  `) + dim(`≥${s.config.whaleMinBtc} BTC, last ${nf.windowHours}h — ${nf.discoveredCount} found, top ${nf.analyzedCount} analyzed`));
    const badge = {
      inflow: red('→ EXCHANGE '),
      outflow: green('← WITHDRAWN'),
      internal: dim('↔ internal '),
      unknown: yellow('? unlabeled'),
    };
    for (const t of s.whales.txs.slice(0, 12)) {
      const when = t.time ? new Date(t.time).toISOString().slice(5, 16).replace('T', ' ') : '?';
      const dorm = t.dormantYears !== null && t.dormantYears >= s.config.dormantYears ? red(` ⏰ dormant ${t.dormantYears.toFixed(1)}y`) : '';
      out.push(`   ${dim(when)}  ${bold(fmt(t.btc).padStart(8))} BTC  ${badge[t.classification]}  ${t.exchange || ''}${dorm}`);
      out.push(`     ${dim('mempool.space/tx/' + t.txid)}`);
    }
    out.push(line());
  }

  // Order book
  if (s.orderBook) {
    const ob = s.orderBook;
    out.push(bold('  ORDER BOOK (Binance BTC/USDT)') + dim(`  mid ${money(ob.midPrice)}`));
    const wallRow = (w) => `     ${money(w.price)}  ${fmt(w.btc, 1)} BTC (~${sym}${fmt(conv(w.usd) / 1e6, 1)}M)  ${dim(`${w.distPct >= 0 ? '+' : ''}${fmt(w.distPct, 2)}% from mid`)}`;
    out.push(green('   Buy walls (support):') + (ob.buyWalls.length ? '' : dim(' none detected')));
    ob.buyWalls.forEach((w) => out.push(wallRow(w)));
    out.push(red('   Sell walls (resistance):') + (ob.sellWalls.length ? '' : dim(' none detected')));
    ob.sellWalls.forEach((w) => out.push(wallRow(w)));
    out.push(line());
  }

  // Derivatives snapshot
  if (s.derivatives) {
    const d = s.derivatives;
    out.push(bold('  DERIVATIVES (Binance futures)'));
    out.push(
      `   funding ${fmt(d.fundingRatePct, 4)}%/8h   OI ${fmt(d.oiBtc)} BTC (${d.oiChange24hPct >= 0 ? '+' : ''}${fmt(d.oiChange24hPct, 1)}% 24h)   ` +
        `top-trader pos ${fmt(d.topPositionRatio, 2)} / acct ${fmt(d.topAccountRatio, 2)}   taker ${fmt(d.takerBuySellRatio12h, 3)}`
    );
    out.push(line());
  }

  // Telegram Whale Alert feed
  if (s.telegram) {
    const tnf = s.telegram.netflow;
    out.push(
      bold(`  WHALE ALERT FEED  `) +
        dim(`@${s.telegram.channel} · ${s.telegram.messages.length} msgs · net ${fmt(tnf.netBtc)} BTC to exchanges`)
    );
    const badge = {
      'btc-inflow': red('→ EXCH'),
      'btc-outflow': green('← OUT '),
      'btc-internal': dim('↔ int '),
      'btc-unknown': yellow('? p2p '),
      'stable-mint': green('MINT  '),
      'stable-burn': red('BURN  '),
      'stable-inflow': green('DRYPWD'),
      other: dim('      '),
    };
    for (const m of s.telegram.messages.slice(-8).reverse()) {
      const when = m.time ? new Date(m.time).toISOString().slice(5, 16).replace('T', ' ') : '?';
      const kind = m.event ? badge[m.event.kind] || badge.other : badge.other;
      out.push(`   ${dim(when)}  ${kind}  ${m.text.replace(/^[^\d]*/, '').slice(0, 95)}`);
    }
    out.push(line());
  }

  // Fear & Greed meter
  if (s.fearGreed) {
    const fg = s.fearGreed;
    const filled = Math.round(fg.value / 5);
    const col = fg.value <= 25 ? red : fg.value >= 75 ? green : yellow;
    out.push(bold('  FEAR & GREED INDEX (alternative.me)'));
    out.push(
      `   ${col('█'.repeat(filled) + dim('░'.repeat(20 - filled)))}  ${bold(`${fg.value}/100`)} ${col(fg.classification)}` +
        dim(`   yesterday ${fg.yesterday ?? '?'} · week ago ${fg.weekAgo ?? '?'}`)
    );
    out.push(line());
  }

  // Stablecoin supply (dry powder)
  if (s.stablecoins) {
    out.push(bold('  STABLECOIN SUPPLY (CoinGecko)'));
    out.push(
      '   ' +
        s.stablecoins.coins
          .map((c) => {
            const m = conv(c.minted7dUsd) / 1e6;
            const col = m >= 0 ? green : red;
            return `${bold(c.symbol)} ${col((m >= 0 ? '+' : '-') + sym + fmt(Math.abs(m)) + 'M 7d')} ${dim(`(supply ${sym}${fmt(conv(c.supplyUsd) / 1e9, 1)}B)`)}`;
          })
          .join('   ')
    );
    out.push(line());
  }

  // ETF flows
  if (s.etf) {
    out.push(bold(`  SPOT ETF FLOWS (Farside, ${sym}M)`));
    out.push(
      '   ' +
        s.etf.last7
          .map((r) => `${dim(r.date.slice(0, 6))} ${(r.totalM >= 0 ? green : red)((r.totalM >= 0 ? '+' : '') + fmt(conv(r.totalM), 0) + 'M')}`)
          .join('  ')
    );
    out.push(line());
  }

  // Source health
  const bad = Object.entries(s.sources).filter(([, v]) => v !== 'ok');
  if (bad.length) {
    out.push(dim('  Sources degraded: ' + bad.map(([k, v]) => `${k}: ${v}`).join(' | ')));
  }
  out.push(dim('  ' + ins.caveats.join('\n  ')));
  out.push('');
  return out.join('\n');
}

export function renderCompact(s) {
  const o = s.insights.overall;
  const nf = s.whales?.netflow;
  const { money } = moneyFor(s);
  return (
    `[${new Date(s.generatedAt).toLocaleTimeString()}] BTC ${money(s.price?.price)} | bias ${o.label} (${o.score >= 0 ? '+' : ''}${o.score}) | ` +
    (nf ? `netflow ${fmt(nf.netBtc)} BTC | ` : '') +
    `${o.availableSignals}/${o.totalSignals} signals`
  );
}

export function renderWhaleAlert(t, minBtc) {
  const badge = { inflow: '→ TO EXCHANGE (sell pressure?)', outflow: '← WITHDRAWN (accumulation?)', internal: '↔ internal reshuffle', unknown: '? unlabeled wallet-to-wallet' };
  const dorm = t.dormantYears !== null && t.dormantYears >= 2 ? ` | DORMANT ${t.dormantYears.toFixed(1)}y` : '';
  return `  🐋 NEW: ${fmt(t.btc)} BTC ${badge[t.classification]}${t.exchange ? ' @ ' + t.exchange : ''}${dorm} | ${t.txid}`;
}

function wrap(text, width) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width) {
      lines.push(cur.trim());
      cur = w;
    } else cur += ' ' + w;
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}
