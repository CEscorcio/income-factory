# Income Factory — Data Schema

All app data lives in **one file, `income-factory.json`** (Config → Importar / Exportar). Dates are `YYYY-MM-DD`. Percentages and rates are **decimals** (0.05 = 5%) unless stated. `null` means "no data" where allowed.

```jsonc
{
  "app": "income-factory",           // required, identifies the file
  "schemaVersion": 4,                // required, see "Versions" below
  "exportedAt": "2026-11-25T12:00:00.000Z",
  "portfolio": { "positions": [ Position, ... ] },   // active and closed positions
  "quality":   [ QualityItem, ... ],                 // fundamentals for the Quality Score
  "config":    { ... },                              // thresholds and preferences
  "wealth":    { ... } | null,                       // PPR, Certificados de Aforro, deposits, interest
  "theses":    { "<TICKER>": Thesis, ... } | null,   // one written thesis per ticker
  "analysis":  { "<TICKER>": Analysis, ... } | null, // saved forecast per ticker (Análise page), optional
  "history":   { "valuations": [ Valuation, ... ] }, // daily portfolio value snapshots
  "cache":     { ... },                              // data fetched from price/FX APIs (section 3b), optional
  "secrets":   { "priceKeys": { "twelvedata": "…", "alphavantage": "…" } }  // optional
}
```

Importing this file **replaces all data** in the app. Any section left out is imported empty (or with defaults, for `config`).

**One place for each value.** The file holds only what the app cannot work out. Values it can compute are left out on export and filled in on import, but only when they match what is stored, so nothing is lost:

| Left out | Computed from |
|---|---|
| `n` of a position | its `transactions` (bought − sold; for a closed position, total bought) |
| `div` | the sum of `divByYear` |
| `sv`, `entry`, `exit` of a closed position | its last sell (price, date) and first buy (date) |
| `config.posCountry[t]` | the position's own `country` |

A file that still has these values (older files, or written by hand) imports the same. The app writes the file with short objects on one line (one transaction, one year of history per line).

## Versions

`schemaVersion` is the version of this layout. When a future release changes the shape of a section, the version goes up and the app converts older files on import, step by step (`DATA_MIGRATIONS` in `src/lib/dataFile.ts`). A file with a version newer than the app is refused with a message asking to update the app.

- **3** (December 2026): a bond's interest moves from `divByYear`/`div` to `interestByYear`, so it no longer counts as dividends. Version 2 files are converted on import.
- **4** (December 2026): data fetched from APIs moves from `config` to `cache`; computed values are left out (table above); the yearly dividend yield and payout belong in `theses.<t>.fundamentals.history` (`dividendYield`, `payout`). On import, a full year's `yield`/`payout` on a `dividends.history` row moves there when that metric already exists and the year is not after its latest year (so the Quality Score does not change); on a year present in both, `fundamentals.history` wins. Other values stay on their row and the dividend table still shows them.

## Old files

The importer still reads every format the app used before, so nothing needs to be converted by hand:

| Old file | Becomes |
|---|---|
| `portfolio.json` (`positions`, `sold`) | `portfolio.positions` |
| `metrics.json` (`quality`, legacy `income`) | `quality`; `income` is merged into each position's `divByYear` |
| `config.json` | `config` |
| `wealth.json` | `wealth` |
| `teses.json` | `theses` |
| `income-factory-backup_*.json` (old "Backup completo") | the whole file |

Several old files can be selected at once; each replaces only its own section. Then press **Exportar** to get a single `income-factory.json`.

---

## 1. `portfolio.positions`

One list with every position. Closed positions carry `"status": "sold"`; anything else is active.

