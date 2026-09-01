import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Warm the (very large) @sentry/node module graph before any test dynamic-
// imports instrument.js — otherwise the cold transform blows the 5s test timeout.
await import('@sentry/node');

// vitest.config.ts pins NODE_ENV=test, so instrument.ts takes the dev branch
// (tracesSampleRate 1.0). Neither matters here: what we assert is the DSN gate.
describe('Sentry instrumentation', () => {
  const originalDsn = process.env.SENTRY_DSN;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    if (originalDsn === undefined) {
      delete process.env.SENTRY_DSN;
    } else {
      process.env.SENTRY_DSN = originalDsn;
    }
  });

  it('does not initialize Sentry when SENTRY_DSN is unset', async () => {
    delete process.env.SENTRY_DSN;
    const { Sentry } = await import('../lib/instrument.js');
    expect(Sentry.getClient()).toBeUndefined();
  });

  it('initializes Sentry when SENTRY_DSN is set', async () => {
    process.env.SENTRY_DSN =
      'https://examplePublicKey@o0.ingest.sentry.io/0';
    const { Sentry } = await import('../lib/instrument.js');
    expect(Sentry.getClient()).toBeDefined();
  });
});
