import type { Position, QualityItem, Thesis, ThesisMeta, Theses } from '../types';
import { useState, useEffect, useMemo } from 'react';
import { StockDividendQuality, StockFactors, StockFundamentals, StockSignals } from '../components/StockModal';
import { TesesDividends, TesesEtf, TesesFinancials, TesesList, TesesScorecard, TesesSwot, scoreTone, thesisPoints } from '../components/teses';
import { Shdr } from '../components/ui';
import { buildQualMap, getQual } from '../lib/portfolio';
import { isStock } from '../lib/assets';

export function TesesPage({
  pos,
  teses,
  qual,
}: {
  pos: Position[];
  teses: Theses | null;
  qual: QualityItem[];
}) {
  const allTickers = useMemo(() => {
    // Stocks always; ETFs only when they have a thesis (their distributions by year).
    return [
      ...new Set(
        (pos || []).filter((p) => p.n > 0 && (isStock(p) || (p.cat === "ETF" && (teses || {})[p.t]))).map((p) => p.t),
      ),
    ].sort();
  }, [pos, teses]);
  const [ticker, setTicker] = useState(allTickers[0] || "");
  useEffect(() => {
    if (!allTickers.includes(ticker)) setTicker(allTickers[0] || "");
  }, [allTickers, ticker]);
  const t: Thesis = (teses || {})[ticker] || {};
  const m: ThesisMeta = t.meta || {};
  const qualMapT = useMemo(() => buildQualMap(qual || []), [qual]);
  const factorsQ = getQual(qualMapT, ticker);
  const isEtfT = (pos || []).find((x) => x.t === ticker)?.cat === "ETF";
  const curSymT =
    (typeof m.currency === "string" && m.currency) ||
    ((pos || []).find((x) => x.t === ticker)?.cat === "USD" ? "$" : "€"); // moeda: meta.currency (ex.: '£') ou a da posição
  const showFactT = !isEtfT && !!factorsQ && factorsQ.sc != null;
  const showSigT = !!factorsQ && factorsQ.g1 != null;
  const convStars = (n: number | null | undefined) => "★".repeat(n || 0) + "☆".repeat(5 - (n || 0)); // Moat rating (1-5)
  const topBar = (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 12,
        marginBottom: 20,
      }}
    >
      <Shdr title="Teses de Investimento" />
      <select
        value={ticker}
        onChange={(e) => setTicker(e.target.value)}
        style={{
          background: "var(--s2)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          color: "var(--text)",
          padding: "8px 14px",
          fontSize: 14,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        {allTickers.length ? (
          allTickers.map((tk) => (
            <option key={tk} value={tk}>
              {tk}
            </option>
          ))
        ) : (
          <option value="">Sem posições</option>
        )}
      </select>
    </div>
  );
  // ETFs: only their distributions per year and the growth between years.
  if (ticker && isEtfT)
    return (
      <div style={{ padding: "0 0 40px" }}>
        {topBar}
        <TesesEtf t={t} ticker={ticker} />
      </div>
    );
  return (
    <div style={{ padding: "0 0 40px" }}>
      {topBar}
      {!ticker && (
        <div style={{ textAlign: "center", padding: 60, color: "var(--muted)" }}>
          Sem posições activas na carteira.
        </div>
      )}
      {ticker && (
        <div>
          <div className="card mb-4">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                flexWrap: "wrap",
                gap: 12,
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--muted)",
                    textTransform: "uppercase",
                    letterSpacing: ".06em",
                  }}
                >
                  Tese de Investimento
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>
                  {(t.name || ticker) + " — " + ticker}
                </div>
                <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                  {m.date ? m.date : "Ainda sem tese registada para este ticker"}
                </div>
              </div>
              {m.score != null && (
                <div
                  style={{
                    textAlign: "center",
                    padding: "6px 14px",
                    borderRadius: 8,
                    background: "var(--s2)",
                    border: "1px solid " + scoreTone(m.score / 100),
                  }}
                >
                  <div
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: ".08em",
                      textTransform: "uppercase",
                      color: "var(--muted)",
                    }}
                  >
                    Score
                  </div>
                  <div
                    style={{
                      fontSize: 18,
                      fontWeight: 800,
                      fontFamily: "var(--mono)",
                      color: scoreTone(m.score / 100),
                    }}
                  >
                    {m.score}
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>{" / 100"}</span>
                  </div>
                </div>
              )}
            </div>
            <div className={"tese-top" + (showSigT ? " with-sig" : "")}>
              <div style={{ minWidth: 0 }}>
                <div className="tese-tiles">
                  {[
                    ["Cotação de referência", m.price != null ? curSymT + m.price : "—"],
                    ["Dividendo anual", m.annualDividend != null ? curSymT + m.annualDividend : "—"],
                  ].map(([label, val]) => (
                    <div
                      key={label}
                      style={{ background: "var(--s2)", borderRadius: 8, padding: "8px 10px" }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--muted)",
                          textTransform: "uppercase",
                          letterSpacing: ".05em",
                        }}
                      >
                        {label}
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>{val}</div>
                    </div>
                  ))}
                </div>
                {showFactT && (
                  <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px dashed var(--border)" }}>
                    <div className="tese-sub">Factores</div>
                    <StockFactors q={factorsQ} />
                  </div>
                )}
              </div>
              {showSigT && (
                <div className="tese-sig">
                  <div className="tese-sub">
                    Sinais
                    <span
                      style={{
                        fontWeight: 400,
                        letterSpacing: 0,
                        textTransform: "none",
                        fontFamily: "var(--mono)",
                        fontSize: 11,
                        marginLeft: 8,
                      }}
                    >
                      DGR 1Y vs 5Y
                    </span>
                  </div>
                  <StockSignals q={factorsQ} />
                </div>
              )}
            </div>
          </div>
          {ticker && (
            <div
              className={
                isEtfT && !(t.scorecard || []).length ? "mb-4" : "grid grid-cols-1 sm:grid-cols-2 gap-5 mb-4"
              }
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                <div className="card">
                  <Shdr title="Qualidade do Dividendo" />
                  <div style={{ marginTop: 8 }}>
                    {isEtfT ? (
                      <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>
                        N/A — ETFs não têm métricas de qualidade por empresa.
                      </div>
                    ) : (
                      <StockDividendQuality q={factorsQ || {}} />
                    )}
                  </div>
                </div>
                {(t.financials || []).length > 0 && (
                  <div className="card" style={{ flex: 1 }}>
                    <Shdr title="Financial Quality" />
                    <TesesFinancials years={t.financialsYears} rows={t.financials} />
                  </div>
                )}
              </div>
              {(!isEtfT || (t.scorecard || []).length > 0) && (
                <div className="card" style={{ height: "100%" }}>
                  <Shdr title={(t.scorecard || []).length ? "Fundamentais & Scorecard" : "Fundamentais"} />
                  {!isEtfT && (
                    <div style={{ marginTop: 8 }}>
                      <StockFundamentals q={factorsQ || {}} />
                    </div>
                  )}
                  <TesesScorecard items={t.scorecard} total={t.scorecardTotal} />
                </div>
              )}
            </div>
          )}
          <TesesSwot swot={t.swot} />
          {t.dividends && <TesesDividends key={ticker} data={t.dividends} />}
          <div className="card mb-4">
            <Shdr title="1. A Tese em Poucas Palavras" />
            <div style={{ marginTop: 8 }}>
              {t.thesis ? (
                TesesList(thesisPoints(t.thesis))
              ) : (
                <p style={{ fontSize: 14, color: "var(--muted)" }}>Por preencher.</p>
              )}
            </div>
          </div>
          <div className="card mb-4">
            <Shdr
              title="2. Moat / Vantagem Competitiva"
              hint={t.moat?.rating != null ? "Moat: " + convStars(t.moat.rating) : null}
            />
            <div style={{ marginTop: 8 }}>{TesesList(t.moat?.points)}</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-4">
            <div className="card">
              <Shdr title="3. Bull Case" />
              <div style={{ marginTop: 8 }}>{TesesList(t.bullCase, "var(--green)")}</div>
            </div>
            <div className="card">
              <Shdr title="4. Bear Case" />
              <div style={{ marginTop: 8 }}>{TesesList(t.bearCase, "var(--red)")}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
