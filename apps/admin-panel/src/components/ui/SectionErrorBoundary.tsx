import React, { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  section?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Section-specific Error Boundary for granular error handling
 * Wraps individual dashboard sections to prevent one error from crashing the entire app
 */
export class SectionErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`Error in ${this.props.section || 'component'}:`, error, errorInfo);
    
    // Log to window for debugging
    (window as any).__LAST_ERROR__ = {
      section: this.props.section,
      error: error.message,
      stack: error.stack,
      componentStack: errorInfo.componentStack
    };
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="p-4 bg-red-500/10 border border-red-500/50 rounded-lg">
          <div className="flex items-center justify-between mb-2">
            <p className="text-red-400 font-medium">
              Failed to load {this.props.section || 'this section'}
            </p>
            <button
              onClick={this.handleReset}
              className="px-3 py-1 text-sm bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded border border-red-500/50"
            >
              Try Again
            </button>
          </div>
          {this.state.error && (
            <p className="text-xs text-red-300/70 mt-2">
              {this.state.error.message}
            </p>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
