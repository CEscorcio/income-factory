import type { Config, Position } from '../types';
import { isBond } from '../lib/assets';
import { bondFlows, interestReceivedTotal, interestToMaturity, isZeroCoupon } from '../lib/bonds';
import { currencySymbol, fn, getSoldSummary } from '../lib/fifo';
import { Shdr, TickerLink } from './ui';

// Bond interest kept apart from dividends: what each bond has paid and what is still to come
// until maturity (coupons, or a T-bill's discount at maturity).
export function BondInterestCard({ pos, sold, cfg }: { pos: Position[]; sold: Position[]; cfg: Config | null }) {
  const today = new Date().toISOString().slice(0, 10);
  const fx = cfg?.fxEurUsd || 1.08;
  const eur = (p: Position, v: number) => (p.cat === "USD" ? v / fx : v);
  const open = (pos || []).filter((p) => isBond(p) && p.n > 0);
  const closed = [...(sold || []), ...(pos || []).filter((p) => isBond(p) && !(p.n > 0))].filter(isBond);
  if (!open.length && !closed.length) return null;
  // Received: coupons recorded in interestByYear; a redeemed zero-coupon bond's interest is its realized gain.
  const received = (p: Position, isOpen: boolean) =>
    interestReceivedTotal(p) + (!isOpen && isZeroCoupon(p) && !interestReceivedTotal(p) ? getSoldSummary(p).pl : 0);
  const next12 = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const rows = [
    ...open.map((p) => ({ p, open: true, rec: received(p, true), due: interestToMaturity(p, today) })),
    ...closed.map((p) => ({ p, open: false, rec: received(p, false), due: 0 })),
  ];
  const totRec = rows.reduce((s, r) => s + eur(r.p, r.rec), 0);
  const totDue = rows.reduce((s, r) => s + eur(r.p, r.due), 0);
  const tot12 = open.reduce((s, p) => s + eur(p, bondFlows(p, today, next12).reduce((a, f) => a + f.interest, 0)), 0);
  return (
    <div className="card mb-4">
      <Shdr title="Juros de Obrigações" hint="à parte dos dividendos" />
      <div className="bi-kpis">
        <div>
          <div className="kpi-label">Recebidos</div>
          <div className="kpi-val">{"€" + fn(totRec)}</div>
        </div>
        <div>
          <div className="kpi-label">Próximos 12 meses</div>
          <div className="kpi-val">{"€" + fn(tot12)}</div>
        </div>
        <div>
          <div className="kpi-label">Até ao vencimento</div>
          <div className="kpi-val">{"€" + fn(totDue)}</div>
        </div>
      </div>
      <div className="card-table overflow-x-auto" style={{ marginTop: 10 }}>
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Obrigação</th>
              <th>Tipo</th>
              <th>Vencimento</th>
              <th>Recebidos</th>
              <th>Por receber</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .sort((a, b) => Number(b.open) - Number(a.open) || (a.p.maturity || "").localeCompare(b.p.maturity || ""))
              .map(({ p, open: o, rec, due }) => (
                <tr key={p.t}>
                  <td style={{ textAlign: "left" }}>
                    <TickerLink t={p.t} style={{ fontWeight: 700 }} />
                    <span className={"dst-badge" + (o ? " open" : "")} style={{ marginLeft: 8 }}>
                      {o ? "Aberta" : "Fechada"}
                    </span>
                  </td>
                  <td>
                    {!isZeroCoupon(p)
                      ? "Cupão " + fn((p.coupon || 0) * 100) + "%"
                      : interestReceivedTotal(p) > 0
                        ? "Com cupão"
                        : "Sem cupão"}
                  </td>
                  <td>{p.maturity || "—"}</td>
                  <td style={{ color: rec > 0 ? "var(--green)" : "var(--muted)" }}>{rec ? currencySymbol(p.cat) + fn(rec) : "—"}</td>
                  <td>{o ? currencySymbol(p.cat) + fn(due) : "—"}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="bi-note">
        Sem cupão (T-Bills): os juros são o desconto, nominal − custo, recebido no vencimento. Com cupão: os cupões; a diferença
        entre o nominal e o custo no reembolso é ganho ou perda de capital. Totais em € ao câmbio actual.
      </div>
    </div>
  );
}
