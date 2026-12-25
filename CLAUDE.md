# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this is

Income Factory: a personal dividend-portfolio PWA, built by the `Deploy` GitHub Actions workflow on every push to `master` and published by GitHub Pages at https://cescorcio.github.io/income-factory/. See `README.md` for the feature list, `app-guide.md` for how every number is calculated, `data-schema.md` for the data file format, and `design-rules.md` for colours, cards and type.

## Architecture

- **Stack.** Vite + React 18 + TypeScript (strict). `npm run dev` serves it, `npm run build` type-checks (`tsc --noEmit`) and builds into `dist/` (not committed), `npm run preview` serves the build at `http://localhost:4173/income-factory/`. No `@ts-nocheck`/`any` except where untrusted JSON is read (validators, file readers).
- **Layout.**
  - `index.html`: page shell; `src/main.tsx` mounts `App` and registers the service worker in production.
  - `src/App.tsx`: state, storage, import/export, tabs.
  - `src/types.ts`: shared data types (`Position`, `QualityItem`, `Config`, `Wealth`, `Theses`, `AnalysisMap`, `AppData` for page props).
  - `src/lib/`: logic without UI (FIFO, tax, prices, data file, validation…).
  - `src/components/`: shared UI; `src/pages/`: one file per tab.
  - `public/`: copied as-is (`sw.js`, `manifest.webmanifest`, `icons/`).
  - `src/release.ts`: `APP_RELEASE`.
- **State and storage.** `App()` owns the state (`pos`, `sold`, `qual`, `cfg`, `wealth`, `teses`, `analysis`) and autosaves each to localStorage under `if_fp`, `if_fs`, `if_fq`, `if_fc`, `if_fw`, `if_ft`, `if_fa`; valuation history is `if_vh`; the Finnhub earnings-dates cache is `if_fh`; Alpha Vantage requests made today are counted in `if_avday`. API keys are `if_pricekey_<provider>`. Fundamentals fetched from Finnhub live in `cfg.fetchedFundamentals` (file: `cache`), under the thesis numbers (`effectiveThesis`); the handle of the file linked with "Gravar sempre no ficheiro" is in IndexedDB (`income-factory`/`handles`, `src/lib/fileSync.ts`).
- **Pages** (top tabs, rendered in `App`): `Dash`, `Port` (Holdings), `DividendosPage`, `AnalyticsPage`, `TesesPage`, `AnalysisPage` (Calculadoras), `PatrimonioPage`, `TaxCalcPage`, `Conf` (Config). `TransactionsPage` is the Operações sub-tab of Holdings. Clicking any ticker (`TickerLink`) opens that stock's own page, `StockPage`, at the hash route `#acao/<ticker>` (browser back returns to the list).
- **Find code by name** (grep `src/`). Key places:
  - defaults: `DCFG`; scoring: `calcScore`, `cleanQuality`; FIFO: `fifoEngine`
  - validation: `validateImported*`, `validateTransactionHistory`
  - data file: `buildDataFile`, `readDataFile`, `readDataFileV2`, `DATA_SCHEMA_VERSION`, `DATA_MIGRATIONS`, `combineDataFiles`, `compactPosition`/`expandPosition`, `CACHE_KEYS`, `formatJson`; app handlers `importData`, `exportData`
  - thesis numbers: `normalizeThesis`, `dividendRows` (yield/payout live only in `fundamentals.history`)
  - prices: `PRICE_EXCHANGES`, `PRICE_PROVIDERS`, `fetchQuote`, `fetchEcbRates`, `convertPrice`, `PricePanel`, `priceFreshness`, `StaleDot`
- **Service worker** `public/sw.js`: network-first for the page, cache-first for the other same-origin files (the build's hashed JS/CSS, icons). Cross-origin requests (price APIs) are not touched.

## Rules

- **Release on every user-visible change.** Bump `APP_RELEASE` in `src/release.ts` and `CACHE` in `public/sw.js` to the same value (`AAAA-MM-DD`, or `AAAA-MM-DD.N` for more than one release that day). Use `/release`.
- **One place for each value.** The data file stores only what the app cannot compute (see "One place for each value" in `data-schema.md`). Don't add a field that repeats or can be derived from another; compute it.
- **Data format changes.** Adding an optional section is fine. Changing the shape of an existing one: bump `DATA_SCHEMA_VERSION`, add a step to `DATA_MIGRATIONS` that converts the previous version, update `data-schema.md`. Old files must keep importing (`readDataFile` also reads the pre-2026 single-section files and the old full backup).
- **Never commit personal data or keys.** No `income-factory*.json`, old `portfolio/metrics/config/wealth/teses.json`, or API keys in code, commits or test fixtures. The repository is public. Use made-up data in tests.
- **Price providers must allow browser requests (CORS).** The app has no server. Before adding a provider, check from a page on another origin that `fetch` succeeds. EODHD was rejected for this reason. Yahoo Finance has no CORS either and was dropped (it would need a proxy). Twelve Data's free plan is US-only; Alpha Vantage's free plan is 25 requests/day.
- **Interface text is European Portuguese** in the spelling the app already uses (`actual`, `acções`, `transacções`, `cotações`). Code comments and docs are English.
- **Design rules** are in `design-rules.md`: one green (`--green` = `--accent`) and one red, both only for gain/loss and pass/fail; colours only from the `:root` variables in `src/styles.css`; every KPI card is a `.kpi` with the same 2px top line, sections are `.card` + `Shdr` with no line, no side lines anywhere; card title 13px, KPI label 12px, 11px minimum; Portuguese labels, money with `fn`, percentages with a decimal comma. Read it before adding a card, colour or label.
- **Money logic needs care.** Prices are per share in the position's currency (`cat`: `USD` → USD, `EUR`/`ETF` → EUR). London quotes come in pence (`GBp`/`GBX`); `convertPrice` divides by 100. Never apply a price without the review step in `PricePanel`.
- **Commit messages** are in Portuguese, short imperative subject, body listing what changed.
- **Merging into `master`**: always a merge commit with a written message: a Portuguese title summarising the PR, and a body grouping the changes by area (e.g. Dividends, Config, Dados) and ending with the release number.

## Testing

No test suite. `npm run build` must pass (it runs the type check). Then verify in Chromium with Playwright (pre-installed: `require('playwright')`):

1. `npm run preview` and open `http://localhost:4173/income-factory/`, clear localStorage, reload.
2. Import a made-up `income-factory.json` through the "Importar dados" button (`page.waitForEvent('filechooser')`).
3. Click through every tab and collect `pageerror` events; there must be none.
4. Export, clear, re-import: the stored data must be identical.
5. Mock price and FX APIs with `context.route(...)` instead of calling them.

## Planned work

- `cpanel-plan.md`: agreed plan (not started) to move the app to the user's cPanel with a PHP API and a SQLite database. Read it before starting any server, database or sync work.
- `sharpyield-plan.md`: agreed list (not started) of features inspired by Sharpyield, one PR per item, started with `/replica-sharp`. The user's Sharpyield account is reachable through its MCP connector; never copy its figures into the repository.

## Agents and commands

- `.claude/agents/portfolio-manager.md`: refreshes prices and maintains positions in an `income-factory.json` the user provides.
- `.claude/agents/thesis-writer.md`: writes or updates an investment thesis in the `theses` section, following the template.
- `.claude/commands/release.md`: `/release` bumps the release in `src/release.ts` and `public/sw.js`.
- `.claude/commands/replica-sharp.md`: `/replica-sharp` builds the next item of `sharpyield-plan.md`.
