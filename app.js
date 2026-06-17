// Crypto Mood Ring — front-end controller.
// Loads the baked data.json (refreshed by a GitHub Action) and renders it.
// Optionally re-fetches live in the browser with a user-supplied API key.

import { buildSnapshot } from './assets/coinstats.js';

const UP = '#2bd99b';
const DOWN = '#ff5d73';
const KEY_STORE = 'cmr_api_key';

// Five mood bands -> background colors + accent + face.
const MOODS = [
  { max: 24, name: 'Extreme Fear', emoji: '😱', c1: '#7a1020', c2: '#3b0d12', accent: '#ff4d5e' },
  { max: 44, name: 'Fear', emoji: '😨', c1: '#8a3310', c2: '#3a160b', accent: '#ff8a3c' },
  { max: 55, name: 'Neutral', emoji: '😐', c1: '#6b5d1a', c2: '#2b2710', accent: '#e8c14a' },
  { max: 75, name: 'Greed', emoji: '😎', c1: '#0f6b4a', c2: '#08291f', accent: '#28d9a0' },
  { max: 100, name: 'Extreme Greed', emoji: '🤑', c1: '#0f8a3e', c2: '#06301a', accent: '#3cff8e' },
];
const moodFor = (v) => MOODS.find((m) => (v ?? 50) <= m.max) || MOODS[2];

// ---- formatting helpers ---------------------------------------------------

const $ = (id) => document.getElementById(id);

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
}

function fmtPrice(p) {
  if (p == null) return '—';
  if (p >= 1) return '$' + p.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return '$' + p.toLocaleString('en-US', { maximumSignificantDigits: 4 });
}

function fmtPct(x) {
  if (x == null) return '—';
  return (x >= 0 ? '+' : '') + x.toFixed(2) + '%';
}

function fmtCompactUSD(n) {
  if (n == null) return '—';
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(n);
}

function timeAgo(iso) {
  if (!iso) return '';
  const secs = (Date.now() - new Date(iso).getTime()) / 1000;
  if (secs < 0) return 'just now';
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`;
  return `${Math.floor(secs / 86400)} d ago`;
}

function hslFromString(s) {
  let h = 0;
  for (const ch of String(s || '?')) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 68% 60%)`;
}

// ---- small DOM builders ---------------------------------------------------

function coinIcon(coin) {
  if (coin.icon) {
    const img = document.createElement('img');
    img.className = 'coin-ico';
    img.src = coin.icon;
    img.alt = coin.symbol || '';
    img.loading = 'lazy';
    img.onerror = () => img.replaceWith(letterIcon(coin.symbol));
    return img;
  }
  return letterIcon(coin.symbol);
}

function letterIcon(symbol) {
  const d = document.createElement('div');
  d.className = 'coin-ico letter';
  d.textContent = String(symbol || '?').slice(0, 2);
  d.style.background = hslFromString(symbol);
  return d;
}

function sparklineSVG(series, up) {
  const w = 64;
  const h = 26;
  const pad = 3;
  const color = up ? UP : DOWN;
  if (!Array.isArray(series) || series.length < 2) {
    return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;
  }
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const step = (w - pad * 2) / (series.length - 1);
  const pts = series.map((v, i) => [
    +(pad + i * step).toFixed(1),
    +(h - pad - ((v - min) / span) * (h - pad * 2)).toFixed(1),
  ]);
  const line = 'M' + pts.map((p) => p.join(',')).join(' L');
  const area = `${line} L${pts[pts.length - 1][0]},${h} L${pts[0][0]},${h} Z`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <path d="${area}" fill="${color}" opacity="0.13"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

function svgEl(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstChild;
}

// ---- renderers ------------------------------------------------------------

function setMood(value) {
  const m = moodFor(value);
  const s = document.documentElement.style;
  s.setProperty('--mood-1', m.c1);
  s.setProperty('--mood-2', m.c2);
  s.setProperty('--accent', m.accent);
  document.body.dataset.mood = m.name.toLowerCase().replace(/\s+/g, '-');
}

function setGauge(value) {
  const track = document.querySelector('.gauge-track');
  const marker = $('markerG');
  if (!track || !marker) return;
  const v = Math.max(0, Math.min(100, value ?? 50));
  const len = track.getTotalLength();
  const pt = track.getPointAtLength(len * (v / 100));
  marker.style.transform = `translate(${pt.x}px, ${pt.y}px)`;
}

function renderGauge(fearGreed) {
  const now = fearGreed?.now;
  const value = now?.value ?? null;
  setMood(value);
  $('moodValue').textContent = value == null ? '—' : value;
  $('moodEmoji').textContent = moodFor(value).emoji;
  $('moodLabel').textContent = now?.classification || moodFor(value).name;
  if (value != null) requestAnimationFrame(() => setGauge(value));
}

function renderTrendMini(fearGreed) {
  const el = $('trendMini');
  el.innerHTML = '';
  const now = fearGreed?.now?.value;
  if (now == null) return;
  const rows = [
    ['Yesterday', fearGreed.yesterday?.value],
    ['Last week', fearGreed.lastWeek?.value],
  ];
  for (const [label, past] of rows) {
    if (past == null) continue;
    const diff = now - past;
    const cls = diff >= 0 ? 'up-text' : 'down-text';
    const sign = diff >= 0 ? '▲' : '▼';
    const li = document.createElement('li');
    li.innerHTML = `${label} <b>${past}</b> <span class="${cls}">${sign} ${Math.abs(diff)}</span>`;
    el.appendChild(li);
  }
}

function statCard(label, value, sub) {
  const d = document.createElement('div');
  d.className = 'stat';
  d.innerHTML =
    `<div class="label">${esc(label)}</div><div class="value">${esc(value)}</div>` +
    (sub ? `<div class="sub ${sub.cls}">${esc(sub.text)}</div>` : '');
  return d;
}

function renderStats(global) {
  const el = $('stats');
  el.innerHTML = '';
  if (!global) return;
  const capSub =
    global.marketCapChange24h != null
      ? { text: fmtPct(global.marketCapChange24h) + ' · 24h', cls: global.marketCapChange24h >= 0 ? 'up-text' : 'down-text' }
      : null;
  el.append(
    statCard('Total market cap', fmtCompactUSD(global.marketCap), capSub),
    statCard('24h volume', fmtCompactUSD(global.volume24h), null),
    statCard('BTC dominance', global.btcDominance != null ? global.btcDominance.toFixed(1) + '%' : '—', null),
  );
}

function renderTrending(list) {
  const el = $('trending');
  el.innerHTML = '';
  for (const coin of list || []) {
    const up = (coin.change24h ?? 0) >= 0;
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.appendChild(coinIcon(coin));
    const info = document.createElement('div');
    info.innerHTML =
      `<span class="sym">${esc(coin.symbol)}</span> ` +
      `<span class="chg ${up ? 'up-text' : 'down-text'}">${fmtPct(coin.change24h)}</span>` +
      `<div class="price">${fmtPrice(coin.price)}</div>`;
    chip.appendChild(info);
    el.appendChild(chip);
  }
}

function renderMovers(id, list) {
  const el = $(id);
  el.innerHTML = '';
  for (const coin of list || []) {
    const up = (coin.change24h ?? 0) >= 0;
    const li = document.createElement('li');
    li.className = 'mover';

    li.appendChild(coinIcon(coin));

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = `<div class="sym">${esc(coin.symbol)}</div><div class="name">${esc(coin.name)}</div>`;
    li.appendChild(meta);

    li.appendChild(svgEl(sparklineSVG(coin.sparkline, up)));

    const right = document.createElement('div');
    right.className = 'right';
    right.innerHTML =
      `<div class="price">${fmtPrice(coin.price)}</div>` +
      `<div class="pill ${up ? 'up' : 'down'}">${fmtPct(coin.change24h)}</div>`;
    li.appendChild(right);

    el.appendChild(li);
  }
}

function renderNews(list) {
  const el = $('news');
  el.innerHTML = '';
  for (const n of list || []) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'headline';
    a.href = n.link || '#';
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = n.title;
    const src = document.createElement('span');
    src.className = 'src';
    src.textContent = [n.source, n.date ? timeAgo(n.date) : ''].filter(Boolean).join(' · ');
    li.append(a, src);
    el.appendChild(li);
  }
}

