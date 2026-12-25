# Income Factory — App Guide

React + TypeScript app (built with Vite, source in `src/`), installable as a PWA. Data lives in the browser's localStorage and is moved in and out with one file, `income-factory.json` (see `data-schema.md`). Interface text is in Portuguese; numbers use pt-PT formatting.

## 1. Pages (top tabs)

| Tab | What it does |
|---|---|
| **Dashboard** | Portfolio summary: value, P&L, income, XIRR/CAGR returns (1Y, 3Y, 5Y), goals and **Próximos eventos**. Shown first. |
| **Holdings** | Active positions grouped by Stocks / ETFs / Bonds (bonds: `kind: "bond"`, see data-schema.md). Sub-tabs with counts: **Abertas** (active positions), **Fechadas** (closed positions), **Transacções** (the transactions, below) and **Quality Score**. |
| **Dividends** | Yield per ticker, **Crescimento dos dividendos** (empresas · câmbio · carteira), **Dividendos por Posição**, income per position, closed-position dividends, dividend calendar, **DRIP**, **Chowder Rule** and **Desaceleração** (slowdown) tables. |
| **Holdings → Transacções** | Was its own top tab. Inner tabs: **Todas as transacções**, **Editar abertas**, **Editar fechadas**. Full buy/sell log, with a Broker column and filters by type, year, status, broker and asset type (Acções / ETFs / Bonds). This is the source of truth for shares and average cost. **+ Nova posição** (Transacções → Editar abertas) adds a stock, ETF or bond with its first buy; for a bond, quantity is lots of 100 face and price is % of face. |
| **Analytics** | Allocation pies (asset, stock/ETF/bond, currency, country, sector, broker, all on one row of tabs), benchmarks, the **Dividend Snowball Projection** and **Imposto Pago por Ano** (moved from the Tax page). |
| **Teses** | The decision hub: written investment thesis per active position, plus Factores / Sinais / Qualidade do Dividendo / Fundamentais blocks. For stocks it also shows the same decision cards as the stock page: Verificações antes de comprar (2.6a2), the **Quality Score** criterion by criterion (value, points, Auto or Manual) and the Fundamentais cards (2.6a2b) with **Actualizar (Finnhub)**. The thesis text is shown as bullet points (one per sentence); list points that start with "Label:" show the label in bold. A **Notas** card at the end holds free-text notes per ticker (`theses.<t>.notes`), edited with Editar / Guardar. |
| **Calculadoras** (`analise`) | Fair value of one stock (chosen in a dropdown; ETFs are not listed) with four methods: DCF, Gordon (dividends in two stages), forward P/E and Graham, chosen by stock type. A margin-of-safety gauge sits in the header; a Resumo tab shows the method cards, the ranges on one chart and warnings; one tab per method shows the calculation year by year with a chart and its inputs. The central value is the forecast, saved per ticker with the date in the data file's `analysis` section and shown in the Dashboard's **Previsão** column. See 2.6f. |
| **Net Worth** (`patrimonio`) | PPR, Certificados de Aforro, term deposits, interest and the investments held outside the portfolio (`<owner>Investimentos` sections), by owner. |
| **Tax** | Capital Gains (FIFO), Dividend Tax, Juros, Tax Harvesting, double-taxation refund, holding-period reduction, withholding by country, tax paid per year. |
| **Config** | Tax rate, monthly capital, target yield, expenses, WHT-by-country table, EUR/USD (with the **BCE** button), **Cotações online**, import/export of `income-factory.json`. |

## 2. Core calculations

### 2.1 Average cost and shares (FIFO)
`n` and the average price are **derived from the transactions**, not stored.
- A **buy** creates a lot. A fee is folded into the per-share price: `effPrice = price + fee / n`.
- A **sell** consumes the oldest lots first (First In, First Out).
- Sell proceeds are `n × price − fee`. Realised P&L is `proceeds − cost of the consumed lots`.
- Remaining shares = unconsumed lot shares. Average cost = their weighted average price.
- A fully closed position uses the weighted average of all its buys.
- A sell larger than the shares available is rejected on import.

### 2.2 Capital gains tax (Tax page)
Tax rate depends on how long **each lot** was held (CIRS Art. 43º reduction):

| Holding period | Rate |
|---|---|
| < 2 years | 28% |
| 2 – < 5 years | 25.2% |
| 5 – < 8 years | 22.4% |
| ≥ 8 years | 19.6% |

