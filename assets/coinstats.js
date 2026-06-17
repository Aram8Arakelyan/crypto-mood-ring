// Shared CoinStats client + normalizer.
// Runs unchanged in Node 18+ (scripts/fetch-data.mjs) and in the browser (app.js
// "bring your own key" live refresh). Uses only the global `fetch`.
//
// Everything funnels into one normalized snapshot shape so the UI never has to
// know about CoinStats' raw field names:
//
//   {
//     updatedAt, source,
//     fearGreed: { now:{value,classification}, yesterday, lastWeek } | null,
//     global:    { marketCap, marketCapChange24h, volume24h, btcDominance } | null,
//     trending:  [ {id,symbol,name,rank,price,change24h,marketCap,icon} ],
//     gainers:   [ {...coin, sparkline:[Number]} ],
//     losers:    [ {...coin, sparkline:[Number]} ],
//     news:      [ {title,source,link,date} ]
//   }

export const BASE_URL = 'https://openapiv1.coinstats.app';

// --- tiny helpers ----------------------------------------------------------

const num = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v);
  return Number.isFinite(n) ? n : null;
};

// Return the first defined value among `keys` on `obj`.
const pick = (obj, keys) => {
  if (!obj) return undefined;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  return undefined;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Map a 0–100 index to a Fear & Greed label (fallback when the API omits one). */
export function classify(value) {
  if (value == null) return 'Unknown';
  if (value < 25) return 'Extreme Fear';
  if (value < 45) return 'Fear';
  if (value <= 55) return 'Neutral';
  if (value <= 75) return 'Greed';
  return 'Extreme Greed';
}

/** Evenly downsample a numeric series to at most `n` points (keeps first & last). */
function downsample(series, n = 24) {
  if (series.length <= n) return series;
  const step = (series.length - 1) / (n - 1);
  const out = [];
  for (let i = 0; i < n; i++) out.push(series[Math.round(i * step)]);
  return out;
}

async function get(path, apiKey, fetchImpl, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${BASE_URL}${path}`, {
      headers: { 'X-API-KEY': apiKey, accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} (${path})`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// --- normalizers (pure; exported for unit-testing / reuse) -----------------

export function normalizeCoin(c) {
  return {
    id: c.id ?? c.coinId ?? String(c.symbol || '').toLowerCase(),
    symbol: String(c.symbol || '').toUpperCase(),
    name: c.name || c.symbol || 'Unknown',
    rank: num(pick(c, ['rank', 'marketCapRank'])),
    price: num(pick(c, ['price', 'priceUsd', 'priceUSD'])),
    change24h: num(pick(c, ['priceChange1d', 'priceChange24h', 'percentChange24h', 'change'])),
    marketCap: num(pick(c, ['marketCap', 'marketCapUsd', 'market_cap'])),
    icon: c.icon || c.iconUrl || c.image || '',
  };
}

export function normalizeFearGreed(raw) {
  const root = raw?.data ?? raw ?? {};
  const one = (x) => {
    if (!x) return null;
    const value = num(pick(x, ['value', 'now', 'index']));
    if (value == null) return null;
    return {
      value,
      classification:
        pick(x, ['value_classification', 'valueClassification', 'classification', 'name']) ||
        classify(value),
    };
  };
  const now = one(root.now ?? root.today ?? (Array.isArray(root) ? root[0] : root));
  if (!now) return null;
  return {
    now,
    yesterday: one(root.yesterday ?? root.previousDay),
    lastWeek: one(root.lastWeek ?? root.last_week ?? root.previousWeek),
  };
}

export function normalizeGlobal(raw) {
  const r = raw?.data ?? raw ?? {};
  const g = {
    marketCap: num(pick(r, ['marketCap', 'totalMarketCap', 'market_cap', 'marketcap'])),
    marketCapChange24h: num(
      pick(r, ['marketCapChange', 'marketCapChange24h', 'marketCapChangePercentage24h']),
    ),
    volume24h: num(pick(r, ['volume', 'totalVolume', 'volume24h', 'vol24h', 'totalVolume24h'])),
    btcDominance: num(pick(r, ['btcDominance', 'bitcoinDominance', 'btcDom', 'dominance'])),
  };
  return g.marketCap != null || g.btcDominance != null || g.volume24h != null ? g : null;
}

export function normalizeNews(n) {
  return {
    title: n.title || n.text || '',
    source: n.source || n.feedSource || n.sourceName || 'CoinStats',
    link: n.link || n.url || n.sourceLink || n.shareURL || '#',
    date: n.feedDate || n.date || n.publishedAt || n.updatedAt || null,
  };
}

export function extractSeries(raw) {
  let arr = raw;
  if (!Array.isArray(arr)) arr = raw?.chart ?? raw?.data ?? raw?.result ?? [];
  if (!Array.isArray(arr)) return [];
  const series = arr
    .map((p) => (Array.isArray(p) ? num(p[1]) : num(pick(p ?? {}, ['price', 'value', 'close', '1']))))
    .filter((v) => v != null);
  return downsample(series, 24);
}

// --- orchestration ---------------------------------------------------------

/**
 * Fetch every section we care about and assemble one normalized snapshot.
 * Each section is independently fault-tolerant: a failing endpoint logs and is
 * skipped rather than aborting the whole run.
 *
 * @param {string} apiKey  CoinStats X-API-KEY
 * @param {object} [opts]
 * @param {function} [opts.fetch]  fetch implementation (defaults to globalThis.fetch)
 * @param {function} [opts.log]    progress logger (msg) => void
 * @param {number}   [opts.movers] how many gainers/losers to keep (default 5)
 * @param {number}   [opts.spacingMs] delay between chart calls to respect rate limits
 * @param {boolean}  [opts.sparklines] fetch per-coin sparklines (default true)
 */
export async function buildSnapshot(apiKey, opts = {}) {
  const fetchImpl = opts.fetch || globalThis.fetch;
  const log = opts.log || (() => {});
  const moversCount = opts.movers ?? 5;
  const spacingMs = opts.spacingMs ?? 260; // free tier = 2 req/s
  const wantSparklines = opts.sparklines !== false;

  if (!fetchImpl) throw new Error('No fetch implementation available (need Node 18+ or a browser).');
  if (!apiKey) throw new Error('Missing CoinStats API key.');

  const snapshot = {
    updatedAt: new Date().toISOString(),
    source: 'live',
    fearGreed: null,
    global: null,
    trending: [],
    gainers: [],
    losers: [],
    news: [],
  };

  // 1) Fear & Greed — the centerpiece mood.
  try {
    snapshot.fearGreed = normalizeFearGreed(await get('/insights/fear-and-greed', apiKey, fetchImpl));
    log(snapshot.fearGreed ? `✓ fear & greed: ${snapshot.fearGreed.now.value}` : '· fear & greed: empty');
  } catch (e) {
    log(`✗ fear & greed: ${e.message}`);
  }

  // 2) Coins — one call powers trending + gainers + losers.
  let coins = [];
  try {
    const raw = await get('/coins?limit=100', apiKey, fetchImpl);
    const list = Array.isArray(raw) ? raw : raw.result || raw.coins || raw.data || [];
    coins = list.map(normalizeCoin).filter((c) => c.symbol);
    log(`✓ coins: ${coins.length}`);
  } catch (e) {
    log(`✗ coins: ${e.message}`);
  }

  if (coins.length) {
    const clone = (c) => ({ ...c });
    snapshot.trending = [...coins].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)).slice(0, 8).map(clone);
    const movers = coins.filter((c) => c.change24h != null);
    snapshot.gainers = [...movers].sort((a, b) => b.change24h - a.change24h).slice(0, moversCount).map(clone);
    snapshot.losers = [...movers].sort((a, b) => a.change24h - b.change24h).slice(0, moversCount).map(clone);
  }

  // 3) Global market — total cap, 24h volume, BTC dominance.
  try {
    snapshot.global = normalizeGlobal(await get('/markets', apiKey, fetchImpl));
    log(snapshot.global ? '✓ markets' : '· markets: empty');
  } catch (e) {
    log(`✗ markets: ${e.message}`);
  }
  // Fallback: approximate from the coins list if /markets was unavailable.
  if (!snapshot.global && coins.length) {
    const caps = coins.map((c) => c.marketCap).filter((v) => v != null);
    const total = caps.reduce((a, b) => a + b, 0);
    const btc = coins.find((c) => c.symbol === 'BTC');
    snapshot.global = {
      marketCap: total || null,
      marketCapChange24h: null,
      volume24h: null,
      btcDominance: btc && total ? +((btc.marketCap / total) * 100).toFixed(2) : null,
      approx: true,
    };
    log('· markets: approximated from coins');
  }

  // 4) Sparklines for the movers (kept small to stay within free-tier credits).
  if (wantSparklines) {
    const targets = [...snapshot.gainers, ...snapshot.losers];
    let ok = 0;
    for (const coin of targets) {
      try {
        coin.sparkline = extractSeries(await get(`/coins/${coin.id}/charts?period=1w`, apiKey, fetchImpl));
        if (coin.sparkline.length) ok++;
      } catch {
        coin.sparkline = [];
      }
      if (spacingMs) await sleep(spacingMs);
    }
    log(`✓ sparklines: ${ok}/${targets.length}`);
  }

  // 5) News headlines.
  try {
    const raw = await get('/news?limit=8', apiKey, fetchImpl);
    const list = Array.isArray(raw) ? raw : raw.result || raw.news || raw.data || [];
    snapshot.news = list.slice(0, 8).map(normalizeNews).filter((n) => n.title);
    log(`✓ news: ${snapshot.news.length}`);
  } catch (e) {
    log(`✗ news: ${e.message}`);
  }

  return snapshot;
}
