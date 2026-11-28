import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Glass } from '@/ui';

interface Props {
  children: ReactNode;
  /** Changing this resets the boundary (e.g. the route path) */
  resetKey?: string;
}
interface State {
  error?: Error;
}

/** Catches render errors in a screen and offers a calm way out instead of a blank page. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Selah] screen crashed', error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: undefined });
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
      error.message,
    );
    return (
      <div className="shell-error" role="alert">
        <Glass tone="strong" className="shell-error__card">
          <div className="eyebrow">A stumble</div>
          <h1 className="display display--sm">{stale ? 'Selah was updated' : 'Something went wrong here'}</h1>
          <p className="muted">
            {stale
              ? 'A newer version is ready. Reload to pick it up — nothing you have written is lost.'
              : 'Your reading history and journal are safe on this device. Reload to carry on.'}
          </p>
          <div className="row row--wrap" style={{ justifyContent: 'center' }}>
            <Button variant="primary" onClick={() => window.location.reload()}>
              Reload
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                window.location.href = '/';
              }}
            >
              Go to Today
            </Button>
          </div>
        </Glass>
      </div>
    );
  }
}
