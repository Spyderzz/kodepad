/** @type {import('pm2').StartOptions} */
module.exports = {
  apps: [
    {
      name: 'kodepad-server',
      script: 'apps/server/dist/index.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      // The ESM loader + require pair is how the New Relic agent instruments an
      // ESM app. Without NEW_RELIC_LICENSE_KEY set, the agent logs a warning and
      // idles, so this is safe to leave in place unconditionally.
      node_args:
        '--max-old-space-size=1536 --experimental-loader newrelic/esm-loader.mjs -r newrelic',
      env: {
        NODE_ENV: 'production',
      },
      env_file: '.env',
      max_memory_restart: '1500M',
      error_file: 'logs/pm2-error.log',
      out_file: 'logs/pm2-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      watch: false,
      kill_timeout: 15_000,
      listen_timeout: 5_000,
    },
  ],
};
