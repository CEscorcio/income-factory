import type { Position, QualityItem, Thesis } from '../types';
import type { CheckResult } from '../lib/safety';
import { safetyReport } from '../lib/safety';

const BADGE: Record<CheckResult, string> = {
  pass: "✓ Passa",
  fail: "✗ Falha",
  na: "Não se aplica",
  nodata: "— Sem dados",
};
const Badge = ({ r, label }: { r: CheckResult; label?: string }) => (
  <span className={"sf-badge sf-" + r}>{label || BADGE[r]}</span>
);

/** Four checks on the dividend's safety, then a separate price test. */
export function SafetyChecks({ p, q, thesis }: { p: Position; q: Partial<QualityItem>; thesis?: Thesis }) {
  const R = safetyReport(p, q, thesis);
  const failed = R.checks.filter((c) => c.result === "fail").length;
  const priceLabel = R.price.result === "pass" ? "Interessante" : R.price.result === "fail" ? "Não passa" : undefined;
  return (
    <div className="card sf-card mb-4">
      <div className="sf-head">
        <div className="sf-title">Verificações antes de comprar</div>
        <div className="sf-sub">
          Quatro verificações perguntam se o dividendo está seguro. Um teste de preço, à parte, pergunta se é boa
          altura para comprar.
        </div>
      </div>
      <div className="sf-table" role="table">
        <div className="sf-row sf-th" role="row">
          <span role="columnheader">Verificação de segurança</span>
          <span role="columnheader">{p.t}</span>
          <span role="columnheader">Resultado</span>
        </div>
        {R.checks.map((c, i) => (
          <div className="sf-row" role="row" key={c.key}>
            <div role="cell">
              <div className="sf-name">
                <span className="sf-n">{i + 1}</span> {c.title}
              </div>
              <div className="sf-q">{c.question}</div>
            </div>
            <div role="cell" className="sf-ev">
              {c.evidence}
            </div>
            <div role="cell" className="sf-res">
              <Badge r={c.result} />
            </div>
          </div>
        ))}
      </div>
      <div className="sf-sum">
        <b>{`${R.passed} de ${R.applicable} verificações de segurança.`}</b>{" "}
        {failed > 0 && "Uma verificação falhada é razão para investigar, não para desistir. "}
        {R.missing > 0 &&
          (R.missing === 1 ? "Uma ainda sem dados" : R.missing + " ainda sem dados") +
            " (a preencher na tese, secção safety)."}
      </div>
      <div className="sf-price">
        <div className="sf-price-top">
          <div>
            <div className="sf-kick">Teste de preço · não é uma verificação de segurança</div>
            <div className="sf-price-t">É boa altura para comprar?</div>
            <div className="sf-q">
              Um teste rápido: P/E abaixo de 18 e rendimento do fluxo de caixa livre acima de 6%. Não diz nada sobre a
              segurança do dividendo.
            </div>
          </div>
          <Badge r={R.price.result} label={priceLabel} />
        </div>
        <div className="sf-ev" style={{ marginTop: 8 }}>
          {R.price.evidence}
        </div>
      </div>
      {R.source && <div className="sf-src">{"Dados: " + R.source + ". Cotação: preço actual da posição."}</div>}
    </div>
  );
}
