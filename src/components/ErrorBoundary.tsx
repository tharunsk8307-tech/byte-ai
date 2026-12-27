import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  details: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    details: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
      details: error?.name ? `${error.name}: ${error.message}` : String(error),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ByteAI UI error boundary caught:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleClearAndReload = () => {
    try {
      window.localStorage.removeItem('byte-theme');
      window.sessionStorage.clear();
    } catch {
      // Storage may be restricted in private browsing or WebView
    }
    window.location.href = '/';
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#090D16] px-5 py-10 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#12101F] p-6 shadow-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-400">
            ByteAI · Application Error
          </p>
          <h1 className="mt-2 text-xl font-bold text-white">Something went wrong</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            {this.state.message}
          </p>
          {this.state.details && (
            <pre className="mt-4 max-h-36 overflow-auto rounded-xl border border-white/10 bg-black/40 p-3 font-mono text-xs text-rose-300 whitespace-pre-wrap break-words">
              {this.state.details}
            </pre>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 rounded-xl bg-[#7C5CFF] px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={this.handleClearAndReload}
              className="flex-1 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/10"
            >
              Reset &amp; Retry
            </button>
          </div>
        </div>
      </div>
    );
  }
}
