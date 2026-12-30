import { Component, type ReactNode } from 'react';
import { isMissingCode, reportError } from '../errors';

/**
 * A screen that throws while drawing shows this instead of taking the whole
 * app down to a blank page, and the error is reported.
 *
 * With `at`, the address it is drawn for: moving to another one clears it, so
 * a screen that failed does not keep the next one from opening.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; at?: string }, { failed: 'here' | 'fetch' | null }> {
  state: { failed: 'here' | 'fetch' | null } = { failed: null };

  static getDerivedStateFromError(error: unknown) {
    return { failed: isMissingCode(error) ? 'fetch' : 'here' };
  }

  componentDidCatch(error: unknown) {
    reportError('render', error);
  }

  componentDidUpdate(before: { at?: string }) {
    if (this.state.failed && before.at !== this.props.at) this.setState({ failed: null });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const fetch = this.state.failed === 'fetch';
    return (
      <main className="page stack" role="alert">
        <h1>{fetch ? 'This screen did not load' : 'Something went wrong on this screen'}</h1>
        <p className="muted">{fetch ? 'Check your signal, then reload.' : 'It has been reported. Reloading usually fixes it.'}</p>
        <button type="button" className="btn" style={{ justifySelf: 'start' }} onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}
