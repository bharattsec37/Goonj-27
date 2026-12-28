import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import UpdateBar from './components/UpdateBar.jsx';

// Eager-loaded student pages
import Landing    from './pages/Landing.jsx';
import Home       from './pages/Home.jsx';
import PassScreen from './pages/PassScreen.jsx';
import Recover    from './pages/Recover.jsx';

// Lazy-loaded chunks kept outside the student precache shell (SPEC non-neg #4 & Rule #6)
const AdminApp   = lazy(() => import('./admin/AdminApp.jsx'));
const PhotoBooth = lazy(() => import('./pages/PhotoBooth.jsx'));

/** True when the app is running in PWA standalone mode. */
export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    !!window.navigator.standalone  // iOS Safari
  );
}

/** Root redirect: standalone → /home, browser → /landing */
function RootRedirect() {
  return <Navigate to={isStandalone() ? '/home' : '/landing'} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      {/* Update bar lives outside routes so it appears on any page */}
      <UpdateBar />
      <Routes>
        <Route path="/"         element={<RootRedirect />} />
        <Route path="/landing"  element={<Landing />} />
        <Route path="/home"     element={<Home />} />
        <Route path="/pass"     element={<PassScreen />} />
        <Route
          path="/booth"
          element={
            <Suspense fallback={<div className="loading-text">Loading Photo Booth…</div>}>
              <PhotoBooth />
            </Suspense>
          }
        />
        <Route path="/recover"  element={<Recover />} />
        <Route
          path="/admin/*"
          element={
            <Suspense fallback={<div className="loading-text">Loading admin panel…</div>}>
              <AdminApp />
            </Suspense>
          }
        />
        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
