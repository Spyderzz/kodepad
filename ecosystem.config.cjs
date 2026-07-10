/** @type {import('pm2').StartOptions} */
module.exports = {
  apps: [
    {
      name: 'kodepad-server',
      script: 'apps/server/dist/index.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
      },
      env_file: '.env',
      max_memory_restart: '500M',
      error_file: 'logs/pm2-error.log',
      out_file: 'logs/pm2-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      watch: false,
      kill_timeout: 10_000,
      listen_timeout: 5_000,
    },
  ],
};
