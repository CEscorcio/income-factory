# Design rules

How the interface looks, and why. Read this before adding a card, a colour or a label. Every value named here lives in `:root` of `src/styles.css`; never write a new hex for a role that has a variable.

## 1. Colour

### One green, one red
- **`--green`** (`= --accent`, #10b981) means a gain, a pass, or the app's own accent (active tab, primary button, KPI top line). There is no second green.
- **`--red`** means a loss, a fail, or money going out (tax, fees).
- Never use green or red for anything else: not for a person, a category or decoration, because the reader takes them as gain and loss.
- `--gold` and `--orange` are old names for `--accent`. Don't use them in new code; write `--accent` or `--green`.

### The quality scale (red to green)
For a value graded worst to best (yield, payout, growth, score): `--red` → `--tier-warn` (orange) → `--tier-ok` (amber) → `--green-soft` → `--green`.
The tinted background for a tile or badge on that scale is `--bg-red`, `--bg-warn`, `--bg-ok` or `--bg-green`. "No data" is `--faint` on `--s2`.

### Neutrals
| Variable | Use |
|---|---|
| `--bg` | page background |
| `--surface` | card background |
| `--s2` | tile inside a card, table header row, hover |
| `--border` | every border and divider |
| `--text` | values and titles |
| `--muted` | labels, captions, secondary text |
| `--faint` | "no data" inside a tinted tile |

### Secondary and categorical colours
- **`--blue`** (#60a5fa) is the secondary accent: information, links and neutral counts (e.g. number of positions). It is a real blue, never teal.
- **`--proj`** (violet) marks projections and estimates next to actual values.
- **`--cat-*`**: the net-worth categories (portfolio, PPR, savings certificates, deposits, interest, investments). Same colour on every page.
- **`--own-1` … `--own-6`**: people (owner chips), given by order. No green or red.
- Chart palettes for tickers, sectors and brokers are the only fixed hex lists allowed (`lib/portfolio.ts`, `components/distribution.tsx`): many series need many hues.

### Transparency
Mix a variable instead of appending alpha to a hex: `color-mix(in srgb, var(--green) 15%, transparent)`. `var(--green) + "33"` is invalid CSS.

## 2. Cards

There are three kinds of box. Pick by what the box holds.

| Kind | What it holds | Class | Top line |
|---|---|---|---|
| **KPI card** | one headline number: label, big value, optional caption | `.kpi` (or `<Kpi>`, `SummaryCard`) | **yes, always**: 2px, `--accent` |
| **Card** | a section: title, then a table, chart or list | `.card` with `<Shdr>` | no |
| **Tile** | a small number inside a card (e.g. CAGR tiles, bond interest totals) | `--s2` background | no |

Rules:
- Every KPI card has the top line, in the same colour, whatever the number says. Gain or loss shows in the colour of the value, not of the line.
- No side lines (`border-left: 3px …`) on any card. The one exception is a warning note inside text (`.an-warns`).
- Never build a KPI card from inline styles. Use `.kpi`, so the padding, radius and line stay the same everywhere.

## 3. Type

| Role | Style | Where |
|---|---|---|
| Card title | 13px, 700, uppercase, `.06em`, `--text` | `<Shdr>`, `.card-title`, `.sf-title` |
| KPI label | 12px, 700, uppercase, `.06em`, `--muted` | `.kpi-label` |
| Small label | 11px, 700, uppercase, `.06em`, `--muted` | `MicroLabel()`, `.micro-label` |
| KPI value | 22px, 700 | `.kpi-val` |
| Body and table cells | 13px | default |
| Caption | 12px, `--muted` | `.kpi-sub` |

- **11px is the minimum** size anywhere.
- Every uppercase label uses letter-spacing `.06em`.
- Fonts: **Inter** for text, **JetBrains Mono** (`var(--mono)`) for numbers in tables and hints. No other font.

## 4. Value colour

- A signed result (P&L, return, change): `+` in `--green`, `−` in `--red`. `<Kpi>` does this from the first character of the value.
- Money paid out (tax, fees, TER): `--red`.
- A plain amount (portfolio value, invested, a count): `--text`, or `--blue` for a neutral count.
- A value graded on the quality scale: the scale colours (section 1).

## 5. Numbers and words

- **European Portuguese** in every label, title and caption. Market terms stay as investors write them: Yield, Payout, P&L, CAGR, DGR, FCF, ROIC, EPS, TER, DRIP, Chowder Rule, Quality Score.
- **Money**: `fn(v)` (or `toLocaleString("pt-PT", MONEY2)`): decimal comma, space as thousands separator from 10 000 (`€1423,50`, `€17 082,00`). Never `toFixed(2)` for display, never `toLocaleString("en")`.
- **Percentages**: `fp(v)` for signed ratios; otherwise `x.toFixed(1).replace(".", ",") + "%"`. Decimal comma, always.
- **Dates**: `AAAA-MM-DD` in tables; "9 outubro 2026" in prose.
- A missing value is `—`.

## 6. Layout and phone

- Every table sits in an element that scrolls sideways (`.card-table.overflow-x-auto` or `overflow-x: auto`). The page itself never scrolls sideways at 390px.
- KPI rows wrap to two columns on a phone.
- Test each change at 1400px and 390px (see Testing in `CLAUDE.md`).

## Checklist for a new screen

1. KPI numbers in `.kpi` cards (top line), sections in `.card` + `<Shdr>`, small numbers as tiles.
2. No hex in the component: only variables, except a chart palette.
3. Green and red only for gain/loss and pass/fail.
4. Labels in Portuguese, sizes from the type table, nothing under 11px.
5. Money with `fn`, percentages with a comma.
