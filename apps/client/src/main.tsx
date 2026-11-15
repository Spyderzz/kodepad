import React from 'react';
import ReactDOM from 'react-dom/client';
import { ClerkProvider } from '@clerk/clerk-react';
import * as Sentry from '@sentry/react';
import App from './App.tsx';
// Must run before App mounts so Sentry can catch early render errors.
import './lib/sentry';
import './index.css';

const CLERK_PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ?? '';

if (!CLERK_PUBLISHABLE_KEY) {
  // eslint-disable-next-line no-console
  console.warn('VITE_CLERK_PUBLISHABLE_KEY is not set. Auth will not work.');
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ClerkProvider
      publishableKey={CLERK_PUBLISHABLE_KEY}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      appearance={{
        layout: {
          unsafe_disableDevelopmentModeWarnings: true,
        },
        variables: {
          colorBackground: '#171717',
          colorInputBackground: '#262626',
          colorInputText: '#ffffff',
          colorText: '#ffffff',
          colorTextSecondary: '#a3a3a3',
          colorPrimary: '#3b82f6',
          colorDanger: '#ef4444',
          colorNeutral: '#ffffff',
          borderRadius: '0.5rem',
        },
      }}
    >
      <Sentry.ErrorBoundary
        fallback={({ error, resetError }) => (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: '1rem', fontFamily: 'sans-serif' }}>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 600 }}>Something went wrong</h1>
            <p style={{ color: '#666' }}>The error has been reported. Try reloading the page.</p>
            <button onClick={resetError} style={{ padding: '0.5rem 1rem', cursor: 'pointer' }}>Try again</button>
            <pre style={{ fontSize: '0.75rem', color: '#999', maxWidth: '40rem', whiteSpace: 'pre-wrap' }}>{String((error as Error)?.message ?? error)}</pre>
          </div>
        )}
      >
        <App />
      </Sentry.ErrorBoundary>
    </ClerkProvider>
  </React.StrictMode>,
);
