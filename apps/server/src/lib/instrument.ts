// Sentry must initialize before any other module loads so it can patch the
// HTTP layer and catch startup errors. This file is imported first in index.ts.
// Unset SENTRY_DSN disables Sentry entirely — local dev and tests run with zero
// overhead and no network calls.
import * as Sentry from '@sentry/node';

const dsn = process.env.SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? 'development',
    // Full trace capture while developing; sampled down in production to keep
    // the ingest volume (and the student-plan quota) bounded.
    tracesSampleRate:
      process.env.NODE_ENV === 'production'
        ? Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.2)
        : 1.0,
  });
}

// Re-exported so other modules (and tests) share this initialized instance
// rather than importing @sentry/node separately.
export { Sentry };
