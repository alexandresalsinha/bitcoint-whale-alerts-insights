import { config } from '../config.js';
import { makeMoney } from './money.js';

// Second-opinion layer: the whole snapshot is condensed into a digest and sent
// to Google Gemini, which returns structured narrative insights (strict JSON).

function digest(s) {
  const { sym, conv } = makeMoney(s.fx);
  const eur = (n) => (n === null || n === undefined ? null : Math.round(conv(n)));
  return {
    generated_at: s.generatedAt,
    display_currency: sym,
    btc_price: eur(s.price?.price),
    price_change_24h_pct: s.price?.change24hPct,
    overall_bias: s.insights.overall,
    signals: s.insights.signals.map((sg) => ({
      name: sg.name,
      category: sg.category,
      direction: sg.direction,
      score: sg.score,
      weight: sg.weight,
      detail: sg.detail,
    })),
    onchain_whale_netflow_btc: s.whales?.netflow ?? null,
    dormant_activations: (s.whales?.dormant ?? []).map((t) => ({ btc: t.btc, years_dormant: t.dormantYears })),
    whale_alert_telegram: s.telegram
      ? { netflow: s.telegram.netflow, recent_messages: s.telegram.messages.slice(-12).map((m) => m.text) }
      : null,
    stablecoin_supply: s.stablecoins ?? null,
    fear_greed_index: s.fearGreed ?? null,
    etf_flows_last7_usd_millions: s.etf?.last7 ?? null,
    derivatives: s.derivatives ?? null,
    order_book: s.orderBook
      ? {
          buy_walls: s.orderBook.buyWalls,
          sell_walls: s.orderBook.sellWalls,
          bid_depth_2pct_btc: s.orderBook.bidDepth2PctBtc,
          ask_depth_2pct_btc: s.orderBook.askDepth2PctBtc,
        }
      : null,
  };
}

const PROMPT = `You are a senior crypto on-chain and market-structure analyst.
You receive a live dataset about Bitcoin whale activity assembled using this methodology:
exchange inflows = potential selling pressure; exchange outflows = accumulation;
dormant wallet activation = caution; stablecoin minting / transfers to exchanges = dry powder;
spot ETF flows = institutional demand; funding/OI/top-trader ratios = leveraged positioning;
order-book walls = support/resistance but spoofable (weakest evidence).

Analyze the dataset and respond with ONLY a JSON object matching exactly this schema:
{
  "headline": "string, max 90 chars, punchy market read",
  "summary": "string, 2-4 sentences synthesizing the overall picture",
  "outlook": {
    "short_term": { "bias": "bullish|bearish|neutral", "text": "string, 1 sentence, hours-to-days" },
    "medium_term": { "bias": "bullish|bearish|neutral", "text": "string, 1 sentence, days-to-weeks" }
  },
  "key_observations": ["3-5 strings, each citing specific numbers from the data"],
  "risks": ["2-4 strings, what could invalidate the read"],
  "watch_items": ["2-4 strings, concrete things to monitor next"],
  "contrarian_view": "string, 1-2 sentences, the strongest argument against your own read",
  "confidence_pct": 0
}
Monetary values in the dataset are expressed in the display_currency given.
Be specific and quantitative; weigh signals by their stated weight and evidence quality.
Dataset:
`;

export async function getAiInsights(snapshot) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent?key=${config.geminiKey}`;
  const body = {
    contents: [{ parts: [{ text: PROMPT + JSON.stringify(digest(snapshot)) }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(`Gemini HTTP ${res.status}: ${err?.error?.message?.slice(0, 120) ?? 'request failed'}`);
  }
  const json = await res.json();
  let text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned no content');
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const ai = JSON.parse(text);
  ai.model = config.geminiModel;
  ai.generatedAt = new Date().toISOString();
  return ai;
}
