/**
 * Displays structured offline, server, and business errors clearly (D2)
 * without resetting user-typed form fields.
 */
export default function ErrorBanner({ error, onRetry, children }) {
  if (!error) return null;

  const isInfo = error.code === 'NO_MASTER_NAME';
  const isOffline = error.kind === 'offline';
  const isServer = error.kind === 'server';

  return (
    <div className={`banner ${isInfo ? 'banner-info' : 'banner-error'}`} role="alert">
      <div>
        {isOffline && <strong>Offline: </strong>}
        {error.message}
        {children}
      </div>
      {isServer && error.code && (
        <div style={{ fontSize: '0.78rem', marginTop: 4, opacity: 0.85, fontFamily: 'monospace' }}>
          Code: {error.code}
          {error.requestId ? ` · Ref: ${error.requestId}` : ''}
        </div>
      )}
      {onRetry && (isOffline || isServer || error.retryable) && (
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 36, padding: '4px 14px', fontSize: '0.85rem' }}
            onClick={onRetry}
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
