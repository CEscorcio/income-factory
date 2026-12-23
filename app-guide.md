# Income Factory — App Guide

React + TypeScript app (built with Vite, source in `src/`), installable as a PWA. Data lives in the browser's localStorage and is moved in and out with one file, `income-factory.json` (see `data-schema.md`). Interface text is in Portuguese; numbers use pt-PT formatting.

## 1. Pages (top tabs)

| Tab | What it does |
|---|---|
| **Dashboard** | Portfolio summary: value, P&L, income, XIRR/CAGR returns (1Y, 3Y, 5Y), goals and **Próximos eventos**. Shown first. |
| **Holdings** | Active positions grouped by Stocks / ETFs / Bonds (bonds: `kind: "bond"`, see data-schema.md). Includes the **Quality Score** table, the **Income** tab and editable holdings. |
| **Dividends** | Yield per ticker, **Dividendos por Posição**, income per position, closed-position dividends, dividend calendar, **DRIP**, **Chowder Rule** and **Desaceleração** (slowdown) tables. |
| **Transactions** | Full buy/sell log, with a Broker column and filters by type, year, status, broker and asset type (Acções / ETFs / Bonds). This is the source of truth for shares and average cost. **+ Nova posição** (Holdings — Transacções) adds a stock, ETF or bond with its first buy; for a bond, quantity is lots of 100 face and price is % of face. |
| **Analytics** | Allocation pies (asset, stock/ETF/bond, currency, country, sector, broker, all on one row of tabs), benchmarks, the **Dividend Snowball Projection** and **Imposto Pago por Ano** (moved from the Tax page). |
| **Teses** | The decision hub: written investment thesis per active position, plus Factores / Sinais / Qualidade do Dividendo / Fundamentais blocks. For stocks it also shows the same decision cards as the stock page: Verificações antes de comprar (2.6a2), the **Quality Score** criterion by criterion (value, points, Auto or Manual) and the Fundamentais cards (2.6a2b) with **Fundamentals from Finnhub**: for a US-listed stock with a Finnhub key, the app reads three free endpoints. `/stock/metric` gives TTM margins, ROE/ROA/ROIC, interest coverage, current and quick ratio, EV/EBITDA and PEG (Finnhub's percentages divided by 100), and up to 15 years of `fundamentals.history` for gross/operating/net margin, ROE, ROA, ROIC, current ratio, debt/equity, payout, P/E and EV/EBITDA. `/stock/financials-reported` (10-K only, up to 16 years) gives revenue, net income, operating cash flow and CAPEX per year (`revenueHistory`, `netIncomeHistory`, `ocfHistory`, `capexHistory`); from the latest year total debt (long-term, its current part and short-term borrowings), cash, EBITDA (operating income + depreciation), equity ratio, diluted shares and their change over the years; and in `safety` equity, long-term debt, dividends paid and the EPS history (skipped when the filing gives whole-dollar EPS). `/stock/earnings` gives last quarter's EPS surprise (this one also works for foreign ADRs). Foreign issuers filing 20-F (e.g. BTI) have no 10-K and get only the metrics and the surprise. Finnhub's free plan returns 403 for non-US listings.

- **Where they are kept**: in `cfg.fetchedFundamentals.<t>` (the data file's `cache` section), never in the thesis. Every card, the safety checks and the Quality Score read the thesis laid over the fetched numbers: a value typed or captured in the thesis always wins, field by field and year by year, and the source line reads "… + Finnhub". USD amounts are left out when the thesis keeps another currency. When Finnhub data arrive for a stock whose thesis source mentions Finnhub, numbers in the thesis identical to the fetched ones (copied there by older versions of the app) are removed from it, so they refresh from then on; anything that differs stays.
- **Automatic refresh**: only when a stock's own page (`#acao/<t>`) is opened, for that stock alone, and only when its data are due: never fetched, metrics older than 30 days, or the latest annual report still missing (a fiscal year's 10-K is expected from April of the next year) and last tried 7 or more days ago. Otherwise nothing is requested, so API calls are spent only on the stocks you look at. The three requests run one after the other; a rate-limit or key error stops it, a single failed request keeps that part's previous numbers. The Teses page never fetches by itself. Prices are never applied automatically (they keep the review step).
- **Actualizar (Finnhub)** (Fundamentais card): fetches now, whatever the dates. It shows only while some cards have no data, or, for a US stock, while there are under 11 years of revenue; otherwise it is hidden. Without a key, or for a stock not listed in the US, a red line says why. While it runs, a line shows the step (1/3 metrics, 2/3 annual reports, 3/3 quarterly results) with a spinner; at the end it says how many cards have data before → after, plus any request that failed. Under the card title, "Finnhub actualizado em <date>" shows the last read. Annual reports go back as far as Finnhub has 10-K filings (about 2010); younger companies have fewer years, so a 10-year growth may stay empty. Big amounts use B (10^9) and M (10^6). Without an LTM figure, Fluxo de caixa uses the latest year of `ocfHistory`/`capexHistory`.

**Simulação guardada** (Teses, after Notas): the forecast saved in Calculadoras for that stock, with the range, price when saved, current price, upside, margin of safety and each method's low/central/high (methods left out of the forecast in grey).

### 2.6a3 Bond interest
Bonds (`kind: "bond"`) pay interest, not dividends, and are kept out of every dividend total. Face value = quantity × 100.
- **Zero-coupon (T-bills)**: interest = face − cost (FIFO, fees included), on the maturity date.
- **Coupon bonds**: each coupon = face × `coupon` ÷ `couponFreq`, on the coupon dates up to maturity; at maturity face − cost is a capital gain or loss.
- **Próximos eventos** (Dashboard): coupons (*Cupão*) and maturities (*Vencimento*, with the redemption and the interest) inside the 45-day window, and a red *Venceu* line for an open bond past maturity. The *Juros* chip filters them.
- **Registar reembolso** (Transacções → Activas, open bond past maturity): adds a sell of the whole position at 100 on the maturity date (broker of the last transaction) and, for coupon bonds, the coupons paid since the first buy into `interestByYear` (years not recorded yet).
- **Juros de Obrigações** (Dividends page): only bonds still held. Received so far (`interestByYear`), next 12 months and to maturity, in € at today's rate, with a row per bond; closed bonds are in Vendidas. Shown after Dividendos por Posição. Bond interest never counts as dividends: it is left out of dividend totals and forecasts. It does enter the Dashboard PADI (interest due in the next 12 months) and the portfolio return, XIRR (received coupons, as cash received).
- Closed positions count interest with dividends in *Div./Juros*, the realized income and the total return (`getSoldIncomeTotal`), and in the Dashboard's performance cash flows.
- Not yet in the Tax page.

### 2.6b Annual dividend bars (Dividends page)
One chart per currency (USD; EUR + ETF), from 2023 to the current year, including closed positions.
- **Current year**: solid part = received so far; hatched part = rest of the year's estimate (`dy × shares × price` per position).
- **Rendimento por Posição table**: *Est. current year* = `dy × shares × price` per position; *Est. next year* = that × (1 + `cfg.divGrowth`); *Est. in two years* (e.g. 2028 in 2026) = next year × (1 + `cfg.divGrowth`) again, to prepare the following year. The totals match the bars.
- **Next year (prev.)**: hatched bar = current-year estimate × (1 + `cfg.divGrowth`), the same formula as "Est. next year" in the income table. The % above it is that growth rate.

### 2.6c Avg Yield card (Dividends page)
Positions with a `dy`, shares and price.
- **Avg Yield** = `Σ dy × price × shares ÷ Σ price × shares`; **Yield on Cost** = the same dividends ÷ `Σ average cost × shares`.

### 2.6d Próximos eventos (Dashboard)
- **Window**: the next 45 days. Amounts are per share × shares held, in the position's currency, before tax.
- **Dividends**, best source first: (1) dates already declared in `cfg.dividendEvents` (Alpha Vantage, Config → Dados → ↻ Dividendos), giving the ex-dividend and payment dates; (2) otherwise the next payment estimated as the last payment date plus the median gap between the last five payments, with the last amount, and its ex-dividend date as that payment minus the usual pay − ex gap; (3) otherwise the next month in `divMonths`, shown as month only, amount `dy × shares × price ÷ number of payment months`. Estimates are marked *estimado*. The **↻ Dividendos** button in Config → Dados (Alpha Vantage, US shares, up to 20 tickers per click) fills `cfg.dividendEvents`. **↻ Cotações** also fetches them: once the quotes are in, it asks for the dividend dates of the US positions whose dates are missing (first) or older than 30 days, using only the Alpha Vantage requests left that day, while the quotes are reviewed. The free plan's 25 requests a day are shared by European quotes, dividend dates and benchmarks; the app counts them per browser in localStorage (`if_avday`) and leaves the rest for the next update. Twelve Data and Finnhub only have dividend dates on paid plans, so European shares stay at the month from `divMonths`.
- **Earnings dates** (*Resultados*) come from Finnhub `calendar/earnings`, with quarter, time (before open / after close) and EPS estimate.
- Finnhub's free plan covers US listings only, so ETFs and European shares have no earnings dates. Requests run one at a time (Finnhub pace), only when the cache is older than 24 h or on **↻ Resultados** (Config → Dados). The cache is in localStorage (`if_fh`), not in the data file.

### 2.6e Dividendos por Posição (Dividends page)
One row per ticker: open positions that pay dividends, and tickers sold in full that paid some. Filters Todas / Abertas / Fechadas (opens on Abertas); rows carry no status badge, closed tickers are shown muted; search by ticker or name, a **Yield** interval slider (two thumbs, 0 to the highest yield in the table, steps of 0,5%; while it filters, rows without a yield are hidden and × clears it), every column sortable, a row opens the stock page; the row shows only the ticker and the Aberta/Fechada badge. "Net" means each dividend minus `max(WHT of the country, cfg.taxRate)`, as in the Avg Yield card.
- **Líquido**: all dividends received (`divByYear`), net, in €; USD converted at each year's average ECB rate (as on the Tax page).
- **Yield sobre o custo**: `dy × price ÷ average cost`. **Yield**: `dy`. Both gross.
- **Recup.**: net dividends received ÷ total spent on buys (all FIFO lots, fees included), in the position's currency.
- **DGR 5Y**: `g5` from the quality data.
- **Dividendo por acção**: the declared or last paid amount from `cfg.dividendEvents`; without dates, `dy × price ÷ payments per year` (marked ~). Payments per year come from `divMonths`, else from the dates of the last 12 months.
- **Proj.**: `dy × shares × price`, net, in € (current EUR/USD).
- **Próx. Pag.** and **Data Pag.**: next payment, net, in €, and its date with the ex-dividend date. A declared date is exact; otherwise the last payment plus the usual gap between payments (ex-date shifted by the usual pay − ex gap), or the next month in `divMonths` (month only). Estimates are marked ~.
- **TOTAL** sums Líquido and Proj. for the rows shown.

### 2.6f Calculadoras (Análise) and Previsão
Fair value of one stock with four methods. Money is per share in the position's currency. A margin model (Margens: sales and an operating margin moving to a mature level, releases 2026-12-15 to 2026-12-15.2) was removed: it suits growth companies whose margin is still rising, and the portfolio holds mature dividend payers, for which it repeated the DCF.
- **Layout**: tabs *Resumo* and one per method, grouped as *Fluxo de caixa* (DCF, Gordon) and *Lucro e balanço* (P/E previsto, Graham); each tab shows the method's central value. Resumo has the stock type, a card per method (description, value, upside, on/off), the ranges chart, warnings, save buttons and the types table. A method tab has the value, range and an on/off button, a chart, the year-by-year table with its totals, and the inputs.
- **Subavaliada / Sobreavaliada em X%** (header and method tabs): value ÷ price − 1 when the value is above the price, price ÷ value − 1 when it is below.
- **DCF**: FCF per share grows at `g1` in years 1–5 and `g1 ÷ 2` in years 6–10, plus the terminal value `FCF₁₀ × (1 + gt) ÷ (r − gt)`, all discounted at `r`, minus net debt per share. Range: `r ± 0.5 p.p.` The tab lists each year (growth, FCF, discount factor `1 ÷ (1 + r)^t`, present value), the terminal value before and after discounting, the net debt and the terminal value's weight.
- **Gordon (dividends in two stages)**: the dividend grows at `dg` for `dn` years (each discounted at `rd`), then at `dgt` for ever: perpetuity `D(dn+1) ÷ (rd − dgt)` discounted `dn` years. With `dgt = dg` it equals the one-stage `d0 × (1 + g) ÷ (rd − g)`. No reading unless `rd − dgt > 0.2 p.p.` Range: both growth rates ± 0.5 p.p.
- **P/E tab**: value at the low, usual and high P/E against today's price, the P/E at today's price and the earnings yield. **Graham tab**: the formula, P/E × price/book against Graham's 22.5.
- **P/E previsto**: forward EPS × usual P/E. Range: low to high P/E.
- **Graham**: `√(22.5 × trailing EPS × book value per share)`. Range: ± 10%. No reading when either is missing or negative.
- **Tipo de acção** turns on the methods that suit it (Defensiva: DCF, Gordon, P/E; Crescimento: DCF, P/E; Banco ou seguradora: Gordon, P/E, Graham; Cíclica: P/E, Graham, DCF; REIT ou utility: Gordon, DCF). At least two methods stay on; a warning appears when a method that does not suit the type is on.
- **Total**: the mean of the low, central and high values of the methods that are on and have a reading. The central value is the **Previsão**. The chart shows each range on one price scale with today's price as a line.
- **O preço pede**: the growth in years 1–5 that makes the DCF equal today's price (reverse DCF).
- **Warnings**: discount rate less than 3 p.p. above perpetual growth; terminal value above 75% of the DCF; Gordon return less than 2 p.p. above perpetual dividend growth; a method without a reading; fewer than two methods with a value; implied growth more than 2 p.p. above `g1`.
- **Sensitivity table** (DCF tab): DCF value for `r ± 1 p.p.` × `g1 ± 2 p.p.`
- **Suggested inputs** (*Repor sugeridos*):
  - type from the quality sector (Financials → banco; Real Estate, Utilities → REIT ou utility; Energy, Materials, Industrials → cíclica; yield under 1.5% → crescimento; else defensiva);
  - the thesis `financials` in the position's currency: EPS (adjusted first), shares = net income ÷ EPS, FCF per share = free cash flow ÷ shares (FFO/AFFO per share for REITs), net debt per share;
  - `g1 = g5` kept between 0% and 7% (4% for cyclicals), `gt` 2.5%, `r` 8%;
  - `d0 = dy × price`, `dg = g5` kept between 0% and 4%, `dn` 10 years, `dgt = dg`, `rd` 8%;
  - forward EPS = EPS × (1 + g1), else the bull scenario's EPS, else `d0 ÷ payout`; usual P/E = the bull scenario's multiple, else today's P/E (8–30); low and high = ± 10%;
  - Graham uses the thesis EPS and book value (or NAV) per share when there is one.
- **Inputs**: each has −/+ buttons (one slider step), a box, a slider and the suggested value (click to use it). Rates, P/E multiples and years have fixed slider ranges (`g1` −10% to 25%, `gt` and `dgt` 0–5%, `r` and `rd` 4–15%, `dg` 0–12%, `dn` 0–30, P/E 1–60); money inputs go from 0 to the larger of 2 × the suggested value, 25% of the price and the current value (net debt also goes as far below 0).
- **Pressupostos do valor** (DCF and Gordon tabs): the past values from the thesis as bars (DCF: FFO/AFFO per share, else free cash flow ÷ that year's shares = net income ÷ EPS; Gordon: the thesis dividend history when it is in the position's currency, partial years left out), today's value as the starting point, then the projected path with a bracket over each growth phase (DCF: years 1–5 and 6–10; Gordon: the explicit years and 5 years of the perpetual growth) and the end value with the method's value. Without a thesis history only the projection is drawn.
- **Margin of safety gauge** (header, and smaller in each method tab): a half circle from *Subavaliada* (price at half the value or less) to *Sobreavaliada* (price at 1.5 × the value or more), fair value at the top. It fills to price ÷ value and shows today's margin `1 − price ÷ value`: green when it reaches the margin asked for, amber when positive but short of it, red when negative. The white tick is the margin asked for, set with the *Margem pedida* slider under the gauge (0–50% in steps of 5%, 20% to start) and saved with the forecast (`mos`); the buy price, central value × (1 − margin), is shown below.
- **Guardar previsão** saves the result with today's date in the `analysis` section. **Dashboard → Cotações da carteira → Previsão** shows it, green above the current price and red below; the tooltip gives the date, the range and the upside.
- **Simulações guardadas** (card at the bottom of the page): every saved forecast, newest first, 8 per page: date, price when saved, forecast and range, current price, upside (forecast ÷ current price − 1) and the margin of safety. **Abrir** loads that stock in the calculators; a ticker no longer held shows "Fora da carteira". **Apagar** removes that saved forecast after an in-row "Apagar? Sim / Não" confirmation (it leaves the data file at the next export).
- These are calculations from the inputs given, not recommendations.

### 2.6g PADI projection (Dashboard)
Projected annual dividend income for Y+1, 3, 5, 10 and 15: `income(y+1) = income(y) × (1 + DGR) + 12 × monthly contribution × yield`, starting from today's PADI. Dividend growth, monthly contribution and target yield are `cfg.divGrowth`, `cfg.monthlyCapital` and `cfg.targetYield`, set in Config. **Bond interest** is added on top, since it is money coming in: today's PADI includes the interest due in the next 12 months (coupons, or a zero-coupon bond's discount at maturity, as in Juros de Obrigações), shown as "inclui €X de obrigações"; each projected year adds only the interest due in that year's 12 months, with no growth, because bonds mature. **Cash interest** (`wealth.juros`) is added too: balance × rate for each account with both set, held by `config.portfolioOwner` (all accounts if none is set), gross, the same every year; shown as "€X de juros de contas".

### 2.7 DRIP (Dividends page)
For each active position: `estimated annual dividend = dy × shares × price`; `DRIP units = dividend ÷ price`. The progress bar shows the fractional part (progress toward the next whole share).

### 2.8 Dividend Snowball (Analytics)
Three sliders: **monthly contribution**, **dividend growth**, **stock price growth**, plus inflation and an income goal. Horizon 30 years. The goal and the contribution start at the saved defaults `cfg.snowGoal` / `cfg.snowMonthly` (else 1200 and `cfg.monthlyCapital`); **Guardar como predefinição** appears when the sliders differ and saves them.

```
base      = dividends received last year (falls back to dy × value, then to the annual contribution)
nominal(y)= base·(1+dg)^y + C·yield·(1+dg)^y · Σ_{j=0}^{y-1} 1/(1+sg)^j
real(y)   = nominal(y) / (1+inflation)^y
```
`C` = 12 × monthly contribution, `yield` = `cfg.targetYield` on new capital, `dg` = dividend growth, `sg` = stock growth. It reports the year the nominal line crosses the goal, and the goal net of `cfg.taxRate`.

### 2.9 Headline numbers
Every page's top cards use one type scale (`.kpi-label`, `.kpi-val`, `.kpi-sub` in `styles.css`): label 12px uppercase, value 22px bold (19px on phones), note 12px. Amounts in two currencies ("$… · €…") wrap as two values. The stylesheet carries a pre-built Tailwind subset: a utility class that is not in it (e.g. `text-[22px]`) does nothing, so new sizes go in `styles.css`.

## 3. Practical notes
- **Quote refresh**: three ways to update prices (`cv`):
  - **Cotações online** (Config): Twelve Data for US listings, Alpha Vantage as fallback for London, Xetra, Frankfurt, Amsterdam and Lisbon only (never for US listings, to save its 25 requests/day), and Finnhub (US listings) as the last fallback for anything still missing. Prices are converted to the position currency with ECB rates and reviewed before applying. A request starts from the top bar's **↻ Cotações** button or from **↻ Cotações** in Config → Dados (card *Cotações, datas de dividendos e resultados*, in a row with ↻ Dividendos and ↻ Resultados); both open the same review in the price panel.
  - **Importing an older file never rolls prices back:** for each ticker, if the price already in the app has a newer date (`cvAsOf`) than the file's, the app keeps its own price, date and source (same for `config.refPrices` and the EUR/USD rate). The import message says how many prices were kept.
  - **By hand** in the Transactions page.
- **Investments outside the portfolio** (`<owner>Investimentos` sections): their current price comes from an active position with the same ticker, otherwise from `cfg.refPrices`. Cotações online also fetches these tickers (marked "(ref.)") and stores the price there.
- **Live vs not live**: a price is live when it came from an online provider and is at most 4 days old (`cvSource`, `cvAsOf`). Every other price shows an amber ● in Holdings and Transactions; hover it to see the source and date.
- **EUR/USD**: the **BCE** button fetches the European Central Bank reference rate (no key) and adds the day to `fxHistory`.
- **Brokers**: configured per transaction via the optional `broker` field; the Analytics "Corretora" pie shows shares per broker.
- **Currency**: position `cat` is `USD`, `EUR` or `ETF`. USD amounts are converted with `cfg.fxEurUsd`.
- **Teses currency**: the symbol follows the position currency unless `meta.currency` is set (e.g. `£`).
- **↻ Cotações** (top bar): opens Config and starts Cotações online; review the results and click Aplicar. An amber dot on the button means some active position has a price that isn't live (older than 4 days or not from an online provider).
- **Saving**: changes are saved automatically to localStorage (less than a second after each change). Export `income-factory.json` regularly as backup, keep it out of the repository, and tick "Incluir as chaves…" only if you want the API keys inside it.
- **Gravar sempre no ficheiro** (Config → Dados; Chrome and Edge on a computer, File System Access API): **Escolher ficheiro…** picks (or creates) a file, and from then on every change is written there about 1.5 s later, with the same content as Export (keys included only when "Incluir as chaves…" is ticked). The file handle is kept in IndexedDB (`income-factory` / `handles`), so the link survives a reload; if the browser asks again for permission the row shows **Retomar gravação** (one click). **Desligar** stops it. Other browsers and phones don't have this, so they keep Export.
- **Release**: the start screen shows "Última release: DD/MM/AAAA · #N" from `APP_RELEASE` (`src/release.ts`), so you can tell which version is installed.
