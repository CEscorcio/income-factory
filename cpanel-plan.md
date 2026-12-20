# Plan: move Income Factory to cPanel with a database

Status: **planned, not started** (agreed 2026-12-20). Nothing here is implemented yet.

## Why

GitHub Pages only serves static files, and the repository is public, so it cannot hold a database or personal data. Size is not the reason: the data file is ~420 KB and the portfolio is stable or shrinking. The reasons are:

- **Sync** between phone and computer without exporting/importing the JSON.
- **Scheduled updates**: prices nightly and fundamentals weekly, with history.
- **More price sources**: a server can call providers that block browser requests (CORS), such as Yahoo or EODHD.
- **Hidden keys**: API keys live on the server, not in the browser or the exported file.

## Architecture

- App (same React build) and a small PHP API on the same subdomain of the user's site, e.g. `if.<site>` (same origin: no CORS, simpler login).
- Database: SQLite file **outside `public_html`** (MySQL as fallback if `pdo_sqlite` is missing).
- Code stays in this public GitHub repo. Secrets (password hash, API keys) go in a `config.php` on the server only, never committed.
- Deploy: GitHub Actions builds and uploads by SSH (rsync) or FTP, with credentials in GitHub secrets.

## Phases (one PR each; the GitHub Pages app keeps working until phase 5)

1. **API and database.** Single-user login (password hash, session cookie `HttpOnly; Secure; SameSite=Strict`, login rate limit). A `sections` table stores each data file section (portfolio, quality, config, wealth, theses, analysis, history) as JSON with a version number for conflict detection. One-off import of the existing `income-factory.json`. Daily cron backup of the database; the "Exportar" button stays.
2. **App uses the API.** Login screen; a storage layer that saves to the server and keeps a local copy so the app opens offline. On a version conflict (edits on two devices) the app warns and reloads instead of overwriting. The service worker does not cache `/api`.
3. **Prices on the server.** Daily cron fills `prices` (ticker, date, price, currency, source) and `fx` (ECB rates); full price history. The review step in `PricePanel` stays: the server only fetches quotes, the user confirms before positions are updated (unless the user later decides to auto-apply).
4. **Fundamentals on the server.** Weekly cron fills `fundamentals` (ticker, date, yield, payout, EPS, FCF, debt…) with history. Source to decide: Finnhub free (US only), Alpha Vantage free (25 requests/day, enough for ~25 tickers weekly), or a paid plan (FMP/EODHD) for European shares. The quality score reads from the database; manual values stay editable.
5. **Switch over.** GitHub Pages redirects to the new site or is turned off. Update `CLAUDE.md`, `README.md`, `app-guide.md` and `data-schema.md` (the CORS rule and the secrets rules change).

## Risks

- Financial data on a public host, protected only by the login: HTTPS mandatory, database outside `public_html`.
- Shared hosting may limit cron frequency and script run time; ~25 tickers fits.
- The JSON export remains the backup and the way back to GitHub Pages.

## Needed from the user before phase 1

1. PHP version (8.1+ ideal) and whether `pdo_sqlite` is available, or only MySQL.
2. Whether cron jobs can be created.
3. SSH access or FTP only.
4. Subdomain or folder for the app.
5. Whether to keep a copy on GitHub Pages during the transition.
