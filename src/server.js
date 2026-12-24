import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config } from './config.js';
import { collectSnapshot } from './collect.js';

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
    console.log(`Data refreshes at most every ${config.refreshSec}s (first load fetches live).`);
  });
  // Warm the cache so the first page load is fast.
  getSnapshot().catch((e) => console.error('initial collection failed:', e.message));
  return server;
}
