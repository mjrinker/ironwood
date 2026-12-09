import { Component, type ReactNode } from 'react';

/** Shows a way out instead of a blank screen when a page crashes. Reset by changing `resetKey` (the path). */
export class ErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null; key: string }> {
  state = { error: null as Error | null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { error: Error | null; key: string }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page no-tabs" style={{ padding: '64px 24px', textAlign: 'center' }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>Something went wrong</h2>
        <p className="muted" style={{ margin: '0 0 20px', fontSize: 14 }}>
          This screen hit an error. Your data is safe.
        </p>
        <pre className="code result" style={{ textAlign: 'left', fontSize: 12 }}>
          {this.state.error.message}
        </pre>
        <div className="stack" style={{ marginTop: 16 }}>
          <button className="btn primary" onClick={() => history.back()}>
            Go Back
          </button>
          <button className="btn secondary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
