# Tool Chest

A set of tools I cocreated with Gemini for my personal use, shared for anyone who finds it useful. Zero-dependency static web hub (GitHub Pages) paired with a stateless Cloudflare Workers JSON API (`POST /v1/*`).

## Included Tools
- **CSV Studio** (`tools/timeseries-studio/`) — 100% browser-based multi-axis CSV plotter (Y1–Y4, Unified/Stacked, hover crosshair, A/B delta + slope pinning, drag-to-zoom, overview scrollbar, moving averages, log10, 4 themes, 150/300/600 DPI PNG + vector SVG export, filtered CSV, JSON presets, and a Correlation ≠ Causation demo).
- **Solar Altitude & Shadow Calculator** (`tools/solar-shadow/`) — Solar declination, hour angle, altitude, azimuth, sunrise/sunset, hourly table, and interactive shadow diagram.
- **API Docs Portal** (`api/`) — Live `curl`, JavaScript, and Python snippets pre-filled from `localStorage`, plus [openapi.json](openapi.json).

## Local Preview
```bash
python -m http.server 8000
```
Open `http://localhost:8000`. All asset paths are relative, so GitHub Pages project URLs (`/<repo-name>/`) work out of the box.

## Deploy Static Hub (GitHub Pages)
Push to `main`. The workflow at `.github/workflows/deploy.yml` configures, uploads, and deploys automatically using `actions/configure-pages@v5`, `actions/upload-pages-artifact@v4`, and `actions/deploy-pages@v4`.

Before publishing, replace `https://example.com` in `index.html`, `robots.txt`, and `sitemap.xml` with your live URL.

## Deploy Edge API (Cloudflare Workers)
```bash
cd worker
wrangler secret put API_KEYS
wrangler deploy
```
Update `ALLOWED_ORIGINS` in `worker/wrangler.toml` with your GitHub Pages origin (avoid `*` in production). Never commit paid API keys to static frontend code.
