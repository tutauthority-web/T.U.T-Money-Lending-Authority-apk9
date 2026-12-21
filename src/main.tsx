import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App, { ErrorBoundary } from './App.tsx';
import { AppPreferencesProvider } from './contexts/AppPreferencesContext';
import { AdvertisePage } from './components/sponsorship/AdvertisePage';
import { VerifyCouponPage } from './components/sponsorship/VerifyCouponPage';
import './index.css';

const normalizedPath =
  typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') || '/' : '/';

const renderApp = () => {
  const rootElement = document.getElementById('root');
  if (!rootElement) return;

  if (normalizedPath === '/advertise') {
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <AdvertisePage />
        </ErrorBoundary>
      </StrictMode>
    );
    return;
  }

  if (normalizedPath === '/verify-coupon') {
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <VerifyCouponPage />
        </ErrorBoundary>
      </StrictMode>
    );
    return;
  }

  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <AppPreferencesProvider>
          <App />
        </AppPreferencesProvider>
      </ErrorBoundary>
    </StrictMode>
  );
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', renderApp);
} else {
  renderApp();
}
