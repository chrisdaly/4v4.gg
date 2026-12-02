import React from "react";
import { Button } from "./ui";
import { isChunkLoadError, reloadForStaleChunk } from "../lib/staleChunk";

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught:", error, errorInfo);
    if (isChunkLoadError(error)) reloadForStaleChunk();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "60vh",
          padding: "var(--space-8)",
          textAlign: "center",
          gap: "var(--space-4)",
        }}>
          <div style={{
            fontFamily: "var(--font-display)",
            fontSize: "var(--text-xl)",
            color: "var(--gold)",
            letterSpacing: "0.04em",
          }}>
            Something went wrong
          </div>
          <div style={{
            fontFamily: "var(--font-mono)",
            fontSize: "var(--text-xs)",
            color: "var(--grey-light)",
            maxWidth: 480,
            lineHeight: 1.5,
          }}>
            {this.state.error?.message || "An unexpected error occurred."}
          </div>
          <div style={{ display: "flex", gap: "var(--space-4)", marginTop: "var(--space-4)" }}>
            <Button $secondary onClick={() => {
              // React.lazy caches a failed import, so only a reload retries it.
              if (isChunkLoadError(this.state.error)) window.location.reload();
              else this.setState({ hasError: false, error: null });
            }}>
              Try again
            </Button>
            <Button $ghost onClick={() => { window.location.href = "/"; }}>
              Go home
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