### Position (active)
| Field | Type | Req. | Notes |
|---|---|---|---|
| `t` | string | yes | Ticker, exactly as in `quality` (e.g. `KO`, `NN.AS`, `VWCE.DE`). Non-empty. |
| `cat` | `"USD"` \| `"EUR"` \| `"ETF"` | yes | `USD` = priced in USD (converted with `fxEurUsd`). `EUR` = euro stock. `ETF` = ETF (shown in the ETF table). |
| `kind` | `"bond"` | no | Marks a bond or T-bill. `cat` is then its currency (`USD` or `EUR`, never `ETF`). Quantity is in lots of 100 face value and prices are in % of face, so `n × price` is the cost. Bonds are priced by hand and left out of the price APIs, dividends, quality and calculators. |
| `maturity` | `"YYYY-MM-DD"` | no | Bonds: maturity date. |
| `ytm` | number | no | Bonds: yield to maturity at purchase, as a decimal (`0.0451` = 4.51%). |
| `coupon` | number | no | Bonds: annual coupon rate, decimal (`0.034` = 3.4%). Missing or 0 = zero-coupon (T-bill): the interest is the discount, face − cost, received at maturity. |
| `couponFreq` | `1` \| `2` \| `4` \| `12` | no | Bonds: coupon payments per year (default 1). |
| `couponDate` | `"MM-DD"` | no | Bonds: one coupon date; the others follow every 12 ÷ `couponFreq` months. Default: the maturity's day and month. |
| `interestByYear` | `{ "YYYY": number }` | no | Bonds: interest (coupons) received per year, in the position's currency. Kept apart from `divByYear`. |
| `cv` | number ≥ 0 | yes | Current price per share, in the position's own currency. |
| `n` | number ≥ 0 | – | Shares. **Computed from `transactions`** when they exist (left out of the file then). |
| `transactions` | Transaction[] | yes in practice | Source of truth for shares and average cost. |
| `country` | string (flag emoji) | – | e.g. `🇺🇸`, `🇬🇧`, `🇵🇹`. Drives withholding tax and the country pie. Must match a key in `cfg.whtByCountry`. |
| `divByYear` | `{ "YYYY": number }` | – | Dividends actually received per year, in the position's currency. |
| `div` | number ≥ 0 | – | Total dividends received: the sum of `divByYear` (left out of the file when it is). |
| `divMonths` | integer[] (1–12) | – | Payment months, used by the dividend calendar. |
| `av` | number ≥ 0 | – | Legacy average cost. Ignored when transactions exist. |
| `cvAsOf` | date | – | Date of the price in `cv`. |
| `cvSource` | string | – | Where `cv` came from: a provider name (`Twelve Data`, `Alpha Vantage`, …), `csv` (broker CSV, older files only) or `manual` (typed in the app). A price is shown as **live** only when it came from a provider and `cvAsOf` is at most 4 days old; otherwise the app marks it with an amber ●. |

### Transaction
| Field | Type | Req. | Notes |
|---|---|---|---|
| `date` | string `YYYY-MM-DD` | yes | Must be a real date. |
| `type` | `"buy"` \| `"sell"` | yes | |
| `n` | number > 0 | yes | Shares (fractions allowed). |
| `price` | number ≥ 0 | yes | Price per share in the position's currency. |
| `fee` | number ≥ 0 | – | Commission. Added to buy cost, deducted from sell proceeds. |
| `broker` | string | – | Free text. Defaults offered by the app: `Trade Republic`, `XTB`, `Interactive Brokers`, `DEGIRO`, `Trading 212`, `Amundi`. |
| `note` | string | – | Free text. |

Import checks: transactions are validated in date order. A sell may not exceed the shares held on that date, and `type`, `date`, `n`, `price`, `fee` must be valid, otherwise the file is rejected with a message naming the ticker.

