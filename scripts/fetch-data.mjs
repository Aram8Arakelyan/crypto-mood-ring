#!/usr/bin/env node
// Fetches a fresh CoinStats snapshot and writes it to ../data.json.
// Reads COINSTATS_API_KEY from .env (local dev) or the process env (CI).
// Run: npm run fetch

import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSnapshot } from '../assets/coinstats.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (zero dependencies). Real env vars win, so CI secrets
// always take precedence over a stray local file.
async function loadDotEnv() {
  try {
    const text = await readFile(join(ROOT, '.env'), 'utf8');
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*?)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (v) process.env[m[1]] = v;
    }
  } catch {
    /* no .env file — fall back to the real environment (CI) */
  }
}

await loadDotEnv();

const apiKey = process.env.COINSTATS_API_KEY;
if (!apiKey) {
  console.error('✗ Missing COINSTATS_API_KEY.');
  console.error('  Local:  copy .env.example to .env and paste your key.');
  console.error('  CI:     add it as the repo secret COINSTATS_API_KEY.');
  console.error('  Get a free key at https://openapi.coinstats.app');
  process.exit(1);
}

console.log('⏳ Fetching CoinStats snapshot…');
const snapshot = await buildSnapshot(apiKey, { log: (m) => console.log('   ' + m) });

// Guardrail: never overwrite a healthy data.json with a totally empty result
// (e.g. a transient outage or a bad key would otherwise blank the dashboard).
const hasData = snapshot.fearGreed || snapshot.trending.length > 0 || snapshot.global;
if (!hasData) {
  console.error('✗ Snapshot came back empty — keeping the existing data.json.');
  process.exit(1);
}

const out = join(ROOT, 'data.json');
await writeFile(out, JSON.stringify(snapshot, null, 2) + '\n');
console.log(`✓ Wrote ${out}`);
console.log(`  source=${snapshot.source}  updatedAt=${snapshot.updatedAt}`);
console.log(
  `  fearGreed=${snapshot.fearGreed?.now.value ?? '—'}  trending=${snapshot.trending.length}` +
    `  gainers=${snapshot.gainers.length}  losers=${snapshot.losers.length}  news=${snapshot.news.length}`,
);
