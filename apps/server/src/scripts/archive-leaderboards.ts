#!/usr/bin/env node
/**
 * Leaderboard Archival Cron Runner
 *
 * Archives the previous week's college leaderboards from Redis to Supabase.
 * Run weekly (e.g., Monday 02:00 UTC) via system cron or PM2.
 *
 * Usage:
 *   node dist/scripts/archive-leaderboards.js
 *
 * Environment: requires SUPABASE_*, REDIS_URL, etc.
 */

import { runWeeklyLeaderboardArchival } from '../services/collegeCommunity.js';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

async function main() {
  const start = Date.now();
  logger.info('Starting weekly leaderboard archival');

  try {
    await runWeeklyLeaderboardArchival();
    logger.info('Weekly leaderboard archival completed', { duration_ms: Date.now() - start });
    process.exit(0);
  } catch (err) {
    logger.error('Weekly leaderboard archival failed', { error: (err as Error).message });
    process.exit(1);
  }
}

main();