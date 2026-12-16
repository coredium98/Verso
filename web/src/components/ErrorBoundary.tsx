import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { errorMessage: error.message || "Unexpected interface error" };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error is rendered in the fallback UI below.
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="workbench-shell" style={{ alignItems: "center", justifyContent: "center" }}>
          <div className="empty-workbench">
            <h2>Verso</h2>
            <p className="muted-note">{this.state.errorMessage}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => this.setState({ errorMessage: null })}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
