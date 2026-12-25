import { useMemo, useState } from 'react';
import type { Config, Position } from '../types';
import { Shdr, TickerLink } from './ui';
import { fn, fp } from '../lib/fifo';
import { dividendGrowth, type CompanyChange } from '../lib/dividendGrowth';

const money = (v: number) => (v >= 0 ? "+€" : "-€") + fn(Math.abs(v));
const signColor = (v: number) => (Math.abs(v) < 0.005 ? "var(--muted)" : v > 0 ? "var(--green)" : "var(--red)");

// Where the change of the dividends received from one complete year to the next came from.
export function DividendGrowthCard({ pos, sold, cfg }: { pos: Position[]; sold: Position[]; cfg: Config }) {
  const g = useMemo(() => dividendGrowth(pos, sold, cfg), [pos, sold, cfg]);
  const [sel, setSel] = useState<number | null>(null);
  if (!g.years.length) {
    return (
      <div className="card mb-4">
        <Shdr title="Crescimento dos dividendos" noRule />
        <div className="text-muted" style={{ fontSize: 13 }}>
          Ainda não há dois anos completos de dividendos para comparar.
        </div>
      </div>
    );
  }
  const years = [...g.years].reverse();
  const row = years.find((r) => r.year === sel) || years[0];
  const diff = row.total - row.prev;
  const pctOfPrev = (v: number) => (row.prev > 0 ? " · " + fp(v / row.prev) : "");
  const parts = [
    { key: "emp", label: "Empresas", sub: "Pagaram mais ou menos por acção", v: row.empresas },
    { key: "fx", label: "Câmbio", sub: "Variação do dólar face ao euro", v: row.cambio },
    { key: "cart", label: "Carteira", sub: "Acções compradas ou vendidas", v: row.carteira },
  ].filter((p) => p.key !== "fx" || Math.abs(p.v) >= 0.5);
  const max = Math.max(...parts.map((p) => Math.abs(p.v)), 0.01);
  const comp = g.companies[row.year] || { up: [], down: [] };
  const list = (title: string, items: CompanyChange[]) => (
    <div style={{ minWidth: 0 }}>
      <div className="dg-list-title">{title + " (" + items.length + ")"}</div>
      {items.length === 0 && <div className="text-muted" style={{ fontSize: 12 }}>Nenhuma</div>}
      {items.slice(0, 6).map((c) => (
        <div key={c.t} className="dg-co">
          <TickerLink t={c.t} style={{ fontWeight: 600 }} />
          <span style={{ color: signColor(c.changePct) }}>{fp(c.changePct)}</span>
          <span className="text-muted">{money(c.impact)}</span>
        </div>
      ))}
      {items.length > 6 && <div className="text-muted" style={{ fontSize: 11 }}>{"+ " + (items.length - 6) + " outras"}</div>}
    </div>
  );
  return (
    <div className="card mb-4">
      <Shdr
        title="Crescimento dos dividendos"
        hint="Anos completos · em €"
        noRule
      />
      <div className="flex flex-wrap gap-2 mb-4">
        {years.map((r) => (
          <button key={r.year} className={"fb" + (r.year === row.year ? " on" : "")} onClick={() => setSel(r.year)}>
            {r.year}
          </button>
        ))}
      </div>
      <div className="dg-grid">
        <div style={{ minWidth: 0 }}>
          <div className="dg-head">
            {"Em " + row.year + " recebeste €" + fn(row.total) + ", "}
            <span style={{ color: signColor(diff), fontWeight: 700 }}>
              {(diff >= 0 ? "mais €" : "menos €") + fn(Math.abs(diff)) + (row.prev > 0 ? " (" + fp(diff / row.prev) + ")" : "")}
            </span>
            {" do que em " + (row.year - 1) + "."}
          </div>
          {parts.map((p) => (
            <div key={p.key} className="dg-row">
              <div className="dg-label">
                <div>{p.label}</div>
                <div className="dg-sub">{p.sub}</div>
              </div>
              <div className="dg-track">
                <div
                  className="dg-fill"
                  style={{ width: (Math.abs(p.v) / max) * 100 + "%", background: signColor(p.v) }}
                />
              </div>
              <div className="dg-val" style={{ color: signColor(p.v) }}>
                {money(p.v)}
                <span className="text-muted">{pctOfPrev(p.v)}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="dg-lists">
          {list("Aumentaram", comp.up)}
          {list("Cortaram", comp.down)}
        </div>
      </div>
      <div className="overflow-x-auto" style={{ marginTop: 16 }}>
        <table className="dg-table">
          <thead>
            <tr>
              {["Ano", "Recebido", "Variação", "Empresas", "Câmbio", "Carteira"].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {years.map((r) => (
              <tr key={r.year} className={r.year === row.year ? "on" : undefined} onClick={() => setSel(r.year)}>
                <td>{r.year}</td>
                <td>{"€" + fn(r.total)}</td>
                <td style={{ color: signColor(r.total - r.prev) }}>
                  {money(r.total - r.prev)}
                  {r.prev > 0 && <span className="text-muted">{" " + fp((r.total - r.prev) / r.prev)}</span>}
                </td>
                <td style={{ color: signColor(r.empresas) }}>{money(r.empresas)}</td>
                <td style={{ color: signColor(r.cambio) }}>{money(r.cambio)}</td>
                <td style={{ color: signColor(r.carteira) }}>{money(r.carteira)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dg-note">
        Empresas: variação do dividendo por acção, na moeda da empresa, das posições que tiveste nos dois anos inteiros.
        Câmbio: efeito da média anual EUR/USD do BCE. Carteira: compras, vendas e posições novas ou fechadas. Um pagamento
        que passa de um ano para o outro pode parecer um corte ou um aumento.
        {g.noHistory > 0 && " " + g.noHistory + " posições sem transacções contam só na carteira."}
      </div>
    </div>
  );
}
