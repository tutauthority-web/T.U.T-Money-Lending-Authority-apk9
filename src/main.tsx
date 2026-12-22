import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App, { ErrorBoundary } from './App.tsx';
import { AppPreferencesProvider } from './contexts/AppPreferencesContext';
import { AdvertisePage } from './components/sponsorship/AdvertisePage';
import { VerifyCouponPage } from './components/sponsorship/VerifyCouponPage';
import { SponsorRecordPage } from './components/sponsorship/SponsorRecordPage';
import { MerchantModePage } from './components/sponsorship/MerchantModePage';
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

  if (normalizedPath.startsWith('/sponsor-record/')) {
    const token = decodeURIComponent(normalizedPath.slice('/sponsor-record/'.length)).split('/')[0];
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <SponsorRecordPage token={token} />
        </ErrorBoundary>
      </StrictMode>
    );
    return;
  }

  if (normalizedPath.startsWith('/merchant/')) {
    const token = decodeURIComponent(normalizedPath.slice('/merchant/'.length)).split('/')[0];
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <MerchantModePage campaignToken={token} />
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
