import { useState } from 'react';
import { adminLogin } from '../lib/api.js';

export default function Login({ onSuccess }) {
  const [id,         setId]       = useState('');
  const [password,   setPassword] = useState('');
  const [submitting, setSub]      = useState(false);
  const [error,      setError]    = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (!id.trim() || !password) {
      setError('Please enter your Admin ID and password.');
      return;
    }
    setSub(true);
    const res = await adminLogin(id.trim(), password);
    setSub(false);

    if (res.ok) {
      onSuccess({ id: res.id, name: res.name, is_super: res.is_super });
    } else {
      setError(res.message || 'Login failed.');
    }
  }

  return (
    <div className="page" style={{ background: 'var(--color-surface)' }}>
      <header className="topbar">
        <span className="topbar-title">Admin Login</span>
      </header>

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <form
          className="card stack"
          style={{ width: '100%', maxWidth: 400 }}
          onSubmit={handleSubmit}
          noValidate
          aria-label="Admin login form"
        >
          <h1 style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--color-primary)' }}>
            Goonj — Admin Panel
          </h1>

          {error && (
            <div className="banner banner-error" role="alert">{error}</div>
          )}

          <div className="form-group">
            <label className="form-label" htmlFor="admin-id">Admin ID</label>
            <input
              id="admin-id"
              type="text"
              className="form-input"
              value={id}
              onChange={e => setId(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              maxLength={60}
              aria-required="true"
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="admin-pw">Password</label>
            <input
              id="admin-pw"
              type="password"
              className="form-input"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
              maxLength={200}
              aria-required="true"
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-full"
            disabled={submitting}
            aria-busy={submitting}
          >
            {submitting ? 'Logging in…' : 'Log in'}
          </button>

          <p className="text-muted text-center" style={{ fontSize: '0.82rem' }}>
            All admins share one password. Each has their own ID.
          </p>
        </form>
      </main>
    </div>
  );
}
