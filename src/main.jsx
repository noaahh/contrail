import { createRoot } from 'react-dom/client';
import PlaneGazing from './PlaneGazing.jsx';
import { followAlerts } from './home-alert.js';

createRoot(document.getElementById('root')).render(<PlaneGazing />);
followAlerts();

// Installable app: the service worker caches the app shell only and shows the alerts (src/sw.js). Not in dev,
// where it would serve stale modules.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(console.warn));
}
