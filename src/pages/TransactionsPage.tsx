import type { CSSProperties } from 'react';
import type { AppData, Config, Position, SetState, Transaction } from '../types';
import { errMessage } from '../lib/utils';

// New transaction being typed (numbers stay text until saved).
interface DraftTx {
  date: string;
  type: 'buy' | 'sell';
  n: string;
  price: string;
  fee: string;
  broker: string;
}
import { useState, useEffect, useMemo, useCallback } from 'react';
import { StaleDot } from '../components/StaleDot';
import { BrokerSelect, brokerListOf } from '../components/brokers';
import { BROKER_COL } from '../components/distribution';
import { Shdr, TickerLink, pressable } from '../components/ui';
import { currencySymbol, fifoEngine, fn, getAv } from '../lib/fifo';
import { priceFreshness } from '../lib/prices';
import { BOND_FACE_UNIT, assetClass, isBond, isEtf, isStock } from '../lib/assets';
import { couponDates, isZeroCoupon } from '../lib/bonds';
import { parseMarketNumber } from '../lib/utils';
import { validateTransactionHistory } from '../lib/validation';
import { Income } from './IncomeTab';

 /* == INCOME == */
export function AllTransactions({ pos, sold, cfg }: Pick<AppData, 'pos' | 'sold' | 'cfg'>) {
  const fx = cfg?.fxEurUsd || 1.08;
  const [sf, setSf] = useState("date");
  const [sd, setSd] = useState("desc");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [yearFlt, setYearFlt] = useState("all");
  const [statusFlt, setStatusFlt] = useState("all");
  const [brokerFlt, setBrokerFlt] = useState("all");
  const [assetFlt, setAssetFlt] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const rows = useMemo(() => {
    const allWithSource = [
      ...(pos || []).map((p) => ({ ...p, _source: "active" })),
      ...(sold || []).map((p) => ({ ...p, _source: "closed" })),
    ];
    return allWithSource.flatMap((p) => {
      const txs = p.transactions || [];
      const isUSD = p.cat === "USD";
      const sym = currencySymbol(isUSD);
      // Per-lot status via FIFO, not per-position: a buy lot fully consumed by
      // a later sell is "closed" even if the ticker still has OTHER shares
      // held from a different (more recent) lot. Sells are always "closed" —
      // they're a realized/completed event by definition.
      const fifo = fifoEngine(txs);
      return txs.map((tx) => {
        let status: 'closed' | 'partial' | 'active';
        if (tx.type === "sell") status = "closed";
        else {
          const lot = fifo.lots.find((l) => l.date === tx.date && Math.abs(l.n - tx.n) < 0.0001);
          const remaining = lot?.remaining ?? 0;
          status = remaining <= 0.0001 ? "closed" : remaining < tx.n - 0.0001 ? "partial" : "active";
        }
        return {
          date: tx.date || "",
          type: tx.type || "buy",
          ticker: p.t,
          name: p.name || p.t,
          asset: assetClass(p),
          broker: (typeof tx.broker === "string" && tx.broker.trim()) || "",
          n: tx.n || 0,
          price: tx.price || 0,
          fee: tx.fee || 0,
          total: (tx.n || 0) * (tx.price || 0),
          sym,
          isUSD,
          status,
        };
      });
    });
  }, [pos, sold]);
  const brokersInRows = useMemo(
    () => [...new Set(rows.map((r) => r.broker).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [rows],
  );
  const hasNoBroker = useMemo(() => rows.some((r) => !r.broker), [rows]);
  const years = useMemo(
    () => [...new Set(rows.map((r) => r.date?.slice(0, 4)).filter(Boolean))].sort((a, b) => Number(b) - Number(a)),
    [rows],
  );
  const filtered = useMemo(() => {
    let r = rows;
    if (filter !== "all") r = r.filter((x) => x.type === filter);
    if (yearFlt !== "all") r = r.filter((x) => x.date?.startsWith(yearFlt));
    if (statusFlt !== "all") r = r.filter((x) => x.status === statusFlt);
    if (brokerFlt === "__none") r = r.filter((x) => !x.broker);
    else if (brokerFlt !== "all") r = r.filter((x) => x.broker === brokerFlt);
    if (assetFlt !== "all") r = r.filter((x) => x.asset === assetFlt);
    if (search.trim())
      r = r.filter(
        (x) =>
          x.ticker.toLowerCase().includes(search.toLowerCase()) ||
          x.name.toLowerCase().includes(search.toLowerCase()) ||
          x.broker.toLowerCase().includes(search.toLowerCase()),
      );
    return [...r].sort((a, b) => {
      let v = 0;
      if (sf === "date") v = a.date.localeCompare(b.date);
      else if (sf === "ticker") v = a.ticker.localeCompare(b.ticker);
      else if (sf === "broker") v = (a.broker || "\uffff").localeCompare(b.broker || "\uffff");
      else if (sf === "n") v = a.n - b.n;
      else if (sf === "price") v = a.price - b.price;
      else if (sf === "total") v = a.total - b.total;
      else if (sf === "fee") v = a.fee - b.fee;
      return sd === "asc" ? v : -v;
    });
  }, [rows, filter, search, sf, sd, yearFlt, statusFlt, brokerFlt, assetFlt]);
  // Reset to page 1 whenever the result set or page size changes, so we
  // never land on an out-of-range page after filtering/sorting/resizing.
  useEffect(() => {
    setPage(1);
  }, [filter, search, sf, sd, yearFlt, statusFlt, brokerFlt, assetFlt, pageSize]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const paged = useMemo(
    () => filtered.slice((pageSafe - 1) * pageSize, pageSafe * pageSize),
    [filtered, pageSafe, pageSize],
  );
  const totalBuys = filtered
    .filter((r) => r.type === "buy")
    .reduce((s, r) => s + (r.isUSD ? r.total / fx : r.total), 0);
  const totalSells = filtered
    .filter((r) => r.type === "sell")
    .reduce((s, r) => s + (r.isUSD ? r.total / fx : r.total), 0);
  const thS: CSSProperties = {
    padding: "8px 10px",
    textAlign: "left",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: ".06em",
    textTransform: "uppercase",
    color: "var(--muted)",
    borderBottom: "1px solid var(--border)",
    cursor: "pointer",
    userSelect: "none",
    whiteSpace: "nowrap",
  };
  const thR: CSSProperties = { ...thS, textAlign: "right" };
  const col = (f: string) => (sf === f ? (sd === "asc" ? "▲" : "▼") : "");
  const sort = (f: string) => () => {
    if (sf === f) setSd((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSf(f);
      setSd("desc");
    }
  };
  return (
    <div>
      <Shdr title="All Transactions" hint={filtered.length + " registos"} />
      <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap", alignItems: "center" }}>
        <input
          placeholder="Pesquisar ticker, nome ou corretora…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            flex: 1,
            minWidth: 160,
            background: "var(--s2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            color: "var(--text)",
            padding: "6px 10px",
            fontSize: 13,
          }}
        />
        <select
          value={yearFlt}
          onChange={(e) => setYearFlt(e.target.value)}
          style={{
            background: "var(--s2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            color: "var(--text)",
            padding: "6px 10px",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <option value="all">Todos os anos</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select
          value={statusFlt}
          onChange={(e) => setStatusFlt(e.target.value)}
          style={{
            background: "var(--s2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            color: "var(--text)",
            padding: "6px 10px",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <option value="all">Todos os estados</option>
          <option value="active">Activa</option>
          <option value="partial">Parcial</option>
          <option value="closed">Fechada</option>
        </select>
        <select
          value={brokerFlt}
          onChange={(e) => setBrokerFlt(e.target.value)}
          style={{
            background: "var(--s2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            color: "var(--text)",
            padding: "6px 10px",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <option value="all">Todas as corretoras</option>
          {brokersInRows.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
          {hasNoBroker && <option value="__none">Sem corretora</option>}
        </select>
        <select
          value={assetFlt}
          onChange={(e) => setAssetFlt(e.target.value)}
          style={{
            background: "var(--s2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            color: "var(--text)",
            padding: "6px 10px",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <option value="all">Todos os activos</option>
          <option value="stock">Acções</option>
          <option value="etf">ETFs</option>
          <option value="bond">Bonds</option>
        </select>
        <select
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value))}
          style={{
            background: "var(--s2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            color: "var(--text)",
            padding: "6px 10px",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          {[10, 20, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n + " / página"}
            </option>
          ))}
        </select>
        {["all", "buy", "sell"].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            style={{
              padding: "5px 14px",
              borderRadius: 20,
              border: "1px solid",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              background: filter === f ? "var(--surface)" : "transparent",
              borderColor: filter === f ? "var(--border)" : "transparent",
              color: filter === f ? "var(--text)" : "var(--muted)",
            }}
          >
            {f === "all" ? "Todos" : f === "buy" ? "🟢 Compras" : "🔴 Vendas"}
          </button>
        ))}
      </div>
      <div className="card-table overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr>
              <th {...pressable(sort("date"), { style: thS })}>{"Data " + col("date")}</th>
              <th style={thS}>Tipo</th>
              <th {...pressable(sort("ticker"), { style: thS })}>{"Ticker " + col("ticker")}</th>
              <th {...pressable(sort("broker"), { style: thS })}>{"Corretora " + col("broker")}</th>
              <th {...pressable(sort("n"), { style: thR })}>{"Qtd " + col("n")}</th>
              <th {...pressable(sort("price"), { style: thR })}>{"Preço " + col("price")}</th>
              <th {...pressable(sort("total"), { style: thR })}>{"Total " + col("total")}</th>
              <th {...pressable(sort("fee"), { style: thR })}>{"Fee " + col("fee")}</th>
              <th style={{ ...thS, textAlign: "center" }}>Estado</th>
            </tr>
          </thead>
          <tbody>
            {paged.map((r, i) => {
              const isBuy = r.type === "buy";
              return (
                <tr
                  key={i}
                  style={{
                    background: i % 2 === 0 ? "transparent" : "rgba(255,255,255,.02)",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <td
                    style={{
                      padding: "7px 10px",
                      fontFamily: "var(--mono)",
                      color: "var(--muted)",
                      fontSize: 12,
                    }}
                  >
                    {r.date}
                  </td>
                  <td style={{ padding: "7px 10px" }}>
                    <span
                      style={{
                        padding: "2px 8px",
                        borderRadius: 10,
                        fontSize: 12,
                        fontWeight: 700,
                        background: isBuy ? "rgba(16,185,129,.15)" : "rgba(239,68,68,.15)",
                        color: isBuy ? "var(--green)" : "var(--red)",
                      }}
                    >
                      {isBuy ? "COMPRA" : "VENDA"}
                    </span>
                  </td>
                  <td style={{ padding: "7px 10px", fontWeight: 700, color: "var(--text)" }}>
                    <TickerLink t={r.ticker} />
                  </td>
                  <td style={{ padding: "7px 10px", whiteSpace: "nowrap" }}>
                    {r.broker ? (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 12,
                          color: "var(--text)",
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            flexShrink: 0,
                            background: BROKER_COL[r.broker.toLowerCase()] || "var(--muted)",
                          }}
                        />
                        {r.broker}
                      </span>
                    ) : (
                      <span style={{ color: "var(--muted)" }} title="Sem corretora atribuída">
                        —
                      </span>
                    )}
                  </td>
                  <td
                    style={{
                      padding: "7px 10px",
                      textAlign: "right",
                      fontFamily: "var(--mono)",
                      color: "var(--text)",
                    }}
                  >
                    {r.n.toFixed(r.n % 1 === 0 ? 0 : 4)}
                  </td>
                  <td
                    style={{
                      padding: "7px 10px",
                      textAlign: "right",
                      fontFamily: "var(--mono)",
                      color: "var(--muted)",
                    }}
                  >
                    {r.sym + r.price.toFixed(2)}
                  </td>
                  <td
                    style={{
                      padding: "7px 10px",
                      textAlign: "right",
                      fontFamily: "var(--mono)",
                      fontWeight: 700,
                      color: isBuy ? "var(--red)" : "var(--green)",
                    }}
                  >
                    {(isBuy ? "-" : "+") + r.sym + r.total.toFixed(2)}
                  </td>
                  <td
                    style={{
                      padding: "7px 10px",
                      textAlign: "right",
                      fontFamily: "var(--mono)",
                      color: "var(--muted)",
                      fontSize: 12,
                    }}
                  >
                    {r.fee > 0 ? r.sym + r.fee.toFixed(2) : "—"}
                  </td>
                  <td
                    style={{
                      padding: "7px 10px",
                      textAlign: "center",
                      fontSize: 12,
                      color:
                        r.status === "active"
                          ? "var(--green)"
                          : r.status === "partial"
                            ? "var(--tier-warn)"
                            : "var(--muted)",
                      fontWeight: r.status === "closed" ? 400 : 600,
                    }}
                  >
                    {r.status === "active" ? "Activa" : r.status === "partial" ? "Parcial" : "Fechada"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginTop: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ fontSize: 12, color: "var(--muted)" }}>
          {filtered.length > 0
            ? `A mostrar ${(pageSafe - 1) * pageSize + 1}–${Math.min(pageSafe * pageSize, filtered.length)} de ${filtered.length}`
            : "Sem registos"}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={pageSafe <= 1}
            style={{
              padding: "5px 12px",
              borderRadius: 8,
              border: "1px solid var(--border)",
              fontSize: 12,
              fontWeight: 600,
              background: "var(--s2)",
              color: pageSafe <= 1 ? "var(--muted)" : "var(--text)",
              cursor: pageSafe <= 1 ? "default" : "pointer",
              opacity: pageSafe <= 1 ? 0.5 : 1,
            }}
          >
            ‹ Anterior
          </button>
          <span
            style={{ fontSize: 12, color: "var(--muted)", minWidth: 80, textAlign: "center" }}
          >{`Página ${pageSafe} de ${totalPages}`}</span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={pageSafe >= totalPages}
            style={{
              padding: "5px 12px",
              borderRadius: 8,
              border: "1px solid var(--border)",
              fontSize: 12,
              fontWeight: 600,
              background: "var(--s2)",
              color: pageSafe >= totalPages ? "var(--muted)" : "var(--text)",
              cursor: pageSafe >= totalPages ? "default" : "pointer",
              opacity: pageSafe >= totalPages ? 0.5 : 1,
            }}
          >
            Seguinte ›
          </button>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          gap: 20,
          marginTop: 12,
          paddingTop: 10,
          borderTop: "1px solid var(--border)",
          flexWrap: "wrap",
        }}
      >
        <div style={{ fontSize: 12, color: "var(--muted)" }}>
          {"🟢 Total comprado: "}
          <span style={{ color: "var(--text)", fontFamily: "var(--mono)", fontWeight: 700 }}>
            {"€" + totalBuys.toFixed(2)}
          </span>
        </div>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>
          {"🔴 Total vendido: "}
          <span style={{ color: "var(--text)", fontFamily: "var(--mono)", fontWeight: 700 }}>
            {"€" + totalSells.toFixed(2)}
          </span>
        </div>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>
          {"Fluxo líquido: "}
          <span
            style={{
              color: totalSells - totalBuys >= 0 ? "var(--green)" : "var(--red)",
              fontFamily: "var(--mono)",
              fontWeight: 700,
            }}
          >
            {(totalSells - totalBuys >= 0 ? "+" : "") + "€" + (totalSells - totalBuys).toFixed(2)}
          </span>
        </div>
      </div>
    </div>
  );
}
export function TransactionsPage({
  cfg,
  pos,
  setPos,
  sold,
  setSold,
  income,
  qual,
  setQual,
}: Pick<AppData, 'cfg' | 'pos' | 'setPos' | 'sold' | 'setSold' | 'income' | 'qual' | 'setQual'>) {
  const [txTab, setTxTab] = useState("alltx");
  const tabBtn = (id: string, label: string) => (
    <button key={id} className={"fb" + (txTab === id ? " on" : "")} onClick={() => setTxTab(id)}>
      {label}
    </button>
  );
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4 border-b border-[var(--border)] pb-3">
        {tabBtn("alltx", "All Transactions")}
        {tabBtn("holdings", "Activas - Transacções")}
        {tabBtn("soldtx", "Vendidas — Transacções")}
      </div>
      {txTab === "alltx" && <AllTransactions pos={pos} sold={sold} cfg={cfg} />}
      {txTab === "holdings" && (
        <Income
          pos={pos}
          setPos={setPos}
          income={income}
          qual={qual}
          setQual={setQual}
          sold={sold}
          cfg={cfg}
          initialTab={txTab}
        />
      )}
      {txTab === "soldtx" && <SoldTxEdit sold={sold} setSold={setSold} cfg={cfg} />}
    </div>
  );
}
export function SoldTxEdit({ sold, setSold, cfg }: Pick<AppData, 'sold' | 'setSold' | 'cfg'>) {
  const [flt, setFlt] = useState("TODAS");
  const [yrFlt, setYrFlt] = useState("TODOS");
  const [sf, setSf] = useState("exit");
  const [sd, setSd] = useState("desc");
  const sts = (f: string) => {
    if (sf === f) setSd((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSf(f);
      setSd("asc");
    }
  };
  const arr = sd === "asc" ? "↑" : "↓";
  // setSold adapter — TxAccordion calls setPos(prev=>...) updating by id/t
  // We need to bridge that to setSold
  const setSoldPos = useCallback(
    (updater: Position[] | ((prev: Position[]) => Position[])) => {
      setSold((prev) => (typeof updater === "function" ? updater(prev) : updater));
    },
    [setSold],
  );
  const SOLD = sold || [];
  const getExitYear = (p: Position) => {
    const d =
      p.exit ||
      (p.transactions || [])
        .filter((t) => t.type === "sell")
        .map((t) => t.date)
        .sort()
        .reverse()[0] ||
      "";
    return d ? d.slice(0, 4) : null;
  };
  const exitYears = useMemo(() => {
    const ys = new Set<string>();
    SOLD.forEach((p) => {
      const y = getExitYear(p);
      if (y) ys.add(y);
    });
    return [...ys].sort((a, b) => b.localeCompare(a));
  }, [SOLD]);
  const filtered = useMemo(
    () =>
      SOLD.filter((p) => {
        if (flt === "Acções" && !isStock(p)) return false;
        if (flt === "USD" && p.cat !== "USD") return false;
        if (flt === "EUR" && p.cat !== "EUR") return false;
        if (flt === "ETFs" && !isEtf(p)) return false;
        if (flt === "Bonds" && !isBond(p)) return false;
        if (yrFlt !== "TODOS" && getExitYear(p) !== yrFlt) return false;
        return true;
      }),
    [SOLD, flt, yrFlt],
  );
  const sorted = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        if (sf === "name") {
          const va = a.name || a.t,
            vb = b.name || b.t;
          return sd === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        if (sf === "exit") {
          const getExit = (p: Position) =>
            p.exit ||
            (p.transactions || [])
              .filter((t) => t.type === "sell")
              .map((t) => t.date)
              .sort()
              .reverse()[0] ||
            "";
          const va = getExit(a),
            vb = getExit(b);
          return sd === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        return 0;
      }),
    [filtered, sf, sd],
  );
  return (
    <div>
      <Shdr title="Vendidas — Transacções" />
      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
        {["TODAS", "USD", "EUR", "ETFs", ...(SOLD.some(isBond) ? ["Bonds"] : [])].map((f) => (
          <button key={f} className={"fb" + (flt === f ? " on" : "")} onClick={() => setFlt(f)}>
            {flt === f ? f + " (" + sorted.length + ")" : f}
          </button>
        ))}
        <div style={{ width: 1, height: 20, background: "var(--border)", margin: "0 4px" }} />
        <button className={"fb" + (yrFlt === "TODOS" ? " on" : "")} onClick={() => setYrFlt("TODOS")}>
          TODOS OS ANOS
        </button>
        {exitYears.map((y) => (
          <button key={y} className={"fb" + (yrFlt === y ? " on" : "")} onClick={() => setYrFlt(y)}>
            {y}
          </button>
        ))}
      </div>
      <div className="card-table overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ width: 28 }} />
              <th style={{ width: 36, textAlign: "center" }}>País</th>
              <th
                style={{ textAlign: "left", cursor: "pointer", userSelect: "none" }}
                onClick={() => sts("name")}
              >
                {"Empresa" + (sf === "name" ? " " + arr : "")}
              </th>
              <th className="text-right">Qtd</th>
              <th className="text-right">P.Médio</th>
              <th
                style={{ textAlign: "right", cursor: "pointer", userSelect: "none" }}
                onClick={() => sts("exit")}
              >
                {"Data Saída" + (sf === "exit" ? " " + arr : "")}
              </th>
              <th className="text-center">Tx</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((p) => (
              <TxAccordion key={p.id || p.t} p={p} setPos={setSoldPos} cfg={cfg} isSold={true} />
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)", textAlign: "right" }}>
        {sorted.length + " posições vendidas"}
      </div>
    </div>
  );
}
export function TxAccordion({
  p,
  setPos,
  cfg,
  isSold,
}: {
  p: Position;
  setPos: SetState<Position[]>;
  cfg: Config;
  isSold?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draftTx, setDraftTx] = useState<DraftTx | null>(null);
  const [txError, setTxError] = useState("");
  const sym = currencySymbol(p.cat);
  const pid = p.id || p.t;
  const transactions = p.transactions || [];
  const brokerList = brokerListOf(cfg);
  const hasTx = transactions.length > 0;
  const { sells, n, av } = useMemo(() => fifoEngine(transactions), [p.transactions]);
  const txsSorted = useMemo(
    () =>
      transactions
        .map((tx, index) => ({ tx, index }))
        .sort((a, b) => a.tx.date.localeCompare(b.tx.date) || a.index - b.index)
        .map(({ tx, index }) => ({ ...tx, origIdx: index })),
    [p.transactions],
  );
  const { totalBought, avgBuy, lastSellDate } = useMemo(() => {
    const txs = p.transactions || [];
    let tb = 0,
      tc = 0,
      lastSell = "";
    txs.forEach((tx) => {
      if (tx.type === "buy") {
        tb += tx.n;
        tc += tx.n * tx.price + (tx.fee || 0);
      } else if (tx.type === "sell" && tx.date > lastSell) lastSell = tx.date;
    });
    return { totalBought: tb, avgBuy: tb > 0 ? tc / tb : 0, lastSellDate: lastSell };
  }, [p.transactions]);
  const displayRows = useMemo(() => {
    if (!hasTx) return [];
    let runShares = 0,
      runCost = 0;
    const sellQueue = [...sells];
    let si = 0;
    return txsSorted
      .map((tx) => {
        if (tx.type === "buy") {
          runCost += tx.n * tx.price + (tx.fee || 0);
          runShares += tx.n;
          const runAv = runShares > 0 ? runCost / runShares : 0;
          return { ...tx, runAv, runShares, fifo: null };
        } else {
          const fifo = sellQueue[si++] || null;
          if (fifo) {
            runCost -= fifo.costBasis;
            runShares = Math.max(0, runShares - tx.n);
          }
          const runAv = runShares > 0 ? runCost / runShares : 0;
          return { ...tx, runAv, runShares, fifo };
        }
      })
      .slice()
      .reverse();
  }, [txsSorted, sells, hasTx]);
  const setAllBrokers = (broker: string) => {
    if (!broker || !transactions.length) return;
    const changing = transactions.filter((tx) => tx.broker && tx.broker !== broker).length;
    if (
      changing > 0 &&
      !window.confirm(
        changing +
          " transacç" +
          (changing === 1 ? "ão já tem" : "ões já têm") +
          " outra corretora. Substituir tudo por " +
          broker +
          "?",
      )
    )
      return;
    const txs = transactions.map((tx) => ({ ...tx, broker }));
    const error = validateTransactionHistory(txs);
    if (error) {
      setTxError(error);
      return;
    }
    setTxError("");
    setPos((prev) => prev.map((x) => ((x.id || x.t) === pid ? { ...x, transactions: txs } : x)));
  };
  // A bond past its maturity: record the redemption at 100% of face, and the coupons paid while
  // held (years not yet recorded) as interest.
  const todayIso = new Date().toISOString().slice(0, 10);
  const canRedeem = !isSold && isBond(p) && !!p.maturity && p.maturity <= todayIso && n > 1e-9;
  const redeemBond = () => {
    if (!p.maturity) return;
    if (!window.confirm(`Registar o reembolso de ${p.t} a 100% do nominal em ${p.maturity}?`)) return;
    const lastBroker = [...transactions].reverse().find((t) => t.broker)?.broker;
    const sell: Transaction = { date: p.maturity, type: "sell", n, price: 100, fee: 0, ...(lastBroker ? { broker: lastBroker } : {}) };
    const txs = [...transactions, sell];
    const error = validateTransactionHistory(txs);
    if (error) {
      setTxError(error);
      return;
    }
    const interest: Record<string, number> = { ...(p.interestByYear || {}) };
    if (!isZeroCoupon(p)) {
      const firstBuy = transactions.filter((t) => t.type === "buy").map((t) => t.date).sort()[0];
      const freq = [1, 2, 4, 12].includes(p.couponFreq || 0) ? (p.couponFreq as number) : 1;
      const perCoupon = (n * BOND_FACE_UNIT * (p.coupon || 0)) / freq;
      const added: Record<string, number> = {};
      couponDates(p, firstBuy || p.maturity, p.maturity)
        .filter((d) => !firstBuy || d > firstBuy)
        .forEach((d) => {
          const y = d.slice(0, 4);
          if (p.interestByYear?.[y] != null) return;
          added[y] = Math.round(((added[y] || 0) + perCoupon) * 100) / 100;
        });
      Object.assign(interest, added);
    }
    setTxError("");
    setPos((prev) =>
      prev.map((x) =>
        (x.id || x.t) === pid
          ? { ...x, transactions: txs, ...(Object.keys(interest).length ? { interestByYear: interest } : {}) }
          : x,
      ),
    );
  };
  const addTx = () => {
    setTxError("");
    setDraftTx({
      date: new Date().toISOString().slice(0, 10),
      type: "buy",
      n: "",
      price: "",
      fee: "0",
      broker: "",
    });
  };
  const commitTxEdit = (idx: number, field: keyof Transaction, value: string, input: { value: string }) => {
    let parsed: string | number = value;
    if (["n", "price", "fee"].includes(field)) {
      try {
        parsed = parseMarketNumber(value, field);
      } catch (error) {
        setTxError(errMessage(error));
        input.value = String(transactions[idx]?.[field] ?? 0);
        return;
      }
    }
    const txs = [...transactions];
    txs[idx] = { ...txs[idx], [field]: parsed } as Transaction;
    if (field === "broker" && !parsed) delete txs[idx].broker;
    const error = validateTransactionHistory(txs);
    if (error) {
      setTxError(error);
      input.value = String(transactions[idx]?.[field] ?? "");
      return;
    }
    setTxError("");
    setPos((prev) => prev.map((x) => ((x.id || x.t) === pid ? { ...x, transactions: txs } : x)));
  };
  const saveDraftTx = () => {
    if (!draftTx) return;
    try {
      const candidate: Transaction = {
        date: draftTx.date,
        type: draftTx.type,
        n: parseMarketNumber(draftTx.n, "Quantidade"),
        price: parseMarketNumber(draftTx.price, "Preço"),
        fee: parseMarketNumber(draftTx.fee || "0", "Comissão"),
        ...(draftTx.broker ? { broker: draftTx.broker } : {}),
      };
      const error = validateTransactionHistory([...transactions, candidate]);
      if (error) {
        setTxError(error);
        return;
      }
      setPos((prev) =>
        prev.map((x) =>
          (x.id || x.t) === pid ? { ...x, transactions: [...(x.transactions || []), candidate] } : x,
        ),
      );
      setDraftTx(null);
      setTxError("");
    } catch (error) {
      setTxError(errMessage(error));
    }
  };
  const delTx = (idx: number) => {
    if (!window.confirm("Apagar esta transacção?")) return;
    const txs = [...transactions];
    txs.splice(idx, 1);
    const error = validateTransactionHistory(txs);
    if (error) {
      setTxError(error);
      return;
    }
    setPos((prev) => prev.map((x) => ((x.id || x.t) === pid ? { ...x, transactions: txs } : x)));
    setTxError("");
  };
  const countryOpts = Object.entries(cfg?.whtByCountry || {}).map(([flag, info]) => ({
    flag,
    name: info?.name || flag,
  }));
  const countrySelect = (
    <select
      value={p.country || (cfg?.posCountry || {})[p.t] || ""}
      style={{
        background: "var(--s2)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: 4,
        fontSize: 12,
        padding: "2px 4px",
        cursor: "pointer",
        maxWidth: 80,
      }}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const v = e.target.value;
        setPos((prev) => prev.map((x) => ((x.id || x.t) === pid ? { ...x, country: v || undefined } : x)));
      }}
    >
      <option value="">🌐</option>
      {countryOpts.map((o) => (
        <option key={o.flag} value={o.flag}>
          {o.flag + " " + o.name}
        </option>
      ))}
    </select>
  );
  // The ONE cell that differs between the Activas and Vendidas tabs — sold
  // positions show a read-only exit date here, active ones an editable
  // P.Actual (cv) input. Defined once and called from both rows below,
  // instead of writing the same isSold ternary out twice (which is exactly
  // what caused the earlier regression: one copy got fixed, the other didn't).
  const priceOrExitCell = (exitDateFallback?: string) => (
    <td
      style={
        isSold
          ? { textAlign: "right", fontFamily: "var(--mono)", fontSize: 12, color: "var(--muted)" }
          : { padding: "10px 8px", textAlign: "right" }
      }
      onClick={isSold ? undefined : (e) => e.stopPropagation()}
    >
      {isSold ? (
        p.exit || exitDateFallback || "—"
      ) : (
        <input
          className="ed"
          style={{ width: 76, textAlign: "right" }}
          defaultValue={p.cv}
          key={"cv_" + pid}
          title={priceFreshness(p).title}
          onBlur={(e) => {
            const v = parseFloat(e.target.value);
            if (!isNaN(v) && v !== p.cv)
              setPos((prev) =>
                prev.map((x) =>
                  (x.id || x.t) === pid
                    ? { ...x, cv: v, cvAsOf: new Date().toISOString().slice(0, 10), cvSource: "manual" }
                    : x,
                ),
              );
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      )}
      {!isSold && <StaleDot p={p} />}
    </td>
  );
  const noTxRow = (
    <tr>
      <td style={{ padding: "10px 10px", color: "var(--muted)", width: 28 }}>—</td>
      <td style={{ textAlign: "center", padding: "4px 4px" }}>{countrySelect}</td>
      <td>
        <TickerLink t={p.t} style={{ fontWeight: 600, fontSize: 13, textUnderlineOffset: 2 }}>
          {p.name || p.t}
        </TickerLink>
        <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 1 }}>{isBond(p) ? "Bond · " + p.cat : p.cat}</div>
      </td>
      <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>{fn(p.n, 4)}</td>
      <td style={{ textAlign: "right", fontFamily: "var(--mono)", color: "var(--muted)" }}>
        {sym + fn(getAv(p))}
      </td>
      {priceOrExitCell()}
      <td style={{ textAlign: "center", fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>
        sem tx
      </td>
    </tr>
  );
  if (!hasTx)
    return (
      <>
        {noTxRow}
        <tr>
          <td colSpan={7} style={{ padding: "4px 8px 10px" }}>
            {txError && (
              <div role="alert" style={{ color: "var(--red)", fontSize: 12, marginBottom: 6 }}>
                {txError}
              </div>
            )}
            {draftTx && (
              <div
                style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 6 }}
              >
                <input
                  className="ed"
                  type="date"
                  value={draftTx.date}
                  onChange={(e) => setDraftTx({ ...draftTx!, date: e.target.value })}
                  style={{ width: 130 }}
                />
                <select
                  value={draftTx.type}
                  onChange={(e) => setDraftTx({ ...draftTx!, type: e.target.value as DraftTx['type'] })}
                  style={{ background: "var(--s2)", color: "var(--text)", padding: 4 }}
                >
                  <option value="buy">BUY</option>
                  <option value="sell">SELL</option>
                </select>
                <input
                  className="ed"
                  type="number"
                  min="0.000001"
                  step="any"
                  placeholder="Qtd"
                  value={draftTx.n}
                  onChange={(e) => setDraftTx({ ...draftTx!, n: e.target.value })}
                  style={{ width: 76 }}
                />
                <input
                  className="ed"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Preço"
                  value={draftTx.price}
                  onChange={(e) => setDraftTx({ ...draftTx!, price: e.target.value })}
                  style={{ width: 88 }}
                />
                <input
                  className="ed"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Fee"
                  value={draftTx.fee}
                  onChange={(e) => setDraftTx({ ...draftTx!, fee: e.target.value })}
                  style={{ width: 76 }}
                />
                <BrokerSelect
                  value={draftTx.broker || ""}
                  list={brokerList}
                  onChange={(v) => setDraftTx({ ...draftTx, broker: v })}
                />
                <button className="btn-primary" onClick={saveDraftTx}>
                  Adicionar
                </button>
                <button className="btn-secondary" onClick={() => setDraftTx(null)}>
                  Cancelar
                </button>
              </div>
            )}
            <button className="btn-quaternary" onClick={addTx}>
              ＋ Adicionar Transacção
            </button>
          </td>
        </tr>
      </>
    );
  return (
    <>
      <tr
        style={{ borderBottom: open ? "none" : "1px solid var(--s2)", cursor: "pointer" }}
        onClick={() => setOpen((o) => !o)}
      >
        <td style={{ padding: "10px 10px", userSelect: "none", color: "var(--muted)", width: 28 }}>
          {open ? "▼" : "▶"}
        </td>
        <td style={{ textAlign: "center", padding: "4px 4px" }}>{countrySelect}</td>
        <td>
          <TickerLink t={p.t} style={{ fontWeight: 600, fontSize: 13, textUnderlineOffset: 2 }}>
            {p.name || p.t}
          </TickerLink>
          <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 1 }}>{isBond(p) ? "Bond · " + p.cat : p.cat}</div>
        </td>
        <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
          {fn(n === 0 && totalBought > 0 ? totalBought : n, 4)}
        </td>
        <td style={{ textAlign: "right", fontFamily: "var(--mono)", color: "var(--muted)" }}>
          {sym + fn(n === 0 && avgBuy > 0 ? avgBuy : av)}
        </td>
        {priceOrExitCell(lastSellDate)}
        <td style={{ textAlign: "center", fontSize: 12, color: "var(--muted)" }}>
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 10,
              background: "var(--s2)",
              border: "1px solid var(--border)",
            }}
          >
            {(p.transactions || []).length + " tx"}
          </span>
        </td>
      </tr>
      {open && (
        <tr className="border-b border-[var(--border)]">
          <td colSpan={7} style={{ padding: 0 }}>
            <div style={{ background: "#0c1524", padding: 16, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginBottom: 12 }}>
                <thead>
                  <tr>
                    {[
                      "Data",
                      "Tipo",
                      "Corretora",
                      "Qtd",
                      "Preço",
                      "Fee",
                      "Valor",
                      "Cost Basis (FIFO)",
                      "P&L Realizado",
                      "Qtd Rest.",
                      "P.Médio Após",
                      "Apagar",
                    ].map((c) => (
                      <th
                        key={c}
                        style={{
                          padding: "6px 8px",
                          textAlign: ["Data", "Tipo", "Corretora", "Apagar"].includes(c) ? "left" : "right",
                          fontSize: 11,
                          color: "var(--muted)",
                          fontWeight: 700,
                          textTransform: "uppercase",
                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((tx) => {
                    const isBuy = tx.type === "buy";
                    return (
                      <tr
                        key={tx.origIdx}
                        style={{
                          background: isBuy ? "#0d1f0d" : "#1f0d0d",
                          borderBottom: "1px solid var(--s2)",
                        }}
                      >
                        <td style={{ padding: "6px 8px" }}>
                          <input
                            className="ed"
                            style={{ width: 100, color: "var(--text)" }}
                            type="date"
                            defaultValue={tx.date}
                            onBlur={(e) => commitTxEdit(tx.origIdx, "date", e.target.value, e.target)}
                            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          />
                        </td>
                        <td style={{ padding: "6px 8px" }}>
                          <select
                            style={{
                              background: "var(--s2)",
                              color: isBuy ? "var(--green)" : "var(--red)",
                              border: "1px solid var(--border)",
                              borderRadius: 6,
                              fontSize: 13,
                              padding: "2px 6px",
                              fontWeight: 700,
                              fontFamily: "var(--mono)",
                            }}
                            value={tx.type}
                            onChange={(e) => commitTxEdit(tx.origIdx, "type", e.target.value, e.target)}
                          >
                            <option value="buy">BUY</option>
                            <option value="sell">SELL</option>
                          </select>
                        </td>
                        <td style={{ padding: "6px 8px" }}>
                          <BrokerSelect
                            value={tx.broker || ""}
                            list={brokerList}
                            onChange={(v) => commitTxEdit(tx.origIdx, "broker", v, { value: v })}
                          />
                        </td>
                        <td style={{ padding: "6px 8px", textAlign: "right" }}>
                          <input
                            className="ed"
                            style={{ width: 60, textAlign: "right" }}
                            type="number"
                            min="0.000001"
                            step="any"
                            defaultValue={tx.n}
                            onBlur={(e) => commitTxEdit(tx.origIdx, "n", e.target.value, e.target)}
                            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          />
                        </td>
                        <td style={{ padding: "6px 8px", textAlign: "right" }}>
                          <input
                            className="ed"
                            style={{ width: 72, textAlign: "right" }}
                            type="number"
                            min="0"
                            step="any"
                            defaultValue={tx.price}
                            onBlur={(e) => commitTxEdit(tx.origIdx, "price", e.target.value, e.target)}
                            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          />
                        </td>
                        <td style={{ padding: "6px 8px", textAlign: "right" }}>
                          <input
                            className="ed"
                            style={{ width: 56, textAlign: "right" }}
                            type="number"
                            min="0"
                            step="any"
                            defaultValue={tx.fee || 0}
                            onBlur={(e) => commitTxEdit(tx.origIdx, "fee", e.target.value, e.target)}
                            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          />
                        </td>
                        <td
                          style={{
                            padding: "6px 8px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            color: isBuy ? "var(--muted)" : "var(--text)",
                          }}
                        >
                          {sym + fn(tx.n * tx.price)}
                        </td>
                        <td
                          style={{
                            padding: "6px 8px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            color: "var(--muted)",
                          }}
                        >
                          {!isBuy && tx.fifo ? sym + fn(tx.fifo.costBasis) : "—"}
                        </td>
                        <td
                          style={{
                            padding: "6px 8px",
                            textAlign: "right",
                            fontWeight: 700,
                            color:
                              !isBuy && tx.fifo
                                ? tx.fifo.realPL >= 0
                                  ? "var(--green)"
                                  : "var(--red)"
                                : "var(--muted)",
                          }}
                        >
                          {!isBuy && tx.fifo
                            ? (tx.fifo.realPL >= 0 ? "+" : "") + sym + fn(Math.abs(tx.fifo.realPL))
                            : "—"}
                        </td>
                        <td
                          style={{
                            padding: "6px 8px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            fontSize: 12,
                            color: "var(--muted)",
                          }}
                        >
                          {fn(tx.runShares, 4)}
                        </td>
                        <td
                          style={{
                            padding: "6px 8px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            fontSize: 12,
                            color: "var(--muted)",
                          }}
                        >
                          {tx.runShares > 0 ? sym + fn(tx.runAv) : "—"}
                        </td>
                        <td style={{ padding: "6px 8px", textAlign: "center" }}>
                          <button
                            style={{
                              background: "none",
                              border: "none",
                              color: "var(--red)",
                              cursor: "pointer",
                              fontSize: 13,
                              padding: "0 4px",
                            }}
                            onClick={() => delTx(tx.origIdx)}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {txError && (
                <div role="alert" style={{ color: "var(--red)", fontSize: 12, marginBottom: 8 }}>
                  {txError}
                </div>
              )}
              {draftTx && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    flexWrap: "wrap",
                    padding: "8px 0",
                    marginBottom: 8,
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <input
                    className="ed"
                    type="date"
                    value={draftTx.date}
                    onChange={(e) => setDraftTx({ ...draftTx!, date: e.target.value })}
                    style={{ width: 130 }}
                  />
                  <select
                    value={draftTx.type}
                    onChange={(e) => setDraftTx({ ...draftTx!, type: e.target.value as DraftTx['type'] })}
                    style={{ background: "var(--s2)", color: "var(--text)", padding: 4 }}
                  >
                    <option value="buy">BUY</option>
                    <option value="sell">SELL</option>
                  </select>
                  <input
                    className="ed"
                    type="number"
                    min="0.000001"
                    step="any"
                    placeholder="Qtd"
                    value={draftTx.n}
                    onChange={(e) => setDraftTx({ ...draftTx!, n: e.target.value })}
                    style={{ width: 76 }}
                  />
                  <input
                    className="ed"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Preço"
                    value={draftTx.price}
                    onChange={(e) => setDraftTx({ ...draftTx!, price: e.target.value })}
                    style={{ width: 88 }}
                  />
                  <input
                    className="ed"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Fee"
                    value={draftTx.fee}
                    onChange={(e) => setDraftTx({ ...draftTx!, fee: e.target.value })}
                    style={{ width: 76 }}
                  />
                  <BrokerSelect
                    value={draftTx.broker || ""}
                    list={brokerList}
                    onChange={(v) => setDraftTx({ ...draftTx, broker: v })}
                  />
                  <button className="btn-primary" onClick={saveDraftTx}>
                    Adicionar
                  </button>
                  <button className="btn-secondary" onClick={() => setDraftTx(null)}>
                    Cancelar
                  </button>
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn-quaternary" onClick={addTx}>
                    ＋ Adicionar Transacção
                  </button>
                  {canRedeem && (
                    <button className="btn-primary" onClick={redeemBond} title="Venda a 100% do nominal na data de vencimento">
                      Registar reembolso
                    </button>
                  )}
                  <select
                    value=""
                    title="Atribuir a mesma corretora a todas as transacções desta posição"
                    style={{
                      background: "var(--s2)",
                      color: "var(--muted)",
                      border: "1px solid var(--border)",
                      borderRadius: 6,
                      fontSize: 12,
                      padding: "4px 6px",
                      maxWidth: 190,
                    }}
                    onChange={(e) => setAllBrokers(e.target.value)}
                  >
                    <option value="">Corretora para todas…</option>
                    {brokerList.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ display: "flex", gap: 16, fontSize: 13, color: "var(--muted)" }}>
                  <span>
                    <span className="font-semibold text-[var(--text)]">{"Posição: "}</span>
                    <span style={{ color: "var(--green)", fontFamily: "var(--mono)", fontWeight: 700 }}>
                      {fn(n, 4)}
                      {" @ "}
                      {sym + fn(av)}
                    </span>
                  </span>
                  {sells.length > 0 && (
                    <span>
                      <span className="font-semibold text-[var(--text)]">{"Realizado: "}</span>
                      <span
                        style={{
                          color: sells.reduce((s, x) => s + x.realPL, 0) >= 0 ? "var(--green)" : "var(--red)",
                          fontFamily: "var(--mono)",
                          fontWeight: 700,
                        }}
                      >
                        {(sells.reduce((s, x) => s + x.realPL, 0) >= 0 ? "+" : "") +
                          sym +
                          fn(Math.abs(sells.reduce((s, x) => s + x.realPL, 0)))}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
/* ── New position: the first buy of a stock, ETF or bond ─────────────────────
   Bonds keep `cat` = their currency and carry kind 'bond'. Quantity is in lots of
   100 face value and the price is in % of face, so quantity × price is the cost. */
type NewPosType = "stock" | "etf" | "bond";
const todayIso = () => new Date().toISOString().slice(0, 10);
export function NewPositionForm({
  pos,
  setPos,
  cfg,
  onDone,
}: Pick<AppData, 'pos' | 'setPos' | 'cfg'> & { onDone: () => void }) {
  const [kind, setKind] = useState<NewPosType>("stock");
  const [cur, setCur] = useState<"USD" | "EUR">("USD");
  const [t, setT] = useState("");
  const [name, setName] = useState("");
  const [maturity, setMaturity] = useState("");
  const [ytm, setYtm] = useState("");
  const [coupon, setCoupon] = useState("");
  const [couponFreq, setCouponFreq] = useState("1");
  const [date, setDate] = useState(todayIso());
  const [n, setN] = useState("");
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState("");
  const [broker, setBroker] = useState("");
  const [err, setErr] = useState("");
  const brokerList = brokerListOf(cfg);
  const isB = kind === "bond";
  const total = (() => {
    const q = parseFloat(n.replace(",", ".")), pr = parseFloat(price.replace(",", ".")), f = parseFloat((fee || "0").replace(",", "."));
    return q > 0 && pr >= 0 ? q * pr + (f || 0) : null;
  })();
  const save = () => {
    try {
      const ticker = (t.trim() || (isB && maturity ? (cur === "USD" ? "UST-" : "BOND-") + maturity : "")).toUpperCase();
      if (!ticker) throw new Error("Indica o ticker.");
      if (pos.some((p) => (p.id || p.t).toUpperCase() === ticker || p.t.toUpperCase() === ticker))
        throw new Error("Já existe uma posição " + ticker + ". Usa o accordion dessa posição.");
      if (isB && !/^\d{4}-\d{2}-\d{2}$/.test(maturity)) throw new Error("Indica a data de vencimento.");
      const tx: Transaction = {
        date,
        type: "buy",
        n: parseMarketNumber(n, "Quantidade"),
        price: parseMarketNumber(price, "Preço"),
        fee: parseMarketNumber(fee || "0", "Comissão"),
        ...(broker ? { broker } : {}),
      };
      const error = validateTransactionHistory([tx]);
      if (error) throw new Error(error);
      const y = ytm.trim() ? parseMarketNumber(ytm, "Yield") / 100 : undefined;
      const cp = coupon.trim() ? parseMarketNumber(coupon, "Cupão") / 100 : 0;
      const np: Position = {
        t: ticker,
        id: ticker,
        cat: kind === "etf" ? "ETF" : cur,
        ...(isB ? { kind: "bond" as const, maturity, sec: "Bonds" } : {}),
        ...(isB && y != null ? { ytm: y } : {}),
        ...(isB && cp > 0 ? { coupon: cp, couponFreq: Number(couponFreq) } : {}),
        ...(isB && cur === "USD" ? { country: "🇺🇸" } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
        n: tx.n,
        cv: tx.price,
        cvAsOf: date,
        transactions: [tx],
      };
      setPos((prev) => [...prev, np]);
      onDone();
    } catch (e) {
      setErr(errMessage(e));
    }
  };
  const lbl: CSSProperties = { display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--muted)" };
  return (
    <div className="card" style={{ padding: 14, marginBottom: 12 }}>
      <div style={{ fontWeight: 600, marginBottom: 10 }}>Nova posição</div>
      <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
        {([
          ["stock", "Acção"],
          ["etf", "ETF"],
          ["bond", "Bond"],
        ] as const).map(([k, l]) => (
          <button key={k} className={"fb" + (kind === k ? " on" : "")} onClick={() => setKind(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="newpos-grid">
        <label style={lbl}>
          {isB ? "Ticker (opcional)" : "Ticker"}
          <input className="ed" value={t} onChange={(e) => setT(e.target.value)} placeholder={isB ? "gerado do vencimento" : "KO"} />
        </label>
        <label style={lbl}>
          Nome
          <input className="ed" value={name} onChange={(e) => setName(e.target.value)} placeholder={isB ? "USD T-Bill 17 Jun" : ""} />
        </label>
        {kind !== "etf" && (
          <label style={lbl}>
            Moeda
            <select className="ed" value={cur} onChange={(e) => setCur(e.target.value as "USD" | "EUR")}>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </label>
        )}
        {isB && (
          <label style={lbl}>
            Vencimento
            <input className="ed" type="date" value={maturity} onChange={(e) => setMaturity(e.target.value)} />
          </label>
        )}
        {isB && (
          <label style={lbl}>
            Cupão (% ao ano)
            <input className="ed" inputMode="decimal" value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="0 = T-Bill" />
          </label>
        )}
        {isB && Number((coupon || "0").replace(",", ".")) > 0 && (
          <label style={lbl}>
            Pagamentos por ano
            <select className="ed" value={couponFreq} onChange={(e) => setCouponFreq(e.target.value)}>
              <option value="1">1 (anual)</option>
              <option value="2">2 (semestral)</option>
              <option value="4">4 (trimestral)</option>
              <option value="12">12 (mensal)</option>
            </select>
          </label>
        )}
        {isB && (
          <label style={lbl}>
            Yield (%)
            <input className="ed" inputMode="decimal" value={ytm} onChange={(e) => setYtm(e.target.value)} placeholder="4.51" />
          </label>
        )}
        <label style={lbl}>
          Data da compra
          <input className="ed" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label style={lbl}>
          {isB ? "Quantidade (lotes de 100)" : "Quantidade"}
          <input className="ed" inputMode="decimal" value={n} onChange={(e) => setN(e.target.value)} />
        </label>
        <label style={lbl}>
          {isB ? "Preço (% do nominal)" : "Preço"}
          <input className="ed" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label style={lbl}>
          Comissão
          <input className="ed" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" />
        </label>
        <label style={lbl}>
          Corretora
          <BrokerSelect value={broker} list={brokerList} onChange={setBroker} />
        </label>
      </div>
      {isB && (
        <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>
          Nominal de 12 000 = 120 lotes. Os cupões pagam-se no dia e mês do vencimento (e a cada 12 ÷ pagamentos meses). Sem cupão
          (T-Bill), os juros são a diferença para o nominal, recebida no vencimento. A cotação actualiza-se à mão (P.Actual).
        </div>
      )}
      {total != null && (
        <div style={{ fontSize: 12, marginTop: 8 }}>
          {"Total: " + currencySymbol(kind === "etf" ? "EUR" : cur) + fn(total)}
        </div>
      )}
      {err && <div style={{ color: "var(--red)", fontSize: 12, marginTop: 8 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button className="btn-primary" onClick={save}>
          Guardar
        </button>
        <button className="btn-secondary" onClick={onDone}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
export function HoldingsEdit({ pos, setPos, cfg }: Pick<AppData, 'pos' | 'setPos' | 'cfg'> & { qual?: AppData['qual'] }) {
  const [hsf, setHsf] = useState("name");
  const [hsd, setHsd] = useState("asc");
  const [hFlt, setHFlt] = useState("TODAS");
  const [adding, setAdding] = useState(false);
  const hts = (f: string) => {
    if (hsf === f) setHsd((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setHsf(f);
      setHsd("asc");
    }
  };
  const harr = hsd === "asc" ? "↑" : "↓";
  const posFiltered = useMemo(
    () =>
      pos.filter((p) => {
        if (hFlt === "TODAS") return true;
        if (hFlt === "Acções") return isStock(p);
        if (hFlt === "ETFs") return isEtf(p);
        if (hFlt === "Bonds") return isBond(p);
        if (hFlt === "EUR") return p.cat === "EUR";
        if (hFlt === "USD") return p.cat === "USD";
        return true;
      }),
    [pos, hFlt],
  );
  const posSorted = useMemo(
    () =>
      [...posFiltered].sort((a, b) => {
        let va, vb;
        if (hsf === "name") {
          va = a.name || a.t;
          vb = b.name || b.t;
          return hsd === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        if (hsf === "cat") {
          va = a.cat;
          vb = b.cat;
          return hsd === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        if (hsf === "n") {
          va = a.n;
          vb = b.n;
        }
        if (hsf === "cv") {
          va = a.cv;
          vb = b.cv;
        }
        return hsd === "asc" ? (va || 0) - (vb || 0) : (vb || 0) - (va || 0);
      }),
    [posFiltered, hsf, hsd],
  );
  return (
    <div>
      <Shdr
        title="Holdings — Transacções"
        hint="Clica em ▶ para expandir · P.Actual (cv) editável · FIFO automático"
      />
      {adding && <NewPositionForm pos={pos} setPos={setPos} cfg={cfg} onDone={() => setAdding(false)} />}
      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {!adding && (
          <button className="btn-quaternary" onClick={() => setAdding(true)}>
            + Nova posição
          </button>
        )}
        {["TODAS", "Acções", "ETFs", ...(pos.some(isBond) ? ["Bonds"] : []), "EUR", "USD"].map((f) => (
          <button key={f} className={"fb" + (hFlt === f ? " on" : "")} onClick={() => setHFlt(f)}>
            {hFlt === f ? f + " (" + posSorted.length + ")" : f}
          </button>
        ))}
      </div>
      <div className="card-table overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ width: 28 }} />
              <th style={{ width: 36, textAlign: "center" }}>País</th>
              <th
                style={{ textAlign: "left", cursor: "pointer", userSelect: "none" }}
                onClick={() => hts("name")}
              >
                {"Empresa" + (hsf === "name" ? " " + harr : "")}
              </th>
              <th
                style={{ textAlign: "right", cursor: "pointer", userSelect: "none" }}
                onClick={() => hts("n")}
              >
                {"Qtd FIFO" + (hsf === "n" ? " " + harr : "")}
              </th>
              <th className="text-right">P.Médio FIFO</th>
              <th
                style={{ textAlign: "right", cursor: "pointer", userSelect: "none" }}
                onClick={() => hts("cv")}
              >
                {"P.Actual" + (hsf === "cv" ? " " + harr : "")}
              </th>
              <th className="text-center">Tx</th>
            </tr>
          </thead>
          <tbody>
            {posSorted.map((p) => (
              <TxAccordion key={p.id || p.t} p={p} setPos={setPos} cfg={cfg} />
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)", textAlign: "right" }}>
        Qtd e P.Médio calculados via FIFO · País editável via dropdown · Edita P.Actual (cv) ou as transacções
        no accordion
      </div>
    </div>
  );
}
