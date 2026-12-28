import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Audience from './Audience.jsx';
import Gallery  from './Gallery.jsx';

const TABS = [
  { id: 'audience', label: 'Audience' },
  { id: 'gallery',  label: 'Gallery'  },
];

export default function Home() {
  // Tab state from URL hash so back button works
  const [tab, setTab] = useState(() => {
    const h = window.location.hash.replace('#', '');
    return TABS.find(t => t.id === h) ? h : 'audience';
  });

  useEffect(() => {
    window.location.hash = tab;
  }, [tab]);

  // Sync if user navigates back/forward
  useEffect(() => {
    function onHash() {
      const h = window.location.hash.replace('#', '');
      if (TABS.find(t => t.id === h)) setTab(h);
    }
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return (
    <div className="page">
      {/* Top bar */}
      <header className="topbar">
        <span className="topbar-title">Goonj Pass</span>
        <Link
          to="/admin"
          className="topbar-icon"
          aria-label="Admin panel"
          title="Admin panel"
        >
          ⚙
        </Link>
      </header>

      {/* Tab bar */}
      <nav className="tabs" role="tablist" aria-label="Main tabs">
        {TABS.map(t => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            id={`tab-${t.id}`}
            className={`tab-btn${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Tab panels */}
      <main style={{ flex: 1 }}>
        <div
          role="tabpanel"
          id="panel-audience"
          aria-labelledby="tab-audience"
          hidden={tab !== 'audience'}
        >
          {tab === 'audience' && <Audience />}
        </div>
        <div
          role="tabpanel"
          id="panel-gallery"
          aria-labelledby="tab-gallery"
          hidden={tab !== 'gallery'}
        >
          {tab === 'gallery' && <Gallery />}
        </div>
      </main>
    </div>
  );
}
