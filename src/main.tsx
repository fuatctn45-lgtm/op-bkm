import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt.tsx';
import { applyFontScale, loadSavedFontScale } from './lib/fontScaleSettings.ts';
import './index.css';

applyFontScale(loadSavedFontScale());

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
    <PWAUpdatePrompt />
  </ErrorBoundary>,
);

(window as unknown as { __BAKIM_MOUNTED__?: boolean }).__BAKIM_MOUNTED__ = true;
try {
  sessionStorage.removeItem('bakim_boot_sw_reset_v1');
  const currentUrl = new URL(window.location.href);
  if (currentUrl.searchParams.has('_v') || currentUrl.searchParams.has('_r')) {
    currentUrl.searchParams.delete('_v');
    currentUrl.searchParams.delete('_r');
    window.history.replaceState(null, '', currentUrl.toString());
  }
} catch {
  // Ignore restricted storage/history contexts
}
