import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

let labels = {};
try {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'exchange-addresses.json'), 'utf8'));
  for (const [addr, label] of Object.entries(raw)) {
    if (!addr.startsWith('_')) labels[addr] = label;
  }
} catch {
  labels = {};
}

export const labelFor = (addr) => (addr ? labels[addr] || null : null);
export const knownAddressCount = () => Object.keys(labels).length;
