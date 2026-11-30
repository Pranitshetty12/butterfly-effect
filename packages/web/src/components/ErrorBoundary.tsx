import { Component } from 'react';
import type { ReactNode } from 'react';

/** Keeps one broken view from blanking the whole page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-prose p-8" role="alert">
        <h1 className="text-2xl">This view stopped working</h1>
        <p className="mt-2">{this.state.error.message}</p>
        <p className="mt-4">
          <button className="btn btn-main" onClick={() => location.reload()}>
            Reload the page
          </button>
        </p>
      </div>
    );
  }
}
