import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { errorText } from './ui';

interface PageErrorBoundaryProps {
  children?: ReactNode;
  onExport?: () => void;
  onDismiss?: () => void;
}
interface ErrorState {
  error: unknown;
}

export class PageErrorBoundary extends Component<PageErrorBoundaryProps, ErrorState> {
  constructor(props: PageErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: unknown): ErrorState {
    return { error };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("page render failed", error, info && info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    const { onExport, onDismiss } = this.props;
    return (
      <div className="card" role="alert" style={{ borderColor: "var(--red)" }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>
          Esta secção encontrou um erro e não pôde ser mostrada.
        </div>
        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 10, wordBreak: "break-word" }}>
          {errorText(this.state.error)}
        </div>
        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 10 }}>
          Os teus dados continuam guardados no browser. Podes tentar de novo, mudar de separador ou exportar
          os dados.
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="btn-primary" onClick={() => this.setState({ error: null })}>
            Tentar de novo
          </button>
          {onExport && (
            <button className="btn-secondary" onClick={onExport}>
              Exportar dados
            </button>
          )}
          {onDismiss && (
            <button className="btn-secondary" onClick={onDismiss}>
              Fechar
            </button>
          )}
        </div>
      </div>
    );
  }
}
export class AppErrorBoundary extends Component<{ children?: ReactNode }, ErrorState> {
  constructor(props: { children?: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: unknown): ErrorState {
    return { error };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("app render failed", error, info && info.componentStack);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ padding: 24, maxWidth: 560, margin: "40px auto", color: "var(--text)" }}>
        <div style={{ fontWeight: 600, fontSize: 16, marginBottom: 8 }}>A aplicação encontrou um erro.</div>
        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 12, wordBreak: "break-word" }}>
          {errorText(this.state.error)}
        </div>
        <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 12 }}>
          Os teus dados continuam guardados no browser. Recarrega a página; se o erro continuar, exporta os
          dados em Config logo que a aplicação abrir.
        </div>
        <button className="btn-primary" onClick={() => location.reload()}>
          Recarregar
        </button>
      </div>
    );
  }
}
