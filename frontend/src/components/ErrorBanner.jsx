/**
 * Displays structured offline, server, and business errors clearly (D2 & Step 0.5)
 * without resetting user-typed form fields. Always displays the error code and
 * request reference ID in small monospace text when present.
 */
export default function ErrorBanner({ error, onRetry, style, children }) {
  if (!error) return null;

  const normalized =
    typeof error === 'string'
      ? { message: error }
      : error;

  const isInfo = normalized.code === 'NO_MASTER_NAME';
  const isOffline = normalized.kind === 'offline';
  const isServer = normalized.kind === 'server';
  const hasMeta = Boolean(normalized.code || normalized.requestId);

  return (
    <div
      className={`banner ${isInfo ? 'banner-info' : 'banner-error'}`}
      role="alert"
      style={style}
    >
      <div>
        {isOffline && <strong>Offline: </strong>}
        {normalized.message || 'Something went wrong. Please try again.'}
        {children}
      </div>
      {hasMeta && (
        <div
          data-testid="error-meta"
          style={{
            fontSize: '0.76rem',
            marginTop: 4,
            opacity: 0.85,
            fontFamily: 'monospace',
            overflowWrap: 'anywhere',
          }}
        >
          {normalized.code ? `Code: ${normalized.code}` : ''}
          {normalized.code && normalized.requestId ? ' · ' : ''}
          {normalized.requestId ? `Ref: ${normalized.requestId}` : ''}
        </div>
      )}
      {onRetry && (isOffline || isServer || normalized.retryable) && (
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
