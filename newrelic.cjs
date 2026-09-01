'use strict'
// New Relic Node agent config. Loaded via PM2's node_args:
//   --experimental-loader newrelic/esm-loader.mjs -r newrelic
// Production-only; dev and tests never pass those flags. The license key comes
// from NEW_RELIC_LICENSE_KEY in the root .env — the agent reads it directly, so
// it stays empty here. `.cjs` because the agent is CommonJS and requires this
// file; with the server being ESM, `newrelic.js` would throw ERR_REQUIRE_ESM.
exports.config = {
  app_name: [process.env.NEW_RELIC_APP_NAME || 'kodepad-server'],
  license_key: '',
  logging: {
    level: 'info',
  },
  instrumentation: {
    // Timers instrumentation creates a span for every setTimeout/setInterval —
    // a lot of noise for a server that runs a dozen sweepers on intervals.
    timers: {
      enabled: false,
    },
  },
  distributed_tracing: {
    enabled: true,
  },
  allow_all_headers: true,
  attributes: {
    exclude: [
      'request.headers.cookie',
      'request.headers.authorization',
      'request.headers.proxyAuthorization',
      'request.headers.setCookie*',
      'request.headers.x*',
      'response.headers.cookie',
      'response.headers.authorization',
      'response.headers.proxyAuthorization',
      'response.headers.setCookie*',
      'response.headers.x*',
    ],
  },
}
