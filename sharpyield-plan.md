# Sharpyield-inspired features: plan

Agreed list (not started) of features inspired by Sharpyield, a Portuguese portfolio tracker the user also uses. Started with the `/replica-sharp` command. Each numbered item is its own branch and PR; the user reviews and says "Faz merge" before the next one.

The user's Sharpyield account is reachable through the **Sharpyield MCP connector** (read-only: `get_performance_detail`, `get_dividend_outlook`, `get_costs`, `get_fire_objective`, `get_portfolio`, `get_positions_detail`, `get_closed_detail`, `get_lot_detail`, `explain_calculation`, …). Use it to read the method behind a number (`explain_calculation`) and to cross-check our results on the user's real portfolio. **Never copy the user's figures into code, commits, PRs, tests or docs**: the repository is public. If the connector is refused, ask the user to sign in again in the claude.ai connector settings.

Don't copy Sharpyield's look, names or texts: build each feature in this app's own design (`design-rules.md`) and words.

## Order

1. **Portuguese tab names.** Dashboard → Visão geral, Holdings → Carteira, Dividends → Dividendos, Analytics → Desempenho, Net Worth → Património, Tax → Fiscal. Update `app-guide.md` and the CLAUDE.md pages list.
2. **Desempenho.**
   - Portfolio IRR and IRR per position (open and closed), from transactions + current value + dividends received. Shown only with at least one year of history; per position the same rule. Order fees are already in the cash flows.
   - Best and worst year, yearly return vs S&P 500 / MSCI World in bars (the app already has the index data used by the CAGR comparison).
   - All-time high, two modes: portfolio value and accumulated result, from `if_vh`.
   - Monthly grid (best/worst month, current streak, seasonality) needs monthly portfolio values: only from the months `if_vh` covers. Do not rebuild history with historical prices (too many API calls).
3. **Dividendos.**
   - Monthly map: dividends received per month × year as a coloured grid, the next year as projection (`dividendRows`, calendar data).
   - Growth decomposition of each year's income into three parts:
     - **empresas**: change of the dividend per share in the original currency, with the shares held at each payment;
     - **câmbio**: FX effect;
     - **carteira**: buys and sells.
     The current year compares against the same months of the previous year. Percentages are read on the previous year's total. List per company who raised and who cut; leave out new positions and those that changed currency or frequency.
   - Top cards: biggest payer (share of the total), months with dividends, yearly growth.
4. **Custos.**
   - ETF/fund cost (TER): each day value × TER / 365 (approximate with the valuations we have); one year at today's pace = today's value × TER. Include the PPR if a TER is given in Config.
   - Per broker: order commissions ÷ traded value × 1 000 ("por cada €1 000 negociados") and average per order. Account fees and transaction taxes stay outside that comparison but inside the totals.
   - Costs per year in stacked bars (commissions, fund costs, withholding to recover), the current year to date and next year at today's pace.
   - "O que se poupava": portfolio in 20 years at 5 % above inflation with and without one year of costs at today's pace; what each 0,1 p.p. of average TER is worth per year and in 20 years. State facts only; never call a broker or ETF cheap or expensive.
5. **Planeamento (new tab)**, grouping the snowball, the objective and the covered expenses (now in Analytics) and the PADI (Dashboard).
   - Hypotheses: list of monthly expenses (Config already has expenses), withdrawal rate 3 % / 3,5 % / 4 % / dividends only, inflation, deposit per month (default: average of the last 12 months).
   - Scenarios: prudent 3 %, central 5 %, optimistic 7 % per year above inflation. Everything in today's euros.
   - FIRE number counting the IRS of the lots: each withdrawal sells the oldest lots first (FIFO) and only the gain part pays tax, at the rate of each lot's holding period (Lei 31/2024 reduction, already in the Tax page). Show also "without IRS" and "28 % on everything".
   - Outside income: pension from a given year, PPR redeemed at once in a given year.
   - What moves the date: spend less, deposit more, no new deposits, without a given outside income, each with years earlier or later.
   - Covered expenses one by one, from the smallest: "paga", "parte paga" (and the year it becomes fully paid).
   - €100 000 milestones: what is left for the next one and how long each takes.
   - Later: probability of success with 1 000 futures drawn from real yearly world-equity returns since 2000, in 3-year blocks; show the year by which 2, 5 and 8 in 10 futures arrive. Embed the yearly returns (public data) in the app, no requests.
6. **Visão geral (Dashboard).** Daily change (1D) and movers of the day: store the previous close returned by the quote providers next to the price. All-time high card.
7. **Fiscal.**
   - IRS filling guide: values grouped by annex, table and code (Anexo J and G). Keep a note that the official FX rate matters for foreign sales.
   - PPR deduction: 20 % of contributions up to the age cap (under 35 / 35–50 / over 50), in Anexo H.
   - Withholding to recover per country with a status (por reclamar, pedido, recebido, recusado) and the claim deadline.
8. **Por dentro dos ETFs (look-through).** Needs each ETF's holdings (company and weight). No free API serves them to the browser (Finnhub only on paid plans), so import the CSV/Excel the issuers publish (iShares, Vanguard, VanEck, Invesco) into a new optional section of the data file, refreshed once or twice a year. Then: biggest exposures direct + indirect, positions held both directly and inside an ETF, overlap between ETFs, weight of the "Sete Magníficas".

## Left out

- Investor and portfolio scores: the rules are not public.
- News, alerts and watchlist ("Radar"): possible later (Finnhub company news is US only).

## Ideas from the other screenshots (already noted)

- Carteira table: 1D and IRR columns (covered by items 2 and 6).
- Homepage: upcoming events with net/gross amounts and the expected total; best/worst position; weight vs return map; allocation tabs (sector, country, class, broker, currency); return-over-time chart from `if_vh`.
