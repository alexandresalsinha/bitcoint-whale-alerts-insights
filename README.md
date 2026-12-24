# 🐋 Bitcoin Whale Insights

A zero-dependency Node.js app that implements the **"Bitcoin Whale Detection & Tracking Guide"** (see the PDF in this folder): it pulls free public data sources, detects large BTC capital movements, classifies them, reads market structure, and condenses everything into a single weighted market bias.

## Quick start

Requires Node.js ≥ 18 (no `npm install` needed — there are no dependencies).

```sh
npm start                 # one-shot insights report in the terminal
npm run watch             # continuous monitoring + alerts for new whale txs
npm run dashboard         # web dashboard at http://localhost:3000
npm run json              # full snapshot as JSON (for piping into other tools)

node src/index.js --serve --port 3210   # dashboard on another port
```

## What it does (mapping to the guide)

| Guide concept | Implementation | Source |
|---|---|---|
| **Step 1 — Setup alerts** (≥1,000 BTC / $10M txs) | Discovers all txs ≥ `WHALE_MIN_BTC` (default 100 BTC) in the lookback window | Blockchair (falls back to scanning recent blocks on blockchain.info) |
| **Step 2 — Identify entity** | Classifies each tx as *inflow* (→ exchange), *outflow* (← exchange), *internal reshuffle* (filtered out as noise, exactly as the guide says), or *unlabeled* | mempool.space tx details + `data/exchange-addresses.json` |
| **Step 3 — Verify aggregate trend** | Netflow is aggregated over the window; ETF flows blend the latest day with the 7-session trend | — |
| **Dormant wallet activation** | Checks the age of the coins being spent in the largest txs; flags anything older than `DORMANT_YEARS` | mempool.space (input prev-tx lookup) |
| **Exchange inflows/outflows** | The netflow signal (weight 3) | on-chain classification |
| **Stablecoin reserves** (USDT/USDC dry powder) | Tracks 7-day net minting/burning of USDC and USDT (market cap ≈ supply for a $1-pegged coin); minted supply = buying power on the sidelines | CoinGecko (keyless) |
| **Spoofing / fake walls** | Detects resting limit walls ±5% of mid-price; explicitly down-weighted and caveated as spoofable | Binance spot depth |
| **Derivative metrics** (OI, funding, put/call style skew) | Funding rate (contrarian read), 24h OI change vs price, taker buy/sell ratio | Binance futures (public) |
| **Top Trader Long/Short (positions vs accounts)** | The guide's section 3A divergence read: big positions vs account counts | Binance futures data endpoints |
| **Market trades feed / TWAP detection** | Counts single trades > `LARGE_TRADE_USD` and their buy/sell dominance | Binance aggTrades |
| **ETF flow trackers** | Daily spot-ETF net flows, latest day + trailing 7 sessions | Farside Investors |
| **Whale Alert** | Optional labeled transfer feed if you add a free API key | whale-alert.io |

Every signal scores −2 (strongly bearish) to +2 (strongly bullish) with a weight; the weighted sum becomes the **overall bias** (−100…+100) with a data-coverage percentage, so a degraded source lowers confidence instead of silently skewing the result.

## Configuration

Copy `.env.example` to `.env` and adjust. Everything has sane defaults; the app runs with zero config. Key knobs:

| Variable | Default | Meaning |
|---|---|---|
| `WHALE_MIN_BTC` | 100 | single-tx size that counts as a whale move |
| `LOOKBACK_HOURS` | 24 | discovery window (Blockchair path) |
| `DORMANT_YEARS` | 2 | coin age that counts as "dormant coins waking up" |
| `LARGE_TRADE_USD` | 250000 | market trade size counted as institutional |
| `WALL_RANGE_PCT` | 5 | distance from mid-price scanned for limit walls |
| `CURRENCY` | EUR | display currency — all USD source values are converted at the live USD→EUR rate (mempool.space, Binance fallback); set `USD` for raw values |
| `FALLBACK_BLOCKS` | 6 | blocks scanned when Blockchair is rate-limited (~10 min each) |
| `WATCH_INTERVAL_SEC` | 180 | refresh interval for `--watch` |
| `PORT` | 3000 | dashboard port |
| `WHALE_ALERT_API_KEY` | — | optional, free at whale-alert.io; adds a labeled 1h transfer feed |

## Improving entity attribution

Exchange inflow/outflow classification uses `data/exchange-addresses.json` — a seed list of famous, publicly documented exchange cold wallets. The more addresses you add, the more of the "unlabeled" volume gets classified. Look addresses up on [Arkham](https://platform.arkhamintelligence.com) or [BitInfoCharts' rich list](https://bitinfocharts.com/top-100-richest-bitcoin-addresses.html) and add them as `"address": "Exchange (label)"`.

## Notes & limitations

- **Blockchair rate-limits shared/corporate IPs** (HTTP 430). The app automatically falls back to scanning the last `FALLBACK_BLOCKS` blocks via blockchain.info — a shorter window (~1h), reported honestly in the output.
- **Farside is behind Cloudflare**, which rejects Node's TLS fingerprint; the app falls back to `curl` (bundled with Windows 10+, macOS, and most Linux distros).
- Unlabeled wallet-to-wallet volume may be OTC settlement (the guide's point) — or exchange wallets simply missing from the local list. The report says so rather than guessing.
- Order-book walls are the weakest evidence tier: they can be spoofed and pulled.
- This is market intelligence tooling, **not financial advice**.

## Project layout

```
src/
  index.js              CLI entry (report / --watch / --json / --serve)
  config.js             defaults + .env loader
  http.js               fetch with timeout/retry + concurrency pool
  whales.js             discovery → classification → dormancy (guide steps 1–3)
  collect.js            runs all sources in parallel, builds the snapshot
  server.js             dashboard HTTP server (cached snapshots)
  exchanges.js          exchange address labeling
  sources/              one module per data source
  insights/analyzer.js  signal scoring + overall bias
  insights/report.js    terminal rendering
public/dashboard.html   web dashboard (vanilla JS, light/dark)
data/exchange-addresses.json   extensible exchange wallet list
```
