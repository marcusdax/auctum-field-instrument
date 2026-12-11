import { Component, type ErrorInfo, type ReactNode } from "react";

type State = { error: Error | null };

/** Last-resort screen. Walks and sealed plots are saved on the phone, so a reload loses nothing sealed. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("AUCTUM Field error:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-md p-6">
        <p className="eyebrow">Something went wrong</p>
        <h1 className="wordmark mt-1 text-2xl">AUCTUM Field stopped</h1>
        <p className="mt-3 text-sm text-sage">
          Your sealed plots and the walk in progress are saved on this phone. Reload to carry on. If this keeps happening,
          send this message to your AUCTUM contact:
        </p>
        <pre className="mt-3 overflow-auto border border-line p-2 text-xs">{this.state.error.message}</pre>
        <button
          type="button"
          className="mt-4 min-h-11 w-full border border-ink bg-ink px-3 text-sm text-paper"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}
