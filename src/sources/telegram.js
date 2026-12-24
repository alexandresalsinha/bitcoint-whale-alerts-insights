import { fetchText } from '../http.js';
import { config } from '../config.js';

// Realtime(ish) Whale Alert feed via the public Telegram channel preview
// (https://t.me/s/<channel>) — no account, bot token, or API key needed.
// Note: the guide's @whale_alert channel went silent in 2020; the live
// official channel is @whale_alert_io (default, override with TELEGRAM_CHANNEL).

const EXCHANGE_NAMES = [
  'binance', 'coinbase', 'kraken', 'okex', 'okx', 'bitfinex', 'huobi', 'htx', 'bybit',
  'bitstamp', 'gemini', 'kucoin', 'gate.io', 'gateio', 'crypto.com', 'cryptocom',
  'bitget', 'mexc', 'upbit', 'bithumb', 'deribit', 'bitmex', 'robinhood', 'bittrex',
  'poloniex', 'korbit', 'coinone', 'bitflyer', 'luno', 'coincheck', 'cex.io', 'whitebit',
];

const STABLECOINS = new Set(['USDT', 'USDC', 'DAI', 'TUSD', 'FDUSD', 'PYUSD']);

const isExchange = (name) => {
  if (!name) return false;
  const n = name.toLowerCase();
  return EXCHANGE_NAMES.some((e) => n.includes(e));
};

const decode = (s) =>
  s
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
    .replace(/\s+/g, ' ')
    .trim();

// "2,384 $BTC (112,302,863 USD) transferred from #Gemini to unknown wallet"
export function parseWhaleMessage(raw) {
  const text = raw.replace(/\s*(Details|Tx:.*)$/i, '').trim();
  const m = text.match(
    /([\d,]+(?:\.\d+)?)\s*[#$]\s?([A-Za-z0-9]+)\s*\(\s*([\d,]+(?:\.\d+)?)\s*USD\s*\)\s*(transferred|minted|burned|locked|unlocked)(?:\s+(?:from|at)\s+(.*?))?(?:\s+to\s+(.*))?$/i
  );
  if (!m) return null;
  const num = (x) => Number(x.replace(/,/g, ''));
  const clean = (x) => (x ? x.replace(/^#/, '').trim() : null);
  const event = {
    amount: num(m[1]),
    symbol: m[2].toUpperCase(),
    usd: num(m[3]),
    action: m[4].toLowerCase(),
    from: clean(m[5]),
    to: clean(m[6]),
    kind: 'other',
  };

  const fromEx = isExchange(event.from);
  const toEx = isExchange(event.to);
  if (event.symbol === 'BTC' && event.action === 'transferred') {
    if (toEx && !fromEx) event.kind = 'btc-inflow';
    else if (fromEx && !toEx) event.kind = 'btc-outflow';
    else if (fromEx && toEx) event.kind = 'btc-internal';
    else event.kind = 'btc-unknown';
  } else if (STABLECOINS.has(event.symbol)) {
    if (event.action === 'minted') event.kind = 'stable-mint';
    else if (event.action === 'burned') event.kind = 'stable-burn';
    else if (toEx && !fromEx) event.kind = 'stable-inflow'; // dry powder arriving at exchanges
    else event.kind = 'stable-other';
  }
  return event;
}

export async function getTelegramFeed({ channel = config.telegramChannel } = {}) {
  const html = await fetchText(`https://t.me/s/${channel}`, { headers: { accept: 'text/html' } });
  const blocks = [
    ...html.matchAll(new RegExp(`data-post="${channel}/(\\d+)"([\\s\\S]*?)(?=data-post="${channel}/\\d+"|$)`, 'g')),
  ];
  const messages = [];
  for (const b of blocks) {
    const textHtml = (b[2].match(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/) || [])[1];
    const datetime = (b[2].match(/<time datetime="([^"]+)"/) || [])[1];
    if (!textHtml) continue;
    const text = decode(textHtml);
    messages.push({
      id: Number(b[1]),
      time: datetime ? new Date(datetime).getTime() : null,
      text,
      event: parseWhaleMessage(text),
    });
  }
  messages.sort((a, b) => a.id - b.id);

  // BTC exchange netflow over whatever window the visible messages span
  const btc = messages.filter((m) => m.event?.kind.startsWith('btc-'));
  const sum = (kind) => btc.filter((m) => m.event.kind === kind).reduce((s, m) => s + m.event.amount, 0);
  const times = messages.map((m) => m.time).filter(Boolean);
  const windowHours = times.length >= 2 ? (Math.max(...times) - Math.min(...times)) / 3600_000 : null;
  const stableToExchangeUsd = messages
    .filter((m) => m.event?.kind === 'stable-inflow')
    .reduce((s, m) => s + m.event.usd, 0);

  const netflow = {
    inflowBtc: sum('btc-inflow'),
    outflowBtc: sum('btc-outflow'),
    internalBtc: sum('btc-internal'),
    unknownBtc: sum('btc-unknown'),
    btcEventCount: btc.length,
    stableToExchangeUsd,
    windowHours: windowHours === null ? null : Math.round(windowHours * 10) / 10,
  };
  netflow.netBtc = netflow.inflowBtc - netflow.outflowBtc;

  return { channel, messages, netflow };
}
