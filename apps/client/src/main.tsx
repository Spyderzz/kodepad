import React from 'react';
import ReactDOM from 'react-dom/client';
import { ClerkProvider } from '@clerk/clerk-react';
import * as Sentry from '@sentry/react';
import App from './App.tsx';
// Must run before App mounts so Sentry can catch early render errors.
import './lib/sentry';
import './index.css';

const CLERK_PUBLISHABLE_KEY =
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ||
  import.meta.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||
  '';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

if (!CLERK_PUBLISHABLE_KEY) {
  // eslint-disable-next-line no-console
  console.warn('VITE_CLERK_PUBLISHABLE_KEY is not set. Auth will not work.');

  ReactDOM.createRoot(rootElement).render(
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: '1rem', fontFamily: 'sans-serif', backgroundColor: '#0a0a0a', color: '#f3f4f6', padding: '2rem', textAlign: 'center' }}>
      <div style={{ maxWidth: '32rem', width: '100%', backgroundColor: '#171717', border: '1px solid #262626', borderRadius: '0.75rem', padding: '1.5rem', textAlign: 'left' }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#f87171', marginBottom: '0.5rem' }}>Configuration Required</h2>
        <p style={{ fontSize: '0.875rem', color: '#a3a3a3', marginBottom: '1rem' }}>
          <code>VITE_CLERK_PUBLISHABLE_KEY</code> is missing from your environment variables.
        </p>
        <div style={{ backgroundColor: '#0a0a0a', padding: '0.75rem 1rem', borderRadius: '0.5rem', border: '1px solid #262626', fontFamily: 'monospace', fontSize: '0.8rem', color: '#e5e7eb', marginBottom: '1rem' }}>
          <div style={{ color: '#737373', marginBottom: '0.25rem' }}>Add this in Vercel → Settings → Environment Variables:</div>
          <div><span style={{ color: '#60a5fa' }}>VITE_CLERK_PUBLISHABLE_KEY</span> = <span style={{ color: '#4ade80' }}>pk_live_...</span></div>
        </div>
        <p style={{ fontSize: '0.75rem', color: '#737373' }}>
          After saving in Vercel, go to <strong>Deployments</strong> and trigger a <strong>Redeploy</strong>.
        </p>
      </div>
    </div>
  );
} else {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <Sentry.ErrorBoundary
        fallback={({ error, resetError }) => (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: '1rem', fontFamily: 'sans-serif', backgroundColor: '#0a0a0a', color: '#fff' }}>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 600 }}>Something went wrong</h1>
            <p style={{ color: '#a3a3a3' }}>The error has been reported. Try reloading the page.</p>
            <button onClick={resetError} style={{ padding: '0.5rem 1rem', cursor: 'pointer', borderRadius: '0.375rem', border: 'none', backgroundColor: '#3b82f6', color: '#fff' }}>Try again</button>
            <pre style={{ fontSize: '0.75rem', color: '#ef4444', maxWidth: '40rem', whiteSpace: 'pre-wrap', marginTop: '1rem' }}>{String((error as Error)?.message ?? error)}</pre>
          </div>
        )}
      >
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
          <App />
        </ClerkProvider>
      </Sentry.ErrorBoundary>
    </React.StrictMode>,
  );
}
