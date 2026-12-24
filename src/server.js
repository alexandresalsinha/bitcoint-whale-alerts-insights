import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config } from './config.js';
import { collectSnapshot } from './collect.js';
import { getTelegramFeed } from './sources/telegram.js';

let cache = null;
let cacheTime = 0;
let inflight = null;

async function getSnapshot() {
  const fresh = cache && Date.now() - cacheTime < config.refreshSec * 1000;
  if (fresh) return cache;
  if (!inflight) {
    inflight = collectSnapshot()
      .then((s) => {
        cache = s;
        cacheTime = Date.now();
        return s;
      })
      .finally(() => {
        inflight = null;
      });
  }
  // If we have a stale copy, serve it immediately while the refresh runs.
  return cache ?? inflight;
}

// ── Realtime layer: poll the Whale Alert Telegram channel and push new
//    messages to connected dashboards over Server-Sent Events. ──────────────
const sseClients = new Set();

function broadcast(obj) {
  const frame = `data: ${JSON.stringify(obj)}\n\n`;
  for (const res of sseClients) res.write(frame);
}

let lastTgId = 0;
let tgErrorLogged = false;

async function pollTelegram() {
  try {
    const feed = await getTelegramFeed();
    tgErrorLogged = false;
    const fresh = feed.messages.filter((m) => m.id > lastTgId);
    if (lastTgId > 0 && fresh.length) {
      broadcast({ type: 'whale-alert', channel: feed.channel, messages: fresh, netflow: feed.netflow });
      for (const m of fresh) {
        console.log(`  📣 [${new Date(m.time ?? Date.now()).toLocaleTimeString()}] ${m.text}`);
      }
      // New labeled flows change the picture — let the next snapshot request recompute.
      cacheTime = 0;
    }
    if (feed.messages.length) lastTgId = Math.max(lastTgId, ...feed.messages.map((m) => m.id));
  } catch (err) {
    if (!tgErrorLogged) {
      console.error(`telegram poll failed (will keep retrying): ${err.message}`);
      tgErrorLogged = true;
    }
  }
}

export function startServer(port) {
  const htmlPath = path.join(ROOT, 'public', 'dashboard.html');
  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === '/' || req.url === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(htmlPath));
      } else if (req.url === '/api/snapshot') {
        const s = await getSnapshot();
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(s));
      } else if (req.url === '/api/events') {
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        res.write('retry: 5000\n\n');
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
      } else {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
      }
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use — pick another with: npm run dashboard -- --port 3210 (or set PORT in .env)`);
      process.exit(1);
    }
    throw err;
  });
  server.listen(port, () => {
    console.log(`Dashboard running at http://localhost:${port}`);
    console.log(`Data refreshes at most every ${config.refreshSec}s; Telegram @${config.telegramChannel} polled every ${config.telegramPollSec}s (live push via SSE).`);
  });

  // Warm the cache so the first page load is fast, then start the live poller.
  getSnapshot().catch((e) => console.error('initial collection failed:', e.message));
  pollTelegram();
  setInterval(pollTelegram, config.telegramPollSec * 1000);
  const heartbeat = setInterval(() => broadcast({ type: 'ping', t: Date.now() }), 25000);
  heartbeat.unref?.();
  return server;
}
