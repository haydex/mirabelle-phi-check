/**
 * ErrorBoundary component to catch JavaScript errors in child components
 * and display a fallback UI instead of crashing the entire app.
 *
 * Usage:
 * Wrap your application or specific components with <ErrorBoundary>. Give it
 * a `resetKey` (such as the route's path) and a change of key gives the
 * children another try.
 *
 * `fallback` is what shows in their place: an element, or a function given
 * a `retry` callback. Without one, the full-size CrashState.
 */

import React from "react";

import { CrashState } from "./ErrorState";
import { describeError } from "@/lib/describeError";
import "./ErrorBoundary.css";

export default class ErrorBoundary extends React.Component {
  state = { hasError: false, error: null };

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error(
      "Uncaught error:",
      describeError(error),
      info?.componentStack,
    );
  }

  componentDidUpdate(previousProps) {
    if (this.state.hasError && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  retry = () => this.setState({ hasError: false, error: null });

  render() {
    if (this.state.hasError) {
      // No detail: an error's message can quote PHI, such as a header value or
      // a file's path, and this page ends up in screenshots and tickets.
      const { fallback } = this.props;
      if (typeof fallback === "function") return fallback(this.retry);
      return fallback ?? <CrashState />;
    }
    return this.props.children;
  }
}