- Only lots with a **gain** are taxed, at the rate for their own holding period. Lot losses are not netted inside a sale.
- USD amounts are converted to EUR with the ECB rate of their own date (`cfg.fxHistory`): sale proceeds at the sale date, each lot's cost at its purchase date, so currency gains and losses are part of the result. Dividends use the average rate of their year. Without history, `cfg.fxEurUsd` is used.
- The Capital Gains table lists each sale with its FIFO lots (columns: date, ticker, shares, prices, proceeds, cost, fee, P&L). It no longer shows Taxa/Imposto columns.
- **Tax Harvesting** is a quick estimate: realised gains minus realised losses per year. Positive net is taxed at a flat 28% (`net × 0.28`). It is marked "Equilibrado" when the net is within 10% of total gains.
- **Menos-valias** (realised losses) offset gains of the same year.
- **Dividend tax**: gross dividend, less withholding at source (`cfg.whtByCountry[country].treaty`), then the PT rate (`cfg.taxRate`, default 28%) on the net, with a foreign tax credit.

### 2.3 Chowder Rule
`Chowder = Dividend Yield + 5-year dividend growth (DGR 5Y)` using `dy + g5`.
- Passes when **> 12%** (the app's cut-off for stocks).
- Score bands and colour tiers:

| Chowder | Points | Colour |
|---|---|---|
| ≤ 8% | 0 | red |
| 8 – 10% | 2 | orange |
| 10 – 12% | 4 | yellow |
| 12 – 15% | 5 | light green |
| > 15% | 6 | green |

- In the Teses **Factores** block it appears as a tile: green ≥ 12%, yellow ≥ 10%, red below.

### 2.4 Shareholder Yield
`Shareholder Yield = Dividend Yield + Buyback Yield` (`dy + buyback`; a missing value counts as 0).
Used for the **Sh.Yield%** column and, with the same bands, to colour the **Yield%** and **Buyback %** columns.

| Shareholder Yield | Points | Colour |
|---|---|---|
| < 0.5% | 0 | dark red |
| 0.5 – 1.5% | 1 | red |
| 1.5 – 2.5% | 2 | orange |
| 2.5 – 3.5% | 4 | yellow |
| 3.5 – 4.5% | 6 | light green |
| 4.5 – 8% | 8 | green |
| > 8% | (8) | red, flagged as a possible **yield trap** |

### 2.5 Quality Score (0 – 100)
Sum of 12 metrics from the `quality` section, in three groups: dividend and shareholder return 25, growth 35, quality 40. A missing value scores **0**. Values are decimals (0.05 = 5%) except `debt`. The only definition is `SCORE_CRITERIA` in `src/lib/scoring.ts`; the Config legend and the per-criterion breakdown are drawn from it.

| Group | Metric (field) | Max | Bands (upper bound → points) |
|---|---|---|---|
| Dividend | Payout (`py`) | 10 | < 0 → 0 · < 50% → 10 · < 60% → 8 · < 75% → 6 · < 92% → 3 · ≥ 92% → 0 |
| Dividend | Shareholder yield (`dy+buyback`) | 8 | < 0,5% → 0 · < 1,5% → 1 · < 2,5% → 2 · < 3,5% → 4 · < 4,5% → 6 · < 8% → 8 · ≥ 8% → 2 (yield trap) |
| Dividend | Chowder (`dy+g5`) | 7 | < 8% → 0 · < 10% → 2 · < 12% → 4 · < 15% → 6 · ≥ 15% → 7 |
| Growth | Dividend growth 3Y (`g3`) | 8 | < 0 → 0 · < 2% → 1 · < 5% → 3 · < 8% → 5 · < 12% → 7 · ≥ 12% → 8 |
| Growth | Dividend growth 5Y (`g5`) | 10 | < 1% → 0 · < 2% → 1 · < 4% → 3 · < 8% → 6 · < 10% → 8 · ≥ 10% → 10 |
| Growth | Dividend growth 10Y (`g10`) | 4 | < 0 → 0 · < 3% → 1 · < 6% → 3 · ≥ 6% → 4 |
| Growth | EPS growth (`eps`) | 7 | < 0 → 0 · < 2% → 1 · < 5% → 3 · < 10% → 5 · ≥ 10% → 7 |
| Growth | Revenue growth (`revgr`) | 6 | < 0 → 0 · < 2% → 1 · < 5% → 2 · < 8% → 3 · < 12% → 4 · < 18% → 5 · ≥ 18% → 6 |
| Quality | ROIC (`roic`) | 12 | < 2% → 0 · < 6% → 2 · < 9% → 4 · < 12% → 6 · < 15% → 8 · < 20% → 10 · ≥ 20% → 12 |
| Quality | FCF yield (`fcf`) | 10 | < 0 → 0 · < 3% → 1 · < 5% → 3 · < 8% → 6 · ≥ 8% → 10 |
| Quality | Net debt / EBITDA (`debt`) | 10 | < 1,5 → 10 · < 2,5 → 8 · < 3,5 → 6 · < 5 → 2 · ≥ 5 → 0 |
| Quality | Operating margin (`opmar`) | 8 | < 5% → 0 · < 10% → 1 · < 15% → 3 · < 20% → 5 · < 30% → 7 · ≥ 30% → 8 |

Levels (`SCORE_TIERS`, every 20 points): **80–100** Excelente (manter / reforçar) · **60–79** Forte (acompanhar) · **40–59** Médio (reavaliar) · **20–39** Fraco (candidato a saída) · **0–19** Mau (vender). Every score colour in the app comes from these levels.
The score is recalculated on every import; any stored `sc` or `yoc` is ignored.

**Automatic inputs.** Where the thesis has the data, these inputs come from it instead of the `quality` section (`lib/autoQuality.ts`); the stored values stay as typed and are used where there is no data:
- `dy`, `buyback`, `debt`, `roic`, `fcf`, `opmar`, `py`: latest year of `fundamentals.history` (`dividendYield`, `buybackYield`, `netDebtEbitda`, `roic`, `fcfYield`, `operatingMargin`, `payout`). REITs (Real Estate) keep the typed `py` (AFFO payout).
- `eps`, `revgr`: median of the last up-to-5 yearly values of `epsGrowth` and `revenueGrowth` (needs 3 years), so one abnormal year does not decide the score.
- `g1`, `g3`, `g5`, `g10`: dividend per share growth per year from `dividends.history`, latest full year vs n years before (rows with `partial: true` left out).
- `str`: consecutive years of DPS increases in the history, only when longer than the typed streak.
In the Quality Score table these values are shown as plain text with no box and cannot be edited (the inputs are disabled); they change only in the thesis. Fields with a box are manual.

Notes:
- `fcf` is scored higher-is-better but is labelled "FCF %" in the table and "FCF Payout" in the Teses block. Treat it as an FCF-based ratio.
- Scoring is a fixed ruleset in `calcScore`, so changing a band means editing the code.

### 2.6 Other table metrics
- **YoC (yield on cost)** = `dy × current price ÷ average cost`. Colour: < 2% red · < 3% orange · < 6% gold · ≥ 6% green.
- **Sinais (signal)**: DGR 1Y ≤ 0 → "Corte / Congelamento"; DGR 1Y < 50% of DGR 5Y (both > 0) → "Desaceleração"; otherwise "Crescimento saudável". Below it, one bar per period on the same scale: 10Y (when known), 5Y, 3Y (when known) and 1Y, the 1Y bar in the signal's tone. On Teses it sits inside the Qualidade financeira card, under the yearly table (the card shows even without a table when there are signals); Qualidade do dividendo stays beside Factores.
- **Factores tiles** (Teses): Yield (green ≥ 3%, yellow ≥ 1.5%), DGR 5Y (≥ 5% / ≥ 0), Chowder (≥ 12% / ≥ 10%), Payout (≤ 60% / ≤ 92%), Streak (≥ 10 years / ≥ 1), Debt/EBITDA (≤ 3 / ≤ 5).

### 2.6 Holdings P/L cards
- **Unrealized P/L**: value − FIFO cost of the shares held, USD converted at today's rate.
- **Realized Gains**: FIFO P&L of every recorded sell (closed positions from the file, partial exits of active positions and positions sold in full in the app, `realizedSellsPL`), plus all dividends and bond interest received. The same sells are the capital gains on the Tax page.
- A position sold in full in the app stays in the active list with 0 shares (where its transactions are edited) and is also listed under **Vendidas** (`closedInApp`).

### 2.6a1 IRR (Dashboard, Holdings)
Money-weighted yearly return (`lib/returns.ts`): the rate `r` with `Σ flow ÷ (1 + r)^years = 0`, solved by bisection.
- **Flows**, all in €: each buy `−(qty × price + fee)` and each sell `+(qty × price − fee)` at the ECB rate of its day (`cfg.fxHistory`); each year's dividends (`divByYear`) and bond coupons (`interestByYear`) at that year's average rate, dated halfway through the part of the year the position was held (only yearly totals are stored); an open position's value today (`qty × current price`, today's rate) as the last flow.
- **Dashboard → Desempenho → IRR**: every position, active and closed, together, since the first transaction. **Holdings → Abertas** and **Fechadas**: one column per position; the totals row of Abertas is the IRR of the positions shown, together.
- Shown only with at least one year between the first buy and today (or the last sale); positions without transactions are left out. Unlike the CAGR, it depends on when money went in.

