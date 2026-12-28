import { useState, useEffect, createContext, useContext } from 'react';
import { Link } from 'react-router-dom';
import { adminMe, adminLogout } from '../lib/api.js';
import Login        from './Login.jsx';
import Dashboard    from './Dashboard.jsx';
import AdminAccess  from './AdminAccess.jsx';
import StudentsData from './StudentsData.jsx';
import QrData       from './QrData.jsx';
import AddGallery   from './AddGallery.jsx';
import Logs         from './Logs.jsx';
import Scanner      from './Scanner.jsx';

// ── Admin context ────────────────────────────────────────────
export const AdminCtx = createContext(null);
export function useAdmin() { return useContext(AdminCtx); }

const PAGES = [
  { id: 'dashboard',  label: 'Dashboard',      icon: '📊' },
  { id: 'scanner',    label: 'Approve',         icon: '📷' },
  { id: 'access',     label: 'Admin access',   icon: '👥' },
  { id: 'students',   label: 'Students data',  icon: '📋' },
  { id: 'qr',         label: 'QR data',        icon: '🔑' },
  { id: 'gallery',    label: 'Add',            icon: '🖼'  },
  { id: 'logs',       label: 'Logs',           icon: '📜' },
];

export default function AdminApp() {
  const [admin,    setAdmin]   = useState(null);
  const [loading,  setLoading] = useState(true);
  const [page,     setPage]    = useState('dashboard');
  const [menuOpen, setMenu]    = useState(false);

  useEffect(() => {
    adminMe().then(res => {
      if (res.ok) setAdmin(res);
      setLoading(false);
    });
  }, []);

  async function handleLogout() {
    await adminLogout();
    setAdmin(null);
  }

  if (loading) return <div className="loading-text">Loading…</div>;
  if (!admin)  return <Login onSuccess={a => setAdmin(a)} />;

  function renderPage() {
    switch (page) {
      case 'dashboard': return <Dashboard onNavigate={setPage} />;
      case 'scanner':   return <Scanner />;
      case 'access':    return <AdminAccess />;
      case 'students':  return <StudentsData />;
      case 'qr':        return <QrData />;
      case 'gallery':   return <AddGallery />;
      case 'logs':      return <Logs />;
      default:          return <Dashboard onNavigate={setPage} />;
    }
  }

  return (
    <AdminCtx.Provider value={admin}>
      <div className="admin-page">

        {/* Top bar */}
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="topbar-icon" onClick={() => setMenu(o => !o)}
              aria-label="Toggle menu" aria-expanded={menuOpen}>☰</button>
            <span className="topbar-title">Admin</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.82rem', opacity: 0.85 }}>
              {admin.is_super ? '★ ' : ''}{admin.name}
            </span>
            <button className="topbar-icon" onClick={handleLogout}
              aria-label="Log out" title="Log out" style={{ fontSize: '1rem' }}>⏏</button>
            <Link to="/home" className="topbar-icon" aria-label="Back to app"
              title="Back to app" style={{ fontSize: '1rem' }}>✕</Link>
          </div>
        </header>

        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>

          {/* Side nav (drawer on mobile) */}
          {menuOpen && (
            <nav aria-label="Admin navigation"
              style={{ width: 220, flexShrink: 0, borderRight: '1px solid var(--color-border)',
                background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
              <div className="admin-nav">
                {PAGES.map(p => (
                  <button key={p.id}
                    className={`admin-nav-item${page === p.id ? ' active' : ''}`}
                    onClick={() => { setPage(p.id); setMenu(false); }}
                    aria-current={page === p.id ? 'page' : undefined}>
                    <span className="admin-nav-icon">{p.icon}</span>
                    {p.label}
                  </button>
                ))}
              </div>
            </nav>
          )}

          {/* Page content */}
          <main className="admin-main">
            {/* Horizontal tab strip (always visible) */}
            <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap', marginBottom: 16,
              borderBottom: '2px solid var(--color-border)', paddingBottom: 4 }}>
              {PAGES.map(p => (
                <button key={p.id}
                  className={`sub-tab-btn${page === p.id ? ' active' : ''}`}
                  onClick={() => { setPage(p.id); setMenu(false); }}
                  aria-current={page === p.id ? 'page' : undefined}>
                  {p.icon} {p.label}
                </button>
              ))}
            </div>
            {renderPage()}
          </main>
        </div>
      </div>
    </AdminCtx.Provider>
  );
}
