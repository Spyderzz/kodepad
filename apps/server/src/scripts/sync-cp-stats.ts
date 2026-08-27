#!/usr/bin/env node
/**
 * Nightly CP Stats Sync Script
 *
 * Run via: npx tsx apps/server/src/scripts/sync-cp-stats.ts
 * Or add to PM2: pm2 start apps/server/src/scripts/sync-cp-stats.ts --name cp-sync --cron "0 2 * * *"
 */

import { syncAllCpStats } from '../services/cpClients.js';
import { logger } from '../lib/logger.js';

async function main() {
  logger.info('Starting nightly CP stats sync...');
  const result = await syncAllCpStats();
  logger.info('CP stats sync complete', result);
  process.exit(0);
}

main().catch((err) => {
  logger.error('CP stats sync failed', { error: err.message });
  process.exit(1);
});