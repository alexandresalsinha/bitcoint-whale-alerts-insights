import { config } from './config.js';
import { collectSnapshot } from './collect.js';
import { renderReport, renderCompact, renderWhaleAlert } from './insights/report.js';
import { startServer } from './server.js';

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const portArg = args.indexOf('--port');
if (portArg >= 0 && args[portArg + 1]) config.port = Number(args[portArg + 1]) || config.port;

async function oneShot({ json = false } = {}) {
  const snapshot = await collectSnapshot();
  if (json) console.log(JSON.stringify(snapshot, null, 2));
  else console.log(renderReport(snapshot));
  return snapshot;
}

async function watch() {
  console.log(`Watching — refresh every ${config.watchIntervalSec}s. Ctrl+C to stop.\n`);
  const seen = new Set();
  const seenTg = new Set();
  let lastLabel = null;
  const cycle = async (full) => {
    try {
      const s = await collectSnapshot();
      const fresh = (s.whales?.txs || []).filter((t) => !seen.has(t.txid));
      (s.whales?.txs || []).forEach((t) => seen.add(t.txid));
      const freshTg = (s.telegram?.messages || []).filter((m) => !seenTg.has(m.id));
      (s.telegram?.messages || []).forEach((m) => seenTg.add(m.id));
      if (full) {
        console.log(renderReport(s));
      } else {
        console.log(renderCompact(s));
        // Skip the first cycle's backlog; afterwards every unseen tx is a genuine new alert.
        for (const t of fresh) console.log(renderWhaleAlert(t, config.whaleMinBtc));
        for (const m of freshTg) console.log(`  📣 TG: ${m.text}`);
        if (lastLabel && s.insights.overall.label !== lastLabel) {
          console.log(`  ⚡ BIAS CHANGE: ${lastLabel} → ${s.insights.overall.label}`);
        }
      }
      lastLabel = s.insights.overall.label;
    } catch (err) {
      console.error(`[${new Date().toLocaleTimeString()}] cycle failed: ${err.message}`);
    }
  };
  await cycle(true);
  setInterval(() => cycle(false), config.watchIntervalSec * 1000);
}

if (has('--serve') || has('--dashboard')) {
  startServer(config.port);
} else if (has('--watch')) {
  watch();
} else {
  oneShot({ json: has('--json') }).catch((err) => {
    console.error('Failed to build report:', err.message);
    process.exit(1);
  });
}
