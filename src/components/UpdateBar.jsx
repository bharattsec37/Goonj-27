import { useRegisterSW } from 'virtual:pwa-register/react';
import { useLocation }   from 'react-router-dom';

/**
 * Shows a "New version available" bar at the bottom of the screen.
 * Never shows on /pass (SPEC: never auto-reload while a pass is on screen).
 * Tapping "Update" calls updateServiceWorker() to activate the new SW.
 */
export default function UpdateBar() {
  const location = useLocation();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  // Never show on the pass screen
  if (!needRefresh || location.pathname === '/pass') return null;

  return (
    <div className="update-bar" role="status" aria-live="polite">
      <span>New version available.</span>
      <button onClick={() => updateServiceWorker(true)}>
        Update now
      </button>
    </div>
  );
}