function renderUpdated(data) {
  const el = $('updated');
  const label =
    data.source === 'sample'
      ? 'sample data'
      : data.source === 'live'
      ? `live · ${timeAgo(data.updatedAt)}`
      : `updated ${timeAgo(data.updatedAt)}`;
  el.textContent = label;
  el.title = `${data.updatedAt} (source: ${data.source})`;
}

function render(data) {
  renderGauge(data.fearGreed);
  renderTrendMini(data.fearGreed);
  renderStats(data.global);
  renderTrending(data.trending);
  renderMovers('gainers', data.gainers);
  renderMovers('losers', data.losers);
  renderNews(data.news);
  renderUpdated(data);
  document.body.dataset.state = 'ready';
}

// ---- data loading ---------------------------------------------------------

let current = null;

async function loadBaked() {
  const res = await fetch('./data.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`data.json ${res.status}`);
  return res.json();
}

async function init() {
  try {
    current = await loadBaked();
    render(current);
  } catch (e) {
    $('moodLabel').textContent = 'Could not load data';
    $('updated').textContent = 'offline';
    console.error(e);
  }
}

// ---- live refresh (bring your own key) ------------------------------------

function setKeyStatus(text, kind) {
  const el = $('keyStatus');
  el.hidden = !text;
  el.textContent = text || '';
  el.className = 'dialog-status' + (kind ? ' ' + kind : '');
}

async function liveRefresh(key) {
  setKeyStatus('Fetching live data from CoinStats…');
  try {
    const snap = await buildSnapshot(key, { spacingMs: 320 });
    if (!(snap.fearGreed || snap.trending.length)) throw new Error('No data returned');
    current = snap;
    render(snap);
    setKeyStatus('Live data loaded ✓', 'ok');
    setTimeout(() => $('keyDialog').close(), 900);
  } catch (e) {
    const hint =
      /fetch|cors|network/i.test(e.message)
        ? 'Your browser may be blocking the direct call (CORS). The public snapshot still auto-refreshes via GitHub Actions.'
        : 'The public snapshot still auto-refreshes via GitHub Actions.';
    setKeyStatus(`Live refresh failed: ${e.message}. ${hint}`, 'err');
  }
}

function wireControls() {
  $('refreshBtn').addEventListener('click', async () => {
    const key = localStorage.getItem(KEY_STORE);
    if (key) return liveRefresh(key);
    await init();
  });

  $('keyBtn').addEventListener('click', () => {
    $('keyInput').value = localStorage.getItem(KEY_STORE) || '';
    setKeyStatus('');
    $('keyDialog').showModal();
  });

  $('keyCancel').addEventListener('click', () => $('keyDialog').close());

  $('keyClear').addEventListener('click', () => {
    localStorage.removeItem(KEY_STORE);
    $('keyInput').value = '';
    setKeyStatus('Key forgotten. The page will use the auto-refreshed snapshot.', 'ok');
  });

  $('keySave').addEventListener('click', () => {
    const key = $('keyInput').value.trim();
    if (!key) return setKeyStatus('Paste a key first.', 'err');
    localStorage.setItem(KEY_STORE, key);
    liveRefresh(key);
  });
}

wireControls();
init();
