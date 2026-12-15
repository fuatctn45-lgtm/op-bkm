import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

(window as unknown as { __BAKIM_MOUNTED__?: boolean }).__BAKIM_MOUNTED__ = true;
try {
  sessionStorage.removeItem('bakim_boot_sw_reset_v1');
} catch {
  // Ignore restricted storage contexts
}
