import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Fieldwright ErrorBoundary caught:", error, info);
  }

  render() {
    if (this.state.error) {
      let readable = this.state.error.message;
      try {
        const parsed = JSON.parse(readable) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          readable = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? "op"} @ ${parsed.path})` : ""}`;
        }
      } catch {
        // plain string error
      }
      return (
        <div className="min-h-dvh bg-paper p-6 text-ink">
          <div className="mx-auto max-w-xl border border-oxblood bg-elevated p-5">
            <p className="eyebrow text-oxblood">Instrument fault</p>
            <h1 className="wordmark mt-1 text-2xl">Session recovered safely</h1>
            <p className="mt-2 text-sm text-sage">{readable}</p>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="mt-4 min-h-11 bg-ink px-4 text-sm font-medium text-paper"
            >
              Return to Fieldwright
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
