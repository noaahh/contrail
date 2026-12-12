import { createRoot } from 'react-dom/client';
import PlaneGazing from './PlaneGazing.jsx';

createRoot(document.getElementById('root')).render(<PlaneGazing />);

// Installable app: the service worker caches the app shell only (src/sw.js). Not in dev,
// where it would serve stale modules.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(console.warn));
}
