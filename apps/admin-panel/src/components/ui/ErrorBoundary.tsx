import React, { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback: ReactNode;
}

interface State {
  hasError: boolean;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false
  };

  public static getDerivedStateFromError(_: Error): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("❌ ErrorBoundary caught an error:", error);
    console.error("❌ Error message:", error.message);
    console.error("❌ Error details:", errorInfo);
    console.error("❌ Error stack:", error.stack);
    console.error("❌ Component stack:", errorInfo.componentStack);
    
    // Log to window for debugging
    (window as any).__LAST_ERROR__ = {
      error: error.message,
      stack: error.stack,
      componentStack: errorInfo.componentStack
    };
  }

  public render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }

    return this.props.children;
  }
}

export default ErrorBoundary; 