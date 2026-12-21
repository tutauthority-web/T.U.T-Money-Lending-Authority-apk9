import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App, { ErrorBoundary } from './App.tsx';
import { AppPreferencesProvider } from './contexts/AppPreferencesContext';
import './index.css';

const renderApp = () => {
  const rootElement = document.getElementById('root');
  if (rootElement) {
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <AppPreferencesProvider>
            <App />
          </AppPreferencesProvider>
        </ErrorBoundary>
      </StrictMode>
    );
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', renderApp);
} else {
  renderApp();
}