### 2.6a Total return (stock page)
Every ticker in the app is a link to that stock's own page (`#acao/<ticker>`): position and cost, P&L, income, quality, fundamentals, tax and the transactions. **← Voltar**, Esc or the browser's back button return to the list where it was. The transactions are grouped by year (one clickable row per year with the number of transactions, amounts bought and sold and that year's realized P&L; the latest year starts open). FIFO gives one realized P&L per sell date, shown on that day's first sell.

"Retorno total" for an open position (`positionTotalReturn`):
`(unrealized P&L of the shares held + realized P&L of the shares sold + all dividends) ÷ cost of every buy` (FIFO, buy fees included).
Using every buy as the base keeps it right after a sale or a sell-and-buy-back (tax-loss harvesting): those restart the average cost, but the dividends and the realized loss of the earlier shares still belong to the position.

### 2.6a2 Verificações antes de comprar (stock page)
Shown for stocks (not ETFs or bonds). Four safety checks ask whether the dividend is safe; a separate price test asks whether now is a good moment. Each check is **Passa**, **Falha**, **Não se aplica** or **Sem dados**, with the evidence in a sentence. Inputs: the thesis `safety` numbers (`data-schema.md`), the thesis dividend history and `quality`.
1. **Sem cortes**: the annual dividend (`dividends.history`, full years) did not fall in 2008, 2009 or 2020 versus the year before. Without history back to 2007, a `quality.str` streak reaching 2008 also passes.
2. **Payout**: `dps ÷ eps` (else `quality.py`, else the last history payout) below 70%, and `dividendsPaid ÷ fcf` below 100%. REITs (Real Estate): only the cash cover counts.
3. **Dívida**: `longTermDebt ÷ equity` below 70%; negative equity fails. Banks and insurers (Financials): not applicable.
4. **Crescimento**: free cash flow and EPS higher in the latest year than about 5 years before (`fcfHistory`, `epsHistory`).
When only half of a check is known, the known half decides and the evidence names the missing half.
**Teste de preço** (not a safety check): P/E = position price ÷ `eps` below 18, and free cash flow yield = `fcf ÷ marketCap` above 6%. Both pass → **Interessante**.

### 2.6a2a Financeiros (stock page)
Before the safety checks, for stocks: one small chart per metric with every year at a glance, from the thesis numbers laid over the fetched Finnhub ones (`src/lib/financials.ts`). Tiles: Receita (`revenueHistory`), Fluxo de caixa livre (`safety.fcfHistory`, else OCF − CAPEX per year), EPS (`safety.epsHistory`), Margens (operating, gross and net from `fundamentals.history`, as lines), Dividendo por acção (`dividends.history`, partial years left out), CAPEX, ROIC (line) and Dívida líquida / EBITDA. A tile needs at least two years; with none the section is hidden. Each shows the latest year's value, the change vs the year before (growth for amounts, percentage points for ratios, x for multiples; green when better, red when worse, and for debt lower is better) and the first and last year. Negative bars are paler. A click opens the full chart with values and a table view. Four columns on a computer, two on a tablet or phone. The header also shows the next earnings date ("Resultados · 10 Fev · em 48 dias") from the Finnhub earnings cache the Dashboard keeps (`if_fh`); opening the page makes no request for it.

### 2.6a2b Fundamentais (stock page)
Fifteen cards after the checks, for stocks, from the thesis `fundamentals` plus `safety` and `dividends.history` (amounts in their `currency`; price ratios only when it matches the quote's). The header counts the cards with data.
- **Growth** (Receita, Lucro): yearly rate over 10, 5 and 1 years, latest year of the amount history vs n years before (both positive); without amounts, the yearly growth rates in `fundamentals.history` (`revenueGrowth`, `netIncomeGrowth`) compounded over the last n consecutive years.
- **Margens**: net margin = net income ÷ revenue; gross and operating as given. **Eficiência**: ROE, ROA, ROCE, ROIC as given.
- **Endividamento**: (total debt − cash) ÷ EBITDA; debt ÷ equity; debt ÷ FCF in years. **Dívida líquida** is red when positive.
- **Fluxo de caixa / Free cash flow**: FCF = `safety.fcf`, else OCF − CAPEX; history from `fcfHistory`, else OCF − CAPEX per year.
- **Dividendos**: yield = dps ÷ price; payout = dps ÷ eps (amber above 75%). **Múltiplos**: P/E = price ÷ eps; FCF yield = FCF ÷ market cap.
- **Acções em circulação**: `sharesChange` below −0.5% = buyback, above +0.5% = dilution.
- The chart button (cards with a history) opens the yearly bars (OCF vs CAPEX together), with hover values and a table view. Yearly metrics in `fundamentals.history` add charts to their card (e.g. ROIC to Eficiência, payout and yield to Dividendos, buyback yield to Acções em circulação); a card with several charts shows them as tabs. When a card has no LTM number it shows the latest full year of `fundamentals.history`: margins (operating margin as the headline when there is no net margin), ROE/ROIC (ROIC as the headline when there is no ROE), net debt/EBITDA, debt/equity, interest coverage, current ratio, P/E, EV/EBITDA, FCF yield, dividend yield and payout (DPS from `dividends.history`). EPS without an amount shows last year's EPS growth, and 5-year growth from `epsGrowth` compounded; Acções em circulação shows the buyback yield, and a buyback yield above 0.5% reads as "Recompra"; Free cash flow takes its state from the FCF yield sign.

**Fundamentals from Finnhub**: for a US-listed stock with a Finnhub key, the app reads three free endpoints. `/stock/metric` gives TTM margins, ROE/ROA/ROIC, interest coverage, current and quick ratio, EV/EBITDA and PEG (Finnhub's percentages divided by 100), and up to 15 years of `fundamentals.history` for gross/operating/net margin, ROE, ROA, ROIC, current ratio, debt/equity, payout, P/E and EV/EBITDA. `/stock/financials-reported` (10-K only, up to 16 years) gives revenue, net income, operating cash flow and CAPEX per year (`revenueHistory`, `netIncomeHistory`, `ocfHistory`, `capexHistory`); from the latest year total debt (long-term, its current part and short-term borrowings), cash, EBITDA (operating income + depreciation), equity ratio, diluted shares and their change over the years; and in `safety` equity, long-term debt, dividends paid and the EPS history (skipped when the filing gives whole-dollar EPS). `/stock/earnings` gives last quarter's EPS surprise (this one also works for foreign ADRs). Foreign issuers filing 20-F (e.g. BTI) have no 10-K and get only the metrics and the surprise. Finnhub's free plan returns 403 for non-US listings.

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

### 2.6b1 Crescimento dos dividendos (Dividends page)
Splits the change of the dividends received (in €) from one complete year to the next into three parts (`lib/dividendGrowth.ts`):
- **Empresas**: `s₀ × (d₁ − d₀)` at this year's rate, where `d` = dividends received ÷ shares that earned them, in the company's currency. Only for positions held every day of both years that paid the year before; a position still held all year that paid nothing counts as a cut to zero.
- **Câmbio** (USD positions): `s₀ × d₀ × (1/rate₁ − 1/rate₀)`, with the year-average ECB EUR/USD rates. Hidden when under €0,50.
- **Carteira**: `(s₁ − s₀) × d₁` for those positions, plus every change of the other positions (new, sold, years with a gap).
- **Shares that earned the year**: for US positions with dividend dates (`cfg.dividendEvents`), the shares held before each ex-date weighted by that payment; otherwise the average shares over the year (by days).
- **Aumentaram / Cortaram**: positions held all of both years whose `d` changed by more than 1 %, biggest effect first.
- The parts add up to the change. Because only yearly totals are stored, a payment that moves from December to January can look like a cut one year and a raise the next. The current year is left out until it ends.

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