### Closed position
A position with `"status": "sold"`. Same fields as an active position (`t`, `cat`, `country`, `transactions`, `divByYear`, `div`), plus:
| Field | Type | Notes |
|---|---|---|
| `name` | string | Display name. |
| `sec` | string | Sector (same values as in section 2). |
| `n` | number | Shares sold in total (computed from `transactions`; only needed without them). |
| `sv` | number | Sale price per share (the last sell's price; only needed without transactions). |
| `entry`, `exit` | date | First buy and final sell dates (computed from `transactions`; only needed without them). |
| `note` | string | Free text. |
| `f` | string | Optional emoji marker for the UI. |
| `cv` | number | Optional last price. |

---

## 2. `quality`

A list of `QualityItem`.

### QualityItem
| Field | Type | Meaning | Used in score |
|---|---|---|---|
| `t` | string | Ticker. Matching ignores exchange suffixes when unambiguous (`NN` finds `NN.AS`). | – |
| `sec` | string | Sector. Values in use: `Consumer Staples`, `Energy`, `Financials`, `Healthcare`, `Industrials`, `Materials`, `Real Estate`, `Utilities`, `ETF - Equity`, `ETF - Bonds`. | no (sector pie) |
| `dy` | number | Dividend yield | yes (Shareholder Yield, Chowder) |
| `buyback` | number | Net buyback yield (negative = dilution) | yes (Shareholder Yield) |
| `g1` | number | Dividend growth 1Y | no (Sinais, colours) |
| `g3` | number | Dividend growth 3Y | yes |
| `g5` | number | Dividend growth 5Y | yes (also Chowder) |
| `g10` | number \| null | Dividend growth 10Y | yes |
| `py` | number | Payout ratio | yes |
| `str` | number \| null | Consecutive years of dividend increases | no (Factores tile) |
| `eps` | number | EPS growth | yes |
| `debt` | number | Net debt / EBITDA, **in multiples** (2.8 = 2.8x). Negative means net cash. | yes |
| `roic` | number | Return on invested capital | yes |
| `fcf` | number | Free-cash-flow ratio, higher scores better | yes |
| `revgr` | number | Revenue growth | yes |
| `opmar` | number | Operating margin | yes |

Rules:
- Every metric may be `null` or omitted. A missing value scores 0 points.
- If provided, each metric must be a finite number, otherwise the import fails.
- `sc` (score) and `yoc` are **computed by the app**; do not include them.
- ETFs usually only carry `dy`, `g1`–`g10`, `str` and `sec`; the rest is `null`.
- Scoring bands: see Config → Quality Score in the app.

---

## 3. `config`

The scoring thresholds and preferences edited in Config (e.g. `fxEurUsd`, `whtByCountry`, `posCountry`, `etfTer`). Missing keys take the app defaults, so a partial object is fine. Each key must have the same type as its default.

Keys written by the price and exchange-rate updates:

| Key | Notes |
|---|---|
| `portfolioOwner` | Optional. Owner the stock portfolio belongs to in Net Worth, usually a name from `wealth.owners` (e.g. "Ana"): the portfolio is then added to that owner. Empty or absent → shown as "Carteira Principal". Only set in the file. |
| `fxEurUsd`, `fxEurUsdAsOf` | EUR/USD rate and its date. The **BCE** button fills them with the European Central Bank reference rate and also adds that day to `fxHistory.rates`. |
| `snowGoal`, `snowMonthly` | Optional. Saved defaults of Analytics → Dividend Snowball Projection: annual income goal (gross €) and monthly contribution (€). |
| `priceProvider` | Last provider used in "Cotações online": `twelvedata`, `alphavantage` or `finnhub`. |
| `priceFallback` | Provider tried for the tickers the main one can't price (same values, or `""` for none). Default `alphavantage`. |
| `priceFallback2` | Provider tried last, for the tickers still without a price (same values, or `""` for none). Default `finnhub`. |
| `priceSymbols` | `{ "<ticker>": "<symbol>" }` overrides for tickers the provider knows by another symbol, e.g. `{ "LGEN": "LGEN.L" }`. Format `TICKER` (US) or `TICKER.EXCHANGE` with `L`, `AS`, `LS`, `MI`, `DE`, `F`, `BE`, `PA`, `MC`, `CO`. |
| `quotesImportedAt`, `quotesSource` | When prices were last updated, and from where. *(In the `cache` section of the file, see 3b.)* |
| `refPrices` | `{ "<ticker>": { "cv": number, "asOf": date, "source": string } }`: prices for tickers held outside the portfolio (e.g. an ETF in a `wealth.<owner>Investimentos` section), in EUR. Used when no active position has that ticker; updated by Cotações online. |
| `fxHistory` | `{ unit, source, asOf, rates: { "YYYY-MM-DD": USD per 1 EUR } }`. Filled by the **BCE** button with ECB reference rates from the first transaction to today. The Tax page converts each sale at its date and each lot's cost at its purchase date; dividends at the year's average rate. |
| `benchmarkCache` | `{ sp500:{byYear,source}, msciWorld:{byYear,source}, asOf }`. Yearly total returns (`"2026 YTD"` for the current year). **Actualizar (SPY, URTH)** computes them from Alpha Vantage monthly adjusted closes. |
| `benchmarkCheckedAt` | Date (`YYYY-MM-DD`) of the last automatic benchmark refresh attempt. The app refreshes `benchmarkCache` by itself when its data no longer reaches the current month, at most once a day and only with an Alpha Vantage key. |
| `fetchedFundamentals` | `{ "<ticker>": { fundamentals?, safety?, checked:{ metric?, reported?, earnings? } } }`: fundamentals fetched from Finnhub (free plan, US listings), in the same shapes as `theses.<t>.fundamentals` and `.safety` (amounts in USD), with the day each endpoint was last read. Kept apart from the thesis: the app reads the thesis laid over these numbers, so a value in the thesis always wins (field by field, year by year). Refreshed by the app (see `app-guide.md`, Fundamentais); a malformed entry is dropped on import. *(In the `cache` section of the file.)* |
| `dividendEvents` | `{ "<ticker>": { fetchedAt, events:[ { ex, pay, amount } ] } }`: real dividend dates and amount per share (US listings, Alpha Vantage). Used by the dividend calendar; refreshed with **Actualizar datas** in the Calendário de Dividendos card (Dividends page). |

API keys are **not** part of `config`. They live in the browser and go into the file only in the optional `secrets` section below.

---

## 3b. `cache` (optional)

Data the app fetched from price and FX APIs, kept so it does not have to fetch it again: `fxHistory`, `dividendEvents`, `benchmarkCache`, `benchmarkCheckedAt`, `fetchedFundamentals`, `refPrices`, `quotesImportedAt`, `quotesSource` (same shapes as described in section 3). The app holds them with the config; the file keeps them apart. A version 3 file with them inside `config` still imports.

## 4. `wealth`

An object, or `null`. When present, at least one of the five sections must exist. `ppr`, `aforro`, `depositos`, `juros` must be arrays.

### `ppr[]`
| Field | Type | Notes |
|---|---|---|
| `produto` | string | Product name. |
| `valorInvestido` | number | € invested. |
| `ganhosBrutos` | number | Gross gains, €. |
| `owner` | string | Key of `owners`. |

### `aforro[]` (Certificados de Aforro)
| Field | Type | Notes |
|---|---|---|
| `investimento` | number | € invested. |
| `serie` | `"E"` \| `"F"` \| `"CTPV"` \| `"B"` | Series. |
| `juros` | number | Interest accrued, €. |
| `owner` | string | Key of `owners`. |
| `dataConstituicao` | date \| null | Start date. |
| `endDate` | date | Optional. Overrides the computed end date. |

End date, when `endDate` is absent: `dataConstituicao` + **E 10 years · F 15 years · CTPV 7 years**. Series `B` has no automatic term; give `endDate` manually. No start date and no `endDate` means no end date is shown.

### `depositos[]` (term deposits)
| Field | Type | Notes |
|---|---|---|
| `investidor` | string | Key of `owners`. |
| `valor` | number | Principal, €. |
| `rate` | number | Annual rate (0.03 = 3%). |
| `plataforma` | string | Bank/platform. |
| `dataInicio`, `endDate` | date | `endDate` may be `null`. |
| `status` | string | `"A decorrer"` is shown green; any other value uses the default (amber) style. |
| `netProfit` | number \| null | Net profit, if known. |

### `juros[]` (interest on cash accounts)
`plataforma`, `country` (flag or name; drives the withholding rate via `config.whtByCountry`), `valor` (balance), `rate`, `investidor`, plus yearly amounts as keys `"2023"`, `"2024"`, … (`null` when unknown).

### `<owner>Investimentos`
Any key ending in `Investimentos` (e.g. `anaInvestimentos`) holds lots one owner bought outside the main portfolio:
`{ "owner"?, "label"?, "investimentos": [ { "ticker", "valorInvestido", "precoCompra", "dataCompra", "broker"? } ] }`.
The owner defaults to the capitalised prefix (`anaInvestimentos` → `Ana`) and the card label to "Investimentos <owner>". Each section is its own card on Net Worth and is included in the net-worth totals, the Dashboard and the CSV export. Units = `valorInvestido / precoCompra`; the current price comes from an active position with the same ticker or from `config.refPrices`.

### Display tables
- `owners`: `{ "<name>": { "color": "#hex", "bg": "#hex" } }`
- `statusColors`: `{ "A decorrer": {bg,color}, "default": {bg,color} }`
- `netWorthColors`: colours for the net-worth chart (CSS variables or hex).
- `pprValoresAtuais`: `{ "<product>": current value € }`.

---

## 5. `theses`

An object keyed by ticker, or `null` (`KO`, `NN.AS`, `IBE.MC` …). The only enforced rule is that each thesis is an object, so a missing section simply doesn't render. Use the template below to keep every thesis consistent.

**Only the fields in the template below are used.** The app ignores anything else, so don't add extra sections (e.g. valuation models, charts): they make the file bigger without showing anywhere.

### Template (based on KO)
```jsonc
"KO": {
  "name": "The Coca-Cola Company",
  "meta": {
    "date": "28 setembro 2026",        // text shown as the thesis date
    "price": 87.0,                       // price when written
    "yield": 0.0241,                     // decimal
    "annualDividend": 2.12,
    "score": 84,                         // 0-100, shown as the badge at the top right of the thesis card
    "currency": "£"                      // optional: overrides the symbol, otherwise taken from the position (USD → $, else €)
  },
  "thesis": "text; paragraphs separated by \n\n",
  "moat": { "rating": 5, "points": ["…", "…"] },       // rating 1-5
  "financialsYears": ["2023", "2024", "2025"],
  "financials": [ { "metric": "Revenue", "values": ["$45,75B", "$46,50B", "$47,20B"] } ],   // one value per year
  "bullCase": ["…"],
  "bearCase": ["…"],
  "scorecardTotal": "84 / 100",
  "scorecard": [ { "metric": "Payout Ratio", "score": "10 / 12" } ],     // 12 metrics; the maxima add up to 100
  "swot": {                            // 4 items per quadrant, shown as a 2×2 SWOT matrix
    "strengths":     [ { "title": "Marca icónica", "note": "A marca de bebidas mais valiosa do mundo." } ],
    "weaknesses":    [ { "title": "…", "note": "…" } ],
    "opportunities": [ { "title": "…", "note": "…" } ],
    "threats":       [ { "title": "…", "note": "…" } ]
  },

  // optional — dividend history chart + table
  "dividends": {
    "currency": "USD",                  // or "GBp" for pence (LGEN)
    "source": "TradingView",             // short source note
    "periodLabel": "Ano",                // optional column label
    "basis": "fiscal",                   // optional: "fiscal" (year the dividend belongs to) or "payment" (year paid)
    "history": [ { "year": 2013, "dps": 1.52 }, { "year": 2026, "dps": 0.5, "partial": true } ]   // DPS per year; yield/payout per year go in fundamentals.history
  },

  // optional — numbers for the "Verificações antes de comprar" card on the stock page (all fields optional)
  "safety": {
    "asOf": "2026-12-05", "source": "EODHD",
    "currency": "USD",                   // currency of every amount below; must match the position's for P/E
    "dps": 2.04, "eps": 2.95,            // annual dividend and trailing-12-month EPS, per share
    "fcf": 9750000000, "fcfYear": 2025,  // free cash flow of the last full year
    "dividendsPaid": 8800000000,         // dividends paid in that year
    "longTermDebt": 42000000000, "equity": 26000000000,
    "marketCap": 300000000000,
    "fcfHistory": { "2020": 8670000000, "2025": 9750000000 },   // year → value, at least 5 years apart
    "epsHistory": { "2020": 1.79, "2025": 2.95 }
  },

  // optional — numbers for the "Fundamentais" cards on the stock page (all fields optional;
  // amounts in full, ratios and percentages as decimals; currency defaults to safety.currency)
  "fundamentals": {
    "asOf": "2026-12-05", "source": "…", "currency": "USD",
    "revenue": 46000000000, "netIncome": 10500000000,          // last twelve months
    "revenueHistory": { "2015": 44000000000, "2025": 46000000000 },   // year → value, 10+ years for growth and charts
    "netIncomeHistory": { "2015": 7300000000, "2025": 10500000000 },
    "grossMargin": 0.60, "operatingMargin": 0.29,
    "roe": 0.39, "roa": 0.12, "roce": 0.17, "roic": 0.21,
    "ebitda": 15000000000, "totalDebt": 42000000000, "cash": 12000000000,
    "interestCoverage": 9.5, "equityRatio": 0.33, "currentRatio": 1.1, "quickRatio": 0.9,
    "ocf": 12000000000, "capex": 2000000000,                     // LTM; capex as a positive amount
    "ocfHistory": { "2025": 12000000000 }, "capexHistory": { "2025": 2000000000 },
    "epsSurprise": 0.031,                                         // last quarter vs estimate
    "sharesOutstanding": 4300000000, "sharesChange": -0.05,      // change over the history (negative = buybacks)
    "evEbitda": 22.5, "peg": 3.1,
    "history": {                                                  // optional: year → value per metric, for the card charts
      "payout": { "2024": 0.2078, "2025": 0.2029 },               // ratios as decimals; full years only (no LTM)
      "netDebtEbitda": { "2024": 3.71, "2025": 3.42 }             // multiples as plain numbers
    },
    "ltm": { "payout": 0.2029, "netDebtEbitda": 3.48 },          // optional: last-twelve-months value per metric (not scored)
    "fyEnd": 6                                                   // optional: month the fiscal year ends (1–12)
  },

  // optional — free-text notes (what to monitor, reminders), edited in the Notas card on the Teses page
  "notes": "Acompanhar: 1. …\n2. …"
}
```

**`fundamentals`** feeds the Fundamentais cards on the stock page (see `app-guide.md` 2.6a2b); they also read `safety` (`dps`, `eps`, `fcf`, `equity`, `marketCap`, `fcfHistory`, `epsHistory`) and `dividends.history`. Nothing is estimated: a missing number shows "—". `history` keys: `revenueGrowth`, `netIncomeGrowth`, `grossMargin`, `operatingMargin`, `netMargin`, `roe`, `roa`, `roce`, `roic`, `netDebtEbitda`, `debtEquity`, `interestCoverage`, `currentRatio`, `epsGrowth`, `buybackYield`, `dividendYield`, `payout`, `pe`, `evEbitda`, `fcfYield` (ratios as decimals, multiples as numbers). Unknown keys are ignored. `dividendYield` and `payout` are where the yearly yield and payout belong: the Teses dividend table, the safety checks and the Quality Score read them from here first. Older theses may still have `yield`/`payout` on `dividends.history` rows (see version 4 above); the dividend table and the safety payout check use those when this history has no value for the year. These histories also feed the Quality Score inputs (`app-guide.md` 2.5); mark a year still in progress in `dividends.history` with `"partial": true`, or the dividend growth will read it as a cut.

**`safety`** feeds the four safety checks and the price test on the stock page (see `app-guide.md` 2.6a2). Amounts are plain numbers (not strings). A missing field leaves that check "Sem dados"; the no-cut check also uses `dividends.history` and the payout check falls back to `quality.py`.

**ETF theses.** A distributing ETF (`cat: "ETF"`) appears on the Teses page only when it has a thesis, and its page shows just one card: the amount paid per year, the yield and the growth versus the previous year (plus the 3- and 5-year average growth). Only `name`, `meta.date` and `dividends` are used:

```jsonc
"XYZD.MI": {
  "name": "Example Global Dividend UCITS ETF",
  "meta": { "date": "1 dezembro 2026" },
  "dividends": { "currency": "EUR", "source": "justETF · …",
    "history": [ { "year": 2025, "dps": 1.72 }, { "year": 2026, "dps": 1.42, "partial": true } ] },
  "fundamentals": { "history": { "dividendYield": { "2025": 0.0428 } } }
}
```

`partial: true` marks an incomplete year (first year held, or the current year before its last payment); growth is not computed for or against it.

Section order on the Teses page: 1 Tese · 2 Moat · 3 Bull Case and 4 Bear Case (side by side; the bear case also lists what would break the thesis) · Notas (`notes`, editable in the app; also shown for ETFs). Older files may still carry `meta.rating`, `meta.fairValue`, `meta.conviction`, `finalDecision`, `keyPhrase` and `followUpQuestion`; they import but are no longer shown. `financials` (with `financialsYears`) is shown as a **Financial Quality** table under the Qualidade do Dividendo card. The `scorecard` (with `scorecardTotal`) is shown inside the **Fundamentais & Scorecard** card near the top, each score coloured by its share of the maximum (≥80% green, ≥60% blue, ≥40% yellow, ≥20% orange, below red). The Factores, Sinais, Qualidade do Dividendo and Fundamentais blocks above them come from `quality`, not from the thesis.

Conventions used so far:
- Text is in European Portuguese. Numbers in strings use a decimal comma (`$2,12`, `2,41%`). Numeric fields (`price`, `yield`, `history`) use JSON numbers with a decimal point.
- Currency symbols in the strings match the listing currency (USD `$`, EUR `€`, GBP `£`).
- `scorecard` scores are strings in the form `"x / max"`.

---

## 5b. `analysis` (optional)

Written by the **Calculadoras** page (button *Guardar previsão*). One entry per ticker; `forecast` is shown in the **Previsão** column of *Cotações da carteira* on the Dashboard. A file without this section imports fine. Money values are per share in the position's currency; rates are decimals.

```jsonc
"analysis": {
  "ABC": {
    "forecast": 52.4,                // required, > 0: central value (mean of the methods that are on)
    "low": 46.1, "high": 59.8,       // range: mean of the methods' low and high values
    "date": "2026-12-10",            // required: day of the analysis
    "currency": "USD",               // position currency (USD, or EUR for EUR/ETF positions)
    "priceAtAnalysis": 48.0,         // price per share when saved
    "type": "defensiva",             // defensiva | crescimento | banco | ciclica | rendimento
    "inputs": {
      "fcf": 2.5, "nd": 4.0, "g1": 0.05, "gt": 0.025, "r": 0.08,  // DCF: FCF and net debt per share, growth 1–5, perpetual growth, discount rate
      "d0": 1.9, "dg": 0.04, "rd": 0.08,                         // Gordon: annual dividend, dividend growth in the first years, required return
      "dn": 10, "dgt": 0.03,                                     // Gordon: years at dg, perpetual dividend growth after them
      "eps": 3.1, "peL": 15.3, "peM": 17, "peH": 18.7,           // forward P/E: forward EPS, low / usual / high P/E
      "epsT": 2.95, "bv": null                                   // Graham: trailing EPS, book value per share
    },
    "use":    { "dcf": true, "gordon": true, "pe": true, "graham": false },
    "values": { "dcf": { "lo": 41.0, "c": 45.2, "hi": 50.1 }, "gordon": { "lo": 44.0, "c": 49.4, "hi": 56.3 },
                "pe": { "lo": 47.4, "c": 52.7, "hi": 58.0 }, "graham": null },  // null = no reading
    "mos": 0.2                       // optional: margin of safety (0–0.5, steps of 0.05); buy price = forecast × (1 − mos)
  }
}
```

Only `forecast` and `date` are checked on import; the rest is kept as written. An entry without `type` is shown with the suggested inputs. Entries saved before release 2026-12-15 have no `dn` or `dgt`: they open with `dgt = dg` (the one-stage Gordon, same value). Entries saved with releases 2026-12-15 to 2026-12-15.2 may carry Margens inputs (`sb`, `sh`, `m0`, `mm`, `my`, `gs`, `tx`, `da`, `cx`, `wc`) and `margens` in `use` and `values`: they still import, and the page ignores them since that method was removed.

---

## 6. `history.valuations`

Written by the app once a day; there is no need to edit it.

| Field | Type | Notes |
|---|---|---|
| `date` | date | Snapshot day. |
| `totalValueEUR` | number | Portfolio value in €. |
| `fxEurUsd` | number > 0 | EUR/USD rate used. |

---

## 7. `secrets` (optional)

Written only when **Incluir as chaves no income-factory.json** is ticked in Config → Cotações online. On import the keys are saved in that browser. A file without `secrets` leaves the browser's keys as they are.

```json
{ "priceKeys": { "twelvedata": "…", "alphavantage": "…" } }
```

Valid providers: `twelvedata`, `alphavantage`, `finnhub`. Anyone with a file that has this section can use your keys: keep it private and never commit it to the repository (the site is public).

---

## 8. Common import errors

| Message (summary) | Cause |
|---|---|
| "… não tem ticker" | A position or quality item without `t`. |
| "… deve ser um número finito não negativo" | `n`, `cv`, `av`, `sv` or `div` is negative or not a number. |
| "A transacção N tem data ou valores inválidos" | Bad date, type, `n ≤ 0`, negative `price` or `fee`, or `broker` not a string. |
| "A venda de … excede as acções disponíveis" | A sell is larger than the shares held on that date, or the date order is wrong. |
| "quality[i].campo deve ser numérico" | A metric is a string (e.g. `"5%"`) instead of a number. |
| "Não foram encontrados dados de património" | `wealth` has none of its five sections. |
| "… foi criado por uma versão mais recente da app" | `schemaVersion` is newer than this app. Update the app (reload it online). |
| "Escolhe só um ficheiro income-factory.json de cada vez" | Two full data files were selected together. |

Tip: when a ticker in `quality` has no match in `portfolio.positions` (or the reverse), the quality columns stay empty for that position — check the spelling and the exchange suffix first.
