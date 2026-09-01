// Client-side Sentry. Unset VITE_SENTRY_DSN disables it entirely — the browser
// bundle ships no network calls and the app behaves exactly as before.
import * as Sentry from '@sentry/react';

const dsn = import.meta.env.VITE_SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    // Full traces in dev; sampled in prod to keep student-plan quota bounded.
    tracesSampleRate: import.meta.env.PROD ? 0.2 : 1.0,
  });
}
