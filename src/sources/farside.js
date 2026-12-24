import { execFile } from 'node:child_process';
import { fetchText } from '../http.js';

const URL = 'https://farside.co.uk/btc/';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// Farside sits behind Cloudflare, which rejects Node's TLS fingerprint (403)
// while letting curl through — so curl (bundled with Windows 10+/macOS/Linux)
// is the fallback transport.
function curlText(url) {
  return new Promise((resolve, reject) => {
    execFile(
      'curl',
      ['-sS', '--max-time', '20', '--compressed', '-A', UA, '-H', 'Accept: text/html', url],
      { maxBuffer: 10 * 1024 * 1024, windowsHide: true },
      (err, stdout) => (err ? reject(err) : resolve(stdout))
    );
  });
}

async function getHtml() {
  try {
    const html = await fetchText(URL, { headers: { accept: 'text/html' }, retries: 0 });
    if (html.includes('<table')) return html;
    throw new Error('blocked');
  } catch {
    return curlText(URL);
  }
}

const decode = (s) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8208;|&minus;|−/g, '-')
    .trim();

// "(123.4)" => -123.4, "-" => 0, "123.4" => 123.4 (values are US$ millions)
function parseNum(cell) {
  if (!cell) return null;
  const neg = /^\(.*\)$/.test(cell);
  const n = Number(cell.replace(/[(),$]/g, ''));
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

// Daily Bitcoin spot-ETF net flows (PDF: "ETF Flow Trackers ... Farside Investors").
export async function getEtfFlows() {
  const html = await getHtml();
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) =>
    [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => decode(c[1]))
  );
  const dateRe = /^\d{1,2} \w{3} \d{4}$/;
  const daily = rows
    .filter((cells) => cells.length > 2 && dateRe.test(cells[0]))
    .map((cells) => {
      // Last numeric cell in the row is the "Total" column.
      let total = null;
      for (let i = cells.length - 1; i > 0; i--) {
        const v = parseNum(cells[i]);
        if (v !== null) {
          total = v;
          break;
        }
      }
      return { date: cells[0], totalM: total };
    })
    .filter((r) => r.totalM !== null);

  if (!daily.length) throw new Error('could not parse the Farside ETF flow table (layout changed or blocked)');

  const last7 = daily.slice(-7);
  return {
    latest: last7[last7.length - 1],
    last7,
    sum7M: last7.reduce((s, r) => s + r.totalM, 0),
  };
}
