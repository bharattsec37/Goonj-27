import { createContext, lazy, Suspense, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminLogout, adminMe } from '../lib/api.js';
import Dashboard from './Dashboard.jsx';
import Login from './Login.jsx';

// Lazy-load secondary admin views so initial Dashboard entry parses minimal JS
const Scanner = lazy(() => import('./Scanner.jsx'));
const AdminAccess = lazy(() => import('./AdminAccess.jsx'));
const StudentsData = lazy(() => import('./StudentsData.jsx'));
const QrData = lazy(() => import('./QrData.jsx'));
const Branches = lazy(() => import('./Branches.jsx'));
const HomepageEditor = lazy(() => import('./HomepageEditor.jsx'));
const PhotoFrames = lazy(() => import('./PhotoFrames.jsx'));
const PhotoDrive = lazy(() => import('./PhotoDrive.jsx'));
const AddGallery = lazy(() => import('./AddGallery.jsx'));
const Logs = lazy(() => import('./Logs.jsx'));
const Guide = lazy(() => import('./Guide.jsx'));

export const AdminCtx = createContext(null);
export function useAdmin() {
  return useContext(AdminCtx);
}

const PAGES = [
  { id: 'dashboard', label: 'Dashboard', icon: '📊' },
  { id: 'scanner', label: 'Approve', icon: '📷' },
  { id: 'access', label: 'Admin access', icon: '👥' },
  { id: 'students', label: 'Students data', icon: '📋' },
  { id: 'qr', label: 'QR data', icon: '🔑' },
  { id: 'branches', label: 'Branches', icon: '🌿' },
  { id: 'homepage', label: 'Homepage', icon: '🏠' },
  { id: 'frames', label: 'Photo frames', icon: '🎞', superOnly: true },
  { id: 'drive', label: 'Photo Drive', icon: '📁' },
  { id: 'gallery', label: 'Add', icon: '🖼' },
  { id: 'logs', label: 'Logs', icon: '📜' },
  { id: 'guide', label: 'Guide', icon: '📖' },
];

export default function AdminApp() {
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState('dashboard');
  const [menuOpen, setMenu] = useState(false);

  useEffect(() => {
    adminMe().then((res) => {
      if (res.ok) setAdmin(res);
      setLoading(false);
    });
  }, []);

  async function handleLogout() {
    await adminLogout();
    setAdmin(null);
  }

  if (loading) return <div className="loading-text">Loading…</div>;
  if (!admin) return <Login onSuccess={(a) => setAdmin(a)} />;

  function renderPage() {
    switch (page) {
      case 'dashboard':
        return <Dashboard onNavigate={setPage} />;
      case 'scanner':
        return <Scanner />;
      case 'access':
        return <AdminAccess />;
      case 'students':
        return <StudentsData />;
      case 'qr':
        return <QrData />;
      case 'branches':
        return <Branches />;
      case 'homepage':
        return <HomepageEditor />;
      case 'frames':
        return <PhotoFrames />;
      case 'drive':
        return <PhotoDrive />;
      case 'gallery':
        return <AddGallery />;
      case 'logs':
        return <Logs />;
      case 'guide':
        return <Guide />;
      default:
        return <Dashboard onNavigate={setPage} />;
    }
  }

  const visiblePages = PAGES.filter((p) => !p.superOnly || admin.is_super);

  return (
    <AdminCtx.Provider value={admin}>
      <div className="admin-page">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              className="topbar-icon"
              onClick={() => setMenu((o) => !o)}
              aria-label="Toggle menu"
              aria-expanded={menuOpen}
            >
              ☰
            </button>
            <span className="topbar-title">Admin</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.82rem', opacity: 0.85 }}>
              Logged in as {admin.is_super ? '★ ' : ''}
              {admin.name}
            </span>
            <button
              className="topbar-icon"
              onClick={handleLogout}
              aria-label="Log out"
              title="Log out"
              style={{ fontSize: '1rem' }}
            >
              ⏏
            </button>
            <Link
              to="/home"
              className="topbar-icon"
              aria-label="Back to app"
              title="Back to app"
              style={{ fontSize: '1rem' }}
            >
              ✕
            </Link>
          </div>
        </header>

        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          {menuOpen && (
            <nav
              aria-label="Admin navigation"
              style={{
                width: 220,
                flexShrink: 0,
                borderRight: '1px solid var(--color-border)',
                background: 'var(--color-bg)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div className="admin-nav">
                {visiblePages.map((p) => (
                  <button
                    key={p.id}
                    className={`admin-nav-item${page === p.id ? ' active' : ''}`}
                    onClick={() => {
                      setPage(p.id);
                      setMenu(false);
                    }}
                    aria-current={page === p.id ? 'page' : undefined}
                  >
                    <span className="admin-nav-icon">{p.icon}</span>
                    {p.label}
                  </button>
                ))}
              </div>
            </nav>
          )}

          <main className="admin-main">
            <div
              style={{
                display: 'flex',
                gap: 2,
                flexWrap: 'wrap',
                marginBottom: 16,
                borderBottom: '2px solid var(--color-border)',
                paddingBottom: 4,
              }}
            >
              {visiblePages.map((p) => (
                <button
                  key={p.id}
                  className={`sub-tab-btn${page === p.id ? ' active' : ''}`}
                  onClick={() => {
                    setPage(p.id);
                    setMenu(false);
                  }}
                  aria-current={page === p.id ? 'page' : undefined}
                >
                  {p.icon} {p.label}
                </button>
              ))}
            </div>
            <Suspense fallback={<p className="loading-text">Loading section…</p>}>
              {renderPage()}
            </Suspense>
          </main>
        </div>
      </div>
    </AdminCtx.Provider>
  );
}
