/**
 * MCP Health Checker
 *
 * Facade that starts and stops periodic health checks for remote MCP
 * servers. The actual timer and reconnect logic live in McpManager —
 * this class is the public entry point used by init.ts.
 *
 * State transitions:
 *   ready → failed (health check fails)
 *   failed → connecting (reconnection attempt)
 *   connecting → ready (reconnect succeeds)
 *   connecting → failed (reconnect fails)
 *
 * Health checks run in the background and never block user requests.
 * When MCP_HEALTH_CHECK_INTERVAL_MS is 0, no timer is started.
 */

import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';
import type { McpManager } from './mcpManager.js';

export class HealthChecker {
  private manager: McpManager;
  private intervalMs: number;

  constructor(manager: McpManager, intervalMs?: number) {
    this.manager = manager;
    this.intervalMs = intervalMs ?? config.mcp.health_check_interval_ms;
  }

  /**
   * Start periodic health checks.
   *
   * Delegates to McpManager.startHealthCheck which runs a background
   * timer. When the interval is 0, no timer is started.
   */
  start(): void {
    if (this.intervalMs <= 0) {
      logger.debug('MCP health check disabled (interval <= 0)');
      return;
    }
    this.manager.startHealthCheck(this.intervalMs);
  }

  /**
   * Stop periodic health checks.
   */
  stop(): void {
    this.manager.stopHealthCheck();
  }

  /**
   * Get the configured health check interval in milliseconds.
   */
  getIntervalMs(): number {
    return this.intervalMs;
  }
}
