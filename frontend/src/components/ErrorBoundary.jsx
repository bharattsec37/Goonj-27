import { Component } from 'react';

/**
 * Catches render errors anywhere in the tree and shows a friendly
 * recovery screen instead of a blank page.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: null };
  }

  static getDerivedStateFromError(err) {
    return { hasError: true, message: err?.message ?? 'Unknown error' };
  }

  componentDidCatch(err, info) {
    // Log to console for Vercel function logs
    console.error('[ErrorBoundary]', err, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div style={{
        minHeight: '100dvh', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        padding: 24, textAlign: 'center',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}>
        <div style={{ fontSize: '3rem', marginBottom: 12 }}>⚠️</div>
        <h1 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#1b2a4a', marginBottom: 8 }}>
          Something went wrong
        </h1>
        <p style={{ color: '#555', fontSize: '0.9rem', maxWidth: 320, lineHeight: 1.6, marginBottom: 24 }}>
          The app hit an unexpected error. Your pass data is still saved on your device.
        </p>
        <button
          onClick={() => window.location.reload()}
          style={{
            padding: '14px 28px', background: '#1b2a4a', color: '#fff',
            border: 'none', borderRadius: 6, fontWeight: 700, fontSize: '1rem',
            cursor: 'pointer', minHeight: 48,
          }}
        >
          Reload app
        </button>
      </div>
    );
  }
}
