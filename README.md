# 🔮 Crypto Mood Ring

**The crypto market wears its feelings.** A live, single-page dashboard whose entire
color scheme shifts with the market's **Fear & Greed** sentiment — deep crimson when the
market is terrified, golden-green when it's euphoric — wrapped around a real-time view of
prices, movers, dominance and headlines.

[![Powered by CoinStats API](https://img.shields.io/badge/Powered%20by-CoinStats%20API-6f5cff?style=flat-square)](https://coinstats.app/api/)
![License: MIT](https://img.shields.io/badge/license-MIT-3cff8e?style=flat-square)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-2bd99b?style=flat-square)
![Deploys to GitHub Pages](https://img.shields.io/badge/deploy-GitHub%20Pages-222?style=flat-square)

### 🌐 [**Live demo →**](https://aram8arakelyan.github.io/crypto-mood-ring/)  ·  📊 Data by the [**CoinStats Crypto API**](https://coinstats.app/api/)

![Crypto Mood Ring screenshot](docs/preview.png)

---

## ✨ What it does

A single glance tells you the mood of the entire crypto market:

- 🎭 **Fear & Greed gauge** — a spectrum dial (0–100) with the live value, classification,
  and a face that matches the mood. The **whole page recolors** to the current sentiment.
- 🌈 **Mood-reactive background** — five bands (Extreme Fear → Extreme Greed) drive an
  animated, drifting gradient. The page literally feels different on a red day vs. a green one.
- 💹 **Global stats** — total market cap (with 24h change), 24h volume, BTC dominance.
- 🏆 **Market leaders** — the top coins by rank, with live price and 24h change.
- 📈 **Top gainers & losers** — the day's biggest movers, each with a mini **sparkline**.
- 📰 **Latest headlines** — aggregated crypto news.
- 🔑 **Bring your own key** — by default the page shows a snapshot auto-refreshed by a
  GitHub Action, but you can paste your own CoinStats key to pull live data on demand
  (stored only in your browser).

## 🛟 How it works (and how the API key stays safe)

GitHub Pages is **static hosting** — there's no server to hide an API key behind. Putting a
key in client-side JavaScript would leak it to the world. So instead, a scheduled
**GitHub Action** acts as the backend: it holds the key as an encrypted repo secret,
fetches the data, and bakes a normalized `data.json` into the deployed site. Visitors load
real, recent data from a clickable URL — and the key is never committed or shipped to a browser.

```mermaid
flowchart LR
  A["GitHub Actions<br/>(push · manual · every 6h)"] -->|"X-API-KEY<br/>(repo secret)"| B(CoinStats API)
  B -->|"prices · Fear & Greed<br/>charts · news"| C[fetch-data.mjs]
  C -->|normalized| D[(data.json)]
  D --> E[GitHub Pages<br/>static site]
  E --> F((Visitor's browser))
  F -. "optional: your own key" .-> B
```

The browser only ever reads the pre-baked `data.json`; the optional "Live key" button sends
**your** key straight to CoinStats and to nobody else.

## 🎨 Mood bands

| Value | Mood | Vibe |
| --- | --- | --- |
| 0–24 | 😱 Extreme Fear | deep crimson |
| 25–44 | 😨 Fear | ember orange |
| 45–55 | 😐 Neutral | muted gold |
| 56–75 | 😎 Greed | teal green |
| 76–100 | 🤑 Extreme Greed | vivid green |

## 🚀 Run it locally

```bash
git clone https://github.com/Aram8Arakelyan/crypto-mood-ring.git
cd crypto-mood-ring

# Get a free key at https://openapi.coinstats.app (no credit card required)
cp .env.example .env        # then paste your key into .env

npm run dev                 # fetches fresh data.json, then serves on :4321
```

Then open <http://localhost:4321>. No build step, no `npm install` — there are **zero
dependencies**, just Node 18+ for the fetch script and local server.

Useful scripts:

| Command | Does |
| --- | --- |
| `npm run fetch` | Calls the CoinStats API and writes `data.json` |
| `npm run serve` | Serves the static site at `http://localhost:4321` |
| `npm run dev`   | `fetch` then `serve` |

## ☁️ Deploy your own (free)

1. **Fork** this repo.
2. Add your key as a secret: **Settings → Secrets and variables → Actions → New secret**,
   named `COINSTATS_API_KEY`.
3. Enable Pages: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Run the **Deploy Crypto Mood Ring** workflow (Actions tab → *Run workflow*), or just push.

Your dashboard goes live at `https://<your-username>.github.io/crypto-mood-ring/` and
refreshes itself every 6 hours.

## 📊 Powered by the CoinStats API

This project is built entirely on the **[CoinStats Crypto API](https://coinstats.app/api/)** —
grab a free key at **[openapi.coinstats.app](https://openapi.coinstats.app)**. Endpoints used:

| Data | Endpoint |
| --- | --- |
| Fear & Greed index | `GET /insights/fear-and-greed` |
| Coins, prices, 24h change | `GET /coins` |
| Global market (cap, volume, BTC dominance) | `GET /markets` |
| Price charts (sparklines) | `GET /coins/{id}/charts` |
| News | `GET /news` |

**Credits:** the free tier includes 20,000 credits/month at 2 req/sec. The Fear & Greed
endpoint is the priciest call, so refreshing every 6 hours keeps a comfortable margin. Bump
the cron in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) if your plan allows.

📚 Full docs: <https://coinstats.app/api/>

## 🧰 Tech

Vanilla HTML + CSS + ES modules. **No frameworks, no build tooling, no dependencies.** The
gauge and sparklines are hand-rolled SVG; the mood transitions use CSS `@property` color
animation. The same `assets/coinstats.js` client runs in both Node (the Action) and the
browser (live refresh).

## ⚠️ Disclaimer

Crypto Mood Ring is for fun and information only. It is **sentiment, not financial advice** —
crypto is volatile, always do your own research.

## 📄 License

[MIT](LICENSE) © Aram Arakelyan
