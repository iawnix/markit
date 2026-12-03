import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Markit UI error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty-state" role="alert">
        <h1>Markit</h1>
        <p>{this.state.error.message || 'An unexpected rendering error occurred.'}</p>
        <button className="primary-command" type="button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
